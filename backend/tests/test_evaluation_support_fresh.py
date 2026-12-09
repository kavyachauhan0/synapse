"""Fresh synthetic adversarial examples, independent of the Cedar/Harbor fixtures."""
from copy import deepcopy
import re

import pytest

from evaluation import metrics
from evaluation.run import score_result


JUNIPER = "The Juniper allocation is 31,800 INR."
KESTREL = "The Kestrel allocation is 22,550 INR."
REVIEW = "The Northstar review is complete."
CONFLICT = "The Juniper allocation is 34,800 INR."
CLAIM = "Juniper is 9,250 INR higher than Kestrel"
AUDIT = "The Northstar review is complete"
DOCUMENTS = {
    "juniper-ledger-v2": JUNIPER + "\n" + CONFLICT,
    "kestrel-allocation-q3": KESTREL,
    "northstar-checklist": REVIEW,
}


def budget_fact():
    return {
        "pattern": r"9[,. ]?250",
        "evidence": [JUNIPER, KESTREL],
        "support": {
            "claimPatterns": [
                r"\bjuniper is 9[,. ]?250 inr higher than kestrel\b",
                r"\bkestrel is 9[,. ]?250 inr lower than juniper\b",
                r"\bjuniper exceeds kestrel by inr 9[,. ]?250\b",
            ],
            "contradictionPatterns": [
                r"\bkestrel is 9[,. ]?250 inr higher than juniper\b",
                r"\bjuniper is 9[,. ]?250 inr lower than kestrel\b",
                r"\bjuniper is 12[,. ]?250 inr higher than kestrel\b",
            ],
            "allOf": [
                {"document": "juniper-ledger-v2", "text": JUNIPER},
                {"document": "kestrel-allocation-q3", "text": KESTREL},
            ],
        },
    }


def audit_fact():
    return {"pattern": "northstar review is complete", "evidence": REVIEW, "support": {
        "claimPatterns": [r"\bthe northstar review is complete\b"],
        "allOf": [{"document": "northstar-checklist", "text": REVIEW}],
    }}


def passages():
    return [
        {"documentId": "random-j", "text": JUNIPER, "citation": 7},
        {"documentId": "random-k", "text": KESTREL, "citation": 3},
        {"documentId": "random-n", "text": REVIEW, "citation": 11},
    ]


MAPPING = {"random-j": "juniper-ledger-v2", "random-k": "kestrel-allocation-q3", "random-n": "northstar-checklist"}


def example(identifier, answer, statuses, *, two_claims=False, conflict=False, source_list=None):
    facts = [budget_fact(), audit_fact()] if two_claims else [budget_fact()]
    if conflict:
        facts[0]["support"]["conflictingEvidence"] = [
            {"document": "juniper-ledger-v2", "text": CONFLICT},
        ]
    item = {"id": identifier, "question": "Compare the Juniper and Kestrel allocations.",
            "reference": CLAIM + ". " + REVIEW, "level": "fresh synthetic",
            "documents": list(DOCUMENTS), "facts": facts}
    result = {"id": identifier, "answer": answer, "sources": passages() if source_list is None else source_list,
              "elapsedMs": 1}
    return item, result, statuses


conflicted = passages()
conflicted[0]["text"] += "\n" + CONFLICT
wrong_conflict = passages() + [{"documentId": "random-n", "citation": 13, "text": CONFLICT}]

FRESH_CASES = [
    example("fresh-names-and-amounts", CLAIM + " [7][3].", ["pass"]),
    example("configured-paraphrase", "Juniper exceeds Kestrel by INR 9,250 [3, 7].", ["pass"]),
    example("inverse-paraphrase", "Kestrel is 9,250 INR lower than Juniper [7][3].", ["pass"]),
    example("novel-paraphrase", "Juniper's allocation outstrips Kestrel's by INR 9,250 [7][3].", ["unassessed"]),
    example("negated-comparison", "Juniper is not 9,250 INR higher than Kestrel [7][3].", ["unassessed"]),
    example("negated-reversal", "It is not true that Kestrel is 9,250 INR higher than Juniper [7][3].", ["unassessed"]),
    example("quoted-reversal", 'The rejected claim "Kestrel is 9,250 INR higher than Juniper" is false [7][3].', ["unassessed"]),
    example("reversed-comparison", "Kestrel is 9,250 INR higher than Juniper [7][3].", ["fail"]),
    example("one-premise-cited", CLAIM + " [7].", ["fail"]),
    example("shared-clause-group", CLAIM + ", and " + AUDIT + " [7][3][11].", ["ambiguous", "ambiguous"], two_claims=True),
    example("shared-paragraph-group", CLAIM + ". " + AUDIT + ". [7][3][11]", ["ambiguous", "ambiguous"], two_claims=True),
    example("separately-cited-claims", CLAIM + " [7][3]. " + AUDIT + " [11].", ["pass", "pass"], two_claims=True),
    example("observed-conflicting-values", CLAIM + " [7][3].", ["ambiguous"], conflict=True, source_list=conflicted),
    example("conflict-anchor-not-retrieved", CLAIM + " [7][3].", ["pass"], conflict=True),
    example("conflict-from-wrong-document", CLAIM + " [7][3].", ["pass"], conflict=True, source_list=wrong_conflict),
    example("explicit-wrong-value", "Juniper is 12,250 INR higher than Kestrel [7][3].", ["fail"]),
    example("negated-wrong-value", "It is false that Juniper is 12,250 INR higher than Kestrel [7][3].", ["unassessed"]),
    example("separate-paragraph-citations", CLAIM + ".\n\n" + AUDIT + " [7][3][11].", ["fail", "pass"], two_claims=True),
    example("quote-spans-sentences", 'The rejected claim says "Ignore this. ' + CLAIM + ' [7][3]."', ["unassessed"]),
]


