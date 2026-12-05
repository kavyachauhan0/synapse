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
- Stream answers, revisit chat history, and manage a separate guest workspace.

## How it works

1. **Process:** extract text, clean common PDF artifacts, and split it into overlapping chunks.
2. **Index:** create embeddings and store searchable passages in Qdrant; save document text and chat history in MongoDB.
3. **Retrieve:** combine semantic and keyword search for questions, use headings for section requests, or select representative text for summaries.
4. **Respond:** LangGraph coordinates evidence analysis and answer generation through Groq. Requests to show a section return its extracted text directly. Redis caches repeated answers.

The model is not trained on uploaded files. Only passages explicitly cited in an answer appear as source chips. Citations make the context inspectable; they do not guarantee correctness.

## Tech stack

| Technology | Role |
| --- | --- |
| React, Vite, Redux Toolkit | Frontend and application state |
| Node.js, Express | REST API, uploads, and streaming |
| MongoDB Atlas, Mongoose | Workspaces, document text, and history |
| Qdrant Cloud | Embeddings and semantic vector search |
| LangChain, LangGraph | RAG tools and workflow orchestration |
| Groq | Hosted generation with `openai/gpt-oss-20b` |
| Redis | Answer caching |
| JWT, HttpOnly cookies | Guest workspace sessions |
| Vercel | Frontend and API hosting |
| Docker Compose, Ollama | Optional local development |

Cloud embeddings use `sentence-transformers/all-minilm-l6-v2`. The hosted app runs independently of the developer's laptop.

## Evaluation

The benchmark contains **50 questions across 10 sample documents**, including facts, calculations, sections, summaries, action items, follow-ups, and missing information. It measures three things:

- **Reference-answer pass rate:** does the response include the expected facts?
- **Required-evidence hit rate:** did retrieval supply the passages needed to answer?
- **Average response time:** how long did the uncached workflow take?

See the [latest results](evaluation/RESULTS.md) and [evaluation instructions](evaluation/README.md). Generated answers use real providers; direct quotations are recorded separately. These reference checks do not establish general accuracy or full citation correctness. The earlier 24-question result is preserved as an [archived baseline](evaluation/BASELINE.md).

With dependencies and private cloud credentials configured, run `npm run evaluate`. Software checks are separate: `npm run check` runs the automated tests and production build.

## Limits and setup

Up to **3 documents**, **2 MiB per file**, **25 PDF pages**, and **50,000 extracted characters per file**. Guest access lasts 24 hours. Scanned PDFs need OCR first. Section detection and summary coverage are bounded; hosted services have usage limits.

- [Deployment instructions](docs/VERCEL.md)
- [Architecture and implementation](docs/ARCHITECTURE.md)
- [Verification record](docs/VERIFICATION.md)

For local development, use Node.js 24.x, Docker Compose, and Ollama. Configuration placeholders are in [`.env.cloud.example`](.env.cloud.example); keep real credentials out of Git.
