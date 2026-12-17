import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { papi } from './papi.js';
import { Top, Card, Loading, Err, LineButton, money, when, dateLabel, useData } from './ui.jsx';

// The payment receipt for a booking, as the patient would show it or save it.
export default function Receipt() {
  const { id } = useParams();
  const { data: r, error } = useData(() => papi(`/visits/${id}/receipt`), [id]);
  if (error) return <><Top title="Receipt" /><Err error={error} /></>;
  if (!r) return <><Top title="Receipt" /><Loading /></>;
  const paid = r.payments.reduce((n, p) => n + Number(p.amount), 0);
  return (
    <div>
      <Top title="Receipt" />
      <div className="space-y-4 px-4 pt-4 lg:px-0">
        <Card className="space-y-4 print:border-0">
          <div>
            <p className="text-[17px] font-semibold">{r.hospital?.name}</p>
            <p className="text-[13px] text-ink-soft">{r.hospital?.city} · Receipt {r.bill.bill_no}</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[14px]">
            {[['Patient', `${r.visit.patient} (${r.visit.uhid})`], ['Booking', r.visit.ref], ['Doctor', `${r.visit.doctor}, ${r.visit.department}`], ['Visit', `${dateLabel(r.visit.date)} · ${r.visit.session} · token ${r.visit.token}`], ['Room', r.visit.room], ['Issued', when(r.bill.created_at)]].map(([k, v]) => (
              <div key={k}><dt className="text-[12px] text-ink-soft">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
          <table className="w-full text-[14px]">
            <thead><tr className="border-b border-ink-line text-left text-[12px] text-ink-soft"><th className="py-1.5 font-medium">Item</th><th className="py-1.5 text-right font-medium">Amount</th></tr></thead>
            <tbody>
              {r.items.map((it, i) => <tr key={i} className="border-b border-ink-line"><td className="py-2">{it.label}</td><td className="py-2 text-right num">{money(it.amount)}</td></tr>)}
              <tr><td className="pt-2 font-semibold">Total</td><td className="pt-2 text-right font-semibold num">{money(r.bill.amount)}</td></tr>
            </tbody>
          </table>
          <div className="rounded-xl bg-surface-side p-3 text-[13.5px]">
            {r.bill.status === 'refunded' ? 'Refunded in full.' : r.payments.map((p, i) => <p key={i}>Paid {money(p.amount)} by {String(p.mode).toUpperCase()} · {p.reference} · {when(p.received_at)}</p>)}
            {r.bill.status !== 'refunded' && paid < Number(r.bill.amount) && <p className="font-medium">{money(Number(r.bill.amount) - paid)} still to pay</p>}
          </div>
          <p className="text-[11.5px] text-ink-faint">Demo receipt. Payments in the demo are simulated.</p>
        </Card>
        <LineButton className="print:hidden" onClick={() => window.print()}><Printer className="h-4 w-4" />Print or save as PDF</LineButton>
      </div>
    </div>
  );
}
