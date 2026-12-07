"""FastAPI REST and SSE endpoints. CamelCase JSON is retained for React clients."""
import asyncio
import json
import logging
import time
from contextlib import asynccontextmanager, suppress
from typing import Literal
from uuid import UUID, uuid4

import bcrypt
import regex as re
from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.datastructures import Headers, MutableHeaders, UploadFile
from starlette.exceptions import HTTPException

from .auth import COOKIE_NAME, authenticate, create_guest, public_user, sign_in
from .documents import public_document
from .errors import AppError, public_error
from .runtime import RuntimeManager
from .storage import iso_now

logger = logging.getLogger("synapse")


class ChatInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    question: str = Field(min_length=1, max_length=1500)
    mode: Literal["qa", "summarize", "actions"] = "qa"
    conversationId: str | None = None
    documentIds: list[str] = Field(default_factory=list, max_length=3)

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("conversationId")
    @classmethod
    def conversation_uuid(cls, value):
        if value is not None:
            UUID(value)
        return value

    @field_validator("documentIds")
    @classmethod
    def document_uuids(cls, values):
        for value in values:
            UUID(value)
        return values


class LoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        value = value.lower().strip()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address.")
        return value


class RegisterInput(LoginInput):
    name: str = Field(min_length=1, max_length=60)

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("password")
    @classmethod
    def strong_password(cls, value):
        if len(value) < 12 or len(value.encode()) > 72:
            raise ValueError("Use at least 12 characters and at most 72 UTF-8 bytes.")
        return value


class RequestProtection:
    """Origin, bounded body and response headers without buffering SSE responses."""
    def __init__(self, app, manager):
        self.app, self.manager = app, manager

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        config = self.manager.runtime.config if self.manager.runtime else None
        origin = headers.get("origin")
        # Loading configuration does not open network connections.
        if config is None:
            try:
                from .config import read_config
                config = read_config()
            except ValueError:
                pass
        allowed = set(config.allowed_origins or [config.origin]) if config else set()
        if config and not config.secure_cookie:
            allowed.update(("http://localhost:5173", "http://127.0.0.1:5173", "http://" + headers.get("host", "localhost")))
        if scope["method"] not in {"GET", "HEAD", "OPTIONS"} and ((origin and origin not in allowed) or headers.get("sec-fetch-site") == "cross-site"):
            return await JSONResponse({"error": "Request origin is not allowed."}, status_code=403)(scope, receive, send)
        max_body = 2 * 1024 * 1024 + 65536 if headers.get("content-type", "").startswith("multipart/form-data") else 65536
        try:
            declared = int(headers.get("content-length", "0"))
        except ValueError:
            declared = max_body + 1
        if declared > max_body:
            return await JSONResponse({"error": "Files must be 2 MB or smaller." if max_body > 65536 else "The request body is too large."}, status_code=400)(scope, receive, send)
        count = 0
        async def bounded_receive():
            nonlocal count
            message = await receive()
            count += len(message.get("body", b""))
            if count > max_body:
                raise AppError(400, "The request body is too large.")
            return message
        async def protected_send(message):
            if message["type"] == "http.response.start":
                response_headers = MutableHeaders(scope=message)
                response_headers.setdefault("Cache-Control", "no-store")
                response_headers["X-Content-Type-Options"] = "nosniff"
                response_headers["X-Frame-Options"] = "DENY"
                response_headers["Referrer-Policy"] = "no-referrer"
                if config and config.secure_cookie:
                    response_headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
                if origin in allowed:
                    response_headers["Access-Control-Allow-Origin"] = origin
                    response_headers["Access-Control-Allow-Credentials"] = "true"
                    response_headers["Vary"] = "Origin"
            await send(message)
        if scope["method"] == "OPTIONS":
            response = Response(status_code=204, headers={"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Content-Type"})
            return await response(scope, receive, protected_send)
        await self.app(scope, bounded_receive, protected_send)


class RateLimiter:
    def __init__(self):
        self.buckets = {}

    def check(self, request, group, maximum, window):
        now = time.monotonic()
        if len(self.buckets) > 5000:
            self.buckets = {key: value for key, value in self.buckets.items() if value[1] > now}
            if len(self.buckets) > 5000:
                raise AppError(429, "Too many requests. Please try again later.")
        # Vercel supplies this trusted header; local mode uses the socket peer.
        host = request.headers.get("x-vercel-forwarded-for") or (request.client.host if request.client else "unknown")
        key = (group, host)
        count, expires = self.buckets.get(key, (0, now + window))
        if expires <= now:
            count, expires = 0, now + window
        self.buckets[key] = (count + 1, expires)
        if count >= maximum:
            raise AppError(429, "Too many requests. Please try again later.")


