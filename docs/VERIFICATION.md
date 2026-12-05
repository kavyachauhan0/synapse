# Verification record — December 5, 2026

| Check | Result and scope |
| --- | --- |
| `npm run check` | **76 automated checks passed**, followed by a successful Vite production build. Includes API isolation, PDF parsing, retrieval routes, citation selection, provider protocol, empty-output retry, truncation handling, and evaluator rules. |
| Browser tests | **4 Edge tests passed** using the explicit isolated service harness. Covers desktop/mobile, upload/sample, actual PDF parsing and direct-section graph flow, page attribution, source modal, saved history, missing sections, and hiding uncited passages. |
| Research-paper extraction | Downloaded the public [Attention Is All You Need PDF](https://arxiv.org/pdf/1706.03762). Extraction found 15 pages and 39,679 characters. The new section route located the page-1 abstract without contribution footnotes. This checks extraction; it does not imply every PDF edition fits the 2 MiB upload limit. |
| Answer-quality benchmark | Expanded to **50 questions across 10 documents**. See [RESULTS.md](../evaluation/RESULTS.md) for actual measured scores and completion status, and [evaluation instructions](../evaluation/README.md). |

The browser run used `SYNAPSE_UI_ISOLATED=1`; its databases/model answers are controlled test doubles, not product fallbacks. Direct-section responses use the actual uploaded/extracted text. The default `npm run test:ui` still uses real local services. Browser checks do not establish hosted-model accuracy.

The quality benchmark uses real Groq/Qdrant calls for generated/search paths and records direct extraction separately. The three metrics remain reference-answer pass rate, required-evidence hit rate, and average uncached workflow time. A partial run is labeled incomplete; a completed run can include quality failures. Neither the benchmark nor source chips constitute full semantic fact-checking.

Real MongoDB/Redis integration and local Ollama smoke commands remain available but were not rerun for this targeted revision. No new production Vercel deployment was made from this workspace. After pushing, let Vercel deploy, then start a fresh conversation and check the abstract request. Existing saved text supports the new routes without a migration; old conversations are not rewritten.
