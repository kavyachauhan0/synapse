import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RagService } from '../src/services/rag.service.js';
import { DocumentService } from '../src/services/document.service.js';
import { createAgentGraph } from '../src/agents/graph.js';
import { cleanText, contextualQuery, headings, questionPlan } from '../src/utils/document-text.js';
import { sectionSources, pageSources, textChunks, keywordRanking, overviewSources, fuseSources, MAX_CONTEXT_CHARACTERS } from '../src/services/retrieval.js';
import { textPDF } from './helpers/pdf.js';

const doc = (text, extra = {}) => ({ id: 'research', userId: 'alice', name: 'river-study.md', embeddingModel: 'embed', pagesContent: [{ page: 1, text }], ...extra });
const section = (text, name = 'abstract') => sectionSources([doc(text)], { section: name, direct: true });

for (const [name, text] of [
  ['plain', 'Abstract\nWe propose a river sensor.\nIntroduction\nUnrelated background.'],
  ['markdown', '# Abstract\nWe propose a river sensor.\n# Introduction\nUnrelated background.'],
  ['numbered', '0 Abstract\nWe propose a river sensor.\n1 Introduction\nUnrelated background.'],
  ['inline colon', 'Abstract: We propose a river sensor.\nIntroduction\nUnrelated background.'],
  ['inline dash', 'Abstract\u2014We propose a river sensor.\n1 Introduction\nUnrelated background.'],
  ['inline whitespace', 'Abstract We propose a river sensor.\n1 Introduction\nUnrelated background.'],
  ['bold Markdown', '**Abstract**\nWe propose a river sensor.\n**Introduction**\nUnrelated background.'],
  ['inline period', 'Abstract. We propose a river sensor.\nIntroduction\nUnrelated background.'],
]) test(`section lookup supports ${name} abstract headings and stops at the next section`, async () => {
  const found = await section(text);
  assert.equal(found.length, 1); assert.match(found[0].text, /river sensor/);
  assert.doesNotMatch(found[0].text, /Unrelated background/);
  assert.equal(found[0].page, 1); assert.equal(found[0].score, null);
});

for (const [name, query] of [['abstract', 'Give me the abstract'], ['introduction', 'Show the introduction'], ['methods', 'Explain the methodology section'], ['conclusion', 'Summarize the conclusions'], ['references', 'Show the bibliography'], ['results', 'What does the results section say?']]) {
  test(`recognizes a request for ${name}`, () => { assert.equal(questionPlan(query).section, name); });
}

test('section lookup spans PDF pages and includes subsection content without leaking the next section', async () => {
  const documents = [doc('', { pagesContent: [
    { page: 2, text: '2 Methods\nThe first stage samples a sensor.\n2.1 Sampling\nThe sampling period is 30 seconds.' },
    { page: 3, text: 'The second stage checks the calibration.\n3 Results\nThis must not appear.' },
  ] })];
  const found = await sectionSources(documents, { section: 'methods' });
  assert.deepEqual(found.map(source => source.page), [2, 3]);
  assert.match(found.map(source => source.text).join(' '), /30 seconds/);
  assert.doesNotMatch(found.map(source => source.text).join(' '), /must not appear/);
});

test('abstract lookup excludes contribution footnotes and ignores table-of-contents entries', async () => {
  const found = await section('Abstract ........ 1\nIntroduction .... 2\nAbstract\nThe genuine abstract.\n\u2217Equal contribution.\n1 Introduction\nBackground.');
  assert.equal(found[0].text, 'The genuine abstract.');
});

test('a sentence mentioning abstract is not treated as a section heading', async () => {
  assert.deepEqual(await section('Notes\nThe abstract is available elsewhere.\nOther details.'), []);
});

test('long sections preserve full selected excerpts and disclose partial coverage', async () => {
  const found = await section('Abstract\n' + 'The long study contains documented observations and measurements. '.repeat(300) + '\nIntroduction\nOther text.');
  assert.ok(found.every(source => source.partial));
  assert.ok(found.reduce((sum, source) => sum + source.text.length, 0) <= MAX_CONTEXT_CHARACTERS);
});

