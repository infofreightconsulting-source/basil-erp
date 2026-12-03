import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MessageSquare, X, ArrowUp, RotateCcw } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

// Ask Basil: a chat panel on every screen. Questions go to this hospital's own server, which answers
// from live records within the person's role. Nothing is sent to an outside AI service.
const KEY = (uid) => `basil.ask.${uid}`;
const load = (uid) => { try { return JSON.parse(window.sessionStorage.getItem(KEY(uid)) || 'null'); } catch { return null; } };
const save = (uid, v) => { try { window.sessionStorage.setItem(KEY(uid), JSON.stringify(v)); } catch { /* storage unavailable */ } };

const DOT = { critical: 'bg-sev-critical', high: 'bg-sev-highDot', medium: 'bg-sev-medium' };

function Block({ b, onChoose, onNav }) {
  if (b.type === 'text') return <p className="text-[13.5px] leading-relaxed text-ink">{b.text}</p>;
  if (b.type === 'source') return <p className="text-[11.5px] text-ink-faint">{b.text}</p>;
  if (b.type === 'link') return <Link to={b.to} onClick={onNav} className="inline-block text-[13px] font-medium text-brand-600 hover:underline">{b.label}</Link>;
  if (b.type === 'facts') {
    return (
      <dl className="divide-y divide-ink-line rounded-lg border border-ink-line bg-white">
        {b.items.map((f) => (
          <div key={f.label} className="px-3 py-2">
            <dt className="text-[11.5px] text-ink-soft">{f.label}</dt>
            <dd className="text-[13px] font-medium tabular-nums text-ink">{f.value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (b.type === 'list') {
    return (
      <div>
        {b.title && <p className="mb-1 text-[11.5px] font-medium text-ink-soft">{b.title}</p>}
        <ul className="divide-y divide-ink-line rounded-lg border border-ink-line bg-white">
          {b.items.map((it, i) => {
            const body = (
              <div className="flex gap-2 px-3 py-2">
                {it.severity && <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[it.severity] || 'bg-ink-faint'}`} aria-label={`${it.severity}`} />}
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-ink">{it.title}</p>
                  {it.sub && <p className="text-[12.5px] text-ink-soft">{it.sub}</p>}
                  {it.meta && <p className="text-[11.5px] text-ink-faint">{it.meta}</p>}
                </div>
              </div>
            );
            return <li key={i}>{it.link ? <Link to={it.link} onClick={onNav} className="block hover:bg-surface-hover">{body}</Link> : body}</li>;
          })}
        </ul>
      </div>
    );
  }
  if (b.type === 'table') {
    return (
      <div className="overflow-x-auto rounded-lg border border-ink-line bg-white">
        <table className="w-full text-[12.5px]">
          <thead><tr className="border-b border-ink-line text-left text-ink-soft">{b.columns.map((c) => <th key={c} className="whitespace-nowrap px-2.5 py-1.5 font-medium">{c}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i} className="border-b border-ink-line last:border-0">{r.map((c, j) => <td key={j} className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  if (b.type === 'choices') {
    return (
      <div className="flex flex-col gap-1.5">
        {b.items.map((c) => <button key={c.patientId} onClick={() => onChoose(c)} className="rounded-lg border border-ink-line bg-white px-3 py-2 text-left text-[13px] text-ink hover:bg-surface-hover">{c.label}</button>)}
      </div>
    );
  }
  return null;
}

export default function AskBasil() {
  const { me } = useAuth();
  const uid = me.user.username;
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(() => load(uid) || { msgs: [], context: {} });
  const [hello, setHello] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const input = useRef(null);
  const opener = useRef(null);

  useEffect(() => save(uid, state), [uid, state]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v); }
      else if (e.key === 'Escape' && open) { setOpen(false); opener.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    api('/assistant/hello').then(setHello).catch(() => setHello({ suggestions: [] }));
  }, [open]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [state.msgs.length, busy, open]);
  // Opening a record from an answer on a phone closes the panel so the record is visible.
  const onNav = () => { if (window.innerWidth < 640) setOpen(false); };

  const send = async (text, extraContext) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    setQ('');
    const context = { ...state.context, ...(extraContext || {}) };
    setState((s) => ({ ...s, msgs: [...s.msgs, { from: 'me', text: question }] }));
    setBusy(true);
    try {
      const r = await api('/assistant/ask', { method: 'POST', body: { q: question, context } });
      setState((s) => ({ msgs: [...s.msgs, { from: 'basil', blocks: r.blocks, suggestions: r.suggestions }].slice(-40), context: r.context || context }));
    } catch (e) {
      setState((s) => ({ ...s, msgs: [...s.msgs, { from: 'basil', blocks: [{ type: 'text', text: e.message || 'That didn’t go through. Try again.' }] }] }));
    } finally { setBusy(false); }
  };
  // Picking one of several patients re-asks the last question about that patient.
  const choose = (c) => {
    const last = [...state.msgs].reverse().find((m) => m.from === 'me');
    send(last ? `${last.text} — ${c.label.split(' · ').slice(0, 2).join(' · ')}` : c.label, { patientId: c.patientId, pick: true });
  };
  const clear = () => setState({ msgs: [], context: {} });

  const chips = (list) => (list?.length ? (
    <div className="flex flex-wrap gap-1.5">
      {list.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-ink-line bg-white px-3 py-1 text-[12.5px] text-ink hover:bg-surface-hover">{s}</button>)}
    </div>
  ) : null);

  if (loc.pathname.startsWith('/print')) return null;

  return (
    <>
      {!open && (
        <button ref={opener} onClick={() => setOpen(true)} className="fixed bottom-5 right-5 z-40 flex h-11 items-center gap-2 rounded-full bg-ink px-4 text-[13.5px] font-medium text-white shadow-pop hover:bg-black" aria-label="Ask Basil (Ctrl K)">
          <MessageSquare className="h-4 w-4" aria-hidden />Ask Basil
        </button>
      )}
      {open && (
        <section className="fixed inset-0 z-50 flex flex-col bg-surface-app sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(640px,calc(100vh-88px))] sm:w-[420px] sm:rounded-xl sm:border sm:border-ink-line sm:shadow-pop" role="dialog" aria-label="Ask Basil">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-ink-line bg-white px-4 sm:rounded-t-xl">
            <div>
              <h2 className="text-[14px] font-semibold text-ink">Ask Basil</h2>
            </div>
            <div className="flex items-center gap-1">
              {state.msgs.length > 0 && <button onClick={clear} className="rounded-md p-1.5 text-ink-soft hover:bg-surface-hover" aria-label="Start a new conversation" title="New conversation"><RotateCcw className="h-4 w-4" /></button>}
              <button onClick={() => { setOpen(false); }} className="rounded-md p-1.5 text-ink-soft hover:bg-surface-hover" aria-label="Close Ask Basil"><X className="h-5 w-5" /></button>
            </div>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
            {state.msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-[13.5px] leading-relaxed text-ink">
                  Ask about patients, alerts, beds, bills, results, stock or the numbers on your screens. I answer from this hospital’s records as they are now, within what your role can see.
                </p>
                {hello?.unread > 0 && (
                  <button onClick={() => send('My unread notifications')} className="block w-full rounded-lg border border-ink-line bg-white px-3 py-2 text-left text-[13px] hover:bg-surface-hover">
                    You have {hello.unread} unread {hello.unread === 1 ? 'notification' : 'notifications'}{hello.critical ? `, ${hello.critical} critical` : ''}. Show them
                  </button>
                )}
                {chips(hello?.suggestions)}
                <p className="text-[11.5px] text-ink-faint">Runs on this hospital’s server. Nothing you ask is sent to an outside AI service. Questions are recorded in the audit trail.</p>
              </div>
            )}
            {state.msgs.map((m, i) => (m.from === 'me'
              ? <div key={i} className="flex justify-end"><p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-3 py-2 text-[13.5px] text-white">{m.text}</p></div>
              : (
                <div key={i} className="space-y-2">
                  {m.blocks.map((b, j) => <Block key={j} b={b} onChoose={choose} onNav={onNav} />)}
                  {chips(m.suggestions)}
                </div>
              )))}
            {busy && <p className="text-[13px] text-ink-soft">Looking it up…</p>}
            <div ref={end} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex shrink-0 items-end gap-2 border-t border-ink-line bg-white p-3 sm:rounded-b-xl">
            <label htmlFor="ask-basil" className="sr-only">Your question</label>
            <input id="ask-basil" ref={input} value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Ask a question" className="input flex-1" autoComplete="off" />
            <button type="submit" disabled={!q.trim() || busy} className="btn-primary h-9 w-9 shrink-0 justify-center p-0" aria-label="Send"><ArrowUp className="h-4 w-4" /></button>
          </form>
        </section>
      )}
    </>
  );
}
