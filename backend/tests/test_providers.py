from types import SimpleNamespace

import pytest
from langchain_core.messages import AIMessageChunk

from backend.synapse.ai import AIService
from backend.synapse.config import Config
from backend.synapse.errors import AppError


class StreamModel:
    def __init__(self, chunks):
        self.chunks = chunks

    async def astream(self, _messages):
        for content, reason in self.chunks:
            yield AIMessageChunk(content=content, response_metadata={"finish_reason": reason})


async def test_wholly_empty_writer_retries_once_with_a_larger_budget():
    ai = AIService(Config(profile="cloud", chat_model="openai/gpt-oss-20b", groq_api_key="test-only"))
    calls = []
    def model(tokens=None):
        calls.append(tokens)
        return StreamModel([("", "length")] if len(calls) == 1 else [("Budget [1].", "stop")])
    ai.model = model
    assert "".join([text async for text in ai.stream([])]) == "Budget [1]."
    assert calls == [None, 2400]


async def test_visible_truncation_is_an_error_without_retry():
    ai = AIService(Config(profile="cloud"))
    ai.model = lambda _tokens=None: StreamModel([("Incomplete", "length")])
    with pytest.raises(AppError, match="length limit"):
        _ = [text async for text in ai.stream([])]


def test_cloud_and_local_model_configuration():
    cloud = AIService(Config(profile="cloud", chat_model="openai/gpt-oss-20b", groq_api_key="test-only")).model()
    assert cloud.max_tokens == 1200 and cloud.reasoning_effort == "low" and cloud.max_retries == 0
    local = AIService(Config()).model()
    assert local.model == "llama3.2:latest" and local.num_ctx == 8192 and local.num_predict == 700
