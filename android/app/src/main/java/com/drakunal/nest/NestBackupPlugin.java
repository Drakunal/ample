package com.drakunal.nest;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Bridge for the web layer: mirror the data, back up on demand, report status. */
@CapacitorPlugin(name = "NestBackup")
public class NestBackupPlugin extends Plugin {

    @Override
    public void load() {
        try { BackupScheduler.ensureScheduled(getContext()); } catch (Exception ignored) { }
    }

    @PluginMethod
    public void saveState(PluginCall call) {
        String json = call.getString("json");
        if (json == null) { call.reject("Missing data"); return; }
        try {
            BackupStore.writeState(getContext(), json);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not save", e);
        }
    }

    @PluginMethod
    public void backupNow(PluginCall call) {
        String json = call.getString("json");
        getBridge().execute(() -> {
            try {
                if (json != null) BackupStore.writeState(getContext(), json);
                String name = BackupStore.backup(getContext());
                JSObject r = new JSObject();
                r.put("file", name);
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
