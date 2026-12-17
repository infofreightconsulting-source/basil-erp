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
| `radiology` | Dr. Imran Siddiqui, Consultant Radiologist | Radiology: scans to do and to report, report templates. |
| `stores` | Ramesh Goud, Stores and Purchase Manager | Stores: ward requests, stock with days left, purchase orders and goods received. |
| `hr` | Kavitha Reddy, HR Manager | People: nurses on duty against each ward's need, leave requests, staff directory. |
| `accounts` | Prasad Murthy, Accounts Manager | Accounts: the ledger Basil keeps by itself, vendor bills, trial balance. The CFO sees it too. |
| Patient app (`/app`) | Srinivas Reddy and his mother, the demo family | Phone number **9000000001**. No SMS is sent in the demo; the code shows on screen (tap it to fill). |

## Two sides of the story: one patient from booking to monitoring (about 6 minutes)

The demo that shows why Basil exists: comfort for the patient, an ERP that creates it, and an AI that acts before others would.

1. Sign in as **ceo** and open **Patient journey, live**. Left: the patient's phone (signed in as the demo family). Top: an 8-step timeline. Right: the step in focus, then every record as it reaches the hospital.
2. Press **Play the full story**. Srinivas Reddy books a cardiology token on his phone, is told when to leave home, scans the QR on arrival, has his checks done and is called into the room.
3. The doctor orders urgent heart tests and the consultation closes. The troponin comes back raised. The AI flags it in under a second and sends it to the doctor: the patient has already left the room. The phone tells him his report is with the doctor and to stay.
4. The doctor takes the alert, calls him back, and he is admitted to the Cardiac Care Unit. Treatment is checked by the AI and sent to the ward. Repeat troponins rise and the AI raises "Heart damage increasing".
5. Click any step on the timeline to show what the patient sees, what Basil does, what the AI adds, and what usually happens elsewhere. The timeline shows the time between steps and "booking to treatment" in minutes.

To play the doctor yourself, sign in as **doctor** in another window: the AI alert lands there, and if you take it first, the story carries on from your decision. Tapping the phone yourself works the same way.

## Radiology, stores, people and accounts (about 5 minutes)

- **Radiology** (`radiology`): open the urgent CT brain at the top of "To report", choose the **Critical** template and sign. The treating doctor gets a critical alert at once; the patient's phone says the report is with the doctor. Try signing an abnormal report without ticking "critical": the AI reads the words and alerts the doctor anyway.
- **Stores** (`stores`): issue a ward request. On **Stock**, the AI shows which items run out before a delivery can arrive and drafts the orders; send one, then **Receive goods** with the vendor's invoice number. Stock goes up and the bill appears in Accounts by itself. A rate more than 10% above the last price is flagged.
- **People** (`hr`): **On duty today** shows nurses on duty against what each ward's patients need for the shift running now; short wards are red and the AI says where help can come from. Each leave request shows what approving it would leave the ward with.
- **Accounts** (`accounts` or `cfo`): every bill, payment, goods receipt, vendor payment and ward issue is already in the ledger. **Vendor bills** shows an overdue bill and a probable duplicate invoice the AI caught. The trial balance always balances.
- **Doctors** now have **Order scan** on the patient record; the scan and its report appear on the record.

## The patient app, closer up (about 4 minutes)

Sign in at /app with the demo family (9000000001). Try it on a phone and on a laptop; on a laptop it gets a side menu.

1. **Home** shows the next token with how many are ahead, when they will likely be seen (a 15-minute window) and when to leave home. Madhavi, who is admitted, sits under "In hospital". An urgent-help card sits at the bottom.
2. **Book**: choose Srinivas, then tap "Not sure which department?" and type "knee pain" (it suggests Orthopaedics), then "chest pain" (it sends you to emergency instead). Pick a doctor: sessions you cannot reach in time are greyed out, and one is marked Suggested. The confirm screen shows the price (half price for a follow-up within 14 days), the reason for the visit and the cancellation policy.
3. **Your token**: running late, move to another time (the payment carries over), receipt, add to calendar, and the visit timeline.
4. **Madhavi (admitted)**: Book refuses a token for her and offers "Ask the care team" instead. Sign in as md or her treating doctor, open her record, and answer the request; the family gets the reply in Messages.
5. **Records** are in tabs; **Messages** filter by type and family member.

## The easiest way to demo: the guided tour

1. Sign in as **Chief Executive Officer**. You land on **Start here**: the 3 things that matter most right now, in plain words.
2. Press **Start the tour**. A bar at the bottom explains each screen in one sentence. Press **Next** to move on:
   Start here → Morning briefing → The whole hospital live → What the AI found → The patient behind the alert → Doors and security.
3. At the end, sign in as the **Consultant Cardiologist** or the **CFO** to show that each role sees only its own work.

Every alert is written the same way: **What happened**, **Why it matters**, **What to do**, **Who has it**. Buttons: **I'm on it**, **Done**, **Not useful**.

Before a meeting, sign in as CEO and choose **Reset demo hospital** from the menu at the top right, so every meeting starts clean.

## The full patient journey (about 8 minutes, two browser windows)

Open two windows side by side: **reception** in one, **doctor** in the other (and **pharmacy** in a third for step 6).

