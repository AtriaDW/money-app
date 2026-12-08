import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, parseAmount, formatMoney, addPot, renamePot, archivePot,
  addEntry, addMove, updateItem, deleteItem, potBalance, totalBalance,
  monthTotals, itemsForMonth, exportBackup, importBackup,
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
  assert.equal(formatMoney(-400, { sign: true }), '-€4.00');
  assert.equal(formatMoney(2000, { sign: true }), '+€20.00');
  assert.equal(formatMoney(-400), '-€4.00');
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
