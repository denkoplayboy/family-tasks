'use strict';

// ================= Состояние и утилиты =================
const S = {
  pub: null,
  me: null,
  today: '',
  members: [],
  tasks: [],
  entries: [],
  expenses: [],
  transfers: [],
  settings: { overdraft: 300 },
  payouts: [],
  expFilter: 'all',
  tab: 'home',
  period: '30',
  openDetails: {},
};

const root = document.getElementById('root');
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const h = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const err = new Error(data.error || 'Ошибка сети');
    err.status = res.status;
    throw err;
  }
  return data;
}

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const money = (ag) => `${nf.format(ag / 100)} ₪`;
const moneyShort = (v) => `${nf0.format(v)} ₪`;

const dn = (d) => Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
const nd = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const dow = (n) => (((n + 4) % 7) + 7) % 7; // 0 = воскресенье
const weekStart = (n) => n - dow(n); // неделя в Израиле начинается с воскресенья
const MONTHS = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const DAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function fmtDate(d, { rel = true } = {}) {
  const n = dn(d);
  const t = dn(S.today);
  if (rel && n === t) return 'сегодня';
  if (rel && n === t - 1) return 'вчера';
  const [y, m, day] = d.split('-').map(Number);
  const yr = y !== Number(S.today.slice(0, 4)) ? ` ${y}` : '';
  return `${day} ${MONTHS[m - 1]}${yr}`;
}
const shortDate = (d) => {
  const [, m, day] = d.split('-').map(Number);
  return `${day}.${String(m).padStart(2, '0')}`;
};
function fmtRange(a, b) {
  const [, ma, da] = a.split('-').map(Number);
  const [, mb, db] = b.split('-').map(Number);
  return ma === mb ? `${da}–${db} ${MONTHS[mb - 1]}` : `${da} ${MONTHS[ma - 1]} – ${db} ${MONTHS[mb - 1]}`;
}
const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
};
const tasksWord = (n) => `${n} ${plural(n, 'дело', 'дела', 'дел')}`;
const daysWord = (n) => `${n} ${plural(n, 'день', 'дня', 'дней')}`;

const member = (id) => S.members.find((m) => m.id === id) || { id, name: '?', role: 'child' };
const kids = () => S.members.filter((m) => m.role === 'child');
const isParent = () => S.me && S.me.role === 'parent';
const isViewer = () => S.me && S.me.role === 'viewer';
const isChild = () => S.me && S.me.role === 'child';
const REACTIONS = ['👏', '❤️', '🔥', '😂'];
const promoOn = (t) => !!(t.promo && (!t.promo.until || S.today <= t.promo.until));
const priceOf = (t) => (promoOn(t) ? t.promo.price : t.price);
const colorVar = (id) => `var(--m-${id})`;
const avatar = (m, cls = '') => `<span class="avatar ${cls} c-${h(m.id)}">${h((m.name || '?')[0].toUpperCase())}</span>`;
const sum = (list) => list.reduce((s, e) => s + e.amountAg, 0);
const unpaidOf = (id) => S.entries.filter((e) => e.memberId === id && !e.payoutId);

// ---- Расходы и возмещения ----
const EXP_CATS = [
  { id: 'rent', name: 'Квартира', icon: '🏠' },
  { id: 'electricity', name: 'Электричество', icon: '💡' },
  { id: 'water', name: 'Вода и газ', icon: '💧' },
  { id: 'internet', name: 'Связь и интернет', icon: '📶' },
  { id: 'groceries', name: 'Продукты', icon: '🛒' },
  { id: 'transport', name: 'Транспорт', icon: '🚌' },
  { id: 'clothes', name: 'Одежда и обувь', icon: '👟' },
  { id: 'health', name: 'Здоровье', icon: '💊' },
  { id: 'study', name: 'Учёба', icon: '📚' },
  { id: 'card', name: 'Карта / общие', icon: '💳' },
  { id: 'fun', name: 'Досуг', icon: '🎟️' },
  { id: 'other', name: 'Другое', icon: '📎' },
];
const expCat = (id) => EXP_CATS.find((c) => c.id === id) || EXP_CATS[EXP_CATS.length - 1];
const refundsOf = (id) => S.expenses.filter((x) => x.memberId === id && x.status === 'approved' && !x.payoutId);
const pendingExp = (id) => S.expenses.filter((x) => x.status === 'pending' && (!id || x.memberId === id));
const sumApproved = (list) => list.reduce((s, x) => s + x.approvedAg, 0);
const sumTotal = (list) => list.reduce((s, x) => s + x.totalAg, 0);
function owedOf(id) {
  const e = unpaidOf(id);
  const r = refundsOf(id);
  const tIn = S.transfers.filter((t) => t.status === 'done' && t.to === id && !t.toPayoutId);
  const tOut = S.transfers.filter((t) => t.status === 'done' && t.from === id && !t.fromPayoutId);
  const net = tIn.reduce((s, t) => s + t.amountAg, 0) - tOut.reduce((s, t) => s + t.amountAg, 0);
  const tr = [...tIn, ...tOut].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const chores = sum(e);
  const refund = sumApproved(r);
  return { e, r, tr, net, chores, refund, total: chores + refund + net, any: e.length + r.length + tr.length > 0 };
}
const signed = (ag) => (ag > 0 ? '+' : ag < 0 ? '−' : '') + money(Math.abs(ag));
const players = () => S.members.filter((m) => m.role !== 'viewer');
const refundsWord = (n) => `${n} ${plural(n, 'возмещение', 'возмещения', 'возмещений')}`;
const itemsWord = (n) => `${n} ${plural(n, 'позиция', 'позиции', 'позиций')}`;
function owedLine(o) {
  const parts = [];
  if (o.e.length) parts.push(tasksWord(o.e.length));
  if (o.r.length) parts.push(`🧾 ${money(o.refund)}`);
  if (o.tr.length) parts.push(`⇄ ${signed(o.net)}`);
  return parts.join(' + ') || 'всё выплачено';
}
const parentName = () => (S.members.find((m) => m.role === 'parent') || { name: 'папе' }).name;

function entryDetail(e) {
  const parts = [];
  if (e.type === 'fixed' && e.qty > 1) parts.push(`×${e.qty}`);
  if (e.type === 'hourly') parts.push(`${nf.format(e.hours)} ч`);
  if (e.type === 'percent') parts.push(`чек ${nf.format(e.receipt)} ₪`);
  if (e.note) parts.push(e.note);
  return parts.join(' · ');
}

function unitLabel(t, price = t.price) {
  if (t.type === 'hourly') return `${nf.format(price)} ₪/час`;
  if (t.type === 'percent') return `${nf.format(price)}% от чека`;
  if (t.type === 'custom') return 'любая сумма';
  return `${nf.format(price)} ₪`;
}

function promoUntil(t) {
  if (!t.promo || !t.promo.until) return 'пока кто-то не возьмёт';
  const d = dn(t.promo.until) - dn(S.today);
  if (d === 0) return 'только сегодня';
  if (d === 1) return 'до завтра включительно';
  return `до ${fmtDate(t.promo.until, { rel: false })} · ещё ${daysWord(d + 1)}`;
}

// Блокировка «не чаще раза в неделю» — общая на всю семью
function weeklyLock(task, date = S.today) {
  if (!task.weekly || promoOn(task)) return null;
  const d = dn(date);
  const hit = S.entries.find((e) => e.taskId === task.id && Math.abs(dn(e.date) - d) < 7);
  if (!hit) return null;
  return { entry: hit, who: member(hit.memberId).name, next: nd(dn(hit.date) + 7), days: dn(hit.date) + 7 - d };
}

function streak(id) {
  const days = new Set(S.entries.filter((e) => e.memberId === id).map((e) => dn(e.date)));
  let t = dn(S.today);
  if (!days.has(t)) t -= 1; // серия не сгорает, пока сегодня ещё не закончилось
  let n = 0;
  while (days.has(t)) {
    n++;
    t--;
  }
  return n;
}

function weekTotals(startN) {
  return kids().map((k) => {
    const list = S.entries.filter((e) => e.memberId === k.id && e.taskId !== 'bonus' && dn(e.date) >= startN && dn(e.date) < startN + 7);
    return { m: k, amount: sum(list), count: list.length };
  });
}

// ================= Тосты и шторки =================
function toast(msg, err = false) {
  let box = $('.toasts');
  if (!box) {
    box = document.createElement('div');
    box.className = 'toasts';
    document.body.appendChild(box);
  }
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), err ? 5000 : 3200);
}

let sheetReturnFocus = null;
function openSheet(html, mount) {
  const back = document.activeElement;
  closeSheet();
  sheetReturnFocus = back && back !== document.body ? back : null;
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" tabindex="-1"><div class="grab"></div>${html}</div>`;
  ov.addEventListener('click', (e) => {
    if (e.target === ov) closeSheet();
  });
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const sheet = $('.sheet', ov);
  mount && mount(sheet);
  const title = $('h2', sheet);
  if (title) {
    title.id = 'sheet-title';
    sheet.setAttribute('aria-labelledby', 'sheet-title');
  }
  sheet.focus({ preventScroll: true });
  return ov;
}
function closeSheet() {
  const had = $$('.overlay');
  had.forEach((o) => o.remove());
  document.body.style.overflow = '';
  if (had.length && sheetReturnFocus && document.contains(sheetReturnFocus)) sheetReturnFocus.focus({ preventScroll: true });
  sheetReturnFocus = null;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const lb = $('.lightbox');
  if (lb) lb.remove();
  else closeSheet();
});

function confirmSheet({ title, text, ok = 'Да', danger = false }) {
  return new Promise((resolve) => {
    openSheet(
      `<h2>${h(title)}</h2><p class="lead">${text}</p>
       <div class="row"><button class="btn block" data-no>Отмена</button><button class="btn block ${danger ? 'danger' : 'primary'}" data-yes>${h(ok)}</button></div>`,
      (sh) => {
        $('[data-no]', sh).onclick = () => (closeSheet(), resolve(false));
        $('[data-yes]', sh).onclick = () => (closeSheet(), resolve(true));
      }
    );
  });
}

// ================= Иконки =================
const I = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7a2 2 0 0 1 2-2h12v4"/><path d="M4 7v11a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2" fill="currentColor"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  house: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M7 21 24 7l17 14v18a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/><path d="m17 28 5 5 9-10"/></svg>',
};

// ================= Экран настройки =================
function renderSetup() {
  const roles = { dad: 'Папа', mom: 'Мама', daughter: 'Ника', son: 'Денис' };
  root.innerHTML = `
  <div class="center-screen"><div class="login">
    <div class="brand">${I.house}</div>
    <h1>Добро пожаловать</h1>
    <p class="lead">Пара минут настройки. Имена и PIN-коды потом можно поменять в настройках.</p>
    <form class="card stack" id="setup">
      ${S.pub.members
        .map(
          (m) => `<div class="setup-row">
          ${avatar(m)}
          <label><small>${roles[m.id] || m.role}</small><input class="input" name="name-${m.id}" value="${h(m.name)}" maxlength="30" required></label>
          <label><small>PIN</small><input class="input" name="pin-${m.id}" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="••••" required autocomplete="off"></label>
        </div>`
        )
        .join('')}
      <div class="err-text" id="setup-err"></div>
      <button class="btn primary block" type="submit">Начать</button>
      <div class="hint">PIN — 4 цифры. Каждый вводит его на своём устройстве один раз.</div>
    </form>
  </div></div>`;
  $('#setup').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const members = S.pub.members.map((m) => ({ id: m.id, name: fd.get('name-' + m.id), pin: fd.get('pin-' + m.id) }));
    try {
      await api('POST', '/api/setup', { members });
      toast('Готово! Теперь войдите');
      boot();
    } catch (err) {
      $('#setup-err').textContent = err.message;
    }
  };
}

// ================= Вход =================
function renderLogin() {
  const desc = { parent: 'Панель выплат', child: 'Отмечать дела', viewer: 'Смотреть и болеть 👏' };
  root.innerHTML = `
  <div class="center-screen"><div class="login">
    <div class="brand">${I.house}</div>
    <h1>Наш дом</h1>
    <p class="lead">Кто заходит?</p>
    <div class="who">
      ${S.pub.members
        .map(
          (m) =>
            `<button data-id="${h(m.id)}" ${m.hasPin ? '' : 'disabled'}>${avatar(m, 'lg')}<div><b>${h(m.name)}</b><span>${
              m.hasPin ? desc[m.role] : 'PIN ещё не задан — попросите главу семьи'
            }</span></div></button>`
        )
        .join('')}
    </div>
  </div></div>`;
  $$('.who button').forEach((b) => (b.onclick = () => renderPin(b.dataset.id)));
}

