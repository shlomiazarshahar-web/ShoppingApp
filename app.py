import base64
import hmac
import io
import json
import os
import re
import secrets
import sqlite3
import urllib.error
import urllib.request
from flask import Flask, g, jsonify, render_template, request, send_from_directory

from categories_data import CATEGORIES, PRODUCTS

DB_PATH = os.environ.get("DB_PATH", "/data/shopping.db")
# כתובות שמותר להן לשלוח פריטים (למשל אפליקציית המתכונים), מופרדות בפסיק
ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]
# אפליקציית ה-APK (TWA): ה-package וטביעת האצבע של מפתח החתימה, ל-assetlinks. ב-.env
TWA_PACKAGE = os.environ.get("TWA_PACKAGE", "")
TWA_SHA256 = [s.strip() for s in os.environ.get("TWA_SHA256", "").split(",") if s.strip()]
# ה-APK האחרון ו-version.json (ShoppingAppAPK\build-apk.ps1 מעתיק לכאן)
APK_DIR = os.environ.get("APK_DIR", "/data/apk")
# צבעי המשתמשים, לפי סדר הבחירה כברירת מחדל
USER_COLORS = ["#0f7c80", "#9c7ae0", "#e5675a", "#4caf50", "#42a5f5", "#f2a93b"]
CATEGORY_KEYS = {c["key"] for c in CATEGORIES}

class MemoryRequest(Flask.request_class):
    # #9: קובץ שעולה (תמונת פתק) נשאר בזיכרון, לא בקובץ זמני בדיסק
    def _get_file_stream(self, total_content_length, content_type, filename=None, content_length=None):
        return io.BytesIO()


app = Flask(__name__)
app.request_class = MemoryRequest
app.config["MAX_CONTENT_LENGTH"] = 11 * 1024 * 1024  # תמונת פתק עד 10MB, ועוד קצת לשדות הטופס


# --- קטגוריות: נרמול שם והתאמה למילון ---
NIQQUD = re.compile(r"[\u0591-\u05BD\u05BF-\u05C7]")  # טעמים וניקוד, בלי המקף העברי
QUOTES = re.compile(r"['\"\u05F3\u05F4`\u2018\u2019\u201C\u201D]")  # גרש/גרשיים נמחקים: "קוטג'" -> קוטג, ק"ג -> קג
NOISE = re.compile(r"[\d.,%/\\\u05BE\u2013\u2014()+*:;!?-]+")  # מספרים, סימנים ומקפים -> רווח
FINALS = str.maketrans("ךםןףץ", "כמנפצ")
# מילות כמות/אריזה שלא משנות את המוצר ("חלב 2 ליטר", "שקית במבה")
UNIT_WORDS = {"ק", "ג", "ל", "מ", "קג", "גר", "גרם", "קילו", "ליטר", "מל", "יח", "יחידה", "יחידות",
              "חבילה", "חבילות", "בקבוק", "בקבוקים", "שקית", "קופסה", "קופסא", "מארז", "זוג", "זוגות"}


def normalize(name):
    """שם מוצר -> מפתח להשוואה: בלי ניקוד, אותיות סופיות, גרשיים, מספרים, כמויות ורווחים כפולים."""
    s = QUOTES.sub("", NIQQUD.sub("", str(name or ""))).lower().translate(FINALS)
    words = NOISE.sub(" ", s).split()
    kept = [w for w in words if w not in UNIT_WORDS]
    return " ".join(kept or words)


DICTIONARY = {}
for _name, _key in PRODUCTS.items():
    DICTIONARY.setdefault(normalize(_name), _key)
MAX_PHRASE = max(len(k.split()) for k in DICTIONARY)
SINGLE_WORDS = {k: v for k, v in DICTIONARY.items() if " " not in k}


def dictionary_match(key):
    """התאמה מדויקת, אחר כך ביטוי/מילה בתוך השם (הארוך והמוקדם קודם), ואז קידומת."""
    if not key:
        return None
    if key in DICTIONARY:
        return DICTIONARY[key]
    words = key.split()
    for n in range(min(MAX_PHRASE, len(words)), 0, -1):
        for i in range(len(words) - n + 1):
            hit = DICTIONARY.get(" ".join(words[i:i + n]))
            if hit:
                return hit
    # קידומת: "עגב" -> עגבניה, "בננות" -> בננה, "גבינה צה" -> גבינה צהובה
    candidates = [k for k in DICTIONARY if len(key) >= 3 and k.startswith(key)]
    for word in words:
        if len(word) >= 3:
            candidates += [k for k in SINGLE_WORDS if k.startswith(word) or (len(k) >= 3 and word.startswith(k) and len(word) - len(k) <= 2)]
        if candidates:
            break
    if candidates:
        return DICTIONARY[min(candidates, key=lambda k: (abs(len(k) - len(key)), k))]
    return None


def one_edit_apart(a, b):
    """האם שתי מילים שונות באות אחת לכל היותר (החלפה, הוספה או מחיקה)."""
    if abs(len(a) - len(b)) > 1:
        return False
    if len(a) > len(b):
        a, b = b, a
    i = j = edits = 0
    while i < len(a) and j < len(b):
        if a[i] != b[j]:
            edits += 1
            if edits > 1:
                return False
            if len(a) == len(b):
                i += 1
            j += 1
        else:
            i += 1
            j += 1
    return edits + (len(b) - j) <= 1


def fuzzy_suggestion(key):
    """הצעה לחלונית כשאין התאמה: אותה לוגיקה, עם סבילות לשגיאת כתיב אחת במילה."""
    for word in key.split():
        if len(word) < 4:
            continue
        for k, cat in SINGLE_WORDS.items():
            if len(k) >= 3 and one_edit_apart(word, k):
                return cat
    return None


def resolve_category(db, name):
    """(קטגוריה, הצעה): קודם מה שנלמד בטבלה הגלובלית, אחר כך המילון, אחרת רק הצעה (או כלום)."""
    key = normalize(name)
    if not key:
        return "", None
    row = db.execute("SELECT category FROM product_categories WHERE name = ?", (key,)).fetchone()
    if row:
        return row[0], None
    found = dictionary_match(key)
    if found:
        return found, None
    return "", fuzzy_suggestion(key)


def history_key(name):
    """מפתח להיסטוריה: בלי ניקוד ורווחים כפולים. בכוונה לא normalize(), כדי ש"חלב 3%" ו"חלב 1%" יישארו שונים."""
    return " ".join(NIQQUD.sub("", str(name or "")).lower().split())


