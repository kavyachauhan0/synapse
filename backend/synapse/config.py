"""Configuration shared by the ASGI app, development server and evaluation."""
import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / "backend" / ".env", override=False)


@dataclass
class Config:
    profile: str = "local"
    serverless: bool = False
    secret: str = ""
    origin: str = "http://localhost:5173"
    allowed_origins: list[str] = field(default_factory=list)
    secure_cookie: bool = False
    mongo_uri: str = "mongodb://127.0.0.1:27017/synapse"
    redis_url: str | None = "redis://127.0.0.1:6379"
    qdrant_url: str = "http://127.0.0.1:6333"
    qdrant_api_key: str | None = None
    groq_api_key: str | None = None
    chat_model: str = "llama3.2:latest"
    embed_model: str = "nomic-embed-text"
    collection: str = "synapse_docs"
    cache_prefix: str = "synapse:"
    ollama_url: str = "http://127.0.0.1:11434"
    model_timeout: float = 300
    num_gpu: int = 0
    max_upload_bytes: int = 2 * 1024 * 1024
    max_documents: int = 3
    max_characters: int = 50000
    max_chunks: int = 80
    workspace_hours: int = 24
    daily_questions: int = 20
    global_daily_questions: int = 100


def read_config() -> Config:
    serverless = os.getenv("VERCEL", "").lower() in {"1", "true"}
    profile = os.getenv("DEPLOYMENT_MODE", "cloud" if serverless else "local")
    if profile not in {"local", "cloud"}:
        raise ValueError("DEPLOYMENT_MODE must be cloud or local.")
    secret = os.getenv("JWT_SECRET", "")
    if len(secret) < 32:
        raise ValueError("Set JWT_SECRET to a private random value of at least 32 characters.")
    if os.getenv("STORAGE_MODE", "services") != "services":
        raise ValueError("Synapse requires MongoDB, Redis and Qdrant services.")
    if profile == "cloud":
        missing = [key for key in ("MONGO_URI", "QDRANT_URL", "QDRANT_API_KEY", "GROQ_API_KEY") if not os.getenv(key)]
        if missing:
            raise ValueError("Cloud configuration is missing: " + ", ".join(missing))
    host = os.getenv("VERCEL_PROJECT_PRODUCTION_URL") or os.getenv("VERCEL_URL")
    origin = os.getenv("APP_ORIGIN") or (f"https://{host}" if host else "http://localhost:5173")
    origins = list(dict.fromkeys([origin] + [f"https://{os.environ[k]}" for k in ("VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL") if os.getenv(k)]))
    cloud = profile == "cloud"
    embed = os.getenv("CLOUD_EMBED_MODEL", "sentence-transformers/all-minilm-l6-v2") if cloud else os.getenv("EMBED_MODEL", "nomic-embed-text")
    if cloud and embed not in {"sentence-transformers/all-minilm-l6-v2", "intfloat/multilingual-e5-small"}:
        raise ValueError("CLOUD_EMBED_MODEL must be a supported 384-dimensional Qdrant model.")
    config = Config(profile=profile, serverless=serverless, secret=secret, origin=origin,
                    allowed_origins=origins, secure_cookie=serverless or os.getenv("COOKIE_SECURE") == "true",
                    mongo_uri=os.getenv("MONGO_URI", Config.mongo_uri),
                    redis_url=os.getenv("REDIS_URL") if cloud else os.getenv("REDIS_URL", Config.redis_url),
                    qdrant_url=os.getenv("QDRANT_URL", Config.qdrant_url).rstrip("/"),
                    qdrant_api_key=os.getenv("QDRANT_API_KEY"), groq_api_key=os.getenv("GROQ_API_KEY"),
                    chat_model=os.getenv("GROQ_MODEL", "openai/gpt-oss-20b") if cloud else os.getenv("CHAT_MODEL", Config.chat_model),
                    embed_model=embed, collection=os.getenv("QDRANT_COLLECTION", "synapse_docs"),
                    ollama_url=os.getenv("OLLAMA_BASE_URL", Config.ollama_url).rstrip("/"),
                    model_timeout=90 if cloud else float(os.getenv("OLLAMA_TIMEOUT_MS", "300000")) / 1000,
                    num_gpu=int(os.getenv("OLLAMA_NUM_GPU", "0")))
    if serverless and any(value in config.mongo_uri + config.qdrant_url for value in ("localhost", "127.0.0.1", "host.docker.internal")):
        raise ValueError("Vercel requires hosted MongoDB and Qdrant URLs.")
    return config
