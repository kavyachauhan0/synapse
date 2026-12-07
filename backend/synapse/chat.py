"""Conversation persistence, answer caching, quotas and distributed concurrency leases."""
import asyncio
import hashlib
import json
import logging
import time
from uuid import uuid4

from .errors import AppError
from .graph import create_agent_graph
from .guardrails import PIPELINE_VERSION, assess_request
from .storage import iso_now

logger = logging.getLogger("synapse")


class ChatService:
    def __init__(self, config, store, rag, ai, cache):
        self.config, self.store, self.rag, self.ai, self.cache = config, store, rag, ai, cache
        self.active = set()

    async def run(self, input, user_id, emit):
        if user_id in self.active:
            raise AppError(409, "An answer is already running. Stop it before sending another question.")
        if len(self.active) >= 2:
            raise AppError(429, "Synapse is busy. Please try again in a moment.")
        self.active.add(user_id)
        lease, conversation, started, cached = None, None, False, None
        answer, sources = "", []
        start = time.monotonic()

        def relay(event, data):
            nonlocal answer, sources
            if event == "token":
                answer += data["text"]
            if event == "sources":
                sources = data
            emit(event, data)

        try:
            lease = await self.store.claim_lease(f"chat:{user_id}", 280)
            if not lease:
                raise AppError(409, "An answer is already running in this workspace. Please wait a moment.")
            docs = [doc for doc in await self.store.list("documents", user_id) if doc["status"] == "ready"]
            selected = input.get("documentIds", [])
            documents = [doc for doc in docs if doc["id"] in selected] if selected else docs
            if any(identifier not in {doc["id"] for doc in documents} for identifier in selected):
                raise AppError(400, "One of the selected documents is unavailable. Refresh your library.")
            if not documents:
                raise AppError(400, "Upload and index a document before asking a question.")
            history = []
            if input.get("conversationId"):
                conversation = await self.store.get("conversations", input["conversationId"], user_id)
                if not conversation:
                    raise AppError(404, "Conversation not found.")
                history = sorted([message for message in await self.store.list("messages", user_id)
                                  if message["conversationId"] == conversation["id"] and message["status"] == "complete"], key=lambda item: item["createdAt"])
            else:
                conversation = {"id": str(uuid4()), "userId": user_id, "title": input["question"][:65], "createdAt": iso_now(), "updatedAt": iso_now()}
            await self.store.put("conversations", conversation)
            await self.store.put("messages", {"id": str(uuid4()), "userId": user_id, "conversationId": conversation["id"], "role": "user",
                "content": input["question"], "mode": input["mode"], "status": "complete", "createdAt": iso_now()})
            started = True
            emit("meta", {"conversationId": conversation["id"]})
            cache_data = {"userId": user_id, "question": input["question"], "mode": input["mode"], "model": self.config.chat_model,
                          "embeddingModel": self.config.embed_model, "corpus": sorted([doc["id"], doc["updatedAt"]] for doc in documents),
                          "history": [[item["role"], item["content"]] for item in history[-4:]], "version": PIPELINE_VERSION}
            key = hashlib.sha256(json.dumps(cache_data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
            cached = await self.cache.get(key)
            emit("cache", {"hit": bool(cached)})
            if cached:
                relay("sources", cached["sources"])
                relay("token", {"text": cached["answer"]})
            else:
                if self.config.profile == "cloud" and not assess_request(input["question"])["blocked"]:
                    day = iso_now()[:10]
                    if not await self.store.consume_quota(f"questions:{user_id}:{day}", self.config.daily_questions):
                        raise AppError(429, "This workspace has used its daily question allowance. Please try again tomorrow.")
                    if not await self.store.consume_quota(f"questions:global:{day}", self.config.global_daily_questions):
                        raise AppError(429, "The shared demo AI allowance has been reached. Please try again tomorrow.")
                graph = create_agent_graph(rag=self.rag, ai=self.ai, emit=relay, config=self.config)
                await graph.ainvoke({**input, "userId": user_id, "documents": documents, "history": history})
                if answer.strip():
                    await self.cache.set(key, {"answer": answer, "sources": sources})
            if not answer.strip():
                raise AppError(502, "The model returned an empty answer. Please try again.")
            assistant = {"id": str(uuid4()), "userId": user_id, "conversationId": conversation["id"], "role": "assistant",
                "content": answer, "sources": sources, "mode": input["mode"], "status": "complete",
                "elapsedMs": round((time.monotonic() - start) * 1000), "cached": bool(cached), "createdAt": iso_now()}
            await self.store.put("messages", assistant)
            await self.store.put("conversations", {**conversation, "updatedAt": iso_now()})
            emit("done", assistant)
        except BaseException as error:
            if started:
                stopped = isinstance(error, asyncio.CancelledError)
                try:
                    await asyncio.shield(self.store.put("messages", {"id": str(uuid4()), "userId": user_id,
                        "conversationId": conversation["id"], "role": "assistant", "content": answer or ("Generation stopped." if stopped else "Generation failed. Please try again."),
                        "sources": sources, "mode": input["mode"], "status": "stopped" if stopped else "failed", "createdAt": iso_now()}))
                except Exception:
                    logger.warning("Could not save failed answer state")
            raise
        finally:
            self.active.discard(user_id)
            if lease:
                await asyncio.shield(self.store.release_lease(f"chat:{user_id}", lease))
