// Richer home-screen blocks (gauge, line, donut, table, measures, right-now list, suggestions), drawn the same
// way for every role. The server (server/home/views.js) decides the content; nothing here invents a figure.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell, LabelList } from 'recharts';
import * as I from 'lucide-react';
import { Info } from './Bits.jsx';
import { fmtNum, crore } from '../util.js';

const BLUE = '#0071E3';
export const COLOR = { blue: BLUE, green: '#1F7A36', amber: '#FF9F0A', red: '#D70015', grey: '#AEAEB2', light: '#9CC3F5', violet: '#8E5CD9', teal: '#0E8A8A' };
const col = (c) => COLOR[c] || c || BLUE;
export const icon = (name) => I[name] || I.Circle;

export function fmtV(v, f) {
  if (v == null) return '—';
  if (f === 'money') return crore(v);
  if (f === 'inr') return `₹${Math.round(Number(v)).toLocaleString('en-IN')}`;
  if (f === 'pct') return `${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;
  if (f === 'min') return `${fmtNum(v)} min`;
  if (typeof v === 'number') return fmtNum(v);
  return v;
}

export function Box({ title, note, more, action, children, pad = true }) {
  return (
    <section className="card flex h-full min-w-0 flex-col">
      <div className="flex min-h-[48px] items-center gap-2 border-b border-ink-line px-4 py-2.5">
        <h2 className="flex flex-1 items-center gap-1.5 text-[14.5px] font-semibold">{title}{note && <Info label={`About ${title}`}>{note}</Info>}</h2>
        {action}
        {more && <Link to={more.to} className="shrink-0 text-[13px] font-medium text-brand-600">{more.label}</Link>}
      </div>
      <div className={`flex-1 ${pad ? 'p-4' : ''}`}>{children}</div>
    </section>
  );
}

export function Change({ v, unit = '%', goodUp = true, label }) {
  if (v == null || Number.isNaN(Number(v))) return null;
  const up = v > 0;
  const flat = Number(v) === 0;
  const tone = flat ? 'text-ink-soft' : up === goodUp ? 'text-sev-ok' : 'text-sev-critical';
  const Icon = up ? I.ArrowUpRight : I.ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[12px] font-medium ${tone}`}>
      {!flat && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {flat ? 'No change' : `${up ? '+' : '−'}${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`}
      {label && <span className="ml-1 font-normal text-ink-soft">{label}</span>}
    </span>
  );
}

// Top-row figure with a small line icon (no tile behind it).
export function Tile({ k }) {
  const Icon = icon(k.icon);
  const tone = { bad: 'text-sev-critical', warn: 'text-sev-high' }[k.tone] || '';
  const body = (
    <>
      <div className="flex items-center gap-2 text-[12.5px] text-ink-soft">
        <Icon className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden /><span className="flex-1 truncate">{k.label}</span>{k.info && <Info label={`About ${k.label}`}>{k.info}</Info>}
      </div>
      <div className={`num mt-1.5 text-[26px] font-semibold leading-none tracking-tight ${tone}`}>{fmtV(k.value, k.format)}</div>
      {k.note && <div className="mt-1 truncate text-[12.5px] text-ink-soft" title={k.note}>{k.note}</div>}
      {k.change != null && <div className="mt-1.5"><Change v={k.change} unit={k.unit ?? '%'} goodUp={k.goodUp ?? true} label={k.vs} /></div>}
    </>
  );
  return k.link ? <Link to={k.link} className="card block min-w-0 px-4 py-3.5 hover:bg-surface-hover">{body}</Link> : <div className="card min-w-0 px-4 py-3.5">{body}</div>;
}

