# Simple answer-quality benchmark

For deterministic guardrail checks, use `npm.cmd run test:guardrails`; this uses no provider calls. It covers scope filtering, common instruction overrides, credential redaction, output rejection and permitted document tasks. It is separate from the three answer-quality metrics below; passing software tests does not itself establish live-model accuracy.

Run this in PowerShell from the project root:

```powershell
npm.cmd run evaluate
```

Then open **[RESULTS.md](RESULTS.md)**. The command generates this Markdown summary with three scores, plain-language definitions, and question-level results. Detailed machine-readable output goes to the ignored `evaluation/runs/latest.json`. Each run replaces the previous report; save a copy first if comparing versions.

For request errors, the terminal and Markdown report now show basic diagnostics: **service, error category, HTTP status, network/API code, and retry-after seconds**, when supplied. For example: `Service: Groq | Category: rate-limit | HTTP status: 429 | Code: rate_limit_exceeded | Retry after: 45 seconds`. Missing fields say `not reported` or `not provided`; a service cannot always be identified. These fields describe the failing operation, not a guarantee of its root cause. Raw provider messages, request bodies, URLs, connection strings and authorization headers are excluded. The JSON file is checkpointed after each question so it stays aligned with the Markdown report during a run. Older errors cannot be reconstructed retroactively.

Install the Python dependencies using `.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt`. No running web server, Vercel URL, Docker or evaluator account is needed. It reads your private `.env.cloud.local` settings and uses the actual configured Groq generation and Qdrant embeddings/search. Keep that file private and use working, rotated credentials. It validates the existing app configuration, but does not connect to MongoDB/Redis or check deployment.

The benchmark indexes **10 sample documents**, runs **50 questions** through the same LangGraph workflow used by Synapse, and removes only its uniquely named temporary Qdrant collection afterward. It does not change visitor documents. Caching is off. Only designated follow-up cases receive the history written in their fixture. The expanded dataset covers Q&A, summaries, action extraction, and section requests.

Generated answers use real Groq calls and semantic search uses real Qdrant inference. Hybrid search also ranks saved text by keywords. Requests to show a section return actual extracted text without a model call; a missing section produces a deterministic notice. The report counts these paths separately so direct quotation is not presented as model-generated reasoning. Up to 100 model calls are possible, plus embeddings, under your normal provider allowance. A twelve-second pause between questions helps pace requests; provider quotas may still require waiting before retrying.

The fictional samples cover planning, equipment lending, travel, an invoice, a museum guide, experiments, a research-style paper, release notes, and operations guidance. Questions test facts, paraphrases, comparisons, arithmetic, combining documents, section boundaries, summaries, tasks, identifiers, tables, pending versus approved values, follow-ups, false premises, and missing information. Fixture numbers are reference facts, not claims about Synapse performance. Each case selects at most three documents, matching the app's workspace limit. PDF extraction has separate synthetic-PDF and browser regressions; this quality benchmark uses text/Markdown fixtures.

The same three metrics remain: reference-answer pass rate, required-evidence retrieval hit rate, and average workflow time. Missing-information questions count in the answer score and are excluded from the positive-evidence denominator. Time includes the actual route used, so a direct quote is faster than a two-call generated answer. The report explains those paths and limitations. There is no model-based judge or blanket claim of hallucination detection.

Run the one command above and allow roughly **15-20 minutes**, depending on the providers. Indexing and pauses are excluded from answer latency. If a provider limit stops the run, wait and run again. A setup failure produces an explicit unmeasured report, never invented scores. The earlier 24-question result is preserved in [BASELINE.md](BASELINE.md); its timing is not directly comparable to this larger mix of tasks and response paths.

Fixture questions, reference facts, patterns, and exact expected evidence are in `cases.json`. Start with the supplied cases, then add representative documents/questions for your project. An answer passes only if all configured facts match and forbidden claims are absent. Pattern matchers can miss valid paraphrases or accept subtle contradictions, so call this a **small automated reference benchmark**, not a complete semantic accuracy measurement. Source coverage does not prove that every generated statement is supported.

## Optional annotated claim-support checks

**The existing 50 benchmark cases are still unannotated for support.** Their legacy scores are unchanged. They show **Not assessed** for support, and running those cases alone produces **Not measured** support. The synthetic tests exercise the checker, not live-model accuracy; no live provider evaluation was run for this change.

The original gap was that an answer could contain the expected number while the required evidence appeared somewhere in context, even if its citations were absent, incomplete or unrelated. The optional check connects a recognized claim to the passages it actually cites. It changes evaluation only: retrieval, generation, prompts, models, package version 2.0.0 and pipeline version 10 are unchanged.

### Configure a fact

Keep the existing `pattern` and `evidence` fields and add `support` only to facts you want assessed. For example, this could annotate the existing budget-difference fact; it is documentation, not an edit to `cases.json`:

