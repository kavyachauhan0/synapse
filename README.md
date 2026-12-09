# Synapse

**An AI assistant for your documents.**

Upload a document, ask questions, and inspect the passages behind each answer. Synapse uses Retrieval-Augmented Generation (RAG) to help you find information without reading an entire document manually.

**[Try the live demo](https://synapse-blond-three.vercel.app/)** — no signup or installation needed.

![Synapse welcome screen](docs/images/synapse-welcome.png)

## Features

- Upload PDF, TXT, and Markdown documents.
- Ask questions, create focused summaries, and extract action items.
- Show sections such as an abstract or conclusion, or text from a specific PDF page.
- Inspect cited passages with document names and PDF page references.
- Follow live workflow progress, receive checked answers, revisit chat history, and manage a separate guest workspace.
- Apply document-scope guardrails to mixed requests, common instruction overrides, credential exposure, and generated output.

## How it works

1. **Process:** extract text, clean common PDF artifacts, and split it into overlapping chunks.
2. **Index:** create embeddings and store searchable passages in Qdrant; save document text and chat history in MongoDB.
3. **Retrieve:** combine semantic and keyword search for questions, use headings for section requests, or select representative text for summaries.
4. **Respond:** LangGraph coordinates evidence analysis and answer generation through Groq. Requests to show a section return its extracted text directly. Redis caches repeated answers.

The model is not trained on uploaded files. Only passages explicitly cited in an answer appear as source chips. Citations make the context inspectable; they do not guarantee correctness.

Guardrails preserve the document-analysis part of a mixed request and decline unrelated tasks. Generated text is checked before display; progress events remain live. These lightweight rules reduce common failures but can miss unfamiliar wording and do not prove factual accuracy. See the [guardrail design and limits](docs/ARCHITECTURE.md#guardrails).

## Tech stack

| Technology | Role |
| --- | --- |
| React, Vite, Redux Toolkit | Frontend and application state |
| Python 3.13, FastAPI | REST API, uploads, and SSE streaming |
| MongoDB Atlas, PyMongo | Workspaces, document text, and history |
| Qdrant Cloud | Embeddings and semantic vector search |
| LangChain, LangGraph (Python) | RAG tools and workflow orchestration |
| Groq | Hosted generation with `openai/gpt-oss-20b` |
| Redis | Answer caching |
| JWT, HttpOnly cookies | Guest workspace sessions |
| Vercel | Frontend and API hosting |

Cloud embeddings use `sentence-transformers/all-minilm-l6-v2`. The hosted app runs independently of the developer's laptop.

## Evaluation

The benchmark contains **50 questions across 10 sample documents**, including facts, calculations, sections, summaries, action items, follow-ups, and missing information. It measures three things:

- **Reference-answer pass rate:** 98.0% (49/50)—checks expected facts, counting the failed request.
- **Required-evidence hit rate:** 97.6% (41/42)—checks whether the needed passages were supplied.
- **Average response time:** 1.55 seconds across completed uncached responses.

**Historical JavaScript run**, December 6, 2026; 50 questions attempted, 49 responses completed, and one request failed. The report therefore flags the run as incomplete.

These are pre-migration measurements, not scores for the Python version. Re-run the benchmark to measure Python.

See the [latest results](evaluation/RESULTS.md) and [evaluation instructions](evaluation/README.md). Generated answers use real providers; direct quotations are recorded separately. These reference checks do not establish general accuracy or full citation correctness. The earlier 24-question result is preserved as an [archived baseline](evaluation/BASELINE.md).

Optional evaluation-only claim-support checks require all annotated evidence premises in the cited passages and report pass, fail, ambiguous, and unassessed results separately from those metrics. **The existing 50 cases are still unannotated for support.** Synthetic regression tests verify checker behavior, not live-model accuracy; see the [configuration, offline commands, and limitations](evaluation/README.md#optional-annotated-claim-support-checks).

With dependencies and private cloud credentials configured, run `npm run evaluate`. Software checks are separate: `npm run check` runs the automated tests and production build.

Run `npm run test:guardrails` for the dedicated scope, injection, redaction, and output checks without provider calls. Evaluation errors include safe service/status/network/retry details in the terminal and report; unavailable details are marked unknown.

## Limits and setup

Up to **3 documents**, **2 MiB per file**, **25 PDF pages**, and **50,000 extracted characters per file**. Guest access lasts 24 hours. Scanned PDFs need OCR first. Section detection and summary coverage are bounded; hosted services have usage limits.

- [Deployment instructions](docs/VERCEL.md)
- [Architecture and implementation](docs/ARCHITECTURE.md)
- [Verification record](docs/VERIFICATION.md)

Configuration placeholders are in [`.env.cloud.example`](.env.cloud.example); keep real credentials out of Git. The public deployment uses managed services and needs no local containers.

## Run locally

The backend, RAG workflow, guardrails and evaluator are written in **Python**. JavaScript is used for React and frontend/build tools. This is a Python + React project, rather than MERN.

Install Python 3.13 and Node.js 24, then run in the project folder:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
npm.cmd install
npm.cmd run setup
```

Configure the private `backend/.env` with your MongoDB, Redis, Qdrant and model-provider settings, then run `npm.cmd run dev`. To develop with hosted models, use `DEPLOYMENT_MODE=cloud` and the keys in `.env.cloud.example`. No virtual-environment activation is needed for the npm commands: they automatically use `.venv`.

```powershell
npm.cmd run check             # Python tests and React build; no provider calls
npm.cmd run evaluate          # Real 50-question evaluation; writes evaluation/RESULTS.md
```

For Python directly, the equivalents are `.\.venv\Scripts\python.exe -m pytest -q` and `.\.venv\Scripts\python.exe -m evaluation.run`. Vercel uses `api/index.py` and installs the dependencies declared in `pyproject.toml`; existing cloud environment variable names stay the same.
