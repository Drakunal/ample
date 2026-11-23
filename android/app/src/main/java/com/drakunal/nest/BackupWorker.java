package com.drakunal.nest;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Runs the scheduled backup. Storage errors are retried; having nothing to back up is not an error. */
public class BackupWorker extends Worker {
    public BackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            BackupStore.backup(getApplicationContext(), false);
            return Result.success();
        } catch (BackupStore.NothingToBackUp e) {
            return Result.success();
        } catch (Exception e) {
            return getRunAttemptCount() < 3 ? Result.retry() : Result.success();
        }
    }
}
