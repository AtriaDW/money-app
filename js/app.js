import {
  emptyState, parseAmount, formatMoney, addPot, renamePot, archivePot,
  addEntry, addMove, updateItem, deleteItem, potBalance, totalBalance,
  monthTotals, itemsForMonth, exportBackup, importBackup,
} from './store.js';

const KEY = 'money-app-state-v1';
const $ = id => document.getElementById(id);

// ---------- helpers ----------
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const thisMonth = () => today().slice(0, 7);
const shiftMonth = (m, by) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + by, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthLabel = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plain = cents => (Math.abs(cents) / 100).toFixed(2);

function dayLabel(date) {
  if (date === today()) return 'Today';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (date === `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`) return 'Yesterday';
  const [yy, mm, dd] = date.split('-').map(Number);
  return new Date(yy, mm - 1, dd).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Amount box + in/out toggle -> signed cents. A typed sign wins over the toggle.
function signedAmount(raw, sign) {
  const t = String(raw).replace(/[\s€]/g, '');
  if (/^[+\-−]/.test(t)) return parseAmount(t);
  const v = parseAmount(t);
  if (v === null) return null;
  return sign === 'in' ? -v : v;
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}

// ---------- state ----------
let state = load();
let viewMonth = thisMonth();
let addSign = 'out';

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  try { return importBackup(raw); } catch { return null; }
}

function commit(next) {
  state = next;
  localStorage.setItem(KEY, exportBackup(state));
  render();
}

