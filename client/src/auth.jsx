import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, getToken, setToken, clearPatientCache } from './api.js';
import { closeSocket } from './socket.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  const refresh = useCallback(async () => {
    if (!getToken()) { setMe(null); setLoading(false); return; }
    try { setMe(await api('/me')); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const login = async (username, password, remember = false) => {
    const r = await api('/auth/login', { method: 'POST', body: { username, password } });
    clearPatientCache();
    setToken(r.token, remember);
    closeSocket();
    await refresh();
    return r.user;
  };
  const logout = () => { setToken(null); clearPatientCache(); closeSocket(); setMe(null); };
  return <AuthCtx.Provider value={{ me, loading, login, logout, refresh }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

export const MODULES = [
  { key: 'home', path: '/home', label: 'Home' },
  { key: 'command', path: '/command', label: 'Command centre' },
  { key: 'briefing', path: '/briefing', label: 'Morning briefing' },
  { key: 'alerts', path: '/alerts', label: 'AI alerts' },
  { key: 'journey', path: '/journey', label: 'Patient journey, live' },
  { key: 'clinic', path: '/clinic', label: 'My clinic' },
  { key: 'desk', path: '/desk', label: 'Front desk' },
  { key: 'pharmacy', path: '/pharmacy', label: 'Pharmacy' },
  { key: 'doctors', path: '/doctors', label: 'Doctors' },
  { key: 'finance', path: '/finance', label: 'Finance' },
  { key: 'pay', path: '/pay', label: 'Pay review' },
  { key: 'radiology', path: '/radiology', label: 'Radiology' },
  { key: 'stores', path: '/stores', label: 'Stores and purchase' },
  { key: 'hr', path: '/people', label: 'People' },
  { key: 'accounts', path: '/accounts', label: 'Accounts' },
  { key: 'housekeeping', path: '/housekeeping', label: 'Beds to clean' },
  { key: 'lab', path: '/lab', label: 'Laboratory' },
  { key: 'theatre', path: '/theatre', label: 'Theatres' },
  { key: 'guard', path: '/guard', label: 'Guards' },
  { key: 'patients', path: '/patients', label: 'Patients' },
  { key: 'access', path: '/access', label: 'Access & security' },
  { key: 'audit', path: '/audit', label: 'Audit trail' },
  { key: 'users', path: '/users', label: 'Users & roles' },
];
export const homeFor = (modules = []) => (MODULES.find((m) => modules.includes(m.key)) || { path: '/no-access' }).path;
