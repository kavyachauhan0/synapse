import { readConfig } from '../backend/src/config/env.js';
import { createRuntime } from '../backend/src/runtime.js';

export function createHandler({ getConfig = readConfig, startRuntime = createRuntime } = {}) {
  let runtimePromise;
  return async function handler(req, res) {
    try {
      runtimePromise ||= startRuntime(getConfig()).catch(error => { runtimePromise = undefined; throw error; });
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
