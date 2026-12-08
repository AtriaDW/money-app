import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, parseAmount, formatMoney, addPot, renamePot, archivePot,
  addEntry, addMove, updateItem, deleteItem, potBalance, totalBalance,
  monthTotals, itemsForMonth, exportBackup, importBackup,
  CATEGORIES, categoryFor, migrate, setPotGoal, rememberedCat, setLimit,
  insights, quickPicks, allowance,
} from '../js/store.js';

function setup() {
  let s = emptyState();
  s = addPot(s, 'Spending', 20000);
  s = addPot(s, 'Savings', 50000);
  const [sp, sv] = s.pots;
  return { s, sp: sp.id, sv: sv.id };
}

test('parseAmount', () => {
  assert.equal(parseAmount('-4'), -400);
  assert.equal(parseAmount('+20'), 2000);
  assert.equal(parseAmount('4'), -400);
  assert.equal(parseAmount('3,50'), -350);
  assert.equal(parseAmount('+3.5'), 350);
  assert.equal(parseAmount('€ -12'), -1200);
  assert.equal(parseAmount('−7'), -700);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('1.234'), null);
});

test('formatMoney', () => {
  assert.equal(formatMoney(123450), '€1,234.50');
  assert.equal(formatMoney(-400, { sign: true }), '−€4.00');
  assert.equal(formatMoney(2000, { sign: true }), '+€20.00');
  assert.equal(formatMoney(-400), '−€4.00');
});

test('balances with entries and moves', () => {
  let { s, sp, sv } = setup();
  s = addEntry(s, { date: '2026-12-08', amount: -400, note: 'bakery', potId: sp });
  s = addEntry(s, { date: '2026-12-08', amount: 2000, note: 'birthday', potId: sv });
  s = addMove(s, { date: '2026-12-08', amount: 5000, from: sp, to: sv });
  assert.equal(potBalance(s, sp), 14600);
  assert.equal(potBalance(s, sv), 57000);
  assert.equal(totalBalance(s), 71600);
});

test('monthTotals ignores moves and other months', () => {
  let { s, sp, sv } = setup();
  s = addEntry(s, { date: '2026-12-08', amount: -400, note: 'bakery', potId: sp });
  s = addEntry(s, { date: '2026-12-08', amount: 2000, note: 'birthday', potId: sv });
  s = addMove(s, { date: '2026-12-08', amount: 5000, from: sp, to: sv });
  s = addEntry(s, { date: '2026-11-30', amount: -999, note: 'old', potId: sp });
  assert.deepEqual(monthTotals(s, '2026-12'), { in: 2000, out: 400 });
  assert.deepEqual(monthTotals(s, '2026-11'), { in: 0, out: 999 });
});

test('itemsForMonth newest first', () => {
  let { s, sp } = setup();
  s = addEntry(s, { date: '2026-12-01', amount: -100, note: 'a', potId: sp });
  s = addEntry(s, { date: '2026-12-05', amount: -100, note: 'b', potId: sp });
  s = addEntry(s, { date: '2026-12-05', amount: -100, note: 'c', potId: sp });
  s = addEntry(s, { date: '2026-11-05', amount: -100, note: 'x', potId: sp });
  assert.deepEqual(itemsForMonth(s, '2026-12').map(i => i.note), ['c', 'b', 'a']);
});

test('updateItem moving entry to another pot', () => {
  let { s, sp, sv } = setup();
  s = addEntry(s, { date: '2026-12-08', amount: -400, note: 'bakery', potId: sp });
  const id = s.items[0].id;
  s = updateItem(s, id, { potId: sv });
  assert.equal(potBalance(s, sp), 20000);
  assert.equal(potBalance(s, sv), 49600);
});

test('deleteItem', () => {
  let { s, sp } = setup();
  s = addEntry(s, { date: '2026-12-08', amount: -400, note: 'bakery', potId: sp });
  s = deleteItem(s, s.items[0].id);
  assert.equal(potBalance(s, sp), 20000);
  assert.equal(s.items.length, 0);
});

test('no float drift', () => {
  let { s, sp } = setup();
  for (let i = 0; i < 10; i++) {
    s = addEntry(s, { date: '2026-12-08', amount: parseAmount('+0.10'), note: '', potId: sp });
  }
  assert.equal(potBalance(s, sp), 20100);
});

test('archivePot only when empty', () => {
  let { s, sp, sv } = setup();
  assert.throws(() => archivePot(s, sv), /Pot still has money/);
  s = addMove(s, { date: '2026-12-08', amount: 50000, from: sv, to: sp });
  s = archivePot(s, sv);
  assert.equal(s.pots.find(p => p.id === sv).archived, true);
  assert.equal(totalBalance(s), 70000);
});

