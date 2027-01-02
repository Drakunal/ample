# iPhone accessibility checks

**Phase 1E.5.1** · The iPhone SE Simulator returned zero findings in 32 screen audits. [Physical testing remains open](https://github.com/Drakunal/ample/issues/34). No [App Store accessibility label](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels) has been selected.

## What changed

- Ample measures WebKit’s system body font at launch and when Dynamic Type changes. Body text scales from the default up to 200%. Headings, tab labels, keypad digits and long amounts have separate space limits. The smallest settings retain the default size. AX3 and AX5 reach the same ceiling. Review [Apple’s Larger Text criteria](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/larger-text-evaluation-criteria) across all common tasks before claiming support.
- The iPhone tours now have a description, heading focus, scrollable text and reachable actions. Background content stays out of the reading order. Collapsed month and goal details no longer expose their contents. Activity filters keep their full labels and scroll horizontally.
- Larger touch targets include Skip, the tour links, month-specific costs, Insights tabs and Plan controls. Add spend has a dedicated row above the tabs. Short landscape windows show the categories beside the keypad until the note keyboard opens.

## Before and after

At `4c2bdd4`, Large and XXXL each produced 53 small regions and one possible text accessibility failure on the Goals tour. The Home month and privacy introduction had identical bounds in both runs. Twenty-four of the 26 Goals observations came from collapsed savings details.

The updated unsigned Debug app ran on disposable iPhone SE (3rd generation) Simulators with Xcode 27.3 and iOS 27.3. Each run started with the fictional [Ample fixture](../../tests/iphone-fixtures.js) and an unseen Goals tour. XCTest ran `performAccessibilityAudit(for: .all)` on Home, Activity, Insights, the Goals tour, Goals, Plan, Privacy policy and Add spend. The runner waited for Home or the first tour before auditing and retained every finding.

| Appearance and system text | Screens | Findings | Home “Spent” | Privacy introduction |
| --- | ---: | ---: | ---: | ---: |
| Light · Large | 8 | 0 | 46 × 21 | 296 × 95 |
| Dark · XXXL | 8 | 0 | 62 × 29 | 281 × 195 |
| Light · AX3 | 8 | 0 | 92 × 42 | 298 × 437 |
| Dark · AX5 | 8 | 0 | 92 × 42 | 298 × 437 |

These are accessibility frames in points. The policy opened from taps 21 points above and below the link’s center. Closing it returned focus to the link. The income type menu opened 20 points above its center. At AX3 and AX5, both tours, the month disclosure and decimal entry, correction and cancellation worked. The native and WebKit plans matched their starting contents after relaunch.

## iPhone Duo

The outer portrait viewport measured 466 × 678 points. WebKit reserved 84 on the right, placing the usable edge at 382. Next month previously occupied x = 402–446 even though XCTest considered it tappable. It now occupies x = 318–362. The layout follows [Apple’s guidance on asymmetric safe areas](https://developer.apple.com/videos/play/tech-talks/111461/) using all four current insets. The dimensions below are observations on this runtime.

| Simulator viewport | Width × height | Reserved edges in points |
| --- | --- | --- |
| Outer portrait | 466 × 678 | Right 84, bottom 34 |
| Inner wide | 951 × 669 | Right 84, bottom 34 |
| Inner tall | 669 × 951 | Top 82, bottom 34 |
| Outer landscape tested | 678 × 466 | Left 84, bottom 34 |

At Large and AX5, check both sides of a fold and rotation while entering a draft. The runs covered month navigation, Goals, the category picker, the note keyboard, save, Undo and relaunch. The 104 original fictional entries matched after Undo. Selecting Transport filtered nine current-month expenses to two totalling ₹780. Simulator boot reported a MobileSafari migration failure. Repeat the display checks on a clean runtime before relying on Duo captures for submission.

## Repeat before release

Run the [WebKit checks and native procedure](../README.md#check-expense-entry). Change text size while the app stays open. Check the initial viewport, scrolled content, largest settings, keyboard, landscape and reduced motion. Compare actual taps and focus with accessibility bounds.

On a physical iPhone, follow [the interaction procedure](../device-validation.md#d6--interaction-and-accessibility) under [issue #34](https://github.com/Drakunal/ample/issues/34). Verify VoiceOver speech, gestures, reading order, chart summaries, recovery, retry, Undo, goal editing and backup review. A signed install is still needed for file protection and a real lock during a save.
