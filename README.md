# Synapse

**An AI assistant for your documents.**

Upload a document, ask questions, and get answers with links to the relevant source passages. Synapse uses Retrieval-Augmented Generation (RAG) to help you find information without reading an entire document manually.

**[Try the live demo](https://synapse-blond-three.vercel.app/)** — no signup or installation needed.

![Synapse welcome screen](docs/images/synapse-welcome.png)

## Features

- Upload PDF, TXT, and Markdown documents.
- Ask questions across selected documents, create focused summaries, or extract action items.
- Inspect only the passages cited in an answer, including PDF page references.
- See responses stream in real time and revisit conversation history.
- Use a separate guest workspace with document management and cached answers.

## How it works

1. **Process:** extract document text and split it into smaller, overlapping chunks.
2. **Store:** create embeddings and store them in Qdrant for semantic search.
3. **Retrieve:** find passages relevant to your question within your selected documents.
4. **Answer:** a LangGraph workflow retrieves and analyzes the evidence, then streams an answer with citations using Groq.

The model receives retrieved passages as context; it is not trained on uploaded files. A citation opens the full passage for context, but does not guarantee that every claim is correct.

## Tech stack

| Technology | Used for |
| --- | --- |
| React, Vite, Redux Toolkit | Frontend and application state |
| Node.js, Express | Backend REST API, uploads, and response streaming |
| MongoDB Atlas, Mongoose | Workspaces, document text, and chat history |
| Qdrant Cloud | Embeddings, vector storage, and semantic search |
| LangChain, LangGraph | RAG tools and the retrieve, analyze, answer workflow |
| Groq | Hosted answer generation with `openai/gpt-oss-20b` |
| Redis | Caching repeated answers |
| JWT, HttpOnly cookies | Guest workspace sessions |
| Vercel | Hosting the frontend and API |
| Docker Compose, Ollama | Optional local development with local services and models |

Cloud embeddings use `sentence-transformers/all-minilm-l6-v2` through Qdrant inference. The hosted demo runs independently of the developer's laptop.

## Evaluation

Tested on **24 questions across 7 sample documents**, covering facts, comparisons, calculations, questions combining documents, and missing information.

| Metric | Result |
| --- | --- |
| Reference-answer pass rate | **100% (24/24)** |
| Required-evidence retrieval hit rate | **100% (20/20 answerable questions)** |
| Average response time, without caching | **4.76 seconds** |

Measured on December 5, 2026, before the latest citation update. Answer checks match expected facts; retrieval checks whether the required evidence reached the model. These scores do not measure citation correctness or guarantee accuracy on other documents.

See the [full results](evaluation/RESULTS.md) and [evaluation instructions](evaluation/README.md). With dependencies and private cloud credentials configured, run `npm run evaluate` to generate a new report.

## Demo limits

Up to **3 documents per workspace**, **2 MiB per file**, **25 PDF pages**, and **50,000 extracted characters per file**. Guest access lasts 24 hours. Scanned PDFs need OCR first, summaries cover retrieved passages, and hosted services have usage limits. Always verify important answers against the sources.

## Setup and technical details

- [Deploy on Vercel](docs/VERCEL.md)
- [Architecture and implementation](docs/ARCHITECTURE.md)
- [Demo walkthrough](docs/DEMO.md)

For local development, use Node.js 24.x, Docker Compose, and Ollama. Cloud configuration placeholders are in [`.env.cloud.example`](.env.cloud.example); keep real credentials out of Git.
