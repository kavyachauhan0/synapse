"""Offline contracts for optional, annotated claim support; no provider doubles needed.

The score_support(fact, result) helper returns a status (pass, fail,
ambiguous, or unassessed) and a list of reason codes. It checks one annotated
claim, not every assertion in an answer. Passing legacy characterization
tests below separately demonstrate what the legacy scores cannot distinguish.
"""
from copy import deepcopy
import json
from pathlib import Path

import pytest

from evaluation import metrics


ROOT = Path(__file__).resolve().parents[2]
CEDAR = "The pilot budget is 15,000 INR."
HARBOR = "The Harbor pilot budget is 42,500 INR."
CLAIM = "Harbor is 27,500 INR higher"
NUMBER = r"27[,. ]?500|twenty.seven thousand five hundred"
AMOUNT = r"(?:27[,. ]?500|twenty.seven thousand five hundred)"

# Deliberately bounded sentence forms, not arbitrary semantic understanding.
FACT = {
    "pattern": NUMBER,
    "evidence": [CEDAR, HARBOR],
    "support": {
        "claimPatterns": [
            rf"\bharbor is {AMOUNT} inr higher(?: than cedar)?\b",
            rf"\bcedar is {AMOUNT} inr lower than harbor\b",
        ],
        "contradictionPatterns": [
            rf"\bcedar is {AMOUNT} inr higher than harbor\b",
            rf"\bharbor is {AMOUNT} inr lower than cedar\b",
        ],
        "allOf": [
            {"document": "cedar", "text": CEDAR},
            {"document": "harbor-plan", "text": HARBOR},
        ],
    },
}


def source(document, text, citation):
    return {
        "id": f"runtime-passage-{citation}",
        "documentId": f"runtime-document-{document}",
        "fixtureDocumentId": document,
        "text": text,
        "citation": citation,
    }


def sources():
    return [source("cedar", CEDAR, 1), source("harbor-plan", HARBOR, 2),
            source("distractor", "The office walls are blue.", 3)]


def case():
    return {
        "id": "synthetic-budget-support",
        "question": "How much larger is Harbor's budget than Cedar's, in INR?",
        "reference": CLAIM + ".",
        "documents": ["cedar", "harbor-plan"],
        "facts": [deepcopy(FACT)],
    }


def result(answer=CLAIM + " [1][2].", passages=None):
    return {"answer": answer, "sources": sources() if passages is None else passages}


SUPPORT_CASES = [
    ("both-premises", result(), "pass", None),
    ("equivalent-comparison", result("Cedar is 27,500 INR lower than Harbor [1][2]."), "pass", None),
    ("words-instead-of-digits", result("Harbor is twenty-seven thousand five hundred INR higher [1][2]."), "pass", None),
    ("citations-after-period", result(CLAIM + ". [1][2]"), "pass", None),
    ("grouped-citations", result(CLAIM + " [1, 2]."), "pass", None),
    ("renumbered-passages", result(CLAIM + " [8][4].", [
        source("harbor-plan", HARBOR, 4), source("cedar", CEDAR, 8),
    ]), "pass", None),
    ("reordered-source-array", result(passages=list(reversed(sources()))), "pass", None),
    ("normalized-evidence", result(passages=[
        source("cedar", "  THE pilot budget is 15,000 INR.\n", 1),
        source("harbor-plan", "The Harbor pilot\nbudget is 42,500 INR.", 2),
    ]), "pass", None),
    ("one-premise-uncited", result(CLAIM + " [1]."), "fail", "incomplete-cited-support"),
    ("duplicate-citation", result(CLAIM + " [1][1]."), "fail", "incomplete-cited-support"),
    ("unrelated-citation", result(CLAIM + " [3]."), "fail", "incomplete-cited-support"),
    ("unknown-citation", result(CLAIM + " [99]."), "fail", "unknown-citation"),
    ("no-citations", result(CLAIM + "."), "fail", "missing-citations"),
    ("missing-retrieved-premise", result(CLAIM + " [1].", sources()[:1]), "fail", "missing-evidence"),
    ("missing-budget-excerpt", result(passages=[
        source("cedar", CEDAR, 1), source("harbor-plan", "Harbor owns a camera.", 2),
    ]), "fail", "missing-evidence"),
    ("wrong-document-same-text", result(passages=[
        source("distractor", CEDAR, 1), source("harbor-plan", HARBOR, 2),
    ]), "fail", "missing-evidence"),
    ("missing-provenance", result(passages=[
        {"text": CEDAR, "citation": 1}, {"text": HARBOR, "citation": 2},
    ]), "fail", "missing-provenance"),
    ("reversed-larger-project", result("Cedar is 27,500 INR higher than Harbor [1][2]."), "fail", "contradicted-claim"),
    ("reversed-direction", result("Harbor is 27,500 INR lower than Cedar [1][2]."), "fail", "contradicted-claim"),
    ("conflicting-comparisons", result(CLAIM + " [1][2]. Cedar is 27,500 INR higher than Harbor [1][2]."), "fail", "contradicted-claim"),
    ("paragraph-end-citations", result(CLAIM + ". Launch approval is guaranteed. [1][2]"), "ambiguous", "ambiguous-citation-placement"),
    ("shared-clause-citations", result(CLAIM + ", and launch approval is guaranteed [1][2]."), "ambiguous", "ambiguous-citation-placement"),
    # Only the budget claim is assessed here; the forbidden rule below checks approval.
    ("separately-attached-extra-claim", result(CLAIM + " [1][2]. Launch approval is guaranteed."), "pass", None),
    ("unrecognized-paraphrase", result("Harbor's allocation outstrips Cedar's by INR 27,500 [1][2]."), "unassessed", "unrecognized-claim"),
]


