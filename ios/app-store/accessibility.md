# iPhone accessibility checks

**Release assessment — further testing required.** Both automated audits reported findings. No [App Store accessibility label](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels) is proposed on the strength of these results.

## Test conditions

The unsigned Debug app from `4c2bdd4` ran in portrait on two fresh iPhone SE (3rd generation) Simulators with Xcode 27.3 and iOS 27.3. Both used the fictional `ample` plan from [the test fixtures](../../tests/iphone-fixtures.js). One used light appearance with Large system text, the other dark appearance with XXXL text. A separate navigation check used dark appearance, Large text and Reduce Motion.

XCUITest ran `performAccessibilityAudit(for: .all)` on the initial visible content of each screen. Every issue was retained. Both runs completed the journey with zero unexpected test failures. Each audit **failed with the same 54 findings**. Repeated observations across screens and appearances can refer to the same underlying problem.

| Screen | Small regions | Potentially inaccessible text |
| --- | ---: | ---: |
| Home | 11 | 0 |
| Activity | 1 | 0 |
| Insights | 4 | 0 |
| Goals introduction | 1 | 1 |
| Goals | 26 | 0 |
| Plan | 6 | 0 |
| Privacy policy | 2 | 0 |
| Add spend | 2 | 0 |
| **Per run** | **53** | **1** |

## What needs attention

1. **Larger Text.** The privacy introduction measured 296 × 95 points at Large and XXXL, including a repeat in dark mode at Large. The Home month heading stayed at 114 × 35 points. These measurements do not demonstrate text scaling. Check the WebView typography, then compare line wrapping, scrolling and action visibility at the largest accessibility sizes. Verify the same content with the same theme before declaring support.
2. **First Goals visit.** The tour triggered a possible text accessibility failure without an element identifier. The title, body, Skip and Next appeared in the accessibility tree. On a fresh install, check spoken reading order, whether background controls are reachable during the tour and where focus lands on dismissal.
3. **Hit regions.** The 53 small regions comprised 52 static text nodes and one image. Some were children of controls, including Privacy policy and Other day. Check the enclosing controls and edge taps before resizing them. The 89 × 18 point link text alone does not describe its tappable area. The previous phase's edge-tap check passed on the SE. Prioritise the 26 observations on Goals.
4. **Additional display check.** On the iPhone Duo outer display, the status area obscured part of the top-right content, including the Home month control. This recurred without status overrides. Both temporary Duo instances reported a system data migration error during boot. Treat this as a provisional layout finding, repeat on a healthy runtime and check both displays before preparing Duo assets.

## What worked

- Navigate Home → Activity → Insights → Goals → Plan. Dismiss the Goals tour on first visit. Open Privacy policy, confirm heading focus, then close it and confirm focus returns to the link.
- Open Add spend. Cancel, Decimal point and Delete digit were present and tappable. Cancelling returned to Home. Both local ledgers were unchanged after relaunch.
- With Reduce Motion enabled and verified by the test runner, the same navigation, privacy and spend cancellation path completed. This check did not measure individual animations.

## Repeat before release

Use a disposable Simulator with fictional data and the [unsigned setup](../README.md#run-locally). For each appearance, start with an unseen Goals tour, visit each row above and check the screen in Accessibility Inspector or use XCTest’s all-types audit. Record findings before moving to the next screen. Repeat at the largest supported text sizes, including landscape, scrolled content and the keyboard.

On a physical iPhone, follow [the interaction procedure](../device-validation.md#d6--interaction-and-accessibility) under [issue #34](https://github.com/Drakunal/ample/issues/34). Test actual VoiceOver speech and gestures for entry, correction, saving, retry, Undo, chart summaries, goal editing and backup review. Check real contrast, motion and keyboard behaviour across these tasks. The Simulator results alone do not establish coverage.
