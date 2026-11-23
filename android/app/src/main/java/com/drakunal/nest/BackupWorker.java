package com.drakunal.nest;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Runs the scheduled backup. Failures are quiet; the next run tries again. */
public class BackupWorker extends Worker {
    public BackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            BackupStore.backup(getApplicationContext());
        } catch (Exception ignored) {
            // Nothing saved yet, or storage unavailable. Try again at the next slot.
        }
        return Result.success();
    }
}
