// Pure money logic. Every function returns a new state and never changes its input.
// Money is always integer cents.

const newId = () => crypto.randomUUID();

export const CATEGORIES = {
  out: [
    { id: 'food', name: 'Food & drink', icon: 'food' },
    { id: 'groceries', name: 'Groceries', icon: 'basket' },
    { id: 'transport', name: 'Transport', icon: 'bus' },
    { id: 'goingout', name: 'Going out', icon: 'ticket' },
    { id: 'shopping', name: 'Shopping', icon: 'bag' },
    { id: 'bills', name: 'Bills & phone', icon: 'phone' },
    { id: 'gifts', name: 'Gifts', icon: 'gift' },
    { id: 'health', name: 'Health', icon: 'heart' },
    { id: 'other', name: 'Other', icon: 'dots' },
  ],
  in: [
    { id: 'work', name: 'Work', icon: 'briefcase' },
    { id: 'gifts-in', name: 'Gifts', icon: 'gift' },
    { id: 'sold', name: 'Sold something', icon: 'tag' },
    { id: 'other-in', name: 'Other', icon: 'dots' },
  ],
};
const ALL_CATS = [...CATEGORIES.out, ...CATEGORIES.in];
export const categoryById = id => ALL_CATS.find(c => c.id === id);

// The category an entry shows under: its own, or Other for its direction.
export function categoryFor(item) {
  const list = item.amount > 0 ? CATEGORIES.in : CATEGORIES.out;
  return list.find(c => c.id === item.cat) ?? list[list.length - 1];
}

export function emptyState() {
  return { version: 2, pots: [], items: [], settings: { limit: null, catMemory: {} } };
}

// Upgrade any saved state (v1 or v2) to v2 without changing balances.
export function migrate(data) {
  return {
    version: 2,
    pots: data.pots.map(p => ({ ...p, goal: p.goal ?? null })),
    items: data.items.map(i => (i.type === 'entry' ? { ...i, cat: i.cat ?? null } : { ...i })),
    settings: {
      limit: data.settings?.limit ?? null,
      catMemory: { ...(data.settings?.catMemory ?? {}) },
    },
  };
}

const memoryKey = note => String(note ?? '').trim().toLowerCase();

function remember(s, note, cat) {
  const key = memoryKey(note);
  if (!key || !cat) return s;
  return { ...s, settings: { ...s.settings, catMemory: { ...s.settings.catMemory, [key]: cat } } };
}

export function rememberedCat(s, note, dir) {
  const id = s.settings.catMemory[memoryKey(note)];
  return CATEGORIES[dir].some(c => c.id === id) ? id : null;
}

export function setLimit(s, cents) {
  return { ...s, settings: { ...s.settings, limit: cents } };
}

export function setPotGoal(s, id, goal) {
  return { ...s, pots: s.pots.map(p => (p.id === id ? { ...p, goal } : p)) };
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
  if (cents < 0) return `−${body}`;
  return sign && cents > 0 ? `+${body}` : body;
}

export function addPot(s, name, startCents, goal = null) {
  const pot = { id: newId(), name: name.trim(), start: startCents, archived: false, goal };
  return { ...s, pots: [...s.pots, pot] };
}

export function renamePot(s, id, name) {
  return { ...s, pots: s.pots.map(p => (p.id === id ? { ...p, name: name.trim() } : p)) };
}

export function archivePot(s, id) {
  if (potBalance(s, id) !== 0) throw new Error('Pot still has money');
  return { ...s, pots: s.pots.map(p => (p.id === id ? { ...p, archived: true } : p)) };
}

export function addEntry(s, { date, amount, note, potId, cat = null }) {
  if (!Number.isInteger(amount) || amount === 0) throw new Error('Amount must not be zero');
  const item = { id: newId(), date, type: 'entry', amount, note: (note ?? '').trim(), potId, cat };
  return remember({ ...s, items: [...s.items, item] }, item.note, cat);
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
  const next = { ...s, items };
  return changed?.type === 'entry' ? remember(next, changed.note, changed.cat) : next;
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

// ---------- dates (all YYYY-MM-DD strings, worked out in UTC so DST can't shift them) ----------
const toUTC = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
const fromUTC = t => new Date(t).toISOString().slice(0, 10);
export function prevMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return fromUTC(Date.UTC(y, m - 2, 1)).slice(0, 7);
}

