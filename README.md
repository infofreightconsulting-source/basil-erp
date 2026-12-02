# Basil — AI-first hospital ERP (demo build)

Basil is a hospital ERP for large multi-speciality hospitals, built around one idea: every action in the hospital goes onto a single event stream, and an AI monitor reads every event as it happens and tells the right person what needs attention. People decide.

This repository is the **demo build** shown to hospital leadership. It runs a fictional 600-bed hospital with fully synthetic data. No real patient data is used anywhere.

Team PGSN · PGSN Soft Tech Private Limited · Hyderabad

## What is built (piece 1: foundation and command centre)

| Module | What it does |
| --- | --- |
| Command centre | Live view of the whole hospital: vital signs strip, every bed by building and ward, AI alerts, live event feed, outpatients by department, 30-day revenue and visits |
| Morning briefing | AI-written briefing from the hospital's own data (yesterday, right now, three things that need attention), read aloud in the browser |
| AI alerts | Ranked, explained, routed alerts (critical labs, rising creatinine/troponin, NEWS2 early warning, bed turnaround, red-triage waits, theatre delays, unbilled items, claim risk, door security), with escalation, acknowledge/resolve/dismiss, and usefulness tracking |
| Patients | Search by name, UHID, IP number or phone; patient record with vitals and NEWS2 trend, lab trends, alerts and history |
| Access & security | Zones by role, live door events, exceptions |
| Audit trail | Every sign-in, record view and action |
| Users & roles | Role-to-module permissions, checked on every request |

The **synthetic hospital** has 3 buildings, 51 departments, 23 wards, 600 beds, 21 operation theatres, about 2,180 staff, about 93,000 patients, 30 days of detailed activity and 180 days of daily statistics. A **live simulator** keeps it moving: check-ins, lab results, vitals, Emergency arrivals, admissions, discharges, theatre progress, bed cleaning and door events.

## Run locally

Requires Node 22 and PostgreSQL 14+.

```bash
npm install
# create a database, then point DATABASE_URL at it (default: postgres://basil:basil@localhost:5432/basil)
npm run build          # builds the client into client/dist
npm start              # migrates, creates the synthetic hospital on first run, starts the simulator
```

Open http://localhost:3000. For client development with hot reload, run `npm run dev:server` and `npm run dev:client` (http://localhost:5173).

`npm run seed` rebuilds the synthetic hospital from scratch. `npm test` runs the tests.

## Deploy on Render

1. In Render, choose **New → Blueprint** and select this repository. Render reads `render.yaml` and creates the web service and the Postgres database.
2. Click **Apply**. The first start creates the synthetic hospital (under a minute). The blueprint uses Render's free plans; the site sleeps when idle and wakes on the first visit.
3. Open the service URL and sign in with any demo account (see `DEMO_GUIDE.md`).

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection string | local `basil` database |
| `JWT_SECRET` | Signs login tokens (Render generates it) | dev value |
| `HOSPITAL_NAME`, `HOSPITAL_CITY` | Name shown across the app; change per prospect, then reset the demo | Basil Demo Hospital, Hyderabad |
| `SIM_TICK_MS` | How often the simulator acts | 4000 |
| `SIMULATOR` | Set to `off` to freeze the hospital | on |
| `AUTO_REFRESH_STALE` | Rebuild the demo hospital on start if its data is from an earlier day | on |

## Structure

```
server/
  index.js            Express app, startup, realtime
  db.js               Postgres pool and migrations
  migrations/         SQL schema
  seed/               Synthetic hospital generator
  events.js           The event stream
  ai/monitor.js       AI monitor: rules, explanations, routing, escalation
  simulator.js        Live activity
  routes/             API by module
client/src/
  pages/              One file per module screen
  components/         Shell, live updates, the ECG pulse
```

## Not in this build (simulated or planned)

- Voice uses the browser's built-in speech. The production system uses the founder's voice only with written consent, labelled as AI.
- Revenue findings at discharge (unbilled items, claim risk) are simulated until the billing and pharmacy modules are built.
- WhatsApp, SMS, payments, ABDM and hardware integrations are not connected in the demo.
