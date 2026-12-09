"""Run with: python -m evaluation.run (or npm run evaluate)."""
import argparse
import asyncio
import json
import os
import secrets
import sys
import time
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv

from backend.synapse.ai import AIService
from backend.synapse.config import ROOT, read_config
from backend.synapse.errors import public_error
from backend.synapse.graph import create_agent_graph
from backend.synapse.guardrails import PIPELINE_VERSION
from backend.synapse.rag import RagService
from backend.synapse.storage import iso_now
from backend.synapse.text import split_text
from .diagnostics import diagnostic_summary, error_details, service_error, with_service
from .metrics import render_report, score_case, score_support, summarize, summarize_support, validate_dataset


class EvaluationAI:
    def __init__(self, provider):
        self.provider = provider

    async def analyze(self, **kwargs):
        async with with_service("Groq"):
            return await self.provider.analyze(**kwargs)

    async def stream(self, messages):
        try:
            async for text in self.provider.stream(messages):
                yield text
        except Exception as error:
            raise service_error(error, "Groq")


class EvaluationRag:
    def __init__(self, rag):
        self.rag = rag

    async def retrieve(self, *args, **kwargs):
        async with with_service("Qdrant"):
            return await self.rag.retrieve(*args, **kwargs)


def score_result(case, result, document_ids):
    """Annotate recorded sources only; never change evidence sent to the model."""
    recorded = {**result, "sources": []}
    for source in result.get("sources", []):
        passage = {key: value for key, value in source.items() if key != "fixtureDocumentId"}
        fixture_id = document_ids.get(source.get("documentId"))
        if fixture_id is not None:
            passage["fixtureDocumentId"] = fixture_id
        recorded["sources"].append(passage)
    recorded["score"] = score_case(case, recorded)
    claim_patterns = [pattern for fact in case.get("facts", [])
                      for pattern in fact.get("support", {}).get("claimPatterns", [])]
    support = [{"factIndex": index, **score_support(fact, recorded, claim_patterns=claim_patterns)}
               for index, fact in enumerate(case.get("facts", [])) if "support" in fact]
    if support:
        recorded["support"] = support
    return recorded


