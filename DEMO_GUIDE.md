# Basil demo guide

## Sign in

Password for every demo account: **Basil@2026**. The sign-in page also has one-tap buttons for each role.

| Username | Person | What they see |
| --- | --- | --- |
| `ceo` | Karthik Varma, Chief Executive Officer | Command centre, briefing, all alerts, patients, access. Can reset the demo. |
| `cfo` | Sunita Agarwal, Chief Financial Officer | Command centre, briefing, revenue alerts only |
| `coo` | Rahul Nair, Chief Operating Officer | Command centre, briefing, all alerts, patients, access |
| `md` | Dr. Lakshmi Prasad, Medical Director | Command centre, briefing, all alerts, patients |
| `cio` | Sameer Qureshi, Chief Information Officer | Command centre, security and operations alerts, access, audit trail, users & roles |
| `doctor` | Dr. Ananya Rao, Consultant Cardiologist | Only alerts for her own patients, patients |
| `nurse` | Sr. Mary Thomas, ICU Nurse In-charge | Clinical alerts, patients |
| `security` | Venkatesh Babu, Security Supervisor | Security alerts, access |
| `reception` | Divya Kumari, Front Office | Patients |
| `admin` | PGSN Admin | Everything. Can reset the demo. |

## A 15-minute walkthrough of what is built

1. **Before the meeting:** sign in as `ceo`, open the menu at top right, choose **Reset demo hospital**. Every meeting starts clean.
2. **Open with the briefing.** Command centre → **Play the morning briefing**. The AI reads yesterday's numbers, the hospital right now, and what needs attention.
3. **The command centre.** Point at the ECG trace in the top bar: each spike is something happening in the hospital. Walk the bed map (every one of the 600 beds), the AI panel and the live feed.
4. **AI alerts.** Open a critical alert: show the plain-English explanation, the evidence, who it was sent to and when it escalates. Acknowledge it. Show the usefulness panel: the AI learns from what staff do.
5. **A patient.** Open a flagged patient: NEWS2 trend chart, rising lab values.
6. **Role security.** Sign in as `doctor`: she sees only her own patients' alerts. Sign in as `cfo`: revenue only. Sign in as `cio`: show the audit trail recording every record opened.
7. **Access & security.** Zones by role, live door events and exceptions.

## Free hosting: wake it up first

The demo runs on Render's free plan, which sleeps after about 15 minutes with no visitors. **Open https://basil-hospital-erp.onrender.com 5 minutes before the meeting** and wait until the sign-in works. Waking takes about a minute; if the data is from an earlier day it also rebuilds itself for today, which takes about 2 more minutes on the free server. The sign-in page shows "Starting up…" until it is ready. The free database expires 30 days after it was created; move to paid plans before serious meetings.

## If something goes wrong

- **Screen says "Starting up…":** the server is waking; wait 20 seconds.
- **Numbers look stale:** reset the demo (step 1).
- **No sound on the briefing:** the text still highlights line by line; check the laptop volume, or use Chrome.
