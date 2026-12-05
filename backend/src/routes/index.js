import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { authMiddleware } from '../middleware/auth.js';
import { authController } from '../controllers/auth.controller.js';
import { documentController } from '../controllers/document.controller.js';
import { chatController } from '../controllers/chat.controller.js';
import { AppError } from '../utils/errors.js';

export function registerRoutes(app, runtime) {
  const { config, store } = runtime;
  const auth = authMiddleware(config, store);
  const limit = (requests, windowMs) => rateLimit({ windowMs, limit: requests, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Please try again later.' } });
  const authLimit = limit(30, 15 * 60000);
  const account = authController(runtime), files = documentController(runtime), conversations = chatController(runtime);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes ?? 2097152, files: 1, fields: 0 },
    fileFilter: (_req, file, cb) => cb(/\.(pdf|txt|md)$/i.test(file.originalname) ? null : new AppError(400, 'Supported files: PDF, TXT, and Markdown.'), /\.(pdf|txt|md)$/i.test(file.originalname)),
  });
  app.post('/api/auth/guest', authLimit, account.guest);
  if (config.profile !== 'cloud') {
    app.post('/api/auth/register', authLimit, account.register);
    app.post('/api/auth/login', authLimit, account.login);
  }
  app.get('/api/auth/me', auth, account.me);
  app.post('/api/auth/logout', auth, account.logout);
  app.get('/api/documents', auth, files.list);
  app.post('/api/documents', auth, limit(30, 60000), upload.single('file'), files.upload);
  app.post('/api/documents/:id/retry', auth, files.retry);
  app.delete('/api/documents/:id', auth, files.remove);
  app.get('/api/conversations', auth, conversations.list);
  app.get('/api/conversations/:id', auth, conversations.get);
  app.delete('/api/conversations/:id', auth, conversations.remove);
  app.post('/api/chat', auth, limit(60, 3600000), conversations.stream);
}