test('renamePot', () => {
  let { s, sp } = setup();
  s = renamePot(s, sp, 'Daily');
  assert.equal(s.pots.find(p => p.id === sp).name, 'Daily');
});

test('addMove rejects bad moves', () => {
  const { s, sp, sv } = setup();
  assert.throws(() => addMove(s, { date: '2026-12-08', amount: 100, from: sp, to: sp }));
  assert.throws(() => addMove(s, { date: '2026-12-08', amount: 0, from: sp, to: sv }));
});

test('functions do not mutate input', () => {
  const { s, sp } = setup();
  const before = JSON.stringify(s);
  addEntry(s, { date: '2026-12-08', amount: -400, note: 'x', potId: sp });
  assert.equal(JSON.stringify(s), before);
});

test('backup round trip and bad files', () => {
  let { s, sp } = setup();
  s = addEntry(s, { date: '2026-12-08', amount: -400, note: 'bakery', potId: sp });
  assert.deepEqual(importBackup(exportBackup(s)), s);
  assert.throws(() => importBackup('{}'), /Not a valid backup/);
  assert.throws(() => importBackup('not json'), /Not a valid backup/);
  assert.throws(() => importBackup('{"version":1,"pots":[{"id":1}],"items":[]}'), /Not a valid backup/);
});


// ---------- v2 ----------

const V1 = JSON.stringify({
  version: 1,
  pots: [
    { id: 'a', name: 'Spending', start: 10000, archived: false },
    { id: 'b', name: 'Savings', start: 50000, archived: false },
  ],
  items: [
    { id: '1', date: '2026-12-01', type: 'entry', amount: -400, note: 'bakery', potId: 'a' },
    { id: '2', date: '2026-12-02', type: 'move', amount: 1000, from: 'a', to: 'b', note: '' },
  ],
});

test('emptyState is v2', () => {
  assert.deepEqual(emptyState(), { version: 2, pots: [], items: [], settings: { limit: null, catMemory: {} } });
});

test('migrate v1 keeps balances and adds v2 fields', () => {
  const v1 = JSON.parse(V1);
  const s = migrate(v1);
  assert.equal(s.version, 2);
  assert.equal(potBalance(s, 'a'), 8600);
  assert.equal(potBalance(s, 'b'), 51000);
  assert.equal(s.pots[0].goal, null);
  assert.equal(s.items[0].cat, null);
  assert.equal('cat' in s.items[1], false);
  assert.deepEqual(s.settings, { limit: null, catMemory: {} });
  assert.equal(JSON.stringify(v1), V1, 'input not changed');
});

test('importBackup accepts v1 and v2 files', () => {
  const s = importBackup(V1);
  assert.equal(s.version, 2);
  assert.deepEqual(importBackup(exportBackup(s)), s);
  const bad = { ...s, items: [{ ...s.items[0], cat: 5 }] };
  assert.throws(() => importBackup(JSON.stringify(bad)), /Not a valid backup/);
  const badGoal = { ...s, pots: [{ ...s.pots[0], goal: 'x' }, s.pots[1]] };
  assert.throws(() => importBackup(JSON.stringify(badGoal)), /Not a valid backup/);
});

test('categoryFor falls back to Other by direction', () => {
  assert.equal(categoryFor({ amount: -1, cat: 'food' }).name, 'Food & drink');
  assert.equal(categoryFor({ amount: -1, cat: null }).id, 'other');
  assert.equal(categoryFor({ amount: 1, cat: null }).id, 'other-in');
  assert.equal(categoryFor({ amount: 1, cat: 'nope' }).id, 'other-in');
  assert.equal(CATEGORIES.out.length, 9);
  assert.equal(CATEGORIES.in.length, 4);
});

test('pot goals', () => {
  let { s, sp } = setup();
  assert.equal(s.pots[0].goal, null);
  s = setPotGoal(s, sp, 30000);
  assert.equal(s.pots[0].goal, 30000);
  s = addPot(s, 'Holiday', 3000, 30000);
  assert.equal(s.pots[2].goal, 30000);
});

