// Pure money logic. Every function returns a new state and never changes its input.
// Money is always integer cents.

const newId = () => crypto.randomUUID();

export function emptyState() {
  return { version: 1, pots: [], items: [] };
}

// "-4" -> -400, "+20" -> 2000, "4" -> -400 (no sign means spending), "3,50" -> -350
export function parseAmount(text) {
  const t = String(text ?? '').replace(/[\s€]/g, '').replace(/−/g, '-');
  const m = /^([+-])?(\d+)(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  if (cents === 0) return null;
  return m[1] === '+' ? cents : -cents;
}

export function formatMoney(cents, { sign = false } = {}) {
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = `€${euros}.${String(abs % 100).padStart(2, '0')}`;
  if (cents < 0) return `-${body}`;
  return sign && cents > 0 ? `+${body}` : body;
}

export function addPot(s, name, startCents) {
  const pot = { id: newId(), name: name.trim(), start: startCents, archived: false };
  return { ...s, pots: [...s.pots, pot] };
}

export function renamePot(s, id, name) {
  return { ...s, pots: s.pots.map(p => (p.id === id ? { ...p, name: name.trim() } : p)) };
}

export function archivePot(s, id) {
  if (potBalance(s, id) !== 0) throw new Error('Pot still has money');
  return { ...s, pots: s.pots.map(p => (p.id === id ? { ...p, archived: true } : p)) };
}

export function addEntry(s, { date, amount, note, potId }) {
  if (!Number.isInteger(amount) || amount === 0) throw new Error('Amount must not be zero');
  const item = { id: newId(), date, type: 'entry', amount, note: (note ?? '').trim(), potId };
  return { ...s, items: [...s.items, item] };
}

export function addMove(s, { date, amount, from, to }) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Amount must be more than zero');
  if (from === to) throw new Error('Pick two different pots');
  const item = { id: newId(), date, type: 'move', amount, from, to, note: '' };
  return { ...s, items: [...s.items, item] };
}

export function updateItem(s, id, changes) {
  const items = s.items.map(i => (i.id === id ? { ...i, ...changes, id } : i));
  const changed = items.find(i => i.id === id);
  if (changed?.type === 'move' && (changed.from === changed.to || changed.amount <= 0)) {
    throw new Error('Pick two different pots and an amount above zero');
  }
  if (changed?.type === 'entry' && changed.amount === 0) throw new Error('Amount must not be zero');
  return { ...s, items };
}

export function deleteItem(s, id) {
  return { ...s, items: s.items.filter(i => i.id !== id) };
}

export function potBalance(s, potId) {
  const pot = s.pots.find(p => p.id === potId);
  let total = pot ? pot.start : 0;
  for (const i of s.items) {
    if (i.type === 'entry' && i.potId === potId) total += i.amount;
    if (i.type === 'move' && i.from === potId) total -= i.amount;
    if (i.type === 'move' && i.to === potId) total += i.amount;
  }
  return total;
}

export function totalBalance(s) {
  return s.pots.filter(p => !p.archived).reduce((sum, p) => sum + potBalance(s, p.id), 0);
}

export function monthTotals(s, month) {
  const out = { in: 0, out: 0 };
  for (const i of s.items) {
    if (i.type !== 'entry' || !i.date.startsWith(month)) continue;
    if (i.amount > 0) out.in += i.amount;
    else out.out -= i.amount;
  }
  return out;
}

export function itemsForMonth(s, month) {
  return s.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.date.startsWith(month))
    .sort((a, b) => (a.item.date === b.item.date ? b.index - a.index : a.item.date < b.item.date ? 1 : -1))
    .map(({ item }) => item);
}

export function exportBackup(s) {
  return JSON.stringify(s);
}

const isStr = v => typeof v === 'string';
const isInt = v => Number.isInteger(v);
const isDate = v => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function importBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Not a valid backup');
  }
  const ok =
    data && data.version === 1 && Array.isArray(data.pots) && Array.isArray(data.items) &&
    data.pots.every(p => p && isStr(p.id) && isStr(p.name) && isInt(p.start) && typeof p.archived === 'boolean') &&
    data.items.every(i => {
      if (!i || !isStr(i.id) || !isDate(i.date) || !isInt(i.amount) || !isStr(i.note)) return false;
      if (i.type === 'entry') return isStr(i.potId);
      if (i.type === 'move') return isStr(i.from) && isStr(i.to) && i.amount > 0;
      return false;
    });
  if (!ok) throw new Error('Not a valid backup');
  return data;
}
