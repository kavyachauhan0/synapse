import asyncio
import httpx


class AppError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def public_error(error: BaseException) -> str:
    if isinstance(error, AppError):
        return str(error)
    if isinstance(error, (TimeoutError, asyncio.TimeoutError, httpx.TimeoutException)):
        return "The operation timed out or was stopped. Please try again."
    status = getattr(error, "status_code", None) or getattr(getattr(error, "response", None), "status_code", None)
    if status == 429:
        return "The AI provider is busy or its demo allowance has been reached. Please wait and try again."
    if isinstance(error, (httpx.NetworkError, ConnectionError, OSError)):
        return "A required service is temporarily unavailable. Please try again shortly."
    return "The operation could not be completed. Please try again; the service may be temporarily unavailable."
