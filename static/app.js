const groupsEl = document.getElementById('groups');
const doneListEl = document.getElementById('done-list');
const doneEl = document.getElementById('done');
const doneCountEl = document.getElementById('done-count');
const doneToggleEl = document.getElementById('done-toggle');
const doneBodyEl = document.getElementById('done-body');
const countEl = document.getElementById('count');
const emptyEl = document.getElementById('empty');
const clearBtn = document.getElementById('clear-checked');
const chipEl = document.getElementById('user-chip');
const pickerEl = document.getElementById('picker');
const pickerBackEl = document.getElementById('picker-back');
const userGridEl = document.getElementById('user-grid');
const scrimEl = document.getElementById('sheet-scrim');
const sheetEl = document.getElementById('user-sheet');
const userNameEl = document.getElementById('user-name');
const swatchesEl = document.getElementById('swatches');
const sheetErrorEl = document.getElementById('sheet-error');
const catScrimEl = document.getElementById('cat-scrim');
const catSheetEl = document.getElementById('cat-sheet');
const catTitleEl = document.getElementById('cat-title');
const catHintEl = document.getElementById('cat-hint');
const catChipsEl = document.getElementById('cat-chips');
const addInput = document.getElementById('add-name');
const acEl = document.getElementById('ac');
const acAlwaysEl = document.getElementById('ac-always');
const acChipsEl = document.getElementById('ac-chips');
const acListEl = document.getElementById('ac-list');

// מצב כהה/בהיר: נשמר במכשיר הזה בלבד. המצב ההתחלתי נקבע בסקריפט שב-index.html.
const themeBtn = document.getElementById('theme-btn');
// צבע שורת המערכת: כמו הכותרת (במצב חנות בהיר הכותרת טורקיז כהה)
function updateThemeColor() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const store = document.body.classList.contains('store');
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f1718' : store ? '#0b4f52' : '#0f7c80';
}
function applyTheme(dark) {
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  updateThemeColor();
  themeBtn.setAttribute('aria-label', dark ? 'מצב בהיר' : 'מצב כהה');
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {}
}
themeBtn.setAttribute('aria-label', document.documentElement.dataset.theme === 'dark' ? 'מצב בהיר' : 'מצב כהה');
themeBtn.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme !== 'dark'));

// "נקנו" מקופל (#4): מתחיל סגור, ומה שנבחר נשמר במכשיר הזה בלבד
function setDoneOpen(open, save) {
  doneBodyEl.hidden = !open;
  doneToggleEl.setAttribute('aria-expanded', String(open));
  if (save) try { localStorage.setItem('doneOpen', open ? '1' : '0'); } catch (e) {}
}
let doneOpen = false;
try { doneOpen = localStorage.getItem('doneOpen') === '1'; } catch (e) {}
setDoneOpen(doneOpen, false);
doneToggleEl.addEventListener('click', () => setDoneOpen(doneBodyEl.hidden, true));

// צבעי המשתמשים (זהים לרשימה ב-app.py)
const COLORS = ['#0f7c80', '#9c7ae0', '#e5675a', '#4caf50', '#42a5f5', '#f2a93b'];

let users = [];
let currentUser = null;
let pendingItems = null; // פריטים מ-?add= שמחכים לבחירת משתמש
let selectedColor = COLORS[0];
// קטגוריות מהשרת (סדר הקבוצות). הגיבוי משמש רק אם הבקשה נכשלה.
let categories = [{ key: 'other', name: 'אחר', color: '#8a9a9b' }];
let catItem = null; // הפריט שהחלונית שואלת עליו
const askedNames = new Set(); // שמות שכבר נשאלו בהפעלה הזו: לא מקפיצים שוב
let historyRows = []; // ההיסטוריה של המשתמש מהשרת: הנפוץ והאחרון קודם
let openKeys = new Set(); // מפתחות של מה שכבר ברשימה (לא מוצע שוב)
let acRows = []; // ההצעות שמוצגות עכשיו
let acActive = -1; // ההצעה המסומנת במקלדת
let savedLists = []; // רשימות שמורות (#25) של המשתמש, עם הפריטים (נשמרות גם במכשיר)
let slEdit = null; // id של הרשימה השמורה שבעריכה (מסך מלא)
let flashKeys = new Set(); // פריטים שנוספו עכשיו מרשימה שמורה: רקע --soft לכמה שניות
let flashTimer = null;

// --- עבודה בלי קליטה (#7) ---
// כל שינוי ברשימה נרשם בתור מקומי (localStorage outbox), מוחל מיד על מה שבמסך, ונשלח לשרת
// לפי הסדר כשיש חיבור. לכל פעולה מזהה קבוע (כותרת X-Op-Id), כך ששליחה חוזרת לא מכפילה.
// הרשימה, ההיסטוריה, המשתמשים והקטגוריות נשמרים במכשיר ומוצגים כשאין קליטה.
const NET_TIMEOUT = 8000;
const netEl = document.getElementById('net');
let offline = !navigator.onLine;
let syncGen = 0; // עולה בכל פעולה שהשרת קיבל: תשובת GET שהתחילה לפניה כבר לא עדכנית
const opWaiters = new Map();

function loadJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* מצב פרטי או אין מקום */ }
}

let outbox = loadJSON('outbox', []);
let idMap = loadJSON('idMap', {}); // מזהה זמני (שלילי) של פריט שנוסף בלי קליטה -> המזהה בשרת

function myOps() {
  return currentUser ? outbox.filter(o => o.uid === currentUser.id) : [];
}

function renderNet() {
  const pending = myOps().length;
  netEl.hidden = !offline;
  netEl.textContent = pending ? 'אין קליטה · יסתנכרן כשיחזור' : 'אין קליטה';
  renderCam();
}

function setOffline(v) {
  if (offline === v) return;
  offline = v;
  renderNet();
}

// fetch עם גבול זמן: בקליטה חלשה לא מחכים לנצח
async function netFetch(path, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NET_TIMEOUT);
  try {
    return await fetch(path, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// בקשות קריאה. בלי חיבור מחזיר null (והמסך נשאר עם מה שנשמר במכשיר).
async function api(path, options = {}) {
  let res;
  try {
    res = await netFetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (e) {
    setOffline(true);
    return null;
  }
  if (res.status >= 500) { setOffline(true); return null; }
  setOffline(false);
  if (res.status === 401) {
    // אין משתמש תקף בעוגייה: חוזרים למסך הבחירה
    currentUser = null;
    showPicker();
    return null;
  }
  return res.json();
}

// GET עם עותק במכשיר (משתמשים, קטגוריות)
async function cachedGet(path, key) {
  const data = await api(path);
  if (data != null) { saveJSON(key, data); return data; }
  return loadJSON(key, null);
}

const realId = (id) => (id < 0 ? idMap[id] : id);
const sameId = (a, b) => a === b || realId(a) === b || a === realId(b);

// הבקשה לשרת עבור פעולה מהתור. null = אין מה לשלוח (פריט שההוספה שלו נדחתה).
function opRequest(op) {
  const id = op.id != null ? realId(op.id) : null;
  if (op.id != null && id == null) return null;
  switch (op.t) {
    case 'add': return { method: 'POST', path: '/api/items', body: { items: op.entries.map(({ tmp, ...e }) => e) } };
    case 'patch': return { method: 'PATCH', path: `/api/items/${id}`, body: op.body };
    case 'del': return { method: 'DELETE', path: `/api/items/${id}` };
    case 'cat': return { method: 'PUT', path: `/api/items/${id}/category`, body: { category: op.category } };
    case 'clear': return { method: 'DELETE', path: '/api/items/checked' };
    case 'forget': return { method: 'DELETE', path: '/api/history', body: { key: op.key } };
    case 'restore': {
      const items = op.items.map(i => ({ ...i, id: realId(i.id) })).filter(i => i.id != null);
      return items.length ? { method: 'POST', path: '/api/items/restore', body: { items } } : null;
    }
  }
  return null;
}

// אותה פעולה, על הרשימה שבמסך (בלי לחכות לשרת)
function applyLocal(items, op) {
  items = items.map(i => ({ ...i }));
  const find = (id) => items.find(i => sameId(i.id, id));
  if (op.t === 'add') {
    for (const e of op.entries) {
      const unit = e.unit || '';
      // כמו בשרת: פריט פתוח עם אותו שם ויחידה מתאחד, והכמויות מתחברות
      const same = items.find(i => !i.checked && i.name === e.name && (i.unit || '') === unit);
      if (same) {
        if (e.quantity != null) same.quantity = (Number(same.quantity) || 0) + Number(e.quantity);
      } else {
        const known = lastItems.find(i => historyKey(i.name) === historyKey(e.name) && i.category);
        items.push({ id: e.tmp, name: e.name, quantity: e.quantity != null ? e.quantity : null, unit,
          source: e.source || '', checked: false,
          category: e.learn && e.category ? e.category : (known ? known.category : (e.category || '')) });
      }
    }
  } else if (op.t === 'patch') {
    const it = find(op.id);
    if (it) Object.assign(it, op.body);
  } else if (op.t === 'del') {
    items = items.filter(i => !sameId(i.id, op.id));
  } else if (op.t === 'cat') {
    const it = find(op.id);
    if (it) it.category = op.category;
  } else if (op.t === 'clear') {
    items = items.filter(i => !i.checked);
  } else if (op.t === 'restore') {
    for (const r of op.items) if (!find(r.id)) items.push({ ...r });
  }
  return items;
}

// רשימת השרת + מה שעוד מחכה בתור
function rebase(serverItems) {
  return myOps().reduce(applyLocal, serverItems);
}

function newOpId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

let tmpSeq = 0;
function tmpId() {
  return -(Date.now() * 100 + (tmpSeq++ % 100));
}

// רושם פעולה בתור, מעדכן את המסך מיד ומנסה לשלוח. מחזיר Promise לתשובת השרת (כשתגיע).
function queue(op) {
  op.op = newOpId();
  op.uid = currentUser.id;
  outbox.push(op);
  saveJSON('outbox', outbox);
  const done = new Promise(resolve => opWaiters.set(op.op, resolve));
  render(applyLocal(lastItems, op));
  renderNet();
  flush();
  load();
  return done;
}

let flushing = null;
function flush() {
  if (!flushing) flushing = doFlush().finally(() => { flushing = null; renderNet(); });
  return flushing;
}

// שולח את התור של המשתמש הנוכחי לפי הסדר. true = התור ריק.
async function doFlush() {
  for (;;) {
    const op = myOps()[0];
    if (!op) return true;
    const req = opRequest(op);
    let res = null;
    let data = null;
    if (req) {
      try {
        res = await netFetch(req.path, {
          method: req.method,
          headers: { 'Content-Type': 'application/json', 'X-Op-Id': op.op },
          body: req.body ? JSON.stringify(req.body) : undefined,
        });
      } catch (e) {
        setOffline(true);
        return false;
      }
      if (res.status >= 500) { setOffline(true); return false; }
      setOffline(false);
      if (res.status === 401) return false; // load() יחזיר למסך הבחירה
      try { data = await res.json(); } catch (e) { data = null; }
      if (res.ok && op.t === 'add' && data && Array.isArray(data.items)) {
        op.entries.forEach((e, k) => {
          const real = data.items[k] && data.items[k].id;
          if (real == null) return;
          idMap[e.tmp] = real;
          lastItems.forEach(i => { if (i.id === e.tmp) i.id = real; });
        });
        saveJSON('idMap', idMap);
      }
    }
    // 2xx, או 4xx (למשל פריט שכבר נמחק במכשיר אחר): הפעולה יוצאת מהתור
    outbox = outbox.filter(o => o !== op);
    saveJSON('outbox', outbox);
    syncGen++;
    const resolve = opWaiters.get(op.op);
    if (resolve) {
      opWaiters.delete(op.op);
      resolve(res && res.ok ? data : null);
    }
  }
}

// ניסיון חוזר: כשהחיבור חוזר, כשחוזרים לאפליקציה, וכל 20 שניות כשאין קליטה או שיש תור
window.addEventListener('online', () => { if (currentUser) load(); });
window.addEventListener('offline', () => setOffline(true));
setInterval(() => {
  if (currentUser && !document.hidden && (offline || myOps().length)) load();
}, 20000);

// --- מי עושה קניות: עוגיית uid (לשרת) + localStorage כגיבוי ---
function savedUid() {
  const m = document.cookie.match(/(?:^|;\s*)uid=(\d+)/);
  if (m) return Number(m[1]);
  try { return Number(localStorage.getItem('uid')) || null; } catch { return null; }
}

function saveUid(id) {
  document.cookie = `uid=${id}; path=/; max-age=${10 * 365 * 24 * 3600}; SameSite=Lax`;
  try { localStorage.setItem('uid', String(id)); } catch { /* מצב פרטי */ }
}

function clearUid() {
  document.cookie = 'uid=; path=/; max-age=0; SameSite=Lax';
  try { localStorage.removeItem('uid'); } catch { /* מצב פרטי */ }
}

function initial(name) {
  return Array.from(name.trim())[0] || '?';
}

function renderChip() {
  chipEl.hidden = !currentUser;
  if (!currentUser) return;
  document.getElementById('chip-initial').textContent = initial(currentUser.name);
  document.getElementById('chip-name').textContent = currentUser.name;
  chipEl.setAttribute('aria-label', `${currentUser.name}, החלפת משתמש`);
}

function userCard(user) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'user-card';
  const isCurrent = currentUser && user.id === currentUser.id;
  if (isCurrent) {
    btn.classList.add('current');
    btn.setAttribute('aria-current', 'true');
  }
  btn.setAttribute('aria-label', isCurrent ? `${user.name} (המשתמש הנוכחי), חזרה לרשימה` : `כניסה בתור ${user.name}`);
  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.style.background = user.color;
  avatar.textContent = initial(user.name);
  const name = document.createElement('span');
  name.className = 'uname';
  name.textContent = user.name;
  btn.append(avatar, name);
  btn.addEventListener('click', () => (isCurrent ? hidePicker() : enterUser(user)));
  return btn;
}

function renderPicker() {
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'user-card';
  add.setAttribute('aria-label', 'הוספת משתמש חדש');
  const plus = document.createElement('span');
  plus.className = 'avatar new';
  plus.textContent = '+';
  const label = document.createElement('span');
  label.className = 'uname';
  label.textContent = 'משתמש חדש';
  add.append(plus, label);
  add.addEventListener('click', openSheet);
  userGridEl.replaceChildren(...users.map(userCard), add);
}

async function showPicker() {
  const list = await cachedGet('/api/users', 'users');
  if (Array.isArray(list)) users = list; // בלי קליטה ובלי עותק: נשארים עם הרשימה הקודמת
  if (!currentUser) renderChip();
  pickerBackEl.hidden = !currentUser; // מצב "החלפה" רק כשיש משתמש פעיל
  renderPicker();
  document.body.classList.add('picking');
  pickerEl.hidden = false;
  apkRow(false);
}

// גרסת האפליקציה: רק מתוך ה-APK (static/apk-update.js). "לבדוק" מציג שוב גם פס שנדחה ב"אחר כך"
async function apkRow(force) {
  if (typeof ApkUpdate === 'undefined') return;
  const st = force ? await ApkUpdate.check(true) : await ApkUpdate.status();
  if (!st || !st.inApp) return;
  const sum = document.getElementById('apk-sum');
  const act = document.getElementById('apk-act');
  document.getElementById('apk-row').hidden = false;
  act.replaceChildren();
  if (st.latest === undefined) {
    sum.textContent = 'אין חיבור לשרת כרגע';
  } else if (st.hasUpdate) {
    sum.textContent = `יש גרסה חדשה: ${st.latest.name}`;
    const a = document.createElement('a');
    a.className = 'apk-btn';
    a.href = st.latest.url;
    a.download = '';
    a.textContent = 'להוריד';
    act.append(a);
    return;
  } else {
    sum.textContent = st.latest ? `מעודכנת · גרסה ${st.latest.name}` : 'מעודכנת';
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'apk-btn ghost';
  b.textContent = 'לבדוק';
  b.addEventListener('click', () => { sum.textContent = 'בודק…'; apkRow(true); });
  act.append(b);
}

function hidePicker() {
  pickerEl.hidden = true;
  document.body.classList.remove('picking');
}

async function enterUser(user) {
  hideToast();
  currentUser = user;
  saveUid(user.id);
  renderChip();
  hidePicker();
  // מה שנשמר במכשיר מוצג מיד (וגם בלי קליטה); load() מעדכן מהשרת
  historyRows = loadJSON(`history:${user.id}`, []);
  savedLists = loadJSON(`saved:${user.id}`, []);
  render(loadJSON(`items:${user.id}`, []));
  renderNet();
  flushPending();
  await load();
  runShortcut();
  openShared();
}

// --- גיליון "משתמש חדש" ---
function renderSwatches() {
  swatchesEl.replaceChildren(...COLORS.map((color, i) => {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'swatch';
    sw.style.background = color;
    sw.setAttribute('role', 'radio');
    sw.setAttribute('aria-checked', String(color === selectedColor));
    sw.setAttribute('aria-label', `צבע ${i + 1}`);
    sw.addEventListener('click', () => { selectedColor = color; renderSwatches(); swatchesEl.children[i].focus(); });
    return sw;
  }));
}

function openSheet() {
  const used = new Set(users.map(u => u.color));
  selectedColor = COLORS.find(c => !used.has(c)) || COLORS[users.length % COLORS.length];
  renderSwatches();
  userNameEl.value = '';
  sheetErrorEl.hidden = true;
  scrimEl.hidden = false;
  sheetEl.hidden = false;
  userNameEl.focus();
}

function closeSheet() {
  scrimEl.hidden = true;
  sheetEl.hidden = true;
}

scrimEl.addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheetEl.hidden) closeSheet(); });

sheetEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = userNameEl.value.trim();
  if (!name) return;
  let res;
  try {
    res = await netFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, color: selectedColor }),
    });
  } catch (err) {
    sheetErrorEl.textContent = 'אין קליטה, נסו שוב כשתחזור';
    sheetErrorEl.hidden = false;
    return;
  }
  if (res.status === 409) {
    sheetErrorEl.textContent = 'השם הזה כבר קיים';
    sheetErrorEl.hidden = false;
    return;
  }
  if (!res.ok) {
    sheetErrorEl.textContent = 'משהו השתבש, נסו שוב';
    sheetErrorEl.hidden = false;
    return;
  }
  const user = await res.json();
  users.push(user);
  closeSheet();
  enterUser(user);
});

chipEl.addEventListener('click', showPicker);
pickerBackEl.addEventListener('click', hidePicker);

function renderItem(item) {
  const li = document.createElement('li');
  li.className = 'item' + (item.checked ? ' checked' : '');
  if (!item.checked && flashKeys.has(listKey(item.name))) li.classList.add('flash');

  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'check';
  box.textContent = item.checked ? '✓' : '';
  box.setAttribute('aria-label', item.checked ? `בטל סימון ${item.name}` : `סמן ${item.name} כנקנה`);
  // מצב חנות (#6): נגיעה בכל השורה מסמנת "נקנה" (הלחיצה על העיגול עולה לשורה), בלי עריכה
  const tapRow = storeOn && !item.checked;
  if (tapRow) {
    li.classList.add('tap');
    li.addEventListener('click', () => toggleChecked(item));
  } else {
    box.addEventListener('click', () => toggleChecked(item));
  }

  const info = document.createElement('div');
  info.className = 'info';
  // פריט פתוח: לחיצה על השם פותחת את חלונית העריכה (#19)
  const editable = !item.checked && !storeOn;
  const name = document.createElement(editable ? 'button' : 'div');
  name.className = editable ? 'name name-btn' : 'name';
  name.textContent = item.name;
  if (editable) {
    name.type = 'button';
    name.setAttribute('aria-label', `עריכת ${item.name}`);
    name.addEventListener('click', () => openEditSheet(item));
  }
  info.appendChild(name);
  if (item.source) {
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = item.source;
    info.appendChild(meta);
  }

  li.append(box, info);

  const qtyText = item.quantity != null ? `${item.quantity} ${item.unit}`.trim() : item.unit;
  if (qtyText) {
    const qty = document.createElement('span');
    qty.className = 'qty';
    qty.textContent = qtyText;
    li.appendChild(qty);
  }

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'del';
  del.textContent = '✕';
  del.setAttribute('aria-label', `מחק ${item.name}`);
  del.addEventListener('click', () => {
    queue({ t: 'del', id: item.id });
    showUndo(`${item.name} נמחק`, () => restoreItems([item]));
  });
  li.appendChild(del);
  return li;
}

// כרטיס לכל קטגוריה, לפי הסדר הקבוע. פריט בלי קטגוריה מוכרת נכנס ל"אחר"; קבוצה ריקה לא מוצגת.
function renderGroups(todo) {
  const known = new Set(categories.map(c => c.key));
  const groupOf = (item) => (known.has(item.category) ? item.category : 'other');
  return categories.map((cat) => {
    const items = todo.filter(i => groupOf(i) === cat.key);
    if (!items.length) return null;
    const card = document.createElement('section');
    card.className = 'card group';
    const headId = `group-${cat.key}`;
    card.setAttribute('aria-labelledby', headId);
    const head = document.createElement('h2');
    head.className = 'group-head';
    head.id = headId;
    const dot = document.createElement('span');
    dot.className = 'cat-dot';
    dot.style.background = cat.color;
    dot.setAttribute('aria-hidden', 'true');
    head.append(dot, cat.name);
    const ul = document.createElement('ul');
    ul.append(...items.map(renderItem));
    card.append(head, ul);
    return card;
  }).filter(Boolean);
}

let lastItems = []; // הרשימה האחרונה מהשרת, לביטול "נקה הכל"
let storeOn = false; // מצב חנות (#6)

// --- ביטול (#5): טוסט עם "ביטול" אחרי מחיקה או סימון "נקנה". פעולה חדשה מחליפה את הקודמת. ---
const toastEl = document.getElementById('toast');
const toastTextEl = document.getElementById('toast-text');
const toastUndoEl = document.getElementById('toast-undo');
let toastUndo = null;
let toastTimer = null;

function hideToast() {
  clearTimeout(toastTimer);
  toastUndo = null;
  toastEl.hidden = true;
}

// over: הטוסט מעל חלונית פתוחה (רשימות שמורות), לא מעומעם מתחת לרקע שלה
function showUndo(text, undo, over = false) {
  clearTimeout(toastTimer);
  toastEl.classList.toggle('over', over);
  toastUndo = undo;
  toastTextEl.textContent = text;
  toastUndoEl.style.display = undo ? '' : 'none'; // הודעה בלי ביטול (למשל "אין פריטים לשליחה")
  toastEl.hidden = false;
  toastEl.classList.add('restart'); // מאתחל את פס הזמן כשטוסט מחליף טוסט
  void toastEl.offsetWidth;
  toastEl.classList.remove('restart');
  toastTimer = setTimeout(hideToast, 6000);
}

toastUndoEl.addEventListener('click', async () => {
  const undo = toastUndo;
  hideToast();
  if (undo) await undo();
});

// סגירת הטוסט: לחיצה עליו (מחוץ ל"ביטול") או החלקה הצידה
let toastDragX = null, toastDragMoved = false;
toastEl.addEventListener('pointerdown', e => {
  if (e.target.closest('#toast-undo')) return;
  toastDragX = e.clientX; toastDragMoved = false;
  toastEl.style.transition = 'none';
});
toastEl.addEventListener('pointermove', e => {
  if (toastDragX === null) return;
  const dx = e.clientX - toastDragX;
  if (Math.abs(dx) > 8) toastDragMoved = true;
  toastEl.style.transform = `translateX(${dx}px)`;
  toastEl.style.opacity = String(Math.max(.2, 1 - Math.abs(dx) / 250));
});
function endToastDrag(e) {
  if (toastDragX === null) return;
  const dx = e.clientX - toastDragX;
  toastDragX = null;
  toastEl.style.transition = '';
  toastEl.style.transform = ''; toastEl.style.opacity = '';
  if (e.type === 'pointerup' && (Math.abs(dx) > 60 || !toastDragMoved)) hideToast();
}
toastEl.addEventListener('pointerup', endToastDrag);
toastEl.addEventListener('pointercancel', endToastDrag);

// --- שיתוף בוואטסאפ (#24): הטקסט נבנה מהרשימה המקומית (lastItems), אז עובד גם בלי קליטה ---
const SHARE_EMOJI = { produce: '🥬', dairy: '🥛', bakery: '🥖', pantry: '🥫', meat: '🥩', cleaning: '🧽', other: '🛒' };

function buildShareText(items) {
  const todo = items.filter(i => !i.checked);
  if (!todo.length) return '';
  const known = new Set(categories.map(c => c.key));
  const lines = ['🛒 *רשימת קניות*'];
  categories.forEach((cat) => {
    const group = todo.filter(i => (known.has(i.category) ? i.category : 'other') === cat.key);
    if (!group.length) return;
    lines.push('', `*${SHARE_EMOJI[cat.key] || '🛒'} ${cat.name}*`);
    group.forEach((i) => {
      const qty = i.quantity != null ? `${i.quantity} ${i.unit}`.trim() : (i.unit || '');
      lines.push(qty ? `• ${i.name} – ${qty}` : `• ${i.name}`);
    });
  });
  return lines.join('\n');
}

document.getElementById('share-btn').addEventListener('click', () => {
  const text = buildShareText(lastItems);
  if (!text) { showUndo('אין פריטים לשליחה', null); return; }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
});

function restoreItems(items) {
  queue({ t: 'restore', items });
}

function render(items) {
  lastItems = items;
  if (currentUser) saveJSON(`items:${currentUser.id}`, items);
  const todo = items.filter(i => !i.checked);
  const done = items.filter(i => i.checked);
  if (!slEdit) openKeys = new Set(todo.map(i => historyKey(i.name))); // בעריכת רשימה שמורה: הפריטים שלה
  groupsEl.replaceChildren(...renderGroups(todo));
  doneListEl.replaceChildren(...done.map(renderItem));
  doneEl.hidden = done.length === 0;
  doneCountEl.textContent = done.length;
  doneToggleEl.setAttribute('aria-label', done.length === 1 ? 'נקנה פריט אחד' : `נקנו ${done.length} פריטים`);
  countEl.textContent = todo.length === 1 ? 'פריט אחד לקנות'
    : todo.length ? `${todo.length} פריטים לקנות` : (done.length ? 'הכל נקנה' : '');
  emptyEl.hidden = items.length > 0;
  renderStoreHead(todo.length, done.length);
}

// סימון/ביטול "נקנה". ביטול (#5): טוסט רק כשמסמנים "נקנה", לא כשמחזירים לרשימה
// המסך מתעדכן מיד (גם בלי קליטה), והשינוי נשלח מהתור
function toggleChecked(item) {
  const was = item.checked;
  queue({ t: 'patch', id: item.id, body: { checked: !was } });
  if (was) return;
  // מצב חנות: הפריט האחרון נקנה -> "סיימת לקנות?" ("עוד לא" מחזיר אותו, במקום הטוסט)
  if (storeOn && lastItems.length && lastItems.every(i => i.checked)) {
    hideToast();
    openFinish(item);
    return;
  }
  showUndo(`${item.name} סומן כנקנה`, () => queue({ t: 'patch', id: item.id, body: { checked: false } }));
}

// --- מצב חנות (#6) ---
// נשמר במכשיר הזה (localStorage storeMode = זמן ההדלקה) וכבה לבד אחרי 3 שעות
const STORE_MAX_MS = 3 * 60 * 60 * 1000;
const storeLeftEl = document.getElementById('store-left');
const storeProgEl = document.getElementById('store-prog');
const storeFillEl = document.getElementById('store-fill');
const cartBtn = document.getElementById('cart-btn');
const addForm = document.getElementById('add-form');
const addBtn = document.getElementById('add-btn');
const finishScrimEl = document.getElementById('finish-scrim');
const finishSheetEl = document.getElementById('finish-sheet');
const finishSubEl = document.getElementById('finish-sub');
const partyEl = document.getElementById('party');
let storeSince = 0;
let storeTimer = null;
let wakeLock = null;
let finishLast = null; // הפריט האחרון שסומן, ש"עוד לא" מחזיר לרשימה
const narrowScreen = matchMedia('(max-width: 999px)');

function renderStoreHead(left, done) {
  storeLeftEl.textContent = `בחנות · נשארו ${left}`;
  const pct = left + done ? Math.round((done / (left + done)) * 100) : 0;
  storeFillEl.style.width = `${pct}%`;
  storeProgEl.setAttribute('aria-valuenow', String(pct));
}

function applyStore(on) {
  storeOn = on;
  document.body.classList.toggle('store', on);
  cartBtn.classList.toggle('on', on);
  cartBtn.setAttribute('aria-pressed', String(on));
  cartBtn.setAttribute('aria-label', on ? 'סיום קניות' : 'מצב חנות');
  addForm.classList.remove('open');
  updateThemeColor();
  clearTimeout(storeTimer);
  if (on) {
    storeTimer = setTimeout(exitStore, Math.max(0, storeSince + STORE_MAX_MS - Date.now()));
    lockScreen();
  } else {
    unlockScreen();
    closeReturnNote();
  }
  if (currentUser) render(lastItems); // שורות אחרות (נגיעה מסמנת, בלי עריכה ובלי איקס)
}

function enterStore() {
  storeSince = Date.now();
  try { localStorage.setItem('storeMode', String(storeSince)); } catch (e) {}
  hideToast();
  applyStore(true);
  askNotifyOnce();
}

function exitStore() {
  try { localStorage.removeItem('storeMode'); } catch (e) {}
  applyStore(false);
}

