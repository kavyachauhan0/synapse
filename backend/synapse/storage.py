"""MongoDB and Redis adapters; keep existing collection/record formats."""
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from pymongo import AsyncMongoClient, ReturnDocument
from pymongo.errors import DuplicateKeyError
from redis.asyncio import Redis

UTC = timezone.utc


def now_ms():
    return int(datetime.now(UTC).timestamp() * 1000)


def iso_now():
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def clean(record):
    return {k: v for k, v in record.items() if k not in {"_id", "expireAt"}} if record else None


class MongoStore:
    def __init__(self, client, database):
        self.client, self.db = client, database

    @classmethod
    async def connect(cls, uri):
        client = AsyncMongoClient(uri, serverSelectionTimeoutMS=5000, connectTimeoutMS=5000,
                                  socketTimeoutMS=20000, maxPoolSize=5, minPoolSize=0, maxIdleTimeMS=30000)
        try:
            db = client.get_default_database(default="synapse")
            await client.admin.command("ping")
            store = cls(client, db)
            for name in ("users", "sessions", "documents", "conversations", "messages", "leases", "quotas"):
                await db[name].create_index("id", unique=True)
            await db.users.create_index("email", unique=True)
            await db.documents.create_index([("userId", 1), ("hash", 1)], unique=True)
            for name in ("sessions", "leases", "quotas"):
                await db[name].create_index("expireAt" if name == "sessions" else "expiresAt", expireAfterSeconds=0)
            for name in ("documents", "conversations", "messages", "sessions"):
                await db[name].create_index("userId")
            return store
        except BaseException:
            await client.close()
            raise

    def query(self, kind, identifier=None, owner=None):
        query = {} if identifier is None else {"email" if kind == "users" else "id": identifier}
        if owner is not None:
            query["id" if kind == "users" else "userId"] = owner
        return query

    async def get(self, kind, identifier, owner=None):
        return clean(await self.db[kind].find_one(self.query(kind, identifier, owner)))

    async def list(self, kind, owner=None):
        return [clean(record) async for record in self.db[kind].find(self.query(kind, owner=owner))]

    async def put(self, kind, record):
        data = dict(record)
        if kind == "sessions":
            data["expireAt"] = datetime.fromtimestamp(data["expiresAt"] / 1000, UTC)
        query = {"id": record["id"]}
        if kind != "users":
            query["userId"] = record.get("userId")
        await self.db[kind].replace_one(query, data, upsert=True)
        return record

    async def remove(self, kind, identifier, owner=None):
        await self.db[kind].delete_one(self.query(kind, identifier, owner))

    async def create_user(self, user):
        try:
            await self.db.users.insert_one(dict(user))
            return True
        except DuplicateKeyError:
            return False

    async def claim_lease(self, identifier, seconds=240):
        token, now = str(uuid4()), datetime.now(UTC)
        try:
            result = await self.db.leases.find_one_and_update(
                {"id": identifier, "expiresAt": {"$lte": now}},
                {"$set": {"token": token, "expiresAt": now + timedelta(seconds=seconds)}},
                upsert=True, return_document=ReturnDocument.AFTER)
            return result["token"]
        except DuplicateKeyError:
            return None

    async def release_lease(self, identifier, token):
        await self.db.leases.delete_one({"id": identifier, "token": token})

    async def consume_quota(self, identifier, maximum):
        try:
            value = await self.db.quotas.find_one_and_update({"id": identifier},
                {"$inc": {"count": 1}, "$setOnInsert": {"expiresAt": datetime.now(UTC) + timedelta(days=2)}},
                upsert=True, return_document=ReturnDocument.AFTER)
        except DuplicateKeyError:
            value = await self.db.quotas.find_one_and_update({"id": identifier}, {"$inc": {"count": 1}}, return_document=ReturnDocument.AFTER)
        return value["count"] <= maximum

    async def expired_guests(self, limit=2):
        return [clean(user) async for user in self.db.users.find({"kind": "guest", "expiresAt": {"$lt": now_ms()}}).limit(limit)]

    async def ping(self):
        await self.client.admin.command("ping")
        return True

    async def close(self):
        await self.client.close()


class Cache:
    def __init__(self, client=None, prefix="synapse:"):
        self.client, self.prefix = client, prefix

    @classmethod
    async def connect(cls, config):
        if not config.redis_url and config.profile == "cloud":
            return cls()
        client = Redis.from_url(config.redis_url, socket_connect_timeout=3, socket_timeout=3, decode_responses=True)
        try:
            await client.ping()
            return cls(client, config.cache_prefix)
        except Exception:
            await client.aclose()
            if config.profile == "cloud":
                return cls()
            raise

    async def get(self, key):
        if self.client:
            try:
                value = await self.client.get(self.prefix + key)
                return json.loads(value) if value else None
            except Exception:
                return None

    async def set(self, key, value, seconds=900):
        if self.client:
            try:
                await self.client.set(self.prefix + key, json.dumps(value, ensure_ascii=False), ex=seconds)
            except Exception:
                pass  # Cloud mode stays available without caching.

    async def ping(self):
        return bool(await self.client.ping()) if self.client else False

    async def close(self):
        if self.client:
            await self.client.aclose()
