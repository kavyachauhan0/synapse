"""Configuration setup and service diagnostics; no automatic system installations."""
import argparse
import asyncio
import os
import secrets
import sys

from dotenv import load_dotenv

from backend.synapse.config import ROOT, read_config


async def doctor():
    from backend.synapse.runtime import create_runtime
    runtime = await create_runtime()
    try:
        values = await asyncio.gather(runtime.store.ping(), runtime.cache.ping(), runtime.rag.ping(), runtime.ai.health(), return_exceptions=True)
        for name, value in zip(("MongoDB", "Redis", "Qdrant"), values[:3]):
            print(f"{'OK' if value is True else 'FIX'} {name}")
        health = values[3]
        print("OK AI models" if isinstance(health, dict) and health.get("chatReady") and health.get("embeddingsReady") else "FIX AI models/provider")
        print("Python", sys.version.split()[0], "| profile:", runtime.config.profile)
        return 0 if all(value is True for value in (values[0], values[2])) and isinstance(health, dict) and health.get("chatReady") else 1
    finally:
        await runtime.close()


def main():
    parser = argparse.ArgumentParser(description="Synapse local setup and diagnostics")
    parser.add_argument("command", choices=["setup", "doctor"])
    parser.add_argument("--cloud", action="store_true", help="Use private .env.cloud.local instead of backend/.env")
    args = parser.parse_args()
    if args.command == "setup":
        path = ROOT / "backend/.env"
        if path.exists():
            print("backend/.env already exists; it was kept.")
        else:
            text = (ROOT / "backend/.env.example").read_text(encoding="utf-8")
            path.write_text(text.replace("JWT_SECRET=", "JWT_SECRET=" + secrets.token_hex(48)), encoding="utf-8")
            print("Created private backend/.env. Configure MongoDB, Redis, Qdrant and Ollama, or use cloud settings.")
        return 0
    if args.cloud:
        load_dotenv(ROOT / ".env.cloud.local", override=True)
        os.environ["DEPLOYMENT_MODE"] = "cloud"
    try:
        return asyncio.run(doctor())
    except Exception as error:
        from evaluation.diagnostics import diagnostic_summary, error_details
        print("Configuration/service check failed:", str(error) if isinstance(error, ValueError) else diagnostic_summary(error_details(error)))
        return 1


if __name__ == "__main__":
    sys.exit(main())
