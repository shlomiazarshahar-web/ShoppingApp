# ShoppingApp — פרודקשן

## 2026-10-05
- נוצרה תיקיית הפרודקשן מתוך ShoppingApp-dev (שלד iter-01).
- פורט מקומי: 5020.
- HTTPS ציבורי דרך Tailscale Funnel, בקונטיינר צמוד ts-shopping (hostname: shopping).
- כתובת צפויה: https://shopping.tailf4515f.ts.net
- את .env יוצרים ידנית (לפי .env.example), כולל TS_AUTHKEY.
- 2026-10-05: עלה בהצלחה (shopping-app + ts-shopping), Funnel פעיל, האפליקציה הותקנה כ-PWA בטלפון.
- תיקון: הוסר hostname מ-ts-shopping (מתנגש עם network_mode), במקומו TS_HOSTNAME=shopping.

⚠️ לעולם לא להריץ `tailscale serve reset` — זה מוחק את הגדרות ה-serve/funnel.

## iter-03 – רשימה לכל משתמש (2026-10-05)
- גיבוי לפני השינוי: `backup/iter-02-before-users` (קוד, static, templates, data/shopping.db; בלי .env).
- סכמה: טבלה חדשה `users` (id, name ייחודי בלי תלות באותיות גדולות/קטנות, color, created_at). ל-`items` נוספה עמודה `user_id` (ALTER רק אם חסרה; init_db בטוח להרצה חוזרת).
- הגירה: פריטים ישנים נשארים עם `user_id = NULL` עד שנוצר המשתמש הראשון — אז כולם עוברים אליו, באותה טרנזקציה.
- משתמש נוכחי: עוגייה `uid` (path=/, עשר שנים, SameSite=Lax) שה-JS קובע, ו-localStorage כגיבוי. כל פעולות `/api/items` מוגבלות למשתמש מהעוגייה; בלי משתמש תקף מתקבל 401 `{"error": "no user"}` והאפליקציה מציגה את מסך "מי עושה קניות?".
- API חדש:
  - `GET /api/users` → `[{id, name, color}]` לפי סדר יצירה.
  - `POST /api/users` עם `{name, color}`: שם 1–30 תווים, צבע מתוך הפלטה `#0f7c80, #9c7ae0, #e5675a, #4caf50, #42a5f5, #f2a93b` (ברירת מחדל: הצבע הפנוי הבא). שם קיים → 409 `{"error": "exists"}`. הצלחה → 201 עם המשתמש.
- לאפליקציית המתכונים — `POST /api/items` מקבל גם `"user": "<שם>"` (בלי תלות באותיות גדולות/קטנות) או `"user_id": <id>`. בלי אלה ובלי עוגייה → 400 `{"error": "user required", "users": [...]}`; שם לא מוכר → 404 `{"error": "unknown user"}`. איחוד פריטים זהים נעשה רק בתוך הרשימה של אותו משתמש.
- קישור `/?add=...`: אם אין משתמש נבחר, הפריטים נשמרים עד שבוחרים/יוצרים משתמש ואז נשלחים לרשימה שלו.
- sw.js: המטמון עודכן ל-`shopping-v3`.

