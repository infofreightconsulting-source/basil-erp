import { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

// Short status messages, announced to screen readers.
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setItems((l) => [...l, { id, text, kind }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 top-20 z-50 flex w-[min(380px,calc(100%-2rem))] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3.5 text-sm shadow-pop ${t.kind === 'error' ? 'border-red-200' : 'border-green-200'}`}>
            {t.kind === 'error' ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sev-ok" aria-hidden />}
            <span className="flex-1">{t.text}</span>
            <button className="text-ink-faint hover:text-ink" aria-label="Close message" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
