# Ample for iPhone

[Recovery design and compatibility](technical-design.md) · [Unsigned checks and release preparation](release-readiness.md)

[App Store draft and iPhone screenshots](app-store/README.md) · [Simulator accessibility findings](app-store/accessibility.md)

This is a development target for offline testing with synthetic data. It shares the screens and ledger format in `www/` with Android and the browser. No Apple team is configured. The project uses the existing Capacitor identifier `com.drakunal.nest` locally. Confirm the distribution identifier and signing owner before distributing a build.

## Run locally

Use [Capacitor 8 for iOS](https://capacitorjs.com/docs/v8/ios), Node 22 or later, [Xcode 26 or later](https://developer.apple.com/xcode/resources/) and an installed iPhone Simulator runtime. Run these commands from the repository root.

```sh
npm ci
npm test
swift test --package-path ios-support/AmpleStorage
npm run sync:ios
open ios/App/App.xcodeproj
```

Select the **App** scheme and an iPhone simulator. Let Swift Package Manager resolve the packages, then run. Use `npm run sync:ios` after changing `www/` or plugins. The existing `npm run sync` still targets Android. Keep generated files under `App/App/public` and generated Capacitor configuration out of Git.

For an unsigned build check with the simulator SDK, run the following from the repository root.

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

## Recovery behavior

- [AmpleBridgeViewController](App/App/AmpleBridgeViewController.swift) marks the phone copy as required before the page runs. It disables Capacitor logging to keep ledger contents out of bridge diagnostics. The [plugin](App/App/NestBackupPlugin.swift) exposes only `loadState` and `saveState`. It queues file operations off the UI thread.
- The [storage package](../ios-support/AmpleStorage) writes the existing JSON to `Library/Application Support/Ample/nest-state.json` with atomic replacement. It requests complete file protection and marks the recovery directory as excluded from device backups. This is a second copy inside the app. **Deleting the app can remove both copies.** Keep a separate backup before deleting or reinstalling an app with data.
- An absent file resolves to `{}`. An unreadable file rejects the read and pauses changes until the app can check it. A failed mirror does not undo a successful local expense. Retry the phone copy from Plan.
- Identical bytes are safe to replay. A stale save, a schema downgrade or a conflicting timestamp leaves the existing file intact. A v1-to-v2 migration may retain the same timestamp. Explicit Undo and reset can clear data with a newer save. The shared script owns migration, business rules and conflict messages.

## Read the privacy policy

Open **Plan → Privacy policy** on iPhone. The text is bundled with the app, works offline and explains local storage, recovery, backups and Start over. It is available with an empty plan and without the Files plugin.

Choose **Close** at the top or **Back to Plan** at the end. With a keyboard, press Escape while focused inside the policy. Focus returns to the link. A pending backup review stays in place. The [release checklist](release-readiness.md#privacy-review) covers publisher review and the public policy URL.

## Move a plan through Files

Use **Plan → Backup → Save to Files** to keep a copy of the last saved plan. The file contains plain JSON, including amounts and notes. Choose a private location. A Files provider may sync it, and deleting the app can remove the private recovery copy. The iPhone app does not schedule automatic exports.

1. Keep a separate copy of the current plan. On Android, choose a dated file from `Documents/Ample`. Older Nest files are also supported. Transfer it privately to a location accessible through Files.
2. Tap **Restore from Files**, choose one JSON file and review the counts. **Cancel** leaves the plan untouched. **Replace** replaces the entire plan. You can also paste text from **Copy backup** in a browser. Both inputs use the same review.
3. Check the plan. **Undo restore** is available until you edit the plan or close the app. A failed local save keeps the review available. If the private copy fails, retry the phone copy without importing again. If retry would erase records in the old copy, Ample asks before replacing it.
4. Reopen the app and check balances, goals and history. To return to Android or a browser, save to Files and select that JSON file in the other app’s **Plan → Backup**.

The iPhone importer accepts UTF-8 JSON up to 8 MiB, with a nesting limit of 64. The device also needs room for the saved plan. An invalid backup, unsupported version or a deposit that would change month stops the import. Keep the original file and check the phone’s date and time zone before retrying.

## Add spend from the Home Screen

Touch and hold the Ample icon, then choose **Add spend**. On a fresh install you can do this before the first ordinary launch. The shortcut opens a draft and waits for you to tap Add. If the phone copy cannot be read, use **Retry phone check**. After recovery, choose Add spend again.

The [shortcut tests](../tests/iphone-quick-action.test.js) exercise delivery through the simulated Capacitor listener. To check the actual iPhone menu, use a disposable installation with fictional data.

1. Install the app, return to the Home Screen and use the shortcut with Ample terminated. Check that the form uses the recovered categories. Cancel, then open the icon normally. The form should stay closed.
2. Leave Ample on Activity and return to the Home Screen. Use the shortcut, enter an amount and a note, then return to the Home Screen and use it again. Confirm that the draft is unchanged. Save once and relaunch. Check for one matching row in Activity.
3. Repeat during a budget edit and a backup review. Closing the budget preview should open one form. Cancelling the backup review should leave the form closed.
4. With a test installation whose recovery copy cannot be read, trigger the shortcut. Confirm **Retry phone check** is accessible. Restore the fixture and retry. Only a new shortcut should open a form.

## Check expense entry

On a compact iPhone, scroll the category and date area to reach the note when many categories are visible. **Done** dismisses the note keyboard and keeps the draft. Use the button below the keypad to save. After a failed save, **Cancel** offers **Keep editing** and **Discard**.

`npm test` covers repeated Add requests, backup review, picker cancellation, failed saves and budget editing. The [WebKit checks](../tests/iphone-spend-layout.cjs) also tap the keypad, check focus, reject a write, retry and undo it. They exercise the privacy link offline and check for requests, navigation or storage changes.

The same checks use a simulated iPhone bridge to resize text during a draft, switch the reserved side of the display, use the landscape keypad, scroll Activity filters and navigate the Goals tour by keyboard. The [Simulator report](app-store/accessibility.md) covers system text settings and actual display transitions. Run the WebKit checks from the repository root with a separate Playwright installation.

```sh
tools_dir="$(mktemp -d)"
npm install --prefix "$tools_dir" playwright
"$tools_dir/node_modules/.bin/playwright" install webkit
PW="$tools_dir/node_modules/playwright" node tests/iphone-spend-layout.cjs
```

For the native check, use an iPhone SE and a regular iPhone Simulator. With a plan containing at least 16 categories, enter **4**, **8** and tap the center of **0**. Verify ₹480 appears and nothing has been saved. Expand the categories, choose one near the end, set a date and type a note. Try both the keyboard and toolbar Done buttons. Reopen the note and save with the keyboard visible. Check for one entry after relaunch. Repeat with larger text. On a physical iPhone, verify VoiceOver announces the controls, selected category and date, failure, retry and Undo.

## Test on an isolated iPhone simulator

1. Open `ios-support/AmpleStorage/Package.swift` in Xcode, select an iPhone destination and run the tests. The backup exclusion check runs on Simulator. The protection test skips only when Simulator omits the protection class on an independent control file. Run it on a physical iPhone before release.
2. Run the app with an empty test installation. Skip onboarding. With no network connection, start a ₹480 **Other** expense and enter **Dinner**. To reject the next local write, use Safari Web Inspector on the debug simulator while the form is open.

   ```js
   const originalSetItem = Storage.prototype.setItem
   Storage.prototype.setItem = function (key, value) {
     if (key === 'nest.v1') {
       Storage.prototype.setItem = originalSetItem
       throw new DOMException('Test write failure', 'QuotaExceededError')
     }
     return originalSetItem.call(this, key, value)
   }
   ```

3. Tap Save. Confirm that the draft is intact. Retry once. Stop the app, relaunch it, then verify one Dinner row in Activity. Change the note, save, tap Undo and relaunch. The original expense must appear once.
4. Compare the synthetic ledger with the phone copy using `(await Capacitor.Plugins.NestBackup.loadState()).json === localStorage.getItem('nest.v1')`. Check that Plan has no Android dated backup controls.
5. In a disposable installation, preserve a copy of the synthetic file, make the test file unreadable and relaunch. Confirm that the app pauses writes and keeps the draft. Repair the file, tap **Retry phone check** and explicitly save. Check that recovery never replays the draft.
