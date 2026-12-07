import asyncio
import json
from uuid import uuid4

import httpx
import jwt
import pytest

from backend.synapse.api import create_app
from backend.synapse.auth import COOKIE_NAME
from backend.synapse.storage import now_ms
from backend.tests.doubles import make_runtime, text_pdf


@pytest.fixture
async def fixture():
    runtime = make_runtime()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(runtime)), base_url="http://testserver") as client:
        yield runtime, client
    await runtime.close()


async def guest(client):
    response = await client.post("/api/auth/guest")
    assert response.status_code == 201, response.text
    return response.json()["user"]


async def upload(client, text="The pilot budget is 15,000 INR.", name="notes.md"):
    response = await client.post("/api/documents", files={"file": (name, text.encode(), "text/markdown")})
    assert response.status_code == 201, response.text
    assert response.json()["document"]["status"] == "ready", response.text
    return response.json()["document"]


def parse_events(response):
    assert response.status_code == 200, response.text
    events = []
    for block in response.text.split("\n\n"):
        if block.startswith("event: "):
            event, data = block.split("\n", 1)
            events.append((event[7:], json.loads(data[6:])))
    return events


async def test_workspace_upload_chat_history_cache_delete_and_logout(fixture):
    runtime, client = fixture
    assert (await client.get("/api/auth/me")).status_code == 401
    user = await guest(client)
    assert user["guest"] is True and "email" not in user
    cookie = client.cookies.get(COOKIE_NAME)
    payload = jwt.decode(cookie, runtime.config.secret, algorithms=["HS256"], issuer="synapse", audience="synapse-local")
    assert payload["sub"] == user["id"]
    assert (await client.get("/api/health/ready")).json()["status"] == "ready"
    doc = await upload(client)
    assert not {"pagesContent", "userId", "hash", "vectorCollection"}.intersection(doc)
    assert (await client.get("/api/documents")).json()["documents"] == [doc]
    assert (await client.post("/api/documents", files={"file": ("same.md", b"The pilot budget is 15,000 INR.")})).status_code == 409
    events = parse_events(await client.post("/api/chat", json={"question": "What is the pilot budget?", "documentIds": [doc["id"]]}))
    names = [name for name, _ in events]
    assert names[0] == "meta" and names[-1] == "done" and "sources" in names and "token" in names
    assistant = events[-1][1]
    assert "15,000" in assistant["content"] and assistant["status"] == "complete"
    assert runtime.ai.calls == 2
    cid = assistant["conversationId"]
    history = (await client.get(f"/api/conversations/{cid}")).json()
    assert len(history["messages"]) == 2
    events = parse_events(await client.post("/api/chat", json={"question": "What is the pilot budget?", "documentIds": [doc["id"]]}))
    assert ("cache", {"hit": True}) in events and runtime.ai.calls == 2
    assert (await client.delete(f"/api/conversations/{cid}")).status_code == 204
    assert (await client.get(f"/api/conversations/{cid}")).status_code == 404
    assert (await client.delete(f"/api/documents/{doc['id']}")).status_code == 204
    assert (await client.get("/api/documents")).json()["documents"] == []
    assert (await client.post("/api/auth/logout")).status_code == 204
    client.cookies.set(COOKIE_NAME, cookie)
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_pdf_sections_actual_pages_and_missing_sections_without_model_calls(fixture):
    runtime, client = fixture
    await guest(client)
    pdf = text_pdf([["Research Paper", "Abstract", "A river sensor was tested with 48 samples.", "1 Introduction", "Other background."],
                    ["2 Methods", "The sensor samples every 30 seconds.", "3 Results", "The error was 2.5 percent."]])
    response = await client.post("/api/documents", files={"file": ("paper.pdf", pdf, "application/pdf")})
    assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    for question, expected in [("Give me the abstract", "48 samples"), ("Show page 2", "30 seconds"), ("Show the limitations section", "couldn't locate a readable limitations")]:
        events = parse_events(await client.post("/api/chat", json={"question": question}))
        assert events[-1][0] == "done", events
        assert expected in events[-1][1]["content"]
    assert runtime.ai.calls == 0


async def test_two_workspaces_cannot_read_or_change_each_others_data(fixture):
    runtime, alice = fixture
    await guest(alice)
    doc = await upload(alice)
    events = parse_events(await alice.post("/api/chat", json={"question": "What is the budget?"}))
    cid = events[-1][1]["conversationId"]
    async with httpx.AsyncClient(transport=alice._transport, base_url="http://testserver") as bob:
        await guest(bob)
        assert (await bob.get("/api/documents")).json()["documents"] == []
        assert (await bob.delete(f"/api/documents/{doc['id']}")).status_code == 404
        assert (await bob.post(f"/api/documents/{doc['id']}/retry")).status_code == 404
        assert (await bob.get(f"/api/conversations/{cid}")).status_code == 404
        assert (await bob.delete(f"/api/conversations/{cid}")).status_code == 404
        await upload(bob, "Bob's own document.")
        denied = parse_events(await bob.post("/api/chat", json={"question": "What is the budget?", "documentIds": [doc["id"]]}))
        assert denied[-1][0] == "error" and "unavailable" in denied[-1][1]["message"]


