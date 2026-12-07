"""Async LangChain chat models; Qdrant generates embeddings in the cloud."""
import asyncio
import json
import math

import httpx
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_groq import ChatGroq
from langchain_ollama import ChatOllama, OllamaEmbeddings

from .errors import AppError
from .guardrails import SCOPE_RULES


def message_text(content):
    return content if isinstance(content, str) else "".join(part.get("text", "") for part in content if isinstance(part, dict))


class AIService:
    def __init__(self, config):
        self.config = config
        self.cloud = config.profile == "cloud"
        self.reasoning = self.cloud and config.chat_model.startswith("openai/gpt-oss-")

    def model(self, tokens=None):
        tokens = tokens or (1200 if self.reasoning else 550 if self.cloud else 700)
        if self.cloud:
            return ChatGroq(model=self.config.chat_model, api_key=self.config.groq_api_key, temperature=.1,
                            max_tokens=tokens, max_retries=0, timeout=self.config.model_timeout,
                            **({"reasoning_effort": "low"} if self.reasoning else {}))
        return ChatOllama(model=self.config.chat_model, base_url=self.config.ollama_url,
                          temperature=.1, num_ctx=8192, num_predict=tokens, num_gpu=self.config.num_gpu,
                          keep_alive="5m", client_kwargs={"timeout": self.config.model_timeout})

    async def analyze(self, *, question, mode, sources, analysis):
        system = f"You are the evidence analyst in a document research system. {SCOPE_RULES} Produce a short public evidence brief, not hidden reasoning. Identify relevant facts, exact people, dates, and gaps for the writer. Use only supplied evidence and citation numbers. Never invent missing information. Keep your brief under 100 words."
        evidence = [{key: value for key, value in source.items() if key in {"citation", "name", "section", "text"}} for source in sources]
        data = {"mode": mode, "question": question, "evidence": evidence, "toolResults": json.dumps(analysis, ensure_ascii=False)[:2200]}
        async with asyncio.timeout(self.config.model_timeout):
            result = await self.model(512 if self.reasoning else 180 if self.cloud else 280).ainvoke([
                SystemMessage(content=system), HumanMessage(content=json.dumps(data, ensure_ascii=False))])
        return message_text(result.content)[:650 if self.cloud else 1800]

    async def embed(self, texts):
        if self.cloud:
            raise AppError(500, "Cloud embeddings are generated inside Qdrant.")
        model = OllamaEmbeddings(model=self.config.embed_model, base_url=self.config.ollama_url,
                                num_gpu=self.config.num_gpu, client_kwargs={"timeout": self.config.model_timeout})
        async with asyncio.timeout(self.config.model_timeout):
            vectors = await model.aembed_documents(texts)
        if len(vectors) != len(texts) or any(not vector or any(not math.isfinite(n) for n in vector) for vector in vectors):
            raise AppError(502, "Ollama returned invalid embeddings.")
        return vectors

    async def stream(self, messages):
        for attempt in range(2 if self.cloud else 1):
            emitted, finish_reason = False, None
            tokens = (2400 if self.reasoning else 1100) if attempt else None
            async with asyncio.timeout(self.config.model_timeout):
                async for part in self.model(tokens).astream(messages):
                    finish_reason = part.response_metadata.get("finish_reason") or part.response_metadata.get("done_reason") or finish_reason
                    content = message_text(part.content)
                    if content:
                        emitted = True
                        yield content
            if not emitted and self.cloud and attempt == 0:
                continue
            if finish_reason in {"length", "max_tokens"}:
                raise AppError(502, "The answer reached its length limit. Ask for a shorter answer or one part at a time.")
            if not emitted:
                raise AppError(502, "The AI returned no answer after its response allowance. Please try a shorter question.")
            return

    async def health(self):
        try:
            async with httpx.AsyncClient(timeout=5) as client:
                if self.cloud:
                    response = await client.get("https://api.groq.com/openai/v1/models", headers={"Authorization": f"Bearer {self.config.groq_api_key}"})
                    response.raise_for_status()
                    models = [item["id"] for item in response.json().get("data", []) if item.get("active", True)]
                    return {"connected": True, "models": [self.config.chat_model], "chatReady": self.config.chat_model in models, "embeddingsReady": True}
                response = await client.get(self.config.ollama_url + "/api/tags")
                response.raise_for_status()
                models = [item["name"] for item in response.json().get("models", [])]
                def has(model):
                    return model in models or (":" not in model and model + ":latest" in models)
                return {"connected": True, "models": models, "chatReady": has(self.config.chat_model), "embeddingsReady": has(self.config.embed_model)}
        except Exception:
            return {"connected": False, "models": [], "chatReady": False, "embeddingsReady": self.cloud}
