import json
from pathlib import Path

import httpx
import pytest

from backend.synapse.errors import AppError
from evaluation.diagnostics import diagnostic_summary, error_details, service_error
from evaluation.metrics import render_report, summarize, validate_dataset


def test_dataset_references_and_report_scope():
    root = Path(__file__).resolve().parents[2]
    dataset = json.loads((root / "evaluation/cases.json").read_text(encoding="utf-8"))
    documents = {doc["id"]: (root / doc["file"]).read_text(encoding="utf-8") for doc in dataset["documents"]}
    validate_dataset(dataset, documents)
    assert len(dataset["cases"]) == 50 and len(documents) == 10
    report = render_report(dataset, [], {"date": "test", "pipelineVersion": 10})
    assert "Python" in report and "Not measured" in report and "No completed real answers" in report
    assert summarize([])["averageMs"] is None


@pytest.mark.parametrize("status,category", [(429, "rate-limit"), (401, "authentication"), (403, "authentication"), (503, "service"), (400, "request")])
def test_http_diagnostics_are_safe(status, category):
    request = httpx.Request("POST", "https://private.example?key=private-secret")
    response = httpx.Response(status, request=request, headers={"retry-after": "45"})
    error = httpx.HTTPStatusError("gsk_private_error_do_not_publish", request=request, response=response)
    details = error_details(service_error(error, "Groq"))
    assert details == {"service": "Groq", "category": category, "status": status, "retryAfterSeconds": 45.0}
    assert "private" not in json.dumps(details) and "private" not in diagnostic_summary(details)


def test_timeout_unknown_application_and_nested_cause():
    assert error_details(httpx.ReadTimeout("private"))["category"] == "timeout"
    assert error_details(AppError(502, "length limit")) == {"service": "Application", "category": "application"}
    assert error_details(ValueError("unknown private detail")) == {"service": "Unknown", "category": "unknown"}
    wrapped = RuntimeError("outer")
    wrapped.__cause__ = httpx.ConnectError("private URL")
    assert error_details(service_error(wrapped, "Qdrant"))["category"] == "connection"
    assert "private" not in diagnostic_summary({"service": "private", "category": "private", "code": "private", "retryAfterSeconds": "private"})
