import { diagnosticSummary } from './diagnostics.mjs';

const normalize = text => String(text || '').normalize('NFKC').replace(/\\%/g, '%').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const matches = (pattern, text) => new RegExp(pattern, 'i').test(normalize(text));
const contains = (text, phrase) => normalize(text).includes(normalize(phrase));

export function validateDataset(dataset, documents) {
  const ids = new Set();
  for (const item of dataset.cases) {
    if (ids.has(item.id)) throw new Error(`Duplicate evaluation ID: ${item.id}`);
    ids.add(item.id);
    if (!item.question || !item.reference || !item.documents?.length) throw new Error(`Incomplete evaluation case: ${item.id}`);
    const authorized = item.documents.map(id => {
      if (!documents.has(id)) throw new Error(`Unknown evaluation document: ${id}`);
      return documents.get(id);
    }).join('\n');
    for (const fact of item.facts || []) {
      new RegExp(fact.pattern, 'i');
      if (![fact.evidence].flat().every(evidence => contains(authorized, evidence))) throw new Error(`Reference evidence is absent from fixture: ${item.id}`);
      if (!matches(fact.pattern, item.reference)) throw new Error(`Reference answer fails its own matcher: ${item.id}`);
    }
    if (item.answerable === false && !item.abstention) throw new Error(`Missing abstention rule: ${item.id}`);
  }
}

export function scoreCase(item, result) {
  const sources = result.sources || [];
  const complete = !result.error && Boolean(result.answer?.trim());
  const forbidden = (item.forbidden || []).some(pattern => matches(pattern, result.answer));
  const answerPass = complete && !forbidden && (item.answerable === false
    ? matches(item.abstention, result.answer)
    : item.facts.every(fact => matches(fact.pattern, result.answer)));
  if (item.answerable === false) return { complete, answerPass, retrievalPass: null };
  const retrievalPass = item.facts.every(fact => [fact.evidence].flat().every(evidence => sources.some(source => contains(source.text, evidence))));
  return { complete, answerPass, retrievalPass };
}

export function summarize(results) {
  const completed = results.filter(item => item.score.complete);
  const answerable = results.filter(item => item.score.retrievalPass !== null);
  const unknown = results.filter(item => item.score.retrievalPass === null);
  const times = completed.map(item => item.elapsedMs).sort((a, b) => a - b);
  const metric = (items, key) => ({ passed: items.filter(item => item.score[key]).length, total: items.length });
  return {
    attempted: results.length, completed: completed.length, errors: results.length - completed.length,
    accuracy: metric(results, 'answerPass'), retrieval: metric(answerable, 'retrievalPass'),
    unknown: metric(unknown, 'answerPass'),
    averageMs: times.length ? times.reduce((sum, time) => sum + time, 0) / times.length : null,
  };
}