function storeExpired() {
  return Date.now() - storeSince >= STORE_MAX_MS;
}

// המסך לא נכבה בזמן הקניות. הדפדפן משחרר את הנעילה כשיוצאים, ולכן מבקשים שוב כשחוזרים.
async function lockScreen() {
  if (!storeOn || document.hidden || !('wakeLock' in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    if (!storeOn) unlockScreen();
  } catch (e) { /* אין תמיכה או שהסוללה חלשה */ }
}

function unlockScreen() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

// "סיום קניות" (בכותרת או בעגלה הדולקת)
function requestFinish() {
  if (!lastItems.length) { exitStore(); return; }
  openFinish(null);
}

function openFinish(last) {
  finishLast = last;
  const left = lastItems.filter(i => !i.checked).length;
  const done = lastItems.length - left;
  finishSubEl.textContent = left === 0
    ? (done === 1 ? 'הפריט היחיד נקנה' : `כל ${done} הפריטים נקנו`)
    : (left === 1 ? 'נשאר פריט אחד' : `נשארו ${left} פריטים`);
  finishScrimEl.hidden = false;
  finishSheetEl.hidden = false;
  document.getElementById('finish-yes').focus();
}

function closeFinish() {
  finishScrimEl.hidden = true;
  finishSheetEl.hidden = true;
}

// "עוד לא": אם החלונית קפצה מהפריט האחרון, הוא חוזר לרשימה. נשארים במצב חנות.
async function finishNotYet() {
  const last = finishLast;
  finishLast = null;
  closeFinish();
  if (last) queue({ t: 'patch', id: last.id, body: { checked: false } });
}

// "כן, סיימתי": הכל נקנה -> אנימציה. בכל מקרה מוחקים רק את מה שנקנה, כמו "נקה הכל", עם טוסט ביטול.
async function finishYes() {
  finishLast = null;
  closeFinish();
  const cleared = lastItems.filter(i => i.checked);
  const allBought = cleared.length > 0 && cleared.length === lastItems.length;
  if (cleared.length) queue({ t: 'clear' });
  if (allBought) await celebrate(cleared);
  exitStore();
  window.scrollTo(0, 0);
  if (cleared.length) {
    showUndo(cleared.length === 1 ? `${cleared[0].name} נמחק` : `${cleared.length} פריטים נמחקו`, () => restoreItems(cleared));
  }
}

// --- אנימציית סיום (#33): קבלת קניות עם חותמת "נקנה", פעם אחת, כ-2.8 שניות ---
const RC_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const RC_MAX_ROWS = 5;

// שורה לכל קטגוריה שנקנתה, הגדולה קודם. יותר מ-5: השאר מתאחדות ל"אחר".
// הספירה היא מספר שורות הפריטים, לא סכום הכמויות.
function receiptRows(bought) {
  const known = new Map(categories.map(c => [c.key, c]));
  const other = known.get('other') || { key: 'other', name: 'אחר', color: '#8a9a9b' };
  const counts = new Map();
  for (const i of bought) {
    const key = known.has(i.category) ? i.category : 'other';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const order = categories.map(c => c.key);
  let rows = [...counts].map(([key, n]) => ({ ...(known.get(key) || other), n }))
    .sort((a, b) => b.n - a.n || order.indexOf(a.key) - order.indexOf(b.key));
  if (rows.length > RC_MAX_ROWS) {
    const kept = rows.filter(r => r.key !== 'other').slice(0, RC_MAX_ROWS - 1);
    const rest = rows.filter(r => !kept.includes(r)).reduce((s, r) => s + r.n, 0);
    rows = [...kept, { ...other, color: '#8a9a9b', n: rest }].sort((a, b) => b.n - a.n);
  }
  return rows;
}

function fillReceipt(bought) {
  const d = new Date();
  document.getElementById('rc-date').textContent =
    `יום ${RC_DAYS[d.getDay()]} · ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  const ul = document.getElementById('rc-rows');
  ul.replaceChildren(...receiptRows(bought).map((r) => {
    const li = document.createElement('li');
    const dot = document.createElement('i');
    dot.style.background = r.color;
    const name = document.createElement('span');
    name.textContent = r.name;
    const n = document.createElement('b');
    n.textContent = String(r.n);
    li.append(dot, name, n);
    return li;
  }));
  const count = bought.length;
  document.getElementById('rc-count').textContent = count === 1 ? 'פריט אחד' : `${count} פריטים`;
}

// 0-0.25 מסך נכנס · 0.25-1.4 הדפסה · 1.6-1.95 חותמת · 2.0-2.4 טקסט · עד 2.8 המתנה · 0.25 יציאה.
// נגיעה מדלגת לסוף. reduced motion: המצב הסופי סטטי 1.5 שניות.
function celebrate(bought) {
  fillReceipt(bought);
  partyEl.classList.remove('skip', 'out');
  partyEl.hidden = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return new Promise((resolve) => {
    const timers = [];
    let ending = false;
    const done = () => {
      timers.forEach(clearTimeout);
      partyEl.removeEventListener('pointerdown', skip);
      partyEl.hidden = true;
      partyEl.classList.remove('skip', 'out');
      resolve();
    };
    const leave = () => {
      if (ending) return;
      ending = true;
      timers.forEach(clearTimeout);
      if (reduced) { done(); return; }
      partyEl.classList.add('out');
      timers.push(setTimeout(done, 250));
    };
    function skip() {
      if (ending) return;
      timers.forEach(clearTimeout);
      timers.length = 0;
      partyEl.classList.add('skip');
      timers.push(setTimeout(leave, 400));
    }
    partyEl.addEventListener('pointerdown', skip);
    if (reduced) {
      timers.push(setTimeout(leave, 1500));
      return;
    }
    // החותמת נוחתת (1.6 + 70% מ-0.35 שניות)
    timers.push(setTimeout(() => { try { navigator.vibrate && navigator.vibrate(30); } catch (e) {} }, 1850));
    timers.push(setTimeout(leave, 2800));
  });
}

cartBtn.addEventListener('click', () => (storeOn ? requestFinish() : enterStore()));
document.getElementById('store-finish').addEventListener('click', requestFinish);
document.getElementById('finish-yes').addEventListener('click', finishYes);
document.getElementById('finish-no').addEventListener('click', finishNotYet);
finishScrimEl.addEventListener('click', finishNotYet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !finishSheetEl.hidden) finishNotYet(); });

// שורת ההוספה המצומצמת: "+" פותח את השדה הרגיל; יציאה משדה ריק מצמצמת שוב
function openAdd() {
  addForm.classList.add('open');
  addInput.focus();
}
addBtn.addEventListener('click', (e) => {
  if (storeOn && narrowScreen.matches && !addForm.classList.contains('open')) {
    e.preventDefault();
    openAdd();
  }
});
addInput.addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement !== addInput && !addInput.value.trim()) addForm.classList.remove('open');
}, 150));

// --- התראת חזרה (#31): התראה מקומית אחת, בלי צליל, כשיוצאים מהאפליקציה במצב חנות ---
const NOTE_TAG = 'store-return';

// בפעם הראשונה שמדליקים מצב חנות. גם אם עונים "לא", מצב חנות עובד בלי ההתראה.
function askNotifyOnce() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  try {
    if (localStorage.getItem('notifyAsked')) return;
    localStorage.setItem('notifyAsked', '1');
  } catch (e) {}
  try { Notification.requestPermission().catch(() => {}); } catch (e) { /* דפדפן ישן */ }
}

async function swReg() {
  if (!('serviceWorker' in navigator)) return null;
  try { return (await navigator.serviceWorker.getRegistration()) || null; } catch (e) { return null; }
}

async function showReturnNote() {
  const left = lastItems.filter(i => !i.checked).length;
  if (!left || !('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await swReg();
  if (!reg) return;
  try {
    await reg.showNotification('רשימת קניות', {
      body: left === 1 ? 'עוד פריט אחד ברשימה' : `עוד ${left} פריטים ברשימה`,
      tag: NOTE_TAG,
      renotify: false,
      silent: true,
      icon: '/static/icons/icon-192.png',
      data: { url: '/' },
    });
  } catch (e) { return; }
  if (!document.hidden || !storeOn) closeReturnNote(); // חזרו מהר, לפני שההתראה הספיקה לצאת
}

async function closeReturnNote() {
  const reg = await swReg();
  if (!reg || !reg.getNotifications) return;
  try { (await reg.getNotifications({ tag: NOTE_TAG })).forEach(n => n.close()); } catch (e) {}
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (storeOn) showReturnNote();
    return;
  }
  closeReturnNote();
  if (currentUser && (offline || myOps().length)) load(); // חזרו לאפליקציה: מנסים לסנכרן מיד
  if (storeOn) {
    if (storeExpired()) exitStore();
    else lockScreen();
  }
});

// המצב נשמר אם האפליקציה נסגרה, עד 3 שעות מההדלקה
try { storeSince = Number(localStorage.getItem('storeMode')) || 0; } catch (e) {}
if (storeSince && !storeExpired()) applyStore(true);
else if (storeSince) exitStore();

// טעינה מהשרת: קודם שולחים את התור, ואז הרשימה מהשרת + מה שעוד מחכה. קריאות חופפות מתאחדות.
let loading = null;
let loadAgain = false;
function load() {
  if (loading) { loadAgain = true; return loading; }
  loading = (async () => {
    do { loadAgain = false; await loadOnce(); } while (loadAgain);
  })().finally(() => { loading = null; });
  return loading;
}

async function loadOnce() {
  if (!currentUser) return;
  await flush();
  const gen = syncGen;
  const user = currentUser;
  const items = await api('/api/items');
  if (!items || currentUser !== user) return; // בלי קליטה: נשארים עם מה שבמסך
  if (gen !== syncGen) { loadAgain = true; return; } // פעולה נשלחה בינתיים: טוענים שוב
  render(rebase(items));
  const rows = await api('/api/history');
  if (Array.isArray(rows) && currentUser === user) {
    historyRows = rows;
    saveJSON(`history:${user.id}`, rows);
  }
  renderAc();
  await fetchSaved();
}

// --- כמות בטקסט חופשי (#21): "חמש עגבניות", "2 קילו מלפפון", "עגבניות 2 ק"ג", "קילו וחצי בננות" ---
const NUM_WORDS = {
  'אחד': 1, 'אחת': 1, 'שניים': 2, 'שנים': 2, 'שתיים': 2, 'שתים': 2, 'שני': 2, 'שתי': 2,
  'שלוש': 3, 'שלושה': 3, 'שלושת': 3, 'שלש': 3, 'שלשה': 3, 'ארבע': 4, 'ארבעה': 4, 'ארבעת': 4,
  'חמש': 5, 'חמישה': 5, 'חמשה': 5, 'חמשת': 5, 'שש': 6, 'שישה': 6, 'ששה': 6, 'ששת': 6,
  'שבע': 7, 'שבעה': 7, 'שבעת': 7, 'שמונה': 8, 'שמונת': 8, 'תשע': 9, 'תשעה': 9, 'תשעת': 9,
  'עשר': 10, 'עשרה': 10, 'עשרת': 10, 'תריסר': 12, 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40,
  'חמישים': 50, 'מאה': 100, 'חצי': 0.5, 'רבע': 0.25,
};
// מילת יחידה -> [יחיד, רבים]. יחידה ריקה = ספירה רגילה ("יח'").
const UNITS = {};
for (const [forms, one, many] of [
  ['ק"ג קג קילו קילוגרם קילוגרמים קילוגרם', 'ק"ג', 'ק"ג'],
  ['גרם גרמים גר גר\' ג\'', 'גרם', 'גרם'],
  ['ליטר ליטרים ל\'', 'ליטר', 'ליטר'],
  ['מ"ל מל', 'מ"ל', 'מ"ל'],
  ['יח\' יח יחידה יחידות', '', ''],
  ['חבילה חבילות חבילת', 'חבילה', 'חבילות'],
  ['בקבוק בקבוקים בקבוקי', 'בקבוק', 'בקבוקים'],
  ['שקית שקיות', 'שקית', 'שקיות'],
  ['קופסה קופסא קופסאות קופסת', 'קופסה', 'קופסאות'],
  ['מארז מארזים מארזי', 'מארז', 'מארזים'],
  ['שישייה שישיה שישיות שישיית', 'שישייה', 'שישיות'],
]) for (const f of forms.split(' ')) UNITS[f] = [one, many];
const WEIGHT_UNITS = new Set(['ק"ג', 'גרם', 'ליטר', 'מ"ל']);
// יחיד -> רבים של מוצרים נפוצים. משמש כדי להחזיר שם שנכתב ברבים ליחיד (SINGULARS)
const PRODUCE_PLURALS = {
  'עגבניה': 'עגבניות', 'עגבנייה': 'עגבניות', 'מלפפון': 'מלפפונים', 'בצל': 'בצלים', 'גזר': 'גזרים',
  'תפוח אדמה': 'תפוחי אדמה', 'תפוד': 'תפודים', 'בטטה': 'בטטות', 'פלפל': 'פלפלים', 'קישוא': 'קישואים',
  'חציל': 'חצילים', 'לימון': 'לימונים', 'תפוח': 'תפוחים', 'תפוח עץ': 'תפוחי עץ', 'אגס': 'אגסים',
  'בננה': 'בננות', 'תפוז': 'תפוזים', 'קלמנטינה': 'קלמנטינות', 'מנדרינה': 'מנדרינות',
  'אשכולית': 'אשכוליות', 'אפרסק': 'אפרסקים', 'נקטרינה': 'נקטרינות', 'שזיף': 'שזיפים',
  'משמש': 'משמשים', 'רימון': 'רימונים', 'תות': 'תותים', 'אבטיח': 'אבטיחים', 'מלון': 'מלונים',
  'אננס': 'אננסים', 'חסה': 'חסות', 'כרובית': 'כרוביות', 'כרוב': 'כרובים',
};
const COUNT_PLURALS = {
  'ביצה': 'ביצים', 'לחמניה': 'לחמניות', 'לחמנייה': 'לחמניות', 'פיתה': 'פיתות', 'באגט': 'באגטים',
  'חלה': 'חלות', 'יוגורט': 'יוגורטים', 'מעדן': 'מעדנים', 'גבינה': 'גבינות', 'שניצל': 'שניצלים',
  'המבורגר': 'המבורגרים', 'נקניקיה': 'נקניקיות', 'נקניקייה': 'נקניקיות', 'פחית': 'פחיות',
};
const has = (obj, key) => key != null && Object.prototype.hasOwnProperty.call(obj, key);

// מספר בספרות או במילים מהמקום i: {value, next} או null. "קילו וחצי", "שתים עשרה", "עשרים ושלוש".
function readQty(tokens, i) {
  const t = tokens[i];
  if (t == null) return null;
  let value;
  if (/^\d+(?:[.,]\d+)?$/.test(t)) value = Number(t.replace(',', '.'));
  else if (has(NUM_WORDS, t)) value = NUM_WORDS[t];
  else return null;
  let next = i + 1;
  if (value < 10 && /^עשרה?$/.test(tokens[next] || '')) { value += 10; next++; }
  const and = (tokens[next] || '').match(/^ו(.+)$/);
  if (and && has(NUM_WORDS, and[1]) && NUM_WORDS[and[1]] < value) { value += NUM_WORDS[and[1]]; next++; }
  return { value, next };
}

// "קילו עגבניות": יחידת משקל/נפח בלי מספר = 1. "קילו וחצי" = 1.5.
function readUnitQty(tokens, i) {
  const unit = has(UNITS, tokens[i]) && UNITS[tokens[i]];
  if (!unit || !WEIGHT_UNITS.has(unit[0])) return null;
  let value = 1, next = i + 1;
  if (tokens[next] === 'וחצי') { value = 1.5; next++; }
  return { value, unit: unit[0], next };
}

function unitFor(token, value) {
  const unit = has(UNITS, token) && UNITS[token];
  return unit ? (value > 1 ? unit[1] : unit[0]) : null;
}

// רבים -> יחיד. הצורה הראשונה ברשימה מנצחת (עגבניות -> עגבניה)
const SINGULARS = {};
for (const map of [PRODUCE_PLURALS, COUNT_PLURALS]) {
  for (const [one, many] of Object.entries(map)) if (one !== many && !has(SINGULARS, many)) SINGULARS[many] = one;
}

// שם המוצר תמיד ביחיד, והכמות בתגית: "3 מלפפונים" ו"3 מלפפון" -> מלפפון 3 (בקשה של שלומי)
function singular(name) {
  return has(SINGULARS, name) ? SINGULARS[name] : name;
}

function finish(nameTokens, value, unit) {
  return { name: singular(nameTokens.join(' ')), quantity: String(value), unit };
}

// טקסט חופשי -> {name, quantity, unit}. מספר צמוד לטקסט (כמו "חלב 3%") נשאר חלק מהשם.
function parseEntry(text) {
  const clean = text.trim().replace(/[״“”]/g, '"').replace(/[׳‘’`]/g, "'")
    .replace(/(\d)(?=[א-ת])/g, '$1 '); // "2קילו" -> "2 קילו"
  const tokens = clean.split(/\s+/).filter(Boolean);
  const plain = { name: singular(text.trim()), quantity: '', unit: '' };
  if (tokens.length < 2) return plain;

  // כמות לפני השם: "חמש עגבניות", "2 קילו מלפפון", "קילו עגבניות", "חצי קילו גבינה"
  let q = readQty(tokens, 0);
  if (q) {
    let unit = '', next = q.next;
    const byWeight = readUnitQty(tokens, next);
    if (byWeight) { q.value *= byWeight.value; unit = byWeight.unit; next = byWeight.next; }
    else if (unitFor(tokens[next], q.value) != null) { unit = unitFor(tokens[next], q.value); next++; }
    if (next < tokens.length) return finish(tokens.slice(next), q.value, unit);
  } else if ((q = readUnitQty(tokens, 0)) && q.next < tokens.length) {
    return finish(tokens.slice(q.next), q.value, q.unit);
  }

  // כמות אחרי השם: "עגבניות חמש", "עגבניות 2 ק"ג", "עגבניות קילו", "חלב 2 ליטר"
  for (let i = 1; i < tokens.length; i++) {
    q = readQty(tokens, i);
    if (q) {
      let unit = '', next = q.next;
      const byWeight = readUnitQty(tokens, next);
      if (byWeight) { q.value *= byWeight.value; unit = byWeight.unit; next = byWeight.next; }
      else if (unitFor(tokens[next], q.value) != null) { unit = unitFor(tokens[next], q.value); next++; }
      if (next === tokens.length) return finish(tokens.slice(0, i), q.value, unit);
      // כמו קודם: מספר ואחריו טקסט חופשי שהופך ליחידה ("ביצים 2 תבניות")
      if (/^\d/.test(tokens[i])) return finish(tokens.slice(0, i), q.value, tokens.slice(q.next).join(' '));
    }
    q = readUnitQty(tokens, i);
    if (q && q.next === tokens.length) return finish(tokens.slice(0, i), q.value, q.unit);
  }
  return plain;
}

