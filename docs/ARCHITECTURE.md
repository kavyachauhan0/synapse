# Architecture

Synapse has two profiles sharing the same FastAPI API, React UI, MongoDB records, document pipeline, and LangGraph workflow.

| Component | Public cloud profile | Local learning profile |
| --- | --- | --- |
| App hosting | Vercel static frontend + Python ASGI function | Vite + Python/Uvicorn |
| Application data | MongoDB Atlas | Configured MongoDB service |
| Vector search | Qdrant Cloud | Configured Qdrant service |
| Embeddings | Qdrant Cloud native MiniLM inference, 384 dimensions | Ollama `nomic-embed-text` |
| Chat | Groq via LangChain; configured as `openai/gpt-oss-20b` | Ollama installed chat model via LangChain |
| Cache | Redis Cloud, optional for availability | Configured Redis service, required at startup |

`VERCEL=1` selects cloud by default. `DEPLOYMENT_MODE` can select a profile explicitly. `backend/synapse/config.py` validates required values. The root `api/index.py` reuses a lazily initialized Python runtime within a warm function; unsuccessful startup is cleared so later requests can retry. MongoDB uses a small connection pool. `vercel.json` builds `frontend/dist`, routes `/api/*` to the function, and routes application pages to the SPA.

## Document ingestion

FastAPI/Starlette parses a bounded multipart upload, which is read into memory. The API validates format/size and acquires a MongoDB library lease for the current user so concurrent uploads cannot bypass workspace limits. It hashes the file to prevent duplicates, records the document, extracts PDF pages or UTF-8 text, and splits text using LangChain's `RecursiveCharacterTextSplitter` (1,000 characters, 150 overlap). Large extractions and image-only scans are rejected with a useful error.

PDF extraction uses Python pypdf, with no Node PDF/canvas dependency. Extracted pages are stored in MongoDB, bounded to 50,000 characters and 80 chunks per file. The original uploaded bytes are not retained. Indexing sends batches to Qdrant and finishes before the upload response returns. Ready status is published only after all batches succeed. A failed attempt removes partial vectors where possible and stores an error. Retry reads saved text from MongoDB, so a fresh Vercel function can handle it. There is no background worker or filesystem persistence requirement.

The Python Qdrant adapter uses HTTPX REST calls, LangChain Document objects and owner filters. Local mode uses Ollama embeddings with search prefixes. Cloud mode sends Qdrant `{ text, model }` inference objects for upsert and query. Qdrant computes the actual dense embeddings remotely. Collections are suffixed with a hash of the embedding model; a dimension mismatch requires a new collection/re-index.

## Retrieval and agent graph

The client provides selected document IDs, never a user ID. The server loads only that workspace's ready documents and passes the authorized set to a LangChain retrieval tool. Every vector query filters both `metadata.userId` and authorized `metadata.documentId`. Source text/page/score are returned as inspectable excerpts.

LangGraph executes a fixed retriever → analyst → reasoner graph. The retriever invokes a scoped LangChain search tool. A small deterministic query router chooses the retrieval strategy:

- **Section requests:** locate common Markdown, numbered, or plain-text headings in authorized saved text. Read until the next peer heading, retaining subsections and page attribution. Abstract lookup also removes recognizable contribution/conference footers. Requests to show or quote a section return extracted text directly, with source references; requests to explain or summarize it use the models. A missing heading gives a clear notice for direct requests. Conceptual questions can use ordinary search if no matching heading exists.
- **Page requests:** read the requested extracted PDF page. Plain-text files do not receive invented page numbers.
- **Ordinary Q&A:** request 12 semantic candidates from Qdrant, retaining vector scores of at least 0.15. Rank saved-text chunks by matched non-stopword terms with inverse document-frequency weights. Combine semantic and keyword ranks using reciprocal-rank fusion, `1 / (60 + rank)`, deduplicate identical passages, and retain up to six sources. Keyword matching helps exact identifiers and weak semantic matches; it is a bounded application-side ranking pass, not Qdrant sparse-vector search or a trained reranker.
- **Summaries/actions:** choose up to eight representative chunks across selected documents. Overviews prioritize conclusions/results and their neighboring chunks, alongside opening, ending and middle material; action mode prioritizes explicit task language. These remain bounded selections rather than exhaustive document reads.

