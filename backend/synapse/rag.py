"""Qdrant REST adapter: existing payloads, cloud inference and owner filters."""
import asyncio
import hashlib

import httpx
from langchain_core.documents import Document

from .errors import AppError
from .retrieval import (fuse_sources, keyword_ranking, mentioned_documents, overview_sources,
                        page_sources, section_sources, text_chunks)
from .text import question_plan


class RagService:
    def __init__(self, config, ai, client=None):
        self.config, self.ai = config, ai
        self.collection = f"{config.collection}_{hashlib.sha256(config.embed_model.encode()).hexdigest()[:8]}"
        self.client = client or httpx.AsyncClient(base_url=config.qdrant_url, headers={"api-key": config.qdrant_api_key} if config.qdrant_api_key else {}, timeout=30)

    async def request(self, method, path, **kwargs):
        response = await self.client.request(method, path, **kwargs)
        response.raise_for_status()
        return response.json().get("result", {})

    async def ensure_collection(self, size):
        existing = await self.request("GET", f"/collections/{self.collection}/exists")
        if not existing.get("exists"):
            try:
                await self.request("PUT", f"/collections/{self.collection}", json={"vectors": {"size": size, "distance": "Cosine"}})
            except httpx.HTTPStatusError as error:
                if error.response.status_code != 409:
                    raise
            for field in ("metadata.userId", "metadata.documentId"):
                await self.request("PUT", f"/collections/{self.collection}/index?wait=true", json={"field_name": field, "field_schema": "keyword"})
        else:
            info = await self.request("GET", f"/collections/{self.collection}")
            if info["config"]["params"]["vectors"].get("size") != size:
                raise AppError(409, "Embedding dimensions changed. Choose a new QDRANT_COLLECTION and re-index documents.")

    async def index(self, chunks, on_progress=None):
        if self.config.profile == "cloud":
            await self.ensure_collection(384)
        for offset in range(0, len(chunks), 8):
            batch = chunks[offset:offset + 8]
            documents = [Document(id=chunk["id"], page_content=chunk["text"], metadata={k: v for k, v in chunk.items() if k != "text"}) for chunk in batch]
            if self.config.profile == "cloud":
                vectors = [{"text": doc.page_content, "model": self.config.embed_model} for doc in documents]
            else:
                vectors = await self.ai.embed(["search_document: " + doc.page_content for doc in documents])
                await self.ensure_collection(len(vectors[0]))
            await self.request("PUT", f"/collections/{self.collection}/points?wait=true", json={"points": [
                {"id": doc.id, "vector": vector, "payload": {"content": doc.page_content, "metadata": doc.metadata}}
                for doc, vector in zip(documents, vectors)]})
            if on_progress:
                await on_progress(min(offset + len(batch), len(chunks)))

    @staticmethod
    def owner_filter(user_id, document_ids):
        return {"must": [{"key": "metadata.userId", "match": {"value": user_id}},
                         {"key": "metadata.documentId", "match": {"any": document_ids}}]}

    async def remove(self, user_id, document_id, previous_collection=None):
        for collection in dict.fromkeys(filter(None, (self.collection, previous_collection))):
            exists = await self.request("GET", f"/collections/{collection}/exists")
            if exists.get("exists"):
                await self.request("POST", f"/collections/{collection}/points/delete?wait=true", json={"filter": self.owner_filter(user_id, [document_id])})

    async def retrieve(self, query, user_id, documents, *, question=None, mode="qa", k=6):
        documents = [doc for doc in documents if not doc.get("userId") or doc["userId"] == user_id]
        if not documents:
            return []
        if any(doc.get("embeddingModel") != self.config.embed_model for doc in documents):
            raise AppError(409, "The embedding model changed. Re-index your documents before asking questions.")
        question = question or query
        plan = question_plan(question, mode)
        documents = mentioned_documents(question, documents)
        if plan["kind"] == "section":
            sections = section_sources(documents, plan)
            if sections or plan["direct"]:
                return sections
        if plan["kind"] == "page":
            return page_sources(documents, plan)
        chunks = text_chunks(documents)
        if plan["kind"] in {"overview", "actions"}:
            return overview_sources(chunks, documents, plan["kind"])
        query_vector = {"text": query, "model": self.config.embed_model} if self.config.profile == "cloud" else (await self.ai.embed(["search_query: " + query]))[0]
        result = await self.request("POST", f"/collections/{self.collection}/points/query", json={"query": query_vector,
            "filter": self.owner_filter(user_id, [doc["id"] for doc in documents]), "limit": max(k, 12), "with_payload": True, "with_vector": False})
        semantic = [{**point["payload"]["metadata"], "id": str(point["id"]), "text": point["payload"]["content"],
                     "score": point["score"], "retrieval": "semantic"} for point in result["points"] if point["score"] >= .15]
        return fuse_sources(semantic, keyword_ranking(query, chunks), k)

    async def ping(self):
        await self.request("GET", "/collections")
        return True

    async def close(self):
        await self.client.aclose()
