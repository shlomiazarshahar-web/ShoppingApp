package net.tailf4515f.shopping.widget;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * אותו API שהאתר משתמש בו. המשתמש נקבע כמו בדפדפן, בעוגיית uid.
 * סימון נשלח עם X-Op-Id, כך ששליחה חוזרת מהתור לא מבוצעת פעמיים (#7).
 */
final class ShopApi {
    static final String BASE = "https://shopping.tailf4515f.ts.net";

    /** השרת ענה, אבל לא ב-2xx. */
    static final class HttpError extends IOException {
        final int code;

        HttpError(int code) {
            super("HTTP " + code);
            this.code = code;
        }
    }

    static final class User {
        long id;
        String name;
        String color;
    }

    static List<User> users() throws IOException {
        List<User> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(request("GET", "/api/users", -1, null, null));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                User u = new User();
                u.id = o.getLong("id");
                u.name = o.optString("name");
                u.color = o.optString("color", "#0f7c80");
                out.add(u);
            }
        } catch (JSONException e) {
            throw new IOException(e);
        }
        return out;
    }

    static String categoriesJson() throws IOException {
        return request("GET", "/api/categories", -1, null, null);
    }

    /** רק מה שעוד לא נקנה. */
    static List<WidgetStore.Item> openItems(long userId) throws IOException {
        List<WidgetStore.Item> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(request("GET", "/api/items", userId, null, null));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                if (o.optBoolean("checked")) continue;
                WidgetStore.Item it = new WidgetStore.Item();
                it.id = o.getLong("id");
                it.name = o.optString("name");
                it.category = o.isNull("category") ? "" : o.optString("category");
                it.qty = qty(o);
                out.add(it);
            }
        } catch (JSONException e) {
            throw new IOException(e);
        }
        return out;
    }

    static void setChecked(long userId, long itemId, boolean checked, String opId) throws IOException {
        String body;
        try {
            body = new JSONObject().put("checked", checked).toString();
        } catch (JSONException e) {
            throw new IOException(e);
        }
        request("PATCH", "/api/items/" + itemId, userId, body, opId);
    }

    private static String qty(JSONObject o) {
        String unit = o.isNull("unit") ? "" : o.optString("unit").trim();
        String num = "";
        if (!o.isNull("quantity")) {
            double q = o.optDouble("quantity", Double.NaN);
            if (!Double.isNaN(q)) {
                num = q == Math.rint(q) ? String.valueOf((long) q) : String.valueOf(q);
            }
        }
        if (num.isEmpty()) return unit;
        return unit.isEmpty() ? num : num + " " + unit;
    }

    private static String request(String method, String path, long userId, String body, String opId)
            throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + path).openConnection();
        try {
            c.setConnectTimeout(8000);
            c.setReadTimeout(10000);
            c.setUseCaches(false);
            c.setRequestProperty("Accept", "application/json");
            if (userId > 0) c.setRequestProperty("Cookie", "uid=" + userId);
            if (opId != null) c.setRequestProperty("X-Op-Id", opId);
            c.setRequestMethod(method); // ב-Android (מבוסס OkHttp) גם PATCH נתמך
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = c.getOutputStream()) {
                    out.write(bytes);
                }
            }
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) throw new HttpError(code);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                return new String(buf.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }
}
