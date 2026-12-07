# Python migration verification

Recorded on 8 December 2026. The backend, RAG workflow, guardrails, service clients and evaluation runner are Python. React and its build/browser tooling remain JavaScript.

| Check | Result | Scope |
| --- | --- | --- |
| Python tests | 316 passed | API, sessions, tenant isolation, upload bounds, PDF extraction, retrieval, guardrails, provider retry/truncation, metrics and safe diagnostics |
| JavaScript comparison fixtures | Passed within the Python suite | 73 routing/scope cases, heading cleanup, all 10 sample-document chunk outputs, output-policy examples and 150 scoring comparisons captured before removing the JS backend |
| React production build | Passed | Existing UI builds with the frontend-only npm workspace |
| Browser checks | Five test cases passed | Actual Python test server with explicit service doubles: desktop/mobile, uploads, PDF abstract/page attribution, history, source display and scope guardrails |
| Real cloud smoke | Passed | Python with real MongoDB, Qdrant cloud inference/search, LangChain/Groq generation, conversation persistence and Redis cache. Temporary data was cleaned up |
| Dataset validation | Passed | 50 cases across 10 documents; reference facts and evidence match fixtures |

The live smoke uses one generated answer, not the complete quality benchmark. The saved full report in evaluation/RESULTS.md is explicitly labeled as a historical JavaScript run. Run `npm.cmd run evaluate` to obtain current Python measurements; this spends normal provider allowance.

The same environment variable names, MongoDB record formats, Qdrant collections/payloads, cookie/JWT settings, REST routes and SSE event names are retained. Cache pipeline version is now 10. Existing documents do not need re-uploading if their saved extracted text is available.

Vercel packaging is configured for api/index.py and Python 3.13. Local tests and real service checks do not replace checking the new deployment after GitHub triggers Vercel. Its readiness JSON includes language: Python. No guarantee of universal answer accuracy, provider uptime or identical nondeterministic model wording is implied.

The migrated evaluator also passed a separate two-question real-provider smoke run (one generated answer and one extracted abstract). Its report is local at artifacts/python-smoke/RESULTS.md; this is a smoke test, not a replacement 50-question score.

## Public deployment check

The GitHub-connected Vercel deployment completed successfully after declaring the runtime dependencies in pyproject.toml (Vercel gives that manifest precedence over requirements.txt). Its /api/health/ready endpoint returned HTTP 200, status ready and language Python. A separate public-URL smoke check passed guest session creation, PDF upload/indexing, abstract extraction through SSE, one real generated answer with citations, Redis cache reuse across requests, and MongoDB conversation history. All temporary documents/conversations and the test session were removed through their owner-scoped API endpoints. This does not replace the full 50-question quality evaluation.
