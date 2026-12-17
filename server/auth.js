import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { one, q } from './db.js';
import { audit } from './audit.js';
import { emitEvent } from './events.js';

export async function login(req, res) {
  const { username = '', password = '' } = req.body || {};
  const u = await one(
    `SELECT u.*, r.modules, s.department_id FROM users u JOIN roles r ON r.code=u.role_code LEFT JOIN staff s ON s.id=u.staff_id
     WHERE u.username=$1 AND u.active`, [String(username).trim().toLowerCase()],
  );
  if (!u || !bcrypt.compareSync(String(password), u.password_hash)) {
    await audit(req, 'auth.login_failed', 'user', null, { username });
    // The username stays in the payload, which is never broadcast; repeated failures become a security notification.
    await emitEvent({ type: 'auth.login_failed', module: 'Sign-in', summary: 'Failed sign-in attempt', entity: 'user', entityId: u?.id || null,
      payload: { username: String(username).trim().toLowerCase().slice(0, 64) } }).catch(() => {});
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  const claims = { uid: u.id, username: u.username, role: u.role_code, staffId: u.staff_id, name: u.display_name };
  const token = jwt.sign(claims, config.jwtSecret, { expiresIn: config.jwtTtl });
  await q('UPDATE users SET last_login=now() WHERE id=$1', [u.id]);
  req.user = claims;
  await audit(req, 'auth.login', 'user', u.id);
  res.json({ token, user: { ...claims, title: u.title, modules: u.modules } });
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    req.user = jwt.verify(h.replace(/^Bearer /, ''), config.jwtSecret);
    next();
  } catch {
    res.status(401).json({ error: 'Please sign in again' });
  }
}

// Module-level permission check against the role's module list (read fresh, so role changes apply at once).
const cache = new Map();
// Any one of several modules opens the route (e.g. pay review: People or Finance).
export function requireAnyModule(modules) {
  return async (req, res, next) => {
    const r = await one('SELECT modules FROM roles WHERE code=$1', [req.user.role]);
    if (!modules.some((m) => (r?.modules || []).includes(m))) return res.status(403).json({ error: 'Your role does not have access to this module' });
    next();
  };
}

export function requireModule(module) {
  return async (req, res, next) => {
    let mods = cache.get(req.user.role);
    if (!mods || Date.now() - mods.at > 30000) {
      const r = await one('SELECT modules FROM roles WHERE code=$1', [req.user.role]);
      mods = { list: r?.modules || [], at: Date.now() };
      cache.set(req.user.role, mods);
    }
    if (!mods.list.includes(module)) return res.status(403).json({ error: 'Your role does not have access to this module' });
    next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Not permitted for your role' }));
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
