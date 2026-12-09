"""Offline runner/report integration for annotated support and legacy scores."""
from copy import deepcopy
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from backend.tests.test_evaluation_support import CEDAR, CLAIM, HARBOR, case, result, source
from evaluation import metrics
from evaluation import run


def test_runner_maps_runtime_document_ids_without_mutating_evidence():
    original = result()
    original["sources"][0]["fixtureDocumentId"] = "forged"
    before = deepcopy(original)
    mapping = {"runtime-document-cedar": "cedar", "runtime-document-harbor-plan": "harbor-plan"}
    recorded = run.score_result(case(), original, mapping)
    assert original == before
    assert recorded["sources"][0]["fixtureDocumentId"] == "cedar"
    assert "fixtureDocumentId" not in recorded["sources"][2]
    assert recorded["score"] == metrics.score_case(case(), original)
    assert recorded["support"] == [{"factIndex": 0, "status": "pass", "reasons": []}]


def test_runner_does_not_trust_unknown_runtime_document_ids():
    original = result()
    recorded = run.score_result(case(), original, {})
    assert all("fixtureDocumentId" not in passage for passage in recorded["sources"])
    assert recorded["support"][0]["status"] == "fail"
    assert "missing-provenance" in recorded["support"][0]["reasons"]


def test_runner_keeps_unannotated_score_and_omits_support():
    item = case()
    del item["facts"][0]["support"]
    original = result(passages=[{"text": CEDAR}, {"text": HARBOR}])
    recorded = run.score_result(item, original, {})
    assert "support" not in recorded
    assert recorded["score"] == {"complete": True, "answerPass": True, "retrievalPass": True}
    assert recorded["sources"] == original["sources"]


@pytest.mark.parametrize("answer,error", [("", None), (CLAIM + " [1][2].", "synthetic failure")])
def test_incomplete_workflow_never_gets_support_pass(answer, error):
    original = result(answer)
    if error:
        original["error"] = error
    recorded = run.score_result(case(), original, {
        "runtime-document-cedar": "cedar", "runtime-document-harbor-plan": "harbor-plan",
    })
    assert recorded["support"][0]["status"] == "unassessed"
    assert recorded["support"][0]["reasons"] == ["incomplete-answer"]
    assert metrics.summarize_support([recorded]) == {
        "total": 1, "pass": 0, "fail": 0, "ambiguous": 0, "unassessed": 1,
    }


def test_support_summary_includes_all_annotated_facts_and_excludes_unannotated():
    item = case()
    item["facts"] += [deepcopy(item["facts"][0]), {"pattern": "27500", "evidence": CEDAR}]
    recorded = run.score_result(item, result(), {
        "runtime-document-cedar": "cedar", "runtime-document-harbor-plan": "harbor-plan",
    })
    assert [claim["factIndex"] for claim in recorded["support"]] == [0, 1]
    assert metrics.summarize_support([recorded])["total"] == 2


def test_repeated_claim_does_not_borrow_citations_from_another_occurrence():
    scored = metrics.score_support(case()["facts"][0], result(CLAIM + ". " + CLAIM + " [1][2]."))
    assert scored == {"status": "ambiguous", "reasons": ["ambiguous-citation-placement"]}


def test_duplicate_source_citation_numbers_are_ambiguous():
    passages = [source("cedar", CEDAR, 1), source("harbor-plan", HARBOR, 1)]
    scored = metrics.score_support(case()["facts"][0], result(CLAIM + " [1].", passages))
    assert scored == {"status": "ambiguous", "reasons": ["ambiguous-citation-number"]}


@pytest.mark.parametrize("prefix", ['The assertion "', 'It is not true that '])
def test_claim_substrings_inside_quotes_or_negation_are_unassessed(prefix):
    scored = metrics.score_support(case()["facts"][0], result(prefix + CLAIM + " [1][2]."))
    assert scored == {"status": "unassessed", "reasons": ["unrecognized-claim"]}


@pytest.mark.parametrize("change", ["empty-anchors", "blank-anchor", "empty-patterns", "unselected-document"])
def test_invalid_support_schema_cannot_silently_pass(change):
    item = case()
    support = item["facts"][0]["support"]
    documents = {"cedar": CEDAR, "harbor-plan": HARBOR, "unselected": CEDAR}
    if change == "empty-anchors":
        support["allOf"] = []
    elif change == "blank-anchor":
        support["allOf"][0]["text"] = " "
    elif change == "empty-patterns":
        support["claimPatterns"] = []
    else:
        support["allOf"][0]["document"] = "unselected"
    with pytest.raises(ValueError):
        metrics.validate_dataset({"cases": [item]}, documents)


