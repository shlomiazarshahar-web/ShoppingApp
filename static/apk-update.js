// בדיקת עדכון לאפליקציית ה-APK (TWA). הקובץ זהה בכל האפליקציות: מעתיקים אותו כמו שהוא ומשנים רק את הקריאה ל-init.
// הגרסה המותקנת מגיעה מכתובת הפתיחה של ה-APK (/?apk=<versionCode>, נקבעת ב-build-apk.ps1) ונשמרת בטלפון.
// הגרסה האחרונה מגיעה מהשרת (/api/app-version). אם יש חדשה יותר, מוצג פס עם כפתור הורדה.
// בדפדפן רגיל (לא מתוך ה-APK) לא מוצג כלום. המפרט: PlantAppAPK\HANDOFF-apk-build-and-update.md
const ApkUpdate = (() => {
  const KEY = 'apk_installed'; // versionCode המותקן. "0" = APK ישן מלפני הפיצ'ר (מזוהה לפי ה-referrer)
  const SKIP = 'apk_skip'; // "אחר כך": {code, until}
  const cfg = { pkg: '', api: '/api/app-version', mount: null, every: 6 * 3600e3, snooze: 3 * 86400e3 };
  let lastCheck = 0;

  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CSS = `
.apkup{display:flex;gap:10px;align-items:flex-start;box-sizing:border-box;width:calc(100% - 24px);max-width:616px;
  margin:calc(10px + env(safe-area-inset-top,0px)) auto 0;padding:12px;border-radius:14px;
  background:var(--upd-bg,#e2eedf);color:var(--upd-ink,#1d2a1f);font-family:var(--upd-font,inherit);font-size:13px;line-height:1.45}
.apkup-ic{width:34px;height:34px;border-radius:50%;flex:none;display:grid;place-items:center;
  background:var(--upd-accent,#2f6b3a);color:var(--upd-on-accent,#fff)}
.apkup-ic svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.apkup-tx{flex:1;min-width:0}
.apkup-tx b{display:block;font-size:14px}
.apkup-tx small{display:block;font-size:12.5px;color:var(--upd-muted,#5f6d61)}
.apkup-btns{display:flex;gap:6px;align-items:center;margin-top:8px}
.apkup-go{display:inline-block;border-radius:10px;padding:7px 16px;font-weight:600;font-size:13px;text-decoration:none;
  background:var(--upd-accent,#2f6b3a);color:var(--upd-on-accent,#fff)}
.apkup-later{background:none;border:0;padding:7px 8px;font:inherit;font-size:13px;color:var(--upd-accent,#2f6b3a);cursor:pointer}`;
  const ICON = '<svg viewBox="0 0 24 24"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>';
  const DONE = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  // מהכתובת או מה-referrer, פעם אחת בפתיחה. מוחקים את ?apk מהכתובת כדי שלא יישאר בהיסטוריה
  function readInstalled() {
    const q = new URLSearchParams(location.search);
    const code = q.get('apk');
    if (code !== null) {
      if (/^\d+$/.test(code)) set(KEY, code);
      q.delete('apk');
      const rest = q.toString();
      history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
    } else if (get(KEY) === null && cfg.pkg && document.referrer.startsWith(`android-app://${cfg.pkg}`)) {
      set(KEY, '0');
    }
  }

  const installed = () => { const v = get(KEY); return v === null ? null : Number(v); };

  // {code, name, url} מהשרת, או null כשאין APK
  async function fetchLatest() {
    const res = await fetch(cfg.api, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error(String(res.status));
    const d = await res.json();
    return d && d.code ? d : null;
  }

  // למסך ההגדרות: {inApp, installed, latest, hasUpdate}. latest = undefined כשהשרת לא ענה
  async function status() {
    const inst = installed();
    let latest;
    try { latest = await fetchLatest(); } catch (e) { latest = undefined; }
    return { inApp: inst !== null, installed: inst, latest, hasUpdate: inst !== null && !!latest && latest.code > inst };
  }

  function hide() {
    const el = document.getElementById('apk-update');
    if (el) el.remove();
  }

  function show(latest) {
    let el = document.getElementById('apk-update');
    if (!el) {
      el = document.createElement('div');
      el.id = 'apk-update';
      el.className = 'apkup';
      el.setAttribute('role', 'status');
      (cfg.mount || document.body).prepend(el);
    }
    el.innerHTML = `<span class="apkup-ic">${ICON}</span><div class="apkup-tx"><b>גרסה חדשה של האפליקציה</b>
      <small>גרסה ${esc(latest.name)} מוכנה. מורידים ומתקינים מעל הקיימת, בלי למחוק.</small>
      <div class="apkup-btns"><a class="apkup-go" href="${esc(latest.url)}" download>להוריד</a>
      <button type="button" class="apkup-later">אחר כך</button></div></div>`;
    el.querySelector('.apkup-later').addEventListener('click', () => {
      set(SKIP, JSON.stringify({ code: latest.code, until: Date.now() + cfg.snooze }));
      hide();
    });
    // ההורדה עצמה עוברת לדפדפן; כאן רק מסבירים מה עושים אחריה
    el.querySelector('.apkup-go').addEventListener('click', () => setTimeout(() => {
      el.innerHTML = `<span class="apkup-ic">${DONE}</span><div class="apkup-tx"><b>ההורדה התחילה</b>
        <small>כשהיא מסתיימת פותחים את הקובץ מההתראה או מ"הורדות", ומאשרים "התקנה".</small>
        <div class="apkup-btns"><button type="button" class="apkup-later">סגירה</button></div></div>`;
      el.querySelector('.apkup-later').addEventListener('click', hide);
    }, 300));
  }

  // force: גם אם המשתמש לחץ "אחר כך" (למשל מכפתור בהגדרות)
  async function check(force = false) {
    if (installed() === null) return null;
    lastCheck = Date.now();
    const st = await status();
    if (!st.hasUpdate) { if (st.latest !== undefined) hide(); return st; }
    let skip = null;
    try { skip = JSON.parse(get(SKIP) || 'null'); } catch (e) {}
    if (force || !skip || skip.code !== st.latest.code || Date.now() > skip.until) show(st.latest);
    return st;
  }

  function init(options = {}) {
    Object.assign(cfg, options);
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    readInstalled();
    check().catch(() => {});
    // חוזרים לאפליקציה אחרי כמה שעות: בודקים שוב
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck > cfg.every) check().catch(() => {});
    });
  }

  return { init, check, status, show, hide };
})();