function renderPin(id) {
  const m = S.pub.members.find((x) => x.id === id);
  let pin = '';
  root.innerHTML = `
  <div class="center-screen"><div class="login">
    ${avatar(m, 'lg')}
    <h1 style="margin-top:12px">${h(m.name)}</h1>
    <p class="lead" style="margin-bottom:0">Введите PIN</p>
    <div class="pin-dots">${'<i></i>'.repeat(4)}</div>
    <div class="err-text" id="pin-err"></div>
    <div class="pad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<button data-d="${d}">${d}</button>`).join('')}
      <button class="fn" data-back-login>Назад</button><button data-d="0">0</button><button class="fn" data-del>⌫</button>
    </div>
  </div></div>`;
  const dots = $('.pin-dots');
  const paint = () => $$('i', dots).forEach((el, i) => el.classList.toggle('on', i < pin.length));
  const submit = async () => {
    try {
      await api('POST', '/api/login', { memberId: id, pin });
      await boot();
    } catch (err) {
      pin = '';
      paint();
      dots.classList.remove('shake');
      void dots.offsetWidth;
      dots.classList.add('shake');
      $('#pin-err').textContent = err.message;
    }
  };
  const press = (d) => {
    if (pin.length >= 4) return;
    pin += d;
    paint();
    if (pin.length === 4) setTimeout(submit, 120);
  };
  $$('[data-d]').forEach((b) => (b.onclick = () => press(b.dataset.d)));
  $('[data-del]').onclick = () => ((pin = pin.slice(0, -1)), paint());
  $('[data-back-login]').onclick = renderLogin;
  document.onkeydown = (e) => {
    if (!$('.pad')) return (document.onkeydown = null);
    if (/^\d$/.test(e.key)) press(e.key);
    if (e.key === 'Backspace') (pin = pin.slice(0, -1)), paint();
  };
}

// ================= Каркас приложения =================
function tabsFor() {
  if (isViewer())
    return [
      ['home', 'Главная', I.home],
      ['pay', 'Выплаты', I.wallet],
      ['expenses', 'Расходы', I.receipt],
      ['stats', 'Рейтинг', I.chart],
      ['tasks', 'Дела', I.list],
    ];
  return isParent()
    ? [
        ['home', 'Главная', I.home],
        ['pay', 'Выплаты', I.wallet],
        ['expenses', 'Расходы', I.receipt],
        ['stats', 'Рейтинг', I.chart],
        ['settings', 'Настройки', I.gear],
      ]
    : [
        ['home', 'Главная', I.home],
        ['add', 'Отметить', I.plus],
        ['expenses', 'Расходы', I.receipt],
        ['stats', 'Рейтинг', I.chart],
        ['history', 'История', I.list],
      ];
}

function greeting() {
  const hr = new Date().getHours();
  if (hr < 5) return 'Доброй ночи';
  if (hr < 12) return 'Доброе утро';
  if (hr < 18) return 'Добрый день';
  return 'Добрый вечер';
}

function renderApp() {
  const tabs = tabsFor();
  if (!tabs.find((t) => t[0] === S.tab)) S.tab = 'home';
  const scroll = window.scrollY;
  const titles = { home: `${greeting()}, ${S.me.name}`, add: 'Что сделано?', stats: 'Рейтинг', history: 'Моя история', pay: 'Выплаты', settings: 'Настройки', tasks: 'Дела и цены', expenses: 'Расходы' };
  document.body.dataset.daypart = daypart();
  root.innerHTML = `
  <div class="app">
    <header class="topbar">
      <div><h1>${h(titles[S.tab])}</h1><div class="sub">${h(subtitle())}</div></div>
      <button class="avatar c-${h(S.me.id)}" id="profile" aria-label="Профиль">${h(S.me.name[0].toUpperCase())}</button>
    </header>
    <main class="stack" id="view"></main>
  </div>
  <nav class="nav">${tabs
    .map(([id, label, icon]) => {
      const badge = id === 'expenses' && isParent() && pendingExp().length ? `<em class="badge">${pendingExp().length}</em>` : '';
      return `<button data-tab="${id}" class="${id === S.tab ? 'on' : ''} ${id === 'add' ? 'plus' : ''}">${icon}${badge}<span>${label}</span></button>`;
    })
    .join('')}</nav>`;
  $$('.nav button').forEach(
    (b) =>
      (b.onclick = () => {
        S.tab = b.dataset.tab;
        renderApp();
        window.scrollTo(0, 0);
      })
  );
  $('#profile').onclick = openProfile;
  const view = $('#view');
  ({ home: viewHome, add: viewAdd, stats: viewStats, history: viewHistory, pay: viewPay, settings: viewSettings, tasks: viewTasks, expenses: viewExpenses })[S.tab](view);
  bindReactions(view);
  window.scrollTo(0, scroll);
}

function subtitle() {
  const n = dn(S.today);
  const ws = weekStart(n);
  return `${DAYS[dow(n)]}, ${fmtDate(S.today, { rel: false })} · неделя ${fmtRange(nd(ws), nd(ws + 6))}`;
}

// ================= Главная =================
function viewHome(v) {
  const n = dn(S.today);
  const ws = weekStart(n);
  let hero;
  if (!isChild()) {
    const total = kids().reduce((s, k) => s + owedOf(k.id).total, 0);
    const pend = pendingExp();
    hero = `<section class="card hero">
      <div class="eyebrow">К выплате всего</div>
      <div class="hero-num num">${money(total)}</div>
      <div class="split">${kids()
        .map((k) => {
          const o = owedOf(k.id);
          return `<div class="split-item">${avatar(k, 'sm')}<div><b class="num">${money(o.total)}</b><span>${h(k.name)} · ${owedLine(o)}</span></div></div>`;
        })
        .join('')}</div>
      <div class="chips"><button class="btn primary" data-go="pay">${isParent() ? 'Открыть выплаты' : 'Посмотреть детали'}</button>${
        pend.length
          ? `<button class="chip chip-btn" data-go="expenses">🧾 ${isParent() ? 'Ждут проверки' : 'На проверке'}: ${pend.length} · ${money(sumTotal(pend))}</button>`
          : ''
      }${isParent() ? '<button class="chip chip-btn" data-transfer>⇄ Перевод</button>' : ''}${isViewer() ? '<span class="chip">👀 Режим наблюдателя</span>' : ''}</div>
    </section>`;
  } else {
    const o = owedOf(S.me.id);
    const pend = pendingExp(S.me.id);
    const wk = S.entries.filter((e) => e.memberId === S.me.id && dn(e.date) >= ws);
    const st = streak(S.me.id);
    const lastPay = S.payouts.filter((p) => p.memberId === S.me.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const parts = [`дела <b class="num">${money(o.chores)}</b>`];
    if (o.refund) parts.push(`возмещения <b class="num">${money(o.refund)}</b>`);
    if (o.tr.length) parts.push(`переводы <b class="num">${signed(o.net)}</b>`);
    hero = `<section class="card hero ${o.total < 0 ? 'in-debt' : ''}">
      <div class="eyebrow">${o.total < 0 ? 'Твой долг' : 'К выплате'}</div>
      <div class="hero-num num">${money(Math.abs(o.total))}</div>
      <div class="hero-sub">${parts.length > 1 ? `Из них: ${parts.join(' · ')}<br>` : ''}На этой неделе заработано: <b class="num">${money(
        sum(wk)
      )}</b> · ${tasksWord(wk.length)}</div>
      <div class="chips">
        <button class="chip chip-btn" data-transfer>⇄ Перевод</button>
        ${pend.length ? `<button class="chip chip-btn" data-go="expenses">🧾 На проверке: ${money(sumTotal(pend))}</button>` : ''}
        ${st ? `<span class="chip">🔥 Серия: ${daysWord(st)}</span>` : `<span class="chip">Отметь дело сегодня — начнётся серия 🔥</span>`}
        ${lastPay ? `<span class="chip">Последняя выплата: ${money(lastPay.amountAg)}, ${fmtDate(lastPay.createdAt.slice(0, 10))}</span>` : ''}
      </div>
    </section>`;
  }

  v.innerHTML =
    newsCard() +
    hero +
    transferRequestsCard() +
    promoCard() +
    battleCard(ws) +
    (isChild() ? quickAdd() : '') +
    `<section class="card"><div class="card-head"><h2 class="card-title">Лента</h2><span class="card-note">последние дела</span></div>${feed(
      [...S.entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12)
    )}</section>`;

  $$('[data-go]', v).forEach((b) => (b.onclick = () => ((S.tab = b.dataset.go), renderApp())));
  bindTaskTiles(v);
  bindTransfers(v);
  bindNews(v);
}

function promoCard() {
  const hot = S.tasks.filter((t) => t.active && promoOn(t));
  if (!hot.length) return '';
  return `<section class="card hot-card">
    <div class="card-head"><h2 class="card-title">🔥 Горящее предложение</h2><span class="card-note">${
      isChild() ? 'успей первым' : 'для детей'
    }</span></div>
    ${hot
      .map(
        (t) => `<div class="hot-row">
        <div class="feed-icon">${h(t.icon)}</div>
        <div class="grow"><div class="feed-title">${h(t.name)}</div>
          <div class="feed-meta"><s>${unitLabel(t)}</s> → <b class="hot-price">${unitLabel(t, t.promo.price)}</b> · ${promoUntil(t)}</div>
          ${t.promo.note ? `<div class="feed-meta">«${h(t.promo.note)}»</div>` : ''}</div>
        ${isChild() ? `<button class="btn primary" data-task="${h(t.id)}">Беру!</button>` : ''}
        ${isParent() ? `<button class="btn ghost" data-go="settings">Изменить</button>` : ''}
      </div>`
      )
      .join('')}
  </section>`;
}

function battleCard(ws) {
  const rows = weekTotals(ws);
  const max = Math.max(1, ...rows.map((r) => r.amount));
  const sorted = [...rows].sort((a, b) => b.amount - a.amount);
  const leader = sorted[0] && sorted[0].amount > 0 && sorted[0].amount !== (sorted[1] || {}).amount ? sorted[0].m.id : null;
  const prev = weekTotals(ws - 7).sort((a, b) => b.amount - a.amount);
  const prevChamp = prev[0] && prev[0].amount > 0 && prev[0].amount !== (prev[1] || {}).amount ? prev[0] : null;
  const daysLeft = ws + 7 - dn(S.today);

  let foot;
  if (!sorted[0] || sorted[0].amount === 0) foot = 'Неделя только началась — кто первый?';
  else if (!leader) foot = 'Ничья! Решает следующее дело.';
  else {
    const gap = sorted[0].amount - (sorted[1] ? sorted[1].amount : 0);
    foot = `${h(sorted[0].m.name)} впереди на <b class="num">${money(gap)}</b>. До конца недели ${daysWord(daysLeft)}.`;
  }
  if (prevChamp) foot += ` <br>Прошлая неделя: 👑 ${h(prevChamp.m.name)} (${money(prevChamp.amount)})`;

  return `<section class="card">
    <div class="card-head"><h2 class="card-title">Битва недели</h2><span class="card-note">${fmtRange(nd(ws), nd(ws + 6))}</span></div>
    ${rows
      .map(
        (r) => `<div class="battle-row c-${h(r.m.id)}">
        ${avatar(r.m)}
        <div><div class="battle-name">${h(r.m.name)} ${leader === r.m.id ? '<span class="crown" title="Лидер недели">👑</span>' : ''}</div>
          <div class="battle-track"><div class="battle-bar" style="width:${(r.amount / max) * 100}%"></div></div></div>
        <div class="battle-sum num">${money(r.amount)}<small>${tasksWord(r.count)}</small></div>
      </div>`
      )
      .join('')}
    <div class="battle-foot">${foot}</div>
  </section>`;
}

function feed(list, { showWho = true, deletable = false } = {}) {
  if (!list.length) return `<div class="empty">Пока пусто. Самое время что-нибудь сделать ✨</div>`;
  return `<ul class="feed">${list
    .map((e) => {
      const m = member(e.memberId);
      const det = entryDetail(e);
      const canDel = deletable && !e.payoutId && (isParent() || e.memberId === S.me.id);
      return `<li>
        <div class="feed-icon">${h(e.icon)}</div>
        <div class="feed-main">
          <div class="feed-title">${h(e.taskName)}${e.promo ? ' <span class="hot-tag">🔥 акция</span>' : ''}</div>
          <div class="feed-meta">${showWho ? `<span class="dot c-${h(m.id)}" style="width:8px;height:8px"></span> ${h(m.name)} · ` : ''}${fmtDate(e.date)}${det ? ' · ' + h(det) : ''}</div>
          ${reactionsRow(e)}
        </div>
        <div class="feed-amt num ${e.payoutId ? 'paid' : ''}">+${money(e.amountAg)}</div>
        ${canDel ? `<button class="icon-btn" data-del="${h(e.id)}" aria-label="Удалить">${I.x}</button>` : ''}
      </li>`;
    })
    .join('')}</ul>`;
}

function reactionsRow(e) {
  const r = e.reactions || {};
  const mine = e.memberId === S.me.id;
  const chips = REACTIONS.filter((x) => r[x] && r[x].length)
    .map((x) => {
      const who = r[x].map((id) => member(id).name).join(', ');
      const on = r[x].includes(S.me.id);
      return `<button class="react ${on ? 'on' : ''}" ${mine ? 'disabled' : `data-react="${h(e.id)}" data-emoji="${x}"`} title="${h(who)}">${x}<span>${
        r[x].length > 1 ? r[x].length : h(member(r[x][0]).name)
      }</span></button>`;
    })
    .join('');
  const add = mine
    ? ''
    : `<span class="react-pick">${REACTIONS.filter((x) => !(r[x] || []).includes(S.me.id))
        .map((x) => `<button class="react ghost" data-react="${h(e.id)}" data-emoji="${x}" aria-label="Реакция ${x}">${x}</button>`)
        .join('')}</span>`;
  if (!chips && mine) return '';
  return `<div class="reacts">${chips}${add ? `<button class="react add" data-react-open aria-label="Поставить реакцию">☺︎+</button>${add}` : ''}</div>`;
}

function bindReactions(v) {
  $$('[data-react-open]', v).forEach(
    (b) =>
      (b.onclick = () => {
        const row = b.closest('.reacts');
        const was = row.classList.contains('open');
        $$('.reacts.open', v).forEach((x) => x.classList.remove('open'));
        row.classList.toggle('open', !was);
      })
  );
  $$('[data-react]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          await api('POST', `/api/entries/${b.dataset.react}/react`, { emoji: b.dataset.emoji });
          await refresh();
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
}

function bindDeletes(v) {
  $$('[data-del]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const e = S.entries.find((x) => x.id === b.dataset.del);
        if (!e) return;
        const ok = await confirmSheet({
          title: 'Удалить запись?',
          text: `${h(e.icon)} ${h(e.taskName)}, ${fmtDate(e.date)} — ${money(e.amountAg)}`,
          ok: 'Удалить',
          danger: true,
        });
        if (!ok) return;
        try {
          await api('DELETE', '/api/entries/' + e.id);
          await refresh();
          toast('Запись удалена');
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
}

// ================= Отметить дело =================
function taskTiles(list) {
  return `<div class="tasks">${list
    .map((t) => {
      const lock = weeklyLock(t);
      const hot = promoOn(t);
      return `<button class="task ${lock ? 'locked' : ''} ${hot ? 'hot' : ''}" data-task="${h(t.id)}">
        <span class="task-icon">${h(t.icon)}</span>
        <span class="task-name">${h(t.name)}</span>
        <span class="task-price">${
          lock
            ? `🔒 через ${daysWord(lock.days)}`
            : hot
            ? `🔥 <s>${unitLabel(t)}</s> ${unitLabel(t, t.promo.price)}`
            : unitLabel(t) + (t.weekly ? ' · раз в неделю' : '')
        }</span>
      </button>`;
    })
    .join('')}</div>`;
}

function availableTasks() {
  return S.tasks.filter((t) => t.active && (!t.parentOnly || isParent())).sort((a, b) => promoOn(b) - promoOn(a));
}

function quickAdd() {
  // самые частые дела этого участника
  const counts = {};
  S.entries.filter((e) => e.memberId === S.me.id).forEach((e) => (counts[e.taskId] = (counts[e.taskId] || 0) + 1));
  const list = availableTasks()
    .slice()
    .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0))
    .slice(0, 4);
  return `<div class="section-label">Быстро отметить</div>${taskTiles(list)}`;
}

function viewAdd(v) {
  v.innerHTML = `<p class="hint" style="margin:0 4px">Выберите, что сделали. Подметание и мытьё полов — не чаще раза в неделю на всю семью: кто первый, тот и молодец.</p>${taskTiles(
    availableTasks()
  )}`;
  bindTaskTiles(v);
}

function bindTaskTiles(v, forMember) {
  $$('[data-task]', v).forEach(
    (b) =>
      (b.onclick = () => {
        const t = S.tasks.find((x) => x.id === b.dataset.task);
        const lock = weeklyLock(t);
        if (lock && !isParent()) {
          toast(`Уже сделано: ${lock.who}, ${fmtDate(lock.entry.date)}. Снова можно с ${fmtDate(lock.next, { rel: false })}`, true);
          return;
        }
        openAddSheet(t, forMember);
      })
  );
}

function openAddSheet(task, forMember) {
  const st = { date: S.today, qty: 1, hours: 1, receipt: '', amount: '', note: '', refund: false, memberId: forMember || (isParent() ? kids()[0].id : S.me.id) };
  const n = dn(S.today);
  const dateOpts = [
    [S.today, 'Сегодня'],
    [nd(n - 1), 'Вчера'],
    [nd(n - 2), 'Позавчера'],
  ];

  const price = priceOf(task);
  const calc = () => {
    if (task.type === 'fixed') return price * st.qty;
    if (task.type === 'hourly') return price * st.hours;
    if (task.type === 'percent') return ((Number(st.receipt) || 0) * price) / 100;
    return Number(st.amount) || 0;
  };

  const body = () => {
    let f = '';
    if (isParent()) {
      f += `<label class="field"><span>За кого</span><div class="pills">${kids()
        .map((k) => `<button type="button" class="pill ${st.memberId === k.id ? 'on' : ''}" data-mem="${h(k.id)}">${h(k.name)}</button>`)
        .join('')}</div></label>`;
    }
    f += `<div class="field"><span>Когда</span><div class="pills">${dateOpts
      .map(([d, l]) => `<button type="button" class="pill ${st.date === d ? 'on' : ''}" data-date="${d}">${l}</button>`)
      .join('')}<input type="date" class="input" style="width:auto;padding:6px 10px" value="${st.date}" max="${S.today}" min="${nd(n - 30)}" data-datepick></div></div>`;
    if (task.type === 'fixed' && (!task.weekly || promoOn(task)))
      f += `<div class="field"><span>Сколько раз</span><div class="stepper"><button type="button" data-q="-1">−</button><b class="num">${st.qty}</b><button type="button" data-q="1">+</button></div></div>`;
    if (task.type === 'hourly')
      f += `<div class="field"><span>Сколько времени</span><div class="stepper"><button type="button" data-hr="-0.5">−</button><b class="num">${nf.format(st.hours)} ч</b><button type="button" data-hr="0.5">+</button></div>
        <div class="pills">${[0.5, 1, 1.5, 2, 3].map((x) => `<button type="button" class="pill ${st.hours === x ? 'on' : ''}" data-hset="${x}">${nf.format(x)} ч</button>`).join('')}</div></div>`;
    if (task.type === 'percent') {
      f += `<label class="field"><span>Сумма чека, ₪</span><input class="input" inputmode="decimal" data-receipt placeholder="например, 245" value="${h(st.receipt)}"></label>`;
      if (isChild())
        f += `<label class="row refund-toggle"><span class="grow"><b>Платил(а) своими деньгами</b><span class="hint">Сразу отправить чек на возмещение — проверит ${h(parentName())}</span></span><span class="switch"><input type="checkbox" data-refund ${st.refund ? 'checked' : ''}><span></span></span></label>`;
    }
    if (task.type === 'custom')
      f += `<label class="field"><span>Сумма бонуса, ₪</span><input class="input" inputmode="decimal" data-amount placeholder="например, 50" value="${h(st.amount)}"></label>`;
    f += `<label class="field"><span>${task.noteRequired ? 'Что именно сделано' : 'Комментарий (необязательно)'}</span><textarea class="input" data-note maxlength="300" placeholder="${
      task.type === 'custom' ? 'За что бонус' : task.id === 'extra' ? 'Например: разобрал балкон' : ''
    }">${h(st.note)}</textarea></label>`;
    const lock = weeklyLock(task, st.date);
    if (lock) f += `<div class="err-text">Уже отмечено: ${h(lock.who)}, ${fmtDate(lock.entry.date)}. Раз в неделю — снова с ${fmtDate(lock.next, { rel: false })}.</div>`;
    f += `<div class="total-line"><span>Итого</span><b class="num">${money(Math.round(calc() * 100))}</b></div>
      <button class="btn primary block" data-save ${lock ? 'disabled' : ''}>Отметить</button>`;
    return f;
  };

  openSheet(
    `<div class="row" style="margin-bottom:6px"><span style="font-size:34px">${h(task.icon)}</span><div><h2>${h(task.name)}</h2><div class="hint">${
      promoOn(task) ? `🔥 <s>${unitLabel(task)}</s> <b class="hot-price">${unitLabel(task, price)}</b> · разовая акция` : unitLabel(task) + (task.weekly ? ' · не чаще раза в неделю' : '')
    }</div></div></div><div class="stack" style="margin-top:14px" data-body></div>`,
    (sh) => {
      const box = $('[data-body]', sh);
      const paint = () => {
        box.innerHTML = body();
        bind();
      };
      const bind = () => {
        $$('[data-mem]', box).forEach((b) => (b.onclick = () => ((st.memberId = b.dataset.mem), paint())));
        $$('[data-date]', box).forEach((b) => (b.onclick = () => ((st.date = b.dataset.date), paint())));
        const dp = $('[data-datepick]', box);
        dp.onchange = () => dp.value && ((st.date = dp.value), paint());
        $$('[data-q]', box).forEach((b) => (b.onclick = () => ((st.qty = Math.min(10, Math.max(1, st.qty + Number(b.dataset.q)))), paint())));
        $$('[data-hr]', box).forEach((b) => (b.onclick = () => ((st.hours = Math.min(12, Math.max(0.5, st.hours + Number(b.dataset.hr)))), paint())));
        $$('[data-hset]', box).forEach((b) => (b.onclick = () => ((st.hours = Number(b.dataset.hset)), paint())));
        const upd = (sel, key) => {
          const el = $(sel, box);
          if (el) el.oninput = () => {
            st[key] = el.value.replace(',', '.');
            $('.total-line b', box).textContent = money(Math.round(calc() * 100));
          };
        };
        upd('[data-receipt]', 'receipt');
        const rf = $('[data-refund]', box);
        if (rf) rf.onchange = () => (st.refund = rf.checked);
        upd('[data-amount]', 'amount');
        const note = $('[data-note]', box);
        note.oninput = () => (st.note = note.value);
        $('[data-save]', box).onclick = async (e) => {
          e.target.disabled = true;
          try {
            await api('POST', '/api/entries', {
              taskId: task.id,
              memberId: st.memberId,
              date: st.date,
              qty: st.qty,
              hours: st.hours,
              receipt: st.receipt,
              amount: st.amount,
              note: st.note,
            });
            let extra = '';
            if (st.refund && task.type === 'percent') {
              try {
                await api('POST', '/api/expenses', {
                  date: st.date,
                  note: st.note,
                  items: [{ cat: 'groceries', desc: 'Чек из магазина', amount: st.receipt }],
                });
                extra = ` · 🧾 чек ${money(Math.round(Number(st.receipt) * 100))} отправлен на возмещение`;
              } catch (err) {
                toast('Дело отмечено, но запрос на возмещение не отправился: ' + err.message, true);
              }
            }
            closeSheet();
            toast(`${task.icon} Отмечено: +${money(Math.round(calc() * 100))}${extra}`);
            confetti(promoOn(task) ? 70 : 36);
            await refresh();
          } catch (err) {
            toast(err.message, true);
            e.target.disabled = false;
          }
        };
      };
      paint();
    }
  );
}