async def evaluate(args):
    dataset = json.loads((ROOT / "evaluation/cases.json").read_text(encoding="utf-8"))
    documents = {doc["id"]: (ROOT / doc["file"]).read_text(encoding="utf-8") for doc in dataset["documents"]}
    validate_dataset(dataset, documents)
    if args.validate_only:
        print(f"Validated {len(dataset['cases'])} questions and {len(documents)} documents. No provider calls.")
        return 0
    if args.case:
        selected = [case for case in dataset["cases"] if case["id"] in args.case]
        missing = set(args.case) - {case["id"] for case in selected}
        if missing:
            raise ValueError("Unknown case IDs: " + ", ".join(sorted(missing)))
        dataset = {**dataset, "cases": selected}
    output = (ROOT / args.output).resolve() if args.output else ROOT / "evaluation"
    if not output.is_relative_to(ROOT):
        raise ValueError("Evaluation output must remain inside this project.")
    output.mkdir(parents=True, exist_ok=True)
    raw_path = output / "latest.json" if args.output else output / "runs/latest.json"
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    results = []
    metadata = {"date": iso_now(), "cache": False, "datasetVersion": dataset["version"],
                "pipelineVersion": PIPELINE_VERSION, "implementation": "Python", "subset": bool(args.case)}
    rag, expected_collection = None, None
    prefix = "synapse_eval_" + secrets.token_hex(8)

    def save():
        (output / "RESULTS.md").write_text(render_report(dataset, results, metadata), encoding="utf-8")
        raw_path.write_text(json.dumps({"metadata": metadata, "results": results, "summary": summarize(results),
                                       "supportSummary": summarize_support(results)}, indent=2, ensure_ascii=False), encoding="utf-8")

    try:
        secrets_path = ROOT / ".env.cloud.local"
        if not secrets_path.exists():
            raise ValueError("Create .env.cloud.local with your existing private cloud settings before evaluating.")
        load_dotenv(secrets_path, override=True)
        os.environ["DEPLOYMENT_MODE"] = "cloud"
        config = read_config()
        config.collection = prefix
        metadata.update(chatModel=config.chat_model, embedModel=config.embed_model)
        ai = EvaluationAI(AIService(config))
        rag = RagService(config, ai)
        expected_collection = rag.collection
        user_id, indexed, chunks = str(uuid4()), {}, []
        used = {identifier for case in dataset["cases"] for identifier in case["documents"]}
        for doc in dataset["documents"]:
            if doc["id"] not in used:
                continue
            identifier, name = str(uuid4()), Path(doc["file"]).name
            indexed[doc["id"]] = {"id": identifier, "userId": user_id, "name": name, "embeddingModel": config.embed_model,
                                   "status": "ready", "pagesContent": [{"page": None, "text": documents[doc["id"]]}]}
            chunks += [{"id": str(uuid4()), "userId": user_id, "documentId": identifier, "name": name, "page": None, "text": text} for text in split_text(documents[doc["id"]])]
        print(f"Evaluating {len(dataset['cases'])} questions with {config.chat_model}. No cache or LLM judge.")
        print(f"Indexing {len(chunks)} passages in an isolated temporary Qdrant collection.")
        document_ids = {document["id"]: fixture_id for fixture_id, document in indexed.items()}
        async with with_service("Qdrant"), asyncio.timeout(180):
            await rag.index(chunks)
        for index, case in enumerate(dataset["cases"]):
            if index and args.delay:
                await asyncio.sleep(args.delay)
            result = {"id": case["id"], "answer": "", "sources": [], "elapsedMs": 0}
            started = time.monotonic()
            def emit(event, data):
                if event == "sources":
                    result["sources"] = data
                elif event == "token":
                    result["answer"] += data["text"]
            try:
                graph = create_agent_graph(rag=EvaluationRag(rag), ai=ai, emit=emit, config=config)
                async with asyncio.timeout(240):
                    state = await graph.ainvoke({"question": case["question"], "mode": case.get("mode", "qa"), "userId": user_id,
                        "documents": [indexed[identifier] for identifier in case["documents"]], "history": case.get("history", [])})
                result["responseKind"] = ("extracted" if all(source.get("directQuote") for source in state["sources"]) else "generated") if state["sources"] else "not-found"
                if not result["answer"].strip():
                    raise ValueError("The model returned an empty answer.")
            except Exception as error:
                result.update(error=public_error(error), errorDetails=error_details(error))
            result["elapsedMs"] = round((time.monotonic() - started) * 1000)
            result = score_result(case, result, document_ids)
            results.append(result)
            outcome = "request error" if result.get("error") else "answer pass" if result["score"]["answerPass"] else "answer check failed"
            print(f"[{index + 1}/{len(dataset['cases'])}] {case['id']}: {outcome} ({result['elapsedMs'] / 1000:.1f}s)")
            if result.get("error"):
                print("  " + diagnostic_summary(result["errorDetails"]))
            save()
            if result.get("errorDetails", {}).get("category") == "rate-limit":
                metadata["setupError"] = "Stopped after a provider rate-limit error. Wait for the provider window to reset and run again. Remaining questions were not attempted."
                break
    except Exception as error:
        metadata["setupErrorDetails"] = error_details(error)
        metadata["setupError"] = str(error) if isinstance(error, ValueError) else "Could not initialize evaluation. Check cloud settings, provider availability, network access and Qdrant permissions."
        print(metadata["setupError"])
        print(diagnostic_summary(metadata["setupErrorDetails"]))
    finally:
        if rag and expected_collection:
            try:
                if rag.collection != expected_collection or not expected_collection.startswith(prefix + "_"):
                    raise ValueError("Unexpected cleanup target")
                async with with_service("Qdrant"):
                    exists = await rag.request("GET", f"/collections/{expected_collection}/exists")
                    if exists.get("exists"):
                        await rag.request("DELETE", f"/collections/{expected_collection}")
            except Exception as error:
                metadata["cleanupError"] = f"Temporary collection {expected_collection} could not be removed. Delete only that collection in Qdrant. Visitor collections were not targeted."
                metadata["cleanupErrorDetails"] = error_details(error)
            await rag.close()
        save()
        print(f"Report: {output / 'RESULTS.md'}")
    return 0 if len(results) == len(dataset["cases"]) and all(item["score"]["complete"] for item in results) and not metadata.get("setupError") and not metadata.get("cleanupError") else 1


def main():
    parser = argparse.ArgumentParser(description="Simple reference-fact evaluation of the Python RAG workflow")
    parser.add_argument("--validate-only", action="store_true", help="Check fixtures without calling providers")
    parser.add_argument("--case", action="append", help="Run only named case IDs (repeatable)")
    parser.add_argument("--delay", type=float, default=12, help="Seconds between questions; default 12")
    parser.add_argument("--output", help="Separate report folder for a smoke run; default evaluation/")
    args = parser.parse_args()
    if args.delay < 0:
        parser.error("--delay must be nonnegative")
    return asyncio.run(evaluate(args))


if __name__ == "__main__":
    sys.exit(main())
