import { useState } from 'react';
import { api } from '../api.js';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, Empty } from '../components/Bits.jsx';
import { time, dateTime } from '../util.js';

const LEVEL = { critical: 'text-sev-critical', restricted: 'text-sev-high', general: 'text-ink-soft' };
const RESULT = { granted: 'Granted', denied: 'Denied', held_open: 'Held open', forced: 'Forced' };
const ROLE = { doctor: 'Doctors', nurse: 'Nurses', technician: 'Technicians', pharmacist: 'Pharmacists', admin_staff: 'IT & admin', security: 'Security', support: 'Support' };

export default function Access() {
  const [d, setD] = useState(null);
  useAutoRefresh(async () => setD(await api('/access')), 15000, ['event']);
  if (!d) return <Loading />;
  return (
    <div className="pb-10">
      <PageHead title="Access & security" sub="Who may enter each zone comes from their role. Every door event is recorded and watched by the AI." />
      <div className="mx-6 grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="panel overflow-x-auto">
          <h2 className="panel-title px-5 pt-4">Zones today</h2>
          <table className="mt-2 w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs text-ink-faint"><tr className="border-b border-ink-line">
              <th className="px-5 py-2 font-medium">Zone</th><th className="py-2 font-medium">Level</th><th className="py-2 font-medium">Who may enter</th>
              <th className="py-2 text-right font-medium">Entries</th><th className="py-2 pr-5 text-right font-medium">Exceptions</th>
            </tr></thead>
            <tbody className="divide-y divide-ink-line">
              {d.zones.map((z) => (
                <tr key={z.id}>
                  <td className="px-5 py-2.5"><div className="font-medium">{z.name}</div><div className="text-xs text-ink-faint">{z.building}</div></td>
                  <td className={`py-2.5 capitalize ${LEVEL[z.level]}`}>{z.level}</td>
                  <td className="py-2.5 text-ink-soft">{z.roles.map((r) => ROLE[r] || r).join(', ')}</td>
                  <td className="num py-2.5 text-right">{z.granted}</td>
                  <td className={`num py-2.5 pr-5 text-right ${z.exceptions ? 'font-semibold text-sev-critical' : 'text-ink-faint'}`}>{z.exceptions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <div className="space-y-5">
          <section className="panel">
            <h2 className="panel-title px-5 pt-4">Exceptions</h2>
            {d.denied.length === 0 ? <Empty>No denied or forced entries.</Empty> : (
              <ul className="mt-2 divide-y divide-ink-line">
                {d.denied.map((e, i) => (
                  <li key={i} className="px-5 py-2.5 text-sm">
                    <div className="flex justify-between gap-2"><span className="font-medium text-sev-critical">{RESULT[e.result]} · {e.zone}</span><span className="text-xs text-ink-faint">{dateTime(e.at)}</span></div>
                    <div className="text-ink-soft">{e.staff || 'Unknown card'}{e.designation ? `, ${e.designation}` : ''}{e.reason ? ` — ${e.reason.toLowerCase()}` : ''}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel">
            <h2 className="panel-title px-5 pt-4">Live door events</h2>
            <ul className="mt-2 max-h-[420px] divide-y divide-ink-line overflow-y-auto">
              {d.recent.map((e) => (
                <li key={e.id} className="grid grid-cols-[48px_1fr] gap-2 px-5 py-2 text-[13px]">
                  <span className="num text-xs text-ink-faint">{time(e.at)}</span>
                  <span><span className={e.result === 'granted' ? 'text-ink-faint' : 'font-medium text-sev-critical'}>{RESULT[e.result]}</span> · {e.zone} · {e.staff || 'unknown card'}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