// ================= Рейтинг и графики =================
function viewStats(v) {
  const n = dn(S.today);
  const periods = { 7: '7 дней', 30: '30 дней', all: 'Всё время' };
  const first = S.entries.length ? Math.min(...S.entries.map((e) => dn(e.date))) : n;
  const from = S.period === 'all' ? Math.min(first, n - 6) : n - Number(S.period) + 1;
  const inPeriod = S.entries.filter((e) => dn(e.date) >= from && dn(e.date) <= n);
  const K = kids();

  // Плитки
  const tiles = K.map((k) => {
    const list = inPeriod.filter((e) => e.memberId === k.id);
    const hours = list.filter((e) => e.type === 'hourly').reduce((s, e) => s + e.hours, 0);
    return `<div class="tile c-${h(k.id)}"><div class="tile-label"><span class="dot"></span>${h(k.name)}</div>
      <div class="tile-value num">${money(sum(list))}</div>
      <div class="tile-sub">${tasksWord(list.length)}${hours ? ` · ${nf.format(hours)} ч работы` : ''}</div></div>`;
  }).join('');

  const legend = `<div class="legend">${K.map((k) => `<span class="c-${h(k.id)}"><span class="dot"></span>${h(k.name)}</span>`).join('')}</div>`;

  // Кто что делает
  const byTask = S.tasks
    .map((t) => ({ t, counts: K.map((k) => inPeriod.filter((e) => e.taskId === t.id && e.memberId === k.id).length) }))
    .filter((x) => x.counts.some((c) => c > 0))
    .sort((a, b) => b.counts.reduce((s, c) => s + c, 0) - a.counts.reduce((s, c) => s + c, 0));
  const maxC = Math.max(1, ...byTask.flatMap((x) => x.counts));
  const whoDoes = byTask.length
    ? `<div class="who-does">${byTask
        .map(
          (x) => `<div class="wd-row"><div class="wd-icon">${h(x.t.icon)}</div><div><div class="wd-name">${h(x.t.name)}</div><div class="wd-bars">${K.map(
            (k, i) => `<div class="wd-bar c-${h(k.id)}"><i style="width:${(x.counts[i] / maxC) * 70}%"></i><span class="num">${x.counts[i]}</span></div>`
          ).join('')}</div></div></div>`
        )
        .join('')}</div>`
    : `<div class="empty">За этот период дел ещё нет</div>`;

  v.innerHTML = `
    <div class="row"><div class="seg">${Object.entries(periods)
      .map(([k, l]) => `<button data-p="${k}" class="${S.period === k ? 'on' : ''}">${l}</button>`)
      .join('')}</div></div>
    <div class="tiles">${tiles}</div>
    <section class="card"><div class="card-head"><h2 class="card-title">Заработано нарастающим итогом</h2></div>${legend}<div class="chart" id="ch-line"></div>
      <details class="table-toggle"><summary>Показать таблицей</summary><div id="tb-line"></div></details></section>
    <section class="card"><div class="card-head"><h2 class="card-title">По неделям</h2><span class="card-note">последние 8 недель</span></div>${legend}<div class="chart" id="ch-bars"></div>
      <details class="table-toggle"><summary>Показать таблицей</summary><div id="tb-bars"></div></details></section>
    <section class="card"><div class="card-head"><h2 class="card-title">Кто что делает</h2><span class="card-note">количество раз</span></div>${legend}<div style="margin-top:12px">${whoDoes}</div></section>
    ${records(K)}`;

  $$('[data-p]', v).forEach((b) => (b.onclick = () => ((S.period = b.dataset.p), renderApp())));

  // Линия
  const days = [];
  for (let d = from; d <= n; d++) days.push(d);
  const lineSeries = K.map((k) => {
    let acc = 0;
    const per = {};
    inPeriod.filter((e) => e.memberId === k.id).forEach((e) => (per[dn(e.date)] = (per[dn(e.date)] || 0) + e.amountAg));
    return { name: k.name, color: colorVar(k.id), values: days.map((d) => (acc += per[d] || 0) / 100) };
  });
  const dayLabels = days.map((d) => shortDate(nd(d)));
  const dayTips = days.map((d) => `${DAYS[dow(d)]}, ${fmtDate(nd(d))}`);
  Charts.line($('#ch-line'), { labels: dayLabels, tipLabels: dayTips, series: lineSeries, fmt: (x) => moneyShort(x) });
  $('#tb-line').innerHTML = dataTable(
    ['Дата', ...K.map((k) => k.name)],
    days.map((d, i) => [fmtDate(nd(d)), ...lineSeries.map((s) => moneyShort(s.values[i]))])
  );

  // Недели
  const ws = weekStart(n);
  const weeks = [];
  for (let i = 7; i >= 0; i--) weeks.push(ws - i * 7);
  const barSeries = K.map((k) => ({
    name: k.name,
    color: colorVar(k.id),
    values: weeks.map((w) => sum(S.entries.filter((e) => e.memberId === k.id && dn(e.date) >= w && dn(e.date) < w + 7)) / 100),
  }));
  Charts.bars($('#ch-bars'), {
    labels: weeks.map((w) => shortDate(nd(w))),
    tipLabels: weeks.map((w) => fmtRange(nd(w), nd(w + 6))),
    series: barSeries,
    fmt: (x) => moneyShort(x),
  });
  $('#tb-bars').innerHTML = dataTable(
    ['Неделя', ...K.map((k) => k.name)],
    weeks.map((w, i) => [fmtRange(nd(w), nd(w + 6)), ...barSeries.map((s) => moneyShort(s.values[i]))])
  );
}

