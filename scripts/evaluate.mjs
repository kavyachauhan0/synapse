import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import { scoreCase, summarize, renderReport, validateDataset } from '../evaluation/metrics.mjs';
import { PIPELINE_VERSION } from '../backend/src/agents/guardrails.js';
import { withService, serviceError, errorDetails, diagnosticSummary } from '../evaluation/diagnostics.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dataset = JSON.parse(await readFile(path.join(root, 'evaluation/cases.json'), 'utf8'));
const delayMs = 12000;
const results = [];
const metadata = { date: new Date().toISOString(), cache: false, datasetVersion: dataset.version, pipelineVersion: PIPELINE_VERSION };
const prefix = `synapse_eval_${randomBytes(8).toString('hex')}`;
let rag, expectedCollection, cleanupError;

async function saveReports() {
  await mkdir(path.join(root, 'evaluation/runs'), { recursive: true });
  await writeFile(path.join(root, 'evaluation/RESULTS.md'), renderReport(dataset, results, metadata));
  await writeFile(path.join(root, 'evaluation/runs/latest.json'), JSON.stringify({ metadata, results, summary: summarize(results) }, null, 2));
}

try {
  const secretsPath = path.join(root, '.env.cloud.local');
  if (!existsSync(secretsPath)) throw new Error('Create .env.cloud.local with your existing Synapse cloud settings before evaluating.');
  // Load private cloud settings before the app configuration module loads local .env.
  dotenv.config({ path: secretsPath, override: true, quiet: true });
  process.env.DEPLOYMENT_MODE = 'cloud';
  process.env.GROQ_MODEL ||= 'openai/gpt-oss-20b';
  const { readConfig } = await import('../backend/src/config/env.js');
  const { createAI } = await import('../backend/src/services/ai.service.js');
  const { RagService } = await import('../backend/src/services/rag.service.js');
  const { splitText } = await import('../backend/src/services/document.service.js');
  const { createAgentGraph } = await import('../backend/src/agents/graph.js');
  const { publicError } = await import('../backend/src/utils/errors.js');
  const config = { ...readConfig(), collection: prefix };
  metadata.chatModel = config.chatModel; metadata.embedModel = config.embedModel;
  const documents = new Map();
  for (const document of dataset.documents) documents.set(document.id, await readFile(path.join(root, document.file), 'utf8'));
  validateDataset(dataset, documents);
  const provider = await withService('Groq', () => createAI(config));
  const ai = { ...provider,
    analyze: (...args) => withService('Groq', () => provider.analyze(...args)),
    async *stream(...args) {
      try { yield* provider.stream(...args); }
      catch (error) { throw serviceError(error, 'Groq'); }
    },
  };
  rag = new RagService(config, null, ai);
  const graphRag = { retrieve: (...args) => withService('Qdrant', () => rag.retrieve(...args)) };
  expectedCollection = rag.collection;
  const userId = randomUUID(), indexed = new Map(), chunks = [];
  for (const document of dataset.documents) {
    const id = randomUUID(), name = path.basename(document.file);
    indexed.set(document.id, { id, userId, name, embeddingModel: config.embedModel, status: 'ready', pagesContent: [{ page: null, text: documents.get(document.id) }] });
    for (const text of await splitText(documents.get(document.id))) chunks.push({ id: randomUUID(), userId, documentId: id, name, page: null, text });
  }
  console.log(`Evaluating ${config.chatModel} with ${config.embedModel}, hybrid/section retrieval, and direct section extraction. No response cache or LLM judge.`);
  console.log(`Indexing ${chunks.length} passages from ${documents.size} sample documents in an isolated collection.`);
  await withService('Qdrant', () => rag.index(chunks, undefined, AbortSignal.timeout(180000)));
  const selected = dataset.cases;
  for (const [index, item] of selected.entries()) {
    if (index && delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    const result = { id: item.id, answer: '', sources: [], elapsedMs: 0 };
    const started = performance.now();
    try {
      const signal = AbortSignal.timeout(240000);
      const graph = createAgentGraph({ rag: graphRag, ai, config, signal, emit(event, data) {
        if (event === 'sources') result.sources = data;
        if (event === 'token') result.answer += data.text;
      } });
      const output = await graph.invoke({ question: item.question, mode: item.mode || 'qa', userId, documents: item.documents.map(id => indexed.get(id)), history: item.history || [] }, { signal });
      result.responseKind = output.sources.length ? output.sources.every(source => source.directQuote) ? 'extracted' : 'generated' : 'not-found';
      if (!result.answer.trim()) throw new Error('The model returned an empty answer.');
    } catch (error) {
      result.error = error.message === 'The model returned an empty answer.' ? error.message : publicError(error);
      result.errorDetails = errorDetails(error);
    }
    result.elapsedMs = Math.round(performance.now() - started);
    result.score = scoreCase(item, result);
    results.push(result);
    console.log(`[${index + 1}/${selected.length}] ${item.id}: ${result.error ? 'request error' : result.score.answerPass ? 'answer pass' : 'answer check failed'} (${(result.elapsedMs / 1000).toFixed(1)}s)`);
    if (result.error) console.error('  ' + diagnosticSummary(result.errorDetails));
    // Keep a partial report even if a later provider call or terminal run stops.
    await saveReports();
    if (result.error && /allowance|busy/.test(result.error)) {
      metadata.setupError = 'Stopped early after a provider allowance/rate-limit error. Wait for your provider window to reset, then run again; remaining questions were not run.';
      break;
    }
  }
} catch (error) {
  // Do not write raw provider/connection errors or credentials into public reports.
  metadata.setupErrorDetails = errorDetails(error);
  metadata.setupError = metadata.setupErrorDetails.service === 'Unknown' && /Create .env.cloud.local|JWT_SECRET|configuration is missing|DEPLOYMENT_MODE|CLOUD_EMBED_MODEL|Reference |evaluation case|evaluation document/.test(error.message)
    ? error.message : 'Could not initialize real evaluation. Check your cloud settings, provider availability, network access, and Qdrant permissions. No model quality score can be inferred from this failure.';
  console.error(metadata.setupError);
  console.error(diagnosticSummary(metadata.setupErrorDetails));
} finally {
  if (rag && expectedCollection) {
    try {
      if (rag.collection !== expectedCollection || !expectedCollection.startsWith(`${prefix}_`)) throw new Error('Unexpected cleanup target');
      if ((await rag.client.collectionExists(expectedCollection)).exists) await rag.client.deleteCollection(expectedCollection);
    } catch (error) {
      cleanupError = `Temporary evaluation collection ${expectedCollection} could not be removed. Delete only this collection manually in Qdrant; visitor collections were not targeted.`;
      metadata.cleanupError = cleanupError;
      metadata.cleanupErrorDetails = errorDetails(serviceError(error, 'Qdrant'));
    }
  }
  await saveReports();
  console.log('Report: evaluation/RESULTS.md');
  const complete = results.length === dataset.cases.length && results.every(result => result.score.complete);
  if (!complete || metadata.setupError || cleanupError) process.exitCode = 1;
}