export function renderReport(dataset, results, metadata) {
  const summary = summarize(results);
  const percent = metric => summary.completed && metric.total ? `${(metric.passed / metric.total * 100).toFixed(1)}% (${metric.passed}/${metric.total})` : 'Not measured';
  const seconds = value => value === null ? 'Not measured' : `${(value / 1000).toFixed(2)} s`;
  const cell = value => String(value ?? '').replaceAll('|', '\\|').replace(/\s+/g, ' ');
  const pass = value => value === null ? 'N/A' : value ? 'Pass' : 'Fail';
  let verdict;
  if (!summary.completed) verdict = 'No completed real answers were obtained. Answer quality has not been established. Resolve the setup/provider errors below and run again.';
  else if (summary.completed < dataset.cases.length) verdict = 'This run is incomplete. Treat these numbers as partial results, not the score for the full benchmark.';
  else if (summary.accuracy.passed === summary.accuracy.total && summary.retrieval.passed === summary.retrieval.total) verdict = 'All checks passed on this small benchmark: the tested facts were retrieved and answered correctly by the configured reference rules. This does not guarantee correctness on other documents.';
  else verdict = 'Some checks failed. Use the table below to see whether the model lacked evidence or failed to include the expected answer facts. A valid paraphrase can also fail a pattern-based rule.';
  const lines = [
    '# Synapse answer-quality evaluation', '',
    `Generated: ${metadata.date}.`, '',
    `Chat model: **${metadata.chatModel || 'not initialized'}**. Embeddings: **${metadata.embedModel || 'not initialized'}**.`, '',
    `Benchmark version: ${dataset.version}. Planned questions: **${dataset.cases.length}**. Attempted: **${summary.attempted}**. Completed answers: **${summary.completed}**. Request failures: **${summary.errors}**.`, '',
    `Pipeline version: **${metadata.pipelineVersion || 'not recorded'}**. Response paths: **${results.filter(item => item.responseKind === 'generated').length} generated**, **${results.filter(item => item.responseKind === 'extracted').length} directly extracted**, **${results.filter(item => item.responseKind === 'not-found').length} not-found notices**.`, '',
    `Samples: **${dataset.documents.length} documents** covering plans, policies, invoices, visitor information, experiments, a research-style paper, release notes, and operations guidance. Cases include lookups, paraphrases, calculations, multiple-document questions, section extraction, summaries, action items, follow-ups, conflicting values, and missing information.`, '',
    '## Simple summary', '', verdict, '',
    '| Metric | Result | What it means |', '| --- | --- | --- |',
    `| Reference-answer pass rate | ${percent(summary.accuracy)} | Questions whose answers contain every expected reference fact and avoid configured incorrect claims. Includes missing-information questions. |`,
    `| Evidence retrieval hit rate | ${percent(summary.retrieval)} | Answerable questions where the passages actually sent through the graph contain all required reference evidence. |`,
    `| Average response time | ${seconds(summary.averageMs)} | Average workflow time across generated answers and direct extraction/not-found paths. Caching is off; indexing and inter-question pauses are excluded. Lower is faster. |`, '',
    `Missing-information checks: **${summary.completed ? `${summary.unknown.passed}/${summary.unknown.total}` : 'not measured'}** passed. The expected behavior is to acknowledge that a fact was not specified.`, '',
    '## How to explain these metrics in an interview', '',
    '- Answer pass rate: "I compared generated answers against known reference facts."',
    '- Retrieval hit rate: "I checked whether the model actually received the evidence needed for the question."',
    '- Response time: "I timed the real uncached retrieval-and-generation pipeline."', '',
    '## Per-question results', '',
    '| Question | Level | Answer | Evidence | Time |', '| --- | --- | --- | --- | --- |',
  ];
  for (const item of dataset.cases) {
    const result = results.find(result => result.id === item.id);
    lines.push(`| ${cell(item.question)} | ${cell(item.level)} | ${result ? pass(result.score.answerPass) : 'Not run'} | ${result ? pass(result.score.retrievalPass) : 'Not run'} | ${result ? seconds(result.elapsedMs) : 'N/A'} |`);
  }
  const failures = results.filter(result => !result.score.complete || !result.score.answerPass || result.score.retrievalPass === false);
  if (failures.length) lines.push('', '## What needs attention', '');
  for (const result of failures) {
    const item = dataset.cases.find(item => item.id === result.id);
    lines.push(`### ${item.id}`, '', `Question: ${item.question}`, '', `Reference: ${item.reference}`, '', `Generated: ${cell(result.answer) || '(no answer)'}`, '');
    if (result.error) {
      lines.push(`Request error: ${result.error}`, '');
      if (result.errorDetails) lines.push(`Diagnostics: ${diagnosticSummary(result.errorDetails)}`, '');
      else lines.push('Diagnostic details were not recorded for this request.', '');
    }
    else if (!result.score.answerPass) lines.push('Review the expected facts and generated wording. This may be an answer error, an invented detail, or a limitation of the configured pattern matchers.', '');
    if (result.score.retrievalPass === false) lines.push('The returned passages did not contain all expected evidence. Investigate retrieval/ranking or evidence handling before blaming the model.', '');
  }
  if (metadata.setupError) {
    lines.push('## Setup error', '', metadata.setupError, '');
    if (metadata.setupErrorDetails) lines.push(`Diagnostics: ${diagnosticSummary(metadata.setupErrorDetails)}`, '');
  }
  if (metadata.cleanupError) {
    lines.push('## Cleanup note', '', metadata.cleanupError, '');
    if (metadata.cleanupErrorDetails) lines.push(`Diagnostics: ${diagnosticSummary(metadata.cleanupErrorDetails)}`, '');
  }
  if (metadata.scoringNote) lines.push('Scoring note: ' + metadata.scoringNote, '');
  lines.push('', '## What this result does and does not show', '',
    '- Generated answers use real Groq calls and ordinary search uses Qdrant plus keyword ranking. Section/page requests use saved extracted text; direct quotes and explicit missing-section notices do not call a model. Responses were not mocked. Caching is off; only designated follow-up cases receive fixture history. This is not a deployment test.',
    '- This is a small reference benchmark, not overall accuracy on every document. Matching checks known facts and configured wrong claims; it can miss subtle errors or reject valid paraphrases. It does not measure full faithfulness or citation correctness.',
    `- ${dataset.cases.filter(item => item.answerable === false).length} missing-information questions count toward answer scoring but not evidence retrieval, because they have no answer passage. Failed attempted requests count as failed checks; questions not attempted are Not run. No completed answers means Not measured.`,
    '- Full generated answers and source passages are saved locally in evaluation/runs/latest.json. Keep the dataset size and model name with any resume claim.', '');
  return lines.join('\n');
}
