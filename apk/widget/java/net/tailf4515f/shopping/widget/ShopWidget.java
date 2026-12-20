package net.tailf4515f.shopping.widget;

import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.ArrayMap;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import net.tailf4515f.shopping.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * #14 ווידג'ט רשימת קניות. מציג את מה שעוד לא נקנה אצל השם שנבחר לו,
 * סימון "נקנה" מהווידג'ט, ורענון: בלחיצה, אחרי סימון, כשפותחים את האפליקציה ובערך כל 30 דקות.
 */
public class ShopWidget extends AppWidgetProvider {
    static final String ACTION_TOGGLE = "net.tailf4515f.shopping.widget.TOGGLE";
    static final String ACTION_REFRESH = "net.tailf4515f.shopping.widget.REFRESH";
    static final String EXTRA_ITEM = "item";
    static final String EXTRA_MODE = "mode";
    static final String ADD_URL = ShopApi.BASE + "/?action=add"; // כמו קיצור הדרך "הוסף פריט" (#8)

    static final int MODE_COMPACT = 0; // רוחב 2: בלי שם, כמויות ונקודות
    static final int MODE_WIDE = 1;    // 4x2: רשימה שטוחה עם נקודת קטגוריה
    static final int MODE_TALL = 2;    // גובה 3 ומעלה: כותרות קטגוריה ו"עודכן"

    /** כל הרשת והכתיבות ברקע עוברות בתור אחד, כך שסימון ורענון לא מתנגשים. */
    static final ExecutorService EXEC = Executors.newSingleThreadExecutor();