def remember(db, user_id, name):
    """פריט חדש ברשימה נרשם בהיסטוריה של המשתמש: כמה פעמים ומתי לאחרונה."""
    key = history_key(name)
    if key:
        db.execute(
            """INSERT INTO history (user_id, key, name) VALUES (?, ?, ?)
               ON CONFLICT(user_id, key) DO UPDATE SET
                 name = excluded.name, times = times + 1, last_added = CURRENT_TIMESTAMP""",
            (user_id, key, " ".join(str(name).split())),
        )


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with sqlite3.connect(DB_PATH) as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                quantity REAL,
                unit TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT '',
                checked INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                color TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        # iter-03: לכל פריט יש בעלים. פריטים ישנים נשארים NULL עד שנוצר המשתמש הראשון.
        columns = [r[1] for r in db.execute("PRAGMA table_info(items)")]
        if "user_id" not in columns:
            try:
                db.execute("ALTER TABLE items ADD COLUMN user_id INTEGER")
            except sqlite3.OperationalError:
                pass  # worker אחר של gunicorn הוסיף את העמודה במקביל
        # iter-05-categories: קטגוריה לכל פריט ('' = לא ידוע -> קבוצת "אחר")
        if "category" not in columns:
            try:
                db.execute("ALTER TABLE items ADD COLUMN category TEXT NOT NULL DEFAULT ''")
            except sqlite3.OperationalError:
                pass
        # בחירות שנלמדו, גלובליות לכל המשתמשים: שם מנורמל -> קטגוריה
        db.execute(
            """CREATE TABLE IF NOT EXISTS product_categories (
                name TEXT PRIMARY KEY,
                category TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        # iter-06: היסטוריה לכל משתמש, להשלמה אוטומטית ול"קונים תמיד"
        db.execute(
            """CREATE TABLE IF NOT EXISTS history (
                user_id INTEGER NOT NULL,
                key TEXT NOT NULL,
                name TEXT NOT NULL,
                times INTEGER NOT NULL DEFAULT 1,
                last_added TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (user_id, key)
            )"""
        )
        # זריעה מהרשימות הקיימות. OR IGNORE: בטוח להרצה חוזרת ול-worker-ים במקביל, לא מנפח ספירות.
        for row in db.execute("SELECT user_id, name, created_at FROM items WHERE user_id IS NOT NULL").fetchall():
            key = history_key(row[1])
            if key:
                db.execute(
                    "INSERT OR IGNORE INTO history (user_id, key, name, last_added) VALUES (?, ?, ?, ?)",
                    (row[0], key, " ".join(row[1].split()), row[2]),
                )
        # #7: פעולות שכבר טופלו (לפי X-Op-Id), כדי ששליחה חוזרת מהתור של הדפדפן לא תכפיל
        db.execute(
            """CREATE TABLE IF NOT EXISTS op_log (
                op_id TEXT PRIMARY KEY,
                status INTEGER NOT NULL,
                body TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        db.execute("DELETE FROM op_log WHERE created_at < datetime('now', '-30 days')")
        # #25: רשימות שמורות לכל משתמש ("קניות לשבת"), והפריטים שלהן באותו מבנה כמו items
        db.execute(
            """CREATE TABLE IF NOT EXISTS saved_lists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (user_id, name)
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS saved_list_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                list_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT '',
                quantity REAL,
                unit TEXT NOT NULL DEFAULT '',
                position INTEGER NOT NULL DEFAULT 0
            )"""
        )
        # #23: שליחות מאפליקציית המתכונים, כדי ש"ביטול" יחזיר בדיוק את מה שהיה
        db.execute(
            """CREATE TABLE IF NOT EXISTS ext_batches (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                undo TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        db.execute("DELETE FROM ext_batches WHERE created_at < datetime('now', '-2 days')")
        # פריטים בלי קטגוריה (כולל ישנים) מקבלים קטגוריה אם הטבלה או המילון מכירים אותם
        for row in db.execute("SELECT id, name FROM items WHERE category IS NULL OR category = ''").fetchall():
            category, _ = resolve_category(db, row[1])
            if category:
                db.execute("UPDATE items SET category = ? WHERE id = ?", (category, row[0]))


def row_to_dict(row):
    d = dict(row)
    d["checked"] = bool(d["checked"])
    if d["quantity"] is not None and float(d["quantity"]).is_integer():
        d["quantity"] = int(d["quantity"])
    d["category"] = d.get("category") or ""
    return d


def user_to_dict(row):
    return {"id": row["id"], "name": row["name"], "color": row["color"]}


def to_number(value):
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def find_user(user_id):
    try:
        user_id = int(user_id)
    except (TypeError, ValueError):
        return None
    return get_db().execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def current_user():
    """המשתמש הנוכחי לפי עוגיית uid (נקבעת ב-JS בדפדפן)."""
    return find_user(request.cookies.get("uid"))


def no_user():
    return jsonify({"error": "no user"}), 401


def learn_category(db, name, category):
    """קטגוריה נשמרת גלובלית לשם המנורמל, ומעדכנת את כל הפריטים הפתוחים באותו שם (של כל המשתמשים)."""
    key = normalize(name)
    if not key:
        return
    db.execute(
        """INSERT INTO product_categories (name, category) VALUES (?, ?)
           ON CONFLICT(name) DO UPDATE SET category = excluded.category, updated_at = CURRENT_TIMESTAMP""",
        (key, category),
    )
    same = [r["id"] for r in db.execute("SELECT id, name FROM items WHERE checked = 0")
            if normalize(r["name"]) == key]
    db.executemany("UPDATE items SET category = ? WHERE id = ?", [(category, i) for i in same])


def add_items(items, user_id):
    """מוסיף פריטים למשתמש. פריט זהה (שם + יחידה) שעוד לא סומן מתאחד והכמויות מתחברות."""
    db = get_db()
    results = []
    for item in items:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name", "")).strip()
        if not name:
            continue
        unit = str(item.get("unit") or "").strip()
        quantity = to_number(item.get("quantity"))
        source = str(item.get("source") or "").strip()
        category, suggestion = resolve_category(db, name)
        # #26: קטגוריה שנבחרה בחלונית הבדיקה גוברת, ונלמדת לכל האפליקציה (כמו PUT .../category)
        if item.get("learn") and item.get("category") in CATEGORY_KEYS:
            category = item["category"]
            learn_category(db, name, category)
        # #25: פריט מרשימה שמורה מביא איתו את הקטגוריה שלו, אם אין זיהוי אחר
        if not category and item.get("category") in CATEGORY_KEYS:
            category = item["category"]
        existing = db.execute(
            "SELECT * FROM items WHERE name = ? AND unit = ? AND checked = 0 AND user_id = ?",
            (name, unit, user_id),
        ).fetchone()
        if existing:
            new_qty = existing["quantity"]
            if quantity is not None:
                new_qty = (new_qty or 0) + quantity
            sources = [s for s in existing["source"].split(", ") if s]
            if source and source not in sources:
                sources.append(source)
            category = category or existing["category"] or ""
            db.execute(
                "UPDATE items SET quantity = ?, source = ?, category = ? WHERE id = ?",
                (new_qty, ", ".join(sources), category, existing["id"]),
            )
            item_id = existing["id"]
        else:
            item_id = db.execute(
                "INSERT INTO items (name, quantity, unit, source, user_id, category) VALUES (?, ?, ?, ?, ?, ?)",
                (name, quantity, unit, source, user_id, category),
            ).lastrowid
            remember(db, user_id, name)
        results.append({"id": item_id, "name": name, "category": category,
                        "suggestion": None if category else suggestion})
    db.commit()
    return results


@app.after_request
def cors(response):
    origin = request.headers.get("Origin")
    if origin and origin in ALLOWED_ORIGINS and request.path.startswith("/api/"):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        response.headers["Vary"] = "Origin"
    return response


def op_id():
    """מזהה הפעולה מהתור של הדפדפן (#7), רק לבקשות שמשנות משהו ב-API."""
    if request.method in ("GET", "HEAD", "OPTIONS") or not request.path.startswith("/api/"):
        return None
    value = request.headers.get("X-Op-Id", "").strip()
    return value[:64] or None


@app.before_request
def replay_op():
    # פעולה שכבר טופלה (התשובה הקודמת לא הגיעה לטלפון): מחזירים את אותה תשובה בלי לבצע שוב
    key = op_id()
    if key is None:
        return None
    row = get_db().execute("SELECT status, body FROM op_log WHERE op_id = ?", (key,)).fetchone()
    if row is None:
        return None
    g.op_replayed = True
    return app.response_class(row["body"], status=row["status"], mimetype="application/json")


@app.after_request
def log_op(response):
    key = op_id()
    if key is not None and not g.get("op_replayed") and response.status_code < 500 and response.status_code != 401:
        db = get_db()
        db.execute(
            "INSERT OR IGNORE INTO op_log (op_id, status, body) VALUES (?, ?, ?)",
            (key, response.status_code, response.get_data(as_text=True)),
        )
        db.commit()
    return response


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/sw.js")
def service_worker():
    # מוגש מהשורש כדי שה-service worker יכסה את כל האפליקציה
    response = send_from_directory(app.static_folder, "sw.js")
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.route("/share")
def share():
    # #26: share_target מהמניפסט (וואטסאפ באנדרואיד). אותו דף; app.js קורא את text/title
    return render_template("index.html")


@app.route("/manifest.webmanifest")
def manifest():
    return send_from_directory(app.static_folder, "manifest.webmanifest",
                               mimetype="application/manifest+json")


@app.route("/.well-known/assetlinks.json")
def assetlinks():
    # מאשר לאפליקציית ה-APK לפתוח את האתר במסך מלא (בלי שורת כתובת)
    if not TWA_PACKAGE or not TWA_SHA256:
        return jsonify([])
    return jsonify([{
        "relation": ["delegate_permission/common.handle_all_urls"],
        "target": {"namespace": "android_app", "package_name": TWA_PACKAGE,
                   "sha256_cert_fingerprints": TWA_SHA256},
    }])


@app.route("/download/shopping.apk")
def download_apk():
    # ה-APK האחרון שנבנה (build-apk.ps1 מעתיק אותו ל-data/apk), להתקנה ישירה מהטלפון
    response = send_from_directory(APK_DIR, "shopping.apk", as_attachment=True,
                                   mimetype="application/vnd.android.package-archive")
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.route("/api/app-version")
def app_version():
    # הגרסה האחרונה של ה-APK, לבדיקת העדכון באפליקציה (static/apk-update.js)
    try:
        with open(os.path.join(APK_DIR, "version.json"), encoding="utf-8-sig") as f:
            v = json.load(f)
        info = {"code": int(v["code"]), "name": str(v["name"]), "url": "/download/shopping.apk"}
    except (OSError, ValueError, KeyError, TypeError):
        info = {}
    response = jsonify(info)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.route("/api/users", methods=["GET"])
def list_users():
    rows = get_db().execute("SELECT * FROM users ORDER BY created_at, id").fetchall()
    return jsonify([user_to_dict(r) for r in rows])


@app.route("/api/users", methods=["POST"])
def create_user():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    if not 1 <= len(name) <= 30:
        return jsonify({"error": "name must be 1-30 characters"}), 400
    db = get_db()
    count = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    color = data.get("color")
    if not color:
        used = {r["color"] for r in db.execute("SELECT color FROM users")}
        color = next((c for c in USER_COLORS if c not in used), USER_COLORS[count % len(USER_COLORS)])
    elif color not in USER_COLORS:
        return jsonify({"error": "bad color", "colors": USER_COLORS}), 400
    try:
        cur = db.execute("INSERT INTO users (name, color) VALUES (?, ?)", (name, color))
        if count == 0:
            # המשתמש הראשון מקבל את כל הפריטים שנוצרו לפני שהיו משתמשים
            db.execute("UPDATE items SET user_id = ? WHERE user_id IS NULL", (cur.lastrowid,))
        db.commit()
    except sqlite3.IntegrityError:
        db.rollback()
        return jsonify({"error": "exists"}), 409
    return jsonify(user_to_dict(find_user(cur.lastrowid))), 201


@app.route("/api/items", methods=["GET"])
def list_items():
    user = current_user()
    if user is None:
        return no_user()
    rows = get_db().execute(
        "SELECT * FROM items WHERE user_id = ? ORDER BY checked, id", (user["id"],)
    ).fetchall()
    return jsonify([row_to_dict(r) for r in rows])


@app.route("/api/items", methods=["POST", "OPTIONS"])
def post_items():
    if request.method == "OPTIONS":
        return "", 204
    data = request.get_json(silent=True) or {}
    items = data.get("items")
    if not isinstance(items, list):
        return jsonify({"error": "expected {\"items\": [...]}"}), 400
    # היעד: "user" (שם) או "user_id" בגוף הבקשה, למשל מאפליקציית המתכונים. אחרת: העוגייה.
    if data.get("user"):
        user = get_db().execute(
            "SELECT * FROM users WHERE name = ? COLLATE NOCASE", (str(data["user"]).strip(),)
        ).fetchone()
        if user is None:
            return jsonify({"error": "unknown user"}), 404
    elif data.get("user_id") not in (None, ""):
        user = find_user(data["user_id"])
        if user is None:
            return jsonify({"error": "unknown user"}), 404
    else:
        user = current_user()
        if user is None:
            names = [r["name"] for r in get_db().execute("SELECT name FROM users ORDER BY created_at, id")]
            return jsonify({"error": "user required", "users": names}), 400
    results = add_items(items, user["id"])
    return jsonify({"added": len(results), "items": results})


@app.route("/api/items/<int:item_id>", methods=["PATCH"])
def update_item(item_id):
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    db = get_db()
    mine = " WHERE id = ? AND user_id = ?"
    key = (item_id, user["id"])
    if "checked" in data:
        db.execute("UPDATE items SET checked = ?" + mine, (1 if data["checked"] else 0, *key))
    if "name" in data and str(data["name"]).strip():
        new_name = str(data["name"]).strip()
        db.execute("UPDATE items SET name = ?" + mine, (new_name, *key))
        # #19: תיקון שם לפריט בלי קטגוריה (למשל שגיאת כתיב) מנסה לזהות אותו מחדש
        category, _ = resolve_category(db, new_name)
        if category:
            db.execute("UPDATE items SET category = ?" + mine + " AND category = ''", (category, *key))
    if "quantity" in data:
        db.execute("UPDATE items SET quantity = ?" + mine, (to_number(data["quantity"]), *key))
    if "unit" in data:
        db.execute("UPDATE items SET unit = ?" + mine, (str(data["unit"] or "").strip(), *key))
    db.commit()
    row = db.execute("SELECT * FROM items" + mine, key).fetchone()
    if row is None:
        return jsonify({"error": "not found"}), 404
    return jsonify(row_to_dict(row))


@app.route("/api/items/<int:item_id>", methods=["DELETE"])
def delete_item(item_id):
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    cur = db.execute("DELETE FROM items WHERE id = ? AND user_id = ?", (item_id, user["id"]))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "not found"}), 404
    return jsonify({"deleted": item_id})


@app.route("/api/items/restore", methods=["POST"])
def restore_items():
    """ביטול מחיקה (#5): {"items": [פריט כפי שהוחזר מ-GET]} -> מחזיר אותו עם אותו id.
    הפריט תמיד חוזר לרשימה של המשתמש מהעוגייה. ההיסטוריה לא נספרת שוב."""
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    items = data.get("items")
    if not isinstance(items, list):
        return jsonify({"error": "expected {\"items\": [...]}"}), 400
    db = get_db()
    restored = 0
    for item in items:
        if not isinstance(item, dict) or not str(item.get("name", "")).strip():
            continue
        try:
            item_id = int(item["id"])
        except (KeyError, TypeError, ValueError):
            continue
        category = str(item.get("category") or "")
        cur = db.execute(
            """INSERT OR IGNORE INTO items (id, name, quantity, unit, source, checked, created_at, user_id, category)
               VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), ?, ?)""",
            (item_id, str(item["name"]).strip(), to_number(item.get("quantity")),
             str(item.get("unit") or "").strip(), str(item.get("source") or "").strip(),
             1 if item.get("checked") else 0, item.get("created_at") or None, user["id"], category),
        )
        restored += cur.rowcount
    db.commit()
    return jsonify({"restored": restored})


@app.route("/api/items/checked", methods=["DELETE"])
def clear_checked():
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    cur = db.execute("DELETE FROM items WHERE checked = 1 AND user_id = ?", (user["id"],))
    db.commit()
    return jsonify({"deleted": cur.rowcount})


@app.route("/api/history", methods=["GET"])
def list_history():
    """ההיסטוריה של המשתמש, הנפוץ והאחרון קודם. הסינון לפי הקלדה נעשה בדפדפן."""
    user = current_user()
    if user is None:
        return no_user()
    rows = get_db().execute(
        """SELECT key, name, times, last_added FROM history WHERE user_id = ?
           ORDER BY times DESC, last_added DESC LIMIT 500""",
        (user["id"],),
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/history", methods=["DELETE"])
def forget_history():
    """{"key": ...} -> מוחק מוצר מההיסטוריה של המשתמש (למשל שגיאת כתיב)."""
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    db = get_db()
    cur = db.execute("DELETE FROM history WHERE user_id = ? AND key = ?",
                     (user["id"], history_key(data.get("key"))))
    db.commit()
    return jsonify({"deleted": cur.rowcount})


# --- רשימות שמורות (#25): תמיד של המשתמש מהעוגייה ---
def saved_item_to_dict(row):
    d = dict(row)
    if d["quantity"] is not None and float(d["quantity"]).is_integer():
        d["quantity"] = int(d["quantity"])
    return d


def saved_list_dict(db, row):
    """רשימה שמורה עם כל הפריטים (בשביל הוספה בלי קליטה), מספר הפריטים ושמות לדוגמה."""
    items = [saved_item_to_dict(r) for r in db.execute(
        "SELECT id, name, category, quantity, unit, position FROM saved_list_items WHERE list_id = ? ORDER BY position, id",
        (row["id"],))]
    return {"id": row["id"], "name": row["name"], "created_at": row["created_at"],
            "count": len(items), "sample": [i["name"] for i in items[:4]], "items": items}


def clean_saved_item(item):
    """פריט מהדפדפן -> (שם, קטגוריה, כמות, יחידה), או None."""
    if not isinstance(item, dict):
        return None
    name = str(item.get("name") or "").strip()
    if not name:
        return None
    category = str(item.get("category") or "")
    return (name, category if category in CATEGORY_KEYS else "",
            to_number(item.get("quantity")), str(item.get("unit") or "").strip())


def find_saved_list(db, user, list_id):
    return db.execute("SELECT * FROM saved_lists WHERE id = ? AND user_id = ?", (list_id, user["id"])).fetchone()


def insert_saved_items(db, list_id, items, start=0):
    rows = [r for r in (clean_saved_item(i) for i in items) if r]
    db.executemany(
        "INSERT INTO saved_list_items (list_id, name, category, quantity, unit, position) VALUES (?, ?, ?, ?, ?, ?)",
        [(list_id, *r, start + k) for k, r in enumerate(rows)],
    )


@app.route("/api/saved-lists", methods=["GET"])
def list_saved_lists():
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    rows = db.execute("SELECT * FROM saved_lists WHERE user_id = ? ORDER BY created_at, id", (user["id"],)).fetchall()
    return jsonify([saved_list_dict(db, r) for r in rows])


@app.route("/api/saved-lists", methods=["POST"])
def create_saved_list():
    """{"name", "items"?, "replace"?} -> רשימה חדשה מהפריטים שעוד לא נקנו.
    בלי "items" לוקחים מהרשימה בשרת. שם קיים: 409, אלא אם replace -> הפריטים מוחלפים."""
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    name = " ".join(str(data.get("name") or "").split())
    if not 1 <= len(name) <= 40:
        return jsonify({"error": "name must be 1-40 characters"}), 400
    db = get_db()
    items = data.get("items")
    if not isinstance(items, list):
        items = [dict(r) for r in db.execute(
            "SELECT name, category, quantity, unit FROM items WHERE user_id = ? AND checked = 0 ORDER BY id",
            (user["id"],))]
    existing = db.execute("SELECT * FROM saved_lists WHERE user_id = ? AND name = ?", (user["id"], name)).fetchone()
    if existing and not data.get("replace"):
        return jsonify({"error": "exists", "id": existing["id"]}), 409
    if existing:
        list_id = existing["id"]
        db.execute("DELETE FROM saved_list_items WHERE list_id = ?", (list_id,))
    else:
        list_id = db.execute("INSERT INTO saved_lists (user_id, name) VALUES (?, ?)", (user["id"], name)).lastrowid
    insert_saved_items(db, list_id, items)
    db.commit()
    return jsonify(saved_list_dict(db, find_saved_list(db, user, list_id))), 200 if existing else 201


@app.route("/api/saved-lists/<int:list_id>", methods=["GET"])
def get_saved_list(list_id):
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    row = find_saved_list(db, user, list_id)
    if row is None:
        return jsonify({"error": "not found"}), 404
    return jsonify(saved_list_dict(db, row))


@app.route("/api/saved-lists/<int:list_id>", methods=["PATCH"])
def rename_saved_list(list_id):
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    name = " ".join(str(data.get("name") or "").split())
    if not 1 <= len(name) <= 40:
        return jsonify({"error": "name must be 1-40 characters"}), 400
    db = get_db()
    if find_saved_list(db, user, list_id) is None:
        return jsonify({"error": "not found"}), 404
    try:
        db.execute("UPDATE saved_lists SET name = ? WHERE id = ?", (name, list_id))
        db.commit()
    except sqlite3.IntegrityError:
        db.rollback()
        return jsonify({"error": "exists"}), 409
    return jsonify(saved_list_dict(db, find_saved_list(db, user, list_id)))


@app.route("/api/saved-lists/<int:list_id>", methods=["DELETE"])
def delete_saved_list(list_id):
    """מחיקה בלי אישור; הדפדפן שומר את מה שהוחזר מ-GET ומחזיר עם /restore אם לוחצים "ביטול"."""
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    if find_saved_list(db, user, list_id) is None:
        return jsonify({"error": "not found"}), 404
    db.execute("DELETE FROM saved_list_items WHERE list_id = ?", (list_id,))
    db.execute("DELETE FROM saved_lists WHERE id = ?", (list_id,))
    db.commit()
    return jsonify({"deleted": list_id})


@app.route("/api/saved-lists/restore", methods=["POST"])
def restore_saved_list():
    """ביטול מחיקה: {"list": רשימה כפי שהוחזרה מ-GET} -> חוזרת עם אותו id, שם ופריטים."""
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    saved = data.get("list")
    if not isinstance(saved, dict):
        return jsonify({"error": "expected {\"list\": {...}}"}), 400
    try:
        list_id = int(saved["id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "bad id"}), 400
    name = " ".join(str(saved.get("name") or "").split())
    if not name:
        return jsonify({"error": "bad name"}), 400
    db = get_db()
    cur = db.execute(
        "INSERT OR IGNORE INTO saved_lists (id, user_id, name, created_at) VALUES (?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))",
        (list_id, user["id"], name, saved.get("created_at") or None),
    )
    if cur.rowcount == 0:
        db.rollback()
        return jsonify({"error": "exists"}), 409
    items = saved.get("items") if isinstance(saved.get("items"), list) else []
    insert_saved_items(db, list_id, items)
    db.commit()
    return jsonify(saved_list_dict(db, find_saved_list(db, user, list_id))), 201


@app.route("/api/saved-lists/<int:list_id>/items", methods=["POST"])
def add_saved_item(list_id):
    """{"name", "quantity"?, "unit"?} -> פריט ברשימה השמורה. אותו שם ויחידה מתאחדים, כמו ברשימה."""
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    if find_saved_list(db, user, list_id) is None:
        return jsonify({"error": "not found"}), 404
    data = request.get_json(silent=True) or {}
    cleaned = clean_saved_item(data)
    if cleaned is None:
        return jsonify({"error": "name required"}), 400
    name, category, quantity, unit = cleaned
    found, suggestion = resolve_category(db, name)
    category = found or category
    existing = db.execute("SELECT * FROM saved_list_items WHERE list_id = ? AND name = ? AND unit = ?",
                          (list_id, name, unit)).fetchone()
    if existing:
        new_qty = existing["quantity"]
        if quantity is not None:
            new_qty = (new_qty or 0) + quantity
        db.execute("UPDATE saved_list_items SET quantity = ?, category = ? WHERE id = ?",
                   (new_qty, category or existing["category"], existing["id"]))
        item_id = existing["id"]
    else:
        position = db.execute("SELECT COALESCE(MAX(position), -1) + 1 FROM saved_list_items WHERE list_id = ?",
                              (list_id,)).fetchone()[0]
        item_id = db.execute(
            "INSERT INTO saved_list_items (list_id, name, category, quantity, unit, position) VALUES (?, ?, ?, ?, ?, ?)",
            (list_id, name, category, quantity, unit, position),
        ).lastrowid
        remember(db, user["id"], name)
    db.commit()
    row = db.execute("SELECT id, name, category, quantity, unit, position FROM saved_list_items WHERE id = ?",
                     (item_id,)).fetchone()
    result = saved_item_to_dict(row)
    result["suggestion"] = None if row["category"] else suggestion
    return jsonify(result)


def find_saved_item(db, user, list_id, item_id):
    if find_saved_list(db, user, list_id) is None:
        return None
    return db.execute("SELECT * FROM saved_list_items WHERE id = ? AND list_id = ?", (item_id, list_id)).fetchone()


@app.route("/api/saved-lists/<int:list_id>/items/<int:item_id>", methods=["PATCH"])
def update_saved_item(list_id, item_id):
    """{"quantity"?, "unit"?, "category"?}. קטגוריה נלמדת גלובלית, כמו בחלונית הקטגוריה."""
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    item = find_saved_item(db, user, list_id, item_id)
    if item is None:
        return jsonify({"error": "not found"}), 404
    data = request.get_json(silent=True) or {}
    if "quantity" in data:
        db.execute("UPDATE saved_list_items SET quantity = ? WHERE id = ?", (to_number(data["quantity"]), item_id))
    if "unit" in data:
        db.execute("UPDATE saved_list_items SET unit = ? WHERE id = ?", (str(data["unit"] or "").strip(), item_id))
    if "category" in data:
        category = str(data["category"] or "")
        if category not in CATEGORY_KEYS:
            return jsonify({"error": "bad category"}), 400
        db.execute("UPDATE saved_list_items SET category = ? WHERE id = ?", (category, item_id))
        key = normalize(item["name"])
        if key:
            db.execute(
                """INSERT INTO product_categories (name, category) VALUES (?, ?)
                   ON CONFLICT(name) DO UPDATE SET category = excluded.category, updated_at = CURRENT_TIMESTAMP""",
                (key, category),
            )
    db.commit()
    row = db.execute("SELECT id, name, category, quantity, unit, position FROM saved_list_items WHERE id = ?",
                     (item_id,)).fetchone()
    return jsonify(saved_item_to_dict(row))


@app.route("/api/saved-lists/<int:list_id>/items/<int:item_id>", methods=["DELETE"])
def delete_saved_item(list_id, item_id):
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    if find_saved_item(db, user, list_id, item_id) is None:
        return jsonify({"error": "not found"}), 404
    db.execute("DELETE FROM saved_list_items WHERE id = ?", (item_id,))
    db.commit()
    return jsonify({"deleted": item_id})


@app.route("/api/saved-lists/<int:list_id>/add", methods=["POST"])
def add_saved_to_list(list_id):
    """{"item_ids": [...]} -> הפריטים שנבחרו נכנסים לרשימה הנוכחית (לקוחות בלי התור של הדפדפן).
    הדפדפן עצמו מוסיף דרך /api/items, כדי שזה יעבוד גם בלי קליטה."""
    user = current_user()
    if user is None:
        return no_user()
    db = get_db()
    if find_saved_list(db, user, list_id) is None:
        return jsonify({"error": "not found"}), 404
    data = request.get_json(silent=True) or {}
    ids = {int(i) for i in data.get("item_ids") or [] if str(i).lstrip("-").isdigit()}
    rows = db.execute("SELECT * FROM saved_list_items WHERE list_id = ? ORDER BY position, id", (list_id,)).fetchall()
    items = [{"name": r["name"], "quantity": r["quantity"], "unit": r["unit"], "category": r["category"]}
             for r in rows if not ids or r["id"] in ids]
    results = add_items(items, user["id"])
    return jsonify({"added": len(results), "items": results})


@app.route("/api/categories", methods=["GET"])
def list_categories():
    return jsonify(CATEGORIES)


@app.route("/api/categories/suggest", methods=["GET"])
def suggest_category():
    """?name=... -> {"category": מפתח או "", "suggestion": מפתח או null}"""
    category, suggestion = resolve_category(get_db(), request.args.get("name", ""))
    return jsonify({"category": category, "suggestion": suggestion})


@app.route("/api/categories/resolve", methods=["POST"])
def resolve_categories():
    """#26: {"names": [...]} -> [{"category", "suggestion"}] באותו סדר (לחלונית הבדיקה, בלי לשנות כלום)."""
    data = request.get_json(silent=True) or {}
    names = data.get("names")
    if not isinstance(names, list):
        return jsonify({"error": "expected {\"names\": [...]}"}), 400
    db = get_db()
    out = []
    for name in names[:100]:
        category, suggestion = resolve_category(db, str(name or ""))
        out.append({"category": category, "suggestion": suggestion})
    return jsonify(out)


@app.route("/api/features", methods=["GET"])
def features():
    """מה זמין בשרת הזה. בלי GEMINI_API_KEY אייקון המצלמה לא מוצג (#9)."""
    return jsonify({"note_photo": bool(gemini_key())})


# --- צילום פתק (#9): התמונה נשלחת ל-Gemini ולא נשמרת בשום מקום (לא בדיסק ולא בלוג) ---
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")  # Flash העדכני (2026-10)
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"
GEMINI_TIMEOUT = 45  # עם thinking low בדרך כלל 3-8 שניות, לפעמים כמעט 30
NOTE_MAX_BYTES = 10 * 1024 * 1024
NOTE_PROMPT = """בתמונה פתק קניות (בדרך כלל בכתב יד, בעברית). קרא אותו והחזר JSON בלבד.
- lines: שורה לכל פריט, בדיוק כמו שכתוב, כולל כמות ויחידה ("חלב x2", "עגבניות 1 ק"ג"). לא לתרגם, לא לתקן כתיב, לא לאחד ולא להוסיף פריטים.
  אם כמה פריטים כתובים באותה שורה, כל אחד בשורה משלו.
- unsure: true אם לא בטוח איך קוראים את המילה. אז guess = המוצר המוכר הכי סביר שהתכוונו אליו (למשל "פטרזלה" -> "פטרוזיליה"), עם אותה כמות. אחרת unsure: false בלי guess.
- skipped: שורות מחוקות עם reason "crossed" (בדוק כל שורה: קו אופקי שעובר דרך המילה או קשקוש עליה = מחוקה, והיא לא נכנסת ל-lines), וכותרות כמו "לסופר:" או "רשימת קניות" עם reason "heading".
- שרבוטים, ציורים, תאריכים וחתימות לא נכנסים בכלל.
- אם אין בתמונה פתק או פריטים: lines ריק."""
NOTE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "lines": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
            "text": {"type": "STRING"}, "unsure": {"type": "BOOLEAN"}, "guess": {"type": "STRING"},
        }, "required": ["text", "unsure"]}},
        "skipped": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
            "text": {"type": "STRING"}, "reason": {"type": "STRING", "enum": ["crossed", "heading"]},
        }, "required": ["text", "reason"]}},
    },
    "required": ["lines", "skipped"],
}


