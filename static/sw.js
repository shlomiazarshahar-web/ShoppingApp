// מטמון לקבצי המעטפת בלבד. ה-API תמיד מהרשת (בלי קליטה האפליקציה משתמשת במה שנשמר ב-localStorage).
const CACHE = 'shopping-v25';
const SHELL = ['/', '/static/style.css', '/static/app.js', '/static/apk-update.js', '/manifest.webmanifest',
  '/static/icons/icon-192.png', '/static/icons/icon.svg'];
// בקליטה חלשה לא מחכים לרשת יותר מזה: עוברים למטמון (והרשת ממשיכה לעדכן אותו ברקע)
const NET_WAIT = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // /download/: קובץ ה-APK, תמיד מהרשת ולא נשמר במטמון
  if (req.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/download/')) return;
  const nav = req.mode === 'navigate';
  // רשת קודם; רק תשובה תקינה נשמרת (לא 502 כשהשרת למטה)
  const network = fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  const cached = () => caches.match(req, { ignoreSearch: nav })
    .then((hit) => hit || (nav ? caches.match('/') : undefined));
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const fallback = () => cached().then((hit) => {
      if (done) return;
      if (hit) { done = true; resolve(hit); }
    });
    const timer = setTimeout(fallback, NET_WAIT);
    network.then((res) => {
      if (done) return;
      if (res.ok || res.type === 'opaque' || !nav) { done = true; clearTimeout(timer); resolve(res); return; }
      // ניווט שקיבל שגיאה מהשרת: מעדיפים את המעטפת מהמטמון
      cached().then((hit) => { if (!done) { done = true; clearTimeout(timer); resolve(hit || res); } });
    }, () => {
      clearTimeout(timer);
      cached().then((hit) => { if (!done) { done = true; resolve(hit || Response.error()); } });
    });
  }));
});

// התראת חזרה (#31): לחיצה מחזירה לרשימה (חלון קיים אם יש, אחרת פותחים חדש)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('/');
  }));
});
