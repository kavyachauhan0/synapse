# Project scope and technologies

Synapse is a Python + React document-RAG application, deployed on Vercel with managed services.

| Technology/topic | Implementation |
| --- | --- |
| Python / FastAPI / Pydantic | REST API, upload validation, asynchronous requests and SSE |
| React / Vite / Redux Toolkit | Browser UI, navigation and shared state; JavaScript remains here |
| MongoDB / PyMongo | Users, revocable JWT sessions, extracted text, conversations, leases and quotas |
| Qdrant | Vector storage, metadata filters and hosted embedding inference |
| LangChain Python | Document objects, recursive text splitting, scoped tools and chat models |
| LangGraph Python | Scope routing, retrieval, evidence analysis and response stages |
| Groq | Hosted chat generation; Ollama is supported for local learning |
| Redis | Scoped answer cache with a 15-minute TTL |
| pypdf | PDF text and page extraction; TXT/Markdown use UTF-8 decoding |
| Guardrails | Scope rules, safe prompts, redaction and checked output |
| Evaluation | Python runner: 50 reference questions across 10 documents; three simple metrics |
| Tests | pytest for Python and API checks; Playwright for browser behavior |
| Hosting | Vercel Python function plus built React assets; laptop-independent managed services |

This is no longer MERN: Python/FastAPI replaces the Node/Express backend. Node remains a frontend build tool. The app is a modular backend, not independently deployed microservices. Tool invocation is controlled by the graph, not an autonomous model planner. Docker and AWS deployment are not claimed features.