def gemini_key():
    return os.environ.get("GEMINI_API_KEY", "").strip()


class GeminiUnavailable(Exception):
    """מפתח לא תקין, מכסה או מודל שלא קיים: נסיון חוזר לא יעזור."""


def read_note(image, mime):
    """תמונה -> {"lines": [...], "skipped": [...]} מ-Gemini. זורק GeminiUnavailable או שגיאת רשת/זמן."""
    body = {
        "contents": [{"parts": [
            {"inline_data": {"mime_type": mime, "data": base64.b64encode(image).decode("ascii")}},
            {"text": NOTE_PROMPT},
        ]}],
        # thinkingLevel low: 3-6 שניות. ברירת המחדל (high) לוקחת 30-70 שניות על פתק קצר
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": NOTE_SCHEMA, "temperature": 0,
                             "thinkingConfig": {"thinkingLevel": "low"}},
    }
    req = urllib.request.Request(
        GEMINI_URL.format(GEMINI_MODEL), data=json.dumps(body).encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "x-goog-api-key": gemini_key()},
    )
    try:
        with urllib.request.urlopen(req, timeout=GEMINI_TIMEOUT) as res:
            data = json.loads(res.read())
    except urllib.error.HTTPError as e:
        detail = e.read()[:500].decode("utf-8", "replace")
        app.logger.error("note-photo: Gemini %s: %s", e.code, detail)
        if e.code in (400, 401, 403, 404, 429):
            raise GeminiUnavailable() from None
        raise
    parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    try:
        parsed = json.loads(text) if text.strip() else {}
    except ValueError:
        app.logger.error("note-photo: Gemini returned non-JSON (%d chars)", len(text))
        raise
    return clean_note(parsed)


