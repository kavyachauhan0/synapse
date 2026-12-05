# Simple answer-quality benchmark

Run this in PowerShell from the project root:

```powershell
npm.cmd run evaluate
```

Then open **[RESULTS.md](RESULTS.md)**. The command generates this Markdown summary with three scores, plain-language definitions, and question-level results. Detailed machine-readable output goes to the ignored `evaluation/runs/latest.json`. Each run replaces the previous report; save a copy first if comparing versions.

No extra packages, Docker, running web server, Vercel URL, or evaluator account are needed. It reads your private `.env.cloud.local` settings and uses the actual configured Groq generation and Qdrant embeddings/search. Keep that file private and use working, rotated credentials. It validates the existing app configuration, but does not connect to MongoDB/Redis or check deployment.

The benchmark indexes seven sample documents into a uniquely named temporary Qdrant collection, runs the same LangGraph workflow used by Synapse, and removes only that collection afterward. It does not change visitor documents. Caching and conversation history are off, so measurements are fresh answers. It uses your providers' normal allowance: 24 questions mean up to 48 model calls, plus document/query embeddings. A twelve-second pause between questions helps pace requests; provider quotas may still require waiting before retrying.

The samples cover project planning, equipment lending, club travel, an invoice, a museum guide, and technical experiment notes. Questions test direct facts, paraphrases, comparisons, arithmetic, combining documents, false premises, and missing information. These fixtures are fictional; their numbers are reference facts, not claims about Synapse performance. Each question selects at most three documents, matching the app's workspace document limit.

The three metrics are reference-answer pass rate, required-evidence retrieval hit rate, and average answer time. Four missing-information questions are included in the answer score. The report explains denominators and limitations. There is no model-based judge and no blanket claim of hallucination detection.

Run the one command above and allow roughly 5-10 minutes. Indexing and pauses are excluded from answer latency. If a provider limit stops the run, wait and run again. A setup failure produces an explicit unmeasured report, never invented scores.

Fixture questions, reference facts, patterns, and exact expected evidence are in `cases.json`. Start with the supplied cases, then add representative documents/questions for your project. An answer passes only if all configured facts match and forbidden claims are absent. Pattern matchers can miss valid paraphrases or accept subtle contradictions, so call this a **small automated reference benchmark**, not a complete semantic accuracy measurement. Source coverage does not prove that every generated statement is supported.

For a resume, report the actual dataset size, model, and measured score. Keep the failed examples too. A full completed run can exit successfully even with low quality scores: inspect the report instead of treating exit status as an accuracy grade. Exit code 1 means an incomplete run, setup/provider failure, or cleanup issue.
