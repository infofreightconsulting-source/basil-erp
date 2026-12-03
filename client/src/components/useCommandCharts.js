import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { getSocket } from '../socket.js';

// Events that change a figure on the command centre graphs or KPI cards.
const RELEVANT = new Set([
  'op.checkin', 'op.called', 'op.completed', 'ip.admit', 'ip.discharge', 'er.arrival',
  'ot.started', 'ot.completed', 'bed.ready', 'day.closed', 'system.reset', 'system.refreshed',
]);
const BATCH_MS = 900;      // events arriving close together become one fetch
const MAX_WAIT_MS = 3000;  // ...but a busy stream still refreshes at least this often
const POLL_LIVE_MS = 30000;
const POLL_DOWN_MS = 10000;

export const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// One live snapshot for both graphs and the KPI cards. Live events only trigger a fetch of the
// server's aggregated snapshot, so the numbers are always the server's, never counted in the browser:
// duplicate or out-of-order events cannot skew them.
export function useCommandCharts() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [socketUp, setSocketUp] = useState(() => !!getSocket()?.connected);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [fetchOk, setFetchOk] = useState(true);
  const seq = useRef(0);
  const lastEventId = useRef(0);
  const seen = useRef(new Set());
  const batch = useRef({ timer: null, first: 0 });

  const fetchNow = useCallback(async () => {
    const n = ++seq.current;
    try {
      const r = await api('/command/charts');
      // A slower, older response must never overwrite a newer one.
      if (n !== seq.current || r.lastEventId < lastEventId.current) return;
      lastEventId.current = r.lastEventId;
      setData(r); setUpdatedAt(new Date(r.asOf)); setError(''); setFetchOk(true);
    } catch (e) {
      if (n === seq.current) { setError(e.message); setFetchOk(false); }
    }
  }, []);

  const schedule = useCallback(() => {
    const b = batch.current;
    if (!b.first) b.first = Date.now();
    clearTimeout(b.timer);
    const wait = Math.max(0, Math.min(BATCH_MS, MAX_WAIT_MS - (Date.now() - b.first)));
    b.timer = setTimeout(() => { b.first = 0; fetchNow(); }, wait);
  }, [fetchNow]);

  useEffect(() => {
    fetchNow();
    const s = getSocket();
    const onEvent = (e) => {
      if (!e || !RELEVANT.has(e.type)) return;
      if (e.id && (e.id <= lastEventId.current || seen.current.has(e.id))) return; // already in the snapshot, or a repeat
      if (e.id) { seen.current.add(e.id); if (seen.current.size > 500) seen.current = new Set([...seen.current].slice(-200)); }
      if (!document.hidden) schedule();
    };
    const onUp = () => { setSocketUp(true); fetchNow(); }; // authoritative snapshot after every (re)connect
    const onDown = () => setSocketUp(false);
    s?.on('event', onEvent); s?.on('connect', onUp); s?.on('disconnect', onDown); s?.on('connect_error', onDown);
    const onVis = () => { setHidden(document.hidden); if (!document.hidden) fetchNow(); };
    const onOnline = () => { setOnline(true); fetchNow(); };
    const onOffline = () => setOnline(false);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline); window.addEventListener('offline', onOffline);
    return () => {
      s?.off('event', onEvent); s?.off('connect', onUp); s?.off('disconnect', onDown); s?.off('connect_error', onDown);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline);
      clearTimeout(batch.current.timer);
    };
  }, [fetchNow, schedule]);

  // Polling fallback: slow while live, faster while the live connection is down, stopped while the tab is hidden.
  useEffect(() => {
    if (hidden) return undefined;
    const t = setInterval(fetchNow, socketUp ? POLL_LIVE_MS : POLL_DOWN_MS);
    return () => clearInterval(t);
  }, [socketUp, hidden, fetchNow]);

  const status = !online ? 'offline' : hidden ? 'paused' : socketUp && fetchOk ? 'live' : 'reconnecting';
  return { data, error, updatedAt, status, refresh: fetchNow };
}
