import { io } from 'socket.io-client';

// The patient app keeps its own session, separate from staff sign-in on the same browser.
const KEY = 'basil.patient';
export const getPToken = () => { try { return window.localStorage.getItem(KEY); } catch { return null; } };
export const setPToken = (t) => { try { if (t) window.localStorage.setItem(KEY, t); else window.localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

export async function papi(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/p${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getPToken() ? { Authorization: `Bearer ${getPToken()}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/otp') && !path.startsWith('/verify')) {
    setPToken(null);
    window.location.assign('/app');
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, data });
  return data;
}

let socket = null;
export function patientSocket() {
  if (!socket && getPToken()) socket = io({ auth: { token: getPToken() }, transports: ['websocket', 'polling'] });
  return socket;
}
export function closePatientSocket() { if (socket) socket.disconnect(); socket = null; }
