import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/utils/errors.js';
import { serviceError, withService, errorDetails, diagnosticSummary } from '../../evaluation/diagnostics.mjs';
import { renderReport } from '../../evaluation/metrics.mjs';

test('nested Qdrant network failures retain service and network code without raw error text', async () => {
  const cause = new AggregateError([Object.assign(new Error('private connection URL'), { code: 'ECONNRESET' })]);
  let caught;
  try { await withService('Qdrant', async () => { throw new TypeError('fetch failed with private credentials', { cause }); }); }
  catch (error) { caught = error; }
  assert.deepEqual(errorDetails(caught), { service: 'Qdrant', category: 'connection', code: 'ECONNRESET' });
});

test('Groq rate limits expose only safe status, API code and retry-after seconds', () => {
  const error = serviceError(Object.assign(new Error('Secret request body'), {
    status: 429, error: { code: 'rate_limit_exceeded', message: 'Do not print this' },
    headers: new Headers({ 'Retry-After': '45', Authorization: 'Bearer PRIVATE_KEY' }),
  }), 'Groq');
  const details = errorDetails(error);
  assert.deepEqual(details, { service: 'Groq', category: 'rate-limit', status: 429, code: 'rate_limit_exceeded', retryAfterSeconds: 45 });
  assert.match(diagnosticSummary(details), /Retry after: 45 seconds/);
  assert.doesNotMatch(JSON.stringify(details), /PRIVATE_KEY|Secret|Do not print/);
});

test('response headers, authentication and HTTP-date retry values are supported', () => {
  const retry = new Date(Date.now() + 60000).toUTCString();
  const details = errorDetails(serviceError({ response: { status: 401, headers: { 'Retry-After': retry } } }, 'Groq'));
  assert.equal(details.category, 'authentication');
  assert.ok(details.retryAfterSeconds >= 58 && details.retryAfterSeconds <= 60);
});

test('missing details remain unknown instead of inventing a cause or wait time', () => {
  const details = errorDetails(new Error('Something failed'));
  assert.deepEqual(details, { service: 'Unknown', category: 'unknown' });
  assert.match(diagnosticSummary(details), /HTTP status: not reported/);
  assert.match(diagnosticSummary(details), /Retry after: not provided/);
  const timeout = errorDetails(Object.assign(new Error('Wait expired'), { name: 'TimeoutError' }));
  assert.match(diagnosticSummary(timeout), /Category: timeout/);
});

test('application response limits are not reported as provider HTTP failures', () => {
  const details = errorDetails(serviceError(new AppError(502, 'Answer reached its length limit.'), 'Groq'));
  assert.equal(details.service, 'Application'); assert.equal(details.category, 'application');
  assert.equal(details.status, undefined);
});

test('nested service labels and immutable SDK errors preserve original metadata', () => {
  const original = Object.freeze(Object.assign(new Error('private'), { status: 503 }));
  const wrapped = serviceError(original, 'Qdrant');
  assert.equal(errorDetails(wrapped).status, 503);
  assert.equal(errorDetails(serviceError(wrapped, 'Groq')).service, 'Qdrant');
  const cycle = {}; cycle.cause = cycle;
  assert.equal(errorDetails(cycle).service, 'Unknown');
});

test('diagnostics refuse arbitrary error/header values and re-whitelist stored report fields', () => {
  const details = errorDetails({ status: 'private-secret', code: 'private-secret', headers: { 'Retry-After': 'private-secret' } });
  assert.doesNotMatch(diagnosticSummary(details), /private-secret/);
  assert.doesNotMatch(diagnosticSummary({ service: 'private-secret', category: 'private-secret', code: 'private-secret', retryAfterSeconds: 'private-secret' }), /private-secret/);
});

test('Markdown failures include safe diagnostics while older runs remain explicitly unrecorded', () => {
  const dataset = { version: 4, documents: [{ id: 'doc' }], cases: [{ id: 'failed', question: 'Budget?', reference: '42', level: 'easy' }] };
  const result = { id: 'failed', answer: '', error: 'A required service is temporarily unavailable.', elapsedMs: 100,
    score: { complete: false, answerPass: false, retrievalPass: false }, errorDetails: { service: 'Qdrant', category: 'connection', code: 'ECONNRESET' } };
  const report = renderReport(dataset, [result], { date: '2026-12-06' });
  assert.match(report, /Diagnostics: Service: Qdrant/); assert.match(report, /ECONNRESET/);
  delete result.errorDetails;
  assert.match(renderReport(dataset, [result], { date: '2026-12-06' }), /Diagnostic details were not recorded/);
});
