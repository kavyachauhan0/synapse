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


def validate_support(fact, item, documents):
    """Support anchors belong to selected fixture documents, not passage positions."""
    support = fact["support"]
    if not isinstance(support, dict):
        raise ValueError(f"Invalid support annotation: {item['id']}")
    for field in ("claimPatterns", "contradictionPatterns"):
        patterns = support.get(field, [])
        if not isinstance(patterns, list) or (field == "claimPatterns" and not patterns):
            raise ValueError(f"Invalid support patterns: {item['id']}")
        for pattern in patterns:
            if not isinstance(pattern, str) or not pattern.strip():
                raise ValueError(f"Empty support pattern: {item['id']}")
            re.compile(pattern, re.I)
    for field in ("allOf", "conflictingEvidence"):
        anchors = support.get(field, [])
        if not isinstance(anchors, list) or (field == "allOf" and not anchors):
            raise ValueError(f"Invalid support anchors: {item['id']}")
        for anchor in anchors:
            if (not isinstance(anchor, dict) or anchor.get("document") not in item["documents"]
                    or not isinstance(anchor.get("text"), str) or not anchor["text"].strip()
                    or not contains(documents[anchor["document"]], anchor["text"])):
                raise ValueError(f"Support evidence is absent from its selected document: {item['id']}")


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
            if "support" in fact:
                validate_support(fact, item, documents)
        if item.get("answerable") is False and not item.get("abstention"):
            raise ValueError(f"Missing abstention rule: {item['id']}")


def score_case(item, result):
    sources = result.get("sources", [])
    complete = not result.get("error") and bool(result.get("answer", "").strip())
    forbidden = any(matches(pattern, result.get("answer")) for pattern in item.get("forbidden", []))
    answer_pass = complete and not forbidden and (matches(item["abstention"], result.get("answer")) if item.get("answerable") is False else all(matches(fact["pattern"], result.get("answer")) for fact in item["facts"]))
    retrieval = None if item.get("answerable") is False else all(all(any(contains(source["text"], phrase) for source in sources) for phrase in evidence_items(fact)) for fact in item["facts"])
    return {"complete": complete, "answerPass": answer_pass, "retrievalPass": retrieval}


CITATION = r"\[\d+(?:\s*[,;]\s*\d+)*\]"
CITATION_GROUP = rf"(?:{CITATION}\s*)+"


def claim_context(answer, claim, related_claims=()):
    """Conservative assertion boundaries, not a general negation/quotation parser."""
    prefix = answer[:claim.start()].rsplit("\n\n", 1)[-1]
    quoted = prefix.translate(str.maketrans({"\u201c": '"', "\u201d": '"'}))
    if quoted.count('"') % 2:
        return "unrecognized"
    sentence_prefix = re.split(r"[.!?]\s+", prefix)[-1]
    if not sentence_prefix.strip():
        return "asserted"
    # Another annotated assertion in the same sentence makes scope shared.
    # Use fixture matches, not a growing vocabulary of conjunctions/negations.
    sentence_start = claim.start() - len(sentence_prefix)
    if any(sentence_start <= other.start() and other.end() <= claim.start()
           and claim_context(answer, other) == "asserted" for other in related_claims):
        return "shared"
    return "unrecognized"


def attached_citations(answer, claim):
    """Recognize only adjacent citation groups; never borrow later references."""
    tail = answer[claim.end():].split("\n\n", 1)[0]
    before_stop = re.match(rf"\s*({CITATION_GROUP})(?=[.!?](?:\s|$)|$)", tail)
    after_stop = re.match(rf"\s*[.!?]\s+({CITATION_GROUP})", tail)
    attached = before_stop or after_stop
    if attached:
        prefix = answer[:claim.start()].rsplit("\n\n", 1)[-1]
        preceding_sentences = [part for part in re.split(r"(?<=[.!?])\s+", prefix) if part.strip()]
        if any(not re.search(CITATION, sentence) for sentence in preceding_sentences):
            return [], "ambiguous-citation-placement"
        numbers = [int(number) for number in re.findall(r"\d+", attached[1])]
        return numbers, None
    # A later group within the same paragraph may have shared scope.
    if re.search(CITATION, tail):
        return [], "ambiguous-citation-placement"
    return [], "missing-citations"