All routes share a 10,000-character context budget. Indexing still uses 1,000-character chunks with 150 overlap; section/page excerpts use up to 2,000 characters with no overlap, and at most 12 excerpts within the shared character budget. Oversized direct sections are marked as partial instead of claimed complete. Header recognition is heuristic and cannot recover text missing from extraction. Explicitly quoted or fully mentioned document titles can narrow the selected corpus; a generic word such as "budget" does not silently remove documents.

The analyst runs the evidence tool and, for generated answers, a separate LangChain model call to produce a short evidence brief. The reasoner streams a second model response using original evidence, the fallible brief and bounded recent history. GPT-OSS uses low reasoning effort, a 512-token analyst budget and a 1,200-token writer budget. A wholly empty hosted writer retries once with a larger budget (2,400 for GPT-OSS); visible truncation is reported as an error rather than cached as complete. Direct section/page quotations and explicit not-found notices skip both model calls. This is controlled tool orchestration, not an autonomous tool-selection loop. Standalone questions search their own text; likely follow-ups include up to two previous user snippets. This heuristic is not a full conversational query-rewriting model.

Model outputs are bounded to limit inference usage. A whole-document exhaustive summary is not guaranteed. Documents/history are treated as untrusted data in prompts; no prompt is a formal guarantee against injection. Prompts also request complete answers to multi-part questions, exact units and conditions, and disclosure of conflicting evidence.

Retrieved context and cited evidence are separate. The graph emits all retrieved passages for the workflow and evaluation, while the UI shows only passages explicitly referenced in the answer under **CITED PASSAGES**. It recognizes common citation bracket variants and ignores the former automatic retrieval-list footer when selecting source chips for older messages. The backend no longer appends references when a model omits citations; completed answers with retrieved context but no recognized citation show a notice. Opening a source shows its full passage for context, not an automatically verified supporting sentence. Citation selection does not establish semantic support for a claim.

Cache pipeline version 10 prevents reuse of answers created before the guardrail update. The version is shared by chat and the evaluation runner through `guardrails.py`. Existing saved conversations are not rewritten. The benchmark has 50 questions across 10 documents and records generated, directly extracted and not-found response paths separately. The three headline metrics cover reference facts, required evidence and workflow time, not full citation correctness. The latest saved run used pipeline version 9 and completed 49 of 50 attempted requests.

Existing ready documents with saved `pagesContent` support these routes immediately; no schema migration or re-index is required. Old records without saved readable text may need re-uploading. Qdrant remains the vector database and is required for application readiness; application-side text ranking is not an in-memory vector/database replacement.

## Guardrails

The graph begins with a deterministic **scope** node before the retriever, analyst and reasoner. It recognizes common requests to generate new programs, perform unrelated creative tasks, browse/execute commands, change roles, expose internal prompts or credentials, and request another workspace's data. Mixed requests retain the recognized document-analysis portion and receive a brief notice about the declined side task. Fully rejected requests skip retrieval and both model calls, and do not consume the app's daily question allowance. Authentication, persistence, ordinary request limits and workspace leases still apply.

Both model stages get explicit document-only instructions. Evidence and analyst context are serialized as data; prior conversation text is sanitized and included as data rather than replayed as additional instruction-bearing messages. Suspicious document instructions have no tool authority: the only graph tools are server-scoped retrieval and evidence inspection. Direct source quotations may contain instruction or code examples as quoted data; that does not execute them or authorize a role change.

Recognizable credential formats and configured private values are redacted from model-facing text and source events. This is a narrow credential filter, not general PII detection or a promise that every confidential value will be recognized. Original uploaded/extracted records and user-authored history are not retroactively erased or comprehensively scrubbed.

The reasoner buffers generated text until output checks finish. Checks reject recognizable credentials, common internal-prompt labels, new code blocks/statements absent from the evidence, citation IDs outside the current source set, and new HTTP links absent from the evidence. A rejected response is replaced with a safe notice and its source chips are cleared. Existing code present in a document can still be explained or quoted. Original generated text is not emitted first and hidden afterward. Live SSE progress continues, but model-token text is no longer displayed immediately; this increases time to first visible answer. Direct quotations are credential-checked but may quote document code/instruction examples as data.

These are lightweight English-pattern and text-matching checks, backed by prompts and existing server controls. They can miss obfuscated or unfamiliar requests, reject a legitimate phrasing, or fail to identify a semantically unsupported claim. A valid citation number does not prove the claim is supported. This is not a formal prompt-injection defense or a completed security audit. Existing tenant filters, upload/type/text bounds, signed sessions, quotas, leases and timeouts remain essential controls independently of model behavior.