async function addEntry(entry) {
  if (slEdit) return addSavedEntry(entry); // שורת ההוספה במסך עריכת רשימה שמורה (#25)
  addInput.value = '';
  acActive = -1;
  const clean = { name: entry.name, tmp: tmpId() };
  if (entry.quantity != null && entry.quantity !== '') clean.quantity = entry.quantity;
  if (entry.unit) clean.unit = entry.unit;
  const done = queue({ t: 'add', entries: [clean] });
  renderAc();
  // חלונית הקטגוריה רק אם השרת ענה עכשיו; בלי קליטה הפריט נשאר ב"אחר" עד הסנכרון
  const res = await Promise.race([done, flush().then(() => null)]);
  const added = res && res.items && res.items[0];
  if (added && !added.category && !askedNames.has(added.name)) {
    askedNames.add(added.name);
    openCatSheet(added);
  } else {
    addInput.focus();
  }
}

document.getElementById('add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (acActive >= 0 && acRows[acActive]) {
    pickSuggestion(acRows[acActive]);
    return;
  }
  const text = addInput.value.trim();
  if (!text) return;
  // #26: "חלב, ביצים, לחם" + Enter פותח את חלונית הבדיקה
  if (!slEdit && isMulti(text)) {
    addInput.value = '';
    renderAc();
    openMulti(text);
    return;
  }
  addEntry(parseEntry(text));
});

// --- השלמה אוטומטית ו"קונים תמיד" (#3) ---
// אותו מפתח כמו history_key בשרת: בלי ניקוד, אותיות קטנות, רווח אחד
function historyKey(name) {
  return String(name || '').replace(/[֑-ֽֿ-ׇ]/g, '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}

function ago(ts) {
  const t = Date.parse(String(ts).replace(' ', 'T') + 'Z'); // SQLite שומר UTC
  if (Number.isNaN(t)) return '';
  const days = Math.floor((Date.now() - t) / 86400000);
  if (days < 1) return 'היום';
  if (days < 2) return 'אתמול';
  if (days < 7) return `לפני ${days} ימים`;
  if (days < 30) {
    const w = Math.floor(days / 7);
    return w === 1 ? 'לפני שבוע' : w === 2 ? 'לפני שבועיים' : `לפני ${w} שבועות`;
  }
  if (days < 365) {
    const m = Math.floor(days / 30);
    return m === 1 ? 'לפני חודש' : m === 2 ? 'לפני חודשיים' : `לפני ${m} חודשים`;
  }
  const y = Math.floor(days / 365);
  return y === 1 ? 'לפני שנה' : y === 2 ? 'לפני שנתיים' : `לפני ${y} שנים`;
}

// הצעות לטקסט שהוקלד: קודם מה שמתחיל בו, אחר כך מילה שמתחילה בו; בתוך כל אחד הנפוץ קודם
function suggestionsFor(text) {
  const q = historyKey(parseEntry(text).name);
  if (!q) return [];
  const ranked = [];
  for (const row of historyRows) {
    if (openKeys.has(row.key)) continue;
    if (row.key.startsWith(q)) ranked.push([0, row]);
    else if (row.key.split(' ').some(w => w.startsWith(q))) ranked.push([1, row]);
  }
  ranked.sort((a, b) => a[0] - b[0]); // sort יציב: הסדר מהשרת נשמר בתוך כל דרגה
  return ranked.slice(0, 5).map(r => r[1]);
}

// השם עם החלק שהוקלד מודגש
function highlighted(name, text) {
  const span = document.createElement('span');
  span.className = 'ac-name';
  const q = parseEntry(text).name.trim();
  const at = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) {
    span.textContent = name;
    return span;
  }
  const mark = document.createElement('mark');
  mark.textContent = name.slice(at, at + q.length);
  span.append(name.slice(0, at), mark, name.slice(at + q.length));
  return span;
}

function acRow(row, i) {
  const li = document.createElement('li');
  li.className = 'ac-row' + (i === acActive ? ' active' : '');
  li.id = `ac-${i}`;
  li.setAttribute('role', 'option');
  li.setAttribute('aria-selected', String(i === acActive));
  const when = document.createElement('span');
  when.className = 'ac-when';
  when.textContent = ago(row.last_added);
  const forget = document.createElement('button');
  forget.type = 'button';
  forget.className = 'ac-forget';
  forget.textContent = '✕';
  forget.setAttribute('aria-label', `מחק את ${row.name} מההיסטוריה`);
  forget.addEventListener('click', (e) => { e.stopPropagation(); forgetSuggestion(row); });
  li.append(highlighted(row.name, addInput.value), when, forget);
  li.addEventListener('click', () => pickSuggestion(row));
  return li;
}

function alwaysChip(row) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.textContent = `+ ${row.name}`;
  chip.setAttribute('aria-label', `הוסף ${row.name}`);
  chip.addEventListener('click', () => addEntry({ name: row.name }));
  return chip;
}

function renderAc() {
  const focused = document.activeElement === addInput && !document.body.classList.contains('picking');
  const typed = addInput.value.trim();
  acRows = focused && typed ? suggestionsFor(typed) : [];
  const always = focused && !typed ? historyRows.filter(r => !openKeys.has(r.key)).slice(0, 6) : [];
  if (acActive >= acRows.length) acActive = -1;
  acListEl.replaceChildren(...acRows.map(acRow));
  acListEl.hidden = !acRows.length;
  acChipsEl.replaceChildren(...always.map(alwaysChip));
  acAlwaysEl.hidden = !always.length;
  const open = acRows.length > 0 || always.length > 0;
  acEl.hidden = !open;
  addInput.setAttribute('aria-expanded', String(acRows.length > 0));
  if (acActive >= 0) addInput.setAttribute('aria-activedescendant', `ac-${acActive}`);
  else addInput.removeAttribute('aria-activedescendant');
}

// בחירה מההצעות: השם מההיסטוריה, וכמות/יחידה אם הוקלדו ("קוט 2")
function pickSuggestion(row) {
  const typed = parseEntry(addInput.value);
  addEntry({ name: row.name, quantity: typed.quantity, unit: typed.unit });
}

function forgetSuggestion(row) {
  historyRows = historyRows.filter(r => r.key !== row.key);
  saveJSON(`history:${currentUser.id}`, historyRows);
  acActive = -1;
  queue({ t: 'forget', key: row.key });
  renderAc();
  addInput.focus();
}

addInput.addEventListener('input', () => { acActive = -1; renderAc(); });
addInput.addEventListener('focus', renderAc);
// יציאה מהשדה סוגרת את ההצעות (באיחור קטן, כדי שלחיצה על הצעה תיקלט קודם)
addInput.addEventListener('blur', () => setTimeout(renderAc, 150));
// בטלפון/APK סגירת המקלדת (כפתור חזור) לא תמיד מוציאה פוקוס מהשדה: מזהים לפי גובה אזור התצוגה
if (window.visualViewport) {
  let base = visualViewport.height, kbOpen = false;
  visualViewport.addEventListener('resize', () => {
    const h = visualViewport.height;
    if (!kbOpen && h > base) base = h;
    if (base - h > 120) kbOpen = true;
    else if (kbOpen && base - h < 60) {
      kbOpen = false;
      if (document.activeElement === addInput) addInput.blur();
      renderAc();
    }
  });
}
// כשהמקלדת עולה הדפדפן/TWA לפעמים מזיז את אזור התצוגה כלפי מעלה (offsetTop) והבר העליון יוצא מהמסך: מצמידים אותו לראש אזור התצוגה
if (window.visualViewport) {
  const topBar = document.querySelector('.top');
  const pinTop = () => { if (topBar) topBar.style.transform = visualViewport.offsetTop > 0 ? `translateY(${visualViewport.offsetTop}px)` : ''; };
  visualViewport.addEventListener('resize', pinTop);
  visualViewport.addEventListener('scroll', pinTop);
}
// לחיצה בתוך ההצעות לא מוציאה את הפוקוס מהשדה: המקלדת בטלפון נשארת פתוחה
for (const type of ['pointerdown', 'mousedown']) acEl.addEventListener(type, (e) => e.preventDefault());
addInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!acRows.length) return;
    e.preventDefault();
    const n = acRows.length;
    acActive = e.key === 'ArrowDown' ? (acActive + 1) % n : (acActive <= 0 ? n - 1 : acActive - 1);
    renderAc();
  } else if (e.key === 'Escape' && !acEl.hidden) {
    acEl.hidden = true;
    acActive = -1;
  }
});

// --- חלונית "לאיזו קטגוריה שייך?" ---
function catChip(cat, suggested) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip' + (suggested ? ' suggested' : '');
  const dot = document.createElement('span');
  dot.className = 'cat-dot';
  dot.style.background = cat.color;
  dot.setAttribute('aria-hidden', 'true');
  chip.append(dot, cat.name);
  if (suggested) chip.setAttribute('aria-describedby', 'cat-hint');
  chip.addEventListener('click', () => chooseCategory(cat.key));
  return chip;
}

function openCatSheet(item) {
  catItem = item;
  catTitleEl.textContent = `לאיזו קטגוריה שייך ״${item.name}״?`;
  const suggestion = categories.find(c => c.key === item.suggestion);
  catHintEl.hidden = !suggestion;
  catHintEl.textContent = suggestion ? `✨ הצעה: ${suggestion.name}` : '';
  catChipsEl.replaceChildren(...categories.map(c => catChip(c, suggestion && c.key === suggestion.key)));
  catScrimEl.hidden = false;
  catSheetEl.hidden = false;
  (catChipsEl.querySelector('.suggested') || catChipsEl.firstElementChild).focus();
}

// סגירה בלי בחירה: הפריט נשאר ב"אחר" ושום דבר לא נשמר
function closeCatSheet() {
  catItem = null;
  catScrimEl.hidden = true;
  catSheetEl.hidden = true;
  addInput.focus();
}

function chooseCategory(key) {
  const item = catItem;
  closeCatSheet();
  if (!item) return;
  if (item.savedList) { setSavedCategory(item, key); return; }
  queue({ t: 'cat', id: item.id, category: key });
}

catScrimEl.addEventListener('click', closeCatSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !catSheetEl.hidden) closeCatSheet(); });

// --- חלונית "עריכת פריט" (#19): שם וקטגוריה ---
const editScrimEl = document.getElementById('edit-scrim');
const editSheetEl = document.getElementById('edit-sheet');
const editNameEl = document.getElementById('edit-name');
const editChipsEl = document.getElementById('edit-chips');
let editItem = null;
let editCategory = '';

function renderEditChips() {
  editChipsEl.replaceChildren(...categories.map((cat) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-checked', String(cat.key === editCategory));
    const dot = document.createElement('span');
    dot.className = 'cat-dot';
    dot.style.background = cat.color;
    dot.setAttribute('aria-hidden', 'true');
    chip.append(dot, cat.name);
    chip.addEventListener('click', () => { editCategory = cat.key; renderEditChips(); editChipsEl.querySelector('[aria-checked="true"]').focus(); });
    return chip;
  }));
}