def clean_note(parsed):
    """רק השדות שהדפדפן מצפה להם, מחרוזות קצרות, עד 100 שורות."""
    def short(value):
        return " ".join(str(value or "").split())[:80]

    lines = []
    for line in (parsed.get("lines") if isinstance(parsed, dict) else None) or []:
        if not isinstance(line, dict) or not short(line.get("text")):
            continue
        out = {"text": short(line.get("text")), "unsure": bool(line.get("unsure"))}
        if out["unsure"] and short(line.get("guess")):
            out["guess"] = short(line.get("guess"))
        lines.append(out)
    skipped = []
    for line in (parsed.get("skipped") if isinstance(parsed, dict) else None) or []:
        if isinstance(line, dict) and short(line.get("text")):
            skipped.append({"text": short(line.get("text")),
                            "reason": "crossed" if line.get("reason") == "crossed" else "heading"})
    return {"lines": lines[:100], "skipped": skipped[:30]}


@app.route("/api/note-photo", methods=["POST"])
def note_photo():
    """multipart: image (+ user, שם). מחזיר את מה ש-Gemini קרא; הדפדפן מפרק ומציג בחלונית #26."""
    if not gemini_key():
        return jsonify({"error": "unavailable"}), 503
    user = current_user()
    if user is None and request.form.get("user"):
        user = get_db().execute("SELECT * FROM users WHERE name = ? COLLATE NOCASE",
                                (request.form["user"].strip(),)).fetchone()
    if user is None:
        return no_user()
    file = request.files.get("image")
    if file is None:
        return jsonify({"error": "no image"}), 400
    image = file.read(NOTE_MAX_BYTES + 1)
    if not image or len(image) > NOTE_MAX_BYTES:
        return jsonify({"error": "bad size"}), 413
    mime = file.mimetype if (file.mimetype or "").startswith("image/") else "image/jpeg"
    try:
        result = read_note(image, mime)
    except GeminiUnavailable:
        return jsonify({"error": "unavailable"}), 503
    except Exception as e:  # רשת, זמן, תשובה לא תקינה. בלי פרטי הבקשה בלוג.
        app.logger.error("note-photo: failed: %s", type(e).__name__)
        return jsonify({"error": "failed"}), 502
    return jsonify(result)


