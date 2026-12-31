# iPhone recovery design

Ample should let someone add an expense without a network connection, quit, and recover the same purchase once. An interrupted save must leave the user with a clear next action. The iPhone target reuses the existing ledger and screens from [www](../www). Native code manages a private recovery file and user-initiated transfers through Files.

## Ownership

| Component | Responsibility |
| --- | --- |
| [AmpleBridgeViewController](App/App/AmpleBridgeViewController.swift) | Set the recovery requirement at document start, register the plugins and disable logging of bridge responses. Both scene entry points use this controller. |
| [AmpleFilesPlugin](App/App/AmpleFilesPlugin.swift) | Present the system picker, serialize requests and return the selected JSON or a cancellation or error. |
| [Shared app](../www/app.js) | Read the WebView ledger, migrate v1, normalize v2, resolve startup state, and manage forms, retry messages and Undo. |
| [NestBackupPlugin](App/App/NestBackupPlugin.swift) | Dispatch calls in order off the UI thread and return only a result or a generic error. |
| [AmpleStorage](../ios-support/AmpleStorage/Sources/AmpleStorage/AmpleStore.swift) | Check the JSON envelope, serialize reads and replacements across instances and atomically write the private file. |

The app links the local storage package directly. Capacitor manages its own generated Swift package independently, so iOS sync cannot discard the storage dependency. The Android sync script, Java plugins, release workflow and web hosting remain unchanged.

## Startup and save order

1. The iPhone controller marks the private copy as required independently of plugin discovery. While the check is pending, keep drafting available and pause changes. If the read fails, show **Retry phone check** and keep the automatic welcome tour out of the way. Never treat a failed plugin registration or malformed response as an empty installation.
2. Only `{}` means no file. A present file returns `{ json }`. The shared app validates and normalizes the plan. A usable phone copy wins if the local plan is unusable or the phone timestamp is newer. Compare at the existing edit timestamp. Startup, pause and resume cannot manufacture a newer edit.
3. A v2 phone document can acquire defaults or a different key order during normalization. If it represents the same normalized plan, an unchanged mirror uses the original bytes. The first different local commit discards that match. Swift still checks the current file for a conflict. A v1 migration may retain its timestamp when moving to v2.
4. A new iPhone edit receives the later of the current clock time and the preceding revision plus one millisecond. The revision starts at the selected plan’s timestamp, including when only the private file survived. Restoring an older state through Undo or reset still creates a newer revision. Transaction dates and forecast calculations continue to use their existing clocks.
5. On an expense save, commit to `nest.v1` first. A rejected local write leaves the form intact. A rejected mirror leaves the committed expense intact. **Retry phone copy** sends only the current acknowledged ledger after checking that local storage still matches. It never resubmits the expense.
6. The plugin resolves `{ written: true }` for a completed replacement or exact replay. `{ written: false }` protects a newer copy, a conflicting equal timestamp, a schema downgrade or an accidental emptying of a populated collection. Explicit destructive edits may clear data, but cannot override timestamp order. File and validation errors reject the call.

## Privacy and limits

The app keeps `nest-state.json` under the private Application Support directory for Ample. It requests complete data protection and excludes the recovery directory from device backup. This setting applies only to that directory. Deleting the app can remove both the file and the WebView ledger. Keep a separate manual backup before uninstalling. Signing, distribution and device-backup policy review are follow-up work.

A permanently unreadable file keeps edits paused. A conflicting equal timestamp keeps the existing file. Avoid replacing either implicitly. No server synchronization, account, scheduled export or Android folder is introduced.

## Files transfer

[Issue #24](https://github.com/Drakunal/ample/issues/24) adds a separate [AmpleFiles plugin](App/App/AmpleFilesPlugin.swift). UIKit presents a single document picker in copy mode. The [transfer helper](../ios-support/AmpleStorage/Sources/AmpleStorage/BackupFiles.swift) stages a protected export, reads a bounded local import off the UI thread and removes temporary copies. Provider URLs and filenames stay outside JavaScript. The user chooses the destination and controls any subsequent sync.

The marked iPhone app exports the acknowledged local bytes. Import and paste share detached v1/v2 validation, migration and review in `www/app.js`. A review holds one candidate and the exact local baseline. Confirmation waits for outstanding mirrors, reads the phone again and checks both copies before writing. A successful local write is the commit point. Only then does the app update the visible plan, offer Undo and request an intentional private replacement. The Swift store compares the expected file bytes under its write lock. An explicit null precondition requires an absent file. Ordinary callers omit the precondition.

A failed private replacement keeps the local commit. Ordinary retry cannot clear protected collections. An explicit replacement after a rejected retry checks both copies again. Undo uses the same safeguards with a fresh local revision. The incoming timestamp is for display only. The stored JSON shape and Android and web recovery protocols are unchanged.

## Expense entry and interruptions

On an iPhone SE with 16 categories, tapping the center of **0** after **4** and **8** could save ₹48. The sticky action covered that part of the keypad even though the key still had a valid accessibility frame. [Issue #26](https://github.com/Drakunal/ample/issues/26) covers this and interruptions during entry.

The native iPhone marker enables a separate scroll area for the category, date and note fields. The keypad and action occupy their own space in the form. The form can still scroll if the keyboard or a long error leaves too little room. Web and Android keep the existing layout through `display: contents` on the field wrapper. Only the visible iPhone budget dialog owns the toast so the expense Undo button remains in the accessibility tree.

Handle Add before navigating away from Plan. An open expense keeps its draft and focus. An active Files picker, file read, review, replacement or pasted backup takes priority over a deferred Add. Consume the request and give feedback. A budget edit alone can still defer one request. Native sheets do not create browser history entries, so a trailing history event after `#add` cannot close the sheet. None of these paths writes an expense. The existing save, mirror and Undo operations remain responsible for persistence.

## Home Screen Add spend

[Info.plist](App/App/Info.plist) declares one static [Home Screen action](https://developer.apple.com/documentation/uikit/add-home-screen-quick-actions). It carries no plan data. [SceneDelegate](App/App/SceneDelegate.swift) checks the bundle-specific type on both scene connection and an existing scene’s shortcut callback. It handles one delivery until that scene returns to the background. Unknown actions and a missing bridge return failure.

The scene loads its own bridge if necessary and sends the existing `nest://add` message through the Capacitor App plugin’s retained `appUrlOpen` event. Capacitor can deliver it when the page installs its listener. The action sets no launch URL, registers no external scheme and stores no request on disk.

The form takes a snapshot of the current plan. Opening it before recovery completes would leave a stale draft if a newer phone plan arrived. On iPhone the Add handler holds at most one request while the phone check runs. On success it checks the current screen again before opening the form. On failure it clears the request and leaves Retry visible. Manually entering a spend also consumes the pending request. Unsaved goal, loan and repayment forms keep their inputs. Ordinary app launches and the Android and browser entry points keep their existing behavior.

## Verification and rollback

Use the [build and test instructions](README.md), [platform tests](../tests/platform-storage.test.js), [iPhone ledger tests](../tests/iphone-copy.test.js) and [Swift tests](../ios-support/AmpleStorage/Tests/AmpleStorageTests). Verify fresh, corrupt and recovered starts. Cover rejected local saves, failed mirrors, cold starts after creating budget lines and goals, clock rollback, Undo and file-only recovery. Compare the packaged shared assets and exercise Android and browser upgrades.

For rollback, remove the new target and revert the iPhone-specific behavior and cache reference together. Preserve any test data before uninstalling. Existing Android and browser data need no schema rollback. Verify file protection and lock behavior on a physical iPhone before distribution.