function openEditSheet(item) {
  editItem = item;
  // בלי קטגוריה מוכרת הפריט מוצג ב"אחר", אבל אף צ'יפ לא מסומן עד שבוחרים
  editCategory = categories.some(c => c.key === item.category) ? item.category : '';
  editNameEl.value = item.name;
  renderEditChips();
  editScrimEl.hidden = false;
  editSheetEl.hidden = false;
  editNameEl.focus();
  editNameEl.select();
}

function closeEditSheet() {
  editItem = null;
  editScrimEl.hidden = true;
  editSheetEl.hidden = true;
}

editSheetEl.addEventListener('submit', (e) => {
  e.preventDefault();
  const item = editItem;
  const name = editNameEl.value.trim();
  if (!item || !name) return;
  closeEditSheet();
  if (name !== item.name) queue({ t: 'patch', id: item.id, body: { name } });
  // קטגוריה שהשתנתה נשמרת כמו בחלונית הקטגוריה: נלמדת לפעם הבאה, לפי השם החדש
  if (editCategory && editCategory !== item.category) queue({ t: 'cat', id: item.id, category: editCategory });
});
document.getElementById('edit-cancel').addEventListener('click', closeEditSheet);
editScrimEl.addEventListener('click', closeEditSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !editSheetEl.hidden) closeEditSheet(); });

clearBtn.addEventListener('click', () => {
  const cleared = lastItems.filter(i => i.checked);
  queue({ t: 'clear' });
  if (cleared.length) {
    showUndo(cleared.length === 1 ? `${cleared[0].name} נמחק` : `${cleared.length} פריטים נמחקו`, () => restoreItems(cleared));
  }
});

// --- רשימות שמורות (#25) ---
// הרשימות (עם הפריטים) נשמרות במכשיר (saved:<uid>), כך ש"הוסף" עובד גם בלי קליטה דרך התור הרגיל.
// שמירה, עריכה ומחיקה של רשימה שמורה דורשות קליטה.
const savedScrimEl = document.getElementById('saved-scrim');
const savedSheetEl = document.getElementById('saved-sheet');
const savedCountEl = document.getElementById('saved-count');
const savedRowsEl = document.getElementById('saved-rows');
const savedEmptyEl = document.getElementById('saved-empty');
const savedEmptySaveEl = document.getElementById('saved-empty-save');
const savedSaveEl = document.getElementById('saved-save');
const saveScrimEl = document.getElementById('save-scrim');
const saveSheetEl = document.getElementById('save-sheet');
const saveNameEl = document.getElementById('save-name');
const saveChipsEl = document.getElementById('save-chips');
const saveHintEl = document.getElementById('save-hint');
const saveMainEl = document.getElementById('save-main');
const saveConfirmEl = document.getElementById('save-confirm');
const pickScrimEl = document.getElementById('pick-scrim');
const pickSheetEl = document.getElementById('pick-sheet');
const pickTitleEl = document.getElementById('pick-title');
const pickCountEl = document.getElementById('pick-count');
const pickRowsEl = document.getElementById('pick-rows');
const pickAddEl = document.getElementById('pick-add');
const slEditEl = document.getElementById('sl-edit');
const slTitleEl = document.getElementById('sl-edit-title');
const slSubEl = document.getElementById('sl-edit-sub');
const slNameEl = document.getElementById('sl-name');
const slGroupsEl = document.getElementById('sl-groups');
const slEmptyEl = document.getElementById('sl-empty');
const qtyScrimEl = document.getElementById('qty-scrim');
const qtySheetEl = document.getElementById('qty-sheet');
const qtyTitleEl = document.getElementById('qty-title');
const qtyInputEl = document.getElementById('qty-input');
const sideEl = document.getElementById('side');
const SAVE_NAMES = ['קניות לשבת', 'על האש', 'ניקיון לבית', 'בסיס שבועי'];
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
let pick = null; // {list, rows: [{item, state: new|buy|dup, bought}], selected: Set}
let qtyItem = null;

// "אותו מוצר" לצורך "כבר ברשימה": ביחיד, בלי ניקוד, גרשיים ואותיות סופיות
function listKey(name) {
  return historyKey(singular(String(name || '').trim())).replace(/['"׳״`]/g, '').replace(/[ךםןףץ]/g, c => FINALS[c]);
}

const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
const openCount = () => lastItems.filter(i => !i.checked).length;
const qtyLabel = (i) => (i.quantity != null ? `${i.quantity} ${i.unit || ''}`.trim() : (i.unit || ''));
const findSaved = (id) => savedLists.find(l => l.id === id);

function storeSaved() {
  if (currentUser) saveJSON(`saved:${currentUser.id}`, savedLists);
}

async function fetchSaved() {
  const user = currentUser;
  const data = await api('/api/saved-lists');
  if (!Array.isArray(data) || currentUser !== user) return;
  savedLists = data;
  storeSaved();
  if (!savedSheetEl.hidden) renderSavedSheet();
  if (slEdit) {
    if (findSaved(slEdit)) renderSlEdit();
    else closeSlEdit(); // נמחקה במכשיר אחר
  }
}

// בקשה ששומרת/משנה רשימה שמורה (בלי תור). בלי קליטה: טוסט ו-null.
async function savedApi(path, method, body) {
  let res;
  try {
    res = await netFetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    res = null;
  }
  if (!res || res.status >= 500) {
    setOffline(true);
    showUndo('אין קליטה, נסו שוב כשתחזור', null, true);
    return null;
  }
  setOffline(false);
  if (res.status === 401) { currentUser = null; showPicker(); return null; }
  let data = null;
  try { data = await res.json(); } catch (e) { /* ריק */ }
  return { ok: res.ok, status: res.status, data };
}

// --- החלונית "רשימות שמורות" ---
function savedRow(list) {
  const li = document.createElement('li');
  li.className = 'saved-row';
  const info = document.createElement('div');
  info.className = 'saved-info';
  const name = document.createElement('b');
  name.textContent = list.name;
  const meta = document.createElement('small');
  const names = list.items.slice(0, 3).map(i => i.name).join(', ');
  meta.textContent = list.items.length
    ? `${plural(list.items.length, 'פריט אחד', 'פריטים')} · ${names}${list.items.length > 3 ? '…' : ''}`
    : 'אין פריטים';
  info.append(name, meta);
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'icon-btn';
  edit.setAttribute('aria-label', `עריכת ${list.name}`);
  edit.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
  edit.addEventListener('click', () => openSlEdit(list.id));
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'pill';
  add.textContent = 'הוסף';
  add.disabled = !list.items.length;
  add.setAttribute('aria-label', `הוסף פריטים מ${list.name}`);
  add.addEventListener('click', () => openPick(list.id));
  li.append(info, edit, add);
  return li;
}

function renderSavedSheet() {
  const n = savedLists.length;
  savedCountEl.textContent = n ? plural(n, 'רשימה אחת', 'רשימות') : '';
  savedRowsEl.replaceChildren(...savedLists.map(savedRow));
  savedRowsEl.hidden = !n;
  savedEmptyEl.hidden = n > 0;
  savedSaveEl.hidden = !n;
  savedEmptySaveEl.disabled = savedSaveEl.disabled = openCount() === 0;
}

function openSavedSheet() {
  renderSavedSheet();
  savedScrimEl.hidden = false;
  savedSheetEl.hidden = false;
  (savedSheetEl.querySelector('.pill:not(:disabled), .primary:not(:disabled), .secondary:not(:disabled)') || savedSheetEl).focus();
  fetchSaved();
}

function closeSavedSheet() {
  savedScrimEl.hidden = true;
  savedSheetEl.hidden = true;
}

document.getElementById('saved-btn').addEventListener('click', openSavedSheet);
savedScrimEl.addEventListener('click', closeSavedSheet);
savedSaveEl.addEventListener('click', openSaveSheet);
savedEmptySaveEl.addEventListener('click', openSaveSheet);

// --- "שמירה כרשימה שמורה": כל מה שעוד לא נקנה, עם קטגוריה וכמות ---
function setSaveConfirm(on) {
  saveConfirmEl.hidden = !on;
  saveMainEl.hidden = on;
  if (on) document.getElementById('save-replace').focus();
}

function openSaveSheet() {
  closeSavedSheet();
  const n = openCount();
  saveNameEl.value = '';
  saveHintEl.textContent = n === 1 ? 'יישמר פריט אחד, בלי מה שנקנה' : `יישמרו ${n} פריטים, בלי מה שנקנה`;
  saveChipsEl.replaceChildren(...SAVE_NAMES.map((name) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = name;
    chip.addEventListener('click', () => { saveNameEl.value = name; setSaveConfirm(false); saveNameEl.focus(); });
    return chip;
  }));
  setSaveConfirm(false);
  saveScrimEl.hidden = false;
  saveSheetEl.hidden = false;
  saveNameEl.focus();
}

function closeSaveSheet() {
  saveScrimEl.hidden = true;
  saveSheetEl.hidden = true;
}

async function doSave(replace) {
  const name = saveNameEl.value.split(/\s+/).filter(Boolean).join(' ');
  if (!name) return;
  const items = lastItems.filter(i => !i.checked)
    .map(({ name: n, category, quantity, unit }) => ({ name: n, category, quantity, unit }));
  const r = await savedApi('/api/saved-lists', 'POST', { name, items, replace });
  if (!r) return;
  if (r.status === 409) { setSaveConfirm(true); return; }
  if (!r.ok) { showUndo('משהו השתבש, נסו שוב', null, true); return; }
  savedLists = savedLists.filter(l => l.id !== r.data.id).concat(r.data);
  storeSaved();
  closeSaveSheet();
  showUndo(`נשמרה "${r.data.name}"`, null);
}

saveSheetEl.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = saveNameEl.value.split(/\s+/).filter(Boolean).join(' ');
  if (!name) return;
  if (savedLists.some(l => l.name === name)) setSaveConfirm(true);
  else doSave(false);
});
saveNameEl.addEventListener('input', () => { if (!saveConfirmEl.hidden) setSaveConfirm(false); });
document.getElementById('save-replace').addEventListener('click', () => doSave(true));
document.getElementById('save-cancel').addEventListener('click', () => { setSaveConfirm(false); saveNameEl.focus(); });
saveScrimEl.addEventListener('click', closeSaveSheet);

// --- "הוסף": בוחרים פריטים מהרשימה השמורה לרשימה הנוכחית ---
// כבר ברשימה (פתוח) = אפור ולא לבחירה, בסוף. ב"נקנו" = לא כפילות: נבחר, וההוספה מחזירה אותו לרשימה.
function openPick(id) {
  const list = findSaved(id);
  if (!list) return;
  const rows = list.items.map((item) => {
    const key = listKey(item.name);
    if (lastItems.some(i => !i.checked && listKey(i.name) === key)) return { item, state: 'dup' };
    const bought = lastItems.find(i => i.checked && listKey(i.name) === key);
    return bought ? { item, state: 'buy', bought } : { item, state: 'new' };
  });
  rows.sort((a, b) => (a.state === 'dup') - (b.state === 'dup'));
  pick = { list, rows, selected: new Set(rows.filter(r => r.state !== 'dup').map(r => r.item.id)) };
  closeSavedSheet();
  pickTitleEl.textContent = list.name;
  renderPick();
  pickScrimEl.hidden = false;
  pickSheetEl.hidden = false;
  (pickAddEl.disabled ? pickRowsEl.querySelector('button') : pickAddEl).focus();
}

function pickRow(row) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  const on = pick.selected.has(row.item.id);
  btn.className = 'pick-row' + (row.state === 'dup' ? ' dup' : '') + (on ? ' on' : '');
  btn.setAttribute('role', 'checkbox');
  btn.setAttribute('aria-checked', String(on));
  btn.disabled = row.state === 'dup';
  const box = document.createElement('span');
  box.className = 'check';
  box.setAttribute('aria-hidden', 'true');
  box.textContent = on ? '✓' : '';
  const info = document.createElement('span');
  info.className = 'info';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = row.item.name;
  info.append(name);
  if (row.state === 'dup') {
    const meta = document.createElement('small');
    meta.className = 'meta';
    meta.textContent = 'כבר ברשימה';
    info.append(meta);
  }
  btn.append(box, info);
  const qtyText = qtyLabel(row.item);
  if (qtyText) {
    const qty = document.createElement('span');
    qty.className = 'qty';
    qty.textContent = qtyText;
    btn.append(qty);
  }
  btn.addEventListener('click', () => {
    if (pick.selected.has(row.item.id)) pick.selected.delete(row.item.id);
    else pick.selected.add(row.item.id);
    const i = pick.rows.indexOf(row);
    renderPick();
    pickRowsEl.querySelectorAll('button')[i].focus();
  });
  li.append(btn);
  return li;
}

function renderPick() {
  const n = pick.selected.size;
  pickCountEl.textContent = `${n} מתוך ${pick.list.items.length}`;
  pickRowsEl.replaceChildren(...pick.rows.map(pickRow));
  pickAddEl.textContent = n === 1 ? 'הוסף פריט אחד' : `הוסף ${n} פריטים`;
  pickAddEl.disabled = n === 0;
}

function closePick() {
  pick = null;
  pickScrimEl.hidden = true;
  pickSheetEl.hidden = true;
}

// הוספה דרך התור הרגיל (#7): פריטים חדשים כ-add, פריטים מ"נקנו" חוזרים לרשימה עם הכמות מהרשימה השמורה.
// ביטול מחזיר בדיוק את המצב הקודם: החדשים נמחקים, ומה שהיה ב"נקנו" חוזר לשם עם הכמות הקודמת.
function addPicked() {
  if (!pick || !pick.selected.size) return;
  const { list, rows, selected } = pick;
  const chosen = rows.filter(r => selected.has(r.item.id));
  closePick();
  const entries = chosen.filter(r => r.state === 'new').map(({ item }) => {
    const e = { name: item.name, tmp: tmpId() };
    if (item.quantity != null) e.quantity = item.quantity;
    if (item.unit) e.unit = item.unit;
    if (item.category) e.category = item.category;
    return e;
  });
  const unbuy = chosen.filter(r => r.state === 'buy');
  if (entries.length) queue({ t: 'add', entries });
  for (const r of unbuy) {
    queue({ t: 'patch', id: r.bought.id,
      body: { checked: false, quantity: r.item.quantity != null ? r.item.quantity : null, unit: r.item.unit || '' } });
  }
  clearTimeout(flashTimer);
  flashKeys = new Set(chosen.map(r => listKey(r.item.name)));
  render(lastItems);
  flashTimer = setTimeout(() => { flashKeys = new Set(); render(lastItems); }, 3000);
  const n = chosen.length;
  showUndo(n === 1 ? `נוסף פריט אחד מ"${list.name}"` : `נוספו ${n} פריטים מ"${list.name}"`, () => {
    for (const e of entries) queue({ t: 'del', id: e.tmp });
    for (const r of unbuy) {
      queue({ t: 'patch', id: r.bought.id,
        body: { checked: true, quantity: r.bought.quantity != null ? r.bought.quantity : null, unit: r.bought.unit || '' } });
    }
  });
}