export function GaugeBlock({ b }) {
  const v = Math.max(0, Math.min(100, Number(b.value) || 0));
  return (
    <Box title={b.title} note={b.note}>
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <div className="relative h-[124px] w-[200px] shrink-0" role="img" aria-label={`${b.title}: ${v}%`}>
          <ResponsiveContainer>
            <PieChart>
              <Pie data={[{ v }, { v: 100 - v }]} dataKey="v" startAngle={180} endAngle={0} cx="50%" cy={112} innerRadius={74} outerRadius={94} stroke="none" isAnimationActive={false}>
                <Cell fill={v >= (b.redAt || 101) ? COLOR.red : v >= (b.amberAt || 101) ? COLOR.amber : BLUE} /><Cell fill="#E5E5EA" />
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-x-0 bottom-0 text-center">
            <p className="num text-[26px] font-semibold leading-none">{fmtV(b.value, 'pct')}</p>
            {b.sub && <p className="mt-1 text-[12px] text-ink-soft">{b.sub}</p>}
          </div>
        </div>
        {b.legend && (
          <ul className="w-full space-y-2 text-[13.5px]">
            {b.legend.map((l) => (
              <li key={l.label} className="flex items-center gap-2 border-b border-ink-line pb-1.5 last:border-0">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: col(l.color) }} /><span className="flex-1">{l.label}</span><span className="num font-medium">{fmtV(l.value, l.format)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Box>
  );
}

// One or more series over the same days; tabs switch between them.
export function LineBlock({ b }) {
  const keys = Object.keys(b.series);
  const [k, setK] = useState(keys[0]);
  const s = b.series[k];
  return (
    <Box title={b.title} note={b.note}>
      {keys.length > 1 && (
        <div className="seg mb-2 max-w-full overflow-x-auto" role="group" aria-label={b.title}>
          {keys.map((x) => <button key={x} aria-pressed={k === x} onClick={() => setK(x)}>{b.series[x].label}</button>)}
        </div>
      )}
      <div className="h-[190px]">
        <ResponsiveContainer>
          <LineChart data={s.points} margin={{ top: 18, right: 16, left: -8, bottom: 0 }}>
            <CartesianGrid stroke="#EDEDF0" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6E73' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
            <YAxis tick={{ fontSize: 11, fill: '#6E6E73' }} tickLine={false} axisLine={false} width={44} allowDecimals={false} domain={s.domain || [0, 'auto']} />
            <Tooltip formatter={(v) => [fmtV(v, s.format), s.label]} />
            <Line dataKey="value" stroke={col(s.color)} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false}>
              {s.points.length <= 10 && <LabelList dataKey="value" position="top" style={{ fontSize: 10.5, fill: '#3A3A3C' }} formatter={(v) => fmtV(v, s.format)} />}
            </Line>
          </LineChart>
        </ResponsiveContainer>
      </div>
      {s.foot && <p className="text-[11.5px] text-ink-faint">{s.foot}</p>}
    </Box>
  );
}

export function DonutBlock({ b }) {
  const total = b.items.reduce((n, i) => n + Number(i.value), 0);
  return (
    <Box title={b.title} note={b.note} more={b.more}>
      <div className="flex items-center gap-4">
        <div className="relative h-[150px] w-[150px] shrink-0" role="img" aria-label={`${b.title}: ${b.items.map((i) => `${i.label} ${i.value}`).join(', ')}`}>
          <ResponsiveContainer>
            <PieChart>
              <Pie data={total ? b.items : [{ label: 'none', value: 1 }]} dataKey="value" innerRadius={52} outerRadius={70} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
                {(total ? b.items : [{ color: 'grey' }]).map((i, n) => <Cell key={n} fill={col(i.color)} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center"><span className={`num font-semibold ${String(fmtV(b.center ?? total, b.format)).length > 6 ? 'text-[15px]' : 'text-[22px]'}`}>{fmtV(b.center ?? total, b.format)}</span><span className="px-6 text-[11.5px] leading-tight text-ink-soft">{b.centerLabel}</span></div>
        </div>
        <ul className="min-w-0 flex-1 space-y-2 text-[13px]">
          {b.items.map((i) => (
            <li key={i.label} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col(i.color) }} /><span className="min-w-0 flex-1 truncate" title={i.label}>{i.label}</span>
              <span className="num font-medium">{fmtV(i.value, b.format)}</span>
              {!b.noShare && <span className="num w-[42px] text-right text-ink-soft">{total ? Math.round((i.value / total) * 100) : 0}%</span>}
            </li>
          ))}
        </ul>
      </div>
      {b.foot && <p className="mt-3 rounded-lg bg-surface-side px-3 py-2 text-[13px]">{b.foot}</p>}
    </Box>
  );
}

// A table; a column with bar:true draws a bar for a 0–100 value (red when full, amber near full).
export function TableBlock({ b }) {
  return (
    <Box title={b.title} note={b.note} more={b.more}>
      {!b.rows.length ? <p className="py-6 text-center text-[13.5px] text-ink-soft">{b.empty || 'Nothing to show.'}</p> : (
        <div className="max-h-[320px] overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-white text-left text-[11.5px] text-ink-soft">
              <tr>{b.cols.map((c) => <th key={c.label} className={`pb-1.5 font-medium ${c.right ? 'text-right' : ''} ${c.bar ? 'w-[34%] pl-3' : ''}`}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {b.rows.map((r, n) => (
                <tr key={n} className="border-t border-ink-line">
                  {b.cols.map((c, j) => {
                    const v = r.cells[j];
                    if (c.bar) {
                      const p = Math.min(100, Number(v) || 0);
                      const color = c.lowBad != null ? (p < c.lowBad ? COLOR.red : p < (c.lowWarn ?? c.lowBad) ? COLOR.amber : BLUE) : p >= (c.redAt ?? 100) ? COLOR.red : p >= (c.amberAt ?? 95) ? COLOR.amber : BLUE;
                      return (
                        <td key={j} className="py-1.5 pl-3">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 rounded-full bg-[#EDEDF0]"><div className="h-2 rounded-full" style={{ width: `${p}%`, background: color }} /></div>
                            <span className={`num w-[46px] text-right ${(c.lowBad != null ? p < c.lowBad : p >= (c.redAt ?? 100)) ? 'font-semibold text-sev-critical' : ''}`}>{fmtV(v, 'pct')}</span>
                          </div>
                        </td>
                      );
                    }
                    const tone = r.tone?.[j] === 'bad' ? 'font-semibold text-sev-critical' : r.tone?.[j] === 'warn' ? 'font-medium text-sev-high' : '';
                    const text = fmtV(v, c.format);
                    return <td key={j} className={`py-1.5 ${c.right ? 'num text-right' : 'pr-2'} ${tone}`}>{j === 0 && r.link ? <Link to={r.link} className="hover:text-brand-600">{text}</Link> : text}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {b.foot && <p className="mt-2 text-[11.5px] text-ink-faint">{b.foot}</p>}
    </Box>
  );
}

export function NowBlock({ b }) {
  return (
    <Box title={b.title} note={b.note}>
      <ul className="divide-y divide-ink-line text-[13.5px]">
        {b.items.map((x) => {
          const Icon = icon(x.icon);
          const inner = (
            <>
              <Icon className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden /><span className="flex-1">{x.label}</span>
              <span className={`num min-w-[28px] rounded-md px-1.5 text-center font-semibold ${x.tone ? 'text-white' : ''}`} style={x.tone ? { background: x.tone === 'bad' ? COLOR.red : COLOR.amber } : undefined}>{fmtV(x.value, x.format)}</span>
            </>
          );
          return <li key={x.label}>{x.link ? <Link to={x.link} className="flex items-center gap-2.5 py-2 hover:text-brand-600">{inner}</Link> : <div className="flex items-center gap-2.5 py-2">{inner}</div>}</li>;
        })}
      </ul>
    </Box>
  );
}

export function MeasuresBlock({ b }) {
  return (
    <Box title={b.title} note={b.note}>
      <div className={`grid grid-cols-2 gap-3 ${b.span >= 2 ? (b.items.length >= 4 ? 'md:grid-cols-4' : 'md:grid-cols-3') : ''}`}>
        {b.items.map((m) => {
          const Icon = icon(m.icon);
          return (
            <div key={m.label} className="rounded-xl border border-ink-line p-3 text-center">
              <Icon className="mx-auto h-5 w-5 text-ink-faint" aria-hidden />
              <p className="mt-1.5 min-h-[32px] text-[12px] leading-tight text-ink-soft">{m.label}</p>
              <p className={`num text-[21px] font-semibold ${m.bad ? 'text-sev-high' : ''}`}>{fmtV(m.value, m.format)}</p>
              <p className="min-h-[18px] text-[11.5px] text-ink-faint">{m.sub}</p>
            </div>
          );
        })}
      </div>
      {b.foot && <p className="mt-3 text-[11.5px] text-ink-faint">{b.foot}</p>}
    </Box>
  );
}

export function StepsBlock({ b }) {
  return (
    <Box title={b.title || 'Where to look first'} note={b.note || 'Rules applied to the figures on this page, most urgent first. They point to what to check; people decide what to do.'}>
      {!b.items.length ? <p className="py-6 text-center text-[13.5px] text-ink-soft">Nothing stands out right now.</p> : (
        <ol className="space-y-2.5">
          {b.items.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-[13px]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-semibold text-white">{i + 1}</span>
              {s.link ? <Link to={s.link} className="hover:text-brand-600">{s.text}</Link> : <span>{s.text}</span>}
            </li>
          ))}
        </ol>
      )}
    </Box>
  );
}
