import * as S from './store.js';
import { icon } from './icons.js';

const KEY = 'money-app-state-v1';
const BACKUP_KEY = 'money-app-last-backup';
const HIDE_KEY = 'money-app-reminder-hidden-until';
const $ = id => document.getElementById(id);

// ---------- dates ----------
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoOf(new Date());
const thisMonth = () => today().slice(0, 7);
const toDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const addDays = (iso, n) => { const d = toDate(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const daysBetween = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => i === 1 ? v - 1 : +v)) - Date.UTC(...a.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 86400000);
const shiftMonth = (m, by) => { const d = toDate(m + '-01'); d.setMonth(d.getMonth() + by); return isoOf(d).slice(0, 7); };
const monthName = (m, alwaysYear = false) => {
  const d = toDate(m + '-01');
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', alwaysYear || !sameYear ? { month: 'long', year: 'numeric' } : { month: 'long' });
};
const shortMonth = m => toDate(m + '-01').toLocaleDateString('en-GB', { month: 'short' });
const longDate = iso => toDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function dayLabel(iso) {
  if (iso === today()) return 'Today';
  if (iso === addDays(today(), -1)) return 'Yesterday';
  return toDate(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

// ---------- text ----------
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c, sign = false) => S.formatMoney(c, { sign });
// "€745.50" -> €745<span class="cents">.50</span>
const moneyHTML = (c, sign = false) => money(c, sign).replace(/(\.\d\d)$/, '<span class="cents">$1</span>');
const plain = c => (Math.abs(c) / 100).toFixed(2);
// Unsigned amount typed in a box -> positive cents, or null.
const positiveCents = raw => { const v = S.parseAmount(String(raw).replace(/^[\s€]*[+\-−]/, '')); return v === null ? null : Math.abs(v); };

// ---------- state ----------
let state = load();
let screen = 'home';
let viewMonth = thisMonth();
let insightsMonth = thisMonth();
let focusCat = null;
let drawRing = false;
let freshId = null;
let picks = [];

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  try { return S.importBackup(raw); } catch { return null; }
}
function commit(next) {
  state = next;
  localStorage.setItem(KEY, S.exportBackup(state));
  render();
}

const livePots = () => state.pots.filter(p => !p.archived);
const potById = id => state.pots.find(p => p.id === id);
const potName = id => potById(id)?.name ?? 'Unknown pot';
const tone = id => Math.max(0, state.pots.findIndex(p => p.id === id)) % 5;
function defaultPotId() {
  const live = livePots();
  return (live.find(p => p.name.toLowerCase() === 'spending') ?? live[0])?.id;
}

// ---------- toast with undo ----------
let toastTimer;
function toast(msg, undoTo) {
  $('toast-msg').textContent = msg;
  const undo = $('toast-undo');
  undo.hidden = !undoTo;
  undo.onclick = undoTo ? () => { commit(undoTo); toast('Undone'); } : null;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), undoTo ? 5000 : 2200);
}

// ---------- setup ----------
function setupRow(name = '', amount = '') {
  const div = document.createElement('div');
  div.className = 'setup-row';
  div.innerHTML = `<input class="field" placeholder="Pot name" value="${esc(name)}" aria-label="Pot name">
    <input class="field" placeholder="€0.00" inputmode="decimal" value="${esc(amount)}" aria-label="Money in it now">`;
  $('setup-rows').append(div);
}
function showSetup() {
  $('setup').hidden = false;
  $('screens').hidden = true;
  $('nav').hidden = true;
  if (!$('setup-rows').children.length) { setupRow('Spending'); setupRow('Savings'); }
}
$('setup-add').onclick = () => { setupRow(); $('setup-rows').lastElementChild.querySelector('input').focus(); };
$('setup-start').onclick = () => {
  let s = S.emptyState();
  for (const row of $('setup-rows').children) {
    const [nameEl, amtEl] = row.querySelectorAll('input');
    const name = nameEl.value.trim();
    if (!name) continue;
    const raw = amtEl.value.trim();
    const start = raw === '' || /^[\s€]*0+([.,]0+)?$/.test(raw) ? 0 : positiveCents(raw);
    if (start === null) { amtEl.focus(); return toast(`Check the amount for ${name}`); }
    s = S.addPot(s, name, start);
  }
  if (!s.pots.length) return toast('Add at least one pot');
  commit(s);
};

