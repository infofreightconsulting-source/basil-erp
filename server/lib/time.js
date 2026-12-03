// All hospital time is India Standard Time (UTC+05:30), whatever the server's zone.
const IST_OFFSET_MS = 330 * 60 * 1000;

// Parts of the IST calendar date for a JS Date.
export function istParts(d = new Date()) {
  const s = new Date(d.getTime() + IST_OFFSET_MS);
  return { y: s.getUTCFullYear(), m: s.getUTCMonth(), d: s.getUTCDate(), h: s.getUTCHours(), min: s.getUTCMinutes(), dow: s.getUTCDay() };
}

// UTC instant of IST midnight, `dayOffset` days from today (0 = today, -1 = yesterday).
export function istMidnight(dayOffset = 0, from = new Date()) {
  const p = istParts(from);
  return new Date(Date.UTC(p.y, p.m, p.d + dayOffset) - IST_OFFSET_MS);
}

// UTC instant for an IST clock time on a given day offset.
export function istAt(dayOffset, hour, minute = 0, from = new Date()) {
  return new Date(istMidnight(dayOffset, from).getTime() + (hour * 60 + minute) * 60000);
}

// 'YYYY-MM-DD' of the IST calendar day.
export function istDateStr(d = new Date()) {
  const p = istParts(d);
  return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function istDow(dayOffset = 0) {
  return istParts(istAt(dayOffset, 12)).dow;
}

export const minutes = (n) => n * 60000;
export const hours = (n) => n * 3600000;
export const days = (n) => n * 86400000;

// "03 Dec 2026, 15:40 IST" for messages written by the server.
export function dateTime(d = new Date()) {
  const p = istParts(d);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.m];
  return `${String(p.d).padStart(2, '0')} ${mon} ${p.y}, ${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')} IST`;
}
