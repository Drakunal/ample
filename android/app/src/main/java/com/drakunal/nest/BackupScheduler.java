package com.drakunal.nest;

import android.content.Context;

import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.util.Calendar;
import java.util.concurrent.TimeUnit;

/** Backs up every 12 hours, lined up with 3 am and 3 pm local time. Android may shift it a little to save battery. */
final class BackupScheduler {
    private static final String WORK = "nest-auto-backup-12h";

    private BackupScheduler() {}

    static void ensureScheduled(Context c) {
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(BackupWorker.class, 12, TimeUnit.HOURS)
                .setInitialDelay(millisToNextSlot(), TimeUnit.MILLISECONDS)
                .build();
        WorkManager.getInstance(c.getApplicationContext())
                .enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    static long nextSlot() {
        Calendar now = Calendar.getInstance();
        Calendar t = (Calendar) now.clone();
        t.set(Calendar.MINUTE, 0);
        t.set(Calendar.SECOND, 0);
        t.set(Calendar.MILLISECOND, 0);
        int[] hours = { 3, 15, 27 };
        for (int h : hours) {
            Calendar c = (Calendar) t.clone();
            c.set(Calendar.HOUR_OF_DAY, 0);
            c.add(Calendar.HOUR_OF_DAY, h);
            if (c.getTimeInMillis() > now.getTimeInMillis() + 60_000) return c.getTimeInMillis();
        }
        return now.getTimeInMillis() + TimeUnit.HOURS.toMillis(12);
    }

    private static long millisToNextSlot() {
        return Math.max(nextSlot() - System.currentTimeMillis(), 0);
    }
}
