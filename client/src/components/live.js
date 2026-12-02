import { useEffect, useRef } from 'react';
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

// Re-run a loader every `ms` and whenever `channels` fire (debounced).
export function useAutoRefresh(load, ms, channels = []) {
  const timer = useRef(null);
  useEffect(() => {
    load();
    const i = setInterval(load, ms);
    return () => clearInterval(i);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const kick = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 900);
  };
  for (const c of channels) useLive(c, kick); // eslint-disable-line react-hooks/rules-of-hooks
}
