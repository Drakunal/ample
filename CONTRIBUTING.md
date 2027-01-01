# Contributing to Ample

Thanks for wanting to help. You don't need to write code: a clear bug report, or a note on what confused you, is just as useful.

## Reporting a bug or suggesting an idea

[Open an issue](https://github.com/Drakunal/ample/issues/new/choose) and pick the form that fits.

Issues are public, so **please don't share your real money details**. Hide amounts and names in screenshots, and never attach a backup file.

If you find a security problem, open an issue that says only that you found one, without the details, and I'll arrange a private way to talk.

## Changing the code

1. For anything bigger than a small fix, open an issue first so we can agree on it before you spend time.
2. Fork the repo and make a branch.
3. Preview your change in a browser:

   ```bash
   npm install
   npm run serve   # http://localhost:5191
   ```

4. Open a pull request that says what changed and why. For visual changes, add before and after screenshots in light and dark mode.
5. Check the results for **iOS CI**, **Android CI** and **Web CI** on your latest commit. The [platform checks guide](docs/platform-checks.md) explains how to reproduce failures locally.

Looking for something to do? The open items in [BACKLOG.md](BACKLOG.md) are a good start, especially the ones under "Polish".

## What to keep in mind

- **Private by design.** No accounts, ads, analytics or network calls.
- **No framework or build step.** The app is plain HTML, CSS and JavaScript in `www/`.
- **People's data comes first.** Older data and backups must still open after your change.
- **Escape anything a person typed** before putting it on the page.
- **Calm and plain.** Short, simple wording, and nothing on screen that doesn't need to be there.
- **Check both themes** at phone width, about 360 to 412 px.

## Trying it on a phone

You need Android Studio, or the Android SDK with Java 21. With a phone connected:

```bash
npx cap sync android
cd android
./gradlew installDebug
```

A debug build can't be installed over the released app, because the two are signed with different keys. Use an emulator or a spare phone. Uninstalling the released app deletes the data in it, so make a backup first.

By contributing, you agree that your work is shared under the [MIT License](LICENSE).