test('PDF text cleaning repairs ligatures, soft hyphens and line-broken words while preserving paragraphs', () => {
  assert.equal(cleanText(' ef\ufb01cient trans-\nducer\r\n\r\nSec\u00adtion\u00a0two '), 'efficient transducer\n\nSection two');
});

test('standalone questions do not inherit old topics, while short follow-ups keep user context', () => {
  const history = [{ role: 'user', content: 'What is the pilot budget?' }, { role: 'assistant', content: '15,000 INR.' }];
  assert.equal(contextualQuery('Give me the abstract', history), 'Give me the abstract');
  assert.match(contextualQuery('Who approved it?', history), /pilot budget/);
  assert.doesNotMatch(contextualQuery('Who approved it?', history), /15,000/);
});

test('keyword retrieval finds exact identifiers even when semantic scores are weak', async () => {
  const documents = [doc('Incident ZX-9041 was closed by Meera on 9 June.\n\nThe unrelated release was delayed.')];
  const rag = new RagService({ collection: 'test', embedModel: 'embed', profile: 'cloud' }, null, {}, { client: {} });
  rag.vectorStore = () => ({ async similaritySearchWithScore() { return []; } });
  const found = await rag.retrieve('Who closed ZX-9041?', 'alice', documents);
  assert.match(found[0].text, /Meera/); assert.equal(found[0].retrieval, 'keyword');
});

test('text-based lookup cannot use a foreign workspace document', async () => {
  const rag = new RagService({ collection: 'test', embedModel: 'embed' }, null, {}, { client: {} });
  assert.deepEqual(await rag.retrieve('Show the abstract', 'alice', [doc('Abstract\nPrivate.\nIntroduction\nOther.', { userId: 'bob' })]), []);
});

test('quoted document titles select the requested paper instead of another selected document', async () => {
  const documents = [doc('River Sensor Study\nAbstract\nRiver evidence.\nIntroduction\nDetails.'), doc('Mountain Survey\nAbstract\nMountain evidence.\nIntroduction\nDetails.', { id: 'mountain', name: 'mountain.pdf' })];
  const rag = new RagService({ collection: 'test', embedModel: 'embed' }, null, {}, { client: {} });
  const found = await rag.retrieve('Give me the abstract of "Mountain Survey"', 'alice', documents);
  assert.ok(found.length); assert.ok(found.every(source => source.documentId === 'mountain'));
});

test('overview samples beginning, end and middle and balances multiple documents', async () => {
  const documents = [doc('START ' + 'Filler measurement text. '.repeat(180) + ' END FINDING: calibration failed.'), doc('Other document states a second result.', { id: 'second', name: 'second.md' })];
  const chunks = await textChunks(documents);
  const found = overviewSources(chunks, documents, 'overview');
  assert.ok(found.some(source => source.text.includes('END FINDING')));
  assert.ok(found.some(source => source.documentId === 'second'));
  assert.ok(found.length <= 8);
});

test('overview includes a conclusion before a long references section', async () => {
  const documents = [doc('Research title\n' + 'Introductory context. '.repeat(100) + '\n\n6 Conclusion\nA larger trial is recommended before deployment.\n\nReferences\n' + 'Reference entry. '.repeat(700))];
  const found = overviewSources(await textChunks(documents), documents, 'overview');
  assert.ok(found.some(source => source.text.includes('A larger trial is recommended')));
});

test('action retrieval prioritizes actual tasks rather than unrelated opening text', async () => {
  const documents = [doc('Background '.repeat(300) + '\n\nPriya must deliver the calibration report by Friday.')];
  const found = overviewSources(await textChunks(documents), documents, 'actions');
  assert.match(found[0].text, /Priya must/);
});

test('rank fusion deduplicates identical text and preserves conflicting documents separately', async () => {
  const chunks = await textChunks([doc('The budget is 10,000 INR.'), doc('The budget is 12,000 INR.', { id: 'new', name: 'update.md' })]);
  const found = fuseSources([{ ...chunks[0], score: 0.8, retrieval: 'semantic' }], keywordRanking('budget INR', chunks), 6);
  assert.equal(found.length, 2); assert.equal(found[0].retrieval, 'hybrid');
  assert.deepEqual(found.map(source => source.citation), [1, 2]);
});