pickAddEl.addEventListener('click', addPicked);
pickScrimEl.addEventListener('click', closePick);

// --- עריכת רשימה שמורה: מסך מלא, כל שינוי נשמר מיד ---
function openSlEdit(id) {
  if (!findSaved(id)) return;
  closeSavedSheet();
  hideToast();
  slEdit = id;
  slEditEl.append(addForm); // שורת ההוספה הרגילה (#3, #2, #21) מוסיפה עכשיו לרשימה השמורה
  addInput.value = '';
  addInput.placeholder = 'הוסף לרשימה השמורה';
  addInput.setAttribute('aria-label', 'פריט חדש לרשימה השמורה');
  document.body.classList.add('sl-editing');
  slEditEl.hidden = false;
  slNameEl.value = findSaved(id).name;
  renderSlEdit();
  window.scrollTo(0, 0);
  document.getElementById('sl-edit-back').focus();
}

function closeSlEdit() {
  if (!slEdit) return;
  slEdit = null;
  sideEl.prepend(addForm);
  addInput.value = '';
  addInput.placeholder = 'מה צריך לקנות?';
  addInput.setAttribute('aria-label', 'פריט חדש');
  document.body.classList.remove('sl-editing');
  slEditEl.hidden = true;
  closeQty();
  render(lastItems);
  renderAc();
  openSavedSheet();
}

function slItemRow(list, item) {
  const li = document.createElement('li');
  li.className = 'item';
  const info = document.createElement('button');
  info.type = 'button';
  info.className = 'info name-btn sl-item';
  info.setAttribute('aria-label', `כמות של ${item.name}`);
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = item.name;
  info.append(name);
  info.addEventListener('click', () => openQty(list, item));
  li.append(info);
  const qtyText = qtyLabel(item);
  if (qtyText) {
    const qty = document.createElement('span');
    qty.className = 'qty';
    qty.textContent = qtyText;
    qty.addEventListener('click', () => openQty(list, item));
    li.append(qty);
  }
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'del';
  del.textContent = '✕';
  del.setAttribute('aria-label', `מחק ${item.name} מהרשימה השמורה`);
  del.addEventListener('click', () => deleteSavedItem(list, item));
  li.append(del);
  return li;
}

function renderSlEdit() {
  const list = findSaved(slEdit);
  if (!list) return;
  slTitleEl.textContent = list.name;
  slSubEl.textContent = `עריכת רשימה שמורה · ${plural(list.items.length, 'פריט אחד', 'פריטים')}`;
  if (document.activeElement !== slNameEl) slNameEl.value = list.name;
  openKeys = new Set(list.items.map(i => historyKey(i.name)));
  const known = new Set(categories.map(c => c.key));
  slGroupsEl.replaceChildren(...categories.map((cat) => {
    const items = list.items.filter(i => (known.has(i.category) ? i.category : 'other') === cat.key);
    if (!items.length) return null;
    const card = document.createElement('section');
    card.className = 'card group';
    const head = document.createElement('h2');
    head.className = 'group-head';
    const dot = document.createElement('span');
    dot.className = 'cat-dot';
    dot.style.background = cat.color;
    dot.setAttribute('aria-hidden', 'true');
    head.append(dot, cat.name);
    const ul = document.createElement('ul');
    ul.append(...items.map(i => slItemRow(list, i)));
    card.append(head, ul);
    return card;
  }).filter(Boolean));
  slEmptyEl.hidden = list.items.length > 0;
}

// שם: נשמר ביציאה מהשדה (Enter = יציאה)
slNameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); slNameEl.blur(); } });
slNameEl.addEventListener('blur', async () => {
  const list = findSaved(slEdit);
  if (!list) return;
  const name = slNameEl.value.split(/\s+/).filter(Boolean).join(' ');
  if (!name || name === list.name) { slNameEl.value = list.name; return; }
  const r = await savedApi(`/api/saved-lists/${list.id}`, 'PATCH', { name });
  if (r && r.status === 409) showUndo('כבר יש רשימה בשם הזה', null);
  if (!r || !r.ok) { if (document.activeElement !== slNameEl) slNameEl.value = list.name; return; }
  list.name = r.data.name;
  storeSaved();
  renderSlEdit();
});

async function addSavedEntry(entry) {
  const list = findSaved(slEdit);
  if (!list) return;
  const typed = addInput.value;
  addInput.value = '';
  acActive = -1;
  const body = { name: entry.name };
  if (entry.quantity != null && entry.quantity !== '') body.quantity = entry.quantity;
  if (entry.unit) body.unit = entry.unit;
  const r = await savedApi(`/api/saved-lists/${list.id}/items`, 'POST', body);
  if (!r || !r.ok) {
    if (!addInput.value) addInput.value = typed;
    renderAc();
    return;
  }
  const { suggestion, ...item } = r.data;
  const at = list.items.findIndex(i => i.id === item.id);
  if (at >= 0) list.items[at] = item; else list.items.push(item);
  storeSaved();
  renderSlEdit();
  renderAc();
  if (!item.category && !askedNames.has(item.name)) {
    askedNames.add(item.name);
    openCatSheet({ ...item, suggestion, savedList: list.id });
  } else {
    addInput.focus();
  }
}

async function setSavedCategory(item, category) {
  const list = findSaved(item.savedList);
  const own = list && list.items.find(i => i.id === item.id);
  if (!own) return;
  own.category = category;
  storeSaved();
  renderSlEdit();
  const r = await savedApi(`/api/saved-lists/${list.id}/items/${item.id}`, 'PATCH', { category });
  if (!r || !r.ok) fetchSaved();
}

async function deleteSavedItem(list, item) {
  list.items = list.items.filter(i => i !== item);
  storeSaved();
  renderSlEdit();
  const r = await savedApi(`/api/saved-lists/${list.id}/items/${item.id}`, 'DELETE');
  if (!r) fetchSaved(); // בלי קליטה: הפריט חוזר
}

// כמות: אותו פירוש כמו בשורת ההוספה (#21) — "2", "קילו", "3 חבילות". שדה ריק = בלי כמות.
function parseQty(text, name) {
  const t = text.trim();
  if (!t) return { quantity: null, unit: '' };
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return { quantity: Number(t.replace(',', '.')), unit: '' };
  const p = parseEntry(`${t} ${name}`);
  if (p.quantity !== '') return { quantity: Number(p.quantity), unit: p.unit || '' };
  return { quantity: null, unit: t };
}

function openQty(list, item) {
  qtyItem = { list, item };
  qtyTitleEl.textContent = `כמות: ${item.name}`;
  qtyInputEl.value = qtyLabel(item);
  qtyScrimEl.hidden = false;
  qtySheetEl.hidden = false;
  qtyInputEl.focus();
  qtyInputEl.select();
}

function closeQty() {
  qtyItem = null;
  qtyScrimEl.hidden = true;
  qtySheetEl.hidden = true;
}

qtySheetEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!qtyItem) return;
  const { list, item } = qtyItem;
  closeQty();
  const body = parseQty(qtyInputEl.value, item.name);
  Object.assign(item, body);
  storeSaved();
  renderSlEdit();
  const r = await savedApi(`/api/saved-lists/${list.id}/items/${item.id}`, 'PATCH', body);
  if (!r || !r.ok) fetchSaved();
});
document.getElementById('qty-cancel').addEventListener('click', closeQty);
qtyScrimEl.addEventListener('click', closeQty);

// מחיקה בלי אישור: חזרה לחלונית, וטוסט עם ביטול שמחזיר את הרשימה כמו שהייתה
document.getElementById('sl-delete').addEventListener('click', async () => {
  const list = findSaved(slEdit);
  if (!list) return;
  const r = await savedApi(`/api/saved-lists/${list.id}`, 'DELETE');
  if (!r) return;
  savedLists = savedLists.filter(l => l.id !== list.id);
  storeSaved();
  closeSlEdit();
  showUndo(`"${list.name}" נמחקה`, async () => {
    const back = await savedApi('/api/saved-lists/restore', 'POST', { list });
    if (back && back.ok) {
      savedLists = savedLists.filter(l => l.id !== back.data.id).concat(back.data)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id - b.id);
      storeSaved();
      if (!savedSheetEl.hidden) renderSavedSheet();
    } else if (back) {
      showUndo('כבר יש רשימה בשם הזה', null, !savedSheetEl.hidden);
    }
  }, true);
});
document.getElementById('sl-edit-back').addEventListener('click', () => { slNameEl.blur(); closeSlEdit(); });

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!qtySheetEl.hidden) closeQty();
  else if (!catSheetEl.hidden) return;
  else if (!pickSheetEl.hidden) closePick();
  else if (!saveSheetEl.hidden) closeSaveSheet();
  else if (!savedSheetEl.hidden) closeSavedSheet();
  else if (slEdit && document.activeElement !== addInput) closeSlEdit();
});

// --- הוספת כמה פריטים יחד (#26): הדבקה של כמה שורות, פסיקים, או שיתוף מוואטסאפ ---
// הטקסט מתפרק לפריטים (כמות #21, קטגוריה #2), ונפתחת חלונית בדיקה. ההוספה והביטול דרך התור (#7).
const MULTI_MAX = 50;
const BIDI = /[‎‏‪-‮⁦-⁩]/g;
// חותמת וואטסאפ בתחילת שורה: "[29/10, 07:41] מיכל: " או "29/10/2026, 07:41 - מיכל: "
const WA_STAMPS = [
  /^\[\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp]\.?[Mm]\.?)?\]\s*[^:\n]{1,40}?:\s*/,
  /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp]\.?[Mm]\.?)?\s+[-–]\s+[^:\n]{1,40}?:\s*/,
];
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}️‍⃣]/gu;
// תבליט או מספור בתחילת חלק: - – • * · ☐ ☑ ✅ ✔ "1." "1)" (לא "1.5")
const BULLET = /^(?:[-–—•*·▪◦●○☐☑☒✓✔✗✘>]+|\(?\d{1,2}[.)](?!\d))\s*/;
// פסיק מפרק רק אם אחריו רווח, או שאין ספרה באחד הצדדים ("1,5 ק"ג" נשאר שלם)
const SPLIT = /\s*[;؛،]\s*|,\s+|(?<!\d),|,(?!\d)/;

function cleanLine(line) {
  let s = line.replace(BIDI, '').trim();
  for (const re of WA_STAMPS) s = s.replace(re, '');
  return s.replace(EMOJI, '').replace(/\s+/g, ' ').trim();
}

function cleanPart(part) {
  let s = part.trim();
  for (let prev = null; prev !== s;) { prev = s; s = s.replace(BULLET, ''); }
  return s.replace(/[*~]/g, '').replace(/\s[-–—]\s/g, ' ').replace(/[.!?,]+$/, '').replace(/\s+/g, ' ').trim();
}

// טקסט -> {parts: [{raw, text}], skipped: [כותרות]}
function splitText(text) {
  const parts = [];
  const skipped = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const s = cleanLine(line);
    if (!s) continue;
    // כותרת: נגמרת בנקודתיים ("קניות:"), או שורה מודגשת שלמה של וואטסאפ ("*רשימת קניות*")
    if (/[:：]$/.test(s) || /^\*[^*]+\*$/.test(s)) { skipped.push(s.replace(/\*/g, '')); continue; }
    for (const raw of s.split(SPLIT)) {
      const t = cleanPart(raw);
      if (t) parts.push({ raw: raw.trim(), text: t });
    }
  }
  return { parts, skipped };
}

// יותר משורה או יותר מחלק אחד = חלונית בדיקה
function isMulti(text) {
  return /\n/.test(String(text).trim()) || splitText(text).parts.length > 1;
}

const qtyNum = (q) => (q === '' || q == null ? 1 : Number(q) || 1);
const round3 = (x) => String(Math.round(x * 1000) / 1000);

// חלקים -> שורות לחלונית. כפולים (אותו שם מנורמל) מתאחדים: יחידה זהה מחברת כמויות (בלי כמות = 1),
// יחידות שונות שומרות את הראשונה.
function buildRows(parts) {
  const rows = [];
  const byKey = new Map();
  for (const p of parts) {
    const e = parseEntry(p.text);
    if (!e.name) continue;
    const key = listKey(e.name);
    const same = byKey.get(key);
    if (same) {
      if ((same.unit || '') === (e.unit || '')) same.quantity = round3(qtyNum(same.quantity) + qtyNum(e.quantity));
      same.srcs.push(p.raw);
      if (p.unsure != null && same.unsure == null) same.unsure = p.unsure;
      continue;
    }
    const row = { name: e.name, quantity: e.quantity || '', unit: e.unit || '', srcs: [p.raw], key };
    if (p.unsure != null) row.unsure = p.unsure; // #9: מה ש-Gemini קרא בפועל, כשהוא לא בטוח
    byKey.set(key, row);
    rows.push(row);
  }
  return rows;
}

let multi = null; // {rows, skipped, capped}
const multiScrimEl = document.getElementById('multi-scrim');
const multiSheetEl = document.getElementById('multi-sheet');
const multiTitleEl = document.getElementById('multi-title');
const multiCountEl = document.getElementById('multi-count');
const multiRowsEl = document.getElementById('multi-rows');
const multiNoteEl = document.getElementById('multi-note');
const multiAddEl = document.getElementById('multi-add');
let catCache = loadJSON('catCache', {}); // listKey -> קטגוריה מהשרת, לזיהוי גם בלי קליטה

// מצב השורה מול הרשימה: כבר ברשימה (פתוח) / ב"נקנו" / חדש. וקטגוריה מהרשימה או מהמטמון.
function placeRow(row) {
  row.state = 'new';
  row.bought = null;
  if (lastItems.some(i => !i.checked && listKey(i.name) === row.key)) row.state = 'dup';
  else {
    const bought = lastItems.find(i => i.checked && listKey(i.name) === row.key);
    if (bought) { row.state = 'buy'; row.bought = bought; }
  }
  row.on = row.state !== 'dup';
  if (row.learn) return;
  const known = lastItems.find(i => listKey(i.name) === row.key && i.category);
  if (known) row.category = known.category;
  else if (has(catCache, row.key)) row.category = catCache[row.key];
  row.resolved = row.category != null;
}

// קטגוריות מהשרת לשמות שעוד לא מוכרים (בקשה אחת). בלי קליטה נשארים לא מוכרים.
async function resolveRows(rows) {
  const need = rows.filter(r => !r.resolved && r.state !== 'dup');
  if (!need.length) return;
  const res = await api('/api/categories/resolve', { method: 'POST', body: { names: need.map(r => r.name) } });
  need.forEach((r, k) => {
    const hit = Array.isArray(res) && res[k];
    r.resolved = true;
    if (!hit || r.learn) return;
    r.category = hit.category || '';
    r.suggestion = hit.suggestion || null;
    if (hit.category) catCache[r.key] = hit.category;
  });
  saveJSON('catCache', catCache);
  if (multi) renderMulti();
}