// ---------- render ----------
function render() {
  if (!state) return showSetup();
  $('setup').hidden = true;
  $('screens').hidden = false;
  $('nav').hidden = false;
  for (const sec of document.querySelectorAll('.screen')) sec.hidden = sec.dataset.screen !== screen;
  for (const b of document.querySelectorAll('#nav [data-go]')) {
    b.classList.toggle('on', b.dataset.go === screen);
    b.toggleAttribute('aria-current', b.dataset.go === screen);
  }
  ({ home: renderHome, insights: renderInsights, pots: renderPots, settings: renderSettings })[screen]();
}

function go(name) {
  if (name === screen) return window.scrollTo({ top: 0, behavior: 'smooth' });
  screen = name;
  if (name === 'insights') { drawRing = true; focusCat = null; }
  render();
  window.scrollTo(0, 0);
}

function potTile(p) {
  return `<span class="tile" data-tone="${tone(p.id)}">${icon(p.goal ? 'flag' : 'pots')}</span>`;
}
function goalBar(p, bal) {
  if (!p.goal) return '';
  const pct = Math.max(0, Math.min(100, Math.floor((bal / p.goal) * 100)));
  const done = bal >= p.goal;
  return `<div class="goal ${done ? 'done' : ''}"><i style="width:${pct}%"></i></div>
    <div class="goal-t ${done ? 'done' : ''}">${done ? 'Goal reached' : `${pct}% of ${money(p.goal)}`}</div>`;
}

// ----- home -----
function backupReminder() {
  const entries = state.items.filter(i => i.type === 'entry');
  if (!entries.length) return null;
  const t = today();
  const hidden = localStorage.getItem(HIDE_KEY);
  if (hidden && hidden > t) return null;
  const last = localStorage.getItem(BACKUP_KEY);
  if (last) {
    const days = daysBetween(last, t);
    return days > 30 ? `Your last one was ${days} days ago.` : null;
  }
  const first = entries.reduce((m, i) => (i.date < m ? i.date : m), entries[0].date);
  return daysBetween(first, t) >= 7 ? "You haven't saved one yet." : null;
}

function allowanceCard() {
  const a = S.allowance(state, today());
  if (!a) {
    return `<section class="card allow-empty">
      <p>Set a monthly limit to see how much you can spend each day.</p>
      <button type="button" class="btn soft small" data-action="set-limit">Set limit</button></section>`;
  }
  const pct = a.limit > 0 ? Math.min(100, (a.spent / a.limit) * 100) : 100;
  const days = a.daysLeft === 1 ? 'Last day of the month' : `${a.daysLeft} days to go`;
  return `<section class="card allow" aria-label="Spending limit">
    <div class="allow-top">
      ${a.over
        ? `<div class="allow-big over">${moneyHTML(-a.left)}<small>over your limit</small></div>`
        : `<div class="allow-big">${moneyHTML(a.perDay)}<small>a day left</small></div>`}
      <div class="allow-days">${days}</div>
    </div>
    <div class="bar ${a.over ? 'over' : ''}" role="img" aria-label="${Math.round(pct)}% of limit used"><i style="width:${pct}%"></i></div>
    <div class="allow-foot"><span>${money(a.spent)} spent of ${money(a.limit)}</span><span>${a.over ? 'Limit used up' : `${money(a.left)} left`}</span></div>
  </section>`;
}

function rowHTML(i) {
  if (i.type === 'move') {
    return `<li data-id="${i.id}" class="${i.id === freshId ? 'fresh' : ''}"><button type="button" class="tx-row" data-action="edit" data-id="${i.id}">
      <span class="tx-ic mv">${icon('move')}</span>
      <span class="tx-mid"><span class="tx-note">${esc(potName(i.from))} to ${esc(potName(i.to))}</span><span class="tx-sub">Moved between pots</span></span>
      <span class="tx-amt mv">${money(i.amount)}</span></button></li>`;
  }
  const cat = S.categoryFor(i);
  const inc = i.amount > 0;
  return `<li data-id="${i.id}" class="${i.id === freshId ? 'fresh' : ''}"><button type="button" class="tx-row" data-action="edit" data-id="${i.id}">
    <span class="tx-ic ${inc ? 'in' : 'cat'}" ${inc ? '' : `data-cat="${cat.id}"`}>${icon(cat.icon)}</span>
    <span class="tx-mid"><span class="tx-note">${esc(i.note || cat.name)}</span>
      <span class="tx-sub">${i.note && i.note.toLowerCase() !== cat.name.toLowerCase() ? `<span>${esc(cat.name)}</span>` : ''}<span class="dot-pot" data-tone="${tone(i.potId)}">${esc(potName(i.potId))}</span></span></span>
    <span class="tx-amt ${inc ? 'in' : ''}">${money(i.amount, true)}</span></button></li>`;
}