function dataTable(head, rows) {
  return `<table class="data-table"><thead><tr>${head.map((x, i) => `<th class="${i ? 'n' : ''}">${h(x)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((x, i) => `<td class="${i ? 'n' : ''}">${h(x)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

function records(K) {
  const items = K.map((k) => {
    const list = S.entries.filter((e) => e.memberId === k.id);
    if (!list.length) return '';
    const byDay = {};
    list.forEach((e) => (byDay[e.date] = (byDay[e.date] || 0) + e.amountAg));
    const [bestDay, bestSum] = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
    const byT = {};
    list.forEach((e) => (byT[e.taskName] = (byT[e.taskName] || 0) + 1));
    const [fav, favN] = Object.entries(byT).sort((a, b) => b[1] - a[1])[0];
    const total = sum(list);
    // Самая длинная серия
    const days = [...new Set(list.map((e) => dn(e.date)))].sort((a, b) => a - b);
    let best = 1,
      cur = 1;
    for (let i = 1; i < days.length; i++) {
      cur = days[i] === days[i - 1] + 1 ? cur + 1 : 1;
      best = Math.max(best, cur);
    }
    return `<div class="tile c-${h(k.id)}"><div class="tile-label"><span class="dot"></span>${h(k.name)}</div>
      <div class="tile-sub" style="margin-top:8px;line-height:1.7">
      Всего заработано: <b class="num">${money(total)}</b><br>
      Лучший день: <b>${fmtDate(bestDay)}</b> — ${money(bestSum)}<br>
      Любимое дело: <b>${h(fav)}</b> (${favN}×)<br>
      Рекордная серия: <b>${daysWord(best)}</b> 🔥</div></div>`;
  }).join('');
  return items ? `<div class="section-label">Рекорды</div><div class="tiles">${items}</div>` : '';
}

// ================= История (ребёнок) =================
function viewHistory(v) {
  const mine = S.entries.filter((e) => e.memberId === S.me.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const unpaid = mine.filter((e) => !e.payoutId);
  const o = owedOf(S.me.id);
  const pays = S.payouts.filter((p) => p.memberId === S.me.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  v.innerHTML = `
    <section class="card"><div class="card-head"><h2 class="card-title">Ожидает выплаты</h2><b class="num">${money(o.total)}</b></div>
      ${feed(unpaid, { showWho: false, deletable: true })}
      ${o.r.length ? `<div class="section-label" style="margin:14px 0 6px">Одобренные возмещения</div>${expMiniList(o.r)}` : ''}
      ${o.tr.length ? `<div class="section-label" style="margin:14px 0 6px">Переводы · ${signed(o.net)}</div>${transferList(o.tr, { me: S.me.id })}` : ''}
      ${unpaid.length ? `<div class="hint" style="margin-top:8px">Ошиблись? Невыплаченную запись можно удалить крестиком.</div>` : ''}
    </section>
    ${transfersCard(S.transfers.filter((t) => t.from === S.me.id || t.to === S.me.id), { me: S.me.id })}
    <section class="card"><div class="card-head"><h2 class="card-title">Полученные выплаты</h2><span class="card-note">${pays.length}</span></div>
      ${
        pays.length
          ? `<ul class="feed">${pays
              .map(
                (p) => `<li><div class="feed-icon">💸</div><div class="feed-main"><div class="feed-title num">${money(p.amountAg)}</div>
            <div class="feed-meta">${fmtDate(p.createdAt.slice(0, 10))} · ${payoutWhat(p)}</div></div>
            <button class="btn ghost" data-payview="${h(p.id)}">Детали</button></li>`
              )
              .join('')}</ul>`
          : `<div class="empty">Выплат пока не было</div>`
      }
    </section>`;
  bindDeletes(v);
  bindPayView(v);
  bindExpenseActions(v);
  bindTransfers(v);
}

function bindPayView(v) {
  $$('[data-payview]', v).forEach(
    (b) =>
      (b.onclick = () => {
        const p = S.payouts.find((x) => x.id === b.dataset.payview);
        const list = S.entries.filter((e) => e.payoutId === p.id).sort((a, b) => b.date.localeCompare(a.date));
        const refunds = S.expenses.filter((x) => x.payoutId === p.id);
        const trs = S.transfers.filter((t) => t.fromPayoutId === p.id || t.toPayoutId === p.id);
        openSheet(
          `<h2>Выплата ${money(p.amountAg)}</h2><p class="lead">${h(member(p.memberId).name)} · ${fmtDate(p.createdAt.slice(0, 10), { rel: false })} · ${payoutWhat(p)}</p>${
            list.length ? feed(list, { showWho: false }) : ''
          }${refunds.length ? `<div class="section-label" style="margin:14px 0 6px">Возмещения расходов</div>${expMiniList(refunds)}` : ''}${
            trs.length ? `<div class="section-label" style="margin:14px 0 6px">Переводы</div>${transferList(trs, { me: p.memberId, readonly: true })}` : ''
          }`,
          (sh) => bindExpenseActions(sh)
        );
      })
  );
}

// ================= Выплаты (родитель) =================
function viewPay(v) {
  const cards = kids()
    .map((k) => {
      const o = owedOf(k.id);
      const u = o.e.sort((a, b) => b.date.localeCompare(a.date));
      const total = o.total;
      const any = o.any;
      const since = [...u.map((e) => e.date), ...o.r.map((x) => x.date), ...o.tr.map((t) => t.createdAt.slice(0, 10))].sort()[0];
      const open = S.openDetails[k.id];
      return `<section class="card c-${h(k.id)}">
        <div class="pay-head">${avatar(k, 'lg')}<div class="grow"><div class="eyebrow">${h(k.name)} · ${total < 0 ? 'долг' : 'к выплате'}</div>
          <div class="pay-sum num ${total < 0 ? 'neg' : ''}">${money(Math.abs(total))}</div>
          <div class="hint">${any ? `${owedLine(o)} · с ${fmtDate(since)}` : 'Всё выплачено'}</div></div></div>
        <div class="pay-actions">
          ${isParent() ? `<button class="btn primary" data-payout="${h(k.id)}" ${any ? '' : 'disabled'}>${total < 0 ? 'Получено — обнулить' : 'Выплачено — обнулить'}</button>` : ''}
          <button class="btn" data-toggle="${h(k.id)}" ${any ? '' : 'disabled'}>${open ? 'Скрыть детали' : 'Детали'}</button>
          ${isParent() ? `<button class="btn ghost" data-addfor="${h(k.id)}">+ Дело или бонус</button>` : ''}
          ${isParent() ? `<button class="btn ghost" data-transfer="${h(k.id)}">⇄ Перевод</button>` : ''}
        </div>
        ${
          open && any
            ? `<div class="details">${u.length ? feed(u, { showWho: false, deletable: isParent() }) : ''}${
                o.r.length ? `<div class="section-label" style="margin:14px 0 6px">Возмещения расходов · ${money(o.refund)}</div>${expMiniList(o.r)}` : ''
              }${o.tr.length ? `<div class="section-label" style="margin:14px 0 6px">Переводы · ${signed(o.net)}</div>${transferList(o.tr, { me: k.id })}` : ''}</div>`
            : ''
        }
      </section>`;
    })
    .join('');

  const pays = [...S.payouts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  v.innerHTML =
    cards +
    `<section class="card"><div class="card-head"><h2 class="card-title">История выплат</h2><span class="card-note">всего ${money(sum(pays))}</span></div>
    ${
      pays.length
        ? `<ul class="feed">${pays
            .map((p) => {
              const m = member(p.memberId);
              return `<li>${avatar(m, 'sm')}<div class="feed-main"><div class="feed-title num">${money(p.amountAg)}</div>
            <div class="feed-meta">${h(m.name)} · ${fmtDate(p.createdAt.slice(0, 10))} · ${payoutWhat(p)}</div></div>
            <button class="btn ghost" data-payview="${h(p.id)}">Детали</button>
            ${isParent() ? `<button class="icon-btn" data-undo="${h(p.id)}" title="Отменить выплату" aria-label="Отменить выплату">↺</button>` : ''}</li>`;
            })
            .join('')}</ul>`
        : `<div class="empty">Выплат ещё не было</div>`
    }</section>` +
    transfersCard(S.transfers);

  $$('[data-toggle]', v).forEach((b) => (b.onclick = () => ((S.openDetails[b.dataset.toggle] = !S.openDetails[b.dataset.toggle]), renderApp())));
  $$('[data-addfor]', v).forEach((b) => (b.onclick = () => openTaskPicker(b.dataset.addfor)));
  $$('[data-payout]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const k = member(b.dataset.payout);
        const o = owedOf(k.id);
        const what = [
          o.e.length ? `${tasksWord(o.e.length)} (${money(o.chores)})` : '',
          o.r.length ? `${refundsWord(o.r.length)} расходов (${money(o.refund)})` : '',
          o.tr.length ? `переводы (${signed(o.net)})` : '',
        ]
          .filter(Boolean)
          .join(', ');
        const debt = o.total < 0;
        const ok = await confirmSheet({
          title: debt ? `${k.name} отдаёт ${money(-o.total)}?` : `Выплатить ${money(o.total)}?`,
          text: debt
            ? `${h(k.name)}: баланс в минусе (${what}). Подтвердите, что долг возвращён — баланс обнулится. Если ошиблись — это можно отменить.`
            : `${h(k.name)} получает деньги за ${what}. Сумма обнулится, записи уйдут в историю выплат. Если ошиблись — выплату можно отменить.`,
          ok: debt ? 'Да, получено' : 'Да, выплачено',
        });
        if (!ok) return;
        try {
          await api('POST', '/api/payouts', { memberId: k.id });
          S.openDetails[k.id] = false;
          await refresh();
          toast(o.total < 0 ? `💸 ${k.name} вернул(а) ${money(-o.total)}` : `💸 ${k.name}: выплачено ${money(o.total)}`);
          confetti(50);
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
  $$('[data-undo]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const p = S.payouts.find((x) => x.id === b.dataset.undo);
        const ok = await confirmSheet({
          title: 'Отменить выплату?',
          text: `${money(p.amountAg)} для ${h(member(p.memberId).name)} снова станут «к выплате».`,
          ok: 'Отменить выплату',
          danger: true,
        });
        if (!ok) return;
        try {
          await api('DELETE', '/api/payouts/' + p.id);
          await refresh();
          toast('Выплата отменена');
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
  bindDeletes(v);
  bindPayView(v);
  bindExpenseActions(v);
  bindTransfers(v);
}

function openTaskPicker(memberId) {
  openSheet(`<h2>Добавить за ${h(member(memberId).name)}</h2><p class="lead">Например, если ребёнок забыл отметить, или бонус за что-то особенное.</p><div data-grid></div>`, (sh) => {
    $('[data-grid]', sh).innerHTML = taskTiles(availableTasks().sort((a, b) => (b.id === 'bonus') - (a.id === 'bonus')));
    bindTaskTiles(sh, memberId);
  });
}

// ================= Настройки (родитель) =================
function viewSettings(v) {
  const tasks = S.tasks.filter((t) => t.type !== 'custom');
  v.innerHTML = `
  <section class="card"><div class="card-head"><h2 class="card-title">Семья</h2></div>
    <form id="fam" class="stack">
      ${S.members
        .map(
          (m) => `<div class="setup-row">${avatar(m)}
          <label><small>Имя</small><input class="input" name="name-${m.id}" value="${h(m.name)}" maxlength="30"></label>
          <label><small>Новый PIN</small><input class="input" name="pin-${m.id}" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="off"></label></div>`
        )
        .join('')}
      <button class="btn primary" type="submit">Сохранить</button>
    </form>
  </section>
  <section class="card"><div class="card-head"><h2 class="card-title">Дела и цены</h2><button class="btn primary" type="button" id="newtask">+ Новое дело</button></div>
    <p class="hint" style="margin:-4px 0 6px">🔥 — сделать дело горящим предложением: оно появится у детей на главной, а после первого выполнения цена вернётся к обычной. Изменения цен не влияют на уже отмеченные дела.</p>
    <form id="prices">
      ${tasks
        .map(
          (t) => `<div class="price-row"><div class="pr-icon">${h(t.icon)}</div>
          <div class="pr-name"><div style="font-weight:600">${h(t.name)}</div>${
            promoOn(t) ? `<div class="hot-tag" style="margin-top:4px">🔥 ${unitLabel(t, t.promo.price)} · ${promoUntil(t)}</div>` : ''
          }</div>
          <div class="row" style="gap:6px;white-space:nowrap"><input class="input small num" name="price-${t.id}" value="${t.price}" inputmode="decimal" aria-label="Цена: ${h(t.name)}"><span class="unit">${
            t.type === 'hourly' ? '₪/ч' : t.type === 'percent' ? '%' : '₪'
          }</span><button type="button" class="flame ${promoOn(t) ? 'on' : ''}" data-promo="${h(t.id)}" title="Горящее предложение" aria-label="Горящее предложение">🔥</button></div>
          <div class="opts">
            <label><span class="switch"><input type="checkbox" name="weekly-${t.id}" ${t.weekly ? 'checked' : ''}><span></span></span>раз в неделю</label>
            <label><span class="switch"><input type="checkbox" name="active-${t.id}" ${t.active ? 'checked' : ''}><span></span></span>активно</label>
            <span class="right row" style="gap:4px">
              ${t.custom ? `<button type="button" class="icon-btn" data-deltask="${h(t.id)}" title="Удалить дело" aria-label="Удалить дело">${I.x}</button>` : ''}
            </span>
          </div></div>`
        )
        .join('')}
      <button class="btn primary" type="submit" style="margin-top:14px">Сохранить цены</button>
    </form>
  </section>
  <section class="card"><div class="card-head"><h2 class="card-title">Переводы</h2></div>
    <form id="overdraft" class="row wrap" style="gap:10px">
      <label class="grow" style="min-width:200px"><span style="font-weight:600;font-size:14px">Допустимый минус для детей</span>
        <span class="hint" style="display:block">Насколько ребёнок может уйти в минус, когда сам переводит деньги. Вы можете записать любой долг без ограничений.</span></label>
      <span class="row" style="gap:6px"><input class="input small num" name="overdraft" inputmode="decimal" value="${h(S.settings.overdraft)}" aria-label="Допустимый минус, ₪"><span class="unit">₪</span>
      <button class="btn primary" type="submit">Сохранить</button></span>
    </form>
  </section>
  <section class="card"><div class="card-head"><h2 class="card-title">Данные</h2></div>
    <p class="hint" style="margin-top:0">Сервер сам делает ежедневные копии. Можно также скачать всё в файл.</p>
    <a class="btn" href="/api/export" download>Скачать резервную копию</a>
  </section>
  <section class="card"><div class="card-head"><h2 class="card-title">Установить на телефон</h2></div>
    <p class="hint" style="margin:0">iPhone: Safari → «Поделиться» → «На экран Домой».<br>Android: Chrome → меню ⋮ → «Добавить на главный экран».</p>
  </section>`;

  $('#newtask').onclick = openNewTask;
  $('#overdraft').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('PUT', '/api/settings', { overdraft: e.target.overdraft.value.replace(',', '.') });
      await refresh();
      toast('Лимит минуса сохранён');
    } catch (err) {
      toast(err.message, true);
    }
  };
  $$('[data-promo]', v).forEach((b) => (b.onclick = () => openPromo(S.tasks.find((t) => t.id === b.dataset.promo))));
  $$('[data-deltask]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const t = S.tasks.find((x) => x.id === b.dataset.deltask);
        const ok = await confirmSheet({
          title: `Удалить «${t.name}»?`,
          text: 'Уже отмеченные дела и выплаты останутся в истории. Если дело может ещё пригодиться — лучше просто выключить его.',
          ok: 'Удалить',
          danger: true,
        });
        if (!ok) return;
        try {
          await api('DELETE', '/api/tasks/' + t.id);
          await refresh();
          toast('Дело удалено');
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
  $('#fam').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      for (const m of S.members) {
        const body = {};
        const name = String(fd.get('name-' + m.id)).trim();
        const pin = String(fd.get('pin-' + m.id)).trim();
        if (name && name !== m.name) body.name = name;
        if (pin) body.pin = pin;
        if (Object.keys(body).length) await api('PUT', '/api/members/' + m.id, body);
      }
      await refresh();
      toast('Сохранено');
    } catch (err) {
      toast(err.message, true);
    }
  };
  $('#prices').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const list = tasks.map((t) => ({
      id: t.id,
      price: String(fd.get('price-' + t.id)).replace(',', '.'),
      weekly: fd.get('weekly-' + t.id) === 'on',
      active: fd.get('active-' + t.id) === 'on',
    }));
    try {
      await api('PUT', '/api/tasks', { tasks: list });
      await refresh();
      toast('Цены обновлены');
    } catch (err) {
      toast(err.message, true);
    }
  };
}

// ================= Новое дело и акции =================
const EMOJI = ['✨', '🧺', '🧽', '🧼', '🪟', '🛏️', '🚿', '🛁', '🗑️', '♻️', '🪴', '🌿', '🐕', '🐈', '🚗', '🔧', '🪛', '💡', '📚', '🎒', '🧸', '🪑', '☕', '🥗', '🧁', '🍰', '🧊', '🧴', '🌸', '🎁', '📬', '🧹'];

function openNewTask() {
  const st = { icon: '✨', type: 'fixed', name: '', price: '', weekly: false };
  const types = [
    ['fixed', 'За раз'],
    ['hourly', 'За час'],
    ['percent', '% от суммы'],
  ];
  const paint = (sh) => {
    $('[data-body]', sh).innerHTML = `
      <div class="newtask-preview"><span>${h(st.icon)}</span><div><b>${h(st.name || 'Новое дело')}</b><div class="hint">${
        st.price ? unitLabel({ type: st.type }, Number(String(st.price).replace(',', '.')) || 0) : 'цена'
      }${st.weekly ? ' · раз в неделю' : ''}</div></div></div>
      <label class="field"><span>Название</span><input class="input" data-name maxlength="40" placeholder="Например: выгулять собаку" value="${h(st.name)}"></label>
      <div class="field"><span>Значок</span><div class="emoji-grid">${EMOJI.map(
        (e) => `<button type="button" class="${st.icon === e ? 'on' : ''}" data-emo="${e}">${e}</button>`
      ).join('')}</div></div>
      <div class="field"><span>Как оплачивается</span><div class="pills">${types
        .map(([k, l]) => `<button type="button" class="pill ${st.type === k ? 'on' : ''}" data-type="${k}">${l}</button>`)
        .join('')}</div></div>
      <label class="field"><span>${st.type === 'percent' ? 'Процент' : st.type === 'hourly' ? 'Цена за час, ₪' : 'Цена, ₪'}</span><input class="input" data-price inputmode="decimal" placeholder="${
        st.type === 'percent' ? '10' : '20'
      }" value="${h(st.price)}"></label>
      <label class="row" style="justify-content:space-between"><span style="font-weight:600;font-size:14px">Не чаще раза в неделю</span><span class="switch"><input type="checkbox" data-weekly ${
        st.weekly ? 'checked' : ''
      }><span></span></span></label>
      <button class="btn primary block" data-save>Добавить дело</button>`;
    $$('[data-emo]', sh).forEach((b) => (b.onclick = () => ((st.icon = b.dataset.emo), paint(sh))));
    $$('[data-type]', sh).forEach((b) => (b.onclick = () => ((st.type = b.dataset.type), paint(sh))));
    $('[data-weekly]', sh).onchange = (e) => ((st.weekly = e.target.checked), paint(sh));
    const name = $('[data-name]', sh);
    name.oninput = () => {
      st.name = name.value;
      $('.newtask-preview b', sh).textContent = st.name || 'Новое дело';
    };
    const price = $('[data-price]', sh);
    price.oninput = () => {
      st.price = price.value;
      $('.newtask-preview .hint', sh).textContent =
        unitLabel({ type: st.type }, Number(String(st.price).replace(',', '.')) || 0) + (st.weekly ? ' · раз в неделю' : '');
    };
    $('[data-save]', sh).onclick = async (e) => {
      e.target.disabled = true;
      try {
        await api('POST', '/api/tasks', st);
        closeSheet();
        toast(`${st.icon} Дело «${st.name.trim()}» добавлено`);
        await refresh();
      } catch (err) {
        toast(err.message, true);
        e.target.disabled = false;
      }
    };
  };
  openSheet(`<h2>Новое дело</h2><p class="lead">Появится у всех сразу после сохранения.</p><div class="stack" data-body></div>`, paint);
}

function openPromo(task) {
  const n = dn(S.today);
  const sat = weekStart(n) + 6;
  const on = promoOn(task);
  const st = {
    price: on ? task.promo.price : task.type === 'percent' ? task.price * 2 : Math.ceil((task.price * 1.5) / 5) * 5,
    until: on ? task.promo.until || '' : '',
    note: on ? task.promo.note || '' : '',
  };
  const untilOpts = [
    ['', 'Без срока'],
    [S.today, 'Только сегодня'],
    [nd(Math.max(n, sat)), 'До конца недели'],
  ];
  const paint = (sh) => {
    $('[data-body]', sh).innerHTML = `
      <div class="field"><span>Акционная цена (обычная — ${unitLabel(task)})</span>
        <input class="input" data-price inputmode="decimal" value="${h(st.price)}"></div>
      <div class="field"><span>Срок</span><div class="pills">${untilOpts
        .map(([d, l]) => `<button type="button" class="pill ${st.until === d ? 'on' : ''}" data-until="${d}">${l}</button>`)
        .join('')}<input type="date" class="input" style="width:auto;padding:6px 10px" min="${S.today}" value="${st.until}" data-untilpick></div></div>
      <label class="field"><span>Сообщение (необязательно)</span><input class="input" data-note maxlength="120" placeholder="Например: к приходу гостей в пятницу" value="${h(st.note)}"></label>
      <p class="hint" style="margin:0">Акция разовая: первый, кто выполнит дело, получит акционную цену, после этого цена вернётся к ${unitLabel(task)}.${
        task.weekly ? ' Ограничение «раз в неделю» на акцию не действует.' : ''
      }</p>
      <button class="btn primary block" data-save>${on ? 'Сохранить' : 'Зажечь 🔥'}</button>
      ${on ? '<button class="btn danger block" data-off>Погасить акцию</button>' : ''}`;
    $$('[data-until]', sh).forEach((b) => (b.onclick = () => ((st.until = b.dataset.until), paint(sh))));
    $('[data-untilpick]', sh).onchange = (e) => ((st.until = e.target.value), paint(sh));
    $('[data-price]', sh).oninput = (e) => (st.price = e.target.value);
    $('[data-note]', sh).oninput = (e) => (st.note = e.target.value);
    $('[data-save]', sh).onclick = async (e) => {
      e.target.disabled = true;
      try {
        await api('PUT', `/api/tasks/${task.id}/promo`, st);
        closeSheet();
        toast(`🔥 «${task.name}» — горящее предложение`);
        await refresh();
      } catch (err) {
        toast(err.message, true);
        e.target.disabled = false;
      }
    };
    const off = $('[data-off]', sh);
    if (off)
      off.onclick = async () => {
        try {
          await api('DELETE', `/api/tasks/${task.id}/promo`);
          closeSheet();
          toast('Акция снята');
          await refresh();
        } catch (err) {
          toast(err.message, true);
        }
      };
  };
  openSheet(
    `<div class="row" style="margin-bottom:6px"><span style="font-size:34px">${h(task.icon)}</span><div><h2>Горящее предложение</h2><div class="hint">${h(task.name)}</div></div></div><div class="stack" style="margin-top:14px" data-body></div>`,
    paint
  );
}

// ================= Дела (наблюдатель) =================
function viewTasks(v) {
  const list = S.tasks.filter((t) => t.active);
  v.innerHTML = `<section class="card"><div class="card-head"><h2 class="card-title">Что можно сделать</h2><span class="card-note">${tasksWord(list.length)}</span></div>
    <ul class="feed">${list
      .map((t) => {
        const lock = weeklyLock(t);
        return `<li><div class="feed-icon">${h(t.icon)}</div><div class="feed-main"><div class="feed-title">${h(t.name)}</div>
        <div class="feed-meta">${
          promoOn(t)
            ? `🔥 <s>${unitLabel(t)}</s> <b class="hot-price">${unitLabel(t, t.promo.price)}</b> · ${promoUntil(t)}`
            : unitLabel(t) + (t.weekly ? ' · раз в неделю' : '')
        }${lock ? ` · 🔒 сделал(а) ${h(lock.who)}, ${fmtDate(lock.entry.date)}` : ''}</div></div></li>`;
      })
      .join('')}</ul></section>`;
}

// ================= Расходы и возмещения =================
function payoutWhat(p) {
  const n = (p.expenseIds || []).length;
  const t = (p.transferIds || []).length;
  return [p.count ? tasksWord(p.count) : '', n ? `${refundsWord(n)} 🧾` : '', t ? `переводы ${signed(p.transferAg || 0)}` : ''].filter(Boolean).join(' + ');
}

function expTitle(x) {
  if (x.title) return x.title;
  if (x.items.length === 1) return x.items[0].desc || expCat(x.items[0].cat).name;
  return `Расходы: ${itemsWord(x.items.length)}`;
}

function expIcon(x) {
  const cats = [...new Set(x.items.map((i) => i.cat))];
  return cats.length === 1 ? expCat(cats[0]).icon : '🧾';
}

function expStatus(x) {
  if (x.payoutId) return '<span class="status paid">Выплачено</span>';
  if (x.status === 'pending') return '<span class="status pend">На проверке</span>';
  if (x.status === 'rejected') return '<span class="status rej">Отклонено</span>';
  return `<span class="status wait">${x.approvedAg < x.totalAg ? 'Частично' : 'Одобрено'}</span>`;
}

function expAmount(x) {
  if (x.status === 'rejected') return `<s class="num">${money(x.totalAg)}</s>`;
  if (x.status === 'approved' && x.approvedAg < x.totalAg) return `<b class="num">${money(x.approvedAg)}</b><s class="num">${money(x.totalAg)}</s>`;
  return `<b class="num">${money(x.status === 'approved' ? x.approvedAg : x.totalAg)}</b>`;
}

// Горизонтальные полоски по категориям — видно, на что ушли деньги
function catBars(items, valueOf = (i) => i.amountAg) {
  const groups = {};
  items.forEach((i) => (groups[i.cat] = (groups[i.cat] || 0) + valueOf(i)));
  const rows = Object.entries(groups).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '';
  const max = rows[0][1];
  return `<div class="cat-bars">${rows
    .map(([c, v]) => {
      const cat = expCat(c);
      return `<div class="cat-bar"><span class="cb-label">${cat.icon} ${h(cat.name)}</span><span class="cb-track"><i style="width:${Math.max(2, (v / max) * 100)}%"></i></span><b class="num">${money(v)}</b></div>`;
    })
    .join('')}</div>`;
}

function itemsTable(x) {
  const decided = x.status === 'approved';
  return `<ul class="exp-lines">${x.items
    .map((i) => {
      const cat = expCat(i.cat);
      const cut = decided && i.approvedAg !== null && i.approvedAg < i.amountAg;
      return `<li><span>${cat.icon}</span><span class="grow">${h(i.desc || cat.name)}${i.desc ? `<small>${h(cat.name)}</small>` : ''}</span>${
        cut ? `<span class="num"><s>${money(i.amountAg)}</s> ${money(i.approvedAg)}</span>` : `<span class="num">${money(i.amountAg)}</span>`
      }</li>`;
    })
    .join('')}</ul>`;
}

function photoThumbs(x) {
  if (!x.photos || !x.photos.length) return '';
  return `<div class="thumbs">${x.photos
    .map((pid) => `<button class="thumb" data-photo="${h(pid)}" aria-label="Открыть фото"><img src="/api/receipts/${h(pid)}" alt="Фото чека" loading="lazy"></button>`)
    .join('')}</div>`;
}

function expCard(x, { showWho = true } = {}) {
  const m = member(x.memberId);
  const multi = x.items.length > 1;
  const mine = x.memberId === S.me.id;
  const actions = [];
  if (isParent() && x.status === 'pending') actions.push(`<button class="btn primary" data-review="${h(x.id)}">Проверить</button>`);
  if (isParent() && x.status !== 'pending' && !x.payoutId) actions.push(`<button class="btn ghost" data-reopen="${h(x.id)}">Вернуть на проверку</button>`);
  if (mine && x.status === 'pending') actions.push(`<button class="btn ghost" data-expdel="${h(x.id)}">Отменить запрос</button>`);
  return `<article class="exp c-${h(m.id)}">
    <div class="exp-head">
      <div class="feed-icon">${expIcon(x)}</div>
      <div class="grow"><div class="feed-title">${h(expTitle(x))}</div>
        <div class="feed-meta">${showWho ? `<span class="dot" style="width:8px;height:8px"></span> ${h(m.name)} · ` : ''}${fmtDate(x.date)}${
          multi ? ` · ${itemsWord(x.items.length)}` : x.items[0].desc ? ` · ${h(expCat(x.items[0].cat).name)}` : ''
        }</div></div>
      <div class="exp-amt">${expAmount(x)}${expStatus(x)}</div>
    </div>
    ${multi ? catBars(x.items) + `<details class="exp-more"><summary>Все позиции</summary>${itemsTable(x)}</details>` : ''}
    ${!multi && x.status === 'approved' && x.approvedAg < x.totalAg ? `<div class="feed-meta">Возмещается ${money(x.approvedAg)} из ${money(x.totalAg)}</div>` : ''}
    ${x.note ? `<div class="exp-note">«${h(x.note)}»</div>` : ''}
    ${photoThumbs(x)}
    ${x.comment ? `<div class="exp-comment">💬 <b>${h(member(x.decidedBy).name)}:</b> ${h(x.comment)}</div>` : ''}
    ${actions.length ? `<div class="pay-actions" style="margin-top:12px">${actions.join('')}</div>` : ''}
  </article>`;
}

function expMiniList(list) {
  return `<ul class="feed">${list
    .map(
      (x) => `<li><div class="feed-icon">${expIcon(x)}</div><div class="feed-main"><div class="feed-title">${h(expTitle(x))}</div>
      <div class="feed-meta">${fmtDate(x.date)}${x.items.length > 1 ? ` · ${itemsWord(x.items.length)}` : ''}${
        x.approvedAg < x.totalAg ? ` · из ${money(x.totalAg)}` : ''
      }</div>${photoThumbs(x)}</div><div class="feed-amt num">+${money(x.approvedAg)}</div></li>`
    )
    .join('')}</ul>`;
}

function bindExpenseActions(v) {
  $$('[data-photo]', v).forEach(
    (b) =>
      (b.onclick = (e) => {
        e.stopPropagation();
        e.preventDefault();
        const lb = document.createElement('div');
        lb.className = 'lightbox';
        lb.setAttribute('role', 'dialog');
        lb.setAttribute('aria-label', 'Фото чека');
        lb.innerHTML = `<img src="/api/receipts/${h(b.dataset.photo)}" alt="Фото чека"><button class="btn" aria-label="Закрыть">Закрыть</button>`;
        lb.onclick = () => lb.remove();
        document.body.appendChild(lb);
      })
  );
  $$('[data-review]', v).forEach((b) => (b.onclick = () => openReview(S.expenses.find((x) => x.id === b.dataset.review))));
  $$('[data-reopen]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          await api('POST', `/api/expenses/${b.dataset.reopen}/reopen`);
          await refresh();
          toast('Запрос снова на проверке');
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
  $$('[data-expdel]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const ok = await confirmSheet({ title: 'Отменить запрос?', text: 'Запрос и прикреплённые фото будут удалены.', ok: 'Отменить запрос', danger: true });
        if (!ok) return;
        try {
          await api('DELETE', '/api/expenses/' + b.dataset.expdel);
          await refresh();
          toast('Запрос отменён');
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
}

function viewExpenses(v) {
  const child = isChild();
  const scope = child ? S.me.id : S.expFilter;
  const all = S.expenses.filter((x) => scope === 'all' || x.memberId === scope).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const pending = all.filter((x) => x.status === 'pending');
  const approved = all.filter((x) => x.status === 'approved' && !x.payoutId);
  const archive = all.filter((x) => x.payoutId || x.status === 'rejected').slice(0, 30);

  // Сводка за текущий месяц
  const month = S.today.slice(0, 7);
  const monthList = all.filter((x) => x.date.slice(0, 7) === month && x.status !== 'rejected');
  const monthItems = monthList.flatMap((x) => x.items);
  const asked = sumTotal(monthList);
  const got = sumApproved(monthList.filter((x) => x.status === 'approved'));
  const [y, mo] = month.split('-').map(Number);
  const monthName = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'][mo - 1];

  const filter = child
    ? ''
    : `<div class="row"><div class="seg"><button data-ef="all" class="${S.expFilter === 'all' ? 'on' : ''}">Все</button>${kids()
        .map((k) => `<button data-ef="${h(k.id)}" class="${S.expFilter === k.id ? 'on' : ''}">${h(k.name)}</button>`)
        .join('')}</div></div>`;

  const section = (title, list, note = '', empty = '') =>
    list.length || empty
      ? `<div class="section-label">${title}${note ? ` <span style="text-transform:none;letter-spacing:0;font-weight:500">· ${note}</span>` : ''}</div>${
          list.length ? list.map((x) => expCard(x, { showWho: !child })).join('') : `<div class="card empty">${empty}</div>`
        }`
      : '';

  v.innerHTML = `
    ${
      child
        ? `<section class="card exp-intro"><div class="row"><div class="grow"><h2 class="card-title">Потратил(а) свои деньги на семью?</h2>
          <div class="hint" style="margin-top:4px">Квартира, счета, продукты, проездной, выписка по карте — отправь запрос, ${h(parentName())} проверит и добавит сумму к выплате.</div></div></div>
          <button class="btn primary block" style="margin-top:14px" id="newexp">+ Запрос на возмещение</button></section>`
        : filter
    }
    <section class="card"><div class="card-head"><h2 class="card-title">${monthName[0].toUpperCase() + monthName.slice(1)} ${y}</h2><span class="card-note">${
      child ? 'мои расходы' : scope === 'all' ? 'вся семья' : h(member(scope).name)
    }</span></div>
      <div class="split" style="margin-top:0"><div class="split-item"><div><b class="num">${money(asked)}</b><span>запрошено</span></div></div>
        <div class="split-item"><div><b class="num">${money(got)}</b><span>одобрено</span></div></div></div>
      ${monthItems.length ? `<div style="margin-top:14px">${catBars(monthItems)}</div>` : `<div class="empty">В этом месяце расходов нет</div>`}
    </section>
    ${section(isParent() ? 'Ждут проверки' : 'На проверке', pending, pending.length ? money(sumTotal(pending)) : '', isParent() ? 'Новых запросов нет 🎉' : '')}
    ${section('Одобрено — ждёт выплаты', approved, approved.length ? money(sumApproved(approved)) : '')}
    ${section('Архив', archive)}`;

  $$('[data-ef]', v).forEach((b) => (b.onclick = () => ((S.expFilter = b.dataset.ef), renderApp())));
  const nb = $('#newexp', v);
  if (nb) nb.onclick = () => openExpenseSheet();
  bindExpenseActions(v);
}

async function toJpeg(file, max = 1600, q = 0.75) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Не удалось открыть фото'));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const EXP_TEMPLATES = [
  { label: '🏠 Квартира', cat: 'rent' },
  { label: '💡 Электричество', cat: 'electricity' },
  { label: '🛒 Продукты', cat: 'groceries' },
  { label: '🚌 Проездной', cat: 'transport', desc: 'Проездной' },
  { label: '👟 Одежда', cat: 'clothes' },
  { label: '💳 Выписка по карте', cat: 'card', multi: true },
];

function openExpenseSheet(prefill = {}) {
  const newItem = (cat = 'other', desc = '', amount = '') => ({ cat, desc, amount });
  const st = {
    title: prefill.title || '',
    date: prefill.date || S.today,
    note: '',
    items: prefill.items || [newItem()],
    photos: [],
  };
  const n = dn(S.today);
  const total = () => st.items.reduce((s, i) => s + (Number(String(i.amount).replace(',', '.')) || 0), 0);
  const catOptions = (sel) => EXP_CATS.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${c.icon} ${h(c.name)}</option>`).join('');

  const paint = (sh) => {
    const box = $('[data-body]', sh);
    box.innerHTML = `
      <div class="field"><span>Быстрый старт</span><div class="pills">${EXP_TEMPLATES.map(
        (t, i) => `<button type="button" class="pill" data-tpl="${i}">${t.label}</button>`
      ).join('')}</div></div>
      <label class="field"><span>Название (необязательно)</span><input class="input" data-title maxlength="60" placeholder="Например: Мастеркард, ноябрь" value="${h(st.title)}"></label>
      <div class="field"><span>${st.items.length > 1 ? 'Позиции' : 'На что потрачено'}</span>
        <div class="exp-rows">${st.items
          .map(
            (it, i) => `<div class="exp-row">
            <select class="input" data-cat="${i}" aria-label="Категория">${catOptions(it.cat)}</select>
            <input class="input num" data-amt="${i}" inputmode="decimal" placeholder="₪" value="${h(it.amount)}" aria-label="Сумма">
            ${st.items.length > 1 ? `<button type="button" class="icon-btn" data-rm="${i}" aria-label="Убрать позицию">${I.x}</button>` : '<span></span>'}
            <input class="input exp-desc" data-desc="${i}" maxlength="120" placeholder="Что именно (необязательно)" value="${h(it.desc)}">
          </div>`
          )
          .join('')}</div>
        <button type="button" class="btn ghost" data-additem style="justify-self:start">+ Ещё позиция</button>
      </div>
      <div class="field"><span>Когда</span><div class="pills">${[
        [S.today, 'Сегодня'],
        [nd(n - 1), 'Вчера'],
      ]
        .map(([d, l]) => `<button type="button" class="pill ${st.date === d ? 'on' : ''}" data-date="${d}">${l}</button>`)
        .join('')}<input type="date" class="input" style="width:auto;padding:6px 10px" value="${st.date}" max="${S.today}" min="${nd(n - 120)}" data-datepick></div></div>
      <div class="field"><span>Фото чека или выписки (до 3)</span>
        <div class="thumbs">${st.photos
          .map((p, i) => `<span class="thumb"><img src="${p}" alt=""><button type="button" data-rmphoto="${i}" aria-label="Убрать фото">${I.x}</button></span>`)
          .join('')}${
      st.photos.length < 3
        ? `<label class="thumb add">📷<span>Добавить</span><input type="file" accept="image/*" multiple data-file class="sr-only"></label>`
        : ''
    }</div></div>
      <label class="field"><span>Комментарий (увидит ${h(parentName())}, необязательно)</span><textarea class="input" data-note maxlength="300">${h(st.note)}</textarea></label>
      <div class="total-line"><span>К возмещению</span><b class="num" data-total>${money(Math.round(total() * 100))}</b></div>
      <button class="btn primary block" data-save>Отправить на проверку</button>`;

    const upTotal = () => ($('[data-total]', box).textContent = money(Math.round(total() * 100)));
    $('[data-title]', box).oninput = (e) => (st.title = e.target.value);
    $('[data-note]', box).oninput = (e) => (st.note = e.target.value);
    $$('[data-cat]', box).forEach((el) => (el.onchange = () => (st.items[el.dataset.cat].cat = el.value)));
    $$('[data-amt]', box).forEach(
      (el) =>
        (el.oninput = () => {
          st.items[el.dataset.amt].amount = el.value;
          upTotal();
        })
    );
    $$('[data-desc]', box).forEach((el) => (el.oninput = () => (st.items[el.dataset.desc].desc = el.value)));
    $$('[data-rm]', box).forEach((b) => (b.onclick = () => (st.items.splice(Number(b.dataset.rm), 1), paint(sh))));
    $('[data-additem]', box).onclick = () => {
      const last = st.items[st.items.length - 1];
      st.items.push(newItem(last ? last.cat : 'other'));
      paint(sh);
      const amts = $$('[data-amt]', box);
      amts[amts.length - 1].focus();
    };
    $$('[data-tpl]', box).forEach(
      (b) =>
        (b.onclick = () => {
          const t = EXP_TEMPLATES[Number(b.dataset.tpl)];
          const filled = st.items.filter((i) => i.amount || i.desc);
          if (t.multi) {
            st.title = st.title || 'Выписка по карте';
            if (!filled.length) st.items = [newItem('groceries'), newItem('transport'), newItem('fun')];
          } else if (filled.length <= 1) {
            st.items = [newItem(t.cat, t.desc || (filled[0] && filled[0].desc) || '', (filled[0] && filled[0].amount) || '')];
          } else st.items.push(newItem(t.cat, t.desc || ''));
          paint(sh);
        })
    );
    $$('[data-date]', box).forEach((b) => (b.onclick = () => ((st.date = b.dataset.date), paint(sh))));
    $('[data-datepick]', box).onchange = (e) => e.target.value && ((st.date = e.target.value), paint(sh));
    $$('[data-rmphoto]', box).forEach((b) => (b.onclick = () => (st.photos.splice(Number(b.dataset.rmphoto), 1), paint(sh))));
    const file = $('[data-file]', box);
    if (file)
      file.onchange = async () => {
        for (const f of [...file.files].slice(0, 3 - st.photos.length)) {
          try {
            st.photos.push(await toJpeg(f));
          } catch (err) {
            toast(err.message, true);
          }
        }
        paint(sh);
      };
    $('[data-save]', box).onclick = async (e) => {
      const items = st.items.filter((i) => i.amount || i.desc);
      if (!items.length) return toast('Укажите хотя бы одну сумму', true);
      e.target.disabled = true;
      e.target.textContent = 'Отправляю…';
      try {
        await api('POST', '/api/expenses', { title: st.title, date: st.date, note: st.note, items, photos: st.photos });
        closeSheet();
        toast(`🧾 Запрос на ${money(Math.round(total() * 100))} отправлен`);
        S.tab = 'expenses';
        await refresh();
      } catch (err) {
        toast(err.message, true);
        e.target.disabled = false;
        e.target.textContent = 'Отправить на проверку';
      }
    };
  };
  openSheet(`<h2>Запрос на возмещение</h2><p class="lead">Одна трата или сразу много мелких — каждую позицию можно отнести к своей категории.</p><div class="stack" data-body></div>`, paint);
}

