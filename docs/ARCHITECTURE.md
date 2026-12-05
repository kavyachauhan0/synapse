# Architecture

Synapse has two profiles sharing the same Express API, React UI, MongoDB models, document pipeline, and LangGraph workflow.

| Component | Public cloud profile | Local learning profile |
| --- | --- | --- |
| App hosting | Vercel static frontend + Node API function | Vite/Node or Docker Compose |
| Application data | MongoDB Atlas | MongoDB container |
| Vector search | Qdrant Cloud | Qdrant container |
| Embeddings | Qdrant Cloud native MiniLM inference, 384 dimensions | Ollama `nomic-embed-text` |
| Chat | Groq via LangChain; configured as `openai/gpt-oss-20b` | Ollama installed chat model via LangChain |
| Cache | Redis Cloud, optional for availability | Redis container, required at startup |

`VERCEL=1` selects cloud by default. `DEPLOYMENT_MODE` can select a profile explicitly. `backend/src/config/env.js` validates required values. The root `api/index.js` caches a lazy runtime promise within a warm function; unsuccessful startup is cleared so later requests can retry. MongoDB uses a small connection pool. `vercel.json` builds `frontend/dist`, routes `/api/*` to the function, and routes application pages to the SPA.

## Document ingestion

Multer holds a single bounded upload in memory. The API validates format/size and acquires a MongoDB library lease for the current user so concurrent uploads cannot bypass workspace limits. It hashes the file to prevent duplicates, records the document, extracts PDF pages or UTF-8 text, and splits text using LangChain's `RecursiveCharacterTextSplitter` (1,000 characters, 150 overlap). Large extractions and image-only scans are rejected with a useful error.

Extracted pages are stored in MongoDB, bounded to 50,000 characters and 80 chunks per file. The original uploaded bytes are not retained. Indexing sends batches to Qdrant and finishes before the upload response returns. Ready status is published only after all batches succeed. A failed attempt removes partial vectors where possible and stores an error. Retry reads saved text from MongoDB, so a fresh Vercel function can handle it. There is no background worker or filesystem persistence requirement.

The local profile uses LangChain's QdrantVectorStore with Ollama embeddings and search prefixes. The cloud profile extends that vector-store interface to send Qdrant's `{ text, model }` inference objects for upsert and query. Qdrant computes the actual dense embeddings remotely. Collections are suffixed with a hash of the embedding model; a dimension mismatch requires a new collection/re-index.

## Retrieval and agent graph

The client provides selected document IDs, never a user ID. The server loads only that workspace's ready documents and passes the authorized set to a LangChain retrieval tool. Every vector query filters both `metadata.userId` and authorized `metadata.documentId`. Source text/page/score are returned as inspectable excerpts.

LangGraph executes a fixed retriever → analyst → reasoner graph. The retriever invokes the scoped search tool. The analyst invokes a deterministic evidence tool and a separate LangChain model agent to produce a short public evidence brief. The reasoner streams a second model response using original evidence, the fallible brief, and bounded recent history. Modes adjust instructions for Q&A, a retrieval-focused summary, or action items. This is controlled tool orchestration, not an autonomous tool-selection loop.

Cloud retrieval requests up to four passages and preserves their full indexed text (at most 1,000 characters per chunk). Model outputs are bounded to limit inference usage. A whole-document exhaustive summary is not guaranteed: this is retrieval-based summarization. Documents/history are treated as untrusted data in prompts.

Retrieved context and cited evidence are separate. The graph emits all retrieved passages for the workflow and evaluation, while the UI shows only passages explicitly referenced in the answer under **CITED PASSAGES**. It recognizes common citation bracket variants and ignores the former automatic retrieval-list footer when selecting source chips for older messages. The backend no longer appends references when a model omits citations; completed answers with retrieved context but no recognized citation show a notice. Opening a source shows its full passage for context, not an automatically verified supporting sentence. Citation selection does not establish semantic support for a claim.

Cache pipeline version 6 prevents reuse of entries created before this citation update. Existing saved conversations are not rewritten. The saved answer-quality report predates this prompt/display change; its reference and evidence checks do not measure citation correctness.

## State, sessions, and concurrency

Mongoose schemas cover users, sessions, documents, conversations, messages, leases, and quotas. Session and lease/counter cleanup use TTL indexes where appropriate. Guest users are assigned random workspace IDs and disabled password logins; the visitor supplies no email/password. Signed JWTs refer to revocable sessions stored in MongoDB. The HttpOnly same-origin cookie is set automatically; cloud cookies use HTTPS. Ordinary accounts remain available only in the local profile.

All user-owned data operations are scoped to the session's user ID. Guest access expires after 24 hours. Expired vectors and records are deleted in small batches when later guest workspaces are created, with a cleanup lease to avoid duplicate work. There is no promise of deletion at an exact wall-clock time. The public API never returns stored extracted pages, hashes, or internal file locations.

MongoDB leases serialize each workspace's chat and library operations across Vercel instances. Cloud counters enforce shared and per-workspace daily budgets. Express limits provide an additional per-instance request brake; they are not the durable cross-instance quota mechanism. Requests abort within 240 seconds and release their leases on normal completion/failure. If a function is killed, leases expire so later work can proceed. A lost upload can leave a processing record; after the lease expires, delete/re-upload or re-index from saved text.

Redis keys include workspace, model, task, ready document revisions, and recent history. Entries expire after 15 minutes. Cloud cache read/write/connection failures do not replace Redis with memory: the app continues without caching. MongoDB and Qdrant remain required. Deleted documents are excluded from new retrieval/cache keys; past conversation messages may retain their previously cited excerpts until that conversation or workspace is removed.

## Streaming and external limits

SSE sends metadata, cache hit/miss, agent progress, sources, tokens, errors, and a final persisted assistant message. Heartbeats keep quiet connections active. Disconnect/stop aborts generation; incomplete messages are persisted as stopped/failed and are not cached as complete answers. The frontend detects streams ending without a done event.

The API catches provider/validation errors and exposes readable messages without keys. A missing service prevents readiness; optional Redis does not. Provider availability and actual cloud routing/PDF packaging still require deployment testing with real credentials. Free quotas, database suspension, model changes, and hallucinations are practical limits, not solved by the local test suite.
