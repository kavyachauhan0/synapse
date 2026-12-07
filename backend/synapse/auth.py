"""JWT cookie sessions compatible with the existing JavaScript deployment."""
import asyncio
import logging
from uuid import uuid4

import jwt

from .errors import AppError
from .storage import iso_now, now_ms

COOKIE_NAME = "synapse_session"
EXPIRED = "Your workspace has expired. Start a new demo to continue."
logger = logging.getLogger("synapse")


def public_user(user):
    fields = {"guest": True, "expiresAt": user["expiresAt"]} if user.get("kind") == "guest" else {"email": user["email"]}
    return {"id": user["id"], "name": user["name"], **fields}


async def authenticate(request, runtime):
    try:
        payload = jwt.decode(request.cookies.get(COOKIE_NAME, ""), runtime.config.secret, algorithms=["HS256"],
                             issuer="synapse", audience="synapse-local", options={"require": ["exp", "sub", "jti"]})
    except jwt.PyJWTError as error:
        raise AppError(401, EXPIRED) from error
    try:
        session = await runtime.store.get("sessions", payload["jti"], payload["sub"])
        if not session or session["expiresAt"] <= now_ms():
            raise AppError(401, EXPIRED)
        user = await runtime.store.get("users", session["email"], payload["sub"])
        if not user or (user.get("kind") == "guest" and user["expiresAt"] <= now_ms()):
            raise AppError(401, EXPIRED)
        return public_user(user), payload["jti"]
    except AppError:
        raise
    except Exception as error:
        raise AppError(503, "The workspace database is temporarily unavailable. Please try again.") from error


async def sign_in(response, user, runtime):
    identifier = str(uuid4())
    expires = user["expiresAt"] if user.get("kind") == "guest" else now_ms() + 7 * 86400000
    await runtime.store.put("sessions", {"id": identifier, "userId": user["id"], "email": user["email"], "expiresAt": expires})
    for session in await runtime.store.list("sessions", user["id"]):
        if session["expiresAt"] < now_ms():
            await runtime.store.remove("sessions", session["id"], user["id"])
    token = jwt.encode({"sub": user["id"], "jti": identifier, "iss": "synapse", "aud": "synapse-local",
                        "iat": now_ms() // 1000, "exp": expires // 1000}, runtime.config.secret, algorithm="HS256")
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite="strict", secure=runtime.config.secure_cookie,
                        max_age=max(1, (expires - now_ms()) // 1000), path="/")


async def create_guest(runtime):
    store = runtime.store
    token = await store.claim_lease("cleanup:guests", 120)
    if token:
        try:
            for user in await store.expired_guests(2):
                for doc in await store.list("documents", user["id"]):
                    await runtime.rag.remove(user["id"], doc["id"], doc.get("vectorCollection"))
                for kind in ("documents", "messages", "conversations", "sessions"):
                    for record in await store.list(kind, user["id"]):
                        await store.remove(kind, record["id"], user["id"])
                await store.remove("users", user["email"], user["id"])
        except Exception:
            logger.warning("Expired guest cleanup deferred")
        finally:
            await asyncio.shield(store.release_lease("cleanup:guests", token))
    if runtime.config.profile == "cloud" and not await store.consume_quota(f"guests:{iso_now()[:10]}", 100):
        raise AppError(429, "The shared demo workspace allowance has been reached. Please try again tomorrow.")
    identifier = str(uuid4())
    user = {"id": identifier, "name": "Guest workspace", "email": f"guest-{identifier}@demo.synapse.invalid",
            "passwordHash": "guest-login-disabled", "kind": "guest",
            "expiresAt": now_ms() + runtime.config.workspace_hours * 3600000, "createdAt": iso_now()}
    await store.create_user(user)
    return user
