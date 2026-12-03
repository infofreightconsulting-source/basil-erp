// Clinical reference data and scoring used by the generator, simulator and AI monitor.

export const LAB_TESTS = {
  HB: { name: 'Haemoglobin', unit: 'g/dL', low: 12, high: 16, critLow: 7, critHigh: 20, normal: [11.5, 15.5] },
  WBC: { name: 'WBC count', unit: '×10³/µL', low: 4, high: 11, critLow: 1, critHigh: 30, normal: [5, 10.5] },
  PLT: { name: 'Platelet count', unit: '×10³/µL', low: 150, high: 400, critLow: 20, critHigh: 1000, normal: [170, 380] },
  CREAT: { name: 'Serum creatinine', unit: 'mg/dL', low: 0.6, high: 1.2, critLow: null, critHigh: 6, normal: [0.7, 1.15] },
  NA: { name: 'Sodium', unit: 'mmol/L', low: 135, high: 145, critLow: 125, critHigh: 155, normal: [136, 144] },
  K: { name: 'Potassium', unit: 'mmol/L', low: 3.5, high: 5.1, critLow: 2.8, critHigh: 6.0, normal: [3.7, 4.9] },
  GLU: { name: 'Blood glucose (random)', unit: 'mg/dL', low: 70, high: 140, critLow: 54, critHigh: 400, normal: [85, 135] },
  TROP: { name: 'hs-Troponin I', unit: 'ng/L', low: 0, high: 34, critLow: null, critHigh: 1000, normal: [2, 20] },
  LACT: { name: 'Lactate', unit: 'mmol/L', low: 0.5, high: 2.0, critLow: null, critHigh: 4.0, normal: [0.8, 1.6] },
  INR: { name: 'INR', unit: '', low: 0.8, high: 1.2, critLow: null, critHigh: 5, normal: [0.9, 1.15] },
};

// Plain-language names and risks, so alerts read clearly to non-specialists.
export const LAB_PLAIN = {
  HB: { name: 'haemoglobin (blood count)', high: 'Blood is unusually thick, which raises clot risk.', low: 'Severe anaemia: organs may not get enough oxygen; a transfusion may be needed.' },
  WBC: { name: 'white cell count', high: 'Can signal a serious infection.', low: 'Very low immunity: high risk of infection.' },
  PLT: { name: 'platelets (clotting cells)', high: 'Raises the risk of clots.', low: 'High risk of serious bleeding.' },
  CREAT: { name: 'creatinine (kidney function)', high: 'The kidneys are failing to clear waste.', low: 'Kidney marker is unusually low.' },
  NA: { name: 'sodium', high: 'Severe dehydration; can cause confusion and seizures.', low: 'Can cause confusion, seizures and brain swelling.' },
  K: { name: 'potassium', high: 'Can cause a dangerous heart rhythm or cardiac arrest.', low: 'Can cause a dangerous heart rhythm and muscle weakness.' },
  GLU: { name: 'blood sugar', high: 'Risk of a diabetic emergency (ketoacidosis).', low: 'Can cause fits and loss of consciousness.' },
  TROP: { name: 'troponin (heart damage marker)', high: 'The heart muscle is being damaged — a heart attack is likely.', low: '' },
  LACT: { name: 'lactate', high: 'Organs are short of oxygen — a sign of shock or severe sepsis.', low: '' },
  INR: { name: 'INR (blood clotting time)', high: 'Blood is clotting too slowly: high risk of serious bleeding.', low: '' },
};

export function labFlag(code, value) {
  const t = LAB_TESTS[code];
  if (!t) return 'normal';
  if ((t.critLow != null && value <= t.critLow) || (t.critHigh != null && value >= t.critHigh)) return 'critical';
  if (value < t.low) return 'low';
  if (value > t.high) return 'high';
  return 'normal';
}

export function round(v, dp = 1) {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
}

export const LAB_DP = { HB: 1, WBC: 1, PLT: 0, CREAT: 2, NA: 0, K: 1, GLU: 0, TROP: 0, LACT: 1, INR: 2 };

// NEWS2 (National Early Warning Score 2), SpO2 scale 1, room air assumed.
export function news2({ rr, spo2, sbp, hr, temp, consciousness = 'A' }) {
  let s = 0;
  if (rr != null) s += rr <= 8 ? 3 : rr <= 11 ? 1 : rr <= 20 ? 0 : rr <= 24 ? 2 : 3;
  if (spo2 != null) s += spo2 <= 91 ? 3 : spo2 <= 93 ? 2 : spo2 <= 95 ? 1 : 0;
  if (sbp != null) s += sbp <= 90 ? 3 : sbp <= 100 ? 2 : sbp <= 110 ? 1 : sbp <= 219 ? 0 : 3;
  if (hr != null) s += hr <= 40 ? 3 : hr <= 50 ? 1 : hr <= 90 ? 0 : hr <= 110 ? 1 : hr <= 130 ? 2 : 3;
  if (consciousness && consciousness !== 'A') s += 3;
  if (temp != null) s += temp <= 35 ? 3 : temp <= 36 ? 1 : temp <= 38 ? 0 : temp <= 39 ? 1 : 2;
  return s;
}

// Single-parameter red score (any one vital scoring 3) also triggers urgent review in NEWS2.
export function news2RedFlag(v) {
  return news2({ rr: v.rr }) === 3 || news2({ spo2: v.spo2 }) === 3 || news2({ sbp: v.sbp }) === 3 ||
    news2({ hr: v.hr }) === 3 || news2({ temp: v.temp }) === 3 || (v.consciousness && v.consciousness !== 'A');
}
