# Validation record — November 29, 2026

These results apply to the simplified guest-demo source on this Windows computer, with Node 24.14.1 and local MongoDB, Redis, Qdrant and Ollama available. They are not a claim that cloud accounts have been created or that a Vercel deployment is live.

| Check | Observed result |
| --- | --- |
| `npm run check` | 24 passing backend/unit/API/adapter checks, followed by a successful Vite production build |
| `npm run test:integration` | 14 passing checks against real MongoDB, Redis, and Qdrant |
| `npm run test:live` | Passed real guest entry, Ollama embedding/indexing, streamed Q&A, repeat-question Redis hit, action extraction, summary, and persisted source/history checks |
| `npm run test:ui` | Both browser tests passed: desktop/mobile guest flow, real upload/indexing, mode/source UI, logout/protected redirect, sample-document ingestion, and refresh persistence |
| Hosted model SDK protocol | Analyst completion and SSE writer validated through installed LangChain/Groq SDK against a controlled transport; not a live Groq account test |
| Qdrant cloud inference contract | Text/model upsert/query, 384-dimensional collection, tenant/document filters, metadata and deletion checked with a Qdrant test double |
| Vercel entry handler | Safe initialization error, retry after failure, original API path handling and warm runtime reuse tested over a local HTTP server |
| Documentation/lockfile | Relative guide/image links resolve; installed hosted-model dependency is recorded in `package-lock.json` |

The real-service suite covers account and guest isolation, JWT revocation/expiry, duplicates and upload bounds, valid/malformed PDF extraction with page metadata, streaming graph events, cancellation, Redis cache reuse, document/vector deletion, MongoDB persistence, concurrent distributed leases/counters, and expired-guest cleanup. Test databases, Qdrant collections, Redis keys, and temporary fixture folders use isolated namespaces and are removed afterward.

Browser answer events are deliberately controlled for deterministic UI checks. Browser document ingestion uses the real local service stack. The separate live test uses actual `llama3.2:3b` and `nomic-embed-text` with CPU inference; it does not intercept model answers. Backend tests keep their doubles in `backend/test/helpers/`; application runtime never uses them as missing-service fallbacks.

## Remaining public-deployment verification

The owner must create/configure MongoDB Atlas, Qdrant Cloud inference, Groq, Redis Cloud and Vercel as described in [VERCEL.md](VERCEL.md). Live Groq credentials/allowances, hosted Qdrant inference permissions, Vercel routing/PDF worker packaging, and the public end-to-end flow cannot be confirmed by local tests alone.

After deployment, test `/api/health/ready`, guest entry, a real PDF/TXT upload, all response modes, source inspection, cache repeat, session isolation, and refresh persistence. Then close the developer laptop and repeat from another device. Share the public link only after these checks pass. Provider quotas, inactivity suspension and outages remain practical limitations; no zero-bug or perpetual-uptime guarantee is made.

The earlier local five-container Docker build was validated before the Vercel refactor. Existing running containers are an older snapshot until rebuilt. The new frontend Dockerfile includes the shared example required for the sample button; the current image build has not been revalidated in this change. Outdated recordings and generated test/build files were removed during project cleanup; the demo script can generate a fresh recording when needed.