@app.route("/api/items/<int:item_id>/category", methods=["PUT", "OPTIONS"])
def set_item_category(item_id):
    """קטגוריה לפריט של המשתמש. נשמרת גלובלית ומעדכנת את כל הפריטים הפתוחים באותו שם."""
    if request.method == "OPTIONS":
        return "", 204
    user = current_user()
    if user is None:
        return no_user()
    data = request.get_json(silent=True) or {}
    category = str(data.get("category") or "")
    if category not in CATEGORY_KEYS:
        return jsonify({"error": "bad category", "categories": sorted(CATEGORY_KEYS)}), 400
    db = get_db()
    item = db.execute("SELECT * FROM items WHERE id = ? AND user_id = ?", (item_id, user["id"])).fetchone()
    if item is None:
        return jsonify({"error": "not found"}), 404
    learn_category(db, item["name"], category)
    db.execute("UPDATE items SET category = ? WHERE id = ?", (category, item_id))
    db.commit()
    row = db.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    return jsonify(row_to_dict(row))


# --- שליחה מאפליקציית המתכונים (#23): שרת לשרת, עם EXTERNAL_TOKEN מה-.env ---
# אותן מילים כמו PRODUCE_PLURALS/COUNT_PLURALS ב-static/app.js, כדי שהשם יישמר ביחיד (#21)
PLURALS = {
    "עגבניה": "עגבניות", "עגבנייה": "עגבניות", "מלפפון": "מלפפונים", "בצל": "בצלים", "גזר": "גזרים",
    "תפוח אדמה": "תפוחי אדמה", "תפוד": "תפודים", "בטטה": "בטטות", "פלפל": "פלפלים", "קישוא": "קישואים",
    "חציל": "חצילים", "לימון": "לימונים", "תפוח": "תפוחים", "תפוח עץ": "תפוחי עץ", "אגס": "אגסים",
    "בננה": "בננות", "תפוז": "תפוזים", "קלמנטינה": "קלמנטינות", "מנדרינה": "מנדרינות",
    "אשכולית": "אשכוליות", "אפרסק": "אפרסקים", "נקטרינה": "נקטרינות", "שזיף": "שזיפים",
    "משמש": "משמשים", "רימון": "רימונים", "תות": "תותים", "אבטיח": "אבטיחים", "מלון": "מלונים",
    "אננס": "אננסים", "חסה": "חסות", "כרובית": "כרוביות", "כרוב": "כרובים",
    "ביצה": "ביצים", "לחמניה": "לחמניות", "לחמנייה": "לחמניות", "פיתה": "פיתות", "באגט": "באגטים",
    "חלה": "חלות", "יוגורט": "יוגורטים", "מעדן": "מעדנים", "גבינה": "גבינות", "שניצל": "שניצלים",
    "המבורגר": "המבורגרים", "נקניקיה": "נקניקיות", "נקניקייה": "נקניקיות", "פחית": "פחיות",
}
SINGULARS = {}
for _one, _many in PLURALS.items():
    SINGULARS.setdefault(_many, _one)
