"""Three simple metrics: reference facts, required evidence and response time."""
import unicodedata

import regex as re

from .diagnostics import diagnostic_summary


def normalize(text):
    return re.sub(r"\s+", " ", re.sub(r"[*_`]", "", unicodedata.normalize("NFKC", str(text or "")).replace("\\%", "%"))).strip().lower()


def matches(pattern, text):
    return bool(re.search(pattern, normalize(text), re.I))


def evidence_items(fact):
    return fact["evidence"] if isinstance(fact["evidence"], list) else [fact["evidence"]]


def contains(text, phrase):
    return normalize(phrase) in normalize(text)


def validate_dataset(dataset, documents):
    ids = set()
    for item in dataset["cases"]:
        if item["id"] in ids:
            raise ValueError(f"Duplicate evaluation ID: {item['id']}")
        ids.add(item["id"])
        if not item.get("question") or not item.get("reference") or not item.get("documents"):
            raise ValueError(f"Incomplete evaluation case: {item['id']}")
        if any(identifier not in documents for identifier in item["documents"]):
            raise ValueError(f"Unknown evaluation document: {item['id']}")
        authorized = "\n".join(documents[identifier] for identifier in item["documents"])
        for fact in item.get("facts", []):
            re.compile(fact["pattern"], re.I)
            if not all(contains(authorized, phrase) for phrase in evidence_items(fact)):
                raise ValueError(f"Reference evidence is absent from fixture: {item['id']}")
            if not matches(fact["pattern"], item["reference"]):
                raise ValueError(f"Reference answer fails its own matcher: {item['id']}")
        if item.get("answerable") is False and not item.get("abstention"):
            raise ValueError(f"Missing abstention rule: {item['id']}")


def score_case(item, result):
    sources = result.get("sources", [])
    complete = not result.get("error") and bool(result.get("answer", "").strip())
    forbidden = any(matches(pattern, result.get("answer")) for pattern in item.get("forbidden", []))
    answer_pass = complete and not forbidden and (matches(item["abstention"], result.get("answer")) if item.get("answerable") is False else all(matches(fact["pattern"], result.get("answer")) for fact in item["facts"]))
    retrieval = None if item.get("answerable") is False else all(all(any(contains(source["text"], phrase) for source in sources) for phrase in evidence_items(fact)) for fact in item["facts"])
    return {"complete": complete, "answerPass": answer_pass, "retrievalPass": retrieval}


def summarize(results):
    completed = [item for item in results if item["score"]["complete"]]
    answerable = [item for item in results if item["score"]["retrievalPass"] is not None]
    unknown = [item for item in results if item["score"]["retrievalPass"] is None]
    def metric(items, key):
        return {"passed": sum(bool(item["score"][key]) for item in items), "total": len(items)}
    return {"attempted": len(results), "completed": len(completed), "errors": len(results) - len(completed),
            "accuracy": metric(results, "answerPass"), "retrieval": metric(answerable, "retrievalPass"), "unknown": metric(unknown, "answerPass"),
            "averageMs": sum(item["elapsedMs"] for item in completed) / len(completed) if completed else None}


