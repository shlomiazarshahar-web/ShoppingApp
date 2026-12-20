package net.tailf4515f.shopping.widget;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * מה שכל ווידג'ט זוכר (SharedPreferences נפרד לכל appWidgetId): השם, הצגת כמויות,
 * הרשימה האחרונה שנטענה ומתי, סימונים שעוד לא נשלחו, ומצב "מחוק" מקומי עד הרענון.
 */
final class WidgetStore {
    static final class Item {
        long id;
        String name;
        String qty;      // "2", "1 ק״ג" או ""
        String category; // מפתח קטגוריה, "" = אחר
    }

    static final class Category {
        String key, name;
        int color;
    }

    private final SharedPreferences p;

    WidgetStore(Context c, int appWidgetId) {
        p = c.getSharedPreferences("shop_widget_" + appWidgetId, Context.MODE_PRIVATE);
    }

    static void delete(Context c, int appWidgetId) {
        c.getSharedPreferences("shop_widget_" + appWidgetId, Context.MODE_PRIVATE).edit().clear().apply();
    }

    // ---------- הגדרות ----------
    long userId() { return p.getLong("user_id", -1); }
    String userName() { return p.getString("user_name", ""); }
    boolean hasUser() { return userId() > 0; }
    boolean showQty() { return p.getBoolean("show_qty", true); }

    void setUser(long id, String name, boolean showQty) {
        SharedPreferences.Editor e = p.edit();
        if (id != userId()) {
            // שם אחר: הרשימה והסימונים של השם הקודם לא רלוונטיים
            e.remove("list").remove("loaded_at").remove("pending").remove("local").putBoolean("offline", false);
        }
        e.putLong("user_id", id).putString("user_name", name).putBoolean("show_qty", showQty).apply();
    }

    void clearUser() {
        p.edit().remove("user_id").remove("user_name").remove("list").remove("loaded_at")
                .remove("pending").remove("local").putBoolean("offline", false).apply();
    }

    // ---------- הרשימה ----------
    long loadedAt() { return p.getLong("loaded_at", 0); }
    boolean offline() { return p.getBoolean("offline", false); }
    void setOffline(boolean v) { p.edit().putBoolean("offline", v).apply(); }

    List<Item> items() {
        List<Item> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(p.getString("list", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Item it = new Item();
                it.id = o.getLong("id");
                it.name = o.optString("name");
                it.qty = o.optString("qty");
                it.category = o.optString("category");
                out.add(it);
            }
        } catch (JSONException ignored) {
        }
        return out;
    }

    /** רשימה חדשה מהשרת. סימון מקומי נשאר רק לפריט שעוד יש לו פעולה שלא נשלחה. */
    void saveList(List<Item> fresh, long now) {
        synchronized (LOCK) {
            Map<Long, Boolean> pend = pendingState();
            Map<Long, Boolean> local = local();
            local.keySet().retainAll(pend.keySet());
            List<Item> merged = new ArrayList<>(fresh);
            // פריט שהשרת כבר לא מחזיר (נקנה), אבל יש עליו ביטול שעוד לא נשלח: נשאר בינתיים
            for (Item old : items()) {
                if (pend.containsKey(old.id) && !contains(fresh, old.id)) merged.add(old);
            }
            JSONArray a = new JSONArray();
            try {
                for (Item it : merged) {
                    a.put(new JSONObject().put("id", it.id).put("name", it.name)
                            .put("qty", it.qty).put("category", it.category));
                }
            } catch (JSONException ignored) {
            }
            p.edit().putString("list", a.toString()).putLong("loaded_at", now)
                    .putBoolean("offline", false).putString("local", mapJson(local)).commit();
        }
    }

    private static boolean contains(List<Item> list, long id) {
        for (Item it : list) if (it.id == id) return true;
        return false;
    }

    /** הקטגוריות מהשרת (הסדר שלהן = סדר הקבוצות באפליקציה). לפני הטעינה הראשונה: אותה רשימה מקומית. */
    List<Category> categories() {
        List<Category> out = parseCategories(p.getString("cats", ""));
        return out.isEmpty() ? parseCategories(DEFAULT_CATEGORIES) : out;
    }

    private static final String DEFAULT_CATEGORIES = "["
            + "{\"key\":\"produce\",\"name\":\"ירקות ופירות\",\"color\":\"#4caf50\"},"
            + "{\"key\":\"dairy\",\"name\":\"מוצרי חלב\",\"color\":\"#42a5f5\"},"
            + "{\"key\":\"bakery\",\"name\":\"מאפים\",\"color\":\"#f2a93b\"},"
            + "{\"key\":\"pantry\",\"name\":\"שימורים וממרחים\",\"color\":\"#b0875a\"},"
            + "{\"key\":\"meat\",\"name\":\"בשר ודגים\",\"color\":\"#e5675a\"},"
            + "{\"key\":\"cleaning\",\"name\":\"ניקיון\",\"color\":\"#9c7ae0\"},"
            + "{\"key\":\"other\",\"name\":\"אחר\",\"color\":\"#8a9a9b\"}]";