function prepareRows(parts) {
  let rows = buildRows(parts);
  const capped = rows.length > MULTI_MAX;
  rows = rows.slice(0, MULTI_MAX);
  rows.forEach(placeRow);
  // כבר ברשימה: בסוף
  rows.sort((a, b) => (a.state === 'dup') - (b.state === 'dup'));
  return { rows, capped };
}

function openMulti(text) {
  const { parts, skipped } = splitText(text);
  const { rows, capped } = prepareRows(parts);
  if (!rows.length && !skipped.length) return;
  showMulti({ rows, skipped, capped });
}

// m: {rows, skipped, capped, note?}. החלונית אולי כבר פתוחה (צילום פתק #9: "קורא את הפתק…")
function showMulti(m) {
  multi = m;
  hideToast();
  if (m.note) setNoteView('review');
  else if (noteState) endNote();
  renderMulti();
  openMultiSheet();
  (multiAddEl.disabled ? document.getElementById('multi-cancel') : multiAddEl).focus({ preventScroll: true });
  resolveRows(m.rows);
}

function openMultiSheet() {
  if (multiSheetEl.hidden) {
    multiScrimEl.hidden = false;
    multiSheetEl.hidden = false;
    multiSheetEl.style.transform = '';
    history.pushState({ multi: true }, '');
  }
  addInput.blur();
  acEl.hidden = true;
}

// סגירה בלי הוספה (רקע, Esc, ביטול, החלקה, אחורה)
function closeMulti(fromPop) {
  if (!multi && !noteState) return;
  multi = null;
  if (noteState) endNote();
  multiScrimEl.hidden = true;
  multiSheetEl.hidden = true;
  if (!fromPop && history.state && history.state.multi) history.back();
  if (matchMedia('(pointer: fine)').matches) addInput.focus();
}

function catOf(key) {
  return categories.find(c => c.key === key);
}

function multiChips(row) {
  const wrap = document.createElement('div');
  wrap.className = 'cat-chips multi-chips';
  const sugg = catOf(row.suggestion);
  const order = sugg ? [sugg, ...categories.filter(c => c !== sugg)] : categories;
  const shown = row.allChips ? order : order.slice(0, 4);
  for (const cat of shown) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (cat.key === (row.learn ? row.category : row.suggestion) ? ' suggested' : '');
    const dot = document.createElement('span');
    dot.className = 'cat-dot';
    dot.style.background = cat.color;
    dot.setAttribute('aria-hidden', 'true');
    chip.append(dot, cat.name);
    chip.addEventListener('click', () => {
      row.category = cat.key;
      row.learn = true;
      row.chips = false;
      catCache[row.key] = cat.key;
      saveJSON('catCache', catCache);
      renderMulti(row, '.mcat');
    });
    wrap.append(chip);
  }
  if (shown.length < order.length) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'chip';
    more.textContent = 'עוד…';
    more.addEventListener('click', () => { row.allChips = true; renderMulti(row, '.multi-chips .chip:nth-child(5)'); });
    wrap.append(more);
  }
  return wrap;
}

function multiRow(row) {
  const li = document.createElement('li');
  const dup = row.state === 'dup';
  li.className = 'mrow' + (row.on ? ' on' : '') + (dup ? ' dup' : '') + (row.editing ? ' editing' : '')
    + (row.chips ? ' open' : '') + (row.unsure != null ? ' unsure' : '');
  const line = document.createElement('div');
  line.className = 'mline';

  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'check';
  box.textContent = row.on ? '✓' : '';
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(row.on));
  box.setAttribute('aria-label', row.name);
  box.disabled = dup;
  box.addEventListener('click', () => { row.on = !row.on; renderMulti(row, '.check'); });

  const cat = catOf(row.category);
  const unknown = !dup && row.resolved && !cat;
  const dot = document.createElement('span');
  dot.className = 'cat-dot';
  dot.style.background = cat ? cat.color : (catOf('other') || categories[0]).color;
  dot.setAttribute('aria-hidden', 'true');

  const text = document.createElement('div');
  text.className = 'mtext';
  if (row.editing) {
    const input = document.createElement('input');
    input.className = 'mname-input';
    input.maxLength = 80;
    input.value = [row.name, row.quantity !== '' ? row.quantity : '', row.unit].filter(Boolean).join(' ');
    input.setAttribute('aria-label', 'שם הפריט');
    let done = false;
    const commit = () => { if (!done) { done = true; editRow(row, input.value); } };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; row.editing = false; renderMulti(row, '.mname'); }
    });
    input.addEventListener('blur', commit);
    text.append(input);
  } else {
    const name = document.createElement(dup ? 'span' : 'button');
    name.className = 'mname' + (dup ? '' : ' name-btn');
    name.textContent = row.name;
    if (!dup) {
      name.type = 'button';
      name.setAttribute('aria-label', `עריכת ${row.name}`);
      name.addEventListener('click', () => { row.editing = true; renderMulti(row, '.mname-input'); });
    }
    text.append(name);
    const src = row.unsure != null ? `נקרא "${row.unsure}", לא בטוח`
      : row.srcs.length > 1 ? row.srcs.map(s => `"${s}"`).join(' + ') : (row.srcs[0] && row.srcs[0] !== row.name ? `"${row.srcs[0]}"` : '');
    if (src) {
      const small = document.createElement('small');
      small.className = 'msrc';
      small.textContent = src;
      text.append(small);
    }
  }
  line.append(box, dot, text);

  if (dup) {
    const meta = document.createElement('small');
    meta.className = 'mtag';
    meta.textContent = 'כבר ברשימה';
    line.append(meta);
  } else if (unknown || row.learn) {
    // לא מוכר: "קטגוריה?" פותח צ'יפים בשורה. אחרי בחירה: שם הקטגוריה (לחיצה משנה)
    const tag = document.createElement('button');
    tag.type = 'button';
    tag.className = 'mcat' + (row.learn ? ' set' : '');
    tag.textContent = row.learn && cat ? cat.name : 'קטגוריה?';
    tag.setAttribute('aria-expanded', String(!!row.chips));
    tag.addEventListener('click', () => { row.chips = !row.chips; renderMulti(row, row.chips ? '.multi-chips .chip' : '.mcat'); });
    line.append(tag);
  }
  const qtyText = qtyLabel({ quantity: row.quantity !== '' ? row.quantity : null, unit: row.unit });
  if (qtyText && !row.editing) {
    const qty = document.createElement('span');
    qty.className = 'qty';
    qty.textContent = qtyText;
    line.append(qty);
  }
  li.append(line);
  if (row.chips && !dup) li.append(multiChips(row));
  return li;
}

// focusRow/sel: אחרי ציור מחדש, הפוקוס חוזר לאותו מקום בשורה
function renderMulti(focusRow, sel) {
  if (!multi) return;
  const { rows, skipped, capped } = multi;
  const n = rows.filter(r => r.on).length;
  multiTitleEl.textContent = rows.length === 1 ? 'נמצא פריט אחד' : `נמצאו ${rows.length} פריטים`;
  multiCountEl.textContent = rows.length ? `${n} מסומנים` : '';
  if (multi.note) {
    noteTitleEl.textContent = rows.length === 1 ? 'זיהינו פריט אחד' : `זיהינו ${rows.length} פריטים`;
    noteSubEl.textContent = `${n} מסומנים`;
  }
  multiRowsEl.replaceChildren(...rows.map(multiRow));
  const notes = [];
  if (skipped.length && multi.note) {
    // #9: {text, crossed}. "דולגו: לסופר: · שמנת (מחוקה)"
    const s = document.createElement('span');
    s.append('דולגו: ');
    skipped.forEach((t, i) => {
      if (i) s.append(' · ');
      const del = document.createElement('s');
      del.textContent = t.text;
      s.append(del);
      if (t.crossed) s.append(' (מחוקה)');
    });
    notes.push(s);
  } else if (skipped.length) {
    const s = document.createElement('span');
    s.append(skipped.length === 1 ? 'דולגה שורה אחת: ' : `דולגו ${skipped.length} שורות: `);
    skipped.forEach((t, i) => {
      if (i) s.append(', ');
      const del = document.createElement('s');
      del.textContent = t;
      s.append(del);
    });
    notes.push(s);
  }
  if (capped) notes.push(document.createTextNode(`הוצגו ${MULTI_MAX} הראשונים`));
  multiNoteEl.replaceChildren(...notes.flatMap((x, i) => (i ? [document.createElement('br'), x] : [x])));
  multiNoteEl.hidden = !notes.length;
  const allDup = rows.length > 0 && rows.every(r => r.state === 'dup');
  multiAddEl.textContent = allDup ? 'הכל כבר ברשימה' : (n === 1 ? 'הוסף פריט אחד' : `הוסף ${n} פריטים`);
  multiAddEl.disabled = n === 0;
  if (focusRow) {
    const li = multiRowsEl.children[rows.indexOf(focusRow)];
    const el = li && li.querySelector(sel);
    if (el) el.focus();
  }
}

// עריכת שם בחלונית: הטקסט מתפרק מחדש (כמות, ואפילו כמה פריטים עם פסיקים)
function editRow(row, value) {
  if (!multi) return;
  const i = multi.rows.indexOf(row);
  if (i < 0) return;
  const fresh = buildRows(splitText(value).parts);
  fresh.forEach((r) => { r.srcs = []; placeRow(r); });
  multi.rows.splice(i, 1, ...fresh);
  renderMulti();
  resolveRows(fresh);
}

// הוספה: פריטים חדשים בבקשה אחת, ומה שב"נקנו" חוזר לרשימה עם הכמות מהטקסט.
// ביטול מחזיר בדיוק את המצב הקודם. בחירות קטגוריה נשארות.
function addMulti() {
  if (!multi) return;
  const chosen = multi.rows.filter(r => r.on && r.state !== 'dup');
  if (!chosen.length) return;
  closeMulti();
  const entries = chosen.filter(r => r.state === 'new').map((r) => {
    const e = { name: r.name, tmp: tmpId() };
    if (r.quantity !== '') e.quantity = r.quantity;
    if (r.unit) e.unit = r.unit;
    if (r.category) e.category = r.category;
    if (r.learn) e.learn = true;
    return e;
  });
  const unbuy = chosen.filter(r => r.state === 'buy');
  if (entries.length) queue({ t: 'add', entries });
  for (const r of unbuy) {
    queue({ t: 'patch', id: r.bought.id,
      body: { checked: false, quantity: r.quantity !== '' ? r.quantity : null, unit: r.unit || '' } });
    if (r.learn) queue({ t: 'cat', id: r.bought.id, category: r.category });
  }
  clearTimeout(flashTimer);
  flashKeys = new Set(chosen.map(r => r.key));
  render(lastItems);
  flashTimer = setTimeout(() => { flashKeys = new Set(); render(lastItems); }, 3000);
  const n = chosen.length;
  showUndo(n === 1 ? 'נוסף פריט אחד' : `נוספו ${n} פריטים`, () => {
    for (const e of entries) queue({ t: 'del', id: e.tmp });
    for (const r of unbuy) {
      queue({ t: 'patch', id: r.bought.id,
        body: { checked: true, quantity: r.bought.quantity != null ? r.bought.quantity : null, unit: r.bought.unit || '' } });
    }
  });
}

multiAddEl.addEventListener('click', addMulti);
document.getElementById('multi-cancel').addEventListener('click', () => closeMulti());
multiScrimEl.addEventListener('click', () => { if (noteZoomed()) setNoteZoom(false); else closeMulti(); });
window.addEventListener('popstate', () => { if (multi || noteState) closeMulti(true); });
document.addEventListener('keydown', (e) => {
  if (!multi && !noteState) return;
  if (e.key === 'Escape') { e.preventDefault(); if (noteZoomed()) setNoteZoom(false); else closeMulti(); }
  // Enter מוסיף (גם כשהפוקוס על עיגול סימון); בשדה עריכה Enter מפרק מחדש
  else if (e.key === 'Enter' && multi && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); addMulti(); }
});

// החלקה למטה סוגרת (מהידית/הכותרת, או מהרשימה כשהיא בראש)
let swipe = null;
multiSheetEl.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || e.target.closest('input')) return;
  if (multiRowsEl.contains(e.target) && multiRowsEl.scrollTop > 0) return;
  swipe = { y: e.touches[0].clientY, dy: 0 };
}, { passive: true });
multiSheetEl.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  swipe.dy = Math.max(0, e.touches[0].clientY - swipe.y);
  if (swipe.dy > 8 && !matchMedia('(min-width: 1000px)').matches) multiSheetEl.style.transform = `translateY(${swipe.dy}px)`;
}, { passive: true });
multiSheetEl.addEventListener('touchend', () => {
  if (!swipe) return;
  const far = swipe.dy > 90;
  swipe = null;
  multiSheetEl.style.transform = '';
  if (far) closeMulti();
});

// הדבקה בשורת ההוספה: יותר משורה או פסיק -> חלונית; שורה אחת -> כמו היום (השלמה #3)
addInput.addEventListener('paste', (e) => {
  if (slEdit) return;
  const text = e.clipboardData && e.clipboardData.getData('text');
  if (!text || !isMulti(text)) return;
  e.preventDefault();
  addInput.value = '';
  renderAc();
  openMulti(text);
});

// --- צילום פתק (#9): תמונה של פתק -> Gemini (דרך השרת) -> אותה חלונית בדיקה של #26 ---
// התמונה מוקטנת בדפדפן, לא נשמרת ולא נכנסת לתור (#7): בלי קליטה מסבירים שצריך אינטרנט.
const NOTE_SIDE = 1600; // הצלע הארוכה, בפיקסלים
const NOTE_WAIT = 55000; // השרת מחכה ל-Gemini עד 45 שניות
const camBtn = document.getElementById('cam-btn');
const noteFileEl = document.getElementById('note-file');
const noteHeadEl = document.getElementById('note-head');
const noteThumbEl = document.getElementById('note-thumb');
const noteTitleEl = document.getElementById('note-title');
const noteSubEl = document.getElementById('note-sub');
const noteHintEl = document.getElementById('note-hint');
const noteRetakeEl = document.getElementById('note-retake');
const noteMsgEl = document.getElementById('note-msg');
const noteActionsEl = document.getElementById('note-actions');
const notePrimaryEl = document.getElementById('note-primary');
const noteSecondaryEl = document.getElementById('note-secondary');
const noteBigEl = document.getElementById('note-big');
const noteDropEl = document.getElementById('note-drop');
const NOTE_ICONS = {
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  blur: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><path d="M9 13h6M12 10v6"/>',
  nosig: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
};
const NOTE_MSGS = {
  empty: { icon: 'blur', title: 'לא מצאתי פריטים בתמונה', text: 'התמונה כנראה מטושטשת או חשוכה.', tips: true,
    primary: 'צלם שוב', secondary: 'סגור' },
  failed: { icon: 'alert', title: 'לא הצלחתי לקרוא את הפתק עכשיו', text: '', primary: 'נסה שוב', secondary: 'סגור' },
  unavailable: { icon: 'alert', title: 'צילום פתק לא זמין כרגע', text: '', secondary: 'סגור' },
  offline: { icon: 'nosig', title: 'צילום פתק צריך אינטרנט',
    text: 'אין עכשיו קליטה. אפשר להקליד את הפריטים או להדביק אותם, וזה יישלח כשתחזור.', secondary: 'הבנתי' },
  choose: { icon: 'cam', title: 'צילום פתק', text: 'צלם את הפתק, או בחר תמונה שלו מהגלריה.',
    primary: 'צלם עכשיו', secondary: 'בחר מהגלריה' },
};
let notePhoto = loadJSON('features', {}).note_photo === true; // יש GEMINI_API_KEY בשרת
let noteState = null; // {view, blob, url, ctrl}: מה שהחלונית מציגה עכשיו מהפתק

