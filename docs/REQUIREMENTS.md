# Topic and scope map

The project was simplified for an interviewer-accessible Vercel demo while retaining the core learning topics from the original guide.

| Original topic | Implemented scope |
| --- | --- |
| MERN | MongoDB/Mongoose, Express, React, Node.js 24 |
| Production-ready microservices architecture | Modular backend with services/controllers/routes; managed external services. Not independent application microservices or a production certification. |
| Multi-agent AI | Three LangGraph specialist nodes; two model calls per generated answer; direct section/page quotes skip generation |
| LangGraph | Scope gate followed by retriever → analyst → reasoner, with live node status |
| LangChain | Tool interfaces, analyst agent, prompts/models, Documents, splitter, vector-store adapter |
| RAG | Chunking, embeddings, semantic + keyword rank fusion, section/page lookup, ownership filters and cited passages |
| Qdrant | Actual hosted/local vector database; cloud native free embedding model |
| Redis | Actual answer caching with scoped keys/TTL; optional failure behavior in cloud |
| Redux Toolkit | Workspace, library selection, chat/token state |
| JWT authentication | Private expiring guest sessions without sign-up friction; local optional account auth |
| File upload and processing | Multer memory upload, pdf-parse, UTF-8 TXT/Markdown, persisted extracted text, re-index/delete |
| AI tool calling | Graph-controlled retrieval and evidence-tool invocation; no autonomous browser/shell tools |
| Streaming AI | SSE progress, checked answer text, heartbeat, cancellation and source events; generated text is validated before release |
| REST APIs | Auth/workspace, document, conversation, chat and health endpoints |
| Docker | Earlier optional container setup removed from the Vercel-focused repository |
| AWS deployment | Not implemented or claimed; Vercel is the requested deployment target |
| Scalable folder structure | Frontend pages/components/store/services; backend agents/config/controllers/middleware/models/routes/services/utils |
| Coding practices | Environment validation, scoped queries, bounded work, useful errors, unit/integration/browser checks |
| Complete frontend + backend | Responsive UI and working Express API; real hosted end-to-end verification follows account setup |

Ollama remains the local model provider. It is replaced by hosted Groq chat and Qdrant embeddings in cloud mode so the public demo works while the developer's laptop is closed. There is no fake AI response mode, SQLite substitute, or in-process vector database in the product. Test doubles are confined to test helpers. Browser checks have explicit isolated and real-service modes; controlled answers do not establish model quality. Section/page quotation is actual extracted document text, not a canned AI answer.
