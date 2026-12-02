import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { MODULES } from '../auth.jsx';
import { PageHead, Loading } from '../components/Bits.jsx';
import { dateTime, fmtNum } from '../util.js';

export default function Users() {
  const [d, setD] = useState(null);
  useEffect(() => { api('/users').then(setD); }, []);
  if (!d) return <Loading />;
  return (
    <div className="pb-10">
      <PageHead title="Users & roles" sub={`${fmtNum(d.staffTotal)} staff on the roster. What each role can open is set here, and checked on every request.`} />
      <div className="mx-6 space-y-5">
        <section className="panel overflow-x-auto">
          <h2 className="panel-title px-5 pt-4">What each role can open</h2>
          <table className="mt-2 w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-ink-faint"><tr className="border-b border-ink-line">
              <th className="px-5 py-2 font-medium">Role</th><th className="py-2 text-right font-medium">Staff</th>
              {MODULES.map((m) => <th key={m.key} className="px-2 py-2 text-center font-medium">{m.label}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-ink-line">
              {d.roles.map((r) => (
                <tr key={r.code}>
                  <td className="px-5 py-2">{r.name}</td>
                  <td className="num py-2 text-right text-ink-soft">{fmtNum(r.staff)}</td>
                  {MODULES.map((m) => (
                    <td key={m.key} className="px-2 py-2 text-center">
                      {r.modules.includes(m.key) ? <span className="inline-block h-2.5 w-2.5 rounded-full bg-basil-700" aria-label="Allowed" /> : <span className="text-ink-line" aria-label="Not allowed">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel overflow-x-auto">
          <h2 className="panel-title px-5 pt-4">Sign-in accounts</h2>
          <table className="mt-2 w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs text-ink-faint"><tr className="border-b border-ink-line">
              <th className="px-5 py-2 font-medium">Name</th><th className="py-2 font-medium">Username</th><th className="py-2 font-medium">Role</th><th className="py-2 pr-5 font-medium">Last sign-in</th>
            </tr></thead>
            <tbody className="divide-y divide-ink-line">
              {d.users.map((u) => (
                <tr key={u.username}>
                  <td className="px-5 py-2"><div className="font-medium">{u.display_name}</div><div className="text-xs text-ink-faint">{u.title}</div></td>
                  <td className="num py-2 text-ink-soft">{u.username}</td>
                  <td className="py-2">{u.role_name}</td>
                  <td className="py-2 pr-5 text-ink-soft">{u.last_login ? dateTime(u.last_login) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