test('category memory by note and direction', () => {
  let { s, sp } = setup();
  s = addEntry(s, { date: '2026-12-08', amount: -400, note: '  Bakery ', potId: sp, cat: 'food' });
  assert.equal(s.items[0].cat, 'food');
  assert.equal(rememberedCat(s, 'bakery', 'out'), 'food');
  assert.equal(rememberedCat(s, 'BAKERY', 'out'), 'food');
  assert.equal(rememberedCat(s, 'bakery', 'in'), null);
  assert.equal(rememberedCat(s, 'cinema', 'out'), null);
  s = updateItem(s, s.items[0].id, { cat: 'groceries' });
  assert.equal(rememberedCat(s, 'bakery', 'out'), 'groceries');
  s = addEntry(s, { date: '2026-12-08', amount: -100, note: '', potId: sp, cat: 'food' });
  assert.deepEqual(Object.keys(s.settings.catMemory), ['bakery']);
});

test('setLimit', () => {
  let s = setLimit(emptyState(), 15000);
  assert.equal(s.settings.limit, 15000);
  s = setLimit(s, null);
  assert.equal(s.settings.limit, null);
});

test('insights by category with last month', () => {
  let { s, sp, sv } = setup();
  const e = (date, amount, cat, note = '') => { s = addEntry(s, { date, amount, note, potId: sp, cat }); };
  e('2026-11-03', -1000, 'food'); e('2026-11-04', -500, 'transport'); e('2026-11-05', 3000, 'work');
  e('2026-12-01', -2800, 'food'); e('2026-12-02', -200, 'transport'); e('2026-12-03', -1000, null);
  e('2026-12-04', 2000, 'gifts-in');
  s = addMove(s, { date: '2026-12-05', amount: 5000, from: sp, to: sv });
  const r = insights(s, '2026-12');
  assert.equal(r.out, 4000);
  assert.equal(r.prevOut, 1500);
  assert.equal(r.in, 2000);
  assert.equal(r.prevIn, 3000);
  assert.deepEqual(r.cats.map(c => [c.cat, c.amount, c.prev]), [['food', 2800, 1000], ['other', 1000, 0], ['transport', 200, 500]]);
  assert.equal(r.cats[0].share, 0.7);
  assert.deepEqual(r.biggest, { cat: 'food', diff: 1800 });
  const jan = insights(s, '2026-11');
  assert.equal(jan.biggest, null, 'nothing to compare with');
  assert.deepEqual(insights(s, '2027-01').cats, []);
});

test('quickPicks: repeated entries, last 60 days, most used first', () => {
  let { s, sp, sv } = setup();
  const e = (date, amount, note, cat = 'food', pot = sp) => { s = addEntry(s, { date, amount, note, potId: pot, cat }); };
  e('2026-12-01', -400, 'Bakery'); e('2026-12-03', -400, 'bakery'); e('2026-12-05', -400, 'Bakery');
  e('2026-12-02', -160, 'Bus ticket', 'transport'); e('2026-12-06', -160, 'Bus ticket', 'transport');
  e('2026-12-04', -200, 'Coffee'); e('2026-12-07', -200, 'Coffee');
  e('2026-12-07', -900, 'Cinema', 'goingout');
  e('2026-09-01', -50, 'Gum'); e('2026-09-02', -50, 'Gum');
  e('2026-12-07', -300, ''); e('2026-12-07', -300, '');
  const picks = quickPicks(s, '2026-12-08');
  assert.deepEqual(picks.map(p => [p.note, p.amount, p.count]), [['Bakery', -400, 3], ['Coffee', -200, 2], ['Bus ticket', -160, 2]]);
  assert.equal(picks[0].potId, sp);
  assert.equal(picks[0].cat, 'food');
  assert.equal(quickPicks(s, '2026-12-08', 1).length, 1);
});

test('allowance', () => {
  let { s, sp } = setup();
  assert.equal(allowance(s, '2026-12-09'), null);
  s = setLimit(s, 15000);
  s = addEntry(s, { date: '2026-12-02', amount: -9640, note: '', potId: sp });
  s = addEntry(s, { date: '2026-12-03', amount: 5000, note: '', potId: sp });
  s = addEntry(s, { date: '2026-11-30', amount: -9999, note: '', potId: sp });
  assert.deepEqual(allowance(s, '2026-12-09'), { limit: 15000, spent: 9640, left: 5360, perDay: 233, daysLeft: 23, over: false });
  assert.equal(allowance(s, '2026-12-31').daysLeft, 1);
  assert.equal(allowance(s, '2026-12-31').perDay, 5360);
  s = addEntry(s, { date: '2026-12-10', amount: -6600, note: '', potId: sp });
  assert.deepEqual(allowance(s, '2026-12-10'), { limit: 15000, spent: 16240, left: -1240, perDay: 0, daysLeft: 22, over: true });
  assert.equal(allowance(s, '2027-02-28').daysLeft, 1);
});