EXTERNAL_TOKEN = os.environ.get("EXTERNAL_TOKEN", "")


def singular(name):
    name = " ".join(str(name or "").split())
    return SINGULARS.get(name, name)


def list_key(name):
    """כמו listKey ב-app.js: ביחיד, בלי ניקוד, גרשיים ואותיות סופיות. "אותו מוצר" ל"כבר ברשימה"."""
    return QUOTES.sub("", history_key(singular(name))).translate(FINALS)


def external_user():
    """(משתמש, None) או (None, תשובת שגיאה). רק עם הטוקן המשותף מה-.env של שתי האפליקציות."""
    if not EXTERNAL_TOKEN:
        return None, (jsonify({"error": "EXTERNAL_TOKEN not set"}), 503)
    if not hmac.compare_digest(request.headers.get("X-Shopping-Token", ""), EXTERNAL_TOKEN):
        return None, (jsonify({"error": "bad token"}), 403)
    data = request.get_json(silent=True) or {}
    user = find_user(data.get("user_id", request.args.get("user_id")))
    if user is None:
        return None, (jsonify({"error": "unknown user"}), 404)
    return user, None


def open_and_bought(db, user_id):
    """{מפתח: פריט פתוח} ו-{מפתח: פריט שנקנה}, לרשימה של המשתמש."""
    open_items, bought = {}, {}
    for r in db.execute("SELECT * FROM items WHERE user_id = ? ORDER BY id", (user_id,)):
        (bought if r["checked"] else open_items).setdefault(list_key(r["name"]), r)
    return open_items, bought