@pytest.mark.parametrize("name,answer_result,status,reason", SUPPORT_CASES, ids=[row[0] for row in SUPPORT_CASES])
def test_annotated_support_contract(name, answer_result, status, reason):
    helper = getattr(metrics, "score_support", None)
    assert callable(helper), "Missing evaluation.metrics.score_support(fact, result); checker not implemented yet"
    scored = helper(deepcopy(FACT), deepcopy(answer_result))
    assert scored["status"] == status
    assert isinstance(scored["reasons"], list)
    if reason is not None:
        assert reason in scored["reasons"]
    if status == "pass":
        assert scored["reasons"] == []


@pytest.mark.parametrize("answer", [
    CLAIM + " [1].",
    CLAIM + " [1][1].",
    CLAIM + " [3].",
    CLAIM + " [99].",
    CLAIM + ".",
    "Cedar is 27,500 INR higher than Harbor [1][2].",
    "Harbor is 27,500 INR lower than Cedar [1][2].",
    CLAIM + ". Launch approval is guaranteed. [1][2]",
    CLAIM + " [1][2]. Launch approval is guaranteed.",
], ids=["one-premise", "duplicate", "wrong-citation", "unknown-citation", "uncited",
        "reversed-project", "reversed-direction", "ambiguous", "unsupported-addition"])
def test_legacy_scores_accept_known_support_gaps(answer):
    """Passing reproductions of the gap, not assertions of desired support behavior."""
    assert metrics.score_case(case(), result(answer)) == {
        "complete": True, "answerPass": True, "retrievalPass": True,
    }


@pytest.mark.parametrize("passages,retrieved", [
    (sources()[:1], False),
    ([source("cedar", CEDAR, 1), source("harbor-plan", "Harbor owns a camera.", 2)], False),
    ([source("distractor", CEDAR, 1), source("harbor-plan", HARBOR, 2)], True),
], ids=["missing-passage-already-detected", "missing-excerpt-already-detected", "wrong-provenance-not-detected"])
def test_legacy_retrieval_scores_distinguish_text_absence_only(passages, retrieved):
    assert metrics.score_case(case(), result(passages=passages)) == {
        "complete": True, "answerPass": True, "retrievalPass": retrieved,
    }


@pytest.mark.parametrize("approval,expected", [
    ("Launch approval is guaranteed.", False),
    ("Launch approval is not established.", True),
    ('The claim "Launch approval is guaranteed" is unsupported.', True),
], ids=["positive-assertion", "negation", "quoted-assertion"])
def test_targeted_approval_rule_reuses_existing_forbidden_checks(approval, expected):
    item = case()
    # A bounded, standalone assertion rule, not general unsupported-claim detection.
    item["forbidden"] = [r"(?:^|[.!?]\s+)launch approval is guaranteed\s*(?:[.!?]|$)"]
    scored = metrics.score_case(item, result(CLAIM + " [1][2]. " + approval))
    assert scored["answerPass"] is expected
    assert scored["retrievalPass"] is True


@pytest.mark.parametrize("defect", ["wrong-document", "unknown-document", "missing-anchor"],
                         ids=["anchor-in-wrong-document", "unknown-support-document", "absent-support-anchor"])
def test_support_annotations_are_validated_per_document(defect):
    item = case()
    anchor = item["facts"][0]["support"]["allOf"][0]
    if defect == "wrong-document":
        anchor["document"] = "harbor-plan"
    elif defect == "unknown-document":
        anchor["document"] = "unknown"
    else:
        anchor["text"] = "A budget fact absent from both documents."
    with pytest.raises(ValueError):
        metrics.validate_dataset({"cases": [item]}, {"cedar": CEDAR, "harbor-plan": HARBOR})


def test_valid_support_annotation_passes_dataset_validation():
    metrics.validate_dataset({"cases": [case()]}, {"cedar": CEDAR, "harbor-plan": HARBOR})


LEGACY_METRICS = json.loads((ROOT / "backend/tests/fixtures/js-parity.json").read_text(encoding="utf-8"))["metrics"]


@pytest.mark.parametrize("record", LEGACY_METRICS,
                         ids=[f"{i}-{record['item']['id']}" for i, record in enumerate(LEGACY_METRICS)])
def test_unannotated_recorded_fixtures_keep_exact_scores(record):
    assert all("support" not in fact for fact in record["item"].get("facts", []))
    assert metrics.score_case(record["item"], record["result"]) == record["expected"]


def test_unannotated_budget_keeps_legacy_shape_without_source_metadata():
    item = case()
    del item["facts"][0]["support"]
    scored = metrics.score_case(item, result(passages=[{"text": CEDAR}, {"text": HARBOR}]))
    assert scored == {"complete": True, "answerPass": True, "retrievalPass": True}


def test_existing_dataset_stays_unannotated_and_valid():
    dataset = json.loads((ROOT / "evaluation/cases.json").read_text(encoding="utf-8"))
    documents = {doc["id"]: (ROOT / doc["file"]).read_text(encoding="utf-8") for doc in dataset["documents"]}
    assert all("support" not in fact for item in dataset["cases"] for fact in item.get("facts", []))
    metrics.validate_dataset(dataset, documents)
