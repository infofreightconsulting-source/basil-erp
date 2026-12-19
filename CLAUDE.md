# Basil — rules for building this repo

Product: AI-first hospital ERP for large hospitals, by PGSN Soft Tech Private Limited (sign as "Team PGSN · PGSN Soft Tech Private Limited · Hyderabad"). Founder: Prem (non-technical; Claude writes and runs all code; Prem makes product decisions). The full product blueprint lives in the claude.ai project "Hospital ERP".

## Non-negotiables
- **No dead buttons.** A module appears in the app only when it works end to end. Add it to a role's `modules` list (server/seed/data.js ROLES) only when done.
- **Synthetic data only.** Every person is fictional. Never add real patient data. Names are paired within communities (NAME_GROUPS).
- **Everything goes through the event stream** (`emitEvent` in server/events.js). The AI monitor subscribes to it. Do not write side channels.
- **AI flags, humans decide.** Alerts must explain why (values, trend, context), name who it was sent to, and escalate if not acknowledged. Avoid alert fatigue: dedupe, rank, route to one person.
- **Every patient-record view and every action is audited** (server/audit.js).
- **Ask Basil answers only from records, within the asker's role** (server/assistant). Add a question type by adding a handler that checks access first and cites its source. No outside AI service.
- **Time is IST.** Use server/lib/time.js; never assume the server's zone.
- **Each hospital is isolated**: one database per hospital, no pooling.

## The patient app
- `/app` is the patient's side (separate patient login by phone + OTP, `server/routes/patientApp.js`, tokens signed with `config.patientSecret` so they cannot open staff APIs). `/display` is the waiting-hall screen (token numbers only, no names).
- Patients get messages only from events: `server/patient/flow.js` maps each event to a patient message (`sendToPatient`). Add a new patient message there, never from a route.
- An admitted patient cannot book an OP token; families ask for another specialist through `consult_requests`, answered by the treating doctor (or md/admin) in PatientDetail.
- Booking times are windows that allow travel plus a 10-minute check-in; never promise an exact time.
- The demo autopilot (vitals, call, finish, pharmacy packing) runs only in DEMO_MODE; real staff actions always come first.
- `server/patient/story.js` plays the 8-step story (book → monitoring) for the demo family from the journey screen. Every step it takes is a normal event; it only fills in what no person did.

## Radiology, stores, people, accounts
- `server/modules/` holds these four modules (routes + logic), their AI rules and demo activity (`live.js`) and their seed (`seed.js`, demo only).
- The COO home is its own page (client/src/pages/OpsDashboard.jsx, server/modules/ops.js `/api/ops/overview`). Targets it compares against are in ops.js TARGETS and shown on screen; its suggestions are rules over its own figures.
- Role home screens other than CEO, CFO and COO come from server/home/rich.js and are drawn by client/src/components/Blocks.jsx (kpis with icon, gauge, line, donut, table, now, measures, steps). Where a proposal needs a system Basil does not have (PACS, culture feed, bank feed, batch numbers), the screen says so instead of showing a control.
- Housekeeping, lab technician, theatre coordinator and guards have screens in server/modules/frontline.js (client/src/pages/Frontline.jsx). The supervisor sends a guard from a security alert (guard_tasks); the guard's note closes the alert. In the demo the simulator and lab analyser wait longer than a person would, so people act first.
- Accounts post themselves from records (`postPending` in accounts.js): never write a journal by hand from a route; add a posting rule there.

## Conventions
- Node 22, Express, PostgreSQL (pg), Socket.IO; React 18 + Vite + Tailwind 3 + Recharts.
- Schema changes: add a new numbered file in server/migrations (never edit an applied one).
- The generator is deterministic (seeded RNG) so every reset looks the same.
- Design tokens are in client/tailwind.config.cjs: the platform system font (SF Pro on Apple, Segoe UI on Windows), neutral greys, hairline borders, one blue (#0071E3) for actions and selection; colour elsewhere only for meaning (severity, bed state). No gradients, decorative icon tiles or display fonts. Shared classes (card, btn-*, input, chip, seg, h-section) live in client/src/index.css. Plain, sentence-case copy written for hospital staff.
- Before pushing: `npm test`, `npm run build`, run locally, and screenshot the changed screens.
