import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { scoreCase, summarize, renderReport, validateDataset } from '../../evaluation/metrics.mjs';

const dataset = JSON.parse(await readFile(new URL('../../evaluation/cases.json', import.meta.url), 'utf8'));
const documents = new Map(await Promise.all(dataset.documents.map(async item => [item.id, await readFile(new URL(`../../${item.file}`, import.meta.url), 'utf8')])));
const budget = dataset.cases[0];
const correct = { answer: 'The pilot budget is 15,000 INR [1].', sources: [{ citation: 1, name: 'project-notes.md', text: documents.get('cedar') }], elapsedMs: 2000 };

test('LaTeX-escaped percentages are scored as the same number and still reject invented tax rates', () => {
  const item = dataset.cases.find(item => item.id === 'experiment-average-improvement');
  assert.equal(scoreCase(item, { answer: 'The decrease is 25\\% [1].', sources: [{ text: documents.get('experiment') }] }).answerPass, true);
  assert.equal(scoreCase(item, { answer: 'The decrease is 20\\% [1].', sources: [{ text: documents.get('experiment') }] }).answerPass, false);
  const tax = dataset.cases.find(item => item.id === 'invoice-unknown-tax');
  assert.equal(scoreCase(tax, { answer: 'The rate is not stated, but 18\\% was charged.' }).answerPass, false);
});

test('a no-specified-deadline paraphrase passes without accepting an invented date', () => {
  const item = dataset.cases.find(item => item.id === 'release-omar-deadline');
  assert.equal(scoreCase(item, { answer: 'There is no specified deadline for Omar.' }).answerPass, true);
  assert.equal(scoreCase(item, { answer: 'There is no specified deadline, but September 25, 2026 applies.' }).answerPass, false);
  const hotel = dataset.cases.find(item => item.id === 'travel-unknown-hotel');
  assert.equal(scoreCase(hotel, { answer: 'The policy documents do not specify a maximum reimbursement amount.' }).answerPass, true);
  assert.equal(scoreCase(hotel, { answer: 'The documents do not specify an amount; assume 500 INR.' }).answerPass, false);
});

test('benchmark reference facts and matchers agree with the sample documents', () => {
  validateDataset(dataset, documents);
  for (const item of dataset.cases) {
    const sources = item.documents.map((id, index) => ({ citation: index + 1, text: documents.get(id) }));
    const result = scoreCase(item, { answer: item.reference + ' ' + sources.map(source => `[${source.citation}]`).join(' '), sources });
    assert.equal(result.answerPass, true, item.id);
    if (item.answerable !== false) assert.equal(result.retrievalPass, true, item.id);
  }
});

test('evaluation separates missing retrieval evidence and wrong answers', () => {
  assert.deepEqual(scoreCase(budget, correct), { complete: true, answerPass: true, retrievalPass: true });
  const clipped = { ...correct, sources: [{ ...correct.sources[0], text: correct.sources[0].text.slice(0, 800) }] };
  assert.equal(scoreCase(budget, clipped).retrievalPass, false);
  assert.equal(scoreCase(budget, { ...correct, answer: 'The budget is 42,500 INR [1].' }).answerPass, false);
  assert.equal(scoreCase(budget, { ...correct, answer: 'No budget information is specified [1].' }).answerPass, false);
});

test('missing-information checks reject invented dates', () => {
  const item = dataset.cases.find(item => item.id === 'cedar-unknown-deadline');
  assert.equal(scoreCase(item, { answer: "Sam's deadline is not specified." }).answerPass, true);
  assert.equal(scoreCase(item, { answer: 'The deadline is not specified, but December 4, 2026 is likely.' }).answerPass, false);
  assert.equal(scoreCase(item, { answer: 'December 4, 2026.' }).answerPass, false);
});

test('missing-information checks accept unlisted facts but reject an invented tax percentage', () => {
  const item = dataset.cases.find(item => item.id === 'invoice-unknown-tax');
  assert.equal(scoreCase(item, { answer: 'The invoice does not list a GST rate, so it cannot be determined.' }).answerPass, true);
  assert.equal(scoreCase(item, { answer: 'The invoice does not list a rate, but GST was probably 18%.' }).answerPass, false);
});

test('calculation questions require retrieval of every input, not just the computed answer', () => {
  const item = dataset.cases.find(item => item.id === 'project-budget-difference');
  const result = { answer: 'Harbor is 27,500 INR higher.', sources: [{ text: documents.get('cedar') }] };
  assert.equal(scoreCase(item, result).answerPass, true);
  assert.equal(scoreCase(item, result).retrievalPass, false);
  result.sources.push({ text: documents.get('harbor-plan') });
  assert.equal(scoreCase(item, result).retrievalPass, true);
});

test('failed and partial evaluation reports do not claim completed benchmark accuracy', () => {
  const failed = { id: budget.id, answer: '', sources: [], error: 'Provider unavailable', elapsedMs: 1000 };
  failed.score = scoreCase(budget, failed);
  const summary = summarize([failed]);
  assert.equal(summary.completed, 0); assert.equal(summary.errors, 1); assert.equal(summary.averageMs, null);
  const report = renderReport(dataset, [failed], { date: 'test' });
  assert.match(report, /Not measured/); assert.match(report, /No completed real answers/); assert.match(report, /Not run/);
  const result = { ...correct, id: budget.id, score: scoreCase(budget, correct) };
  assert.match(renderReport(dataset, [result], { date: 'test' }), /run is incomplete/);
  assert.equal(summarize([result]).averageMs, 2000);
});