    @Override
    public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(c, mgr, id);
        SyncJob.schedulePeriodic(c);
        runAsync(c, ids);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager mgr, int id, Bundle options) {
        render(c, mgr, id); // לפני אנדרואיד 12 הגודל נבחר כאן
    }

    @Override
    public void onDeleted(Context c, int[] ids) {
        for (int id : ids) WidgetStore.delete(c, id);
    }

    @Override
    public void onDisabled(Context c) {
        SyncJob.cancelAll(c);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        super.onReceive(c, intent);
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return;
        if (ACTION_TOGGLE.equals(intent.getAction())) {
            long item = intent.getLongExtra(EXTRA_ITEM, -1);
            if (item < 0) return;
            // קודם התצוגה (עיגול מלא ושם מחוק), אחר כך השליחה
            new WidgetStore(c, id).toggle(item);
            render(c, AppWidgetManager.getInstance(c), id);
            final Context app = c.getApplicationContext();
            final PendingResult result = goAsync();
            EXEC.execute(() -> {
                try {
                    if (!flush(app, id)) {
                        new WidgetStore(app, id).setOffline(true);
                        render(app, AppWidgetManager.getInstance(app), id);
                    }
                } finally {
                    result.finish();
                }
            });
            // הרענון שמוריד את הפריט. לחיצה נוספת לפניו מבטלת ודוחה אותו שוב
            SyncJob.scheduleSoon(c, 5000);
        } else if (ACTION_REFRESH.equals(intent.getAction())) {
            runAsync(c, new int[]{id});
        }
    }

    private void runAsync(Context c, int[] ids) {
        final Context app = c.getApplicationContext();
        final PendingResult result = goAsync();
        EXEC.execute(() -> {
            try {
                for (int id : ids) refresh(app, id);
            } finally {
                result.finish();
            }
        });
    }

    /** נקרא מ-LauncherActivity בכל פתיחה של האפליקציה: רענון עכשיו ועוד אחד בעוד דקה. */
    public static void onAppOpened(Activity activity) {
        try {
            final Context app = activity.getApplicationContext();
            final int[] ids = allIds(app);
            if (ids.length == 0) return;
            EXEC.execute(() -> {
                for (int id : ids) refresh(app, id);
            });
            SyncJob.scheduleSoon(app, 60_000);
        } catch (RuntimeException ignored) {
            // הווידג'ט לא יפיל את פתיחת האפליקציה
        }
    }

    static int[] allIds(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, ShopWidget.class));
    }

    // ---------- סנכרון (רק מתוך EXEC) ----------

    /** שולח את הסימונים שבתור. false = אין חיבור, נשארו בתור. */
    static boolean flush(Context c, int id) {
        WidgetStore s = new WidgetStore(c, id);
        if (!s.hasUser()) return true;
        JSONArray q = s.pendingArray();
        for (int i = 0; i < q.length(); i++) {
            JSONObject op = q.optJSONObject(i);
            if (op == null) continue;
            String opId = op.optString("op");
            try {
                ShopApi.setChecked(s.userId(), op.optLong("item"), op.optBoolean("checked"), opId);
                s.removePending(opId);
            } catch (ShopApi.HttpError e) {
                if (e.code == 401) { // השם נמחק מהשרת
                    s.clearUser();
                    return true;
                }
                if (e.code >= 500) return false;
                s.removePending(opId); // 404: הפריט נמחק בינתיים באפליקציה
            } catch (IOException e) {
                return false;
            }
        }
        return true;
    }

    static void refresh(Context c, int id) {
        WidgetStore s = new WidgetStore(c, id);
        if (s.hasUser()) {
            try {
                if (!flush(c, id)) throw new IOException("offline");
                if (s.hasUser()) {
                    try {
                        s.saveCategories(ShopApi.categoriesJson());
                    } catch (ShopApi.HttpError ignored) {
                        // נשארים עם הקטגוריות השמורות
                    }
                    s.saveList(ShopApi.openItems(s.userId()), System.currentTimeMillis());
                }
            } catch (ShopApi.HttpError e) {
                if (e.code == 401) s.clearUser();
                else s.setOffline(true);
            } catch (IOException e) {
                s.setOffline(true);
            }
        }
        render(c, AppWidgetManager.getInstance(c), id);
    }

    // ---------- תצוגה ----------

    static void render(Context c, AppWidgetManager mgr, int id) {
        WidgetStore s = new WidgetStore(c, id);
        RemoteViews views;
        if (!s.hasUser()) {
            views = noName(c, id);
        } else if (Build.VERSION.SDK_INT >= 31) {
            // אנדרואיד 12+: המערכת בוחרת לבד את הפריסה לפי הגודל, גם בזמן מתיחה
            Map<SizeF, RemoteViews> sizes = new ArrayMap<>();
            sizes.put(new SizeF(100f, 90f), build(c, id, s, MODE_COMPACT));
            sizes.put(new SizeF(180f, 90f), build(c, id, s, MODE_WIDE));
            sizes.put(new SizeF(180f, 250f), build(c, id, s, MODE_TALL));
            views = new RemoteViews(sizes);
        } else {
            views = build(c, id, s, modeFor(mgr.getAppWidgetOptions(id)));
        }
        mgr.updateAppWidget(id, views);
        mgr.notifyAppWidgetViewDataChanged(id, R.id.list);
    }

    private static int modeFor(Bundle o) {
        int w = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int h = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (w == 0) return MODE_WIDE;
        if (w < 180) return MODE_COMPACT;
        return h >= 250 ? MODE_TALL : MODE_WIDE;
    }

    private static RemoteViews build(Context c, int id, WidgetStore s, int mode) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.shop_widget);
        int open = 0;
        for (WidgetStore.Item it : s.items()) if (!s.isChecked(it.id)) open++;
        if (mode == MODE_COMPACT) {
            v.setTextViewText(R.id.title, c.getString(R.string.w_title_small));
            v.setTextViewTextSize(R.id.title, TypedValue.COMPLEX_UNIT_SP, 14);
            v.setTextViewText(R.id.sub, c.getString(R.string.w_count, open));
        } else {
            v.setTextViewText(R.id.sub, c.getString(R.string.w_name_count, s.userName(), open));
        }
        v.setOnClickPendingIntent(R.id.header, openApp(c, null, 1));
        v.setOnClickPendingIntent(R.id.btn_refresh, broadcast(c, ACTION_REFRESH, id));
        v.setOnClickPendingIntent(R.id.btn_add, openApp(c, ADD_URL, 2));
        v.setOnClickPendingIntent(R.id.empty_add, openApp(c, ADD_URL, 2));

        Intent svc = new Intent(c, ListService.class)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .putExtra(EXTRA_MODE, mode);
        svc.setData(Uri.parse("shopwidget://list/" + id + "/" + mode)); // פקטורי נפרד לכל ווידג'ט וגודל
        v.setRemoteAdapter(R.id.list, svc);
        v.setEmptyView(R.id.list, R.id.empty);
        v.setPendingIntentTemplate(R.id.list, toggleTemplate(c, id));

        boolean loaded = s.loadedAt() > 0;
        v.setViewVisibility(R.id.empty_ok, loaded ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.empty_add, loaded ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.empty_title, c.getString(loaded ? R.string.w_all_bought
                : s.offline() ? R.string.w_offline_never : R.string.w_loading));

        int pending = s.pendingCount();
        if (s.offline()) {
            v.setViewVisibility(R.id.footer, View.VISIBLE);
            v.setViewVisibility(R.id.foot_icon, View.VISIBLE);
            v.setViewVisibility(R.id.foot_text, View.GONE);
            v.setViewVisibility(R.id.foot_warn, View.VISIBLE);
            v.setTextViewText(R.id.foot_warn, loaded
                    ? c.getString(R.string.w_offline, hhmm(s.loadedAt()))
                    : c.getString(R.string.w_offline_never));
            v.setTextViewText(R.id.foot_pending, pending > 0 ? c.getString(R.string.w_pending, pending) : "");
        } else if (mode == MODE_TALL && loaded) {
            v.setViewVisibility(R.id.footer, View.VISIBLE);
            v.setViewVisibility(R.id.foot_icon, View.GONE);
            v.setViewVisibility(R.id.foot_text, View.VISIBLE);
            v.setViewVisibility(R.id.foot_warn, View.GONE);
            v.setTextViewText(R.id.foot_text, c.getString(R.string.w_updated, hhmm(s.loadedAt())));
            v.setTextViewText(R.id.foot_pending, "");
        } else {
            v.setViewVisibility(R.id.footer, View.GONE);
        }
        return v;
    }

    private static RemoteViews noName(Context c, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.shop_widget_noname);
        Intent i = new Intent(c, ConfigActivity.class)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        i.setData(Uri.parse("shopwidget://config/" + id));
        v.setOnClickPendingIntent(android.R.id.background,
                PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }

    private static PendingIntent openApp(Context c, String url, int code) {
        Intent i = new Intent(Intent.ACTION_MAIN);
        i.setClassName(c.getPackageName(), "net.tailf4515f.shopping.LauncherActivity");
        if (url != null) i.setData(Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent broadcast(Context c, String action, int id) {
        Intent i = new Intent(c, ShopWidget.class).setAction(action)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        i.setData(Uri.parse("shopwidget://" + action + "/" + id));
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent toggleTemplate(Context c, int id) {
        Intent i = new Intent(c, ShopWidget.class).setAction(ACTION_TOGGLE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        i.setData(Uri.parse("shopwidget://toggle/" + id));
        // תבנית לשורות הרשימה: כל שורה משלימה את מזהה הפריט, ולכן חייבת להיות mutable
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getBroadcast(c, id, i, flags);
    }

    static String hhmm(long time) {
        return new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(time));
    }
}
