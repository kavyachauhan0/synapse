import { createHash } from 'node:crypto';
import { cleanText, headings, terms } from '../utils/document-text.js';
import { splitText } from './document.service.js';

export const MAX_CONTEXT_CHARACTERS = 10000;

export function sourceKey(source) {
  return `${source.documentId}:${source.page || ''}:${cleanText(source.text).replace(/\s+/g, ' ')}`;
}

function source(document, page, text, retrieval, extra = {}) {
  return { id: createHash('sha256').update(`${document.id}:${page}:${text}`).digest('hex').slice(0, 24),
    documentId: document.id, userId: document.userId, name: document.name, page: page || null,
    text, score: null, retrieval, ...extra };
}

export function mentionedDocuments(question, documents) {
  const quoted = [...question.matchAll(/["\u201c]([^"\u201d]{5,})["\u201d]/g)].map(match => match[1].toLowerCase());
  const normalize = text => cleanText(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const query = normalize(question);
  const matches = documents.filter(document => {
    const titles = [(document.name || '').replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '),
      ...(document.pagesContent?.[0]?.text || '').split('\n').slice(0, 12).filter(line => line.length <= 130)];
    return titles.some(title => {
      const value = normalize(title);
      return value.length >= 5 && ((terms(title).length >= 2 && query.includes(value)) || quoted.some(name => normalize(name) === value));
    });
  });
  // Generic words such as "budget" must never silently remove a selected document.
  return matches.length ? matches : documents;
}

export async function textChunks(documents, signal) {
  const chunks = [];
  for (const document of documents) {
    signal?.throwIfAborted();
    for (const page of document.pagesContent || []) {
      for (const text of await splitText(page.text)) chunks.push(source(document, page.page, text, 'keyword'));
    }
  }
  return chunks;
}

export async function sectionSources(documents, plan, signal) {
  const result = [];
  for (const document of documents) {
    signal?.throwIfAborted();
    const pages = (document.pagesContent || []).map(page => ({ ...page, text: cleanText(page.text) }));
    let offset = 0;
    const ranges = pages.map(page => { const range = { ...page, start: offset, end: offset + page.text.length }; offset = range.end + 1; return range; });
    const full = pages.map(page => page.text).join('\n');
    const marks = headings(full);
    const mark = marks.find(item => item.name === plan.section);
    if (!mark) continue;
    const next = marks.find(item => item.start > mark.start && item.depth <= mark.depth);
    let end = next?.start ?? full.length;
    if (plan.section === 'abstract') {
      const footer = full.slice(mark.bodyStart, end).search(/^(?:[\u2217*\u2020\u2021]\s*\S|\d+(?:st|nd|rd|th) Conference\b|arXiv:)/mi);
      if (footer >= 0) end = mark.bodyStart + footer;
    }
    for (const range of ranges) {
      const start = Math.max(range.start, mark.bodyStart), stop = Math.min(range.end, end);
      if (stop <= start) continue;
      const text = full.slice(start, stop).trim();
      if (!text) continue;
      for (const chunk of await splitText(text, 2000, 0)) result.push(source(document, range.page, chunk, 'section', { section: plan.section, directQuote: plan.direct }));
    }
  }
  const bounded = boundedSources(result, 12);
  return bounded.map(source => ({ ...source, partial: bounded.length < result.length }));
}

export async function pageSources(documents, plan) {
  const result = [];
  for (const document of documents) for (const page of document.pagesContent || []) {
    if (page.page !== plan.page) continue;
    for (const text of await splitText(page.text, 2000, 0)) result.push(source(document, page.page, text, 'page', { directQuote: plan.direct }));
  }
  const bounded = boundedSources(result, 12);
  return bounded.map(source => ({ ...source, partial: bounded.length < result.length }));
}

export function keywordRanking(query, chunks) {
  const queryTerms = terms(query);
  const tokenSets = chunks.map(chunk => new Set(terms(chunk.text)));
  const frequency = new Map(queryTerms.map(term => [term, tokenSets.filter(set => set.has(term)).length]));
  return chunks.map((chunk, index) => {
    const hits = queryTerms.filter(term => tokenSets[index].has(term));
    const weight = hits.reduce((sum, term) => sum + 1 + Math.log((chunks.length + 1) / ((frequency.get(term) || 0) + 1)), 0);
    return { ...chunk, keywordWeight: weight, hits: hits.length };
  }).filter(chunk => chunk.hits >= Math.min(2, queryTerms.length) && chunk.hits > 0)
    .sort((a, b) => b.keywordWeight - a.keywordWeight);
}

export function boundedSources(candidates, maximum = 8) {
  const seen = new Set(), result = [];
  let total = 0;
  for (const candidate of candidates) {
    const key = sourceKey(candidate);
    if (seen.has(key) || !candidate.text?.trim()) continue;
    if (result.length >= maximum || total + candidate.text.length > MAX_CONTEXT_CHARACTERS) continue;
    seen.add(key); total += candidate.text.length;
    const { keywordWeight: _weight, hits: _hits, ...item } = candidate;
    result.push({ ...item, citation: result.length + 1 });
  }
  return result;
}

export function overviewSources(chunks, documents, mode) {
  const groups = documents.map(doc => chunks.filter(chunk => chunk.documentId === doc.id));
  const selected = [];
  for (const group of groups) {
    if (mode === 'actions') group.sort((a, b) => (b.text.match(/\b(?:must|should|needs? to|deadline|due|owner|action|todo)\b/gi) || []).length - (a.text.match(/\b(?:must|should|needs? to|deadline|due|owner|action|todo)\b/gi) || []).length);
    // Conclusions often precede pages of references. Prioritize recognizable findings
    // and their next chunk, then sample beginning/end/middle within the bounded budget.
    const priority = text => /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*\s+)?conclusions?\b/i.test(text) ? 0
      : /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*\s+)?results?\b/i.test(text) ? 1
        : /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*\s+)?abstract\b/i.test(text) ? 2
          : /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*\s+)?limitations?\b/i.test(text) ? 3 : 9;
    const findings = group.map((chunk, index) => ({ index, priority: priority(chunk.text) })).filter(item => item.priority < 9)
      .sort((a, b) => a.priority - b.priority).flatMap(item => [group[item.index], group[item.index + 1]]).filter(Boolean);
    const order = mode === 'actions' ? group : [group[0], ...findings, group.at(-1), group[Math.floor(group.length / 2)], ...group];
    selected.push(order.filter(Boolean));
  }
  const interleaved = [];
  for (let i = 0; i < Math.max(0, ...selected.map(group => group.length)); i++) for (const group of selected) if (group[i]) interleaved.push({ ...group[i], retrieval: 'overview' });
  return boundedSources(interleaved);
}

export function fuseSources(semantic, lexical, maximum) {
  const scores = new Map();
  for (const list of [semantic, lexical]) list.forEach((item, index) => {
    const key = sourceKey(item), previous = scores.get(key);
    scores.set(key, { source: previous ? { ...previous.source, retrieval: 'hybrid' } : item, rank: (previous?.rank || 0) + 1 / (60 + index + 1) });
  });
  return boundedSources([...scores.values()].sort((a, b) => b.rank - a.rank).map(item => item.source), maximum);
}