@app.route("/api/external/check", methods=["POST"])
def external_check():
    """{"user_id", "names": [...]} -> [{"key", "state": new|buy|dup}] באותו סדר.
    dup = כבר פתוח ברשימה; buy = נמצא ב"נקנו" (השליחה מחזירה אותו לרשימה)."""
    user, error = external_user()
    if error:
        return error
    names = (request.get_json(silent=True) or {}).get("names")
    if not isinstance(names, list):
        return jsonify({"error": "expected {\"names\": [...]}"}), 400
    open_items, bought = open_and_bought(get_db(), user["id"])
    out = []
    for name in names[:200]:
        key = list_key(name)
        out.append({"key": key, "state": "dup" if key in open_items else "buy" if key in bought else "new"})
    return jsonify(out)


@app.route("/api/external/send", methods=["POST"])
def external_send():
    """{"user_id", "items": [{"name", "quantity"?, "source"?}]} -> {"batch", "added", "skipped"}.
    כמו #26: פריט שכבר פתוח מדולג, פריט מ"נקנו" חוזר לרשימה עם הכמות שנשלחה, השאר נוספים."""
    user, error = external_user()
    if error:
        return error
    items = (request.get_json(silent=True) or {}).get("items")
    if not isinstance(items, list):
        return jsonify({"error": "expected {\"items\": [...]}"}), 400
    db = get_db()
    open_items, bought = open_and_bought(db, user["id"])
    undo = {"delete": [], "restore": []}
    to_add, reopened, skipped, seen = [], 0, 0, set()
    for item in items[:200]:
        if not isinstance(item, dict):
            continue
        name = singular(item.get("name"))
        key = list_key(name)
        if not name or not key or key in seen or key in open_items:
            skipped += 1
            continue
        seen.add(key)
        quantity = to_number(item.get("quantity"))
        row = bought.get(key)
        if row is not None:
            undo["restore"].append({"id": row["id"], "checked": 1, "quantity": row["quantity"], "unit": row["unit"]})
            db.execute("UPDATE items SET checked = 0, quantity = ?, unit = ? WHERE id = ?",
                       (quantity, "" if quantity is not None else row["unit"], row["id"]))
            reopened += 1
        else:
            to_add.append({"name": name, "quantity": quantity, "source": str(item.get("source") or "")[:80]})
    results = add_items(to_add, user["id"])  # גם commit
    undo["delete"] = [r["id"] for r in results]
    batch = secrets.token_urlsafe(12)
    db.execute("INSERT INTO ext_batches (id, user_id, undo) VALUES (?, ?, ?)",
               (batch, user["id"], json.dumps(undo)))
    db.commit()
    return jsonify({"batch": batch, "added": len(results) + reopened, "skipped": skipped})


@app.route("/api/external/undo", methods=["POST"])
def external_undo():
    """{"user_id", "batch"} -> מחזיר את הרשימה למצב שלפני השליחה (פעם אחת)."""
    user, error = external_user()
    if error:
        return error
    db = get_db()
    batch = str((request.get_json(silent=True) or {}).get("batch") or "")
    row = db.execute("SELECT undo FROM ext_batches WHERE id = ? AND user_id = ?", (batch, user["id"])).fetchone()
    if row is None:
        return jsonify({"error": "not found"}), 404
    undo = json.loads(row["undo"])
    db.executemany("DELETE FROM items WHERE id = ? AND user_id = ?", [(i, user["id"]) for i in undo["delete"]])
    db.executemany("UPDATE items SET checked = ?, quantity = ?, unit = ? WHERE id = ? AND user_id = ?",
                   [(r["checked"], r["quantity"], r["unit"], r["id"], user["id"]) for r in undo["restore"]])
    db.execute("DELETE FROM ext_batches WHERE id = ?", (batch,))
    db.commit()
    return jsonify({"undone": True})


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
