package net.tailf4515f.shopping.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StrikethroughSpan;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import net.tailf4515f.shopping.R;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** שורות הרשימה הגוללת של הווידג'ט. */
public class ListService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(),
                intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID),
                intent.getIntExtra(ShopWidget.EXTRA_MODE, ShopWidget.MODE_WIDE));
    }

    private static final class Row {
        WidgetStore.Item item;          // null = כותרת קטגוריה
        WidgetStore.Category category;
        boolean checked, first;
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context c;
        private final int id, mode;
        private final List<Row> rows = new ArrayList<>();
        private boolean showQty;

        Factory(Context c, int id, int mode) {
            this.c = c;
            this.id = id;
            this.mode = mode;
        }

        @Override public void onCreate() { }

        @Override
        public void onDataSetChanged() {
            WidgetStore s = new WidgetStore(c, id);
            List<WidgetStore.Category> cats = s.categories();
            Map<String, WidgetStore.Category> byKey = new HashMap<>();
            for (WidgetStore.Category cat : cats) byKey.put(cat.key, cat);
            WidgetStore.Category other = byKey.get("other");
            showQty = s.showQty();
            Map<Long, Boolean> local = s.local();

            rows.clear();
            WidgetStore.Category last = null;
            for (WidgetStore.Item it : WidgetStore.sorted(s.items(), cats)) {
                WidgetStore.Category cat = byKey.containsKey(it.category) ? byKey.get(it.category) : other;
                if (mode == ShopWidget.MODE_TALL && cat != null && cat != last) {
                    Row h = new Row();
                    h.category = cat;
                    rows.add(h);
                }
                Row r = new Row();
                r.item = it;
                r.category = cat;
                r.checked = Boolean.TRUE.equals(local.get(it.id));
                // קו מפריד מעל כל שורה, חוץ מהראשונה ומזו שמתחת לכותרת קטגוריה
                r.first = rows.isEmpty() || rows.get(rows.size() - 1).item == null;
                rows.add(r);
                last = cat;
            }
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position >= rows.size()) return null;
            Row r = rows.get(position);
            int color = r.category != null ? r.category.color : Color.GRAY;
            if (r.item == null) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.shop_widget_group);
                v.setTextViewText(R.id.group_name, r.category.name);
                v.setInt(R.id.group_dot, "setColorFilter", color);
                return v;
            }
            boolean compact = mode == ShopWidget.MODE_COMPACT;
            RemoteViews v = new RemoteViews(c.getPackageName(),
                    compact ? R.layout.shop_widget_row_small : R.layout.shop_widget_row);
            v.setViewVisibility(R.id.row_div, r.first ? View.GONE : View.VISIBLE);
            v.setImageViewResource(R.id.row_check, r.checked ? R.drawable.w_check_on : R.drawable.w_check_off);
            if (r.checked) {
                SpannableString name = new SpannableString(r.item.name);
                name.setSpan(new StrikethroughSpan(), 0, name.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                v.setTextViewText(R.id.row_name_done, name);
                v.setViewVisibility(R.id.row_name_done, View.VISIBLE);
                v.setViewVisibility(R.id.row_name, View.GONE);
            } else {
                v.setTextViewText(R.id.row_name, r.item.name);
                v.setViewVisibility(R.id.row_name, View.VISIBLE);
                v.setViewVisibility(R.id.row_name_done, View.GONE);
            }
            if (!compact) {
                boolean qty = showQty && r.item.qty != null && !r.item.qty.isEmpty();
                v.setViewVisibility(R.id.row_qty, qty ? View.VISIBLE : View.GONE);
                if (qty) v.setTextViewText(R.id.row_qty, r.item.qty);
                boolean dot = mode == ShopWidget.MODE_WIDE;
                v.setViewVisibility(R.id.row_dot, dot ? View.VISIBLE : View.GONE);
                if (dot) v.setInt(R.id.row_dot, "setColorFilter", color);
            }
            v.setOnClickFillInIntent(R.id.row, new Intent().putExtra(ShopWidget.EXTRA_ITEM, r.item.id));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }

        @Override public int getViewTypeCount() { return 3; }

        @Override
        public long getItemId(int position) {
            if (position >= rows.size()) return position;
            Row r = rows.get(position);
            // כותרות במספרים שליליים כדי לא להתנגש במזהי פריטים
            return r.item != null ? r.item.id : -1 - (r.category.key.hashCode() & 0xffff);
        }

        @Override public boolean hasStableIds() { return true; }
    }
}
