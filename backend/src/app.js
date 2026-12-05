import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { ZodError } from 'zod';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AppError, publicError } from './utils/errors.js';
import { registerRoutes } from './routes/index.js';

export async function createApp({ config, store, cache, ai, rag, documents, chat }) {
  const app = express();
  if (config.serverless) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(cors({ credentials: true, origin: (origin, callback) => callback(null, !origin || [...(config.allowedOrigins || [config.origin]), ...(config.secureCookie ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173'])].includes(origin)) }));
  app.use(helmet({ strictTransportSecurity: config.secureCookie ? undefined : false, contentSecurityPolicy: {
    directives: { upgradeInsecureRequests: config.secureCookie ? [] : null },
  } }));
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('origin');
      const allowed = new Set([...(config.allowedOrigins || [config.origin]), ...(config.secureCookie ? [] : [`http://${req.get('host')}`, 'http://localhost:5173', 'http://127.0.0.1:5173'])]);
      if ((origin && !allowed.has(origin)) || req.get('sec-fetch-site') === 'cross-site') return next(new AppError(403, 'Request origin is not allowed.'));
    }
    next();
  });
  app.get('/api/health/live', (_req, res) => res.json({ status: 'alive' }));
  app.get(['/api/health', '/api/health/ready'], async (req, res) => {
    const ollama = await ai.health();
    const checks = await Promise.allSettled([store.ping(), cache.ping(), rag.ping()]);
    const services = checks.map(check => check.status === 'fulfilled' && check.value === true);
    const ready = services[0] && services[2] && (config.profile === 'cloud' || services[1]) && ollama.connected && ollama.chatReady && ollama.embeddingsReady;
    res.status(req.path.endsWith('/ready') && !ready ? 503 : 200).json({ status: ready ? 'ready' : 'degraded', storageMode: 'services',
      profile: config.profile || 'local',
      stack: { database: 'MongoDB', vectors: 'Qdrant', cache: 'Redis', orchestration: 'LangGraph', ai: config.profile === 'cloud' ? 'LangChain + Groq' : 'LangChain + Ollama' },
      limits: { uploadMB: 2, documents: 3, characters: 50000, pdfPages: 25, workspaceHours: 24 },
      chatModel: config.chatModel, embedModel: config.embedModel, ai: ollama, ...(config.profile === 'cloud' ? {} : { ollama }),
      services: { database: services[0], cache: services[1], vectors: services[2] } });
  });
  registerRoutes(app, { config, store, cache, ai, rag, documents, chat });

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'API endpoint not found.')));
  const frontendDir = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
  if (existsSync(path.join(frontendDir, 'index.html'))) {
    app.use(express.static(frontendDir));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
  }
  app.use((error, _req, res, _next) => {
    if (res.headersSent) return res.end();
    let status = error.status || 500, message = publicError(error);
    if (error instanceof ZodError) { status = 400; message = error.issues.map(issue => `${issue.path.join('.') || 'Request'}: ${issue.message}`).join(' '); }
    if (error instanceof multer.MulterError) { status = 400; message = error.code === 'LIMIT_FILE_SIZE' ? 'Files must be 2 MB or smaller.' : 'Upload one file at a time.'; }
    if (error.type === 'entity.parse.failed') { status = 400; message = 'The request contains invalid JSON.'; }
    if (status >= 500) console.error(error);
    res.status(status).json({ error: message });
  });
  return app;
}