function openReview(x) {
  const m = member(x.memberId);
  const st = { items: x.items.map((i) => ({ id: i.id, on: true, val: i.amountAg / 100 })), comment: '' };
  const approved = () => Math.round(st.items.reduce((s, i) => s + (i.on ? Number(String(i.val).replace(',', '.')) || 0 : 0), 0) * 100);
  const paint = (sh) => {
    const box = $('[data-body]', sh);
    box.innerHTML = `
      <div class="row">${avatar(m)}<div class="grow"><b>${h(m.name)}</b><div class="hint">${fmtDate(x.date, { rel: false })} · отправлено ${fmtDate(
      x.createdAt.slice(0, 10)
    )}</div></div><b class="num" style="font-size:18px">${money(x.totalAg)}</b></div>
      ${x.note ? `<div class="exp-note">«${h(x.note)}»</div>` : ''}
      ${photoThumbs(x)}
      <div class="field"><span>Сколько возместить</span><div class="pills">
        <button type="button" class="pill" data-all="1">Всё 100%</button><button type="button" class="pill" data-all="0.5">Всё 50%</button></div></div>
      <div class="review-rows">${x.items
        .map((it, i) => {
          const cat = expCat(it.cat);
          const r = st.items[i];
          return `<div class="review-row ${r.on ? '' : 'off'}">
            <label class="switch"><input type="checkbox" data-on="${i}" ${r.on ? 'checked' : ''}><span></span></label>
            <div class="grow"><div style="font-weight:600">${cat.icon} ${h(it.desc || cat.name)}</div><div class="hint">${it.desc ? h(cat.name) + ' · ' : ''}запрошено ${money(it.amountAg)}</div></div>
            <div class="row" style="gap:4px"><button type="button" class="pill" data-half="${i}" ${r.on ? '' : 'disabled'}>½</button>
            <input class="input small num" data-val="${i}" inputmode="decimal" value="${r.on ? h(r.val) : 0}" ${r.on ? '' : 'disabled'}></div>
          </div>`;
        })
        .join('')}</div>
      <label class="field"><span>Комментарий (увидит ${h(m.name)})</span><input class="input" data-comment maxlength="300" placeholder="Например: кроссовки — половину, остальное сам(а)" value="${h(
        st.comment
      )}"></label>
      <div class="total-line"><span>Возместить</span><b class="num" data-appr>${money(approved())}</b></div>
      <button class="btn primary block" data-approve>Подтвердить — добавить к выплате</button>
      <button class="btn danger block" data-reject>Отклонить</button>`;
    const up = () => ($('[data-appr]', box).textContent = money(approved()));
    $$('[data-on]', box).forEach((el) => (el.onchange = () => ((st.items[el.dataset.on].on = el.checked), paint(sh))));
    $$('[data-val]', box).forEach(
      (el) =>
        (el.oninput = () => {
          const it = x.items[el.dataset.val];
          let v = Number(el.value.replace(',', '.')) || 0;
          if (v * 100 > it.amountAg) {
            v = it.amountAg / 100;
            el.value = v;
          }
          st.items[el.dataset.val].val = v;
          up();
        })
    );
    $$('[data-half]', box).forEach(
      (b) => (b.onclick = () => ((st.items[b.dataset.half].val = Math.round(x.items[b.dataset.half].amountAg / 2) / 100), paint(sh)))
    );
    $$('[data-all]', box).forEach(
      (b) =>
        (b.onclick = () => {
          const k = Number(b.dataset.all);
          st.items.forEach((r, i) => ((r.on = true), (r.val = Math.round(x.items[i].amountAg * k) / 100)));
          paint(sh);
        })
    );
    $('[data-comment]', box).oninput = (e) => (st.comment = e.target.value);
    const decide = async (action, btn) => {
      btn.disabled = true;
      try {
        await api('POST', `/api/expenses/${x.id}/decision`, {
          action,
          comment: st.comment,
          items: st.items.map((r) => ({ id: r.id, approved: r.on ? r.val : 0 })),
        });
        closeSheet();
        toast(action === 'approve' ? `✅ ${m.name}: ${money(approved())} добавлено к выплате` : 'Запрос отклонён');
        await refresh();
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    };
    $('[data-approve]', box).onclick = (e) => decide('approve', e.target);
    $('[data-reject]', box).onclick = (e) => decide('reject', e.target);
    bindExpenseActions(box);
  };
  openSheet(`<h2>${expIcon(x)} ${h(expTitle(x))}</h2><p class="lead">Проверьте позиции и решите, сколько возместить.</p><div class="stack" data-body></div>`, paint);
}

// ================= Переводы =================
function transferRow(t, { me, readonly = false } = {}) {
  const f = member(t.from);
  const to = member(t.to);
  const sign = me ? (t.to === me ? 1 : t.from === me ? -1 : 0) : 0;
  const status =
    t.status === 'pending'
      ? '<span class="status pend">Ждёт ответа</span>'
      : t.status === 'declined'
      ? '<span class="status rej">Отклонён</span>'
      : t.fromPayoutId || t.toPayoutId
      ? '<span class="status paid">Учтён в выплате</span>'
      : '';
  const settled = t.fromPayoutId || t.toPayoutId;
  const canCancel =
    !readonly && !settled && t.status !== 'declined' && (isParent() || (t.createdBy === S.me.id && (t.status === 'pending' || t.from === S.me.id)));
  const author = t.createdBy !== t.from && t.createdBy !== t.to ? ` · записал(а) ${h(member(t.createdBy).name)}` : '';
  return `<li class="tr-row">
    <div class="tr-pair"><span class="avatar sm c-${h(f.id)}">${h(f.name[0])}</span><span class="tr-arrow" aria-hidden="true">→</span><span class="avatar sm c-${h(to.id)}">${h(to.name[0])}</span></div>
    <div class="feed-main"><div class="feed-title">${h(f.name)} → ${h(to.name)}</div>
      <div class="feed-meta">${fmtDate(t.createdAt.slice(0, 10))}${t.note ? ` · ${h(t.note)}` : ''}${author}</div>${status ? `<div style="margin-top:4px">${status}</div>` : ''}</div>
    <div class="feed-amt num ${t.status !== 'done' ? 'paid' : sign < 0 ? 'neg' : ''}">${sign ? signed(sign * t.amountAg) : money(t.amountAg)}</div>
    ${canCancel ? `<button class="icon-btn" data-trdel="${h(t.id)}" aria-label="Отменить перевод" title="Отменить перевод">${I.x}</button>` : ''}
  </li>`;
}

function transferList(list, opts = {}) {
  return `<ul class="feed">${list.map((t) => transferRow(t, opts)).join('')}</ul>`;
}

function transfersCard(list, opts = {}) {
  const shown = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
  return `<section class="card"><div class="card-head"><h2 class="card-title">Переводы</h2>${
    isViewer() ? `<span class="card-note">${shown.length}</span>` : '<button class="btn ghost" data-transfer>⇄ Новый перевод</button>'
  }</div>
    ${shown.length ? transferList(shown, opts) : '<div class="empty">Переводов пока не было. Договорились на словах — запишите здесь.</div>'}</section>`;
}

function transferRequestsCard() {
  const toAnswer = S.transfers.filter((t) => t.status === 'pending' && t.from === S.me.id);
  const mine = S.transfers.filter((t) => t.status === 'pending' && t.to === S.me.id);
  if (!toAnswer.length && !mine.length) return '';
  return `<section class="card tr-requests"><div class="card-head"><h2 class="card-title">⇄ Запросы на перевод</h2></div>
    ${toAnswer
      .map(
        (t) => `<div class="tr-ask">${avatar(member(t.to))}<div class="grow"><b>${h(member(t.to).name)} просит ${money(t.amountAg)}</b>${
          t.note ? `<div class="hint">«${h(t.note)}»</div>` : ''
        }<div class="hint">${fmtDate(t.createdAt.slice(0, 10))}</div></div>
        <div class="row" style="gap:6px"><button class="btn ghost" data-trno="${h(t.id)}">Нет</button><button class="btn primary" data-tryes="${h(t.id)}">Перевести</button></div></div>`
      )
      .join('')}
    ${mine.length ? `<div class="section-label" style="margin:10px 0 0">Ты попросил(а)</div>${transferList(mine, { me: S.me.id })}` : ''}
  </section>`;
}

function bindTransfers(v) {
  $$('[data-transfer]', v).forEach((b) => (b.onclick = () => openTransfer(b.dataset.transfer || null)));
  $$('[data-tryes],[data-trno]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const id = b.dataset.tryes || b.dataset.trno;
        b.disabled = true;
        try {
          await api('POST', `/api/transfers/${id}/answer`, { accept: !!b.dataset.tryes });
          await refresh();
          toast(b.dataset.tryes ? '⇄ Перевод сделан' : 'Запрос отклонён');
        } catch (err) {
          toast(err.message, true);
          b.disabled = false;
        }
      })
  );
  $$('[data-trdel]', v).forEach(
    (b) =>
      (b.onclick = async () => {
        const t = S.transfers.find((x) => x.id === b.dataset.trdel);
        const ok = await confirmSheet({
          title: 'Отменить перевод?',
          text: `${h(member(t.from).name)} → ${h(member(t.to).name)}: ${money(t.amountAg)}. Балансы вернутся как были.`,
          ok: 'Отменить перевод',
          danger: true,
        });
        if (!ok) return;
        try {
          await api('DELETE', '/api/transfers/' + t.id);
          await refresh();
          toast('Перевод отменён');
        } catch (err) {
          toast(err.message, true);
        }
      })
  );
}