```json
{
  "pattern": "27[,. ]?500",
  "evidence": [
    "The pilot budget is 15,000 INR.",
    "The Harbor pilot budget is 42,500 INR."
  ],
  "support": {
    "claimPatterns": [
      "\\bharbor is 27[,. ]?500 inr higher(?: than cedar)?\\b",
      "\\bcedar is 27[,. ]?500 inr lower than harbor\\b"
    ],
    "contradictionPatterns": [
      "\\bcedar is 27[,. ]?500 inr higher than harbor\\b",
      "\\bharbor is 27[,. ]?500 inr lower than cedar\\b"
    ],
    "allOf": [
      {"document": "cedar", "text": "The pilot budget is 15,000 INR."},
      {"document": "harbor-plan", "text": "The Harbor pilot budget is 42,500 INR."}
    ]
  }
}
```

`claimPatterns` is a nonempty list of regexes for accepted wording; it need not require an exact sentence. Optional `contradictionPatterns` identify specific incorrect assertions, such as a reversed comparison. These patterns run against normalized answer text. Every `allOf` anchor is required. Its `document` is the dataset document key, not a filename, runtime UUID or citation number. Validation requires nonempty anchor text present in that selected document. Anchor matching normalizes case, whitespace and Markdown emphasis; it is not fuzzy semantic matching.

Optional `conflictingEvidence` is a list of anchors in the same document/text format. Configure only competing statements that actually exist in selected fixture documents. If one is retrieved, otherwise supported claims are ambiguous. Conflicts are explicitly annotated, not discovered or resolved automatically. Targeted unsupported additions can use existing `forbidden` rules; test assertions, negations and quotations separately.

The runner maps runtime document IDs to fixture keys on saved source copies after generation. It records a separate `support` list containing `factIndex` (zero-based), `status` and `reasons`; existing `score` fields are unchanged. Raw JSON also includes `supportSummary`.

### Statuses and denominators

| Status / label | Meaning | Counts as a support pass? | In attempted support denominator? |
| --- | --- | --- | --- |
| `pass` | Recognized claim, clear citation attachment, every required anchor cited, no configured conflict detected | Yes | Yes |
| `fail` | Detected contradiction, missing evidence/provenance, missing/unknown citation, or incomplete cited support | No | Yes |
| `ambiguous` | Citation scope/number or configured conflicting evidence prevents a clear judgment | No | Yes |
| `unassessed` | Unsupported wording/scope or incomplete workflow answer | No | Yes, for annotated facts |
| Not assessed | Fact/case has no support annotation | No | No |
| Not run | Planned case was never attempted | No | No |
| Not measured | No annotated facts were attempted | No | No percentage is invented |

The denominator is **all annotated facts on attempted cases**, not only recognized or completed answers. A direct call to `score_support()` without an annotation returns unassessed, but the runner does not create support records for unannotated facts. The Markdown report lists per-fact reasons and unattempted cases. A completed run can exit successfully with quality failures; inspect the report rather than treating exit status as an accuracy grade.

Provider failures remain attempted legacy answer failures with safe diagnostics. Annotated claims on incomplete answers are unassessed and stay in the support denominator, even if partial text was correct. A rate-limit stop leaves remaining cases Not run. Setup/indexing failure before questions produces a setup error, no attempted cases and Not measured support. Unannotated failures remain visible in legacy error counts and diagnostics.

### Worked example: an unrelated citation fails

Assume all three passages are retrieved, with fixture identity mapped by the runner:

| Citation this run | Fixture document | Passage |
| --- | --- | --- |
| `[1]` | `cedar` | The pilot budget is 15,000 INR. |
| `[2]` | `harbor-plan` | The Harbor pilot budget is 42,500 INR. |
| `[3]` | `harbor-plan` | Students must sign in before making a reservation. |

Answer: **Harbor is 27,500 INR higher [3].** The legacy answer and retrieval checks both pass: the number is correct and both budget premises are somewhere in context. The new support result is:

```json
{"status": "fail", "reasons": ["incomplete-cited-support"]}
```

Changing that answer's citations to `[1][2]` passes support; `[1]` alone still fails because the subtraction needs both premises. Renumbering sources does not change the outcome if references still point to the same passages. This demonstrates deterministic checker behavior, not an observed live-model accuracy rate.

### Reproduce offline verification in PowerShell

From the project root, with dependencies already installed, define this process-local wrapper. It disables dotenv loading before project imports, blocks credential-file reads and external socket operations, and permits only Windows' internal asyncio socket pair. Tests use synthetic documents/provider doubles. Temporary reports stay in ignored `artifacts/`; bytecode and pytest cache writes are disabled.

