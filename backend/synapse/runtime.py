"""Lazy, retryable initialization suitable for an ASGI server or Vercel function."""
import asyncio
import logging
from dataclasses import dataclass

from .ai import AIService
from .chat import ChatService
from .config import read_config
from .documents import DocumentService
from .errors import AppError
from .rag import RagService
from .storage import Cache, MongoStore

logger = logging.getLogger("synapse")


@dataclass
class Runtime:
    config: object
    store: object
    cache: object
    ai: object
    rag: object
    documents: object
    chat: object

    async def close(self):
        await asyncio.gather(self.rag.close(), self.cache.close(), self.store.close(), return_exceptions=True)


async def create_runtime(config=None):
    config = config or read_config()
    resources = []
    try:
        store = await MongoStore.connect(config.mongo_uri)
        resources.append(store)
        cache = await Cache.connect(config)
        resources.append(cache)
        ai = AIService(config)
        rag = RagService(config, ai)
        resources.append(rag)
        await rag.ping()
        documents = DocumentService(config, store, rag)
        chat = ChatService(config, store, rag, ai, cache)
        return Runtime(config, store, cache, ai, rag, documents, chat)
    except BaseException:
        await asyncio.gather(*(resource.close() for resource in reversed(resources)), return_exceptions=True)
        raise


class RuntimeManager:
    def __init__(self, runtime=None):
        self.runtime = runtime
        self.lock = asyncio.Lock()

    async def get(self):
        if self.runtime:
            return self.runtime
        async with self.lock:
            if not self.runtime:
                try:
                    self.runtime = await create_runtime()
                except Exception as error:
                    # Configuration messages name missing keys, never their values.
                    detail = str(error) if isinstance(error, ValueError) else type(error).__name__
                    logger.error("Synapse initialization: %s", detail)
                    raise AppError(503, "The demo is temporarily unavailable. The owner should check the deployment configuration and managed services.") from error
        return self.runtime
