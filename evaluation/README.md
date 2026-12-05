# Simple answer-quality benchmark

Run this in PowerShell from the project root:

```powershell
npm.cmd run evaluate
```

Then open **[RESULTS.md](RESULTS.md)**. The command generates this Markdown summary with three scores, plain-language definitions, and question-level results. Detailed machine-readable output goes to the ignored `evaluation/runs/latest.json`. Each run replaces the previous report; save a copy first if comparing versions.

No extra packages, Docker, running web server, Vercel URL, or evaluator account are needed. It reads your private `.env.cloud.local` settings and uses the actual configured Groq generation and Qdrant embeddings/search. Keep that file private and use working, rotated credentials. It validates the existing app configuration, but does not connect to MongoDB/Redis or check deployment.

The benchmark indexes **10 sample documents**, runs **50 questions** through the same LangGraph workflow used by Synapse, and removes only its uniquely named temporary Qdrant collection afterward. It does not change visitor documents. Caching is off. Only designated follow-up cases receive the history written in their fixture. The expanded dataset covers Q&A, summaries, action extraction, and section requests.

Generated answers use real Groq calls and semantic search uses real Qdrant inference. Hybrid search also ranks saved text by keywords. Requests to show a section return actual extracted text without a model call; a missing section produces a deterministic notice. The report counts these paths separately so direct quotation is not presented as model-generated reasoning. Up to 100 model calls are possible, plus embeddings, under your normal provider allowance. A twelve-second pause between questions helps pace requests; provider quotas may still require waiting before retrying.

The fictional samples cover planning, equipment lending, travel, an invoice, a museum guide, experiments, a research-style paper, release notes, and operations guidance. Questions test facts, paraphrases, comparisons, arithmetic, combining documents, section boundaries, summaries, tasks, identifiers, tables, pending versus approved values, follow-ups, false premises, and missing information. Fixture numbers are reference facts, not claims about Synapse performance. Each case selects at most three documents, matching the app's workspace limit. PDF extraction has separate synthetic-PDF and browser regressions; this quality benchmark uses text/Markdown fixtures.

The same three metrics remain: reference-answer pass rate, required-evidence retrieval hit rate, and average workflow time. Missing-information questions count in the answer score and are excluded from the positive-evidence denominator. Time includes the actual route used, so a direct quote is faster than a two-call generated answer. The report explains those paths and limitations. There is no model-based judge or blanket claim of hallucination detection.

Run the one command above and allow roughly **15-20 minutes**, depending on the providers. Indexing and pauses are excluded from answer latency. If a provider limit stops the run, wait and run again. A setup failure produces an explicit unmeasured report, never invented scores. The earlier 24-question result is preserved in [BASELINE.md](BASELINE.md); its timing is not directly comparable to this larger mix of tasks and response paths.

Fixture questions, reference facts, patterns, and exact expected evidence are in `cases.json`. Start with the supplied cases, then add representative documents/questions for your project. An answer passes only if all configured facts match and forbidden claims are absent. Pattern matchers can miss valid paraphrases or accept subtle contradictions, so call this a **small automated reference benchmark**, not a complete semantic accuracy measurement. Source coverage does not prove that every generated statement is supported.

For a resume, report the actual dataset size, model, and measured score. Keep the failed examples too. A full completed run can exit successfully even with low quality scores: inspect the report instead of treating exit status as an accuracy grade. Exit code 1 means an incomplete run, setup/provider failure, or cleanup issue.