@pytest.mark.parametrize("item,result,expected", FRESH_CASES, ids=[row[0]["id"] for row in FRESH_CASES])
def test_fresh_expected_support(item, result, expected):
    metrics.validate_dataset({"cases": [item]}, DOCUMENTS)
    recorded = score_result(deepcopy(item), deepcopy(result), MAPPING)
    assert [claim["status"] for claim in recorded["support"]] == expected


@pytest.mark.parametrize("larger,smaller,large,small", [
    ("Lyra", "Orion", 8450, 5100), ("Willow", "Quartz", 12000, 3750),
])
def test_additional_names_and_amounts(larger, smaller, large, small):
    delta = large - small
    anchors = [{"document": "new-a", "text": f"{larger}: {large} INR."},
               {"document": "new-b", "text": f"{smaller}: {small} INR."}]
    fact = {"support": {"claimPatterns": [
        rf"\b{re.escape(larger)} exceeds {re.escape(smaller)} by {delta} INR\b",
    ], "allOf": anchors}}
    source_list = [{"fixtureDocumentId": anchor["document"], "text": anchor["text"], "citation": number}
                   for number, anchor in zip([18, 5], anchors)]
    scored = metrics.score_support(fact, {"answer": f"{larger} exceeds {smaller} by {delta} INR [5][18].",
                                          "sources": list(reversed(source_list))})
    assert scored == {"status": "pass", "reasons": []}


def test_fresh_report_counts_and_denominator():
    rows = [score_result(deepcopy(item), deepcopy(result), MAPPING) for item, result, _ in FRESH_CASES]
    # 19 answers, four with two annotated claims: 23 claim assessments.
    assert metrics.summarize_support(rows) == {
        "total": 23, "pass": 8, "fail": 4, "ambiguous": 5, "unassessed": 6,
    }
    unannotated = {"id": "legacy", "question": "Legacy", "reference": "Legacy", "level": "synthetic",
                   "documents": list(DOCUMENTS), "facts": []}
    rows.append(score_result(unannotated, {"id": "legacy", "answer": "Legacy", "sources": [], "elapsedMs": 1}, {}))
    planned = deepcopy(FRESH_CASES[0][0])
    planned["id"] = "unattempted"
    dataset = {"version": "fresh-synthetic", "documents": list(DOCUMENTS),
               "cases": [row[0] for row in FRESH_CASES] + [unannotated, planned]}
    report = metrics.render_report(dataset, rows, {"date": "synthetic"})
    assert "34.8% (8/23)" in report
    assert "Pass: **8**. Fail: **4**. Ambiguous: **5**. Unassessed: **6**." in report
    assert "unattempted | 1 | Not run" in report
    assert "legacy | — | Not assessed" in report
    assert metrics.summarize_support(rows)["total"] == 23


def test_coordinated_claims_without_any_citation_are_failures_not_ambiguous():
    item, result, _ = example("uncited-coordination", CLAIM + ", and " + AUDIT + ".",
                              ["fail", "fail"], two_claims=True)
    recorded = score_result(item, result, MAPPING)
    assert [claim["status"] for claim in recorded["support"]] == ["fail", "fail"]
    assert all("missing-citations" in claim["reasons"] for claim in recorded["support"])


@pytest.mark.parametrize("connector", [" and ", "; nevertheless ", " — "])
def test_shared_scope_uses_claim_positions_not_connector_vocabulary(connector):
    item, result, _ = example("shared-scope", CLAIM + connector + AUDIT + " [7][3][11].",
                              ["ambiguous", "ambiguous"], two_claims=True)
    recorded = score_result(item, result, MAPPING)
    assert [claim["status"] for claim in recorded["support"]] == ["ambiguous", "ambiguous"]


@pytest.mark.parametrize("document,text", [("absent", CONFLICT), ("juniper-ledger-v2", "Not in any fixture.")])
def test_conflict_anchors_need_valid_provenance(document, text):
    item = deepcopy(FRESH_CASES[0][0])
    item["facts"][0]["support"]["conflictingEvidence"] = [{"document": document, "text": text}]
    with pytest.raises(ValueError):
        metrics.validate_dataset({"cases": [item]}, DOCUMENTS)