def score_support(fact, result, *, claim_patterns=()):
    """Check one annotated claim using bounded wording and document/text anchors.

    This is not entailment or general claim discovery. A pass applies only to
    the recognized claim and never certifies unannotated assertions.
    """
    def verdict(status, *reasons):
        return {"status": status, "reasons": list(dict.fromkeys(reasons))}

    support = fact.get("support")
    if support is None:
        return verdict("unassessed", "no-support-annotation")
    answer = "\n\n".join(normalize(part) for part in re.split(r"\n\s*\n", result.get("answer") or ""))
    if result.get("error") or not answer:
        return verdict("unassessed", "incomplete-answer")
    contradictions = [match for pattern in support.get("contradictionPatterns", [])
                      for match in re.finditer(pattern, answer, re.I)]
    if any(claim_context(answer, match) == "asserted" for match in contradictions):
        return verdict("fail", "contradicted-claim")
    if contradictions:
        return verdict("unassessed", "unrecognized-claim")
    claims = {(match.start(), match.end()): match for pattern in support["claimPatterns"]
              for match in re.finditer(pattern, answer, re.I)}
    if not claims:
        return verdict("unassessed", "unrecognized-claim")
    related = [*claims.values(), *(match for pattern in claim_patterns
                                   for match in re.finditer(pattern, answer, re.I))]
    contexts = {span: claim_context(answer, claim, related) for span, claim in claims.items()}
    if "unrecognized" in contexts.values():
        return verdict("unassessed", "unrecognized-claim")

    passages = result.get("sources", [])
    anchors = support["allOf"]

    def covers(anchor, candidates):
        return any(source.get("fixtureDocumentId") == anchor["document"]
                   and contains(source.get("text"), anchor["text"]) for source in candidates)

    missing = [anchor for anchor in anchors if not covers(anchor, passages)]
    if missing:
        reasons = ["missing-evidence"]
        if any(not source.get("fixtureDocumentId") and contains(source.get("text"), anchor["text"])
               for source in passages for anchor in missing):
            reasons.append("missing-provenance")
        return verdict("fail", *reasons)

    by_citation = {}
    for source in passages:
        by_citation.setdefault(source.get("citation"), []).append(source)
    failures, ambiguities = [], []
    if any(covers(anchor, passages) for anchor in support.get("conflictingEvidence", [])):
        ambiguities.append("conflicting-evidence")
    for span, claim in claims.items():
        if contexts[span] == "shared":
            if re.search(CITATION, answer[claim.end():].split("\n\n", 1)[0]):
                ambiguities.append("ambiguous-citation-placement")
            else:
                failures.append("missing-citations")
            continue
        numbers, reason = attached_citations(answer, claim)
        if reason:
            (ambiguities if reason == "ambiguous-citation-placement" else failures).append(reason)
            continue
        if any(number not in by_citation for number in numbers):
            failures.append("unknown-citation")
            continue
        if any(len(by_citation[number]) != 1 for number in numbers):
            ambiguities.append("ambiguous-citation-number")
            continue
        cited = [by_citation[number][0] for number in set(numbers)]
        if not all(covers(anchor, cited) for anchor in anchors):
            failures.append("incomplete-cited-support")
    if failures:
        return verdict("fail", *failures, *ambiguities)
    if ambiguities:
        return verdict("ambiguous", *ambiguities)
    return verdict("pass")


def summarize_support(results):
    """Every attempted annotated claim stays in the denominator."""
    claims = [claim for result in results for claim in result.get("support", [])]
    return {"total": len(claims), **{
        status: sum(claim["status"] == status for claim in claims)
        for status in ("pass", "fail", "ambiguous", "unassessed")}}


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
    support_summary = summarize_support(results)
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
        verdict = "All legacy answer and retrieval checks passed on this small benchmark. Review annotated support separately. This does not guarantee correctness on other documents."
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
    lines += ["", "## Annotated claim support", "",
              "Separate from the legacy answer and retrieval scores. Checks only annotated claims and supported sentence/citation forms; other assertions are not assessed.", ""]
    if support_summary["total"]:
        total, passed = support_summary["total"], support_summary["pass"]
        lines += [f"Support pass rate: **{passed / total * 100:.1f}% ({passed}/{total})** attempted annotated claims.", "",
                  f"Pass: **{passed}**. Fail: **{support_summary['fail']}**. Ambiguous: **{support_summary['ambiguous']}**. Unassessed: **{support_summary['unassessed']}**.", "",
                  "Ambiguous and unassessed claims remain in the denominator and never count as passes. Incomplete answers are unassessed.", ""]
    else:
        lines += ["Support pass rate: **Not measured**. No annotated claims were attempted.", ""]
    lines += ["| Case | Fact | Support | Reasons |", "| --- | --- | --- | --- |"]
    for item in dataset["cases"]:
        result = by_id.get(item["id"])
        annotations = [(i, fact) for i, fact in enumerate(item.get("facts", [])) if "support" in fact]
        if not annotations:
            label = "Not assessed" if result else "Not run"
            lines.append(f"| {cell(item['id'])} | — | {label} | No support annotation |")
        else:
            recorded = {claim["factIndex"]: claim for claim in (result or {}).get("support", [])}
            for index, _ in annotations:
                claim = recorded.get(index)
                label = claim["status"].capitalize() if claim else ("Not recorded" if result else "Not run")
                reasons = ", ".join(claim["reasons"]) if claim else ""
                lines.append(f"| {cell(item['id'])} | {index + 1} | {label} | {cell(reasons)} |")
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
