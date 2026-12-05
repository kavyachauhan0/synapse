import { readConfig } from '../backend/src/config/env.js';

// Keep dependency initialization inside the handler's error boundary.
const startRuntime = async config => {
  const { createRuntime } = await import('../backend/src/runtime.js');
  return createRuntime(config);
};

export function createHandler({ getConfig = readConfig, startRuntime: initialize = startRuntime } = {}) {
  let runtimePromise;
  return async function handler(req, res) {
    try {
      runtimePromise ||= initialize(getConfig()).catch(error => { runtimePromise = undefined; throw error; });
      const runtime = await runtimePromise;
      return await new Promise(resolve => {
        res.once('finish', resolve); res.once('close', resolve);
        runtime.app(req, res);
      });
    } catch (error) {
      console.error('Synapse initialization:', error.message);
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: 'The demo is temporarily unavailable. The owner should check the deployment configuration and managed services.', status: 'unavailable' }));
    }
  };
}

export default createHandler();