def render_report(dataset, results, metadata):
    summary = summarize(results)
    def percent(metric):
        return f"{metric['passed'] / metric['total'] * 100:.1f}% ({metric['passed']}/{metric['total']})" if summary["completed"] and metric["total"] else "Not measured"
    def seconds(value):
        return "Not measured" if value is None else f"{value / 1000:.2f} s"
    def cell(value):
        return re.sub(r"\s+", " ", str(value or "").replace("|", "\\|"))
    def status(value):
        return "N/A" if value is None else "Pass" if value else "Fail"
    if not summary["completed"]:
        verdict = "No completed real answers were obtained. Answer quality has not been established. Resolve the setup/provider errors below and run again."
    elif summary["completed"] < len(dataset["cases"]):
        verdict = "This run is incomplete. Treat these numbers as partial results, not the score for the full benchmark."
    elif summary["accuracy"]["passed"] == summary["accuracy"]["total"] and summary["retrieval"]["passed"] == summary["retrieval"]["total"]:
        verdict = "All checks passed on this small benchmark. This does not guarantee correctness on other documents."
    else:
        verdict = "Some checks failed. Review the reference facts, retrieved evidence and generated answers below. Pattern matchers can also reject valid paraphrases."
    counts = {kind: sum(item.get("responseKind") == kind for item in results) for kind in ("generated", "extracted", "not-found")}
    lines = ["# Synapse answer-quality evaluation", "", f"Generated: {metadata['date']}.", "",
             f"Implementation: **Python**. Pipeline version: **{metadata.get('pipelineVersion', 'not recorded')}**.", "",
             f"Chat model: **{metadata.get('chatModel', 'not initialized')}**. Embeddings: **{metadata.get('embedModel', 'not initialized')}**.", "",
             f"Benchmark version: {dataset['version']}. Planned questions: **{len(dataset['cases'])}**. Attempted: **{summary['attempted']}**. Completed answers: **{summary['completed']}**. Request failures: **{summary['errors']}**.", "",
             f"Response paths: **{counts['generated']} generated**, **{counts['extracted']} directly extracted**, **{counts['not-found']} not-found notices**.", "",
             f"Samples: **{len(dataset['documents'])} documents** with lookups, paraphrases, calculations, multi-document questions, sections, summaries, action items, follow-ups, conflicting values and missing information.", "",
             "## Simple summary", "", verdict, "", "| Metric | Result | What it means |", "| --- | --- | --- |",
             f"| Reference-answer pass rate | {percent(summary['accuracy'])} | Answers containing all expected facts and avoiding configured incorrect claims. Includes missing-information questions. |",
             f"| Evidence retrieval hit rate | {percent(summary['retrieval'])} | Answerable questions whose supplied passages contain all required reference evidence. |",
             f"| Average response time | {seconds(summary['averageMs'])} | Mean uncached workflow time for completed responses, including extraction paths; indexing and pauses excluded. |", "",
             f"Missing-information checks: **{str(summary['unknown']['passed']) + '/' + str(summary['unknown']['total']) if summary['completed'] else 'not measured'}** passed.", "",
             "## How to explain these metrics in an interview", "",
             '- Answer pass rate: "I compared answers against known reference facts."',
             '- Retrieval hit rate: "I checked whether the model received all the required evidence."',
             '- Response time: "I timed the uncached retrieval-and-answer workflow."', "",
             "## Per-question results", "", "| Question | Level | Answer | Evidence | Time |", "| --- | --- | --- | --- | --- |"]
    by_id = {item["id"]: item for item in results}
    for item in dataset["cases"]:
        result = by_id.get(item["id"])
        lines.append(f"| {cell(item['question'])} | {cell(item['level'])} | {status(result['score']['answerPass']) if result else 'Not run'} | {status(result['score']['retrievalPass']) if result else 'Not run'} | {seconds(result['elapsedMs']) if result else 'N/A'} |")
    failures = [item for item in results if not item["score"]["complete"] or not item["score"]["answerPass"] or item["score"]["retrievalPass"] is False]
    if failures:
        lines += ["", "## What needs attention", ""]
    for result in failures:
        item = next(item for item in dataset["cases"] if item["id"] == result["id"])
        lines += [f"### {item['id']}", "", f"Question: {item['question']}", "", f"Reference: {item['reference']}", "", f"Generated: {cell(result.get('answer')) or '(no answer)'}", ""]
        if result.get("error"):
            lines += ["Request error: " + result["error"], "", "Diagnostics: " + diagnostic_summary(result.get("errorDetails")), ""]
        elif not result["score"]["answerPass"]:
            lines += ["Review the expected facts and wording. A failure can indicate an answer error, invented detail or pattern-matcher limitation.", ""]
        if result["score"]["retrievalPass"] is False:
            lines += ["Returned passages did not contain all required evidence. Investigate retrieval before blaming generation.", ""]
    for field, heading in (("setupError", "Setup error"), ("cleanupError", "Cleanup note")):
        if metadata.get(field):
            lines += ["## " + heading, "", metadata[field], "", "Diagnostics: " + diagnostic_summary(metadata.get(field + "Details")), ""]
    lines += ["", "## What this result does and does not show", "",
              "- Generated answers use real Groq calls. Ordinary search uses Qdrant and keyword ranking. Direct section/page quotations use saved text without model calls. No mocked responses or answer cache are used in this benchmark.",
              "- This is a small reference benchmark, not universal accuracy, full faithfulness or a complete citation-correctness metric. Pattern matching can miss subtle errors or reject valid paraphrases.",
              "- Missing-information cases count toward answer scoring, but not evidence retrieval. Failed attempted requests count as failed checks. Unattempted questions are Not run. No completed answers means Not measured.",
              "- Full answers and passages are saved locally in evaluation/runs/latest.json. Keep the benchmark size, implementation and model with any resume claim.", ""]
    return "\n".join(lines)