1. **Reception → Front desk → Register.** Enter a new patient (any name, an age, a 10-digit mobile starting 6–9, insurer "Star Health"). Then try registering the same mobile again: Basil warns that the person may already exist and offers "Use this record".
2. **Admit.** Department Cardiology, doctor Dr. Ananya Rao, a free bed, diagnosis **"NSTEMI with acute kidney injury"**. The doctor's bell lights up straight away.
3. **Doctor → open the patient → Order tests:** Potassium, Serum creatinine, hs-Troponin I, **Urgent**. Within about a minute the samples show as collected, then the results arrive on screen by themselves. The potassium comes back dangerously high and the AI raises a critical alert to her, with the reason and what to do.
4. **Nurse (third window, optional) → Record vitals** with a fast pulse and low oxygen: the AI scores NEWS2 and alerts the team.
5. **Doctor → Prescribe** Ramipril. Before it is saved, Basil warns that the potassium is already dangerously high and the kidneys are struggling. She can change it, or go ahead with a reason, which pharmacy sees.
6. **Pharmacy** (login `pharmacy`) sees the prescription with the warning and the doctor's reason, dispenses it, and the stock goes down. Dispensing Vancomycin can push it below its reorder level: pharmacy and the COO are told.
7. **Doctor → Plan discharge** without fixing anything: the AI flags "Discharge planned with open issues" and lists them. That is the moment to say "AI flags, humans decide".
8. **Reception → Billing and discharge.** The patient is waiting. Raise the final bill (itemised: bed, visits, nursing, each test, each medicine dispensed), record a UPI co-pay, complete the discharge, then **Print bill and receipts** and **Print discharge summary** (each opens a printable A4 page; save as PDF from the print dialog). Because no ICD-10 code was entered, the CFO gets "Claim file incomplete".

Lab results come from a simulated analyser that answers in one to two minutes; in a hospital they arrive from the lab system.

## Each role has its own home screen

After signing in, each person lands on what their job needs: the CEO sees revenue, occupancy and only what was escalated to leadership; the CFO sees money billed, collected and at risk; the COO sees beds, waits and theatres; the Medical Director sees patient safety; a doctor sees her own patients, alerts and clinic; the ICU nurse sees critical care; security sees doors; reception sees admissions, discharges and the queue; IT and admin see sign-ins and system health. Figures are compared with last month, because Basil holds no budgets or targets yet.

## Notifications (the bell)

Every login has a bell at the top right. The red number is that person's unread notifications. Click it to see them, or open **View all notifications** for search, filters, archive and settings.

- Each person only gets what fits their role: the doctor hears about their own patients, the ICU nurse about critical care, the CFO about bills, security and IT about security and sign-in problems, the CEO about business numbers.
- Reading a notification does not acknowledge the alert. "I'm on it" does, and that is logged in the audit trail.
- Good live moment: sign in as **doctor** in one window. In another window, try to sign in as `doctor` with a wrong password three times. Within seconds the doctor's bell goes up by one, with no refresh.

## Free hosting: wake it up first

The demo runs on Render's free plan, which sleeps after about 15 minutes with no visitors. **Open https://basil-hospital-erp.onrender.com 5 minutes before the meeting** and wait until the sign-in works. Waking takes about a minute; if the data is from an earlier day it also rebuilds itself for today, which takes about 2 more minutes on the free server. The sign-in page shows "Starting up…" until it is ready. The free database expires 30 days after it was created; move to paid plans before serious meetings.

## If something goes wrong

- **Screen says "Starting up…":** the server is waking; wait 20 seconds.
- **Numbers look stale:** reset the demo (step 1).
- **No sound on the briefing:** the text still highlights line by line; check the laptop volume, or use Chrome.

## Ask Basil (chat on every screen)

Press **Ask Basil** at the bottom right, or Ctrl/Cmd + K. It answers in plain words from this hospital's own records, as they are at that moment, within what the signed-in role can see. It runs on Basil's own server: no outside AI service is used, and nothing leaves the hospital.

Good questions to show:
- CEO: "How is revenue this month?", "Why is revenue up?", "Bed occupancy now", "What has been escalated to me?"
- CFO: "Collections this month", "Bill for <patient name>", "How much does BSL… owe?"
- Doctor: "Tell me about <UHID>", then "What is his potassium?" and "And his medicines?" (it remembers the patient), "Latest potassium for my patients"
- Nurse: "Who has a high early warning score?", "Free ICU beds"
- Reception: "Bills waiting to be raised", "Who is waiting in cardiology?", "Find Lakshmi"
- Pharmacy: "Low stock medicines", "Stock of enoxaparin"
- Security / CIO: "Door exceptions today", "Failed sign-ins today"

What to point out:
- Ask a doctor's account "revenue today" or a nurse's account "bill for …": it declines, because those roles can't open those screens.
- Several patients with the same name: it asks which one.
- Every answer says where the figures came from and when. Every question is in the audit trail, and a patient looked up through the chat counts as a record view.
- It is not a general chatbot. It does not invent answers; if it can't match the question, it says so and suggests what it can answer. A self-hosted open-source language model can be added later on the hospital's own server to handle freer wording, using the same permission checks.
