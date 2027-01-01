# Physical iPhone validation

Use this procedure for [issue #34](https://github.com/Drakunal/ample/issues/34). A signed launch, a file protection test and recovery during a real lock each need separate evidence. Keep the issue open until those checks pass on an approved phone.

## Prepare without a phone

Record the baseline and candidate commits. Run the [platform checks](../docs/platform-checks.md) and [unsigned iOS checks](release-readiness.md#run-the-checks-locally) on the same candidate. Confirm sync leaves the checkout clean. From the repository root, generate fictional test documents **outside the checkout**.

```sh
work="$(mktemp -d)"
node tests/iphone-fixtures.js "$work/fixtures"
```

The [generator](../tests/iphone-fixtures.js) creates Nest v1 and Ample v2 plans spanning December 2025 and January 2026, plus malformed, unsupported, oversized and excessively nested JSON. Use a private local Files folder and only fictional data. Keep test files out of Git and issue attachments.

`npm test` runs [offline recovery](../tests/phone-recovery.test.js), [iPhone reset](../tests/iphone-reset.test.js), [shared Start over](../tests/start-over.test.js) and [transfer](../tests/iphone-portability.test.js) regressions with simulated bridges. The tests count edits, compare both copies and check historical balances. Record Simulator, browser, emulator and physical results separately.

## Stop for approval before setup

1. Privately agree on the passcode-protected iPhone, account, team, unused iOS test identifier and permission to install. Get explicit consent before any account, pairing, Developer Mode, signing or device setting changes, including Web Inspector. Follow [Apple's device instructions](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices). If a prompt, existing app or destination is unexpected, stop. Never remove a personal installation.
2. Use disposable checkouts of both commits. Run `npm ci` and `npm run sync:ios` in each. In Xcode select the **App target → Build Settings → Debug** and set only the approved test bundle identifier and team. Check the resolved values before automatic signing. Keep Release, Capacitor, Android, the shared `com.drakunal.nest` identifier and CI unchanged. Keep all overrides local.
3. Select the intended phone explicitly and **build** Debug. Before installing, set `APP` to that checkout's built `Debug-iphoneos/App.app` path and run these checks locally. The output can identify the signer. Never publish it.

   ```sh
   codesign --verify --strict "$APP"
   plutil -extract CFBundleIdentifier raw "$APP/Info.plist"
   codesign --display --verbose=4 "$APP"
   codesign --display --entitlements - --xml "$APP"
   python3 ios/ci/verify_bundle.py "$APP"
   ```

4. Compare the actual bundle and signature identifiers, development identity, team and signed `com.apple.developer.team-identifier` with the approved values. Check [`application-identifier`](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles) against the approved App ID prefix and bundle ID. Missing or mismatched results block installation. Install the verified product through Xcode and launch from the Home Screen without a debugger. Repeat verification for every product used.

## D1 · Offline save and upgrade

Run two independent paths. Use a clean candidate installation for the first. For the second, install the baseline into a fresh test container, save there, then install the candidate **over it** using the same team and test ID. No uninstall or data reset between versions. Verify the old plan before making any new edits.

Start with known counts and balances. In airplane mode, add ₹480 under Other with the note Dinner. Background, force quit and launch again. Require one new row in Activity, one balance change, correct date and unchanged budget, goals and prior history. Edit the note, immediately Undo and cold launch again. The original entry must appear once. Check Plan for the absence of Android backup scheduling and folder controls.

**Check both copies.** At stable points after a new edit, use the following in an approved Debug Web Inspector session. This queues a read on the [native recovery queue](App/App/NestBackupPlugin.swift). Run it after the write has been submitted. A read failure or missing copy is never proof of equality.

```js
await (async () => {
  const key = 'nest.v1'
  const local = localStorage.getItem(key)
  const { json } = await Capacitor.Plugins.NestBackup.loadState()
  const count = raw => raw ? JSON.parse(raw).entries.length : null
  return {
    localRows: count(local), phoneRows: count(json),
    sameBytes: !!local && local === json,
    migrationCopy: localStorage.getItem(key + '.pre-goals') !== null,
    unreadableCopy: localStorage.getItem(key + '.unreadable') !== null
  }
})()
```

After a fresh save and successful mirror require equal bytes. On startup alone an older v2 file can retain its original key order or omit defaults. Compare [normalized contents and revisions](technical-design.md#startup-and-save-order) privately in that case. Never print a ledger in the console.

## D2 · Verify file protection on hardware

Open [Package.swift](../ios-support/AmpleStorage/Package.swift) separately in Xcode. Select **AmpleStorage** and the approved phone and run Product → Test. The App scheme has no test target. If the package requires a signed test host, obtain approval for a separate disposable host using the same package and test sources. Record blocked if discovery or signing fails.

Inspect [AmpleProtectionTests](../ios-support/AmpleStorage/Tests/AmpleStorageTests/AmpleProtectionTests.swift) individually. Require **two passes and zero skips**.

- `testBackupExclusionSurvivesAtomicReplacement` checks the recovery directory after creation and replacement. This flag says nothing about WebView or provider backups.
- `testCompleteFileProtectionForRecoveryAndStagedExports` checks complete protection on the recovery file and its parent after each write, and on the staged export and its parent. A Simulator control-file skip leaves this open.

## D3 · Lock while a recovery write is pending

Use a separate disposable Debug copy. Record only operation order and [protected data availability](https://developer.apple.com/documentation/uikit/uiapplication/isprotecteddataavailable). A screen lock or a [will-become-unavailable notification](https://developer.apple.com/documentation/uikit/uiapplication/protecteddatawillbecomeunavailablenotification) alone cannot establish overlap.

To make the interval observable, add `import UIKit` to the [plugin file](App/App/NestBackupPlugin.swift) and `private var armed = true` to the class. Insert this optional probe inside the **saveState** queue's `do` block, immediately before `let written`. It delays the first forced save on the serial queue for up to 20 seconds. It leaves the real storage call and result intact. Use no D4 fault in this run.

```swift
#if DEBUG
let watch = force && self.armed
let available = { DispatchQueue.main.sync { UIApplication.shared.isProtectedDataAvailable } }
if watch {
    self.armed = false
    print("pending", available())
    let deadline = DispatchTime.now() + .seconds(20)
    while available() && DispatchTime.now() < deadline {
        Thread.sleep(forTimeInterval: 0.1)
    }
    print("attempt", available())
}
defer { if watch { print("finished", available()) } }
#endif
```

With the test app unlocked and settled, make the expense the first forced save. Lock immediately after Add. Unlock, resume, and follow the [save contract](#d4--inject-one-failure-at-a-time) if needed. Recheck both copies and cold launch. Repeat from a newer known plan and preserve its prior records. Record debugger attachment and the delay. Require **pending true → attempt false** before completion and verify availability again after unlock. If the operation finished first, the app was suspended without an observation or the trace is incomplete, mark **inconclusive** and repeat. Verify normal timing separately with the unmodified build.

## D4 · Inject one failure at a time

Use clean, independent Debug runs. Remove the D3 probe. For the two native faults, add `private var armed = true` to the plugin class and use only the indicated line inside the corresponding serial queue's `do` block, guarded by `#if DEBUG` and `#endif`. Remove all instrumentation after each run. Keep it out of the shipping project and Release.

| Failure | Action | Required outcome |
| --- | --- | --- |
| D4a · Local write | While editing, use the [one-shot storage failure](README.md#test-on-an-isolated-iphone-simulator). Tap Add. | Both copies unchanged and draft intact. **Try again** once, then repeat D1's relaunch checks. |
| D4b · Private write | Immediately before `let written` in `saveState`, insert `if force && self.armed { self.armed = false; throw CocoaError(.fileWriteUnknown) }`. Make the expense the first forced save. | One local purchase, previous private copy. Stay in the app and use **Plan → Retry phone copy**. The acknowledged local revision stays unchanged. Never add again. |
| D4c · Private read | Before the file read in `loadState`, insert `if self.armed { self.armed = false; throw CocoaError(.fileReadUnknown) }`. Start with an older local fixture and a newer valid phone copy. | Changes pause. Drafting is possible. **Retry phone check** must recover the newer plan without submitting the draft. If the draft's baseline changed, review and reopen the form. |

For D4c, prepare the two revisions in the unmodified disposable app. Save a plan, keep its WebView bytes privately, save a second expense and verify both copies agree. Restore only the older `nest.v1` bytes in Web Inspector and terminate without another edit. Launch the instrumented build over this container. Verify the newer private file is still intact before retry. Do not use a missing file as a read failure.

## D5 · Files and compatibility

- Export a saved plan. Cancel each picker, then interrupt a transfer by terminating the test app with the picker open. Relaunch, check both ledgers and retry. Check user-owned files independently. Verify abandoned staged files in `tmp/AmpleExports` and temporary regular files in the app's `tmp/<bundle-id>-Inbox` are cleaned up. Record a real provider interruption separately if available.
- Choose each valid fixture, inspect the preview and Cancel. Both copies must remain unchanged. Repeat, choose **Replace**, then **Undo restore** before editing or quitting. The prior contents must return with a newer revision. Repeat Replace and cold launch without Undo.
- Try each invalid file, including after a valid preview. Require a clear error, no stale Replace action, no change to either copy and an intact source. The limits remain 8 MiB of UTF-8 and 64 levels including the root.
- In a disposable Android emulator and browser, restore the valid plans. Use Android **Back up now** and browser **Copy backup** to create real source documents. Import through iPhone Files, confirm, relaunch, export and restore into both platforms. Compare the normalized plans ignoring only the new top-level `savedAt`. Compare IDs **after** first migration, transaction dates, both months' totals, category and income history, paid bills, overrides, goal links and deposits, contributions, loans and repayments. Check the same calendar months on each platform.

## D6 · Interaction and accessibility

Repeat the [Home Screen checks](README.md#add-spend-from-the-home-screen) cold and twice over an existing draft. Require one form with the same amount, category, date and note. With VoiceOver and larger text, repeat in light and dark themes. Reach the note and keypad, dismiss the keyboard with Done and save. Check spoken labels, selection, D4a failure, retry, confirmation and Undo. Record clipping, missing focus or silent feedback separately. Automated layouts cannot verify speech.

## D7 · Migration, reset and privacy

Use two independent fresh containers. After the first empty phone check, confirm both ledgers are absent. In Web Inspector set `nest.v1` to the exact text of the generated `nest-v1.json` and `nest.v1.unreadable` to a separate invalid control such as `{`. Reload and verify v2 migration and the original revision before any edit. A Files import exercises a different path.

After migration, check that `nest.v1.pre-goals` exactly matches the v1 fixture. Tap **Start over** once. Both old keys and both active copies must remain unchanged. Use the second tap to confirm.

1. Immediately tap **Undo**, wait for both writes and relaunch. The WebView ledger and recovery file must agree on the migrated plan at a newer revision.
2. In the other container, complete **Start over** without Undo. Wait for both writes and relaunch. Both active copies must agree on a fresh plan. No prior records should return.
3. In each case check that `nest.v1.pre-goals` and `nest.v1.unreadable` are absent after reset and after relaunch. Undo restores only the plan. Record unrelated settings, independent exports and the clipboard separately. Start over leaves user-owned copies alone.
4. Repeat with a rejected local ledger write. Expect a visible failure and unchanged active and fallback copies. Retry after removing the fault. Block removal of one fallback key in a separate run. Expect a warning, a fresh active plan and removal of the other key. Clear the fault and confirm Start over again to retry cleanup.

These checks cover the values Ample can read. They cannot establish secure erasure from the underlying storage or its backups.

Compare the [privacy declarations](release-readiness.md#privacy-review) in the built app and both frameworks with behavior. Check bridge logging remains disabled. Search local diagnostics for a unique fictional note and observe connections during offline and connected use. Distinguish provider and OS traffic from Ample. Report unexpected exposure [privately](../CONTRIBUTING.md#reporting-a-bug-or-suggesting-an-idea).

## Record each run

Copy the table into a sanitized report. Include separate attempts for failures, repeats, each D4 fault and each transfer direction. Use **pass**, **fail**, **blocked**, **inconclusive** or **not run**. Keep the original result when repeating. Record missing evidence explicitly.

| Case | Commit and build | Environment, model, OS, Xcode | Expected | Observed | Verdict | Follow-up owner |
| --- | --- | --- | --- | --- | --- | --- |
| D3 | Pending | Physical iPhone pending | Lock overlaps pending save and latest plan survives | Awaiting approved run | Not run | Device tester |

Omit accounts, teams, device identifiers, signing material, paths, screenshots with identifiers, logs, result bundles, backups and financial details. On failure stop writes and preserve the fictional baseline privately. Return to the known-good checkout, discard only approved temporary changes and restore the owner's settings. Loss, duplication, exposure, skipped protection tests or unobserved lock overlap block sign-off. Distribution requires a separate maintainer decision.
