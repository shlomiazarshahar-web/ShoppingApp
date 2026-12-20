package net.tailf4515f.shopping.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/**
 * רענון ברקע לכל הווידג'טים, דרך JobScheduler של המערכת (בלי ספריות נוספות ב-APK):
 * - PERIODIC: בערך כל 30 דקות, גם בלי קליטה (כדי שיופיע "אין חיבור").
 * - SOON: 5 שניות אחרי סימון, או דקה אחרי פתיחת האפליקציה. מחכה לקליטה,
 *   ולכן הוא גם מה ששולח סימונים שנשמרו בלי קליטה ברגע שהיא חוזרת.
 * לא נשמר אחרי הפעלה מחדש: אחרי boot המערכת קוראת ל-onUpdate, שמתזמן שוב.
 */
public class SyncJob extends JobService {
    static final int PERIODIC = 14001;
    static final int SOON = 14002;

    static void schedulePeriodic(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null || js.getPendingJob(PERIODIC) != null) return;
        js.schedule(new JobInfo.Builder(PERIODIC, new ComponentName(c, SyncJob.class))
                .setPeriodic(30 * 60 * 1000L)
                .build());
    }

    static void scheduleSoon(Context c, long delayMs) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        // אותו מזהה מחליף את הקודם, כך שלחיצה נוספת דוחה את הרענון
        js.schedule(new JobInfo.Builder(SOON, new ComponentName(c, SyncJob.class))
                .setMinimumLatency(delayMs)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .build());
    }

    static void cancelAll(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        js.cancel(PERIODIC);
        js.cancel(SOON);
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        final Context app = getApplicationContext();
        ShopWidget.EXEC.execute(() -> {
            boolean left = false;
            for (int id : ShopWidget.allIds(app)) {
                ShopWidget.refresh(app, id);
                if (new WidgetStore(app, id).pendingCount() > 0) left = true;
            }
            // סימונים שעדיין לא עברו (למשל השרת לא זמין): המערכת תנסה שוב עם המתנה הולכת וגדלה
            jobFinished(params, left && params.getJobId() == SOON);
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return params.getJobId() == SOON;
    }
}
