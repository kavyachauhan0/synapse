export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function publicError(error) {
  if (error instanceof AppError) return error.message;
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return 'The operation timed out or was stopped. Please try again.';
  if (/PasswordException/.test(error.name)) return 'This PDF is password-protected. Upload an unlocked copy.';
  if (/InvalidPDFException|UnknownErrorException/.test(error.name)) return 'This PDF could not be read. Try exporting a fresh text-based PDF.';
  if (error.status === 429 || error.statusCode === 429 || /rate.limit|quota exceeded/i.test(error.message)) return 'The AI provider is busy or its demo allowance has been reached. Please wait a minute and try again.';
  if (/fetch failed|ECONNREFUSED|connect ECONN|ETIMEDOUT/i.test(error.message)) return 'A required service is temporarily unavailable. Please try again shortly.';
  if (/not found.*model|model.*not found/i.test(error.message)) return 'The configured Ollama model is missing. Run npm run doctor to check model names.';
  return 'The operation could not be completed. Please try again; the service may be temporarily unavailable.';
}