function openTransfer(kidId) {
  const all = players();
  const parent = all.find((m) => m.role === 'parent');
  const others = all.filter((m) => m.id !== S.me.id);
  const st = isParent()
    ? { from: parent.id, to: kidId || (kids()[0] || parent).id, amount: '', note: '' }
    : { from: S.me.id, to: (others.find((m) => m.role === 'child') || others[0]).id, amount: '', note: '' };
  const amountAg = () => Math.round((Number(String(st.amount).replace(',', '.')) || 0) * 100);
  const limitAg = Math.round((Number(S.settings.overdraft) || 0) * 100);

  const explain = () => {
    const f = member(st.from);
    const t = member(st.to);
    const a = amountAg();
    if (st.from === st.to) return { text: 'Выберите двух разных людей.', ok: false };
    if (!isParent() && st.from !== S.me.id && st.to !== S.me.id)
      return { text: 'Можно отдать из своего баланса или попросить деньги себе.', ok: false };
    let text;
    let warn = '';
    if (!isParent() && st.to === S.me.id) text = `Это запрос: ${h(f.name)} получит уведомление и должен(на) подтвердить.`;
    else if (f.role === 'parent') text = `${h(t.name)} получит эту сумму к выплате.`;
    else if (t.role === 'parent') text = `${h(f.name)} отдаёт эту сумму из своего баланса${isParent() ? '. Можно уйти в минус — тогда это долг' : ''}.`;
    else text = `${h(f.name)} → ${h(t.name)}: деньги перейдут сразу.`;
    if (f.role === 'child' && a) {
      const after = owedOf(f.id).total - a;
      warn = `${h(f.name)}: баланс после перевода — <b class="num">${after < 0 ? '−' : ''}${money(Math.abs(after))}</b>`;
      if (after < 0) warn += ' — это минус (долг)';
      if (!isParent() && st.from === S.me.id && after < -limitAg) return { text, warn: `${warn}. Больше разрешённого минуса (${money(limitAg)}).`, ok: false, err: true };
    }
    return { text, warn, ok: a > 0 };
  };

  const paint = (sh) => {
    const box = $('[data-body]', sh);
    const ex = explain();
    const pills = (key) =>
      all
        .map((m) => `<button type="button" class="pill who-pill ${st[key] === m.id ? 'on' : ''}" data-${key}="${h(m.id)}">${avatar(m, 'sm')}${h(m.name)}</button>`)
        .join('');
    const asking = !isParent() && st.to === S.me.id;
    box.innerHTML = `
      <div class="field"><span>От кого</span><div class="pills">${pills('from')}</div></div>
      <div class="row" style="justify-content:center"><button type="button" class="btn ghost" data-swap aria-label="Поменять местами">⇅ Поменять местами</button></div>
      <div class="field"><span>Кому</span><div class="pills">${pills('to')}</div></div>
      <label class="field"><span>Сумма, ₪</span><input class="input num" data-amount inputmode="decimal" placeholder="например, 50" value="${h(st.amount)}"></label>
      <label class="field"><span>За что (необязательно)</span><input class="input" data-note maxlength="200" placeholder="Например: договорились за кино" value="${h(st.note)}"></label>
      <div class="tr-explain ${ex.err ? 'err' : ''}" data-explain>${ex.text}${ex.warn ? `<br>${ex.warn}` : ''}</div>
      <button class="btn primary block" data-save ${ex.ok ? '' : 'disabled'}>${asking ? 'Попросить' : 'Перевести'}${amountAg() ? ' ' + money(amountAg()) : ''}</button>`;
    $$('[data-from]', box).forEach((b) => (b.onclick = () => ((st.from = b.dataset.from), paint(sh))));
    $$('[data-to]', box).forEach((b) => (b.onclick = () => ((st.to = b.dataset.to), paint(sh))));
    $('[data-swap]', box).onclick = () => (([st.from, st.to] = [st.to, st.from]), paint(sh));
    const am = $('[data-amount]', box);
    am.oninput = () => {
      st.amount = am.value;
      const e2 = explain();
      $('[data-explain]', box).innerHTML = `${e2.text}${e2.warn ? `<br>${e2.warn}` : ''}`;
      $('[data-explain]', box).classList.toggle('err', !!e2.err);
      const btn = $('[data-save]', box);
      btn.disabled = !e2.ok;
      btn.textContent = `${asking ? 'Попросить' : 'Перевести'}${amountAg() ? ' ' + money(amountAg()) : ''}`;
    };
    $('[data-note]', box).oninput = (e) => (st.note = e.target.value);
    $('[data-save]', box).onclick = async (e) => {
      e.target.disabled = true;
      try {
        const r = await api('POST', '/api/transfers', { from: st.from, to: st.to, amount: st.amount, note: st.note });
        closeSheet();
        toast(r.transfer.status === 'pending' ? `⇄ Запрос отправлен ${member(st.from).name}` : `⇄ ${member(st.from).name} → ${member(st.to).name}: ${money(amountAg())}`);
        await refresh();
      } catch (err) {
        toast(err.message, true);
        e.target.disabled = false;
      }
    };
  };
  openSheet(
    `<h2>⇄ Перевод</h2><p class="lead">Если дома договорились на словах — переведите сумму с одного баланса на другой.</p><div class="stack" data-body></div>`,
    paint
  );
}

