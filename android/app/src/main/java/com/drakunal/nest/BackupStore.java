package com.drakunal.nest;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Keeps a copy of the app's data in private storage (written on every save from the web layer)
 * and copies it into Documents/Nest as dated backup files, keeping the newest KEEP of them.
 */
final class BackupStore {
    static final String STATE = "nest-state.json";
    static final String DIR = "Nest";
    static final String PREFIX = "Nest-backup-";
    static final int KEEP = 30;
    private static final String PREFS = "nest_backup";

    private BackupStore() {}

    static synchronized void writeState(Context c, String json) throws IOException {
        File tmp = new File(c.getFilesDir(), STATE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        File dst = new File(c.getFilesDir(), STATE);
        if (!tmp.renameTo(dst)) throw new IOException("Could not save state");
    }

    static synchronized String readState(Context c) throws IOException {
        File f = new File(c.getFilesDir(), STATE);
        if (!f.exists()) return null;
        byte[] b = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) {
            int off = 0;
            while (off < b.length) {
                int r = in.read(b, off, b.length - off);
                if (r < 0) break;
                off += r;
            }
        }
        return new String(b, StandardCharsets.UTF_8);
    }

    static synchronized String backup(Context c) throws IOException {
        String json = readState(c);
        if (json == null || json.isEmpty()) throw new IOException("Nothing to back up yet");
        byte[] data = json.getBytes(StandardCharsets.UTF_8);
        String name = PREFIX + new SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(new Date()) + ".json";

        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = c.getContentResolver();
            Uri collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOCUMENTS + "/" + DIR);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = cr.insert(collection, v);
            if (uri == null) throw new IOException("Could not create the backup file");
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new IOException("Could not open the backup file");
                out.write(data);
            } catch (IOException e) {
                cr.delete(uri, null, null);
                throw e;
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, done, null, null);
            prune(cr, collection);
        } else {
            File dir = new File(c.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS), DIR);
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("Could not create the backup folder");
            try (FileOutputStream out = new FileOutputStream(new File(dir, name))) {
                out.write(data);
            }
            File[] files = dir.listFiles((d, n) -> n.startsWith(PREFIX));
            if (files != null && files.length > KEEP) {
                Arrays.sort(files, (a, b) -> b.getName().compareTo(a.getName()));
                for (int i = KEEP; i < files.length; i++) //noinspection ResultOfMethodCallIgnored
                    files[i].delete();
            }
        }

        prefs(c).edit().putLong("last", System.currentTimeMillis()).putString("file", name).apply();
        return name;
    }

    private static void prune(ContentResolver cr, Uri collection) {
        String[] proj = { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME };
        String sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?";
        String[] args = { Environment.DIRECTORY_DOCUMENTS + "/" + DIR + "/", PREFIX + "%" };
        List<Long> ids = new ArrayList<>();
        try (Cursor cur = cr.query(collection, proj, sel, args, MediaStore.MediaColumns.DISPLAY_NAME + " DESC")) {
            if (cur == null) return;
            while (cur.moveToNext()) ids.add(cur.getLong(0));
        } catch (Exception ignored) {
            return;
        }
        for (int i = KEEP; i < ids.size(); i++) {
            try { cr.delete(ContentUris.withAppendedId(collection, ids.get(i)), null, null); } catch (Exception ignored) { }
        }
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static long lastBackup(Context c) { return prefs(c).getLong("last", 0); }
    static String lastFile(Context c) { return prefs(c).getString("file", null); }
}
