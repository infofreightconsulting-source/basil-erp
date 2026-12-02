import { test } from 'node:test';
import assert from 'node:assert/strict';
import { news2, labFlag } from '../lib/clinical.js';
import { istAt, istDateStr } from '../lib/time.js';

test('NEWS2 is 0 for normal adult vitals', () => {
  assert.equal(news2({ rr: 16, spo2: 98, sbp: 125, hr: 78, temp: 36.8 }), 0);
});

test('NEWS2 scores a deteriorating patient correctly', () => {
  // RR 23 (2) + SpO2 92 (2) + SBP 98 (2) + HR 118 (2) + temp 38.6 (1) = 9
  assert.equal(news2({ rr: 23, spo2: 92, sbp: 98, hr: 118, temp: 38.6 }), 9);
});

test('lab flags respect normal and critical limits', () => {
  assert.equal(labFlag('K', 4.2), 'normal');
  assert.equal(labFlag('K', 5.6), 'high');
  assert.equal(labFlag('K', 6.3), 'critical');
  assert.equal(labFlag('NA', 121), 'critical');
  assert.equal(labFlag('HB', 10.5), 'low');
});

test('IST day boundaries are independent of server time zone', () => {
  const from = new Date('2026-12-01T20:00:00Z'); // 01:30 IST on 2 Dec
  assert.equal(istDateStr(from), '2026-12-02');
  assert.equal(istAt(0, 9, 0, from).toISOString(), '2026-12-02T03:30:00.000Z');
});