export function insights(s, month) {
  const last = prevMonth(month);
  const byCat = (m) => {
    const map = new Map();
    for (const i of s.items) {
      if (i.type !== 'entry' || i.amount >= 0 || !i.date.startsWith(m)) continue;
      const id = categoryFor(i).id;
      map.set(id, (map.get(id) ?? 0) - i.amount);
    }
    return map;
  };
  const now = byCat(month), before = byCat(last);
  const t = monthTotals(s, month), p = monthTotals(s, last);
  const cats = [...now]
    .map(([cat, amount]) => ({ cat, amount, share: t.out ? amount / t.out : 0, prev: before.get(cat) ?? 0 }))
    .sort((a, b) => b.amount - a.amount);
  let biggest = null;
  if (p.out > 0) {
    for (const c of cats) {
      const diff = c.amount - c.prev;
      if (diff !== 0 && (!biggest || Math.abs(diff) > Math.abs(biggest.diff))) biggest = { cat: c.cat, diff };
    }
  }
  return { out: t.out, prevOut: p.out, in: t.in, prevIn: p.in, cats, biggest };
}

// Entries he repeats: same note, amount, category and pot at least twice in the last 60 days.
export function quickPicks(s, today, n = 3) {
  const from = fromUTC(toUTC(today) - 60 * 86400000);
  const live = new Set(s.pots.filter(p => !p.archived).map(p => p.id));
  const groups = new Map();
  for (const i of s.items) {
    if (i.type !== 'entry' || !i.note || i.date < from || i.date > today || !live.has(i.potId)) continue;
    const key = [i.note.toLowerCase(), i.amount, i.cat ?? '', i.potId].join('|');
    const g = groups.get(key);
    if (!g) groups.set(key, { note: i.note, amount: i.amount, cat: i.cat ?? null, potId: i.potId, count: 1, last: i.date });
    else { g.count++; if (i.date >= g.last) { g.last = i.date; g.note = i.note; } }
  }
  return [...groups.values()]
    .filter(g => g.count >= 2)
    .sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
    .slice(0, n)
    .map(({ last, ...g }) => g);
}

export function allowance(s, today) {
  const limit = s.settings.limit;
  if (limit == null) return null;
  const [y, m, d] = today.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysLeft = daysInMonth - d + 1;
  const spent = monthTotals(s, today.slice(0, 7)).out;
  const left = limit - spent;
  return { limit, spent, left, perDay: Math.floor(Math.max(left, 0) / daysLeft), daysLeft, over: left < 0 };
}

export function exportBackup(s) {
  return JSON.stringify(s);
}

const isStr = v => typeof v === 'string';
const isInt = v => Number.isInteger(v);
const isDate = v => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isIntOrNull = v => v === null || v === undefined || isInt(v);
const isStrOrNull = v => v === null || v === undefined || isStr(v);

export function importBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Not a valid backup');
  }
  const ok =
    data && (data.version === 1 || data.version === 2) && Array.isArray(data.pots) && Array.isArray(data.items) &&
    (data.settings === undefined || (data.settings && isIntOrNull(data.settings.limit) &&
      (data.settings.catMemory === undefined || (typeof data.settings.catMemory === 'object' && data.settings.catMemory !== null)))) &&
    data.pots.every(p => p && isStr(p.id) && isStr(p.name) && isInt(p.start) && typeof p.archived === 'boolean' && isIntOrNull(p.goal)) &&
    data.items.every(i => {
      if (!i || !isStr(i.id) || !isDate(i.date) || !isInt(i.amount) || !isStr(i.note)) return false;
      if (i.type === 'entry') return isStr(i.potId) && isStrOrNull(i.cat);
      if (i.type === 'move') return isStr(i.from) && isStr(i.to) && i.amount > 0;
      return false;
    });
  if (!ok) throw new Error('Not a valid backup');
  return migrate(data);
}
