import jwt from 'jsonwebtoken';
import { v4 as randomUUID } from 'uuid';
import { AppError } from '../utils/errors.js';

const cookieName = 'synapse_session';
export const publicUser = user => ({ id: user.id, name: user.name, ...(user.kind === 'guest' ? { guest: true, expiresAt: user.expiresAt } : { email: user.email }) });

export function authMiddleware(config, store) {
  return async (req, _res, next) => {
    const token = req.cookies[cookieName];
    let payload;
    try {
      if (!token) throw new Error('missing');
      payload = jwt.verify(token, config.secret, { algorithms: ['HS256'], issuer: 'synapse', audience: 'synapse-local' });
    } catch { return next(new AppError(401, 'Your workspace has expired. Start a new demo to continue.')); }
    try {
      const session = await store.get('sessions', payload.jti, payload.sub);
      if (!session || session.expiresAt <= Date.now()) throw new AppError(401, 'Your workspace has expired. Start a new demo to continue.');
      const user = await store.get('users', session.email, payload.sub);
      if (!user || (user.kind === 'guest' && user.expiresAt <= Date.now())) throw new AppError(401, 'Your workspace has expired. Start a new demo to continue.');
      req.user = publicUser(user); req.sessionId = payload.jti;
      next();
    } catch (error) { next(error instanceof AppError ? error : new AppError(503, 'The workspace database is temporarily unavailable. Please try again.')); }
  };
}

export async function signIn(res, user, config, store) {
  const id = randomUUID();
  const expiresAt = user.kind === 'guest' ? user.expiresAt : Date.now() + 7 * 86400000;
  await store.put('sessions', { id, userId: user.id, email: user.email, expiresAt });
  for (const session of await store.list('sessions', user.id)) if (session.expiresAt < Date.now()) await store.remove('sessions', session.id, user.id);
  const token = jwt.sign({}, config.secret, { subject: user.id, jwtid: id, issuer: 'synapse', audience: 'synapse-local', algorithm: 'HS256', expiresIn: Math.max(1, Math.floor((expiresAt - Date.now()) / 1000)) });
  res.cookie(cookieName, token, { httpOnly: true, sameSite: 'strict', secure: config.secureCookie, maxAge: expiresAt - Date.now(), path: '/' });
}

export function clearSession(res, config) {
  res.clearCookie(cookieName, { httpOnly: true, sameSite: 'strict', secure: config.secureCookie, path: '/' });
}