// ================= Что нового =================
const RELEASES = [
  {
    v: 4,
    items: {
      all: ['⇄ <b>Переводы.</b> Деньги можно передать с одного баланса на другой в любую сторону — например, если дома договорились на словах.'],
      child: [
        'Отдать из своего баланса сестре, брату или папе можно сразу, а попросить — с подтверждением того, кто платит. Кнопка «⇄ Перевод» на главной.',
        'Баланс может уйти в небольшой минус — тогда это долг папе, он закроется при следующей выплате.',
      ],
      parent: [
        'Вы записываете любой перевод сразу, в том числе «Дима должен папе 50 ₪». Кнопка «⇄ Перевод» на главной и в «Выплатах».',
        'Если баланс ребёнка в минусе, кнопка выплаты становится «Получено — обнулить». Допустимый минус для детей — в «Настройках».',
      ],
      viewer: ['Все переводы видны в разделе «Выплаты».'],
      tail: ['Текст стал контрастнее, кнопки — крупнее, всё удобно и с клавиатуры.'],
    },
  },
];
const LATEST = RELEASES[RELEASES.length - 1].v;

function newsCard() {
  const seen = Math.max(S.me.seenVersion || 0, LATEST - 1);
  const fresh = RELEASES.filter((r) => r.v > seen);
  if (!fresh.length) return '';
  const role = isParent() ? 'parent' : isViewer() ? 'viewer' : 'child';
  const items = fresh.flatMap((r) => [...(r.items.all || []), ...(r.items[role] || []), ...(r.items.tail || [])]);
  return `<section class="card news" aria-labelledby="news-title">
    <div class="card-head"><h2 class="card-title" id="news-title">✨ Что нового</h2></div>
    <ul class="news-list">${items.map((x) => `<li>${x}</li>`).join('')}</ul>
    <button class="btn primary" data-news-ok>Понятно</button>
  </section>`;
}

