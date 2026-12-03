const TOKEN_KEY = 'basil.token';

// "Keep me signed in" stores the session in localStorage; otherwise it lasts only for this browser tab.
const stores = () => {
  const out = [];
  try { out.push(window.localStorage); } catch { /* unavailable */ }
  try { out.push(window.sessionStorage); } catch { /* unavailable */ }
  return out;
};
export const getToken = () => {
  for (const s of stores()) { try { const t = s.getItem(TOKEN_KEY); if (t) return t; } catch { /* ignore */ } }
  return null;
};
export const setToken = (t, remember = false) => {
  for (const s of stores()) { try { s.removeItem(TOKEN_KEY); } catch { /* ignore */ } }
  if (!t) return;
  try { (remember ? window.localStorage : window.sessionStorage).setItem(TOKEN_KEY, t); } catch { /* storage unavailable */ }
};

// Identical GET requests in flight are shared, so two components asking at once make one call.
const inflight = new Map();
export async function api(path, { method = 'GET', body } = {}) {
  if (method === 'GET' && inflight.has(path)) return inflight.get(path);
  const p = (async () => {
    const res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/auth/login') {
      setToken(null);
      window.location.assign('/login');
    }
    if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, data });
    return data;
  })();
  if (method === 'GET') {
    inflight.set(path, p);
    p.finally(() => inflight.delete(path)).catch(() => {}); // the caller handles the error; this copy must not surface as unhandled
  }
  return p;
}

// Patient reports opened inside alert cards are cached for this session only and cleared on sign-out.
const reportCache = new Map();
export async function getPatientReport(id, { fresh = false } = {}) {
  if (!fresh && reportCache.has(id)) return reportCache.get(id);
  const data = await api(`/patients/${id}`);
  reportCache.set(id, data);
  return data;
}
export const clearPatientCache = () => reportCache.clear();
