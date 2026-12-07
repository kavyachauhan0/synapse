"""Isolated real-service smoke test; --live adds one generated answer (two model calls)."""
import argparse
import asyncio
import json
import os
import secrets
import sys
from urllib.parse import urlsplit, urlunsplit

import httpx
from dotenv import load_dotenv

from backend.synapse.api import create_app
from backend.synapse.config import ROOT, read_config
from backend.synapse.runtime import create_runtime
from evaluation.diagnostics import diagnostic_summary, error_details


async def verify(live=False):
    if (ROOT / ".env.cloud.local").exists():
        load_dotenv(ROOT / ".env.cloud.local", override=True)
        os.environ["DEPLOYMENT_MODE"] = "cloud"
    config = read_config()
    prefix = "synapse_test_" + secrets.token_hex(8)
    uri = urlsplit(config.mongo_uri)
    config.mongo_uri = urlunsplit((uri.scheme, uri.netloc, "/" + prefix, uri.query, uri.fragment))
    config.collection, config.cache_prefix = prefix, prefix + ":"
    # Test-only origin/cookie settings for an in-process HTTP client.
    config.secure_cookie, config.serverless = False, False
    runtime = await create_runtime(config)
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(runtime)), base_url="http://testserver", timeout=240) as client:
            ready = await client.get("/api/health/ready")
            assert ready.status_code == 200, "Managed services or AI models are not ready"
            print("OK Python readiness: MongoDB, Qdrant and configured AI model")
            print("OK Redis" if ready.json()["services"]["cache"] else "INFO Redis unavailable; cloud cache is optional")
            guest = await client.post("/api/auth/guest")
            assert guest.status_code == 201, "Guest creation failed"
            text = b"# Test paper\n\n## Abstract\nThe pilot budget is 15,000 INR.\n\n## Introduction\nA service integration test."
            uploaded = await client.post("/api/documents", files={"file": ("integration.md", text, "text/markdown")})
            assert uploaded.status_code == 201 and uploaded.json()["document"]["status"] == "ready", "Cloud indexing failed"
            doc = (await runtime.store.list("documents"))[0]
            sources = await runtime.rag.retrieve("What is the pilot budget?", doc["userId"], [doc])
            assert sources and any("15,000 INR" in source["text"] for source in sources), "Cloud retrieval failed"
            quoted = await client.post("/api/chat", json={"question": "Give me the abstract"})
            assert "event: done" in quoted.text and "15,000 INR" in quoted.text, "Section quotation failed"
            print("OK Upload, cloud embeddings, owner-filtered hybrid search, direct quotation and chat persistence")
            if live:
                generated = await client.post("/api/chat", json={"question": "What is the pilot budget?"})
                assert "event: done" in generated.text and "15,000" in generated.text, "Real generation failed"
                print("OK Real LangChain/Groq analyst and writer through the Python LangGraph workflow")
                repeated = await client.post("/api/chat", json={"question": "What is the pilot budget?"})
                if ready.json()["services"]["cache"]:
                    assert '"hit": true' in repeated.text, "Redis answer caching failed"
                    print("OK Real Redis answer cache")
    finally:
        # The randomly named targets above are the only resources eligible for cleanup.
        try:
            if runtime.store.db.name != prefix or not runtime.rag.collection.startswith(prefix + "_"):
                raise RuntimeError("Unexpected test cleanup target")
            exists = await runtime.rag.request("GET", f"/collections/{runtime.rag.collection}/exists")
            if exists.get("exists"):
                await runtime.rag.request("DELETE", f"/collections/{runtime.rag.collection}")
            if runtime.cache.client:
                async for key in runtime.cache.client.scan_iter(match=config.cache_prefix + "*"):
                    await runtime.cache.client.delete(key)
            await runtime.store.client.drop_database(prefix)
        finally:
            await runtime.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", help="Make two real model calls for one generated answer")
    args = parser.parse_args()
    try:
        asyncio.run(verify(args.live))
        return 0
    except Exception as error:
        print("Service verification failed:", str(error) if isinstance(error, AssertionError) else diagnostic_summary(error_details(error)))
        return 1


if __name__ == "__main__":
    sys.exit(main())
