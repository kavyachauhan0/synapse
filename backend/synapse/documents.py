"""Request-bound PDF/TXT/Markdown ingestion with no local upload persistence."""
import asyncio
import hashlib
import io
import logging
from pathlib import Path
from uuid import uuid4

import regex as re
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from .errors import AppError, public_error
from .storage import iso_now
from .text import clean_text, split_text

logger = logging.getLogger("synapse")


def public_document(doc):
    return {key: value for key, value in doc.items() if key not in {"diskPath", "pagesContent", "hash", "userId", "vectorCollection"}}


def extract_document(data, file_type):
    if file_type == "pdf":
        if not data.startswith(b"%PDF-"):
            raise AppError(400, "This file does not contain a valid PDF.")
        try:
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted and not reader.decrypt(""):
                raise AppError(400, "Password-protected PDFs are not supported. Upload an unlocked copy.")
            if len(reader.pages) > 25:
                raise AppError(400, "The demo accepts PDFs up to 25 pages.")
            return [{"page": i + 1, "text": clean_text(page.extract_text() or "")} for i, page in enumerate(reader.pages)]
        except (PdfReadError, ValueError, KeyError, IndexError) as error:
            raise AppError(400, "This PDF could not be read. Upload a valid, unlocked PDF.") from error
    if b"\x00" in data:
        raise AppError(400, "Upload a UTF-8 text file, Markdown file, or PDF.")
    try:
        return [{"page": None, "text": data.decode("utf-8-sig", errors="strict")}]
    except UnicodeDecodeError as error:
        raise AppError(400, "Text and Markdown files must use UTF-8 encoding.") from error


class DocumentService:
    def __init__(self, config, store, rag):
        self.config, self.store, self.rag = config, store, rag

    async def lock(self, user_id, operation):
        identifier = f"documents:{user_id}"
        token = await self.store.claim_lease(identifier, 280)
        if not token:
            raise AppError(409, "A library operation is already running. Please wait and try again.")
        try:
            return await operation()
        finally:
            await asyncio.shield(self.store.release_lease(identifier, token))

    async def upload(self, name, data, user_id):
        async def operation():
            existing = await self.store.list("documents", user_id)
            if len(existing) >= self.config.max_documents:
                raise AppError(400, "The demo supports 3 documents per workspace. Delete a file to add another.")
            if not data or len(data) > self.config.max_upload_bytes:
                raise AppError(400, "Files must be 2 MB or smaller.")
            digest = hashlib.sha256(data).hexdigest()
            if any(doc.get("hash") == digest for doc in existing):
                raise AppError(409, "This file is already in your library.")
            if self.config.profile == "cloud" and not await self.store.consume_quota(f"uploads:{iso_now()[:10]}", 100):
                raise AppError(429, "The shared demo upload allowance has been reached. Please try again tomorrow.")
            safe_name = re.sub(r"[\x00-\x1f]", "", name.replace("\\", "/").split("/")[-1])[:180]
            file_type = Path(safe_name).suffix[1:].lower()
            if file_type not in {"pdf", "txt", "md"}:
                raise AppError(400, "Supported files: PDF, TXT, and Markdown.")
            doc = {"id": str(uuid4()), "userId": user_id, "name": safe_name, "size": len(data), "type": file_type,
                   "hash": digest, "status": "processing", "chunks": 0, "indexedChunks": 0,
                   "createdAt": iso_now(), "updatedAt": iso_now(), "error": None}
            await self.store.put("documents", doc)
            try:
                doc["pagesContent"] = await asyncio.to_thread(extract_document, data, file_type)
                return await self.process(doc)
            except asyncio.CancelledError:
                await asyncio.shield(self.fail(doc, AppError(408, "Upload interrupted. Retry indexing this document.")))
                raise
            except Exception as error:
                return await self.fail(doc, error)
        return await self.lock(user_id, operation)

    async def process(self, doc):
        pages = doc.get("pagesContent", [])
        characters = sum(len(page["text"]) for page in pages)
        if characters > self.config.max_characters:
            raise AppError(400, "The demo accepts up to 50,000 extracted characters. Split this file into a smaller document.")
        chunks = [{"id": str(uuid4()), "userId": doc["userId"], "documentId": doc["id"], "name": doc["name"],
                   "page": page.get("page"), "text": text} for page in pages for text in split_text(page["text"])]
        if not chunks:
            raise AppError(400, "No readable text found. Scanned PDFs need OCR before uploading.")
        if len(chunks) > self.config.max_chunks:
            raise AppError(400, "This file has too many passages. Split it into smaller documents.")
        doc.update(chunks=len(chunks), characters=characters, status="processing", error=None, indexedChunks=0)
        page_count = sum(page.get("page") is not None for page in pages)
        if page_count:
            doc["pages"] = page_count
        await self.store.put("documents", doc)
        await self.rag.remove(doc["userId"], doc["id"], doc.get("vectorCollection"))
        async def progress(count):
            doc["indexedChunks"] = count
            await self.store.put("documents", doc)
        await self.rag.index(chunks, progress)
        doc.update(status="ready", embeddingModel=self.config.embed_model, vectorCollection=self.rag.collection, updatedAt=iso_now())
        await self.store.put("documents", doc)
        return public_document(doc)

    async def fail(self, doc, error):
        if sum(len(page["text"]) for page in doc.get("pagesContent", [])) > self.config.max_characters:
            doc.pop("pagesContent", None)
        logger.warning("Document %s failed: %s", doc["id"], type(error).__name__)
        try:
            await self.rag.remove(doc["userId"], doc["id"], doc.get("vectorCollection"))
        except Exception:
            logger.warning("Partial vector cleanup failed for document %s", doc["id"])
        doc.update(status="failed", error=public_error(error), updatedAt=iso_now())
        await self.store.put("documents", doc)
        return public_document(doc)

    async def retry(self, identifier, user_id):
        async def operation():
            doc = await self.store.get("documents", identifier, user_id)
            if not doc:
                raise AppError(404, "Document not found.")
            if not doc.get("pagesContent") and doc.get("diskPath") and self.config.profile != "cloud":
                data = await asyncio.to_thread(Path(doc["diskPath"]).read_bytes)
                doc["pagesContent"] = await asyncio.to_thread(extract_document, data, doc["type"])
            if not doc.get("pagesContent"):
                raise AppError(400, "Delete this file and upload it again. No readable source was saved.")
            try:
                return await self.process(doc)
            except Exception as error:
                return await self.fail(doc, error)
        return await self.lock(user_id, operation)

    async def remove(self, identifier, user_id):
        async def operation():
            doc = await self.store.get("documents", identifier, user_id)
            if not doc:
                raise AppError(404, "Document not found.")
            await self.store.put("documents", {**doc, "status": "deleting", "updatedAt": iso_now()})
            await self.rag.remove(user_id, identifier, doc.get("vectorCollection"))
            await self.store.remove("documents", identifier, user_id)
        return await self.lock(user_id, operation)
