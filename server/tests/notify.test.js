import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, UNMUTABLE, CATEGORIES, groupKeyFor } from '../notify/rules.js';

test('repeated admissions fold into one hourly line', () => {
  let m = {};
  m = GROUPS.adtAll.merge(m, { kind: 'admit', line: 'A to Ward 1, bed 2', pid: 1 });
  m = GROUPS.adtAll.merge(m, { kind: 'discharge', line: 'B from Ward 3', pid: 2 });
  m = GROUPS.adtAll.merge(m, { kind: 'admit', line: 'C to Ward 4, bed 5', pid: 3 });
  assert.equal(GROUPS.adtAll.render(m).title, 'This hour: 2 admissions, 1 discharge');
  assert.match(GROUPS.adtAll.render(m).body, /^Latest: C to Ward 4/);
});

test('discharge bills add up', () => {
  let m = GROUPS.bills.merge({}, { amount: 1000, line: 'x' });
  m = GROUPS.bills.merge(m, { amount: 2500, line: 'y' });
  assert.equal(GROUPS.bills.render(m).title, '2 discharge bills raised this hour');
  assert.match(GROUPS.bills.render(m).body, /₹3,500/);
});

test('patient and security alerts can never be muted', () => {
  for (const c of ['clinical_alert', 'security', 'login']) assert.ok(UNMUTABLE.includes(c));
  for (const c of UNMUTABLE) assert.ok(CATEGORIES[c]);
});

test('group keys separate hours and patients', () => {
  const a = groupKeyFor({ group: ['labs', {}], groupKeyExtra: 'p1', at: '2026-12-03T10:05:00Z' });
  const b = groupKeyFor({ group: ['labs', {}], groupKeyExtra: 'p2', at: '2026-12-03T10:05:00Z' });
  const c = groupKeyFor({ group: ['labs', {}], groupKeyExtra: 'p1', at: '2026-12-03T11:05:00Z' });
  assert.notEqual(a, b); assert.notEqual(a, c);
});
