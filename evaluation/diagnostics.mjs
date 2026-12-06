// Whitelisted fields only. Never save raw errors, URLs, bodies or credentials.
const services = new Set(['Groq', 'Qdrant', 'Ollama', 'Application']);
const codes = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EACCES', 'EPERM',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET', 'ABORT_ERR', 'ERR_NETWORK',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'rate_limit_exceeded', 'invalid_api_key', 'model_not_found', 'insufficient_quota', 'context_length_exceeded']);

export function serviceError(error, service) {
  if (!error || typeof error !== 'object') error = new Error('Request failed');
  if (services.has(service) && !error.evaluationService) {
    try { Object.defineProperty(error, 'evaluationService', { value: service, configurable: true }); }
    catch { return Object.assign(new Error('Request failed', { cause: error }), { evaluationService: service }); }
  }
  return error;
}

export async function withService(service, operation) {
  try { return await operation(); }
  catch (error) { throw serviceError(error, service); }
}

function header(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') return headers.get(name);
  const key = Object.keys(headers).find(key => key.toLowerCase() === name);
  return key ? headers[key] : undefined;
}

export function errorDetails(error) {
  const details = { service: 'Unknown', category: 'unknown' };
  const queue = [error], seen = new Set();
  for (let i = 0; i < queue.length && i < 24; i++) {
    const item = queue[i];
    if (!item || typeof item !== 'object' || seen.has(item)) continue;
    seen.add(item);
    if (details.service === 'Unknown' && services.has(item.evaluationService)) details.service = item.evaluationService;
    const applicationError = item.constructor?.name === 'AppError';
    if (applicationError && i === 0) { details.service = 'Application'; details.category = 'application'; }
    const status = Number(item.status ?? item.statusCode ?? item.response?.status);
    if (!applicationError && !details.status && Number.isInteger(status) && status >= 100 && status <= 599) details.status = status;
    const code = [item.code, item.error?.code].find(value => codes.has(value));
    if (!details.code && code) details.code = code;
    if (details.retryAfterSeconds === undefined) {
      const raw = header(item.headers, 'retry-after') ?? header(item.response?.headers, 'retry-after');
      let seconds;
      if (typeof raw === 'string' || typeof raw === 'number') {
        if (/^\d+(?:\.\d+)?$/.test(String(raw).trim())) seconds = Number(raw);
        else if (/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), .+ GMT$/.test(String(raw))) seconds = Math.ceil((Date.parse(raw) - Date.now()) / 1000);
      }
      if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 604800) details.retryAfterSeconds = seconds;
    }
    if (item.cause) queue.push(item.cause);
    if (Array.isArray(item.errors)) queue.push(...item.errors.slice(0, 8));
  }
  if (details.status === 429 || ['rate_limit_exceeded', 'insufficient_quota'].includes(details.code)) details.category = 'rate-limit';
  else if (details.status === 401 || details.status === 403 || details.code === 'invalid_api_key') details.category = 'authentication';
  else if (['model_not_found', 'context_length_exceeded'].includes(details.code)) details.category = 'request';
  else if (/TIMEOUT|TIMEDOUT|ABORT/.test(details.code || '') || ['AbortError', 'TimeoutError'].includes(error?.name)) details.category = 'timeout';
  else if (details.code) details.category = 'connection';
  else if (details.status >= 500) details.category = 'service';
  else if (details.status >= 400) details.category = 'request';
  return details;
}

export function diagnosticSummary(details) {
  // Re-whitelist stored data before formatting a public report.
  const clean = errorDetails({ evaluationService: details?.service, status: details?.status, code: details?.code });
  const retry = Number(details?.retryAfterSeconds);
  const category = ['unknown', 'application', 'rate-limit', 'authentication', 'timeout', 'connection', 'service', 'request'].includes(details?.category) ? details.category : clean.category;
  return [`Service: ${clean.service}`, `Category: ${category}`,
    `HTTP status: ${clean.status || 'not reported'}`, `Code: ${clean.code || 'not reported'}`,
    `Retry after: ${details?.retryAfterSeconds !== undefined && Number.isFinite(retry) && retry >= 0 && retry <= 604800 ? `${retry} seconds` : 'not provided'}`].join(' | ');
}