function feedHTML(items, emptyText) {
  if (!items.length) return `<div class="card feed"><p class="empty">${emptyText}</p></div>`;
  const days = [];
  for (const i of items) {
    if (days.at(-1)?.date !== i.date) days.push({ date: i.date, items: [] });
    days.at(-1).items.push(i);
  }
  return `<div class="card feed">${days.map(d => `<div class="day">${dayLabel(d.date)}</div><ul class="tx">${d.items.map(rowHTML).join('')}</ul>`).join('')}</div>`;
}

function renderHome() {
  const total = S.totalBalance(state);
  const pots = livePots();
  picks = S.quickPicks(state, today());
  const remind = backupReminder();
  const t = S.monthTotals(state, viewMonth);
  const items = S.itemsForMonth(state, viewMonth);
  const current = viewMonth === thisMonth();

  $('home').innerHTML = `
    <header class="hero">
      <div class="hero-label">Total balance</div>
      <div class="total ${total < 0 ? 'neg' : ''}">${moneyHTML(total)}</div>
    </header>
    ${allowanceCard()}
    <div class="sec-head"><h2>Pots</h2>${pots.length > 1 ? '<button type="button" class="link" data-action="move">Move money</button>' : ''}</div>
    <div class="pot-row">${pots.map(p => {
      const b = S.potBalance(state, p.id);
      return `<button type="button" class="pot-card" data-tone="${tone(p.id)}" data-action="open-pot" data-id="${p.id}">
        ${potTile(p)}<span class="pot-name">${esc(p.name)}</span><span class="pot-bal ${b < 0 ? 'neg' : ''}">${money(b)}</span>${goalBar(p, b)}</button>`;
    }).join('')}</div>
    ${picks.length ? `<div class="sec-head"><h2>Quick add</h2></div>
      <div class="quick">${picks.map((q, n) => `<button type="button" data-action="quick" data-n="${n}" aria-label="Add ${esc(q.note)} ${money(q.amount, true)}">
        <span class="q-ic" ${q.amount < 0 ? `data-cat="${S.categoryFor(q).id}"` : ''}>${icon(S.categoryFor(q).icon)}</span><b>${esc(q.note)}</b><span>${money(q.amount, true)}</span></button>`).join('')}</div>` : ''}
    ${remind ? `<div class="strip">${icon('shield')}<p><b>Save a backup</b>${remind}</p>
      <button type="button" class="btn soft small" data-action="backup">Save</button>
      <button type="button" class="icon-btn" data-action="hide-reminder" aria-label="Remind me next week">${icon('close')}</button></div>` : ''}
    <div class="sec-head"><h2>${monthName(viewMonth)}</h2>
      <div class="month-nav">
        <button type="button" class="icon-btn" data-action="month" data-by="-1" aria-label="Previous month">${icon('left')}</button>
        <button type="button" class="icon-btn" data-action="month" data-by="1" aria-label="Next month" ${current ? 'disabled' : ''}>${icon('right')}</button>
      </div></div>
    <div class="sums"><span>In<b class="${t.in ? 'in-c' : ''}">${money(t.in, true)}</b></span><span>Out<b>${money(-t.out)}</b></span></div>
    ${feedHTML(items, current ? 'Nothing here yet. Tap + to add your first one.' : `Nothing in ${monthName(viewMonth)}.`)}`;
  freshId = null;
}