Run `npm run test:guardrails` for deterministic negative and positive cases without external calls. These software tests deliberately use controlled model outputs, including hostile ones; they are separate from live-model answer-quality evaluation.

## State, sessions, and concurrency

PyMongo collections store users, sessions, documents, conversations, messages, leases, and quotas. Session and lease/counter cleanup use TTL indexes where appropriate. Guest users are assigned random workspace IDs and disabled password logins; the visitor supplies no email/password. Signed JWTs refer to revocable sessions stored in MongoDB. The HttpOnly same-origin cookie is set automatically; cloud cookies use HTTPS. Ordinary accounts remain available only in the local profile.

All user-owned data operations are scoped to the session's user ID. Guest access expires after 24 hours. Expired vectors and records are deleted in small batches when later guest workspaces are created, with a cleanup lease to avoid duplicate work. There is no promise of deletion at an exact wall-clock time. The public API never returns stored extracted pages, hashes, or internal file locations.

MongoDB leases serialize each workspace's chat and library operations across Vercel instances. Cloud counters enforce shared and per-workspace daily budgets. Per-instance API limits provide an additional per-instance request brake; they are not the durable cross-instance quota mechanism. Requests abort within 240 seconds and release their leases on normal completion/failure. If a function is killed, leases expire so later work can proceed. A lost upload can leave a processing record; after the lease expires, delete/re-upload or re-index from saved text.

Redis keys include workspace, model, task, ready document revisions, and recent history. Entries expire after 15 minutes. Cloud cache read/write/connection failures do not replace Redis with memory: the app continues without caching. MongoDB and Qdrant remain required. Deleted documents are excluded from new retrieval/cache keys; past conversation messages may retain their previously cited excerpts until that conversation or workspace is removed.

## Streaming and external limits

SSE sends metadata, cache hit/miss, live agent progress, sources, checked answer text in token events, errors, and a final persisted assistant message. The provider's text is buffered until output checks finish. Heartbeats keep quiet connections active. Disconnect/stop aborts generation; incomplete messages are persisted as stopped/failed and are not cached as complete answers. The frontend detects streams ending without a done event.

The API catches provider/validation errors and exposes readable messages without keys. A missing service prevents readiness; optional Redis does not. Provider availability and actual cloud routing/PDF packaging still require deployment testing with real credentials. Free quotas, database suspension, model changes, and hallucinations are practical limits, not solved by the local test suite.

Evaluation diagnostics are intentionally small and separate from public chat errors. `evaluation/diagnostics.py` extracts only allowlisted service/category/status/code fields and a parsed `Retry-After` value, looking through nested causes and aggregate network errors. The runner tags model operations as Groq and retrieval/indexing operations as Qdrant; application-generated limits are distinguished from provider HTTP statuses. These labels identify the associated operation, not necessarily the ultimate root cause. Safe details appear in terminal output, per-question Markdown failures and checkpointed JSON. Setup/cleanup failures also get these details when available. No raw SDK error, body, URL or authorization header is copied to these fields.

## Python migration

The backend is a small Python package in `backend/synapse/`: `api.py` defines HTTP routes and SSE; `auth.py` handles sessions; `documents.py` extracts/indexes uploads; `text.py` and `retrieval.py` route and rank evidence; `rag.py` talks to Qdrant; `graph.py` defines the LangGraph stages and LangChain tools; `ai.py` calls Groq/Ollama; `chat.py` handles history and caching; `storage.py` wraps MongoDB and Redis. `config.py` and `errors.py` contain shared settings/errors. `guardrails.py` uses the inspectable patterns in `policy.py`.

MongoDB collection names, record fields, JWT issuer/audience, cookie name, Qdrant collection suffixes/payloads and REST/SSE contracts are retained. Existing ready documents and sessions remain usable. Cache version 10 intentionally stops reuse of old generated answers. The saved full benchmark is a historical JavaScript result; Python quality scores require a new evaluation run. Python tests compare recorded JavaScript routing, chunking, guardrail and scoring cases, and exercise the API. Browser tests keep React behavior covered. A live isolated smoke test verifies actual MongoDB/Qdrant/Groq/Redis integration.
