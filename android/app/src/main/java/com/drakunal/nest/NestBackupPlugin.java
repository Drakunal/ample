package com.drakunal.nest;

import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Bridge for the web layer: mirror the data, read it back, back up on demand, report status. */
@CapacitorPlugin(name = "NestBackup")
public class NestBackupPlugin extends Plugin {
    private static final String RESET_CLEANUP = "resetCleanup";

    @Override
    public void load() {
        try { BackupScheduler.ensureScheduled(getContext()); } catch (Exception ignored) { }
    }

    @PluginMethod
    public void saveState(PluginCall call) {
        String json = call.getString("json");
        if (json == null) { call.reject("Missing data"); return; }
        try {
            boolean force = call.getBoolean("force", false);
            String fingerprint = call.getString(RESET_CLEANUP);
            SharedPreferences prefs = BackupStore.prefs(getContext());
            // WebView can lose its final batch on force-stop. Keep only a digest in
            // backup-excluded preferences, never in the plan or a dated export.
            boolean reset = force && fingerprint != null && fingerprint.matches("[0-9a-f]{64}");
            if (reset) prefs.edit().putString(RESET_CLEANUP, fingerprint).commit();
            boolean written = BackupStore.writeState(getContext(), json, force);
            String ack = call.getString("ackCleanup");
            if (written && !reset && ack != null && ack.equals(prefs.getString(RESET_CLEANUP, null))) {
                prefs.edit().remove(RESET_CLEANUP).apply();
            }
            JSObject r = new JSObject();
            r.put("written", written);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not save", e);
        }
    }

    @PluginMethod
    public void loadState(PluginCall call) {
        try {
            JSObject r = new JSObject();
            String json = BackupStore.readState(getContext());
            if (json != null) {
                r.put("json", json);
                String pending = BackupStore.prefs(getContext()).getString(RESET_CLEANUP, null);
                if (pending != null) r.put(RESET_CLEANUP, pending);
            }
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not read", e);
        }
    }

    @PluginMethod
    public void backupNow(PluginCall call) {
        String json = call.getString("json");
        boolean force = call.getBoolean("force", false);
        getBridge().execute(() -> {
            try {
                if (json != null) BackupStore.writeState(getContext(), json, force);
                String name = BackupStore.backup(getContext(), force);
                JSObject r = new JSObject();
                r.put("file", name);
                r.put("skipped", name == null);
                r.put("folder", "Documents/" + BackupStore.DIR);
                r.put("last", BackupStore.lastBackup(getContext()));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Backup failed" : e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("last", BackupStore.lastBackup(getContext()));
        r.put("file", BackupStore.lastFile(getContext()));
        r.put("folder", "Documents/" + BackupStore.DIR);
        r.put("next", BackupScheduler.nextSlot());
        call.resolve(r);
    }
}
