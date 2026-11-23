# Nest

A monthly budget tracker with a house savings goal. Plain HTML, CSS and JavaScript in `www/`, wrapped as an Android app with Capacitor.

## Get the app

Every push to `main` builds a signed APK in GitHub Actions and publishes it under **Releases**. On your phone, open the latest release, download `nest.apk` and open it.

Updates install over the old version and keep your data, because every build is signed with the same key. CI reads it from the `NEST_KEYSTORE_B64` and `NEST_KEYSTORE_PASSWORD` repository secrets; the key itself stays out of git.

## Where data lives

Only on the phone, in the app's own storage. Use **Budget > Backup > Copy backup** now and then and keep the text somewhere safe.

## Work on it

```bash
npm run serve        # preview at http://localhost:5191
npx cap sync android # copy www/ into the Android project
```