// ----- insights -----
const RING_R = 80;
const RING_C = 2 * Math.PI * RING_R;
function renderInsights() {
  const m = insightsMonth;
  const prev = S.prevMonth(m);
  const r = S.insights(state, m);
  const current = m === thisMonth();
  if (focusCat && !r.cats.some(c => c.cat === focusCat)) focusCat = null;

  let body;
  if (!r.cats.length) {
    body = `<section class="card ring-card"><p class="empty">No spending in ${monthName(m)} yet.</p></section>`;
  } else {
    const gap = r.cats.length > 1 ? 3 : 0;
    let start = 0;
    const segs = r.cats.map(c => {
      const len = c.share * RING_C;
      const seg = `<circle class="seg ${c.cat === focusCat ? 'on' : ''}" data-cat="${c.cat}" cx="100" cy="100" r="${RING_R}"
        style="stroke-dasharray:${Math.max(len - gap, 0.8).toFixed(2)} ${RING_C.toFixed(2)};stroke-dashoffset:${(-start).toFixed(2)}"/>`;
      start += len;
      return seg;
    }).join('');
    const f = r.cats.find(c => c.cat === focusCat);
    const mid = f
      ? `<b>${money(f.amount)}</b><span>${esc(S.categoryById(f.cat).name)}</span>`
      : `<b>${money(r.out)}</b><span>spent in ${monthName(m)}</span>`;
    let headline = '';
    if (r.biggest) {
      const name = S.categoryById(r.biggest.cat).name;
      const more = r.biggest.diff > 0;
      headline = `<p class="headline">${icon(more ? 'up' : 'down')}<span>${money(Math.abs(r.biggest.diff))} ${more ? 'more' : 'less'} on ${esc(name)} than in ${monthName(prev)}.</span></p>`;
    }
    body = `<section class="card ring-card">
        <div class="ring-wrap ${focusCat ? 'focus' : ''} ${drawRing ? 'ring-draw' : ''}">
          <svg viewBox="0 0 200 200" role="img" aria-label="Spending by category"><circle class="track" cx="100" cy="100" r="${RING_R}"/>${segs}</svg>
          <div class="ring-mid">${mid}</div>
        </div>
        ${headline}
      </section>
      <ul class="card cat-list">${r.cats.map(c => {
        const cat = S.categoryById(c.cat);
        const diff = c.amount - c.prev;
        const chg = c.prev === 0
          ? 'New this month'
          : diff === 0 ? `Same as ${shortMonth(prev)}`
          : `<span class="chg">${icon(diff > 0 ? 'up' : 'down')}${money(Math.abs(diff))} vs ${shortMonth(prev)}</span>`;
        return `<li><button type="button" class="cat-row ${c.cat === focusCat ? 'on' : ''}" data-cat="${c.cat}" data-action="focus-cat" aria-pressed="${c.cat === focusCat}">
          <span class="tx-ic">${icon(cat.icon)}</span>
          <span class="cat-mid">
            <span class="cat-top"><span>${esc(cat.name)}</span><span>${money(c.amount)}</span></span>
            <span class="share"><i style="width:${(c.share * 100).toFixed(1)}%"></i></span>
            <span class="cat-bot"><span>${Math.round(c.share * 100)}%</span><span>${chg}</span></span>
          </span></button></li>`;
      }).join('')}</ul>`;
  }

  $('insights').innerHTML = `
    <header class="page-head"><h1>Insights</h1></header>
    <div class="switch">
      <button type="button" class="icon-btn" data-action="imonth" data-by="-1" aria-label="Previous month">${icon('left')}</button>
      <strong>${monthName(m, true)}</strong>
      <button type="button" class="icon-btn" data-action="imonth" data-by="1" aria-label="Next month" ${current ? 'disabled' : ''}>${icon('right')}</button>
    </div>
    ${body}
    <section class="card in-card">
      <div><span>Money in</span><b class="${r.in ? 'in-c' : ''}">${money(r.in, true)}</b></div>
      <div><span>${monthName(prev)}</span><b>${money(r.prevIn, true)}</b></div>
    </section>`;
  drawRing = false;
}

// ----- pots -----
function renderPots() {
  const pots = livePots();
  $('pots').innerHTML = `
    <header class="page-head"><h1>Pots</h1><p class="pot-sum">${money(S.totalBalance(state))} in ${pots.length} ${pots.length === 1 ? 'pot' : 'pots'}</p></header>
    <ul class="card pot-list">${pots.map(p => {
      const b = S.potBalance(state, p.id);
      return `<li><button type="button" class="pot-line" data-tone="${tone(p.id)}" data-action="pot" data-id="${p.id}">
        ${potTile(p)}<span class="mid"><span class="top"><span>${esc(p.name)}</span><span class="${b < 0 ? 'neg' : ''}">${money(b)}</span></span>${goalBar(p, b)}</span></button></li>`;
    }).join('')}</ul>
    <div class="pot-actions">
      <button type="button" class="btn soft" data-action="move">${icon('move')}Move money</button>
      <button type="button" class="btn primary" data-action="new-pot">${icon('plus')}New pot</button>
    </div>
    <p class="note-text">Tap a pot to rename it, give it a savings goal or remove it.</p>`;
}