test('page lookup returns actual PDF page text, not a fabricated page for Markdown', async () => {
  assert.deepEqual(await pageSources([doc('Plain text.', { pagesContent: [{ page: null, text: 'Plain text.' }] })], { page: 1 }), []);
  const found = await pageSources([doc('PDF page text.')], { page: 1, direct: true });
  assert.equal(found[0].text, 'PDF page text.');
});

test('generated multi-page PDF extraction feeds section lookup with correct page attribution', async () => {
  const pdf = textPDF([
    ['River Sensor Study', 'Abstract', 'We evaluate a sensor using 48 samples.', '1 Introduction', 'Background text.'],
    ['2 Methods', 'The sensor samples every 30 seconds.', '3 Results', 'The error is 2.5 percent.'],
  ]);
  const pages = await new DocumentService({}, null, null).extract(pdf, 'pdf');
  assert.equal(pages.length, 2);
  const found = await sectionSources([doc('', { pagesContent: pages })], { section: 'abstract' });
  assert.match(found[0].text, /48 samples/); assert.equal(found[0].page, 1);
  assert.doesNotMatch(found[0].text, /Background text/);
});

test('direct section requests stream extracted text without model calls; missing sections give a precise notice', async () => {
  const rag = new RagService({ collection: 'test', embedModel: 'embed' }, null, {}, { client: {} });
  const documents = [doc('Abstract\nA deterministic source quotation.\nIntroduction\nBackground.')];
  for (const question of ['Give me the abstract', 'Show the limitations section']) {
    const graph = createAgentGraph({ rag, config: { profile: 'cloud' }, ai: { analyze() { throw new Error('Unnecessary model call'); }, stream() { throw new Error('Unnecessary model call'); } }, emit() {} });
    const result = await graph.invoke({ question, mode: 'qa', userId: 'alice', documents, history: [] });
    if (question.includes('abstract')) { assert.match(result.answer, /A deterministic source quotation/); assert.match(result.answer, /\[1\]/); }
    else assert.match(result.answer, /couldn't locate a readable limitations section/);
  }
});

test('a conceptual abstract-class question and writing a new abstract do not require an Abstract heading', () => {
  assert.equal(questionPlan('Explain abstract classes in Java').kind, 'search');
  assert.equal(questionPlan('Write an abstract for this paper').kind, 'overview');
});

test('a whole-paper summary mentioning its measurement result is not narrowed to the Results section', () => {
  assert.equal(questionPlan('Summarize this paper, including its main measurement result and recommendation.', 'summarize').kind, 'overview');
  assert.equal(questionPlan('Summarize the results section', 'summarize').kind, 'section');
});

test('section lookup ignores a compact table-of-contents page number', async () => {
  const found = await section('Abstract 1\nIntroduction 2\nAbstract\nActual study evidence.\nIntroduction\nOther material.');
  assert.equal(found[0].text, 'Actual study evidence.');
});

test('a generic budget query keeps selected documents even if a budget is only near the end', async () => {
  const documents = [doc('Budget\nOriginal allowance is 10,000 INR.'), doc('Operations notes\n' + 'Background context. '.repeat(100) + '\nAllowance budget is 12,000 INR.', { id: 'second' })];
  const rag = new RagService({ collection: 'test', embedModel: 'embed' }, null, {}, { client: {} });
  let ids;
  rag.vectorStore = () => ({ async similaritySearchWithScore(_query, _k, filter) { ids = filter.must[1].match.any; return []; } });
  await rag.retrieve('What is the budget?', 'alice', documents);
  assert.deepEqual(ids, ['research', 'second']);
});

test('conceptual methods questions fall back to ordinary search when the heading is absent', async () => {
  const rag = new RagService({ collection: 'test', embedModel: 'embed' }, null, {}, { client: {} });
  rag.vectorStore = () => ({ async similaritySearchWithScore() { return []; } });
  const found = await rag.retrieve('Explain the methods supported by HTTP', 'alice', [doc('HTTP methods include GET and POST.')]);
  assert.match(found[0].text, /GET and POST/);
});