@pytest.fixture
def offline_evaluation(tmp_path, monkeypatch):
    """Reusable runner harness: synthetic documents, providers and configuration."""
    evaluation = tmp_path / "evaluation"
    evaluation.mkdir()
    (tmp_path / "cedar.txt").write_text(CEDAR, encoding="utf-8")
    (tmp_path / "harbor.txt").write_text(HARBOR, encoding="utf-8")
    answers = {
        "pass": CLAIM + " [1][2].",
        "fail": CLAIM + " [1].",
        "ambiguous": CLAIM + ". Launch approval is guaranteed. [1][2]",
        "unassessed": "Harbor's allocation outstrips Cedar's by INR 27,500 [1][2].",
    }
    cases = []
    for label in [*answers, "unannotated", "not-run"]:
        item = case()
        item.update(id=label, question=label, level="synthetic")
        if label == "unannotated":
            del item["facts"][0]["support"]
        cases.append(item)
    dataset = {"version": "synthetic", "documents": [
        {"id": "cedar", "file": "cedar.txt"}, {"id": "harbor-plan", "file": "harbor.txt"},
    ], "cases": cases}
    (evaluation / "cases.json").write_text(json.dumps(dataset), encoding="utf-8")
    monkeypatch.setattr(run, "ROOT", tmp_path)
    # The runner's existence check is faked; no credential file is created/read.
    original_exists = Path.exists
    monkeypatch.setattr(Path, "exists", lambda path: True if path == tmp_path / ".env.cloud.local"
                        else original_exists(path))
    monkeypatch.setattr(run, "load_dotenv", lambda *args, **kwargs: False)
    monkeypatch.setenv("DEPLOYMENT_MODE", "offline-test")
    monkeypatch.setattr(run, "read_config", lambda: SimpleNamespace(
        collection="unused", chat_model="synthetic", embed_model="synthetic"))
    monkeypatch.setattr(run, "AIService", lambda config: object())
    seen_evidence = []
    scenario = SimpleNamespace(root=tmp_path, dataset=dataset, failures={}, index_error=None,
                               seen_evidence=seen_evidence, args=SimpleNamespace(
                                   validate_only=False, case=list(answers) + ["unannotated"],
                                   output=None, delay=0))

    class OfflineRag:
        def __init__(self, config, ai):
            self.collection = config.collection + "_offline"

        async def index(self, chunks):
            assert len(chunks) == 2
            if scenario.index_error:
                raise scenario.index_error

        async def request(self, method, path):
            assert method == "GET" and path.endswith("/exists")
            return {"exists": False}

        async def close(self):
            pass

    def graph_factory(*, emit, **kwargs):
        class OfflineGraph:
            async def ainvoke(self, state):
                passages = [{"documentId": doc["id"], "text": doc["pagesContent"][0]["text"],
                             "citation": i + 1} for i, doc in enumerate(state["documents"])]
                seen_evidence.append(passages)
                emit("sources", passages)
                emit("token", {"text": answers.get(state["question"], answers["pass"])})
                if state["question"] in scenario.failures:
                    raise scenario.failures[state["question"]]
                return {"sources": passages}
        return OfflineGraph()

    monkeypatch.setattr(run, "RagService", OfflineRag)
    monkeypatch.setattr(run, "create_agent_graph", graph_factory)
    return scenario


async def test_offline_runner_persists_separate_support_and_report(offline_evaluation):
    scenario = offline_evaluation
    assert await run.evaluate(scenario.args) == 0
    evaluation = scenario.root / "evaluation"
    saved = json.loads((evaluation / "runs/latest.json").read_text(encoding="utf-8"))
    assert saved["summary"]["accuracy"] == {"passed": 5, "total": 5}
    assert saved["supportSummary"] == {"total": 4, "pass": 1, "fail": 1, "ambiguous": 1, "unassessed": 1}
    assert [row["support"][0]["status"] for row in saved["results"][:4]] == ["pass", "fail", "ambiguous", "unassessed"]
    assert "support" not in saved["results"][-1]
    assert all("fixtureDocumentId" not in passage for group in scenario.seen_evidence for passage in group)
    report = (evaluation / "RESULTS.md").read_text(encoding="utf-8")
    assert "25.0% (1/4)" in report
    assert "Ambiguous: **1**" in report and "Unassessed: **1**" in report
    assert "unannotated | — | Not assessed" in report
    assert "All legacy answer and retrieval checks passed" in report
    # Separately render the full planned dataset to verify unattempted annotations.
    report = metrics.render_report(scenario.dataset, saved["results"], saved["metadata"])
    assert "not-run | 1 | Not run" in report


def saved_run(scenario):
    evaluation = scenario.root / "evaluation"
    return (json.loads((evaluation / "runs/latest.json").read_text(encoding="utf-8")),
            (evaluation / "RESULTS.md").read_text(encoding="utf-8"))


def rate_limit_error():
    request = httpx.Request("POST", "https://synthetic.invalid")
    response = httpx.Response(429, request=request, headers={"retry-after": "30"})
    return run.service_error(httpx.HTTPStatusError("synthetic rate limit", request=request, response=response), "Groq")


