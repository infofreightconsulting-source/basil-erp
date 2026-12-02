import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHead, Loading, Empty } from '../components/Bits.jsx';
import { dateTime } from '../util.js';

const ACTION = {
  'auth.login': 'Signed in', 'auth.login_failed': 'Failed sign-in', 'patient.view': 'Opened patient record',
  'alert.acknowledged': 'Acknowledged alert', 'alert.resolved': 'Resolved alert', 'alert.dismissed': 'Dismissed alert',
  'demo.reset': 'Reset demo hospital', 'demo.reset_started': 'Started demo reset',
};

export default function Audit() {
  const [d, setD] = useState(null);
  const [action, setAction] = useState('');
  useEffect(() => { setD(null); api(`/audit${action ? `?action=${action}` : ''}`).then(setD); }, [action]);
  return (
    <div className="pb-10">
      <PageHead title="Audit trail" sub="Every sign-in, record opened and change made, with who, when and from where. Entries cannot be edited or deleted." />
      <div className="mx-6">
        <div className="flex flex-wrap gap-2">
          {[['', 'Everything'], ['auth', 'Sign-ins'], ['patient', 'Patient records'], ['alert', 'Alerts']].map(([k, l]) => (
            <button key={k} onClick={() => setAction(k)} className={`rounded-md px-3 py-1.5 text-sm ${action === k ? 'bg-basil-900 text-white' : 'border border-ink-line bg-white text-ink-soft'}`}>{l}</button>
          ))}
        </div>
        <section className="panel mt-4 overflow-x-auto">
          {!d ? <Loading /> : d.entries.length === 0 ? <Empty>No entries yet. Sign-ins and record views will appear here.</Empty> : (
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs text-ink-faint"><tr className="border-b border-ink-line">
                <th className="px-5 py-2 font-medium">When</th><th className="py-2 font-medium">Who</th><th className="py-2 font-medium">What</th><th className="py-2 font-medium">Record</th><th className="py-2 pr-5 font-medium">From</th>
              </tr></thead>
              <tbody className="divide-y divide-ink-line">
                {d.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="num whitespace-nowrap px-5 py-2 text-ink-soft">{dateTime(e.at)}</td>
                    <td className="py-2">{e.username || '—'} <span className="text-xs text-ink-faint">{e.role_code}</span></td>
                    <td className={`py-2 ${e.action.endsWith('failed') ? 'text-sev-critical' : ''}`}>{ACTION[e.action] || e.action}</td>
                    <td className="py-2 text-ink-soft">{e.detail?.uhid || e.detail?.title || (e.entity ? `${e.entity} ${e.entity_id || ''}` : '—')}</td>
                    <td className="num py-2 pr-5 text-ink-faint">{e.ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
