# Preparing Ample for iPhone testing

The [iPhone checks](../.github/workflows/ios.yml) build the shared app and test storage without an Apple account. A passing run establishes that the source builds and the expected resources reach the app. A physical iPhone still needs a separately signed build.

## Run the checks locally

Use a clean checkout on a Mac with the [iPhone prerequisites](README.md#run-locally), Python 3 and an available iOS Simulator runtime. Run from the repository root. CI uses Node 24 and a [macOS 26 runner](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-Readme.md#xcode).

```sh
npm ci
npm test
tools="$(mktemp -d)"
npm install --prefix "$tools" --ignore-scripts --no-audit --no-fund playwright@1.65.1
"$tools/node_modules/.bin/playwright" install webkit
PW="$tools/node_modules/playwright" node tests/iphone-spend-layout.cjs
bash ios/ci/check.sh
git diff --exit-code HEAD --
```

The [native script](ci/check.sh) runs the Swift package on macOS and a disposable iPhone Simulator. It selects an installed iOS runtime, creates a new Simulator and removes that instance when the script exits. It syncs iOS, uses the checked-in Swift package resolution and builds unsigned Debug for Simulator and Release for a generic iPhone. Use the [development setup](README.md#run-locally) to launch the app interactively.

The workflow runs on pull requests to main that touch the iPhone project, shared assets, dependencies, tests or the workflow itself. It also supports a manual run. It reads the repository without persisting checkout credentials. It has no publishing step and leaves the [Android release workflow](../.github/workflows/android.yml) independent.

| If a check fails | What to inspect |
| --- | --- |
| Shared tests or WebKit | Reproduce the failing test with the same viewport and fictional data. The WebKit check uses a simulated native bridge. |
| Swift storage | Compare host and Simulator results. Record any protection skip separately. The control file must report a protection class before the test can verify the app's files. |
| Sync or dependency resolution | Review changes to `Package.resolved`, the generated Swift package and the npm lockfile. Keep dependency updates explicit. |
| [Bundle verification](ci/verify_bundle.py) | Compare the built `public/` tree with `www/`, the App and Haptics plugin registrations, the bundle-relative Add spend shortcut and the app and SDK manifests. Fix the source or target membership and rebuild. |

## Privacy review

[BackupFiles.readCopy](../ios-support/AmpleStorage/Sources/AmpleStorage/BackupFiles.swift) uses `fstat` on the open file to check its type and enforce the 8 MiB limit. Apple includes this API in its [file timestamp category](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitype). The [Files picker](App/App/AmpleFilesPlugin.swift) imports a [temporary copy inside Ample's container](https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/DocumentPickerProgrammingGuide/AccessingDocuments/AccessingDocuments.html). The [app manifest](App/App/PrivacyInfo.xcprivacy) declares [C617.1](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons) for that access. Revisit the reason if an implementation starts reading provider files in place.

The app declaration records no tracking or collected data. Before distribution, compare the final archive's [privacy report](https://developer.apple.com/documentation/bundleresources/describing-data-use-in-privacy-manifests), dependency manifests and observed behavior with the owner's [App Privacy answers](https://developer.apple.com/app-store/app-privacy-details/). Review any new SDK, network request or diagnostic collection.

Confirm an accessible in-app policy link and a public policy URL with the owner under [App Review Guideline 5.1.1](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage). Cover the WebView ledger, private recovery file, clipboard and user-selected Files providers. Verify what Start over and Undo retain, including any legacy migration copy. An exported file can outlive the app.

## Device and distribution decisions

1. Agree on the signing owner and permanent [bundle ID](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/) before the first upload. The existing development identifier is `com.drakunal.nest`. Keep personal signing settings, profiles, credentials and device identifiers outside the repository.
2. Use an isolated signed installation with a fictional plan. Record the commit, iPhone model, iOS version and results. Run the storage tests on the phone. Check protection and backup exclusion after replacement, lock during a pending operation, unlock and confirm recovery without overwriting a newer plan.
3. Repeat the [offline save and retry checks](README.md#test-on-an-isolated-iphone-simulator) and [shortcut checks](README.md#add-spend-from-the-home-screen). Verify one saved entry after relaunch. Exercise Files export, cancellation, provider interruption, restore preview and Undo. Check larger text, keyboard dismissal and spoken VoiceOver on both success and failure.
4. Review the build number, privacy disclosures, support contact, beta audience and rollback plan with the maintainer before requesting a [TestFlight build](https://developer.apple.com/testflight/). Keep test plans, backups and signing material out of issue attachments.

## Rollback

If the automation fails, reproduce the failing step locally and revert the workflow changes independently of app data. If the manifest needs correction, hold distribution and rebuild with the reviewed declaration. These checks introduce no ledger migration or change to Android or browser storage.