const noteOffline = () => offline || !navigator.onLine;

function renderCam() {
  const off = noteOffline();
  camBtn.hidden = !notePhoto;
  camBtn.parentNode.classList.toggle('has-cam', notePhoto);
  camBtn.classList.toggle('off', off);
  camBtn.setAttribute('aria-label', off ? 'צילום פתק (צריך אינטרנט)' : 'צילום פתק');
}
window.addEventListener('online', renderCam);
window.addEventListener('offline', renderCam);

// מה מוצג בחלונית: reading / review / choose / empty, failed, unavailable, offline. null = חלונית #26 רגילה
function setNoteView(view) {
  if (view && !noteState) noteState = {};
  if (noteState) noteState.view = view;
  if (view !== 'review' && view) multi = null;
  const msg = view && view !== 'reading' && view !== 'review';
  noteHeadEl.hidden = !view || msg;
  noteMsgEl.hidden = !msg;
  multiSheetEl.querySelector('.sheet-head').hidden = !!view;
  multiSheetEl.querySelector('.multi-body').hidden = msg;
  if (view && view !== 'review') multiNoteEl.hidden = true;
  document.getElementById('multi-actions').hidden = !!view && view !== 'review';
  noteActionsEl.hidden = !view || view === 'review';
  noteRetakeEl.hidden = view !== 'review';
  noteHintEl.hidden = view !== 'review';
  multiSheetEl.classList.toggle('note-review', view === 'review');
  if (view !== 'review') setNoteZoom(false);
  if (!view) noteState = null;
}

function setNoteImage(url) {
  for (const id of ['note-thumb-img', 'note-side', 'note-big-img']) document.getElementById(id).src = url;
}

function endNote() {
  const st = noteState;
  if (st.ctrl) st.ctrl.abort();
  if (st.url) URL.revokeObjectURL(st.url);
  setNoteView(null);
  setNoteImage('');
}

const noteZoomed = () => !noteBigEl.hidden;
function setNoteZoom(on) {
  noteBigEl.hidden = !on;
  document.body.classList.toggle('note-zoom', on);
  multiSheetEl.classList.toggle('zoomed', on);
}
noteThumbEl.addEventListener('click', () => { if (noteState && noteState.view === 'review') setNoteZoom(!noteZoomed()); });
noteBigEl.addEventListener('click', () => setNoteZoom(false));

function showNoteMsg(kind) {
  const m = NOTE_MSGS[kind];
  setNoteView(kind);
  document.getElementById('note-ic').innerHTML = NOTE_ICONS[m.icon];
  noteMsgEl.classList.toggle('choose', kind === 'choose');
  document.getElementById('note-msg-title').textContent = m.title;
  document.getElementById('note-msg-text').textContent = m.text;
  document.getElementById('note-tips').hidden = !m.tips;
  notePrimaryEl.hidden = !m.primary;
  notePrimaryEl.innerHTML = kind === 'empty' || kind === 'choose'
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NOTE_ICONS.cam}</svg>` : '';
  notePrimaryEl.append(m.primary || '');
  noteSecondaryEl.textContent = m.secondary;
  hideToast();
  openMultiSheet();
  (m.primary ? notePrimaryEl : noteSecondaryEl).focus({ preventScroll: true });
}

notePrimaryEl.addEventListener('click', () => {
  if (!noteState) return;
  if (noteState.view === 'empty' || noteState.view === 'choose') pickNote(true);
  else if (noteState.view === 'failed' && noteState.blob) sendNote(); // אותה תמונה שוב
});
noteSecondaryEl.addEventListener('click', () => {
  if (noteState && noteState.view === 'choose') pickNote(false);
  else closeMulti();
});
noteRetakeEl.addEventListener('click', () => pickNote(true));

// באנדרואיד 14+ בוחר הקבצים בלי capture מציג רק גלריה, אז בטלפון שואלים בעצמנו:
// "צלם עכשיו" (capture) או "בחר מהגלריה". במחשב: בוחר קבצים רגיל.
const touchScreen = matchMedia('(pointer: coarse)');
const noteCameraEl = document.getElementById('note-camera');
function pickNote(camera) {
  if (noteOffline()) { showNoteMsg('offline'); return; }
  const input = camera && touchScreen.matches ? noteCameraEl : noteFileEl;
  input.value = '';
  input.click();
}
camBtn.addEventListener('click', () => {
  if (touchScreen.matches && !noteOffline()) showNoteMsg('choose');
  else pickNote(false);
});
for (const input of [noteFileEl, noteCameraEl]) {
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (file) readNoteFile(file);
  });
}

// 1600px בצלע הארוכה, JPEG 0.8. הכיוון לפי ה-EXIF (צילום לאורך בטלפון)
async function shrinkImage(file) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    const url = URL.createObjectURL(file);
    try {
      src = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const k = Math.min(1, NOTE_SIDE / Math.max(src.width, src.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(src.width * k));
  canvas.height = Math.max(1, Math.round(src.height * k));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // צילום מסך שקוף -> רקע לבן
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  if (src.close) src.close();
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', 0.8));
}

async function readNoteFile(file) {
  if (!notePhoto || !currentUser || slEdit) return;
  if (noteOffline()) { showNoteMsg('offline'); return; }
  if (file.type && !/^image\//.test(file.type)) { showNoteMsg('empty'); return; }
  if (noteState) endNote(); // "צלם שוב": התמונה החדשה מחליפה את הקודמת
  const st = { view: null, blob: null, url: URL.createObjectURL(file), ctrl: null };
  noteState = st;
  setNoteImage(st.url);
  showReading();
  try {
    st.blob = await shrinkImage(file);
  } catch (e) {
    if (noteState === st) showNoteMsg('empty');
    return;
  }
  if (noteState !== st) return; // נסגר בזמן ההקטנה
  URL.revokeObjectURL(st.url);
  st.url = URL.createObjectURL(st.blob);
  setNoteImage(st.url);
  sendNote();
}

// "קורא את הפתק…": התמונה, ו-5 שורות ריקות שמהבהבות
function showReading() {
  setNoteView('reading');
  noteTitleEl.textContent = 'קורא את הפתק…';
  noteSubEl.textContent = 'שולח ל-Gemini';
  notePrimaryEl.hidden = true;
  noteSecondaryEl.textContent = 'ביטול';
  multiRowsEl.replaceChildren(...[38, 55, 30, 47, 36].map((w) => {
    const li = document.createElement('li');
    li.className = 'mrow sk-row';
    li.setAttribute('aria-hidden', 'true');
    li.innerHTML = `<div class="mline"><span class="check"></span><span class="sk" style="width:${w}%"></span></div>`;
    return li;
  }));
  hideToast();
  openMultiSheet();
  noteSecondaryEl.focus({ preventScroll: true });
}

async function sendNote() {
  const st = noteState;
  if (!st || !st.blob) return;
  if (st.view !== 'reading') showReading();
  const ctrl = new AbortController();
  st.ctrl = ctrl;
  const timer = setTimeout(() => ctrl.abort(), NOTE_WAIT);
  const form = new FormData();
  form.append('image', st.blob, 'note.jpg');
  form.append('user', currentUser.name);
  let res = null, data = null;
  try {
    res = await fetch('/api/note-photo', { method: 'POST', body: form, signal: ctrl.signal });
    data = await res.json().catch(() => null);
  } catch (e) {
    res = null; // אין רשת, נגמר הזמן, או ביטול
  } finally {
    clearTimeout(timer);
  }
  if (noteState !== st || st.ctrl !== ctrl) return; // נסגר או הוחלף בינתיים
  st.ctrl = null;
  if (res && res.status === 503 && data && data.error === 'unavailable') showNoteMsg('unavailable');
  else if (!res || !res.ok || !data || !Array.isArray(data.lines)) showNoteMsg('failed');
  else showNoteResult(data);
}

// שורות מ-Gemini -> חלקים ל-buildRows. שורה לא בטוחה נכנסת לפי הניחוש, עם מה שנקרא בפועל.
function showNoteResult(data) {
  const parts = [];
  const skipped = (Array.isArray(data.skipped) ? data.skipped : [])
    .filter(s => s && s.text).map(s => ({ text: String(s.text), crossed: s.reason === 'crossed' }));
  for (const line of data.lines) {
    const read = String((line && line.text) || '').trim();
    if (!read) continue;
    const unsure = line.unsure ? read : null;
    // "חלב x2", "x2 חלב" -> "חלב 2", כדי שהכמות (#21) תיקרא
    const text = String((line.unsure && line.guess) || read)
      .replace(/\s*[x×X*]\s*(\d+(?:[.,]\d+)?)\s*$/, ' $1').replace(/^[x×X*]?\s*(\d+(?:[.,]\d+)?)\s*[x×X*]\s+/, '$1 ');
    const split = splitText(text);
    split.skipped.forEach(t => skipped.push({ text: t, crossed: false }));
    for (const p of split.parts) parts.push({ raw: split.parts.length === 1 ? read : p.raw, text: p.text, unsure });
  }
  const { rows, capped } = prepareRows(parts);
  if (!rows.length) { showNoteMsg('empty'); return; }
  showMulti({ rows, skipped, capped, note: true });
}

// מסך רחב: גרירת תמונה לחלון (אזור מקווקו בסרגל הצד רק בזמן הגרירה), והדבקת צילום מסך
const wideScreen = matchMedia('(min-width: 1000px)');
let dragDepth = 0;
const fileDrag = (e) => notePhoto && currentUser && !slEdit && e.dataTransfer
  && Array.from(e.dataTransfer.types || []).includes('Files');
const imageOf = (files) => Array.from(files || []).find(f => /^image\//.test(f.type));
window.addEventListener('dragenter', (e) => {
  if (!fileDrag(e)) return;
  e.preventDefault();
  dragDepth++;
  if (wideScreen.matches && noteDropEl.hidden) { noteDropEl.hidden = false; addInput.blur(); acEl.hidden = true; }
});
window.addEventListener('dragover', (e) => {
  if (!fileDrag(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', (e) => {
  if (!fileDrag(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; noteDropEl.hidden = true; }
});
window.addEventListener('drop', (e) => {
  if (!fileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  noteDropEl.hidden = true;
  const file = imageOf(e.dataTransfer.files);
  if (file) readNoteFile(file);
});
// Ctrl+V עם תמונה בכל מקום. טקסט ממשיך כמו ב-#26 (ההאזנה של שורת ההוספה)
document.addEventListener('paste', (e) => {
  if (!notePhoto || !currentUser || slEdit) return;
  const file = imageOf(e.clipboardData && e.clipboardData.files);
  if (!file) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  readNoteFile(file);
}, true);
renderCam();

// שיתוף מוואטסאפ (share_target במניפסט, אנדרואיד): /share?title=&text=
let sharedText = null;
function readShare() {
  if (location.pathname !== '/share') return;
  const q = new URLSearchParams(location.search);
  const title = (q.get('title') || '').trim();
  const text = (q.get('text') || '').trim();
  // וואטסאפ שולח את ההודעה ב-text; title (למשל שם הצ'אט) רק כשאין טקסט
  sharedText = text || title || null;
  history.replaceState(null, '', '/');
}
function openShared() {
  const text = sharedText;
  sharedText = null;
  if (text) openMulti(text);
}

// חיבור מהמתכונים: /?add=<JSON של מערך פריטים, מקודד ל-URL>
// הפריטים נשמרים בצד עד שיש משתמש, ונשלחים לרשימה שלו.
function readAddParam() {
  const raw = new URLSearchParams(location.search).get('add');
  if (!raw) return;
  try {
    const items = JSON.parse(raw);
    if (Array.isArray(items)) pendingItems = items;
  } catch (err) {
    console.error('bad add param', err);
  }
  if (!pendingItems) history.replaceState(null, '', location.pathname);
}

function flushPending() {
  if (!pendingItems) return;
  const entries = pendingItems.filter(i => i && String(i.name || '').trim())
    .map(i => ({ ...i, name: String(i.name).trim(), tmp: tmpId() }));
  pendingItems = null;
  history.replaceState(null, '', location.pathname);
  if (entries.length) queue({ t: 'add', entries });
}

// קיצורי דרך מהאייקון (manifest shortcuts): /?action=add | done | user
let shortcut = new URLSearchParams(location.search).get('action');
function runShortcut() {
  const action = shortcut;
  shortcut = null;
  if (!action) return;
  history.replaceState(null, '', location.pathname);
  if (action === 'add') {
    if (storeOn) addForm.classList.add('open');
    addInput.focus();
    addInput.scrollIntoView({ block: 'center' });
  } else if (action === 'done') {
    if (!doneEl.hidden) {
      setDoneOpen(true, false);
      doneEl.scrollIntoView({ block: 'center' });
    }
  } else if (action === 'user') {
    showPicker();
  }
}

async function start() {
  readAddParam();
  readShare();
  // מזהים זמניים נשמרים רק כל עוד יש פעולות שמחכות לשליחה
  if (!outbox.length) { idMap = {}; saveJSON('idMap', idMap); }
  renderNet();
  cachedGet('/api/features', 'features').then((f) => { notePhoto = !!(f && f.note_photo); renderCam(); });
  const list = await cachedGet('/api/categories', 'categories');
  if (Array.isArray(list) && list.length) categories = list; // אחרת נשארים עם "אחר" בלבד
  const all = await cachedGet('/api/users', 'users');
  users = Array.isArray(all) ? all : [];
  const uid = savedUid();
  const user = users.find(u => u.id === uid);
  if (user) {
    await enterUser(user);
  } else {
    if (uid && !offline) clearUid(); // בלי קליטה לא מוחקים: אולי פשוט אין עותק של המשתמשים
    showPicker();
  }
}

// במסך רחב עם מקלדת, השדה מוכן להקלדה מיד
if (matchMedia('(min-width: 1000px) and (pointer: fine)').matches) {
  addInput.focus();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
start();
