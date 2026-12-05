# Synapse

**Document intelligence with answers you can trace.** Upload a PDF, TXT, or Markdown document, ask questions, generate a focused summary, or find action items. Open the cited passages to verify what the model used.

![Synapse welcome screen](docs/images/synapse-welcome.png)

Visitors start a private guest workspace without signing up or installing anything. A sample document is included so the demo is useful immediately. Guest access lasts 24 hours.

## Deploy the public demo

Follow **[the Vercel setup guide](docs/VERCEL.md)**. The React frontend and Express API run in one Vercel project; MongoDB Atlas, Qdrant Cloud, Groq, and Redis Cloud run independently of your laptop.

The owner creates the service accounts and enters their connection values once in Vercel. There is no custom CI pipeline, separate worker deployment, or visitor installation. Vercel handles builds from GitHub.

The source and local checks are prepared; a public deployment still needs your cloud accounts, credentials, and the final live verification in the guide. Free services have quotas and inactivity policies; this is a bounded portfolio demo, without an uptime guarantee.

## What it demonstrates

| Topic | Concrete implementation |
| --- | --- |
| MERN | MongoDB/Mongoose, Express, React, Node.js 24 |
| Multi-agent orchestration | LangGraph retriever → analyst → reasoner; separate model calls for analysis and writing |
| LangChain | Typed tools, evidence analysis agent, recursive splitter, Document objects, Qdrant vector-store integration |
| RAG | Page-aware chunks, semantic retrieval, ownership filters, source excerpts, grounded prompts |
| Qdrant | Cloud native embedding inference and vector search; local Ollama embedding option |
| Redis | 15-minute answer caching scoped to workspace, corpus revisions, model, task, and conversation context |
| Redux Toolkit | Auth/workspace, document selection, and streaming conversation state |
| JWT authentication | Revocable private guest sessions in HttpOnly cookies, without a sign-up form |
| Files and REST APIs | Bounded in-memory upload, text extraction, persistent metadata/history, delete/re-index endpoints |
| AI tools and streaming | Server-scoped retrieval/evidence tools, visible graph status, SSE tokens and cancellation |
| Docker | Local Compose stack and frontend/backend Dockerfiles |
| Deployment | Vercel frontend + serverless Express API with managed services |

The graph invokes tools explicitly in a controlled workflow. It is not an autonomous browser or shell agent. The application is a modular serverless app; independent microservices and AWS deployment are outside the implemented scope. See [the complete topic map](docs/REQUIREMENTS.md).

## How it works

```mermaid
flowchart LR
    Browser[React + Redux] --> API[Express on Vercel]
    API --> Mongo[(MongoDB Atlas)]
    API --> Redis[(Redis cache)]
    API --> Parse[Extract + split document]
    Parse --> Qdrant[(Qdrant Cloud embeddings + vectors)]
    API --> Graph[LangGraph: retrieve → analyze → write]
    Qdrant --> Graph
    Graph --> Groq[Groq via LangChain]
    Groq -->|streamed answer + citations| Browser
```

Uploads finish indexing within their HTTP request. Extracted text is kept in MongoDB for retries; original files are not saved by the new upload flow. No persistent filesystem, always-on laptop, background indexing worker, or local model server is needed in cloud mode. Details: [architecture](docs/ARCHITECTURE.md).

## Run locally to learn the full stack

Use Node.js 24+, Docker Desktop/Compose, and Ollama. A fresh developer machine also needs `npm install`; the project already has a lockfile. The local profile keeps all three actual data services and local inference.

```powershell
npm.cmd install
npm.cmd run setup
npm.cmd run infra:up
npm.cmd run doctor
npm.cmd run dev
```

Open `http://localhost:5173`. Setup detects installed model tags; this machine has `llama3.2:3b`, `nomic-embed-text`, and `qwen2.5-coder:3b`. The document workflow uses the first two. Keep Ollama running for local inference.

For the complete local container deployment, `npm.cmd run up` builds/starts the app at `http://localhost:3000`. `npm.cmd run down` stops containers without deleting volumes. This is an optional development path, not a prerequisite for the public Vercel demo.

## Verify and demonstrate

For a simple real-model answer-quality benchmark, run `npm.cmd run evaluate`, then open `evaluation/RESULTS.md`. It measures reference-answer pass rate, evidence retrieval, and average response time without testing deployment. See [evaluation instructions and limitations](evaluation/README.md).

```powershell
npm.cmd run check
npm.cmd run test:integration
npm.cmd run test:live
npm.cmd run test:ui
```

`check` runs unit/API tests and the frontend build. Integration uses real MongoDB/Redis/Qdrant; live testing also uses real Ollama. Browser QA uses real document ingestion with controlled answer events for deterministic UI checks. These tests never silently replace a missing local database. See [validation results and limits](docs/VERIFICATION.md).

Demo limits: 3 documents/workspace, 2 MB/file, 25 PDF pages, 50,000 extracted characters/file. Scanned PDFs need OCR first. Hosted AI has question quotas; answers can be incorrect, so source inspection matters.

For interviews, open [the complete HTML preparation guide](docs/INTERVIEW_PREP.html) in your browser. It explains the implementation, workflow inputs/outputs, configuration, evaluation, limitations and 55 interview questions. A shorter [demo walkthrough](docs/DEMO.md) is also available. Add your deployed URL to this repository's About/Website field after completing the cloud checks. Keep API keys and `.env` files private; placeholders are in `.env.cloud.example`.
