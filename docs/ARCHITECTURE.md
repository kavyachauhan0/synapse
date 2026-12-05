# Architecture

Synapse has two profiles sharing the same Express API, React UI, MongoDB models, document pipeline, and LangGraph workflow.

| Component | Public cloud profile | Local learning profile |
| --- | --- | --- |
| App hosting | Vercel static frontend + Node API function | Vite/Node |
| Application data | MongoDB Atlas | Configured MongoDB service |
| Vector search | Qdrant Cloud | Configured Qdrant service |
| Embeddings | Qdrant Cloud native MiniLM inference, 384 dimensions | Ollama `nomic-embed-text` |
| Chat | Groq via LangChain; configured as `openai/gpt-oss-20b` | Ollama installed chat model via LangChain |
| Cache | Redis Cloud, optional for availability | Configured Redis service, required at startup |

`VERCEL=1` selects cloud by default. `DEPLOYMENT_MODE` can select a profile explicitly. `backend/src/config/env.js` validates required values. The root `api/index.js` caches a lazy runtime promise within a warm function; unsuccessful startup is cleared so later requests can retry. MongoDB uses a small connection pool. `vercel.json` builds `frontend/dist`, routes `/api/*` to the function, and routes application pages to the SPA.

## Document ingestion

Multer holds a single bounded upload in memory. The API validates format/size and acquires a MongoDB library lease for the current user so concurrent uploads cannot bypass workspace limits. It hashes the file to prevent duplicates, records the document, extracts PDF pages or UTF-8 text, and splits text using LangChain's `RecursiveCharacterTextSplitter` (1,000 characters, 150 overlap). Large extractions and image-only scans are rejected with a useful error.

Extracted pages are stored in MongoDB, bounded to 50,000 characters and 80 chunks per file. The original uploaded bytes are not retained. Indexing sends batches to Qdrant and finishes before the upload response returns. Ready status is published only after all batches succeed. A failed attempt removes partial vectors where possible and stores an error. Retry reads saved text from MongoDB, so a fresh Vercel function can handle it. There is no background worker or filesystem persistence requirement.

The local profile uses LangChain's QdrantVectorStore with Ollama embeddings and search prefixes. The cloud profile extends that vector-store interface to send Qdrant's `{ text, model }` inference objects for upsert and query. Qdrant computes the actual dense embeddings remotely. Collections are suffixed with a hash of the embedding model; a dimension mismatch requires a new collection/re-index.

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

Cache pipeline version 8 prevents reuse of entries created before these retrieval changes. Existing saved conversations are not rewritten. The benchmark now has 50 questions across 10 documents and records generated, directly extracted and not-found response paths separately. The three headline metrics cover reference facts, required evidence and workflow time, not full citation correctness.

Existing ready documents with saved `pagesContent` support these routes immediately; no schema migration or re-index is required. Old records without saved readable text may need re-uploading. Qdrant remains the vector database and is required for application readiness; application-side text ranking is not an in-memory vector/database replacement.

## State, sessions, and concurrency

Mongoose schemas cover users, sessions, documents, conversations, messages, leases, and quotas. Session and lease/counter cleanup use TTL indexes where appropriate. Guest users are assigned random workspace IDs and disabled password logins; the visitor supplies no email/password. Signed JWTs refer to revocable sessions stored in MongoDB. The HttpOnly same-origin cookie is set automatically; cloud cookies use HTTPS. Ordinary accounts remain available only in the local profile.

All user-owned data operations are scoped to the session's user ID. Guest access expires after 24 hours. Expired vectors and records are deleted in small batches when later guest workspaces are created, with a cleanup lease to avoid duplicate work. There is no promise of deletion at an exact wall-clock time. The public API never returns stored extracted pages, hashes, or internal file locations.

MongoDB leases serialize each workspace's chat and library operations across Vercel instances. Cloud counters enforce shared and per-workspace daily budgets. Express limits provide an additional per-instance request brake; they are not the durable cross-instance quota mechanism. Requests abort within 240 seconds and release their leases on normal completion/failure. If a function is killed, leases expire so later work can proceed. A lost upload can leave a processing record; after the lease expires, delete/re-upload or re-index from saved text.

Redis keys include workspace, model, task, ready document revisions, and recent history. Entries expire after 15 minutes. Cloud cache read/write/connection failures do not replace Redis with memory: the app continues without caching. MongoDB and Qdrant remain required. Deleted documents are excluded from new retrieval/cache keys; past conversation messages may retain their previously cited excerpts until that conversation or workspace is removed.

## Streaming and external limits

SSE sends metadata, cache hit/miss, agent progress, sources, tokens, errors, and a final persisted assistant message. Heartbeats keep quiet connections active. Disconnect/stop aborts generation; incomplete messages are persisted as stopped/failed and are not cached as complete answers. The frontend detects streams ending without a done event.

The API catches provider/validation errors and exposes readable messages without keys. A missing service prevents readiness; optional Redis does not. Provider availability and actual cloud routing/PDF packaging still require deployment testing with real credentials. Free quotas, database suspension, model changes, and hallucinations are practical limits, not solved by the local test suite.
