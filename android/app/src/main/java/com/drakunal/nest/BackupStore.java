package com.drakunal.nest;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Keeps a copy of the app's data in private storage (written by the web layer on every save)
 * and copies it into Documents/Ample as dated backup files.
 *
 * Safety rules:
 *  - a copy with spends is never replaced by an empty one unless the app says so (restore, start over);
 *  - an unchanged copy is not written again, so history reaches further back;
 *  - the newest KEEP files are kept, plus the first backup of every month, forever.
 */
final class BackupStore {
    static final String STATE = "nest-state.json";
    static final String DIR = "Ample";
    static final String PREFIX = "Ample-backup-";
    static final int KEEP = 30;
    private static final String PREFS = "nest_backup";

    static final class NothingToBackUp extends IOException {
        NothingToBackUp() { super("Nothing to back up yet"); }
    }

    private BackupStore() {}

    /** Returns false (and writes nothing) if this would replace a copy that has spends with one that has none. */
    static synchronized boolean writeState(Context c, String json, boolean force) throws IOException {
        if (!force) {
            String old = readState(c);
            if (old != null && countEntries(old) > 0 && countEntries(json) == 0) return false;
        }
        File tmp = new File(c.getFilesDir(), STATE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        File dst = new File(c.getFilesDir(), STATE);
        if (!tmp.renameTo(dst)) throw new IOException("Could not save state");
        return true;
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

    private static int countEntries(String json) {
        try {
            JSONObject o = new JSONObject(json);
            JSONArray e = o.optJSONArray("entries");
            JSONArray g = o.optJSONArray("goals");
            return (e == null ? 0 : e.length()) + (g == null ? 0 : g.length());
        } catch (Exception ex) {
            return 0;
        }
    }

    /** Writes a dated backup. Returns the file name, or null if nothing changed since the last one. */
    static synchronized String backup(Context c, boolean evenIfUnchanged) throws IOException {
        String json = readState(c);
        if (json == null || json.isEmpty()) throw new NothingToBackUp();
        byte[] data = json.getBytes(StandardCharsets.UTF_8);
        String hash = sha256(data);
        SharedPreferences p = prefs(c);
        ContentResolver cr0 = c.getContentResolver();
        Uri files = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        // Only skip when the last backup file is really still there (it may have been deleted,
        // or these settings may have been carried over to a new phone).
        if (!evenIfUnchanged && hash.equals(p.getString("hash", "")) && fileExists(cr0, files, p.getString("file", null))) {
            p.edit().putLong("last", System.currentTimeMillis()).commit();
            return null;
        }
        String name = PREFIX + new SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(new Date()) + ".json";

        ContentResolver cr = c.getContentResolver();
        Uri collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOCUMENTS + "/" + DIR);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(collection, v);
        if (uri == null) throw new IOException("Could not create the backup file");
        try {
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new IOException("Could not open the backup file");
                out.write(data);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (cr.update(uri, done, null, null) != 1) throw new IOException("Could not finish the backup file");
        } catch (Exception e) {
            try { cr.delete(uri, null, null); } catch (Exception ignored) { }
            throw e instanceof IOException ? (IOException) e : new IOException(e.getMessage(), e);
        }
        prune(cr, collection);

        p.edit().putLong("last", System.currentTimeMillis()).putString("file", name).putString("hash", hash).commit();
        return name;
    }

    /** Keeps the newest KEEP backups and the first backup of every month. */
    private static void prune(ContentResolver cr, Uri collection) {
        String[] proj = { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME };
        String sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?";
        String[] args = { Environment.DIRECTORY_DOCUMENTS + "/" + DIR + "/", PREFIX + "%" };
        List<long[]> rows = new ArrayList<>();
        List<String> names = new ArrayList<>();
        try (Cursor cur = cr.query(collection, proj, sel, args, MediaStore.MediaColumns.DISPLAY_NAME + " DESC")) {
            if (cur == null) return;
            while (cur.moveToNext()) { rows.add(new long[] { cur.getLong(0) }); names.add(cur.getString(1)); }
        } catch (Exception ignored) {
            return;
        }
        // Oldest file of each month (names sort by date), walking from the oldest end.
        Set<String> keepMonthly = new HashSet<>();
        Set<String> seenMonths = new HashSet<>();
        for (int i = names.size() - 1; i >= 0; i--) {
            String n = names.get(i);
            if (n == null || n.length() < PREFIX.length() + 7) continue;
            String month = n.substring(PREFIX.length(), PREFIX.length() + 7);
            if (seenMonths.add(month)) keepMonthly.add(n);
        }
        for (int i = KEEP; i < rows.size(); i++) {
            if (keepMonthly.contains(names.get(i))) continue;
            try { cr.delete(ContentUris.withAppendedId(collection, rows.get(i)[0]), null, null); } catch (Exception ignored) { }
        }
    }

    private static boolean fileExists(ContentResolver cr, Uri collection, String name) {
        if (name == null) return false;
        String sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?";
        String[] args = { Environment.DIRECTORY_DOCUMENTS + "/" + DIR + "/", name };
        try (Cursor cur = cr.query(collection, new String[] { MediaStore.MediaColumns._ID }, sel, args, null)) {
            return cur != null && cur.getCount() > 0;
        } catch (Exception e) {
            return false;
        }
    }

    private static String sha256(byte[] data) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format(Locale.US, "%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(data.length);
        }
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static long lastBackup(Context c) { return prefs(c).getLong("last", 0); }
    static String lastFile(Context c) { return prefs(c).getString("file", null); }
}
