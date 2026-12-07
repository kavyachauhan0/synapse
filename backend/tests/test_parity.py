"""Golden fixtures captured from the JavaScript implementation before migration."""
import json
from pathlib import Path

import pytest

from backend.synapse.guardrails import assess_request, checked_answer
from backend.synapse.text import clean_text, contextual_query, headings, question_plan, split_text, terms
from evaluation.metrics import score_case

DATA = json.loads((Path(__file__).parent / "fixtures/js-parity.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", DATA["questions"], ids=lambda case: case["question"][:70])
def test_javascript_request_parity(case):
    assert question_plan(case["question"], case["mode"]) == case["plan"]
    assert terms(case["question"]) == case["terms"]
    assert assess_request(case["question"]) == case["scope"]
    assert contextual_query(case["question"], case["history"]) == case["contextual"]


@pytest.mark.parametrize("case", DATA["text"])
def test_javascript_heading_parity(case):
    assert clean_text(case["text"]) == case["clean"]
    assert headings(clean_text(case["text"])) == case["headings"]


@pytest.mark.parametrize("case", DATA["outputs"])
def test_javascript_output_guard_parity(case):
    assert checked_answer(case["answer"], case["sources"]) == case["expected"]


@pytest.mark.parametrize("case", DATA["metrics"])
def test_javascript_evaluation_score_parity(case):
    assert score_case(case["item"], case["result"]) == case["expected"]


@pytest.mark.parametrize("case", DATA["chunks"], ids=lambda case: case["id"])
def test_javascript_chunking_parity(case):
    assert split_text(case["text"]) == case["expected"]