```powershell
$offlineChecks = @'
import os
import sys
import socket
from pathlib import Path
from uuid import uuid4

os.environ['PYTEST_DISABLE_PLUGIN_AUTOLOAD'] = '1'
os.environ['PYTHONDONTWRITEBYTECODE'] = '1'
import dotenv
dotenv.load_dotenv = lambda *args, **kwargs: False
internal_pair = socket._fallback_socketpair.__code__

def offline_only(event, args):
    if event == 'open' and isinstance(args[0], (str, bytes)):
        path = os.fsdecode(args[0]).replace('\\', '/').lower()
        if path.rsplit('/', 1)[-1].startswith('.env') or '/.aws/' in path:
            raise RuntimeError('Credential file access disabled')
    if event in {'socket.connect', 'socket.getaddrinfo', 'socket.bind'}:
        frame = sys._getframe(1)
        while frame:
            if frame.f_code is internal_pair:
                return
            frame = frame.f_back
        raise RuntimeError('External connections disabled')

sys.addaudithook(offline_only)
import pytest
test_tmp = Path.cwd() / 'artifacts' / ('support-offline-' + uuid4().hex)
targets = sys.argv[1:] or ['backend/tests']
raise SystemExit(pytest.main([
    '-q', '--tb=short', '--basetemp', str(test_tmp),
    '-p', 'pytest_asyncio.plugin', '-p', 'no:cacheprovider', *targets,
]))
'@
$offlineChecks | .\.venv\Scripts\python.exe -B - backend/tests
```

For just support and compatibility/reporting tests, reuse the same wrapper:

```powershell
$offlineChecks | .\.venv\Scripts\python.exe -B - backend/tests/test_evaluation_support.py backend/tests/test_evaluation_support_fresh.py backend/tests/test_evaluation_support_integration.py backend/tests/test_evaluation.py backend/tests/test_parity.py
```

For the existing dataset's reference validation alone, without configuration or provider access:

```powershell
$offlineChecks | .\.venv\Scripts\python.exe -B - backend/tests/test_evaluation_support.py::test_existing_dataset_stays_unannotated_and_valid
```

Verification snapshot, 9 December 2026: **560 backend tests passed**, including all 150 exact-score compatibility records. The earlier 493-test run was focused: 527 prior full-suite tests minus 59 other backend tests plus 25 fresh tests. Eight review checks then brought the full suite to 560. Test counts are parameterized cases, not a model-accuracy measurement.

The fresh synthetic report covers 19 authored answers and 23 annotated facts: **8 pass, 4 fail, 5 ambiguous, 6 unassessed**, giving **8/23 (34.8%)**. This is an intentionally mixed checker regression set, not a live-model pass rate or held-out estimate. Fresh tests caught negated/quoted reversals incorrectly failing, shared citation groups certifying their final claim, and citation lookup crossing paragraphs. Explicit conflict anchors cover known competing values. The final implementation uses claim positions instead of conjunction/negation vocabulary lists.

### Limits and still-unverified behavior

- Claim recognition and contradictions depend on fixture-authored regexes. The checker neither recomputes arithmetic nor recognizes every correct paraphrase or incorrect addition.
- Citations must be adjacent numeric groups (`claim [1][2].`, `claim [1, 2].`, or `claim. [1][2]`). Shared/later groups are ambiguous. Other layouts, lists and abbreviations may be unassessed or conservatively ambiguous.
- Assertion scope uses simple punctuation and a double-quote guard, not a complete grammar, quotation or negation parser.
- Text anchors establish document-qualified phrase coverage. A phrase appearing under negation or quotation in a source is not independently checked for entailment. A pass is limited to the annotated claim; it does not certify the full answer.
- Known conflicts are explicitly annotated; source authority, revisions, dates and unknown contradictions are not resolved.
- Still unverified: live Python/model citation-support accuracy, live provider-failure behavior for this change, independent semantic/human calibration, held-out generalization, repeated-run variance, deployment, browser behavior and frontend build for this change. Provider-failure reporting was verified using synthetic failures only.
- The existing 50 cases have not been annotated or rerun live. Historical JavaScript scores in `RESULTS.md` and `BASELINE.md` remain historical and were not overwritten.

For a resume, report the actual dataset size, model, and measured score. Keep the failed examples too. A full completed run can exit successfully even with low quality scores: inspect the report instead of treating exit status as an accuracy grade. Exit code 1 means an incomplete run, setup/provider failure, or cleanup issue.

## Python version

The runner is `evaluation/run.py`; metric definitions are in `evaluation/metrics.py` and safe error details are in `evaluation/diagnostics.py`. `npm.cmd run evaluate` uses the project `.venv` automatically. You can also run `.\.venv\Scripts\python.exe -m evaluation.run`.

To check all dataset references without spending provider allowance:

```powershell
npm.cmd run evaluate -- --validate-only
```

For a short real-provider check that keeps the full report intact:

```powershell
npm.cmd run evaluate -- --case cedar-budget --case tidal-abstract --output artifacts/python-smoke
```

The saved 6 December 2026 full report was produced by the former JavaScript backend. It is retained as historical evidence, not a Python measurement. Re-running the full evaluation generates the Python report. Both implementations use the same dataset and scoring definitions, verified with recorded comparison fixtures; model answers and latency can still vary.
