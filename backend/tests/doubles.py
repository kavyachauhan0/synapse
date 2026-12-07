"""Explicit test doubles, not runtime fallbacks."""
from copy import deepcopy
from uuid import uuid4

import httpx

from backend.synapse.chat import ChatService
from backend.synapse.config import Config
from backend.synapse.documents import DocumentService
from backend.synapse.rag import RagService
from backend.synapse.runtime import Runtime
from backend.synapse.storage import now_ms


class MemoryStore:
    def __init__(self):
        self.records, self.leases, self.quotas = {}, {}, {}

    async def get(self, kind, identifier, owner=None):
        record = self.records.get((kind, identifier))
        return deepcopy(record) if record and (owner is None or record.get("userId", record.get("id")) == owner) else None

    async def list(self, kind, owner=None):
        return [deepcopy(record) for (collection, _), record in self.records.items() if collection == kind and (owner is None or record.get("userId", record.get("id")) == owner)]

    async def put(self, kind, record):
        self.records[(kind, record["email"] if kind == "users" else record["id"])] = deepcopy(record)
        return record

    async def create_user(self, user):
        if await self.get("users", user["email"]):
            return False
        await self.put("users", user)
        return True

    async def remove(self, kind, identifier, owner=None):
        if await self.get(kind, identifier, owner):
            self.records.pop((kind, identifier))

    async def claim_lease(self, identifier, seconds=240):
        old = self.leases.get(identifier)
        if old and old[1] > now_ms():
            return None
        token = str(uuid4())
        self.leases[identifier] = (token, now_ms() + seconds * 1000)
        return token

    async def release_lease(self, identifier, token):
        if self.leases.get(identifier, (None,))[0] == token:
            del self.leases[identifier]

    async def consume_quota(self, identifier, maximum):
        self.quotas[identifier] = self.quotas.get(identifier, 0) + 1
        return self.quotas[identifier] <= maximum

    async def expired_guests(self, limit=2):
        return [user for user in await self.list("users") if user.get("kind") == "guest" and user["expiresAt"] < now_ms()][:limit]

    async def ping(self):
        return True

    async def close(self):
        pass


class MemoryCache:
    def __init__(self):
        self.values = {}

    async def get(self, key):
        return deepcopy(self.values.get(key))

    async def set(self, key, value):
        self.values[key] = deepcopy(value)

    async def ping(self):
        return True

    async def close(self):
        pass


class ControlledAI:
    def __init__(self, output="The pilot budget is 15,000 INR [1]."):
        self.output, self.calls, self.messages = output, 0, []

    async def analyze(self, **data):
        self.calls += 1
        self.analysis = data
        return "Use only the supplied evidence."

    async def stream(self, messages):
        self.calls += 1
        self.messages = messages
        yield self.output[:15]
        yield self.output[15:]

    async def embed(self, texts):
        return [[1., 0., 0.] for _ in texts]

    async def health(self):
        return {"connected": True, "chatReady": True, "embeddingsReady": True, "models": ["controlled-model"]}


class QdrantFixture:
    def __init__(self):
        self.collections, self.requests = {}, []
        self.semantic_score = .9
        self.fail_index = False

    @staticmethod
    def matches(point, condition):
        for item in condition.get("must", []):
            value = point["payload"]
            for key in item["key"].split("."):
                value = value.get(key)
            match = item["match"]
            if (value not in match["any"]) if "any" in match else (value != match["value"]):
                return False
        return True

    def handle(self, request):
        import json
        path, method = request.url.path, request.method
        body = json.loads(request.content) if request.content else {}
        self.requests.append((method, path, deepcopy(body)))
        parts = path.strip("/").split("/")
        name = parts[1] if len(parts) > 1 else None
        result = {}
        if path == "/collections":
            result = {"collections": [{"name": name} for name in self.collections]}
        elif parts[-1] == "exists":
            result = {"exists": name in self.collections}
        elif len(parts) == 2 and method == "PUT":
            self.collections[name] = {"config": {"params": body}, "points": {}}
        elif len(parts) == 2 and method == "GET":
            result = {"config": self.collections[name]["config"]}
        elif len(parts) == 2 and method == "DELETE":
            del self.collections[name]
        elif parts[-1] == "index":
            pass
        elif parts[-1] == "points" and method == "PUT":
            if self.fail_index:
                return httpx.Response(503, json={"status": {"error": "fixture failure"}})
            for point in body["points"]:
                self.collections[name]["points"][point["id"]] = point
        elif parts[-1] == "query":
            points = self.collections.get(name, {"points": {}})["points"].values()
            result = {"points": [{**point, "score": self.semantic_score} for point in points if self.matches(point, body["filter"])][:body["limit"]]}
        elif parts[-1] == "delete":
            points = self.collections[name]["points"]
            self.collections[name]["points"] = {key: point for key, point in points.items() if not self.matches(point, body["filter"])}
        else:
            raise AssertionError(f"Unexpected fixture request: {method} {path}")
        return httpx.Response(200, json={"result": result, "status": "ok"})


def make_runtime(*, cloud=False, output="The pilot budget is 15,000 INR [1]."):
    config = Config(profile="cloud" if cloud else "local", secret="isolated-test-signing-secret-at-least-32-characters",
                    origin="http://127.0.0.1:5173", embed_model="controlled-embeddings", chat_model="controlled-model")
    store, cache, ai, qdrant = MemoryStore(), MemoryCache(), ControlledAI(output), QdrantFixture()
    client = httpx.AsyncClient(base_url="https://isolated.qdrant.invalid", transport=httpx.MockTransport(qdrant.handle))
    rag = RagService(config, ai, client)
    runtime = Runtime(config, store, cache, ai, rag, DocumentService(config, store, rag), ChatService(config, store, rag, ai, cache))
    runtime.qdrant_fixture = qdrant
    return runtime


def text_pdf(pages):
    """Synthetic PDF with text; no network, OCR or external PDF libraries needed."""
    objects, children = ["<< /Type /Catalog /Pages 2 0 R >>", ""], []
    for lines in pages:
        page, stream = len(objects) + 1, len(objects) + 2
        children.append(f"{page} 0 R")
        def escape(value):
            return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        text = "\n".join(("T* " if i else "") + f"({escape(line)}) Tj" for i, line in enumerate(lines))
        content = f"BT /F1 10 Tf 45 780 Td 13 TL {text} ET"
        objects += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 {2 + len(pages) * 2 + 1} 0 R >> >> /Contents {stream} 0 R >>",
                    f"<< /Length {len(content.encode())} >>\nstream\n{content}\nendstream"]
    objects[1] = f"<< /Type /Pages /Count {len(pages)} /Kids [{' '.join(children)}] >>"
    objects += ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    pdf, offsets = "%PDF-1.4\n", []
    for i, value in enumerate(objects):
        offsets.append(len(pdf.encode()))
        pdf += f"{i + 1} 0 obj\n{value}\nendobj\n"
    xref = len(pdf.encode())
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n" + "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    pdf += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    return pdf.encode()