// ----- settings -----
function renderSettings() {
  const limit = state.settings.limit;
  const last = localStorage.getItem(BACKUP_KEY);
  $('settings').innerHTML = `
    <header class="page-head"><h1>Settings</h1></header>
    <div class="group">
      <h2 class="group-title" id="limit-title">Monthly spending limit</h2>
      <div class="card limit-field"><span>€</span><input id="limit" inputmode="decimal" placeholder="No limit" aria-labelledby="limit-title" value="${limit == null ? '' : plain(limit)}" enterkeyhint="done"></div>
      <p class="note-text">Home shows how much you can still spend each day. Everything you spend counts, from any pot. Leave it empty to turn it off.</p>
    </div>
    <div class="group">
      <h2 class="group-title">Backup</h2>
      <div class="card">
        <button type="button" class="set-row" data-action="backup"><span class="tile">${icon('download')}</span>
          <span class="mid"><b>Save backup</b><span>${last ? `Last saved ${longDate(last)}` : 'Never saved'}</span></span></button>
        <button type="button" class="set-row" data-action="restore"><span class="tile">${icon('upload')}</span>
          <span class="mid"><b>Restore backup</b><span>Replace what's on this phone with a backup file</span></span></button>
      </div>
      <p class="note-text">Keep the backup file somewhere safe, like Google Drive or an email to yourself. If you lose your phone, Restore brings everything back.</p>
    </div>
    <p class="about">${icon('shield')}<span>Your data stays on this phone. Nothing is sent anywhere.</span></p>`;
  const input = $('limit');
  input.onchange = () => {
    const raw = input.value.trim();
    if (raw === '') {
      if (state.settings.limit !== null) { commit(S.setLimit(state, null)); toast('Limit turned off'); }
      return;
    }
    const v = positiveCents(raw);
    if (v === null) { toast('Type an amount, like 150'); input.focus(); return; }
    if (v === state.settings.limit) return;
    commit(S.setLimit(state, v));
    toast(`Limit set to ${money(v)} a month`);
  };
  input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
}

// ---------- sheets ----------
const sheet = $('sheet');
const sb = $('sheet-body');
function openSheet(html, wire) {
  sb.innerHTML = html;
  if (!sheet.open) sheet.showModal();
  sb.querySelector('[data-x="close"]')?.addEventListener('click', closeSheet);
  wire?.();
}
const closeSheet = () => sheet.close();
sheet.addEventListener('click', e => {
  if (e.target !== sheet) return;
  const r = sheet.getBoundingClientRect();
  if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) closeSheet();
});
const q = sel => sb.querySelector(sel);
const showErr = msg => { q('.err').textContent = msg; };
const head = title => `<div class="sheet-head"><h2 id="sheet-title">${title}</h2>
  <button type="button" class="icon-btn" data-x="close" aria-label="Close">${icon('close')}</button></div>`;