## iter-05 – מסך רחב ולוגו חדש (2026-10-06)
- גיבוי לפני השינוי: backup/iter-04-users. נבנה על הגרסה עם רשימה לכל משתמש (#1), app.py לא השתנה.
- תצוגה רספונסיבית: עד 700px טלפון; 700–999 שני טורים והוספה בתחתית; 1000+ רשימה + פאנל צד עם ההוספה ומה שנקנה. במחשב השדה מקבל פוקוס מיד.
- לוגו "כרטיס רשימה": icon.svg, icon-192/512, icon-maskable-512, apple-touch-icon. sw.js: מטמון shopping-v5.

## iter-05-categories – קטגוריות אוטומטיות (פיצ'ר 2, 2026-10-06)
- גיבוי לפני השינוי: backup/iter-05-categories (כל התיקייה בלי backup ו-data). נבנה על iter-05 (מסך רחב).
- קבצים: app.py, categories_data.py (חדש), static/app.js, static/style.css, static/sw.js (מטמון shopping-v6), templates/index.html.
- תצוגה: הפריטים הפתוחים מקובצים בכרטיסים לפי קטגוריה בתוך .list-area (#groups), בסדר קבוע: ירקות ופירות #4caf50, מוצרי חלב #42a5f5, מאפים #f2a93b, שימורים וממרחים #b0875a, בשר ודגים #e5675a, ניקיון #9c7ae0, אחר #8a9a9b. קבוצה ריקה לא מוצגת. "נקנו" בלי שינוי. 700–999: כרטיסי הקבוצות בשני טורים; 1000+: טור אחד.
- חלונית בחירה (bottom sheet, #cat-sheet) נפתחת מיד אחרי הוספת פריט שלא זוהה; במסך 1000+ היא ממורכזת. בחירה = שמירה גלובלית. סגירה (רקע/Escape) = נשאר ב"אחר", לא נשמר כלום, ולא נשאל שוב על אותו שם עד רענון הדף.
- סכמה:
  - items: עמודה חדשה category TEXT NOT NULL DEFAULT '' (מפתח קטגוריה; '' = לא ידוע -> מוצג ב"אחר"). ALTER רק אם חסרה.
  - product_categories (name TEXT PRIMARY KEY = שם מנורמל, category TEXT, updated_at): בחירות שנלמדו, גלובליות לכל המשתמשים.
  - בכל עלייה: פריטים עם category ריק מקבלים קטגוריה אם הטבלה/המילון מכירים אותם.
- מפתחות קטגוריה: produce, dairy, bakery, pantry, meat, cleaning, other (מוגדרים ב-categories_data.py, CATEGORIES).
- מילון: categories_data.py, כ-500 מוצרים (כולל ביטויים כמו "גבינה צהובה"). אורז/פסטה/קמח/תבלינים/שתייה/חטיפים ממופים ל"אחר" (כדי שלא יקפיצו חלונית).
- נרמול: בלי ניקוד, גרש/גרשיים נמחקים, אותיות סופיות -> רגילות, אותיות קטנות, מספרים וסימנים -> רווח, מילות כמות/אריזה (ק"ג, גרם, ליטר, יח', שקית, בקבוק...) מושמטות.
- סדר זיהוי: product_categories (מדויק) -> מילון: מדויק, ביטוי/מילה בתוך השם (הארוך והמוקדם קודם, "חלב 3%" -> חלב, "פלפל שחור" -> אחר), קידומת ("עגב" -> ירקות, "בננות") -> כלום. כשאין זיהוי מחושבת "הצעה" (מילה שרחוקה באות אחת, למשל "עגבנית") שמסומנת בחלונית.
- API:
  - POST /api/items מחזיר {"added": n, "items": [{id, name, category, suggestion}]} (added נשאר לתאימות עם המתכונים).
  - GET /api/items: לכל פריט גם category.
  - GET /api/categories -> [{key, name, color}] לפי סדר התצוגה.
  - GET /api/categories/suggest?name=... -> {category, suggestion}.
  - PUT /api/items/<id>/category עם {"category": key}: רק לפריט של המשתמש מהעוגייה (אחרת 404); שומר בטבלה הגלובלית ומעדכן את כל הפריטים הפתוחים עם אותו שם מנורמל אצל כל המשתמשים. מפתח לא חוקי -> 400.
- להמשך (לא בשלב הזה): עריכת מצרך קיים (שם, כמות, קטגוריה).
- תיקון (2026-10-06): הרשימה בטור אחד גם ב-700–999 (טאבלט), לא רק במחשב. style.css בלבד.
- 2026-10-06: עלה לפרודקשן ושלומי אישר שעובד.
- 2026-10-06: bind mount ל-static/templates בוטל לבקשת שלומי; כל שינוי נכנס רק ב-docker compose up -d --build.

## iter-06 – השלמה אוטומטית והיסטוריה (פיצ'ר 3, 2026-10-06)
- גיבוי לפני השינוי: backup/iter-06-autocomplete (קוד, static, templates, data/shopping.db; בלי .env).
- קבצים: app.py, static/app.js, static/style.css, templates/index.html, static/sw.js (מטמון shopping-v7).
- סכמה: טבלה חדשה history (user_id, key, name, times, last_added; מפתח ראשי user_id+key). key = השם בלי ניקוד, באותיות קטנות ועם רווח אחד (בכוונה לא normalize(), כדי ש"חלב 3%" ו"חלב 1%" יישארו שונים). בעלייה הטבלה נזרעת מהפריטים הקיימים (INSERT OR IGNORE, בטוח להרצה חוזרת).
- כל פריט חדש ברשימה (גם מהמתכונים) נרשם: times+1 ו-last_added. פריט שמתאחד עם פריט פתוח לא נספר שוב.
- API: GET /api/history → [{key, name, times, last_added}] של המשתמש מהעוגייה, הנפוץ והאחרון קודם (עד 500). DELETE /api/history עם {"key": ...} מוחק מוצר מההיסטוריה.
- מסך: שדה ריק בפוקוס → "קונים תמיד" (עד 6 צ'יפים, הנפוץ קודם, בלי מה שכבר ברשימה). בזמן הקלדה → עד 5 הצעות (מתחיל ב... קודם, אחר כך מילה שמתחילה ב...), החלק שהוקלד מודגש, "לפני שבוע" וכו', ואיקס למחיקה מההיסטוריה. לחיצה מוסיפה מיד; כמות שהוקלדה ("קוט 2") נשמרת. במחשב: חיצים + Enter. בטלפון ההצעות מעל שורת ההוספה, במסך 1000+ מתחת לשדה.
- עולה לאוויר עם: docker compose up -d --build --force-recreate
- 2026-10-06: עלה לפרודקשן ושלומי אישר שעובד.

## iter-07 – מצב כהה/בהיר (פיצ'ר #22, 2026-10-06)
- גיבוי לפני השינוי: backup/iter-07-theme (קוד, static, templates, data/shopping.db; בלי .env).
- קבצים: static/style.css, static/app.js, templates/index.html, static/sw.js (מטמון shopping-v8). app.py לא השתנה.
- כפתור עגול בכותרת (#theme-btn, בתוך .top-actions ליד צ'יפ המשתמש): ירח במצב בהיר, שמש במצב כהה. לחיצה מחליפה.
- ברירת מחדל: בהיר תמיד (החלטה של שלומי), כבר לא לפי הגדרת הטלפון. הבחירה נשמרת לפי מכשיר ב-localStorage (מפתח theme), לא בשרת.
- מימוש: הצבעים הכהים עברו מ-@media prefers-color-scheme ל-:root[data-theme="dark"]. סקריפט קטן ב-head של index.html מדליק data-theme לפני הציור (בלי הבהוב) ומעדכן meta theme-color (#0f7c80 / #0f1718).
- עולה לאוויר עם: docker compose up -d --build --force-recreate

## iter-08 – "נקנו" מקופל (פיצ'ר 4, 2026-10-07)
- גיבוי לפני השינוי: backup/iter-08-collapsed (קוד, static, templates, docker-compose.yml, data/shopping.db; בלי .env).
- קבצים: templates/index.html, static/app.js, static/style.css, static/sw.js (מטמון shopping-v10). app.py לא השתנה.
- עיצוב א' שנבחר: כרטיס "נקנו" הוא שורה אחת (וי בעיגול, "נקנו", מונה בגלולה, חץ). לחיצה פותחת את הרשימה ואת "נקה הכל".
- מתחיל מקופל; פתוח/סגור נשמר לפי מכשיר ב-localStorage (מפתח doneOpen).
- עולה לאוויר עם: docker compose up -d --build --force-recreate
- תיקון: החץ פונה שמאלה כשסגור ולמטה כשפתוח (סיבוב 90 מעלות במקום 180). style.css, sw.js.
- 2026-10-07: עלה לפרודקשן ושלומי אישר שעובד.

## iter-09 – כמות בטקסט חופשי (פיצ'ר #21, 2026-10-07)
- גיבוי לפני השינוי: backup/iter-09-quantity (קוד, static, templates, docker-compose.yml, data/shopping.db; בלי .env).
- קבצים: static/app.js (parseEntry החדש), static/sw.js (מטמון shopping-v11). app.py לא השתנה; הפענוח כולו בדפדפן.
- כמות לפני השם או אחריו, בספרות או במילים (אחת עד עשר, אחת עשרה וכו', עשרים, תריסר, חצי, רבע, "שלושה וחצי", "קילו וחצי").
- יחידות: קילו/קג/ק"ג -> ק"ג, גרם/גר -> גרם, ליטר/ל' -> ליטר, מל -> מ"ל, יח'/יחידות -> בלי יחידה, חבילה/בקבוק/שקית/קופסה/מארז/שישייה ביחיד או ברבים לפי הכמות. "קילו עגבניות" בלי מספר = 1 ק"ג.
- רבים: ירקות ופירות נפוצים עוברים לרבים כשהכמות מעל 1 או במשקל ("2 קילו מלפפון" -> מלפפונים 2 ק"ג). מוצרים שנספרים (ביצה, פיתה, לחמניה, גבינה...) רק כשהכמות מעל 1 ובלי משקל. רשימות PRODUCE_PLURALS / COUNT_PLURALS ב-app.js.
- מספר צמוד לטקסט ("חלב 3%") נשאר חלק מהשם, כמו קודם.
- 2026-10-07: #21 עלה לפרודקשן ושלומי אישר שעובד.

## iter-10 – עריכת פריט קיים (פיצ'ר #19, 2026-10-07)
- גיבוי לפני השינוי: backup/iter-10-edit (קוד, static, templates, docker-compose.yml, data/shopping.db; בלי .env).
- קבצים: templates/index.html (#edit-sheet), static/app.js, static/style.css, static/sw.js (מטמון shopping-v12), app.py (PATCH).
- עיצוב שאושר: לחיצה על שם פריט פתוח (לא ב"נקנו") פותחת חלונית "עריכת פריט": שדה שם, צ'יפים של קטגוריה (הנוכחית מסומנת; פריט בלי קטגוריה = אף צ'יפ לא מסומן), שמירה/ביטול. במסך 1000+ ממורכזת כמו חלונית הקטגוריה. רקע/Escape/ביטול = בלי שינוי.
- שמירה: שם שהשתנה -> PATCH /api/items/<id> {name}. קטגוריה שהשתנתה -> PUT /api/items/<id>/category (נלמדת גלובלית לפי השם החדש, כמו בחלונית הקטגוריה).
- app.py: תיקון שם לפריט שאין לו קטגוריה מנסה לזהות אותו מחדש (resolve_category) — כך תיקון "עגבנית" ל"עגבניה" מעביר לירקות לבד.
- 2026-10-07: #19 עלה לפרודקשן ושלומי אישר שעובד.

## iter-11 – רבים ליחיד (הרחבה ל-#21, 2026-10-07)
- גיבוי לפני השינוי: backup/iter-11-singular.
- קבצים: static/app.js (SINGULARS, נבנה הפוך מ-PRODUCE_PLURALS ו-COUNT_PLURALS), static/sw.js (מטמון shopping-v13).
- עדכון לבקשת שלומי: שם המוצר תמיד ביחיד, בכל כמות ויחידה, וגם בלי כמות ("3 מלפפונים", "3 מלפפון", "2 קילו מלפפון", "מלפפונים" -> מלפפון). רבים -> יחיד רק למוצרים שברשימות ב-app.js; "עגבניות שרי" לא משתנה. פריטים והיסטוריה קיימים לא הומרו. מטמון shopping-v14.
- 2026-10-07: עלה לפרודקשן ושלומי אישר שעובד.

## iter-12 – ביטול (פיצ'ר #5, 2026-10-07)
- גיבוי לפני השינוי: backup/iter-12-undo (קוד, static, templates, docker-compose.yml, data/shopping.db; בלי .env).
- קבצים: app.py, static/app.js, static/style.css, templates/index.html (#toast), static/sw.js (מטמון shopping-v15).
- אחרי מחיקת פריט, "נקה הכל" או סימון "נקנה" מופיע טוסט (6 שניות) עם כפתור "ביטול". פעולה חדשה מחליפה את הקודמת. החזרה מ"נקנו" לרשימה לא מציגה טוסט.
- ביטול סימון = PATCH checked=false. ביטול מחיקה = POST /api/items/restore עם הפריטים כפי שהוחזרו מ-GET: חוזרים עם אותו id, אותה קטגוריה וכמות, ולא נספרים שוב בהיסטוריה. תמיד לרשימה של המשתמש מהעוגייה.
- עיצוב: פס מעוגל, בבהיר טורקיז כהה (#0b4f52) עם "ביטול" בטורקיז בהיר, בכהה כרטיס כהה עם "ביטול" בצבע ההדגשה. מעל שורת ההוספה; ב-1000+ בתחתית המסך. design/DESIGN.md לא קיים, לכן הצבעים לקוחים מ-style.css.
- לא נבדק בהרצה (אין Python במחשב); JS נבדק תחבירית עם node.
- עולה לאוויר עם: docker compose up -d --build --force-recreate
- הוספה (בבקשת שלומי): פס זמן דק בתחתית הטוסט שמתכווץ ב-6 שניות (style.css, app.js).
- 2026-10-07: #5 עלה לפרודקשן ושלומי אישר שעובד.

## iter-13 – קיצורי דרך באייקון (פיצ'ר #8, 2026-10-07)
- גיבוי לפני השינוי: backup/iter-13-shortcuts (קוד, static, templates, docker-compose.yml, data/shopping.db; בלי .env).
- קבצים: static/manifest.webmanifest (shortcuts), static/app.js (runShortcut), static/sw.js (מטמון shopping-v16). app.py לא השתנה.
- קיצורים בלחיצה ארוכה על האייקון: "הוסף פריט" (/?action=add, שדה ההוספה בפוקוס), "מה כבר נקנה" (/?action=done, פותח את "נקנו"), "החלף משתמש" (/?action=user, מסך בחירת משתמש). הפרמטר נמחק מהכתובת אחרי הביצוע.
- ייתכן שצריך להתקין את ה-PWA מחדש (או לרענן) כדי שהקיצורים יופיעו.
- לא נבדק בהרצה; JS נבדק תחבירית עם node.
- עולה לאוויר עם: docker compose up -d --build --force-recreate

## iter-14 – מצב חנות (#6) והתראת חזרה (#31) (2026-10-09)
- גיבוי לפני השינוי: backup/iter-14-store (נלקח בשרשור העיצוב, זהה לקוד שלפני השינוי).
- עיצוב: design/store-mode.html (אושר בשרשור העיצוב).
- קבצים: templates/index.html (כפתור עגלה, כותרת חנות, #finish-sheet, #party), static/app.js, static/style.css, static/sw.js (מטמון shopping-v17 + notificationclick). app.py לא השתנה.
- כפתור עגלה בשורת ההוספה, משמאל ל"+": עיגול בצבע הכרטיס עם מסגרת טורקיז; דולק בטורקיז בהיר. כבוי -> מדליק מצב חנות; דולק -> כמו "סיום קניות".
- מצב חנות: כותרת "בחנות · נשארו N" + "סיום קניות" + פס התקדמות (נקנו מתוך הכל). בהיר #0b4f52, כהה כרטיס עם מסגרת --acc. שורות גבוהות, טקסט 1.08rem, עיגול 30px. נגיעה בשורה מסמנת "נקנה" (בלי עריכה), אין איקס. טוסט הביטול נשאר.
- עד 999px שורת ההוספה מצטמצמת ל"+" ועגלה צפים בפינה השמאלית התחתונה; "+" פותח את השורה הרגילה, יציאה משדה ריק מצמצמת שוב. ב-1000+ שורת ההוספה בפאנל הצד נשארת כרגיל (עם העגלה).
- המסך לא נכבה (Wake Lock), נלקח שוב כשחוזרים לאפליקציה. המצב נשמר במכשיר (localStorage storeMode = זמן ההדלקה) וכבה לבד אחרי 3 שעות.
- הפריט האחרון סומן -> "סיימת לקנות?" ("כל N הפריטים נקנו"). "עוד לא"/רקע/Escape מחזיר את הפריט האחרון לרשימה ונשארים במצב חנות. "כן, סיימתי" -> אנימציה (~2 שניות, מכבדת reduced motion), מחיקת "נקנו" כמו "נקה הכל", מצב חנות כבה, חזרה לראש המסך וטוסט "N פריטים נמחקו · ביטול".
- "סיום קניות" כשנשארו פריטים: אותה חלונית עם "נשארו N פריטים". "כן" מכבה מצב חנות ומוחק רק את מה שנקנה (עם טוסט ביטול); "עוד לא" רק סוגר.
- #31: בפעם הראשונה שמדליקים מצב חנות מבקשים הרשאת התראות (פעם אחת, localStorage notifyAsked). כשיוצאים מהאפליקציה במצב חנות ונשארו פריטים: התראה מקומית אחת דרך ה-service worker (בלי שרת push): "רשימת קניות" / "עוד N פריטים ברשימה", tag store-return, silent. לחיצה מחזירה לחלון הקיים או פותחת '/'. נסגרת כשחוזרים ובסיום מצב חנות. באייפון רק כשהאפליקציה מותקנת במסך הבית.
- נבדק בהרצה מול שרת דמה ב-Node ו-Edge headless (אין Python במחשב): כל הזרימות, בהיר/כהה, טלפון ומסך רחב, יצירת וסגירת ההתראה.
- עולה לאוויר עם: docker compose up -d --build --force-recreate

## iter-15 – עבודה בלי קליטה (פיצ'ר #7, 2026-10-09)
- גיבוי לפני השינוי: backup/iter-15-offline (קוד, static, templates, docker-compose.yml, data/shopping.db; בלי .env).
- קבצים: static/app.js, static/sw.js (מטמון shopping-v18), templates/index.html (#net), static/style.css, app.py (op_log).
- כל שינוי ברשימה (סימון, הוספה, מחיקה, ביטול, עריכה, קטגוריה, נקה הכל, מחיקה מההיסטוריה) מוחל מיד על המסך ונרשם בתור במכשיר (localStorage outbox). התור נשלח לשרת לפי הסדר; אחר כך הרשימה נטענת מהשרת, ומה שעוד מחכה בתור מוחל מעליה.
- פריט שנוסף בלי קליטה מקבל מזהה זמני שלילי. כשההוספה מגיעה לשרת המזהה האמיתי נשמר (localStorage idMap), ופעולות מאוחרות יותר על אותו פריט נשלחות עם המזהה האמיתי. בלי קליטה פריט חדש נכנס ל"אחר" (או לקטגוריה של פריט באותו שם שכבר ברשימה), וחלונית הקטגוריה לא קופצת.
- כפילויות: לכל פעולה מזהה X-Op-Id. app.py שומר בטבלה op_log את התשובה לכל פעולה (חוץ מ-401 ו-5xx) ומחזיר אותה שוב לאותו מזהה בלי לבצע מחדש. רשומות מעל 30 יום נמחקות בעלייה.
- נשמרים במכשיר: הרשימה (items:<uid>), ההיסטוריה (history:<uid>), המשתמשים והקטגוריות. בלי קליטה האפליקציה עולה מהם, ומשתמש שמור לא נמחק. יצירת משתמש חדש דורשת קליטה.
- ניסיון חוזר: אירוע online, חזרה לאפליקציה, וכל 20 שניות כשאין קליטה או שיש תור. כל בקשה מוגבלת ל-8 שניות. 4xx מוציא את הפעולה מהתור (למשל פריט שנמחק במכשיר אחר); 5xx או אין חיבור משאירים אותה.
- התור של כל משתמש נשלח רק כשהוא המשתמש הנוכחי (השרת מזהה לפי העוגייה).
- חיווי: גלולה קטנה מתחת לכותרת, "אין קליטה" או "אין קליטה · יסתנכרן כשיחזור", בצבעי --warn/--warn-bg (בהיר וכהה). מוצגת גם במצב חנות.
- sw.js: רשת קודם, אבל אחרי 3 שניות בלי תשובה עוברים למטמון. נשמרות רק תשובות תקינות (לא 502 כשהשרת למטה). ניווט עם פרמטרים (/?action=...) נופל ל-'/'.
- נבדק בהרצה מול שרת דמה ב-Node ו-Edge headless: סימון/הוספה/איחוד כמויות/מחיקה/ביטול/מצב חנות בלי קליטה, רענון הדף בלי קליטה, סנכרון לפי הסדר כשהקליטה חוזרת, ותשובה שאבדה בדרך ונשלחה שוב בלי כפילות. app.py לא הורץ (אין Python במחשב).
- עולה לאוויר עם: docker compose up -d --build --force-recreate

## iter-17 – רשימות שמורות (פיצ'ר #25, 2026-10-28)
- גיבוי לפני השינוי: backup/iter-17-saved-lists (קוד, static, templates, NOTES.md, docker-compose.yml, shopping.db; בלי .env).
- קבצים: app.py, templates/index.html, static/app.js, static/style.css, static/sw.js (מטמון shopping-v20).
- DB: saved_lists (id, user_id, name, created_at; UNIQUE user_id+name) ו-saved_list_items (list_id, name, category, quantity, unit, position).
- API (משתמש מהעוגייה): GET/POST /api/saved-lists (POST {name, items?, replace?}; שם קיים = 409), GET/PATCH(שם)/DELETE /api/saved-lists/<id>, POST /api/saved-lists/restore {list} (ביטול מחיקה, אותו id), POST/PATCH/DELETE /api/saved-lists/<id>/items[/<item>] (PATCH category נלמדת גלובלית), POST /api/saved-lists/<id>/add {item_ids} (ללקוחות חיצוניים; הדפדפן מוסיף דרך התור הרגיל). add_items מקבל גם category כגיבוי כשאין זיהוי.
- כפתור סימנייה בכותרת לפני השיתוף (מוסתר במצב חנות) -> חלונית "רשימות שמורות": שורה לכל רשימה (שם, "N פריטים · a, b, c…", עיפרון, "הוסף"), "+ שמור את הרשימה הנוכחית"; מצב ריק עם הסבר וכפתור (מושבת כשהרשימה ריקה).
- שמירה: שם + צ'יפים (קניות לשבת, על האש, ניקיון לבית, בסיס שבועי), "יישמרו N פריטים, בלי מה שנקנה". שם קיים -> "כבר יש רשימה בשם הזה. להחליף אותה?" (החלף/ביטול). טוסט "נשמרה "<שם>"".
- "הוסף": חלונית בחירה, הכל מסומן. פריט שכבר פתוח ברשימה (אותו שם אחרי listKey: יחיד, בלי ניקוד/גרשיים/סופיות) אפור, לא לבחירה, "כבר ברשימה", בסוף. פריט ב"נקנו" מסומן, וההוספה מחזירה אותו לרשימה עם הכמות מהרשימה השמורה (בלי שורה כפולה). הכל דרך התור (#7), אז עובד בלי קליטה אם הרשימות כבר נטענו (localStorage saved:<uid>). הפריטים החדשים ברקע --soft ל-3 שניות; טוסט ביטול מחזיר בדיוק את המצב הקודם.
- עריכה: מסך מלא (body.sl-editing), שורת ההוספה הרגילה עוברת לתוכו (השלמה #3, קטגוריה #2, כמות #21) ומוסיפה לרשימה השמורה. שם נשמר ביציאה מהשדה; נגיעה בפריט = חלונית כמות; × מוחק; "מחק את הרשימה השמורה" (--warn) בלי אישור, חזרה לחלונית וטוסט ""<שם>" נמחקה" עם ביטול. שמירה/עריכה/מחיקה של רשימה שמורה דורשות קליטה (בלי קליטה: טוסט).
- טוסט כשחלונית פתוחה (.toast.over) מוצג למעלה, מעל הרקע.
- נבדק: app.py בקונטיינר זמני על ה-NAS (האימג' של האפליקציה, DB זמני, הקוד בקריאה בלבד), וזרימות הדפדפן מול אותו שרת ב-Edge headless (טלפון ומסך רחב, בהיר וכהה, בלי קליטה).
- 2026-10-29: עלה לפרודקשן (deploy.bat, exit 0, האתר מחזיר 200 עם shopping-v20). מחכה לאישור של שלומי שעובד.

## iter-18 – הוספת כמה פריטים יחד (פיצ'ר #26, 2026-10-29)
- גיבוי לפני השינוי: backup/iter-18-multi-add (app.py, categories_data.py, Dockerfile, requirements.txt, static, templates).
- מוקאפ: https://claude.ai/artifact/Tpj9s4t9DsgwoRQUxTbEbV (מסכים 1-6 וג'; נדחו ב' וד').
- קבצים: app.py, templates/index.html (#multi-sheet), static/app.js, static/style.css, static/manifest.webmanifest (share_target), static/sw.js (מטמון shopping-v21).
- הדבקה בשורת ההוספה של יותר משורה או עם פסיק (גם במצב חנות; לא בעריכת רשימה שמורה) פותחת חלונית בדיקה; השדה נשאר ריק. שורה אחת בלי פסיק: כמו קודם. "חלב, ביצים, לחם" + Enter/+ פותח את אותה חלונית. פסיק בין ספרות ("1,5 ק"ג") לא מפרק.
- פירוק: שורות, ואז , ; ، . ניקוי: חותמות וואטסאפ ("[29/10, 07:41] מיכל: ", "29/10/2026, 07:41 - מיכל: "), תווי כיוון, אימוג'י, תבליטים/מספור (- – • * · ☐ ☑ ✅ ✔ 1. 1)), * ו-~ של וואטסאפ, " – " באמצע. שורה שנגמרת בנקודתיים או שורה מודגשת שלמה (*...*) = כותרת, מדולגת ומוצגת מחוקה. כל חלק עובר parseEntry (#21). כפולים (listKey) מתאחדים: יחידה זהה מחברת כמויות (בלי כמות = 1), אחרת נשארת הראשונה. עד 50.
- חלונית: "נמצאו N פריטים" / "M מסומנים", שורה לכל פריט (עיגול, נקודת קטגוריה, שם, כמות, מקור מתחת אם שונה). כבר ברשימה = אפור בסוף; ב"נקנו" = מסומן וחוזר לרשימה עם הכמות מהטקסט. לא מוכר = "קטגוריה?" מקווקו (--warn) שפותח צ'יפים בשורה (4 + "עוד…"); הבחירה נשלחת עם learn ונלמדת גלובלית. לחיצה על שם = שדה עריכה, Enter/blur מפרק מחדש, Esc מבטל. סגירה: רקע, Esc, אחורה (pushState), החלקה למטה. 1000+: חלון במרכז 440px עם "ביטול" (Esc), Enter מוסיף.
- הוספה: POST /api/items אחד (דרך התור #7) + PATCH לכל פריט מ"נקנו". הפריטים מקבלים רקע --soft ל-3 שניות, טוסט "נוספו N פריטים" עם ביטול שמחזיר את המצב הקודם (בחירות קטגוריה נשארות).
- שרת: POST /api/categories/resolve {names} -> [{category, suggestion}] (לנקודות בחלונית; התוצאות נשמרות במכשיר ב-catCache לשימוש בלי קליטה). add_items: פריט עם learn + category תקינה גובר ונלמד (learn_category, משותף עם PUT .../category). GET /share מגיש את index.html.
- שיתוף: share_target (GET /share, text/title/url). /share?text= פותח את החלונית (title רק כשאין text), הכתובת חוזרת ל-'/'. בלי משתמש: קודם הבורר. אנדרואיד בלבד; ייתכן שצריך להתקין את ה-PWA מחדש.
- נבדק: קונטיינר זמני על ה-NAS (האימג' של האפליקציה, פורט 5026, DB זמני, נמחק בסוף) מול Edge headless: פתק וואטסאפ, צ'יפים, עריכה, הוספה וביטול, פסיקים בהקלדה, שורה אחת, כהה, מסך רחב (Enter/Esc), הכל כבר ברשימה, 60 שורות, בלי קליטה (הוספה + ביטול בתור, סנכרון), /share עם ובלי משתמש, מצב חנות.
- 2026-10-29: עלה לפרודקשן (deploy.bat, exit 0; app.js/style.css זהים לחי, shopping-v21, /share מחזיר 200). מחכה לאישור של שלומי שעובד.

## iter-19 – צילום פתק (פיצ'ר #9, 2026-10-29)
- גיבוי לפני השינוי: backup/iter-19-note-photo (app.py, categories_data.py, Dockerfile, requirements.txt, .env.example, static, templates).
- מוקאפ: https://claude.ai/artifact/CW9UReCZoVFiECKR2UupTm (מסכים 1-8; נדחו א' כפתור בכותרת, ב' לא בטוח = לא מסומן).
- קבצים: app.py, Dockerfile (gunicorn --threads 4 --timeout 60, כי Gemini יכול לקחת עד 30 שניות), .env.example (GEMINI_API_KEY=), templates/index.html, static/app.js, static/style.css, static/sw.js (shopping-v22). בלי תלות חדשה: קריאת REST ישירה עם urllib.
- שרת: GET /api/features -> {"note_photo": יש GEMINI_API_KEY}. POST /api/note-photo (multipart: image, user; או עוגיית uid). מודל GEMINI_MODEL (ברירת מחדל gemini-3.8-flash, ה-Flash העדכני לפי ai.google.dev ב-2026-10-29), responseSchema, temperature 0, 30 שניות, עד 10MB (MAX_CONTENT_LENGTH 11MB). הקובץ נשאר בזיכרון (MemoryRequest), לא נשמר ולא נכתב ללוג. תשובה: {"lines":[{text,unsure,guess?}],"skipped":[{text,reason:crossed|heading}]}. מפתח שגוי/מכסה/מודל (400/401/403/404/429 מ-Gemini) -> 503 unavailable + שורת לוג; רשת/זמן/JSON שבור -> 502 failed.
- לקוח: אייקון מצלמה בתוך שדה ההוספה (גם במצב חנות; לא בעריכת רשימה שמורה), מוסתר כשאין מפתח (features נשמר במכשיר). input file בלי capture. הקטנה ל-1600px JPEG 0.8 עם createImageBitmap imageOrientation from-image. החלונית של #26 (multi-sheet) מקבלת מצבים: reading (תמונה, "קורא את הפתק…", 5 שורות מהבהבות, ביטול = AbortController), review (note-head: תמונה, "זיהינו N פריטים", "M מסומנים · לחץ על הפתק להגדלה", "צלם שוב"), empty/failed/unavailable/offline. שורות Gemini עוברות splitText + buildRows של #26 ("x2" -> כמות). לא בטוח: נכנס לפי guess, מסומן, " ?" כתום ומקור "נקרא "X", לא בטוח"; עריכה מורידה את הסימון. דולגו: "דולגו: לסופר: · שמנת (מחוקה)". הגדלה: התמונה למעלה, רקע 60%, החלונית 38%.
- מסך רחב: חלון 640px עם הפתק בטור ימני 200px; גרירת קובץ תמונה לחלון מציגה אזור מקווקו בסרגל הצד (רק בזמן הגרירה); Ctrl+V עם תמונה בכל מקום (האזנה בשלב capture, לפני הדבקת הטקסט של #26).
- בלי קליטה: אייקון אפור, לחיצה = "צילום פתק צריך אינטרנט". תמונות לא נכנסות לתור; ההוספה אחרי הבדיקה דרך התור (#7) כמו #26.
- נבדק: קונטיינר זמני על ה-NAS (האימג' של האפליקציה, פורט 5029, עותק DB, test/testapp.py שמחליף את read_note לפי קובץ mode) מול Edge headless: ביטול באמצע, בדיקה, הגדלה, עריכת לא בטוח, הוספה וביטול, ריק, כישלון ו"נסה שוב", לא זמין, מצב חנות, בלי קליטה, כהה, מסך רחב (גרירה, Ctrl+V, Enter/Esc, הדבקת טקסט עדיין #26), נפילת רשת, בלי מפתח. curl: 401 בלי משתמש, 400 בלי תמונה, 413 מעל 10MB, מפתח מזויף -> 503 ושורת לוג.

## iter-20 – אפליקציית APK ובדיקת עדכון (2026-10-29)
- גיבוי לפני השינוי: backup/iter-20-apk (app.py, Dockerfile, .env.example, static, templates).
- לפי Y:\AppData\ShoppingAppAPK\HANDOFF-apk-build-and-update.md (אותו מנגנון כמו בצמחים).
- packageId: net.tailf4515f.shopping (לא משתנים לעולם). מפתח חתימה נפרד: ShoppingAppAPK\signing.keystore + signing-key-info.txt (לא לקרוא, לא להעתיק).
- טביעת אצבע SHA-256: 63:D7:D2:D6:FF:BA:F3:4E:AA:8E:58:EA:1F:87:5D:6D:28:7E:05:86:15:28:5B:7B:AC:29:3E:E5:ED:02:07:7B
- שרת: /.well-known/assetlinks.json (TWA_PACKAGE, TWA_SHA256 מה-.env), /download/shopping.apk, /api/app-version (מ-data/apk/version.json, ציבוריים, בלי עוגייה).
- static/apk-update.js מועתק כמו שהוא מהצמחים; init אחרי app.js. צבעים: --upd-* ב-style.css ממופים ל-soft/fg/muted/acc/acc-fg/font.
- שורת "גרסת האפליקציה" בתחתית מסך "מי עושה קניות?" (אין מסך הגדרות), רק מתוך ה-APK. app.js: apkRow().
- sw.js: shopping-v23, apk-update.js במעטפת, /download/ לא נשמר במטמון.
- twa\twa-manifest.json נכתב ידנית (בלי bubblewrap init): launcherName "קניות", shortcuts כמו במניפסט, shareTarget ל-/share (שיתוף מוואטסאפ ל-APK). גרסה התחלתית 1.0.0 → הבנייה הראשונה 1.0.1.
- בנייה: `powershell -NoProfile -ExecutionPolicy Bypass -File "Y:\AppData\ShoppingAppAPK\build-apk.ps1"` או build-apk.bat. באישור שלומי בכל פעם.
- 2026-10-29 ערב: שלומי הוסיף GEMINI_API_KEY ופרס. בפרודקשן הקריאה נפלה ב-30 שניות: ל-gemini-3.8-flash ברירת המחדל היא thinking high (30-70 שניות לפתק קצר; minimal לא נתמך). עכשיו thinkingConfig.thinkingLevel = low (2.7-12 שניות, פעם אחת 27), הנחיה מחוזקת לשורות מחוקות (5/5 נכון בפתק הבדיקה), GEMINI_TIMEOUT 45, NOTE_WAIT בדפדפן 55 שניות (sw נשאר shopping-v23; ה-SW מביא קודם מהרשת, אז app.js החדש נטען). עלה לפרודקשן 2026-10-29 21:00, נבדק מול Gemini: 7 שניות ו-17 שניות, הכל נכון.
- 2026-10-29: באנדרואיד (גם ב-APK) input בלי capture פתח רק גלריה. עכשיו במסך מגע האייקון פותח חלונית "צילום פתק": "צלם עכשיו" (input note-camera עם capture="environment") או "בחר מהגלריה" (note-file). "צלם שוב" (בבדיקה ובשגיאה) פותח ישר את המצלמה. במחשב: בוחר קבצים כמו קודם. sw shopping-v24. עלה לפרודקשן 2026-10-29 21:04.
- 2026-10-29 21:05: שלומי אישר שעובד. הפיצ'ר סגור.

## iter-21 – שליחה מאפליקציית המתכונים (פיצ'ר #23, 2026-10-29)
- גיבוי לפני השינוי: backup/iter-21-send-from-recipes (app.py, categories_data.py, Dockerfile, requirements.txt, docker-compose.yml, NOTES.md, .env.example, static, templates).
- מוקאפ: https://claude.ai/artifact/LDK1JvMsWSTrC4CiCD6aef (אושר על ידי שלומי).
- שרת לשרת: אפליקציית המתכונים קוראת ל-/api/external/* מתוך ה-NAS (בלי CORS, ALLOWED_ORIGINS כבר לא נחוץ לזה). כל בקשה צריכה כותרת X-Shopping-Token שווה ל-EXTERNAL_TOKEN מה-.env; בלי EXTERNAL_TOKEN מוחזר 503.
- API: POST /api/external/check {user_id, names} -> [{key, state: new|buy|dup}]; POST /api/external/send {user_id, items:[{name, quantity?, source?}]} -> {batch, added, skipped}; POST /api/external/undo {user_id, batch}. המשתמשים: GET /api/users הקיים.
- "אותו מוצר": list_key בפייתון = listKey של app.js (singular עם אותן מילים כמו PRODUCE_PLURALS/COUNT_PLURALS, בלי ניקוד/גרשיים/סופיות). פריט פתוח באותו מפתח מדולג; פריט ב"נקנו" חוזר לרשימה עם הכמות שנשלחה; השאר דרך add_items (קטגוריה אוטומטית, לא מוכר = "אחר"). השם נשמר ביחיד (ביצים 4 -> ביצה 4). source נשמר בעמודה הקיימת ולא מוצג.
- ביטול: טבלה ext_batches (id, user_id, undo JSON, created_at; נמחקות אחרי יומיים). undo מוחק את מה שנוסף ומחזיר פריטים שנפתחו מחדש ל"נקנו" עם הכמות הקודמת. פעם אחת לכל batch.
- לא נעשה: הדגשה זמנית של הפריטים החדשים בפתיחה הבאה (אופציונלי במפרט).
- נבדק: קונטיינר זמני על ה-NAS (האימג' של האפליקציה, הקוד בקריאה בלבד, עותק DB, פורט 5031) מול קונטיינר מתכונים זמני (5032) ו-Edge headless. נמחקו בסוף.
- עולה לאוויר: EXTERNAL_TOKEN מ-env-add-23.txt ל-.env (ואז למחוק את הקובץ), ואז docker compose up -d --build --force-recreate.

## iter-22 – ווידג'ט מסך הבית באנדרואיד (פיצ'ר #14, 2026-11-08)
- גיבוי לפני השינוי: ShoppingAppAPK\backup\iter-22-widget (build-apk.ps1/.bat, README-build.txt, twa\twa-manifest.json, twa\app\src, build.gradle, NOTES.md).
- בלי שינוי בשרת ובלי deploy: הווידג'ט משתמש ב-API הקיים (GET /api/users, GET /api/categories, GET /api/items ו-PATCH /api/items/<id> {"checked"} עם עוגיית uid, ו-X-Op-Id לסימונים מהתור).
- הקוד ב-ShoppingAppAPK\widget (Java בחבילה net.tailf4515f.shopping.widget, res עם קידומת w_/shop_widget_/cfg_). build-apk.ps1 מריץ widget\inject-widget.ps1 אחרי bubblewrap update (שדורס את twa): מעתיק קבצים, מוסיף ל-AndroidManifest הרשאות INTERNET/ACCESS_NETWORK_STATE + receiver/services/ConfigActivity, ומוסיף ל-LauncherActivity קריאה ל-ShopWidget.onAppOpened.
- רענון ברקע ב-JobScheduler של המערכת (לא WorkManager, כדי לא להוסיף תלויות ל-APK): כל 30 דקות, 5 שניות אחרי סימון, דקה אחרי פתיחת האפליקציה; העבודה הקצרה מחכה לקליטה ולכן גם שולחת סימונים שנשמרו בלי קליטה.
- פריסות: ברוחב פחות מ-180dp מצב קטן, מגובה 250dp כותרות קטגוריה ו"עודכן". באנדרואיד 12+ RemoteViews(Map<SizeF,...>), לפני כן לפי OPTION_APPWIDGET_*.
- לחיצה על כל השורה (לא רק העיגול) מסמנת/מבטלת.
