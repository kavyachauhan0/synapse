# Demo and interview walkthrough

Deploy with [VERCEL.md](VERCEL.md), open the production URL in incognito, and verify a real upload/answer before sharing the link. Free database clusters may need resuming after inactivity.

## A 60–90 second walkthrough

1. **Start:** “Synapse turns documents into a searchable workspace with grounded, streamed answers.” Click **Start a free demo**. There is no sign-up or visitor installation.
2. **Upload:** Use **Try a sample document**, or upload `examples/project-notes.md`. Explain PDF/text extraction, overlapping chunks, hosted embedding inference, and Qdrant storage.
3. **Ask:** Ask “What is the pilot budget for the Cedar project?” Show retriever, analyst, and writer status while the real answer streams.
4. **Verify:** Open a cited passage. Explain why retrieval filters are applied using the server's workspace ID and why sources need human verification.
5. **Explore:** Try Action items for owners/deadlines and Summarize for a retrieval-focused summary. Start a new conversation and repeat the same question to demonstrate Redis caching.
6. **Explain:** Open System to show the real services. Explain that Vercel serves frontend/API, while databases and model inference run in managed services, independently of your laptop.

Generation time and free provider allowances affect demo duration. A sample is real uploaded evidence, not a prewritten answer. Use `npm run demo` to record a fresh local demonstration when needed.

## Be ready to explain

- Why an embedding model and chat model do different jobs.
- Why overlap helps retrieval, and how chunk size/top-k/context affect relevance and cost.
- What each graph node does and why this fixed workflow is easier to control than autonomous agents.
- Why vector filters must be applied before returning passages.
- Why cache keys include corpus revisions/history and what invalidates a cached answer.
- Why Vercel uploads are indexed inside the request and not queued after a response.
- How MongoDB leases/quotas coordinate separate function instances.
- The tradeoff between guest convenience, temporary data, limited free quotas, and production uptime.

## Resume wording

After the cloud deployment and live checks pass, wording you can defend includes:

- Built and deployed a MERN document intelligence app on Vercel with private guest workspaces, PDF/text ingestion, persistent history, and streamed answers with source excerpts.
- Implemented a LangChain/LangGraph RAG workflow with retrieval, model-backed evidence analysis, and answer generation over Qdrant vector search.
- Added Redis response caching, MongoDB-backed concurrency controls and quotas, Docker-based local development, and automated isolation/document-lifecycle checks.

Do not add “AWS deployment,” “production microservices,” measured accuracy/latency improvements, or guaranteed hallucination prevention unless you actually implement and measure them. Learn the code paths and tradeoffs so you can explain your decisions in an interview.

The optional `npm run demo` script records a real **local Ollama** browser flow. It needs local MongoDB/Redis/Qdrant, Edge, and Playwright's video helper; it is not required for Vercel deployment.
