import { useEffect, useRef, useState } from 'react';
import { getSocket } from '../socket.js';

// Subscribe to a realtime channel for the life of a component.
export function useLive(channel, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const fn = (p) => ref.current(p);
    s.on(channel, fn);
    return () => s.off(channel, fn);
  }, [channel]);
}

// Real connection state of the live stream. Screens never claim "live" when it is not.
export function useSocketStatus() {
  const [connected, setConnected] = useState(() => !!getSocket()?.connected);
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    s.on('connect', on); s.on('disconnect', off); s.on('connect_error', off);
    setConnected(s.connected);
    return () => { s.off('connect', on); s.off('disconnect', off); s.off('connect_error', off); };
  }, []);
  return connected;
}

// Tell every screen that alert data changed (after an action here, or a live update from the server).
export const alertsChanged = () => window.dispatchEvent(new Event('basil:alerts-changed'));
export function useAlertsChanged(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = () => ref.current();
    window.addEventListener('basil:alerts-changed', h);
    return () => window.removeEventListener('basil:alerts-changed', h);
  }, []);
  useLive('alert', () => ref.current());
}

// Re-run a loader every `ms` and whenever `channels` fire (debounced).
export function useAutoRefresh(load, ms, channels = []) {
  const timer = useRef(null);
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    ref.current();
    const i = setInterval(() => ref.current(), ms);
    return () => { clearInterval(i); clearTimeout(timer.current); };
  }, [ms]);
  const kick = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => ref.current(), 700);
  };
  for (const c of channels) useLive(c, kick); // eslint-disable-line react-hooks/rules-of-hooks
  useEffect(() => {
    if (!channels.includes('alert')) return undefined;
    window.addEventListener('basil:alerts-changed', kick);
    return () => window.removeEventListener('basil:alerts-changed', kick);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