async def test_rate_limit_failure_and_remaining_cases_are_visible(offline_evaluation):
    scenario = offline_evaluation
    scenario.args.case = None
    scenario.failures["fail"] = rate_limit_error()
    assert await run.evaluate(scenario.args) == 1
    saved, report = saved_run(scenario)
    assert [row["id"] for row in saved["results"]] == ["pass", "fail"]
    assert saved["summary"]["accuracy"] == {"passed": 1, "total": 2}
    assert saved["summary"]["errors"] == 1
    assert saved["supportSummary"] == {"total": 2, "pass": 1, "fail": 0, "ambiguous": 0, "unassessed": 1}
    failed = saved["results"][1]
    assert failed["support"][0]["reasons"] == ["incomplete-answer"]
    assert failed["errorDetails"]["category"] == "rate-limit"
    assert "Remaining questions were not attempted" in saved["metadata"]["setupError"]
    assert "Planned questions: **6**. Attempted: **2**. Completed answers: **1**. Request failures: **1**." in report
    assert "50.0% (1/2)" in report
    assert "fail | 1 | Unassessed | incomplete-answer" in report
    assert "ambiguous | 1 | Not run" in report
    assert "unannotated | — | Not run | No support annotation" in report
    assert "not-run | 1 | Not run" in report
    assert "Service: Groq" in report and "HTTP status: 429" in report


async def test_timeout_is_in_denominator_and_next_case_still_runs(offline_evaluation):
    scenario = offline_evaluation
    scenario.args.case = ["pass", "fail", "unannotated"]
    scenario.failures["fail"] = run.service_error(httpx.ReadTimeout("synthetic timeout"), "Groq")
    assert await run.evaluate(scenario.args) == 1
    saved, report = saved_run(scenario)
    assert [row["id"] for row in saved["results"]] == ["pass", "fail", "unannotated"]
    assert saved["summary"]["accuracy"] == {"passed": 2, "total": 3}
    assert saved["summary"]["errors"] == 1
    assert saved["supportSummary"] == {"total": 2, "pass": 1, "fail": 0, "ambiguous": 0, "unassessed": 1}
    assert "Planned questions: **3**. Attempted: **3**. Completed answers: **2**. Request failures: **1**." in report
    assert "fail | 1 | Unassessed | incomplete-answer" in report
    assert "Category: timeout" in report and "Service: Groq" in report
    assert "50.0% (1/2)" in report


async def test_no_completed_answers_does_not_hide_attempted_support_failure(offline_evaluation):
    scenario = offline_evaluation
    scenario.args.case = None
    scenario.failures["pass"] = rate_limit_error()
    assert await run.evaluate(scenario.args) == 1
    saved, report = saved_run(scenario)
    assert saved["summary"]["completed"] == 0
    assert saved["summary"]["accuracy"] == {"passed": 0, "total": 1}
    assert saved["supportSummary"] == {"total": 1, "pass": 0, "fail": 0, "ambiguous": 0, "unassessed": 1}
    assert "Support pass rate: **0.0% (0/1)**" in report
    assert "No completed real answers" in report
    assert "fail | 1 | Not run" in report
    assert "HTTP status: 429" in report


async def test_indexing_failure_leaves_every_case_not_run(offline_evaluation):
    scenario = offline_evaluation
    scenario.args.case = None
    scenario.index_error = httpx.ConnectError("synthetic indexing outage")
    assert await run.evaluate(scenario.args) == 1
    saved, report = saved_run(scenario)
    assert saved["results"] == []
    assert saved["summary"]["attempted"] == 0
    assert saved["supportSummary"] == {"total": 0, "pass": 0, "fail": 0, "ambiguous": 0, "unassessed": 0}
    assert saved["metadata"]["setupErrorDetails"] == {"service": "Qdrant", "category": "connection"}
    assert "Support pass rate: **Not measured**" in report
    assert "## Setup error" in report and "Service: Qdrant" in report
    assert "pass | 1 | Not run" in report
    assert "unannotated | — | Not run | No support annotation" in report


async def test_unannotated_provider_failure_stays_in_legacy_counts(offline_evaluation):
    scenario = offline_evaluation
    scenario.args.case = ["unannotated", "not-run"]
    scenario.failures["unannotated"] = rate_limit_error()
    assert await run.evaluate(scenario.args) == 1
    saved, report = saved_run(scenario)
    assert saved["summary"]["accuracy"] == {"passed": 0, "total": 1}
    assert saved["summary"]["errors"] == 1
    assert saved["supportSummary"]["total"] == 0
    assert "support" not in saved["results"][0]
    assert "Support pass rate: **Not measured**" in report
    assert "unannotated | — | Not assessed | No support annotation" in report
    assert "not-run | 1 | Not run" in report
    assert "HTTP status: 429" in report


def test_unannotated_report_does_not_invent_support_measurement():
    item = case()
    item.update(level="synthetic")
    del item["facts"][0]["support"]
    recorded = run.score_result(item, {**result(), "id": item["id"], "elapsedMs": 1}, {})
    dataset = {"version": "synthetic", "documents": [], "cases": [item]}
    report = metrics.render_report(dataset, [recorded], {"date": "synthetic"})
    assert "Support pass rate: **Not measured**" in report
    assert "No support annotation" in report
