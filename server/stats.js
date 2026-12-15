// Command centre statistics. One definition of each figure, shared by the KPI cards and the graphs,
// so the two can never disagree:
//   outpatient visits = visits registered in the IST day, excluding no-shows (cancellations)
//   revenue           = sum of bills raised in the IST day (the "Billed today" card)
// Past days come from daily_stats. Today is always computed live from the records, and at IST midnight
// the finished day is written to daily_stats from the same records (closeFinishedDays).
import { one, many, q } from './db.js';
import { emitEvent } from './events.js';
import { istDateStr } from './lib/time.js';

const DAY_START = (p) => `((${p})::date::timestamp AT TIME ZONE 'Asia/Kolkata')`;
const TODAY_IST = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;

export async function departmentsToday() {
  return many(
    `SELECT d.id, d.name,
            count(v.id) FILTER (WHERE v.status NOT IN ('no_show','booked','cancelled'))::int AS total,
            count(v.id) FILTER (WHERE v.status = 'waiting')::int AS waiting,
            count(v.id) FILTER (WHERE v.status = 'in_consult')::int AS in_consult,
            count(v.id) FILTER (WHERE v.status = 'done')::int AS done
       FROM departments d
       LEFT JOIN op_visits v ON v.department_id=d.id AND v.visit_at >= ${DAY_START(TODAY_IST)} AND v.visit_at < ${DAY_START(`${TODAY_IST} + 1`)}
      WHERE d.has_opd
      GROUP BY d.id ORDER BY total DESC, d.name`,
  );
}

export async function todayTotals() {
  return one(
    `SELECT ${TODAY_IST}::text AS day, to_char(${TODAY_IST}, 'DD Mon') AS label,
            (SELECT count(*) FROM op_visits WHERE visit_at >= ${DAY_START(TODAY_IST)} AND status NOT IN ('no_show','booked','cancelled'))::int AS op_visits,
            (SELECT COALESCE(sum(amount),0) FROM bills WHERE created_at >= ${DAY_START(TODAY_IST)})::bigint AS revenue`,
  );
}

export async function trend30() {
  const [history, today] = await Promise.all([
    many(
      `SELECT day::text AS day, to_char(day, 'DD Mon') AS label, op_visits, revenue, source FROM daily_stats
        WHERE day >= ${TODAY_IST} - 29 AND day < ${TODAY_IST} ORDER BY day`,
    ),
    todayTotals(),
  ]);
  return [
    ...history.map((h) => ({ ...h, revenue: Number(h.revenue), today: false })),
    { ...today, revenue: Number(today.revenue), today: true },
  ];
}

// Yesterday against the seven days before it (yesterday is not part of its own average).
export async function comparison() {
  const y = await one(`SELECT day::text AS day, to_char(day,'DD Mon') AS label, revenue, op_visits FROM daily_stats WHERE day < ${TODAY_IST} ORDER BY day DESC LIMIT 1`);
  if (!y) return null;
  const avg = await one(
    `SELECT round(avg(revenue))::bigint AS revenue, round(avg(op_visits))::int AS op_visits, count(*)::int AS days, min(day)::text AS from_day, max(day)::text AS to_day
       FROM (SELECT * FROM daily_stats WHERE day < $1::date ORDER BY day DESC LIMIT 7) t`, [y.day],
  );
  return { yesterday: { ...y, revenue: Number(y.revenue) }, avg7: { ...avg, revenue: Number(avg.revenue) } };
}

