# Handoff: בניית APK אוטומטית + בדיקת עדכון מתוך האפליקציה

> ## ⚠️ כלל ברזל
> **אסור להריץ deploy לסביבת production, ואסור להתקין APK בטלפון, בלי אישור מפורש של שלומי.**
> בסביבת פיתוח (dev) Claude רשאי להריץ בנייה ו-deploy בעצמו, ידנית.
>
> **חריג יחיד:** בפרויקט "אפליקציית צמחים" (PlantApp) יש ל-Claude אישור קבוע להריץ את `deploy.bat` ואת `build-apk.bat` בעצמו.
> בכל פרויקט אחר (אפליקציית מתכונים, אפליקציית קניות וכו') הכלל הרגיל חל: שלומי מאשר, או ש-Claude נותן את הפקודה המדויקת ושלומי מריץ.

המקור (reference) הוא אפליקציית הצמחים. כל מה שכתוב כאן עובד בה מאז 2026-10-29 (גרסה 1.0.3).
המטרה: שבכל אפליקציה זה יהיה **אותו מנגנון ואותה התנהגות בטלפון**, רק עם שמות ונתיבים אחרים (טבלה בסעיף 8).

---

## 1. מה המנגנון עושה

1. **בנייה:** `build-apk.bat` (לחיצה כפולה, או Claude מריץ) בונה APK חתום מהאתר עם Bubblewrap (עטיפת TWA), מעלה גרסה ב-1, וחותם **תמיד עם אותו מפתח**.
2. **פרסום:** הסקריפט מעתיק את ה-APK לתיקיית `data/apk` של האפליקציה (שהיא ה-volume שלה ב-NAS) וכותב לידו `version.json`. מרגע זה:
   - `https://<host>/download/<app>.apk` מוריד את הגרסה החדשה.
   - `https://<host>/api/app-version` מחזיר `{"code": 4, "name": "1.0.3", "url": "/download/<app>.apk"}`.
3. **בטלפון:** כל APK נפתח בכתובת `/?apk=<versionCode>`, כך שהאתר יודע איזו גרסה מותקנת. הקובץ `static/apk-update.js` בודק מול השרת, ואם יש חדשה מציג פס **"גרסה חדשה של האפליקציה"** עם כפתור **"להוריד"**. בהגדרות יש שורה **"גרסת האפליקציה"**.

אין צורך ב-deploy כדי לפרסם APK חדש: מספיק לבנות, כי `data/apk` נקרא בזמן ריצה. deploy נדרש רק פעם אחת, כשמוסיפים את הקוד (סעיפים 5-6).

---

## 2. הכלים (פעם אחת למחשב, כבר מותקן אצל שלומי)

| כלי | איפה | הערה |
|---|---|---|
| Node.js + npm | מותקן | |
| Bubblewrap CLI | `%APPDATA%\npm\bubblewrap.cmd` | `npm i -g @bubblewrap/cli` |
| JDK 17 + Android SDK | `C:\Users\shlom\.bubblewrap` | הורדו בהרצה הראשונה של bubblewrap. הנתיבים ב-`.bubblewrap\config.json` (`jdkPath`, `androidSdkPath`) |

הכלים משותפים לכל האפליקציות. **לא** מתקינים שוב לכל אפליקציה.

בדיקה: `bubblewrap doctor` (מ-PowerShell, אחרי שמגדירים `JAVA_HOME` ו-`ANDROID_HOME` כמו בתחילת `build-apk.ps1`).

---

## 3. הקמת פרויקט APK לאפליקציה חדשה (פעם אחת לאפליקציה)

### 3.1 תנאים מוקדמים

- לאפליקציה יש כתובת **HTTPS ציבורית** קבועה (אצלנו: Tailscale Funnel, `<name>.tailf4515f.ts.net`). TWA לא עובד בלי HTTPS.
- יש web manifest תקין עם `name`, `icons` (כולל 512 ו-maskable 512), `start_url`, `display: standalone`.

### 3.2 תיקייה, פרויקט ומפתח

```
mkdir Y:\AppData\<App>APK
cd Y:\AppData\<App>APK
bubblewrap init --manifest https://<host>/<manifest-path> --directory twa
```

ב-init:
- **packageId**: למשל `net.tailf4515f.recipes`. **נקבע פעם אחת ולעולם לא משתנה.** שינוי = אפליקציה אחרת בטלפון, וההתקנה מעל לא תעבוד.
- **signing key**: ליצור מפתח חדש בנתיב `Y:\AppData\<App>APK\signing.keystore`, alias `my-key-alias`.
- את הסיסמאות שומרים בקובץ `signing-key-info.txt` באותה תיקייה, בשורות בדיוק בפורמט הזה (הסקריפט קורא לפי התחילית):
  ```
  Key store password: <...>
  Key password: <...>
  ```
- **מפתח נפרד לכל אפליקציה.** לא להעתיק את ה-keystore של הצמחים.

> **אסור לאבד, למחוק או להחליף את `signing.keystore` ו-`signing-key-info.txt`.** בלעדיהם אי אפשר להתקין גרסה חדשה מעל הקיימת בטלפון (רק למחוק ולהתקין מחדש). לא מציגים את התוכן שלהם, לא מעתיקים לתיקייה משותפת ולא מעלים ל-git. Claude לא קורא את `signing-key-info.txt` (רק הסקריפט קורא אותו בזמן ריצה).

### 3.3 Digital Asset Links (כדי שהאפליקציה תיפתח בלי שורת כתובת)

1. טביעת האצבע של המפתח (SHA-256), אחרי הבנייה הראשונה:
   ```
   "%USERPROFILE%\.bubblewrap\android_sdk\build-tools\<ver>\apksigner.bat" verify --print-certs <app>-1.0.1.apk
   ```
   (`build-apk.ps1` מדפיס אותה בסוף כל בנייה, בשורה "חתימה:").
2. בשרת: route `/.well-known/assetlinks.json` (העתק מ-`PlantApp\app.py`, פונקציה `assetlinks`) שקורא `TWA_PACKAGE` ו-`TWA_SHA256` מה-env.
3. את שתי השורות ל-`.env` **שלומי מדביק** (ה-`.env` נוצר ב-NAS ולא נכתב מ-Windows). Claude שם אותן ב-`env-add.txt` ומבקש משלומי להדביק ואז למחוק את הקובץ.
4. בדיקה: `https://<host>/.well-known/assetlinks.json` מחזיר את ה-package ואת טביעת האצבע.

---

## 4. build-apk.bat / build-apk.ps1

מעתיקים את שני הקבצים מ-`Y:\AppData\PlantAppAPK` ומשנים רק את מה שבטבלה בסעיף 8 (שם הקובץ `hagina`, תיקיית `PlantApp\data\apk`, הכתובת בהודעה בסוף).

מה הסקריפט עושה, לפי הסדר:

1. טוען את `JAVA_HOME` / `ANDROID_HOME` מ-`.bubblewrap\config.json`, ומוחק את `NoDefaultCurrentDirectoryInExePath` (ב-shell של Claude הוא מוגדר ושובר את `gradlew.bat`).
2. קורא את שתי הסיסמאות מ-`signing-key-info.txt` למשתני הסביבה `BUBBLEWRAP_KEYSTORE_PASSWORD` / `BUBBLEWRAP_KEY_PASSWORD`. לא מדפיס ולא שומר אותן.
3. מחשב גרסה חדשה: `appVersionName` +1 בספרה האחרונה (1.0.2 → 1.0.3), `appVersionCode` +1.
4. `bubblewrap merge --skipVersionUpgrade --ignore short_name --ignore shortcuts`: מושך שינויים מה-manifest של האתר (שם, צבעים, אייקונים). **לא** להוסיף `--ignore maskableIcons`: באג ב-merge מעתיק אז את iconUrl ל-maskableIconUrl.
5. **קובע `startUrl` ל-`/?apk=<versionCode החדש>`** ב-`twa\twa-manifest.json` (החלפת טקסט, לא ConvertTo-Json, כדי לא לשבור את הקובץ). חייב לבוא **אחרי** merge, כי merge מחזיר את `start_url` של האתר.
6. `bubblewrap update --appVersionName <new>` (מעלה את ה-versionCode ב-1 ומייצר מחדש את פרויקט האנדרואיד), ואז `bubblewrap build` (בונה וחותם).
7. מעתיק ל-`<app>-<ver>.apk` / `.aab` בתיקיית ה-APK (היסטוריה), ול-`<App>\data\apk\<app>.apk` דרך קובץ `.tmp` והחלפה (שהורדה באמצע לא תקבל קובץ חצי כתוב).
8. **רק אחרי שה-APK במקום**, כותב `<App>\data\apk\version.json` (UTF-8 בלי BOM, דרך `.tmp`):
   ```json
   {"code":4,"name":"1.0.3","built":"2026-10-29T11:20:00"}
   ```
9. מדפיס נתיב, גרסה, זמן, טביעת אצבע, וקישור ההורדה.

זמן בנייה: כמה דקות (הראשונה ארוכה יותר, gradle מוריד תלויות). Claude מריץ:
```
powershell -NoProfile -ExecutionPolicy Bypass -File "Y:\AppData\<App>APK\build-apk.ps1"
```
(ברקע, כי זה יכול לעבור 10 דקות.)

---

## 5. בשרת (Flask): הורדה וגרסה

ב-`docker-compose.yml` צריך ש-`./data` יהיה volume (כבר כך בשלוש האפליקציות), ו-`APK_DIR` ברירת מחדל `/data/apk`.

```python
APK_DIR = os.environ.get("APK_DIR", "/data/apk")


@app.route("/download/<app>.apk")
def download_apk():
    # ה-APK האחרון שנבנה (build-apk.ps1 מעתיק אותו ל-data/apk), להתקנה ישירה מהטלפון
    response = send_from_directory(APK_DIR, "<app>.apk", as_attachment=True,
                                   mimetype="application/vnd.android.package-archive")
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.route("/api/app-version")
def app_version():
    # הגרסה האחרונה של ה-APK, לבדיקת העדכון באפליקציה (static/apk-update.js)
    try:
        with open(os.path.join(APK_DIR, "version.json"), encoding="utf-8-sig") as f:
            v = json.load(f)
        info = {"code": int(v["code"]), "name": str(v["name"]), "url": "/download/<app>.apk"}
    except (OSError, ValueError, KeyError, TypeError):
        info = {}
    response = jsonify(info)
    response.headers["Cache-Control"] = "no-store"
    return response
```

- **בלי** בדיקת משתמש/עוגייה על שני ה-routes (הבדיקה רצה גם לפני שבחרו משתמש).
- אם האפליקציה בודקת התחברות ב-`before_request`, להחריג את `/api/app-version` ואת `/download/`.
- אין `version.json` → `{}` → האפליקציה לא מציגה כלום.

---

## 6. בטלפון: הקובץ apk-update.js (זהה בכל האפליקציות)

### 6.1 התקנה

1. **להעתיק כמו שהוא** את `Y:\AppData\PlantApp\static\apk-update.js` לתיקיית ה-static של האפליקציה. לא לשנות בו טקסטים או התנהגות. שינוי במנגנון נעשה בצמחים ומועתק לכולם.
2. ב-HTML הראשי, אחרי הסקריפט של האפליקציה:
   ```html
   <script src="/static/apk-update.js"></script>
   <script>ApkUpdate.init({ pkg: '<packageId>' });</script>
   ```
   אפשרויות נוספות ל-init (בדרך כלל לא צריך): `api` (ברירת מחדל `/api/app-version`), `mount` (אלמנט שבתחילתו מוצג הפס; ברירת מחדל `document.body`), `every` (בדיקה חוזרת כשחוזרים לאפליקציה, 6 שעות), `snooze` ("אחר כך", 3 ימים).
3. **צבעים:** הקובץ מזריק CSS משלו, שמשתמש רק במשתנים האלה. מגדירים אותם ב-CSS של האפליקציה, ממופים לערכת הנושא שלה, כך שהם עוברים לבד בין בהיר לכהה:
   ```css
   :root{--upd-bg:...;--upd-ink:...;--upd-muted:...;--upd-accent:...;--upd-on-accent:...;--upd-font:...}
   ```
   (המיפוי לכל אפליקציה בטבלה בסעיף 8.) אם המצב הכהה מוגדר על אלמנט אחר ולא על `<html>`, להגדיר את המשתנים גם שם.
4. **Service worker:** להוסיף `/static/apk-update.js` לרשימת קבצי המעטפת, להעלות את שם המטמון (`CACHE`), ולוודא שבקשות ל-`/download/` ול-`/api/` **לא** נענות מהמטמון.
5. אם ה-service worker עונה לניווט מהמטמון: להתאים בקשה עם `?apk=` גם ל-`/` (בצמחים: `caches.match(req, { ignoreSearch: true })` לניווט).

### 6.2 התנהגות (המפרט, לבדוק שזה מה שקורה)

| מצב | מה רואים |
|---|---|
| נפתח בדפדפן רגיל (לא מה-APK) | כלום: לא פס ולא שורה בהגדרות |
| נפתח מה-APK, הגרסה המותקנת = האחרונה | אין פס. בהגדרות: "גרסת האפליקציה · מעודכנת · גרסה X" + כפתור "לבדוק" |
| נפתח מה-APK, יש גרסה חדשה | פס למעלה: **"גרסה חדשה של האפליקציה"** / "גרסה X מוכנה. מורידים ומתקינים מעל הקיימת, בלי למחוק." / **"להוריד"** · "אחר כך". בהגדרות: "יש גרסה חדשה: X" + "להוריד" |
| לחצו "להוריד" | ההורדה עוברת לדפדפן, והפס מתחלף ל-**"ההורדה התחילה"** / "כשהיא מסתיימת פותחים את הקובץ מההתראה או מ"הורדות", ומאשרים "התקנה"." / "סגירה" |
| לחצו "אחר כך" | הפס נעלם ל-3 ימים לאותה גרסה. גרסה חדשה יותר מציגה אותו מיד. "לבדוק" בהגדרות מציג אותו שוב |
| APK ישן מלפני הפיצ'ר (בלי `?apk=`) | מזוהה לפי `document.referrer` = `android-app://<packageId>`, נחשב גרסה 0, ולכן מוצע עדכון |
| השרת לא עונה | אין פס. בהגדרות: "אין חיבור לשרת כרגע" + "לבדוק" |

איפה נשמר: `localStorage.apk_installed` (versionCode), `localStorage.apk_skip` ({code, until}). הפרמטר `?apk=` נמחק מהכתובת מיד אחרי הקריאה.

### 6.3 שורה בהגדרות

כל אפליקציה מציירת את השורה בסגנון שלה, אבל עם אותם טקסטים ואותה לוגיקה. API:

```js
const st = await ApkUpdate.status();   // {inApp, installed, latest, hasUpdate}; latest === undefined = השרת לא ענה
await ApkUpdate.check(true);           // בודק עכשיו ומציג את הפס גם אם נדחה ב"אחר כך"; מחזיר את אותו אובייקט
```

- `!st.inApp` → להסתיר את השורה.
- כותרת: "גרסת האפליקציה". שורת משנה וכפתור לפי הטבלה בסעיף 6.2.
- דוגמה מלאה: `PlantApp\static\screens\settings.js`, החלק "גרסת האפליקציה".

---

## 7. בדיקה לפני שמבקשים משלומי לבדוק בטלפון

1. מקומית, עם `version.json` בדיקה בתיקיית APK זמנית (`APK_DIR`):
   - `/#...` רגיל → אין פס, אין שורה.
   - `/?apk=1#...` (קוד נמוך) → פס, והכתובת מתנקה מ-`?apk`. "אחר כך" → נעלם, ואחרי רענון עדיין לא מופיע.
   - `/?apk=<הקוד ב-version.json>` → אין פס, בהגדרות "מעודכנת".
   - בהיר וכהה.
2. אחרי deploy: `curl https://<host>/api/app-version` מחזיר את הגרסה, ו-`/download/<app>.apk` מוריד קובץ.
3. בטלפון (שלומי): לפתוח את האפליקציה הישנה → מופיע הפס → "להוריד" → להתקין מעל → לפתוח שוב → אין פס, ובהגדרות "מעודכנת".

---

## 8. מה משנים בכל אפליקציה

| | צמחים (reference) | מתכונים | קניות |
|---|---|---|---|
| תיקיית הקוד | `Y:\AppData\PlantApp` | `Y:\AppData\RecipeApp` | `Y:\AppData\ShoppingApp` |
| תיקיית APK | `Y:\AppData\PlantAppAPK` | `Y:\AppData\RecipeAppAPK` | `Y:\AppData\ShoppingAppAPK` |
| כתובת | `plants.tailf4515f.ts.net` | **אין עדיין כתובת HTTPS ציבורית** (אין קונטיינר Tailscale ב-compose). צריך להוסיף, כמו `ts-shopping`, לפני הכל | `shopping.tailf4515f.ts.net` |
| manifest | `/manifest.webmanifest` | `/manifest.json` | `/manifest.webmanifest` |
| packageId | `net.tailf4515f.plants` | לקבוע פעם אחת, למשל `net.tailf4515f.recipes` | לקבוע פעם אחת, למשל `net.tailf4515f.shopping` |
| שם קובץ ה-APK | `hagina.apk` | למשל `recipes.apk` | למשל `shopping.apk` |
| `data/apk` (נכתב מ-Windows) | `PlantApp\data\apk` | `RecipeApp\data\apk` | `ShoppingApp\data\apk` |
| HTML הראשי | `templates/index.html` | `templates/index.html` (אחרי `/static/js/app.js`) | `templates/index.html` (אחרי `app.js`) |
| קובץ CSS למיפוי | `static/style.css` | `static/css/...` | `static/style.css` |
| `--upd-bg` | `var(--leaf-soft)` | `var(--accent-soft)` | `var(--soft)` |
| `--upd-ink` | `var(--ink)` | `var(--ink)` | `var(--fg)` |
| `--upd-muted` | `var(--muted)` | `var(--ink-soft)` | `var(--muted)` |
| `--upd-accent` | `var(--leaf)` | `var(--primary)` | `var(--acc)` |
| `--upd-on-accent` | `var(--on-leaf)` | `var(--on-dark)` | `var(--acc-fg)` |
| `--upd-font` | `var(--font)` | הפונט של האפליקציה | `var(--font)` |
| אישור deploy / בנייה | קבוע | **כל פעם משלומי** | **כל פעם משלומי** |

שמות המשתנים של מתכונים וקניות נלקחו מה-CSS שלהן ב-2026-10-29. לבדוק שוב לפני שמעתיקים, ולבדוק ניגודיות בבהיר ובכהה.

**צעדים לאפליקציה חדשה, לפי הסדר:**

1. (מתכונים בלבד) כתובת HTTPS ציבורית. זו החלטה של שלומי.
2. סעיף 3: פרויקט Bubblewrap, packageId ומפתח חדשים.
3. להעתיק `build-apk.bat` + `build-apk.ps1` + `README-build.txt` ולעדכן לפי הטבלה.
4. סעיף 5: routes בשרת, ו-assetlinks (סעיף 3.3).
5. סעיף 6: `apk-update.js`, init, משתני צבע, service worker, שורה בהגדרות.
6. בדיקה מקומית (סעיף 7.1). **deploy רק באישור שלומי.**
7. בנייה ראשונה (1.0.1), ושלומי מתקין ידנית מהקישור `https://<host>/download/<app>.apk`. מהגרסה הבאה העדכון מוצע מתוך האפליקציה.

---

## 9. תקלות מוכרות

| תסמין | סיבה | מה עושים |
|---|---|---|
| `gradlew.bat` לא נמצא | `NoDefaultCurrentDirectoryInExePath` מוגדר ב-shell | הסקריפט מוחק אותו; אם הועתק בלי השורה הזו, להחזיר אותה |
| האייקון בטלפון חתוך / כפול | `--ignore maskableIcons` ב-merge | לא להתעלם מאייקונים ב-merge |
| הפס לא מופיע אף פעם באפליקציה החדשה | `startUrl` חזר ל-`/` (נקבע לפני merge) | לוודא שהחלפת `startUrl` באה אחרי merge; לבדוק `launchUrl: '/?apk=N'` ב-`twa\app\build.gradle` |
| הבנייה נכשלה באמצע | הגרסה כבר עלתה ב-`twa-manifest.json` | בסדר. הבנייה הבאה תקבל מספר גבוה יותר. `version.json` לא נכתב, אז לא מוצעת גרסה שלא קיימת |
| "האפליקציה לא הותקנה" בטלפון | נחתם במפתח אחר / packageId אחר | לעולם לא להחליף מפתח או packageId. לבדוק את טביעת האצבע בסוף הבנייה מול ה-assetlinks |
| הפקודה "לא נגמרת" אצל Claude, אבל ה-APK ו-`version.json` כבר נכתבו | ה-gradle daemon נשאר ברקע ומחזיק את ה-pipe פתוח (קרה ב-1.0.3 כשהפלט הועבר ל-`grep`/`tail`) | לא להעביר את הפלט ב-pipe; להריץ ברקע ולבדוק את הקבצים ואת `/api/app-version` |
| האפליקציה נפתחת עם שורת כתובת | assetlinks לא תואם | `TWA_PACKAGE`/`TWA_SHA256` ב-`.env`, ואז deploy |
| הפס מוצע שוב אחרי התקנה | האפליקציה נפתחה מקיצור/התראה ישנים לפני הפתיחה הראשונה | פותחים פעם אחת מהאייקון; `?apk=` מעדכן את הגרסה השמורה |

---

## 10. אבטחה בקצרה

- ה-keystore והסיסמאות נשארים רק בתיקיית ה-APK במחשב של שלומי. לא git, לא תיקייה משותפת, לא בצ'אט.
- `/download/` ו-`/api/app-version` ציבוריים בכוונה: ה-APK לא מכיל סודות (הוא רק עוטף את האתר). לא לשים ב-`data/apk` שום קובץ אחר.
- לא להדפיס `.env` או סיסמאות בלוגים של בנייה או deploy.
