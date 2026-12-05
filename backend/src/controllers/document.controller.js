import { AppError } from '../utils/errors.js';
import { publicDocument } from '../services/document.service.js';

export function documentController({ store, documents }) {
  const operation = async (req, res, fn) => {
    const controller = new AbortController();
    const stop = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', stop);
    try { return await fn(AbortSignal.any([controller.signal, AbortSignal.timeout(240000)])); }
    finally { res.off('close', stop); }
  };
  return {
    async list(req, res) {
      const docs = await store.list('documents', req.user.id);
      res.json({ documents: docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicDocument) });
    },
    async upload(req, res) {
      if (!req.file) throw new AppError(400, 'Choose a file to upload.');
      const document = await operation(req, res, signal => documents.upload(req.file, req.user.id, signal));
      res.status(201).json({ document });
    },
    async retry(req, res) { const document = await operation(req, res, signal => documents.retry(req.params.id, req.user.id, signal)); res.json({ document }); },
    async remove(req, res) { await documents.remove(req.params.id, req.user.id); res.status(204).end(); },
  };
}