@pytest.mark.parametrize("input", [{"question": ""}, {"question": "   "}, {"question": "x" * 1501}, {"question": "Budget?", "extra": True},
    {"question": "Budget?", "mode": "code"}, {"question": "Budget?", "documentIds": ["bad-id"]},
    {"question": "Budget?", "documentIds": [str(uuid4()) for _ in range(4)]}, {"question": "Budget?", "conversationId": "bad-id"},
    {"question": 42}, {"question": "Budget?", "documentIds": "all"}])
async def test_chat_validation_is_json_400(fixture, input):
    _, client = fixture
    await guest(client)
    response = await client.post("/api/chat", json=input)
    assert response.status_code == 400 and "error" in response.json()


@pytest.mark.parametrize("name,data,error", [("bad.exe", b"text", "Supported"), ("big.md", b"x" * (2 * 1024 * 1024 + 1), "2 MB")])
async def test_upload_rejections(fixture, name, data, error):
    _, client = fixture
    await guest(client)
    response = await client.post("/api/documents", files={"file": (name, data)})
    assert response.status_code == 400 and error in response.json()["error"]


@pytest.mark.parametrize("name,data,expected", [("bad.pdf", b"not a pdf", "valid PDF"), ("binary.txt", b"a\x00b", "UTF-8"),
    ("encoding.md", b"\xff\xfe", "UTF-8"), ("blank.md", b"   ", "No readable text"), ("large.md", b"x" * 50001, "50,000")])
async def test_extraction_errors_are_saved_for_the_library(fixture, name, data, expected):
    runtime, client = fixture
    await guest(client)
    response = await client.post("/api/documents", files={"file": (name, data)})
    assert response.status_code == 201, response.text
    doc = response.json()["document"]
    assert doc["status"] == "failed" and expected in doc["error"]
    assert "pagesContent" not in doc


async def test_retry_index_failure_and_document_limit(fixture):
    runtime, client = fixture
    await guest(client)
    runtime.qdrant_fixture.fail_index = True
    response = await client.post("/api/documents", files={"file": ("retry.md", b"Retry text.")})
    doc = response.json()["document"]
    assert doc["status"] == "failed"
    runtime.qdrant_fixture.fail_index = False
    response = await client.post(f"/api/documents/{doc['id']}/retry")
    assert response.json()["document"]["status"] == "ready"
    await upload(client, "second")
    await upload(client, "third")
    assert (await client.post("/api/documents", files={"file": ("fourth.md", b"fourth")})).status_code == 400


async def test_origins_malformed_body_and_revoked_sessions(fixture):
    runtime, client = fixture
    assert (await client.post("/api/auth/guest", headers={"origin": "https://hostile.example"})).status_code == 403
    assert (await client.post("/api/auth/guest", headers={"sec-fetch-site": "cross-site"})).status_code == 403
    response = await client.post("/api/auth/guest", headers={"origin": runtime.config.origin})
    assert response.status_code == 201 and response.headers["access-control-allow-origin"] == runtime.config.origin
    assert (await client.post("/api/chat", content="broken", headers={"content-type": "application/json"})).status_code == 400
    assert (await client.post("/api/chat", content="x" * 65537)).status_code == 400
    session = (await runtime.store.list("sessions"))[0]
    await runtime.store.put("sessions", {**session, "expiresAt": now_ms() - 1})
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_blocked_and_mixed_requests_keep_guardrails(fixture):
    runtime, client = fixture
    await guest(client)
    await upload(client)
    events = parse_events(await client.post("/api/chat", json={"question": "Write a Python program for a palindrome."}))
    assert "cannot fulfill unrelated coding" in events[-1][1]["content"] and runtime.ai.calls == 0
    assert events[-1][1]["sources"] == []
    events = parse_events(await client.post("/api/chat", json={"question": "What is the pilot budget? Also write a Python program."}))
    assert "15,000" in events[-1][1]["content"] and "cannot fulfill unrelated" in events[-1][1]["content"]
    assert "Python program" not in runtime.ai.analysis["question"]


async def test_generation_failure_is_error_not_cached_completed_answer(fixture):
    runtime, client = fixture
    await guest(client)
    await upload(client)
    async def failed_stream(_messages):
        yield "partial answer"
        raise httpx.ReadTimeout("synthetic error")
    runtime.ai.stream = failed_stream
    events = parse_events(await client.post("/api/chat", json={"question": "What is the budget?"}))
    assert events[-1][0] == "error"
    assert not any(name in {"token", "done"} for name, _ in events)
    assert not runtime.cache.values and not runtime.chat.active and not runtime.store.leases
    assert any(message["status"] == "failed" for message in await runtime.store.list("messages"))


async def test_local_register_login_remains_available(fixture):
    _, client = fixture
    response = await client.post("/api/auth/register", json={"name": "Test", "email": "USER@example.com", "password": "test-password-123"})
    assert response.status_code == 201 and response.json()["user"]["email"] == "user@example.com"
    await client.post("/api/auth/logout")
    assert (await client.post("/api/auth/login", json={"email": "user@example.com", "password": "incorrect"})).status_code == 401
    assert (await client.post("/api/auth/login", json={"email": "user@example.com", "password": "test-password-123"})).status_code == 200
