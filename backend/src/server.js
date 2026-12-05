import { readConfig } from './config/env.js';
import { createRuntime } from './runtime.js';

try {
  const config = readConfig();
  const runtime = await createRuntime(config);
  const { app } = runtime;
  const server = app.listen(config.port, config.host, error => {
    if (error) return;
    console.log(`Synapse API: http://${config.host}:${config.port} (MongoDB + Redis + Qdrant)`);
    console.log(`Models: ${config.chatModel} + ${config.embedModel}`);
  });
  server.requestTimeout = 0;
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Stop the other server or change PORT in backend/.env.` : error); process.exit(1); });
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    console.log('Stopping Synapse…');
    const deadline = setTimeout(() => process.exit(1), 15000); deadline.unref();
    await new Promise(resolve => server.close(resolve));
    await runtime.close();
    clearTimeout(deadline); process.exit(0);
  };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
} catch (error) { console.error(`Synapse could not start: ${error.message}\nMongoDB, Redis, and Qdrant are required. Start Docker Desktop and run npm run infra:up, then npm run doctor.`); process.exit(1); }
