import bcrypt from 'bcryptjs';
import { v4 as uuid } from 'uuid';
import { registerSchema, loginSchema } from '../utils/validation.js';
import { AppError } from '../utils/errors.js';
import { signIn, clearSession, publicUser } from '../middleware/auth.js';

export function authController({ config, store, rag }) {
  return {
    async guest(_req, res) {
      const cleanupToken = await store.claimLease('cleanup:guests', 120);
      if (cleanupToken) {
        try {
          for (const user of await store.expiredGuests(2)) {
            for (const doc of await store.list('documents', user.id)) await rag.remove(user.id, doc.id, doc.vectorCollection);
            for (const kind of ['documents', 'messages', 'conversations', 'sessions']) for (const record of await store.list(kind, user.id)) await store.remove(kind, record.id, user.id);
            await store.remove('users', user.email, user.id);
          }
        } catch (error) { console.error('Guest cleanup:', error.message); }
        finally { await store.releaseLease('cleanup:guests', cleanupToken); }
      }
      if (config.profile === 'cloud' && !await store.consumeQuota(`guests:${new Date().toISOString().slice(0, 10)}`, 100)) throw new AppError(429, 'The shared demo workspace allowance has been reached. Please try again tomorrow.');
      const id = uuid();
      const user = { id, name: 'Guest workspace', email: `guest-${id}@demo.synapse.invalid`, passwordHash: 'guest-login-disabled', kind: 'guest', expiresAt: Date.now() + (config.workspaceHours ?? 24) * 3600000, createdAt: new Date().toISOString() };
      await store.createUser(user);
      await signIn(res, user, config, store);
      res.status(201).json({ user: publicUser(user) });
    },
    async register(req, res) {
      const input = registerSchema.parse(req.body);
      const user = { ...input, id: uuid(), passwordHash: await bcrypt.hash(input.password, 12), createdAt: new Date().toISOString() };
      delete user.password;
      if (!await store.createUser(user)) throw new AppError(409, 'An account with this email already exists.');
      await signIn(res, user, config, store); res.status(201).json({ user: publicUser(user) });
    },
    async login(req, res) {
      const input = loginSchema.parse(req.body);
      const user = await store.get('users', input.email);
      const valid = await bcrypt.compare(input.password, user?.passwordHash || '$2b$12$KIXxPI1S7U9bwY4kDcMTyeHFQNsM2rdlpJgRLOpx2qs1cD1vJYaxC');
      if (!user || !valid) throw new AppError(401, 'Email or password is incorrect.');
      await signIn(res, user, config, store); res.json({ user: publicUser(user) });
    },
    me(req, res) { res.json({ user: req.user }); },
    async logout(req, res) {
      await store.remove('sessions', req.sessionId, req.user.id); clearSession(res, config); res.status(204).end();
    },
  };
}
