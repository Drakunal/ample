# Platform checks before merge

The [workflow](../.github/workflows/ci.yml) starts three independent jobs on every pull request to `main`, including documentation changes. A new push cancels older runs for the same PR. All three jobs use read-only repository permissions and run without release credentials. The [Android release workflow](../.github/workflows/android.yml) handles signing and publishing separately.

| Check | What it covers |
| --- | --- |
| **iOS CI** | Shared tests, four WebKit phone layouts, Swift storage on macOS and a disposable iPhone Simulator, unsigned Debug and Release builds, and verification of both app bundles. |
| **Android CI** | Shared tests for phone recovery, Android navigation and expense entry, a debug build and app unit tests. The [APK check](../tests/android-bundle.py) compares the packaged web files with the checkout and verifies plugin registration, the Add spend shortcut and the Quick Settings tile. |
| **Web CI** | The shared suite and a [browser test](../tests/web-smoke.cjs) using real browser storage in Chromium and WebKit. A rejected save must preserve the draft. Retry and reload must leave exactly one expense. The test also checks v1 migration, Start over and immediate Undo across reloads. |

The Android bridge tests simulate native calls. The APK check inspects the built files. Test changes to device interactions on a phone or emulator as well. The iOS protection test can skip when the Simulator cannot report a protection class. Check lock and unlock on a physical iPhone before distribution.

## Check Start over on Android

Use a disposable emulator and fictional data. Follow the [migration setup](../ios/device-validation.md#d7--migration-reset-and-privacy) in the Android WebView. Check that the first tap leaves both old keys intact. Confirm **Start over** and check the new plan in WebView storage and the private recovery file. The dated backup in Documents/Ample should still contain the pre-reset plan. Repeat with immediate Undo. Relaunch after each path and compare both active copies and both old keys.

Repeat each path with a force-stop just after the private write. The WebView may still have the earlier plan and old keys on disk. Confirm this precondition before counting a run as interrupted. After cold launch the two plans should agree, and the old keys should be absent. Repeat the cold launch to check persistence.

When the Android bridge and Web Crypto are available, Ample can retry an interrupted cleanup. It stores a temporary SHA-256 fingerprint in backup-excluded preferences. The saved plan and both old values must match the fingerprint before automatic removal. A clean launch retires it. An empty plan alone never triggers deletion. The [shared regressions](../tests/start-over.test.js) cover changed data, missing fingerprints, rejected writes and clock changes.

## Reproduce a failure

Use a clean checkout with Node 24. Run `npm ci` at the repository root, then `npm test` for the shared suite. Use the [iPhone instructions](../ios/release-readiness.md#run-the-checks-locally) on a Mac.

For Android use Java 21, Python 3 and Android SDK 36 with command-line tools. Put `apkanalyzer` on your path or set `ANDROID_HOME` to the SDK directory.

```sh
npm run sync
(cd android && ./gradlew --no-daemon :app:assembleDebug :app:testDebugUnitTest)
python3 tests/android-bundle.py
git diff --exit-code HEAD --
```

For the web check, install Playwright outside the project. Linux runners use `install --with-deps` for the browser libraries.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --ignore-scripts --no-audit --no-fund playwright@1.65.1
"$tools/node_modules/.bin/playwright" install chromium webkit
PW="$tools/node_modules/playwright" node tests/web-smoke.cjs
```

## Enable merge enforcement

The [ruleset file](../.github/rulesets/required-platform-checks.json) is a template. GitHub enforces it only after a repository administrator creates an active ruleset. It applies to `main` alone, requires a PR with an up-to-date branch and leaves the human approval count at zero. It grants no bypasses.

1. Confirm all three jobs have reported on the rollout PR. Update any other open PRs so their heads include the new workflow before trying to merge them.
2. Download the raw JSON. Under **Settings → Rules → Rulesets → New ruleset → Import a ruleset**, select the file. Keep the existing deletion and force-push rules in place. See [GitHub's import guide](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository#importing-a-ruleset).
3. Review the target, select **Active** and confirm **GitHub Actions** as the source for `iOS CI`, `Android CI` and `Web CI`. Create the ruleset. On the rollout PR, confirm all three appear as required with `gh pr checks <number> --required`.
4. Verify a pending or failing check blocks merging on a disposable PR. Correct the change and confirm a passing, up-to-date head becomes eligible. Close the test PR without merging.

Keep the three job names stable. Coordinate renames with the active repository rules. Avoid workflow-level path filters since [skipped workflows can leave required checks pending](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax). If a configuration error prevents a repair, disable only **Require platform checks on main**, correct the configuration, then re-enable and verify it.
