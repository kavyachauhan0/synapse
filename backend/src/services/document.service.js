import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { AppError, publicError } from '../utils/errors.js';
import { cleanText } from '../utils/document-text.js';

let pdfRuntime;
async function loadPDFRuntime() {
  pdfRuntime ||= (async () => {
    // Initialize native canvas globals before PDF.js, as required in serverless Node.
    const { CanvasFactory, getData } = await import('pdf-parse/worker');
    const { PDFParse } = await import('pdf-parse');
    PDFParse.setWorker(getData());
    return { PDFParse, CanvasFactory };
  })().catch(error => { pdfRuntime = undefined; throw error; });
  return pdfRuntime;
}

export async function splitText(text, size = 1000, overlap = 150) {
  const normalized = cleanText(text);
  return new RecursiveCharacterTextSplitter({ chunkSize: size, chunkOverlap: overlap }).splitText(normalized);
}

export function publicDocument({ diskPath: _diskPath, pagesContent: _pages, hash: _hash, userId: _userId, vectorCollection: _collection, ...doc }) { return doc; }

// Request-bound ingestion: no local file storage, worker process, or post-response jobs.
export class DocumentService {
  constructor(config, store, rag) { Object.assign(this, { config, store, rag }); }
  async init() {}
  async lock(userId, operation) {
    const id = `documents:${userId}`;
    const token = await this.store.claimLease(id, 280);
    if (!token) throw new AppError(409, 'A library operation is already running. Please wait and try again.');
    try { return await operation(); }
    finally { await this.store.releaseLease(id, token); }
  }
  async extract(buffer, type) {
    if (type === 'pdf') {
      if (buffer.subarray(0, 5).toString() !== '%PDF-') throw new AppError(400, 'This file does not contain a valid PDF.');
      const { PDFParse, CanvasFactory } = await loadPDFRuntime();
      const parser = new PDFParse({ data: new Uint8Array(buffer), CanvasFactory });
      try {
        const info = await parser.getInfo();
        if (info.total > 25) throw new AppError(400, 'The demo accepts PDFs up to 25 pages.');
        const result = await parser.getText();
        return result.pages.map(page => ({ page: page.num, text: cleanText(page.text) }));
      } finally { await parser.destroy(); }
    }
    if (buffer.includes(0)) throw new AppError(400, 'Upload a UTF-8 text file, Markdown file, or PDF.');
    try { return [{ page: null, text: new TextDecoder('utf-8', { fatal: true }).decode(buffer) }]; }
    catch { throw new AppError(400, 'Text and Markdown files must use UTF-8 encoding.'); }
  }
  async upload(file, userId, signal) {
    return this.lock(userId, async () => {
      signal?.throwIfAborted();
      const existing = await this.store.list('documents', userId);
      if (existing.length >= (this.config.maxDocuments ?? 3)) throw new AppError(400, 'The demo supports 3 documents per workspace. Delete a file to add another.');
      const bytes = file.buffer;
      if (!bytes || bytes.length > (this.config.maxUploadBytes ?? 2097152)) throw new AppError(400, 'Files must be 2 MB or smaller.');
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (existing.some(doc => doc.hash === hash)) throw new AppError(409, 'This file is already in your library.');
      if (this.config.profile === 'cloud' && !await this.store.consumeQuota(`uploads:${new Date().toISOString().slice(0, 10)}`, 100)) throw new AppError(429, 'The shared demo upload allowance has been reached. Please try again tomorrow.');
      const name = path.basename(file.originalname.replaceAll('\\', '/')).replace(/[\x00-\x1f]/g, '').slice(0, 180);
      const doc = { id: randomUUID(), userId, name, size: bytes.length, type: path.extname(name).slice(1).toLowerCase(), hash,
        status: 'processing', chunks: 0, indexedChunks: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), error: null };
      await this.store.put('documents', doc);
      try {
        doc.pagesContent = await this.extract(bytes, doc.type);
        return await this.process(doc, signal);
      } catch (error) { return this.fail(doc, error); }
    });
  }
  async process(doc, signal) {
    signal?.throwIfAborted();
    const pages = doc.pagesContent || [];
    const characters = pages.reduce((sum, page) => sum + page.text.length, 0);
    if (characters > (this.config.maxCharacters ?? 50000)) throw new AppError(400, 'The demo accepts up to 50,000 extracted characters. Split this file into a smaller document.');
    const chunks = [];
    for (const page of pages) for (const text of await splitText(page.text)) chunks.push({ id: randomUUID(), userId: doc.userId, documentId: doc.id, name: doc.name, page: page.page, text });
    if (!chunks.length) throw new AppError(400, 'No readable text found. Scanned PDFs need OCR before uploading.');
    if (chunks.length > (this.config.maxChunks ?? 80)) throw new AppError(400, 'This file has too many passages. Split it into smaller documents.');
    Object.assign(doc, { chunks: chunks.length, characters, pages: pages.filter(page => page.page !== null).length || undefined, status: 'processing', error: null, indexedChunks: 0 });
    await this.store.put('documents', doc);
    await this.rag.remove(doc.userId, doc.id, doc.vectorCollection);
    await this.rag.index(chunks, async count => { doc.indexedChunks = count; await this.store.put('documents', doc); }, signal);
    signal?.throwIfAborted();
    Object.assign(doc, { status: 'ready', embeddingModel: this.config.embedModel, vectorCollection: this.rag.collection, updatedAt: new Date().toISOString() });
    await this.store.put('documents', doc);
    return publicDocument(doc);
  }
  async fail(doc, error) {
    // Remove oversized extraction instead of storing an unbounded MongoDB record.
    if ((doc.pagesContent || []).reduce((sum, page) => sum + page.text.length, 0) > (this.config.maxCharacters ?? 50000)) delete doc.pagesContent;
    console.error(`Document ${doc.id}:`, error.message);
    await this.rag.remove(doc.userId, doc.id, doc.vectorCollection).catch(cleanup => console.error('Vector cleanup:', cleanup.message));
    Object.assign(doc, { status: 'failed', error: publicError(error), updatedAt: new Date().toISOString() });
    await this.store.put('documents', doc);
    return publicDocument(doc);
  }
  async retry(id, userId, signal) {
    return this.lock(userId, async () => {
      const doc = await this.store.get('documents', id, userId);
      if (!doc) throw new AppError(404, 'Document not found.');
      if (!doc.pagesContent?.length && doc.diskPath && this.config.profile !== 'cloud') doc.pagesContent = await this.extract(await readFile(doc.diskPath), doc.type);
      if (!doc.pagesContent?.length) throw new AppError(400, 'Delete this file and upload it again. No readable source was saved.');
      try { return await this.process(doc, signal); }
      catch (error) { return this.fail(doc, error); }
    });
  }
  async remove(id, userId) {
    return this.lock(userId, async () => {
      const doc = await this.store.get('documents', id, userId);
      if (!doc) throw new AppError(404, 'Document not found.');
      await this.store.put('documents', { ...doc, status: 'deleting', updatedAt: new Date().toISOString() });
      await this.rag.remove(userId, id, doc.vectorCollection);
      await this.store.remove('documents', id, userId);
    });
  }
  async close() {}
}