function bindNews(v) {
  const b = $('[data-news-ok]', v);
  if (!b) return;
  b.onclick = async () => {
    S.me.seenVersion = LATEST;
    const card = b.closest('.news');
    card.classList.add('leaving');
    setTimeout(() => card.remove(), 220);
    api('PUT', '/api/me/seen', { version: LATEST }).catch(() => {});
  };
}

// ================= Мелкие радости =================
function daypart() {
  const hr = new Date().getHours();
  if (hr >= 5 && hr < 11) return 'morning';
  if (hr >= 11 && hr < 17) return 'day';
  if (hr >= 17 && hr < 22) return 'evening';
  return 'night';
}

function confetti(n = 40) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['var(--m-daughter)', 'var(--m-son)', 'var(--accent)', 'var(--gold)', 'var(--m-mom)'];
  const box = document.createElement('div');
  box.className = 'confetti';
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    const size = 5 + Math.random() * 6;
    p.style.cssText = `left:${50 + (Math.random() - 0.5) * 30}%;width:${size}px;height:${size * (Math.random() < 0.5 ? 1 : 1.8)}px;background:${
      colors[i % colors.length]
    };border-radius:${Math.random() < 0.5 ? '50%' : '3px'};--x:${(Math.random() - 0.5) * 520}px;--y:${-(240 + Math.random() * 320)}px;--r:${
      (Math.random() - 0.5) * 900
    }deg;animation-delay:${Math.random() * 120}ms;animation-duration:${1300 + Math.random() * 700}ms`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2400);
}

// ================= Профиль =================
function openProfile() {
  openSheet(
    `<div class="row">${avatar(S.me, 'lg')}<div><h2>${h(S.me.name)}</h2><div class="hint">${isParent() ? 'Глава семьи' : isViewer() ? 'Наблюдатель — смотрит и болеет' : 'Участник'}</div></div></div>
    <form class="stack" style="margin-top:18px" id="pinform">
      <div class="section-label" style="margin:0">Сменить PIN</div>
      ${isParent() ? '' : `<input class="input" name="old" inputmode="numeric" maxlength="4" placeholder="Текущий PIN" autocomplete="off">`}
      <input class="input" name="pin" inputmode="numeric" maxlength="4" placeholder="Новый PIN (4 цифры)" autocomplete="off">
      <button class="btn" type="submit">Сменить PIN</button>
    </form>
    <div class="row" style="margin-top:18px"><button class="btn danger block" id="logout">Выйти</button></div>`,
    (sh) => {
      $('#logout', sh).onclick = async () => {
        await api('POST', '/api/logout').catch(() => {});
        closeSheet();
        S.me = null;
        stopEvents();
        boot();
      };
      $('#pinform', sh).onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api('PUT', '/api/members/' + S.me.id, { pin: fd.get('pin'), oldPin: fd.get('old') });
          closeSheet();
          toast('PIN изменён');
        } catch (err) {
          toast(err.message, true);
        }
      };
    }
  );
}

// ================= Живые обновления =================
let es = null;
function startEvents() {
  if (es) return;
  es = new EventSource('/api/events');
  es.addEventListener('change', async (ev) => {
    const data = JSON.parse(ev.data);
    await refresh();
    if (data.by === S.me.id) return;
    const who = member(data.by).name;
    if (data.kind === 'entry') toast((data.promo ? '🔥 ' : '') + `${who === member(data.memberId).name ? who : `${who} → ${member(data.memberId).name}`}: ${data.text} +${money(data.amountAg)}`);
    if (data.kind === 'payout' && data.memberId === S.me.id) {
      toast(`💸 Выплата: ${money(data.amountAg)}!`);
      confetti(60);
    }
    const nm = (id) => member(id).name;
    if (data.kind === 'transfer') {
      if (data.status === 'pending' && data.from === S.me.id) toast(`⇄ ${nm(data.to)} просит ${money(data.amountAg)} — ответь на главной`);
      else if (data.status === 'done' && data.to === S.me.id) toast(`⇄ +${money(data.amountAg)} от ${nm(data.from)}`);
      else if (data.status === 'done' && data.from === S.me.id) toast(`⇄ ${who} записал(а) перевод ${nm(data.from)} → ${nm(data.to)}: ${money(data.amountAg)}`);
      else if (data.status === 'done' && !isChild()) toast(`⇄ ${nm(data.from)} → ${nm(data.to)}: ${money(data.amountAg)}`);
    }
    if (data.kind === 'transfer-answer' && data.to === S.me.id)
      toast(data.status === 'done' ? `✅ ${nm(data.from)} подтвердил(а) перевод ${money(data.amountAg)}` : `${nm(data.from)} отклонил(а) запрос на ${money(data.amountAg)}`, data.status !== 'done');
    if (data.kind === 'expense' && !isChild()) toast(`🧾 ${who}: запрос на возмещение ${money(data.amountAg)}`);
    if (data.kind === 'expense-decided' && data.memberId === S.me.id) {
      if (data.status === 'approved') {
        toast(data.amountAg < data.totalAg ? `✅ ${who} возместит ${money(data.amountAg)} из ${money(data.totalAg)}` : `✅ ${who} одобрил(а) возмещение ${money(data.amountAg)}`);
        confetti(30);
      } else toast(`Запрос на возмещение ${money(data.totalAg)} отклонён`, true);
    }
    if (data.kind === 'promo') toast(`🔥 Горящее предложение: ${data.text} — ${unitLabel({ type: data.type }, data.price)}`);
    if (data.kind === 'react' && data.on && data.memberId === S.me.id) toast(`${who}: ${data.emoji} за «${data.text}»`);
  });
  es.onerror = () => {
    // браузер переподключится сам; если сессия закончилась — вернёмся на вход
    api('GET', '/api/state').catch((e) => e.status === 401 && (stopEvents(), boot()));
  };
}
function stopEvents() {
  es && es.close();
  es = null;
}

async function refresh() {
  const st = await api('GET', '/api/state');
  Object.assign(S, st);
  if (!$('.overlay')) renderApp();
  else pendingRender = true;
}
let pendingRender = false;
new MutationObserver(() => {
  if (pendingRender && !$('.overlay')) {
    pendingRender = false;
    renderApp();
  }
}).observe(document.body, { childList: true });

let resizeT;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => S.me && S.tab === 'stats' && renderApp(), 200);
});
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && S.me && refresh().catch(() => {}));

// ================= Старт =================
async function boot() {
  try {
    S.pub = await api('GET', '/api/public');
    S.today = S.pub.today;
  } catch {
    root.innerHTML = `<div class="center-screen"><div class="login"><h1>Нет связи</h1><p class="lead">Не удаётся связаться с сервером.</p><button class="btn primary" onclick="location.reload()">Повторить</button></div></div>`;
    return;
  }
  if (!S.pub.setupDone) return renderSetup();
  try {
    Object.assign(S, await api('GET', '/api/state'));
    renderApp();
    startEvents();
  } catch (e) {
    if (e.status === 401) renderLogin();
    else toast(e.message, true);
  }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