def create_app(runtime=None):
    manager, limiter = RuntimeManager(runtime), RateLimiter()

    @asynccontextmanager
    async def lifespan(_app):
        yield
        if manager.runtime:
            await manager.runtime.close()

    app = FastAPI(title="Synapse", version="2.0.0", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.manager = manager
    app.add_middleware(RequestProtection, manager=manager)

    @app.exception_handler(AppError)
    async def app_error(_request, error):
        return JSONResponse({"error": public_error(error)}, status_code=error.status)

    @app.exception_handler(RequestValidationError)
    async def invalid_input(_request, error):
        messages = [f"{'.'.join(str(x) for x in item['loc'][1:]) or 'Request'}: {item['msg']}" for item in error.errors()]
        return JSONResponse({"error": " ".join(messages)}, status_code=400)

    @app.exception_handler(HTTPException)
    async def http_error(_request, error):
        return JSONResponse({"error": "API endpoint not found." if error.status_code == 404 else str(error.detail)}, status_code=error.status_code)

    @app.exception_handler(Exception)
    async def unexpected_error(_request, error):
        logger.error("API request failed: %s", type(error).__name__)
        return JSONResponse({"error": public_error(error)}, status_code=500)

    async def get_runtime():
        return await manager.get()

    async def current_session(request: Request, runtime=Depends(get_runtime)):
        user, session_id = await authenticate(request, runtime)
        return runtime, user, session_id

    @app.get("/api/health/live")
    async def live():
        return {"status": "alive"}

    @app.get("/api/health")
    @app.get("/api/health/ready")
    async def health(request: Request, runtime=Depends(get_runtime)):
        checks = await asyncio.gather(runtime.ai.health(), runtime.store.ping(), runtime.cache.ping(), runtime.rag.ping(), return_exceptions=True)
        ai = checks[0] if isinstance(checks[0], dict) else {"connected": False, "models": [], "chatReady": False, "embeddingsReady": False}
        database, cache, vectors = [value is True for value in checks[1:]]
        config = runtime.config
        ready = database and vectors and (config.profile == "cloud" or cache) and all(ai.get(key) for key in ("connected", "chatReady", "embeddingsReady"))
        data = {"status": "ready" if ready else "degraded", "storageMode": "services", "profile": config.profile,
                "language": "Python", "stack": {"database": "MongoDB", "vectors": "Qdrant", "cache": "Redis", "orchestration": "LangGraph", "ai": "LangChain + " + ("Groq" if config.profile == "cloud" else "Ollama")},
                "limits": {"uploadMB": 2, "documents": 3, "characters": 50000, "pdfPages": 25, "workspaceHours": 24},
                "chatModel": config.chat_model, "embedModel": config.embed_model, "ai": ai,
                "services": {"database": database, "cache": cache, "vectors": vectors}}
        if config.profile != "cloud":
            data["ollama"] = ai
        return JSONResponse(data, status_code=503 if request.url.path.endswith("/ready") and not ready else 200)

    @app.post("/api/auth/guest")
    async def guest(request: Request, runtime=Depends(get_runtime)):
        limiter.check(request, "auth", 30, 900)
        user = await create_guest(runtime)
        response = JSONResponse({"user": public_user(user)}, status_code=201)
        await sign_in(response, user, runtime)
        return response

    @app.post("/api/auth/register")
    async def register(input: RegisterInput, request: Request, runtime=Depends(get_runtime)):
        if runtime.config.profile == "cloud":
            raise AppError(404, "API endpoint not found.")
        limiter.check(request, "auth", 30, 900)
        hashed = await asyncio.to_thread(bcrypt.hashpw, input.password.encode(), bcrypt.gensalt(rounds=12))
        user = {"id": str(uuid4()), "name": input.name, "email": input.email, "passwordHash": hashed.decode(), "createdAt": iso_now()}
        if not await runtime.store.create_user(user):
            raise AppError(409, "An account with this email already exists.")
        response = JSONResponse({"user": public_user(user)}, status_code=201)
        await sign_in(response, user, runtime)
        return response

    @app.post("/api/auth/login")
    async def login(input: LoginInput, request: Request, runtime=Depends(get_runtime)):
        if runtime.config.profile == "cloud":
            raise AppError(404, "API endpoint not found.")
        limiter.check(request, "auth", 30, 900)
        user = await runtime.store.get("users", input.email)
        hashed = (user or {}).get("passwordHash", "$2b$12$KIXxPI1S7U9bwY4kDcMTyeHFQNsM2rdlpJgRLOpx2qs1cD1vJYaxC")
        try:
            valid = len(input.password.encode()) <= 72 and await asyncio.to_thread(bcrypt.checkpw, input.password.encode(), hashed.encode())
        except ValueError:
            valid = False
        if not user or not valid:
            raise AppError(401, "Email or password is incorrect.")
        response = JSONResponse({"user": public_user(user)})
        await sign_in(response, user, runtime)
        return response

    @app.get("/api/auth/me")
    async def me(session=Depends(current_session)):
        return {"user": session[1]}

    @app.post("/api/auth/logout")
    async def logout(session=Depends(current_session)):
        runtime, user, identifier = session
        await runtime.store.remove("sessions", identifier, user["id"])
        response = Response(status_code=204)
        response.delete_cookie(COOKIE_NAME, httponly=True, samesite="strict", secure=runtime.config.secure_cookie, path="/")
        return response

    @app.get("/api/documents")
    async def list_documents(session=Depends(current_session)):
        runtime, user, _ = session
        documents = sorted(await runtime.store.list("documents", user["id"]), key=lambda doc: doc["createdAt"], reverse=True)
        return {"documents": [public_document(doc) for doc in documents]}

    @app.post("/api/documents")
    async def upload(request: Request, session=Depends(current_session)):
        runtime, user, _ = session
        limiter.check(request, "upload", 30, 60)
        try:
            async with request.form(max_files=1, max_fields=0, max_part_size=runtime.config.max_upload_bytes) as form:
                items = list(form.multi_items())
                if len(items) != 1 or items[0][0] != "file" or not isinstance(items[0][1], UploadFile):
                    raise AppError(400, "Upload one file using the file field.")
                file = items[0][1]
                if not re.search(r"\.(pdf|txt|md)$", file.filename or "", re.I):
                    raise AppError(400, "Supported files: PDF, TXT, and Markdown.")
                data = await file.read(runtime.config.max_upload_bytes + 1)
                async with asyncio.timeout(240):
                    document = await runtime.documents.upload(file.filename, data, user["id"])
            return JSONResponse({"document": document}, status_code=201)
        except HTTPException as error:
            raise AppError(400, "Upload one file at a time, using the file field.") from error

    @app.post("/api/documents/{identifier}/retry")
    async def retry_document(identifier: str, session=Depends(current_session)):
        runtime, user, _ = session
        async with asyncio.timeout(240):
            return {"document": await runtime.documents.retry(identifier, user["id"])}

    @app.delete("/api/documents/{identifier}")
    async def delete_document(identifier: str, session=Depends(current_session)):
        runtime, user, _ = session
        await runtime.documents.remove(identifier, user["id"])
        return Response(status_code=204)

    @app.get("/api/conversations")
    async def conversations(session=Depends(current_session)):
        runtime, user, _ = session
        return {"conversations": sorted(await runtime.store.list("conversations", user["id"]), key=lambda item: item["updatedAt"], reverse=True)}

    @app.get("/api/conversations/{identifier}")
    async def get_conversation(identifier: str, session=Depends(current_session)):
        runtime, user, _ = session
        conversation = await runtime.store.get("conversations", identifier, user["id"])
        if not conversation:
            raise AppError(404, "Conversation not found.")
        messages = sorted([message for message in await runtime.store.list("messages", user["id"]) if message["conversationId"] == identifier], key=lambda item: item["createdAt"])
        return {"conversation": conversation, "messages": messages}

    @app.delete("/api/conversations/{identifier}")
    async def delete_conversation(identifier: str, session=Depends(current_session)):
        runtime, user, _ = session
        if user["id"] in runtime.chat.active:
            raise AppError(409, "Stop the running answer before deleting a conversation.")
        lease = await runtime.store.claim_lease(f"chat:{user['id']}", 280)
        if not lease:
            raise AppError(409, "Stop the running answer before deleting a conversation.")
        try:
            if not await runtime.store.get("conversations", identifier, user["id"]):
                raise AppError(404, "Conversation not found.")
            for message in await runtime.store.list("messages", user["id"]):
                if message["conversationId"] == identifier:
                    await runtime.store.remove("messages", message["id"], user["id"])
            await runtime.store.remove("conversations", identifier, user["id"])
        finally:
            await asyncio.shield(runtime.store.release_lease(f"chat:{user['id']}", lease))
        return Response(status_code=204)

    @app.post("/api/chat")
    async def chat(input: ChatInput, request: Request, session=Depends(current_session)):
        runtime, user, _ = session
        limiter.check(request, "chat", 60, 3600)

        async def events():
            queue = asyncio.Queue()
            def emit(event, data):
                queue.put_nowait(f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n")
            async def generate():
                try:
                    async with asyncio.timeout(240):
                        await runtime.chat.run(input.model_dump(exclude_none=True), user["id"], emit)
                except asyncio.CancelledError:
                    raise
                except Exception as error:
                    logger.warning("Chat failed: %s", type(error).__name__)
                    emit("error", {"message": public_error(error)})
                finally:
                    queue.put_nowait(None)
            task = asyncio.create_task(generate())
            try:
                while True:
                    try:
                        event = await asyncio.wait_for(queue.get(), timeout=15)
                    except TimeoutError:
                        yield ": heartbeat\n\n"
                        continue
                    if event is None:
                        break
                    yield event
            finally:
                if not task.done():
                    task.cancel()
                with suppress(asyncio.CancelledError):
                    await task
        return StreamingResponse(events(), media_type="text/event-stream", headers={
            "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"})

    @app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
    async def unknown_api(path: str):
        raise AppError(404, "API endpoint not found.")

    # Vercel serves these assets itself; local `npm start` can serve a built SPA.
    from .config import ROOT
    frontend = ROOT / "frontend/dist"
    if (frontend / "index.html").exists():
        @app.get("/{path:path}")
        async def frontend_page(path: str):
            target = (frontend / path).resolve()
            if target.is_relative_to(frontend.resolve()) and target.is_file():
                return FileResponse(target)
            return FileResponse(frontend / "index.html")

    return app


app = create_app()