// Write every finished day that is not yet in daily_stats, from the live records. Idempotent.
export async function closeFinishedDays() {
  const last = await one(`SELECT max(day)::text AS day FROM daily_stats`);
  if (!last?.day) return [];
  const days = await many(
    `SELECT d::date::text AS day FROM generate_series($1::date + 1, ${TODAY_IST} - 1, interval '1 day') d`, [last.day],
  );
  const closed = [];
  for (const { day } of days) {
    const s = DAY_START('$1');
    const e = DAY_START('$1::date + 1');
    const row = await one(
      `INSERT INTO daily_stats (day, op_visits, er_visits, admissions, discharges, surgeries, occupancy_pct, revenue, collections,
                               claims_submitted, claims_rejected, avg_op_wait_min, ot_delays, source)
       SELECT $1::date,
         (SELECT count(*) FROM op_visits WHERE visit_at >= ${s} AND visit_at < ${e} AND status NOT IN ('no_show','booked','cancelled')),
         (SELECT count(*) FROM er_visits WHERE arrived_at >= ${s} AND arrived_at < ${e}),
         (SELECT count(*) FROM admissions WHERE admitted_at >= ${s} AND admitted_at < ${e}),
         (SELECT count(*) FROM admissions WHERE discharged_at >= ${s} AND discharged_at < ${e}),
         (SELECT count(*) FROM ot_cases WHERE status='done' AND ended_at >= ${s} AND ended_at < ${e}),
         (SELECT round(100.0 * count(*) FILTER (WHERE b.status='occupied') / NULLIF(count(*),0), 1) FROM beds b JOIN wards w ON w.id=b.ward_id WHERE w.kind NOT IN ('er','daycare')),
         (SELECT COALESCE(sum(amount),0) FROM bills WHERE created_at >= ${s} AND created_at < ${e}),
         (SELECT COALESCE(sum(paid),0) FROM bills WHERE created_at >= ${s} AND created_at < ${e}),
         NULL, NULL, NULL,
         (SELECT count(*) FROM ot_cases WHERE scheduled_at >= ${s} AND scheduled_at < ${e} AND started_at > scheduled_at + interval '15 minutes'),
         'live'
       ON CONFLICT (day) DO NOTHING RETURNING day::text, op_visits, revenue`, [day],
    );
    if (!row) continue;
    await q(
      `INSERT INTO dept_daily (day, department_id, op_visits, revenue)
       SELECT $1::date, d.id,
              (SELECT count(*) FROM op_visits v WHERE v.department_id=d.id AND v.visit_at >= ${s} AND v.visit_at < ${e} AND v.status NOT IN ('no_show','booked','cancelled')),
              (SELECT COALESCE(sum(amount),0) FROM bills b WHERE b.department_id=d.id AND b.created_at >= ${s} AND b.created_at < ${e})
         FROM departments d
       ON CONFLICT DO NOTHING`, [day],
    );
    closed.push(row);
    await emitEvent({ type: 'day.closed', module: 'Statistics', summary: `Statistics for ${day} closed: ${Number(row.op_visits).toLocaleString('en-IN')} outpatient visits`, payload: { day } });
  }
  return closed;
}

let timer = null;
let lastDay = istDateStr();
// Days closed before every department was included (ICU, pharmacy, laboratory) get their missing rows
// from the bills, so department figures add up to the hospital total.
export async function repairDeptDaily() {
  await q(`INSERT INTO dept_daily (day, department_id, op_visits, revenue)
    SELECT s.day, d.id, 0, (SELECT COALESCE(sum(amount),0) FROM bills b WHERE b.department_id=d.id
        AND b.created_at >= (s.day::timestamp AT TIME ZONE 'Asia/Kolkata') AND b.created_at < ((s.day + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
      FROM daily_stats s CROSS JOIN departments d WHERE NOT d.has_opd
        AND s.day >= (SELECT (min(created_at) AT TIME ZONE 'Asia/Kolkata')::date FROM bills) AND s.day < (now() AT TIME ZONE 'Asia/Kolkata')::date
    ON CONFLICT DO NOTHING`);
}

export function startDayRollover() {
  repairDeptDaily().catch((e) => console.error('[stats] repair', e.message));
  closeFinishedDays().catch((e) => console.error('[stats] close days', e.message));
  timer = setInterval(() => {
    const today = istDateStr();
    if (today === lastDay) return;
    lastDay = today;
    closeFinishedDays().catch((e) => console.error('[stats] close days', e.message));
  }, 30000);
}
export function stopDayRollover() { clearInterval(timer); }