function sizeAmount(input) {
  const len = (input.value || input.placeholder).length;
  input.style.width = `${Math.max(len, 1) + 0.4}ch`;
}
function enterSaves(btn) {
  for (const el of sb.querySelectorAll('input:not([type=date])')) {
    el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); btn.click(); } });
  }
}
function chipGroup(el, items, selected, onPick) {
  el.innerHTML = items.map(x => `<button type="button" class="chip ${x.cls ?? ''} ${x.id === selected ? 'on' : ''}" data-id="${x.id}" ${x.tone != null ? `data-tone="${x.tone}"` : ''} aria-pressed="${x.id === selected}">${x.icon ? icon(x.icon) : ''}${esc(x.name)}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('.chip'); if (b) onPick(b.dataset.id); };
  el.querySelector('.chip.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const potChips = includeId => state.pots
  .filter(p => !p.archived || p.id === includeId)
  .map(p => ({ id: p.id, name: p.name, cls: 'pot', tone: tone(p.id) }));

// Add or edit an entry.
function entrySheet(item) {
  let dir = item ? (item.amount > 0 ? 'in' : 'out') : 'out';
  let cat = item?.cat ?? null;
  let catTouched = !!item;
  let potId = item?.potId ?? defaultPotId();

  openSheet(`${head(item ? 'Edit' : 'Add')}
    <div class="seg" role="group" aria-label="Money out or in">
      <button type="button" data-dir="out">Money out</button><button type="button" data-dir="in">Money in</button>
    </div>
    <div class="amount-box"><span class="sign"></span><span class="cur">€</span>
      <input id="f-amt" inputmode="decimal" placeholder="0.00" aria-label="Amount" autocomplete="off" value="${item ? plain(item.amount) : ''}"></div>
    <input class="field" id="f-note" placeholder="What for? Bakery, bus ticket…" aria-label="What for" autocomplete="off" value="${esc(item?.note ?? '')}">
    <span class="label" id="l-cat">Category</span><div class="chips" id="f-cats" role="group" aria-labelledby="l-cat"></div>
    <span class="label" id="l-pot">Pot</span><div class="chips" id="f-pots" role="group" aria-labelledby="l-pot"></div>
    <label class="label" for="f-date">Date</label><input class="field" type="date" id="f-date" value="${item?.date ?? today()}" max="9999-12-31">
    <p class="err" role="alert"></p>
    <div class="sheet-foot"><button type="button" class="btn primary block" id="f-save">${item ? 'Save' : 'Add'}</button>
      ${item ? '<button type="button" class="text-btn danger" id="f-del">Delete</button>' : ''}</div>`, () => {
    const amt = q('#f-amt'), note = q('#f-note'), save = q('#f-save');

    const drawCats = () => chipGroup(q('#f-cats'), S.CATEGORIES[dir], cat, id => {
      cat = cat === id ? null : id; catTouched = true; drawCats();
    });
    const drawPots = () => chipGroup(q('#f-pots'), potChips(item?.potId), potId, id => { potId = id; drawPots(); });
    const update = () => {
      for (const b of sb.querySelectorAll('[data-dir]')) {
        b.classList.toggle('on', b.dataset.dir === dir);
        b.setAttribute('aria-pressed', b.dataset.dir === dir);
      }
      q('.sign').textContent = dir === 'in' ? '+' : '−';
      q('.amount-box').classList.toggle('in', dir === 'in');
      sizeAmount(amt);
      const v = positiveCents(amt.value);
      if (item) save.disabled = v === null;
      else {
        save.disabled = v === null;
        save.textContent = v === null ? 'Add' : `Add ${money(dir === 'in' ? v : -v, true)}`;
      }
    };
    const setDir = d => {
      if (d === dir) return;
      dir = d;
      if (cat && !S.CATEGORIES[dir].some(c => c.id === cat)) cat = null;
      if (!catTouched) cat = S.rememberedCat(state, note.value, dir);
      drawCats(); update();
    };

    sb.querySelectorAll('[data-dir]').forEach(b => { b.onclick = () => setDir(b.dataset.dir); });
    amt.addEventListener('input', () => {
      const m = /^[\s€]*([+\-−])/.exec(amt.value);
      if (m) { amt.value = amt.value.replace(/^[\s€]*[+\-−]\s*/, ''); setDir(m[1] === '+' ? 'in' : 'out'); }
      update();
    });
    note.addEventListener('input', () => {
      if (catTouched) return;
      cat = S.rememberedCat(state, note.value, dir);
      drawCats();
    });
    save.onclick = () => {
      const v = positiveCents(amt.value);
      if (v === null) return showErr('Type an amount above zero');
      const date = q('#f-date').value;
      if (!date) return showErr('Pick a date');
      const amount = dir === 'in' ? v : -v;
      const data = { date, amount, note: note.value.trim(), potId, cat };
      if (item) {
        commit(S.updateItem(state, item.id, data));
        closeSheet();
        toast('Saved');
      } else {
        const next = S.addEntry(state, data);
        freshId = next.items.at(-1).id;
        viewMonth = date.slice(0, 7);
        commit(next);
        closeSheet();
        toast(`Added ${data.note ? data.note + ' ' : ''}${money(amount, true)}`);
      }
    };
    q('#f-del')?.addEventListener('click', () => {
      const before = state;
      commit(S.deleteItem(state, item.id));
      closeSheet();
      toast('Deleted', before);
    });

    drawCats(); drawPots(); update(); enterSaves(save);
    if (!item) amt.focus();
  });
}

// Move money between pots (new or edit).
function moveSheet(item) {
  const live = livePots();
  if (!item && live.length < 2) return toast('Make a second pot first');
  let from = item?.from ?? defaultPotId();
  let to = item?.to ?? live.find(p => p.id !== from)?.id;
  openSheet(`${head(item ? 'Edit move' : 'Move money')}
    <span class="label" id="l-from" style="margin-top:4px">From</span><div class="chips" id="m-from" role="group" aria-labelledby="l-from"></div>
    <span class="label" id="l-to">To</span><div class="chips" id="m-to" role="group" aria-labelledby="l-to"></div>
    <div class="amount-box"><span class="cur">€</span><input id="m-amt" inputmode="decimal" placeholder="0.00" aria-label="Amount" autocomplete="off" value="${item ? plain(item.amount) : ''}"></div>
    <label class="label" for="m-date" style="margin-top:4px">Date</label><input class="field" type="date" id="m-date" value="${item?.date ?? today()}" max="9999-12-31">
    <p class="err" role="alert"></p>
    <div class="sheet-foot"><button type="button" class="btn primary block" id="m-save">${item ? 'Save' : 'Move'}</button>
      ${item ? '<button type="button" class="text-btn danger" id="m-del">Delete</button>' : ''}</div>`, () => {
    const amt = q('#m-amt'), save = q('#m-save');
    const draw = () => {
      chipGroup(q('#m-from'), potChips(item?.from), from, id => { from = id; if (to === id) to = livePots().find(p => p.id !== id)?.id; draw(); });
      chipGroup(q('#m-to'), potChips(item?.to).filter(p => p.id !== from), to, id => { to = id; draw(); });
    };
    const update = () => {
      sizeAmount(amt);
      const v = positiveCents(amt.value);
      save.disabled = v === null;
      if (!item) save.textContent = v === null ? 'Move' : `Move ${money(v)}`;
    };
    amt.addEventListener('input', update);
    save.onclick = () => {
      const amount = positiveCents(amt.value);
      if (amount === null) return showErr('Type an amount above zero');
      if (!to || from === to) return showErr('Pick two different pots');
      const date = q('#m-date').value;
      if (!date) return showErr('Pick a date');
      const data = { date, amount, from, to };
      if (item) commit(S.updateItem(state, item.id, data));
      else {
        const next = S.addMove(state, data);
        freshId = next.items.at(-1).id;
        viewMonth = date.slice(0, 7);
        commit(next);
      }
      closeSheet();
      toast(item ? 'Saved' : `Moved ${money(amount)} to ${potName(to)}`);
    };
    q('#m-del')?.addEventListener('click', () => {
      const before = state;
      commit(S.deleteItem(state, item.id));
      closeSheet();
      toast('Move deleted', before);
    });
    draw(); update(); enterSaves(save);
    if (!item) amt.focus();
  });
}

// Edit a pot: name, goal, remove.
function potSheet(id) {
  const p = potById(id);
  const bal = S.potBalance(state, id);
  openSheet(`${head(esc(p.name))}
    <p class="muted">Balance ${money(bal)}</p>
    <label class="label" for="p-name">Name</label><input class="field" id="p-name" value="${esc(p.name)}" autocomplete="off">
    <label class="label" for="p-goal">Savings goal</label><input class="field" id="p-goal" inputmode="decimal" placeholder="No goal" value="${p.goal ? plain(p.goal) : ''}">
    <p class="err" role="alert"></p>
    <div class="sheet-foot"><button type="button" class="btn primary block" id="p-save">Save</button>
      <button type="button" class="text-btn danger" id="p-del">Remove pot</button></div>`, () => {
    const save = q('#p-save');
    save.onclick = () => {
      const name = q('#p-name').value.trim();
      if (!name) return showErr('A pot needs a name');
      const raw = q('#p-goal').value.trim();
      const goal = raw === '' ? null : positiveCents(raw);
      if (raw !== '' && goal === null) return showErr('Type the goal as an amount, like 300');
      let s = state;
      if (name !== p.name) s = S.renamePot(s, id, name);
      if (goal !== (p.goal ?? null)) s = S.setPotGoal(s, id, goal);
      commit(s);
      closeSheet();
      toast('Pot saved');
    };
    q('#p-del').onclick = () => {
      if (livePots().length === 1) return showErr('You need at least one pot.');
      if (S.potBalance(state, id) !== 0) return showErr(`${p.name} still has ${money(S.potBalance(state, id))}. Move it to another pot first.`);
      const before = state;
      commit(S.archivePot(state, id));
      closeSheet();
      toast(`${p.name} removed`, before);
    };
    enterSaves(save);
  });
}

function newPotSheet() {
  openSheet(`${head('New pot')}
    <label class="label" for="n-name" style="margin-top:4px">Name</label><input class="field" id="n-name" placeholder="Holiday, new phone…" autocomplete="off">
    <div class="row2">
      <div><label class="label" for="n-start">Money in it now</label><input class="field" id="n-start" inputmode="decimal" placeholder="€0.00"></div>
      <div><label class="label" for="n-goal">Goal (optional)</label><input class="field" id="n-goal" inputmode="decimal" placeholder="No goal"></div>
    </div>
    <p class="err" role="alert"></p>
    <div class="sheet-foot"><button type="button" class="btn primary block" id="n-save">Create pot</button></div>`, () => {
    const save = q('#n-save');
    save.onclick = () => {
      const name = q('#n-name').value.trim();
      if (!name) return showErr('Give the pot a name');
      const rawS = q('#n-start').value.trim(), rawG = q('#n-goal').value.trim();
      const start = rawS === '' || /^[\s€]*0+([.,]0+)?$/.test(rawS) ? 0 : positiveCents(rawS);
      if (start === null) return showErr('Check the amount that is in it now');
      const goal = rawG === '' ? null : positiveCents(rawG);
      if (rawG !== '' && goal === null) return showErr('Type the goal as an amount, like 300');
      commit(S.addPot(state, name, start, goal));
      closeSheet();
      toast(`${name} created`);
    };
    enterSaves(save);
    q('#n-name').focus();
  });
}

// ---------- backup ----------
function saveBackup() {
  const blob = new Blob([S.exportBackup(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `money-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  localStorage.setItem(BACKUP_KEY, today());
  render();
  toast('Backup saved');
}
$('restore-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let next;
  try { next = S.importBackup(await file.text()); } catch { return toast("That file isn't a backup from this app"); }
  const before = state;
  viewMonth = thisMonth();
  commit(next);
  toast('Backup restored', before);
};

// ---------- actions ----------
const actions = {
  add: () => entrySheet(),
  move: () => moveSheet(),
  edit: el => { const item = state.items.find(i => i.id === el.dataset.id); if (item) (item.type === 'move' ? moveSheet : entrySheet)(item); },
  quick: el => {
    const p = picks[Number(el.dataset.n)];
    if (!p) return;
    const before = state;
    const next = S.addEntry(state, { date: today(), amount: p.amount, note: p.note, potId: p.potId, cat: p.cat });
    freshId = next.items.at(-1).id;
    viewMonth = thisMonth();
    commit(next);
    toast(`Added ${p.note} ${money(p.amount, true)}`, before);
  },
  'open-pot': el => { go('pots'); potSheet(el.dataset.id); },
  pot: el => potSheet(el.dataset.id),
  'new-pot': () => newPotSheet(),
  month: el => { viewMonth = shiftMonth(viewMonth, Number(el.dataset.by)); render(); },
  imonth: el => { insightsMonth = shiftMonth(insightsMonth, Number(el.dataset.by)); focusCat = null; drawRing = true; render(); },
  'focus-cat': el => { focusCat = focusCat === el.dataset.cat ? null : el.dataset.cat; render(); },
  backup: saveBackup,
  restore: () => $('restore-file').click(),
  'hide-reminder': () => { localStorage.setItem(HIDE_KEY, addDays(today(), 7)); render(); toast("I'll remind you next week"); },
  'set-limit': () => { go('settings'); $('limit')?.focus(); },
};
document.addEventListener('click', e => {
  const go_ = e.target.closest('[data-go]');
  if (go_) return go(go_.dataset.go);
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled && actions[el.dataset.action]) actions[el.dataset.action](el);
});

// ---------- start ----------
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// A new day or month while the app sits open in the background.
document.addEventListener('visibilitychange', () => { if (!document.hidden && state && !sheet.open) render(); });
render();
