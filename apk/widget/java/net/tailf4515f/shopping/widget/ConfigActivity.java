package net.tailf4515f.shopping.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.GridLayout;
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

import net.tailf4515f.shopping.R;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * #14 "של מי הרשימה בווידג'ט?": נפתח כשמוסיפים ווידג'ט, מלחיצה על "לא נבחר שם",
 * ומ"הגדרות ווידג'ט" בלחיצה ארוכה (אנדרואיד 12+). לכל ווידג'ט שם משלו.
 */
public class ConfigActivity extends Activity {
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private long selectedId = -1;
    private String selectedName = "";
    private TextView status, add;
    private GridLayout grid;
    private Switch qty;
    private final List<View> cards = new ArrayList<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Bundle extras = getIntent().getExtras();
        if (extras != null) {
            widgetId = extras.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }
        // יציאה בלי לבחור = הווידג'ט לא נוסף
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        setContentView(R.layout.shop_widget_config);
        status = findViewById(R.id.cfg_status);
        add = findViewById(R.id.cfg_add);
        grid = findViewById(R.id.cfg_users);
        qty = findViewById(R.id.cfg_qty);

        WidgetStore s = new WidgetStore(this, widgetId);
        qty.setChecked(s.showQty());
        if (s.hasUser()) { // שינוי הגדרות של ווידג'ט קיים
            selectedId = s.userId();
            selectedName = s.userName();
            add.setText(R.string.cfg_save);
        }
        findViewById(R.id.cfg_qty_row).setOnClickListener(v -> qty.toggle());
        status.setOnClickListener(v -> load());
        add.setOnClickListener(v -> save());
        load();
    }

    private void load() {
        status.setVisibility(View.VISIBLE);
        status.setText(R.string.cfg_loading);
        status.setClickable(false);
        new Thread(() -> {
            try {
                List<ShopApi.User> users = ShopApi.users();
                runOnUiThread(() -> show(users));
            } catch (IOException e) {
                runOnUiThread(() -> {
                    status.setText(R.string.cfg_error);
                    status.setClickable(true);
                });
            }
        }).start();
    }

    private void show(List<ShopApi.User> users) {
        if (isFinishing()) return;
        grid.removeAllViews();
        cards.clear();
        if (users.isEmpty()) {
            status.setText(R.string.cfg_empty);
            return;
        }
        status.setVisibility(View.GONE);
        boolean found = false;
        for (ShopApi.User u : users) {
            View card = card(u);
            card.setTag(u);
            cards.add(card);
            grid.addView(card);
            if (u.id == selectedId) found = true;
        }
        if (!found) selectedId = -1; // השם שהיה נמחק מהשרת
        updateSelection();
    }

    private View card(ShopApi.User u) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(8), dp(14), dp(8), dp(14));

        TextView letter = new TextView(this);
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(parse(u.color));
        letter.setBackground(circle);
        letter.setGravity(Gravity.CENTER);
        letter.setTextColor(Color.WHITE);
        letter.setTypeface(Typeface.DEFAULT_BOLD);
        letter.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        letter.setText(u.name.isEmpty() ? "?" : u.name.substring(0, u.name.offsetByCodePoints(0, 1)));
        card.addView(letter, new LinearLayout.LayoutParams(dp(44), dp(44)));

        TextView name = new TextView(this);
        name.setText(u.name);
        name.setTextColor(getColor(R.color.w_fg));
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        name.setGravity(Gravity.CENTER);
        name.setSingleLine(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(7);
        card.addView(name, lp);

        GridLayout.LayoutParams gp = new GridLayout.LayoutParams(
                GridLayout.spec(GridLayout.UNDEFINED, 1f), GridLayout.spec(GridLayout.UNDEFINED, 1f));
        gp.width = 0;
        gp.setMargins(dp(6), dp(6), dp(6), dp(6));
        card.setLayoutParams(gp);
        card.setOnClickListener(v -> {
            selectedId = u.id;
            selectedName = u.name;
            updateSelection();
        });
        return card;
    }

    private void updateSelection() {
        for (View card : cards) {
            ShopApi.User u = (ShopApi.User) card.getTag();
            card.setBackgroundResource(u.id == selectedId ? R.drawable.cfg_card_on : R.drawable.cfg_card);
        }
        boolean ok = selectedId > 0;
        add.setEnabled(ok);
        add.setAlpha(ok ? 1f : 0.5f);
    }

    private void save() {
        if (selectedId <= 0) return;
        WidgetStore s = new WidgetStore(this, widgetId);
        s.setUser(selectedId, selectedName, qty.isChecked());
        AppWidgetManager mgr = AppWidgetManager.getInstance(this);
        ShopWidget.render(this, mgr, widgetId);
        final android.content.Context app = getApplicationContext();
        final int id = widgetId;
        ShopWidget.EXEC.execute(() -> ShopWidget.refresh(app, id));
        SyncJob.schedulePeriodic(this);
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        finish();
    }

    private int parse(String color) {
        try {
            return Color.parseColor(color);
        } catch (IllegalArgumentException e) {
            return getColor(R.color.w_acc);
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