const livePots = () => state.pots.filter(p => !p.archived);
const potName = id => state.pots.find(p => p.id === id)?.name ?? '?';
function defaultPotId() {
  const live = livePots();
  return (live.find(p => p.name.toLowerCase() === 'spending') ?? live[0])?.id;
}
function potOptions(selected, includeId) {
  return state.pots
    .filter(p => !p.archived || p.id === includeId)
    .map(p => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)}${p.archived ? ' (closed)' : ''}</option>`)
    .join('');
}

// ---------- setup screen ----------
function setupRow(name = '', amount = '') {
  const div = document.createElement('div');
  div.className = 'setup-row';
  div.innerHTML = `<input placeholder="Pot name" value="${esc(name)}" aria-label="Pot name">
    <input placeholder="€ amount" inputmode="decimal" value="${esc(amount)}" aria-label="Starting amount">`;
  $('setup-rows').append(div);
}

function showSetup() {
  $('setup').hidden = false;
  $('main').hidden = true;
  $('setup-rows').innerHTML = '';
  setupRow('Spending');
  setupRow('Savings');
}

$('setup-add').onclick = () => setupRow();
$('setup-start').onclick = () => {
  let s = emptyState();
  for (const row of $('setup-rows').children) {
    const [nameEl, amtEl] = row.querySelectorAll('input');
    const name = nameEl.value.trim();
    if (!name) continue;
    const raw = amtEl.value.trim();
    const start = raw === '' ? 0 : signedAmount(raw, 'in');
    if (start === null && raw.replace(/[\s€]/g, '') !== '0') { amtEl.focus(); toast(`Check the amount for ${name}`); return; }
    s = addPot(s, name, start ?? 0);
  }
  if (!s.pots.length) { toast('Add at least one pot'); return; }
  $('setup').hidden = true;
  $('main').hidden = false;
  commit(s);
};

// ---------- main screen ----------
function render() {
  if (!state) return showSetup();
  $('setup').hidden = true;
  $('main').hidden = false;

  $('total').textContent = formatMoney(totalBalance(state));
  $('pots').innerHTML = livePots().map(p => {
    const b = potBalance(state, p.id);
    return `<div class="pot ${b < 0 ? 'neg' : ''}"><div class="pot-name">${esc(p.name)}</div><div class="pot-bal">${formatMoney(b)}</div></div>`;
  }).join('');

  const sel = $('add-pot');
  const keep = sel.value && livePots().some(p => p.id === sel.value) ? sel.value : defaultPotId();
  sel.innerHTML = potOptions(keep);

  $('month-name').textContent = monthLabel(viewMonth);
  const t = monthTotals(state, viewMonth);
  $('month-in').textContent = `in ${formatMoney(t.in, { sign: true })}`;
  $('month-out').textContent = `· out ${formatMoney(-t.out)}`;
  $('next-month').disabled = viewMonth >= thisMonth();

  const items = itemsForMonth(state, viewMonth);
  $('list').innerHTML = items.length
    ? items.map(i => i.type === 'move'
      ? `<li class="move" data-id="${i.id}"><span class="when">${dayLabel(i.date)}</span>
          <span class="what"><div class="note">${esc(potName(i.from))} → ${esc(potName(i.to))}</div><div class="pot-tag">move</div></span>
          <span class="amt">${formatMoney(i.amount)}</span></li>`
      : `<li data-id="${i.id}"><span class="when">${dayLabel(i.date)}</span>
          <span class="what"><div class="note">${esc(i.note || (i.amount > 0 ? 'Money in' : 'Spent'))}</div><div class="pot-tag">${esc(potName(i.potId))}</div></span>
          <span class="amt ${i.amount > 0 ? 'in' : 'out'}">${formatMoney(i.amount, { sign: true })}</span></li>`).join('')
    : `<li class="empty">Nothing yet this month</li>`;

  updateAddButton();
}

function setAddSign(sign) {
  addSign = sign;
  for (const b of document.querySelectorAll('#add-form .sign-toggle button')) b.classList.toggle('on', b.dataset.sign === sign);
}

function updateAddButton() {
  const raw = $('add-amount').value;
  const typed = raw.replace(/[\s€]/g, '');
  if (typed.startsWith('+')) setAddSign('in');
  else if (/^[-−]/.test(typed)) setAddSign('out');
  const v = signedAmount(raw, addSign);
  $('add-btn').disabled = v === null;
  $('add-btn').textContent = v === null ? 'Add' : `Add ${formatMoney(v, { sign: true })}`;
}

document.querySelectorAll('#add-form .sign-toggle button').forEach(b => {
  b.onclick = () => {
    // If the box holds a typed sign, drop it so the toggle takes over.
    $('add-amount').value = $('add-amount').value.replace(/^[\s€]*[+\-−]/, '');
    setAddSign(b.dataset.sign);
    updateAddButton();
  };
});
$('add-amount').addEventListener('input', updateAddButton);

$('add-form').onsubmit = e => {
  e.preventDefault();
  const amount = signedAmount($('add-amount').value, addSign);
  if (amount === null) return;
  commit(addEntry(state, { date: today(), amount, note: $('add-note').value, potId: $('add-pot').value }));
  viewMonth = thisMonth();
  $('add-amount').value = '';
  $('add-note').value = '';
  $('add-pot').value = defaultPotId();
  setAddSign('out');
  render();
  toast(`Added ${formatMoney(amount, { sign: true })}`);
};

$('prev-month').onclick = () => { viewMonth = shiftMonth(viewMonth, -1); render(); };
$('next-month').onclick = () => { viewMonth = shiftMonth(viewMonth, 1); render(); };

// ---------- sheets ----------
const sheet = $('sheet');
const body = $('sheet-body');

function openSheet(html, wire) {
  body.innerHTML = html;
  sheet.showModal();
  wire?.();
}
const closeSheet = () => sheet.close();
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
const err = msg => { const el = body.querySelector('.err'); if (el) el.textContent = msg; };
const val = name => body.querySelector(`[name="${name}"]`)?.value ?? '';
const on = (action, fn) => { const el = body.querySelector(`[data-action="${action}"]`); if (el) el.onclick = fn; };

// Move money
function moveSheet(item) {
  const live = livePots();
  const from = item?.from ?? defaultPotId();
  const to = item?.to ?? (live.find(p => p.id !== from) ?? live[0])?.id;
  openSheet(`
    <h2>${item ? 'Edit move' : 'Move money'}</h2>
    <label>From <select name="from">${potOptions(from, item?.from)}</select></label>
    <label>To <select name="to">${potOptions(to, item?.to)}</select></label>
    <label>Amount <input name="amount" inputmode="decimal" placeholder="0.00" value="${item ? plain(item.amount) : ''}"></label>
    <label>Date <input name="date" type="date" value="${item?.date ?? today()}"></label>
    <p class="err"></p>
    <div class="actions">
      ${item ? '<button type="button" class="danger" data-action="delete">Delete</button>' : '<button type="button" class="secondary" data-action="cancel">Cancel</button>'}
      <button type="button" class="primary" data-action="save">${item ? 'Save' : 'Move'}</button>
    </div>`, () => {
    on('cancel', closeSheet);
    on('delete', () => { if (confirm('Delete this move?')) { commit(deleteItem(state, item.id)); closeSheet(); } });
    on('save', () => {
      const amount = signedAmount(val('amount'), 'in');
      if (amount === null || amount <= 0) return err('Type an amount above zero');
      if (val('from') === val('to')) return err('Pick two different pots');
      if (!val('date')) return err('Pick a date');
      const data = { date: val('date'), amount, from: val('from'), to: val('to') };
      commit(item ? updateItem(state, item.id, data) : addMove(state, data));
      closeSheet();
      toast(item ? 'Saved' : `Moved ${formatMoney(amount)}`);
    });
  });
}

// Edit an entry
function entrySheet(item) {
  let sign = item.amount > 0 ? 'in' : 'out';
  openSheet(`
    <h2>Edit</h2>
    <div class="sign-toggle" role="group">
      <button type="button" data-sign="out" class="${sign === 'out' ? 'on' : ''}">− Out</button>
      <button type="button" data-sign="in" class="${sign === 'in' ? 'on' : ''}">+ In</button>
    </div>
    <label>Amount <input name="amount" inputmode="decimal" value="${plain(item.amount)}"></label>
    <label>What for <input name="note" value="${esc(item.note)}"></label>
    <label>Pot <select name="pot">${potOptions(item.potId, item.potId)}</select></label>
    <label>Date <input name="date" type="date" value="${item.date}"></label>
    <p class="err"></p>
    <div class="actions">
      <button type="button" class="danger" data-action="delete">Delete</button>
      <button type="button" class="primary" data-action="save">Save</button>
    </div>`, () => {
    body.querySelectorAll('.sign-toggle button').forEach(b => {
      b.onclick = () => { sign = b.dataset.sign; body.querySelectorAll('.sign-toggle button').forEach(x => x.classList.toggle('on', x === b)); };
    });
    on('delete', () => { if (confirm('Delete this entry?')) { commit(deleteItem(state, item.id)); closeSheet(); toast('Deleted'); } });
    on('save', () => {
      const amount = signedAmount(val('amount'), sign);
      if (amount === null) return err('Type an amount above zero');
      if (!val('date')) return err('Pick a date');
      commit(updateItem(state, item.id, { amount, note: val('note').trim(), potId: val('pot'), date: val('date') }));
      closeSheet();
      toast('Saved');
    });
  });
}

// Pots
function potsSheet() {
  openSheet(`
    <h2>Pots</h2>
    ${livePots().map(p => `
      <div class="pot-edit" data-pot="${p.id}">
        <input value="${esc(p.name)}" aria-label="Pot name">
        <span class="bal">${formatMoney(potBalance(state, p.id))}</span>
        <button type="button" class="danger" data-close="${p.id}" aria-label="Remove pot">✕</button>
      </div>`).join('')}
    <h2 style="margin-top:8px">New pot</h2>
    <div class="row"><input name="newname" placeholder="Name (Holiday…)"><input name="newstart" inputmode="decimal" placeholder="€ in it now"></div>
    <p class="err"></p>
    <div class="actions">
      <button type="button" class="secondary" data-action="cancel">Cancel</button>
      <button type="button" class="primary" data-action="save">Save</button>
    </div>`, () => {
    on('cancel', closeSheet);
    body.querySelectorAll('[data-close]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.close;
        if (livePots().length === 1) return err('You need at least one pot');
        try {
          const next = archivePot(state, id);
          if (!confirm(`Remove the pot "${potName(id)}"? Its old entries stay in the list.`)) return;
          commit(next);
          potsSheet();
        } catch {
          err(`"${potName(id)}" still has ${formatMoney(potBalance(state, id))}. Move it to another pot first.`);
        }
      };
    });
    on('save', () => {
      let s = state;
      for (const row of body.querySelectorAll('[data-pot]')) {
        const name = row.querySelector('input').value.trim();
        if (!name) return err('A pot needs a name');
        if (name !== potName(row.dataset.pot)) s = renamePot(s, row.dataset.pot, name);
      }
      const newName = val('newname').trim();
      if (newName) {
        const raw = val('newstart').trim();
        const start = raw === '' ? 0 : signedAmount(raw, 'in');
        if (start === null && raw.replace(/[\s€]/g, '') !== '0') return err('Check the amount for the new pot');
        s = addPot(s, newName, start ?? 0);
      }
      commit(s);
      closeSheet();
      toast('Pots saved');
    });
  });
}

// Menu
function menuSheet() {
  openSheet(`
    <h2>Menu</h2>
    <button type="button" class="menu-btn" data-action="pots">Pots: add, rename, remove</button>
    <button type="button" class="menu-btn" data-action="backup">Save backup</button>
    <button type="button" class="menu-btn" data-action="restore">Restore backup</button>
    <p class="hint">Save a backup now and then and keep the file somewhere safe (Google Drive, email to yourself). If you lose your phone, Restore brings everything back.</p>
    <div class="actions"><button type="button" class="secondary" data-action="cancel">Close</button></div>`, () => {
    on('cancel', closeSheet);
    on('pots', potsSheet);
    on('backup', () => {
      const blob = new Blob([exportBackup(state)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `money-backup-${today()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      closeSheet();
      toast('Backup saved');
    });
    on('restore', () => { closeSheet(); $('restore-file').click(); });
  });
}

$('restore-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let next;
  try { next = importBackup(await file.text()); } catch { return toast("That file isn't a money app backup"); }
  if (!confirm('Replace all data on this phone with this backup?')) return;
  viewMonth = thisMonth();
  commit(next);
  toast('Backup restored');
};

$('open-menu').onclick = menuSheet;
$('open-move').onclick = () => {
  if (livePots().length < 2) return toast('Make a second pot first (Menu → Pots)');
  moveSheet();
};
$('list').onclick = e => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  const item = state.items.find(i => i.id === li.dataset.id);
  if (item) (item.type === 'move' ? moveSheet : entrySheet)(item);
};

// ---------- start ----------
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
render();