    private static List<Category> parseCategories(String json) {
        List<Category> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Category c = new Category();
                c.key = o.getString("key");
                c.name = o.optString("name");
                c.color = android.graphics.Color.parseColor(o.optString("color", "#8a9a9b"));
                out.add(c);
            }
        } catch (JSONException | IllegalArgumentException ignored) {
        }
        return out;
    }

    void saveCategories(String json) { p.edit().putString("cats", json).apply(); }

    // ---------- סימונים ----------
    /** מצב "נקנה" מקומי לכל פריט שנלחץ ועוד לא ירד מהרשימה. */
    Map<Long, Boolean> local() { return jsonMap(p.getString("local", "{}")); }

    boolean isChecked(long itemId) {
        Boolean v = local().get(itemId);
        return v != null && v;
    }

    /** כתיבות מהלחיצה (thread ראשי) ומהסנכרון (ברקע) לא דורסות זו את זו. */
    static final Object LOCK = new Object();

    /** לחיצה על פריט: הופך את המצב המקומי ומוסיף פעולה לתור. מחזיר את המצב החדש. */
    boolean toggle(long itemId) {
        synchronized (LOCK) {
            Map<Long, Boolean> local = local();
            boolean now = !(local.containsKey(itemId) && local.get(itemId));
            local.put(itemId, now);
            JSONArray q = pendingArray();
            JSONArray next = new JSONArray();
            try {
                // פעולה קודמת על אותו פריט שעוד לא נשלחה מתבטלת, נשלח רק המצב האחרון
                for (int i = 0; i < q.length(); i++) {
                    if (q.getJSONObject(i).getLong("item") != itemId) next.put(q.getJSONObject(i));
                }
                next.put(new JSONObject().put("op", "widget-" + UUID.randomUUID())
                        .put("item", itemId).put("checked", now));
            } catch (JSONException ignored) {
            }
            p.edit().putString("local", mapJson(local)).putString("pending", next.toString()).commit();
            return now;
        }
    }

    JSONArray pendingArray() {
        try {
            return new JSONArray(p.getString("pending", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    int pendingCount() { return pendingArray().length(); }

    private Map<Long, Boolean> pendingState() {
        Map<Long, Boolean> out = new HashMap<>();
        JSONArray q = pendingArray();
        for (int i = 0; i < q.length(); i++) {
            JSONObject o = q.optJSONObject(i);
            if (o != null) out.put(o.optLong("item"), o.optBoolean("checked"));
        }
        return out;
    }

    /** הפעולה נשלחה: יורדת מהתור (רק אם לא נוספה בינתיים פעולה חדשה על אותו פריט). */
    void removePending(String opId) {
        synchronized (LOCK) {
            JSONArray q = pendingArray();
            JSONArray next = new JSONArray();
            for (int i = 0; i < q.length(); i++) {
                JSONObject o = q.optJSONObject(i);
                if (o != null && !opId.equals(o.optString("op"))) next.put(o);
            }
            p.edit().putString("pending", next.toString()).commit();
        }
    }

    // ---------- עזר ----------
    private static Map<Long, Boolean> jsonMap(String s) {
        Map<Long, Boolean> out = new HashMap<>();
        try {
            JSONObject o = new JSONObject(s);
            for (java.util.Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                out.put(Long.parseLong(k), o.getBoolean(k));
            }
        } catch (JSONException | NumberFormatException ignored) {
        }
        return out;
    }

    private static String mapJson(Map<Long, Boolean> m) {
        JSONObject o = new JSONObject();
        try {
            for (Map.Entry<Long, Boolean> e : m.entrySet()) o.put(String.valueOf(e.getKey()), e.getValue());
        } catch (JSONException ignored) {
        }
        return o.toString();
    }

    static List<Item> sorted(List<Item> items, List<Category> cats) {
        final Map<String, Integer> order = new HashMap<>();
        for (int i = 0; i < cats.size(); i++) order.put(cats.get(i).key, i);
        List<Item> out = new ArrayList<>(items);
        final int other = order.containsKey("other") ? order.get("other") : cats.size();
        Collections.sort(out, (a, b) -> {
            int ca = order.containsKey(a.category) ? order.get(a.category) : other;
            int cb = order.containsKey(b.category) ? order.get(b.category) : other;
            return ca != cb ? Integer.compare(ca, cb) : Long.compare(a.id, b.id);
        });
        return out;
    }
}
