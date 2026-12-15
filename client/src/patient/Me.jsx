import { useState } from 'react';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Section, BigButton, LineButton } from './ui.jsx';

const RELATIONS = ['Spouse', 'Father', 'Mother', 'Son', 'Daughter', 'Brother', 'Sister', 'Grandparent', 'Other'];

export function AddMember({ self = false, onDone }) {
  const [f, setF] = useState({ name: '', gender: '', age: '', relation: self ? 'Self' : 'Mother', city: 'Hyderabad' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await papi('/members', { method: 'POST', body: f }); await onDone(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const field = 'h-12 w-full rounded-xl border border-ink-line bg-white px-3 text-[16px] outline-none focus:border-brand-600';
  return (
    <form onSubmit={save} className="space-y-3">
      <label className="block"><span className="mb-1 block text-[13px] font-medium text-ink-soft">Full name</span><input className={field} value={f.name} onChange={set('name')} autoComplete="name" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="mb-1 block text-[13px] font-medium text-ink-soft">Age (years)</span><input className={field} inputMode="numeric" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
        {!self && <label className="block"><span className="mb-1 block text-[13px] font-medium text-ink-soft">Relation</span><select className={field} value={f.relation} onChange={set('relation')}>{RELATIONS.map((r) => <option key={r}>{r}</option>)}</select></label>}
        {self && <label className="block"><span className="mb-1 block text-[13px] font-medium text-ink-soft">City</span><input className={field} value={f.city} onChange={set('city')} /></label>}
      </div>
      <div role="group" aria-label="Gender" className="grid grid-cols-3 gap-2">
        {[['F', 'Female'], ['M', 'Male'], ['O', 'Other']].map(([k, l]) => (
          <button type="button" key={k} aria-pressed={f.gender === k} onClick={() => setF({ ...f, gender: k })} className={`h-11 rounded-xl border text-[15px] font-medium ${f.gender === k ? 'border-brand-600 bg-brand-100' : 'border-ink-line bg-white'}`}>{l}</button>
        ))}
      </div>
      {err && <p className="text-[13px] text-sev-critical">{err}</p>}
      <BigButton disabled={busy}>{self ? 'Create my hospital ID' : 'Add to my family'}</BigButton>
    </form>
  );
}

export default function Me() {
  const { me, refresh, signOut } = usePatient();
  const [adding, setAdding] = useState(false);
  const [travel, setTravel] = useState(me.account.travel_minutes);
  const saveTravel = async (v) => { setTravel(v); await papi('/me', { method: 'PATCH', body: { travelMinutes: v } }); refresh(); };
  return (
    <div>
      <Top title="Family and settings" back={false} />
      <div className="space-y-6 px-4 pt-4">
        <Section title="People on this account">
          <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
            {me.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-sel text-[15px] font-semibold text-ink-soft">{m.name[0]}</span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{m.name}</span><span className="text-[12.5px] text-ink-soft">{m.relation} · {m.age} years · {m.uhid}</span></span>
              </div>
            ))}
          </div>
          {adding ? <div className="rounded-2xl border border-ink-line bg-white p-4"><AddMember onDone={async () => { setAdding(false); await refresh(); }} /></div>
            : <LineButton onClick={() => setAdding(true)}>Add a family member</LineButton>}
        </Section>
        <Section title="How long does it take you to reach the hospital?">
          <div className="seg w-full" role="group" aria-label="Travel time">
            {[15, 25, 45, 60].map((n) => <button key={n} aria-pressed={travel === n} onClick={() => saveTravel(n)} className="flex-1 justify-center">{n} min</button>)}
          </div>
          <p className="px-1 text-[12.5px] text-ink-soft">We use this to tell you when to leave home.</p>
        </Section>
        <Section title="Signed in as">
          <div className="rounded-2xl border border-ink-line bg-white px-4 py-3 text-[15px]">+91 {me.account.phoneMasked}</div>
          <LineButton onClick={signOut}>Sign out</LineButton>
        </Section>
      </div>
    </div>
  );
}
