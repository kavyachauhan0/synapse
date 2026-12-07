"""Whitelisted diagnostics: never persist raw exceptions, URLs or provider bodies."""
import math
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import httpx

from backend.synapse.errors import AppError

SERVICES = {"Groq", "Qdrant", "Ollama", "Application"}
CODES = {"ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EACCES", "EPERM",
         "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_SOCKET", "ABORT_ERR", "ERR_NETWORK",
         "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
         "rate_limit_exceeded", "invalid_api_key", "model_not_found", "insufficient_quota", "context_length_exceeded"}
CATEGORIES = {"unknown", "application", "rate-limit", "authentication", "timeout", "connection", "service", "request"}


def service_error(error, service):
    if service in SERVICES and not getattr(error, "evaluation_service", None):
        error.evaluation_service = service
    return error


@asynccontextmanager
async def with_service(service):
    try:
        yield
    except Exception as error:
        raise service_error(error, service)


def error_details(error):
    details, queue, seen = {"service": "Unknown", "category": "unknown"}, [error], set()
    timed_out, connection_error = False, False
    for index, item in enumerate(queue):
        if index >= 24:
            break
        if id(item) in seen:
            continue
        seen.add(id(item))
        if details["service"] == "Unknown" and getattr(item, "evaluation_service", None) in SERVICES:
            details["service"] = item.evaluation_service
        application_error = isinstance(item, AppError)
        if application_error and index == 0:
            details.update(service="Application", category="application")
        response = getattr(item, "response", None)
        status = getattr(item, "status_code", None) or getattr(response, "status_code", None)
        if not application_error and isinstance(status, int) and 100 <= status <= 599:
            details.setdefault("status", status)
        body = getattr(item, "body", None)
        body = body.get("error", body) if isinstance(body, dict) else {}
        code = getattr(item, "code", None) or body.get("code")
        if code in CODES:
            details.setdefault("code", code)
        if isinstance(item, (TimeoutError, httpx.TimeoutException)) or type(item).__name__ == "APITimeoutError":
            timed_out = True
        if isinstance(item, (ConnectionError, httpx.NetworkError)) or type(item).__name__ == "APIConnectionError":
            connection_error = True
        headers = getattr(response, "headers", None) or getattr(item, "headers", {})
        raw = headers.get("retry-after") if headers else None
        if raw is not None and "retryAfterSeconds" not in details:
            try:
                seconds = float(raw)
            except (ValueError, TypeError):
                try:
                    seconds = math.ceil((parsedate_to_datetime(raw) - datetime.now(timezone.utc)).total_seconds())
                except (TypeError, ValueError, OverflowError):
                    seconds = -1
            if math.isfinite(seconds) and 0 <= seconds <= 604800:
                details["retryAfterSeconds"] = seconds
        cause = getattr(item, "__cause__", None) or getattr(item, "__context__", None)
        if cause:
            queue.append(cause)
        queue.extend(list(getattr(item, "exceptions", []))[:8])
    status, code = details.get("status", 0), details.get("code", "")
    if status == 429 or code in {"rate_limit_exceeded", "insufficient_quota"}:
        details["category"] = "rate-limit"
    elif status in {401, 403} or code == "invalid_api_key":
        details["category"] = "authentication"
    elif code in {"model_not_found", "context_length_exceeded"}:
        details["category"] = "request"
    elif timed_out or any(part in code for part in ("TIMEOUT", "TIMEDOUT", "ABORT")):
        details["category"] = "timeout"
    elif connection_error or code:
        details["category"] = "connection"
    elif status >= 500:
        details["category"] = "service"
    elif status >= 400:
        details["category"] = "request"
    return details


def diagnostic_summary(details):
    details = details or {}
    service = details.get("service") if details.get("service") in SERVICES else "Unknown"
    category = details.get("category") if details.get("category") in CATEGORIES else "unknown"
    status = details.get("status")
    status = status if isinstance(status, int) and 100 <= status <= 599 else "not reported"
    code = details.get("code") if details.get("code") in CODES else "not reported"
    retry = details.get("retryAfterSeconds")
    retry_text = f"{retry:g} seconds" if isinstance(retry, (int, float)) and math.isfinite(retry) and 0 <= retry <= 604800 else "not provided"
    return f"Service: {service} | Category: {category} | HTTP status: {status} | Code: {code} | Retry after: {retry_text}"
