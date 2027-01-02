# Ample for iPhone · App Store draft

Prepared for review with version 1.0 (1). The screenshots reflect the Phase 1E.5.1 accessibility changes. These files sit outside the app bundle. No App Store Connect record, upload or release is part of this package.

## Listing

**Ample** · Offline budgets and goals

The app is in English and uses Indian rupees. This draft uses [English (U.K.), the default App Store language for India](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/). The proposed primary category is **Finance**. No secondary category is proposed.

| Field | Copy for review |
| --- | --- |
| Name and subtitle | [Name](en-GB/name.txt) · [Subtitle](en-GB/subtitle.txt) |
| Product page | [Promotional text](en-GB/promotional_text.txt) · [Description](en-GB/description.txt) |
| Search | [Keywords](en-GB/keywords.txt) |
| App Review only | [Walkthrough for a fresh installation](en-GB/review_notes.txt). No sign-in or demo credentials required. |

Use the text inside each file without its trailing newline. The first version has no What's New field. See Apple's [app information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/) and [version fields](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/).

## Screenshot order

The first three images show the month, a new expense and savings goals. The last three show the same fictional plan in dark mode. Choose one ordered set per display size. Each file is an opaque portrait PNG at the Simulator’s native resolution. No device frames, captions or account details are embedded.

| Screen | [iPhone 17 Pro · 1206 × 2622](en-GB/screenshots/iphone-1206x2622) | [iPhone 17 Pro Max · 1320 × 2868](en-GB/screenshots/iphone-1320x2868) |
| --- | --- | --- |
| 1 · Home with the calculation expanded | <img src="en-GB/screenshots/iphone-1206x2622/01-monthly-budget.png" alt="January budget with ₹23,800 left at month end" width="180"> | <img src="en-GB/screenshots/iphone-1320x2868/01-monthly-budget.png" alt="Monthly budget breakdown on the larger display" width="180"> |
| 2 · Add spend | <img src="en-GB/screenshots/iphone-1206x2622/02-add-spend.png" alt="Keypad with a ₹480 grocery expense ready to add" width="180"> | <img src="en-GB/screenshots/iphone-1320x2868/02-add-spend.png" alt="Expense category and date picker on the larger display" width="180"> |
| 3 · Goals | <img src="en-GB/screenshots/iphone-1206x2622/03-savings-goals.png" alt="Holiday, emergency fund and camera goals with target dates" width="180"> | <img src="en-GB/screenshots/iphone-1320x2868/03-savings-goals.png" alt="Progress towards three goals on the larger display" width="180"> |
| 4 · Preview next month | <img src="en-GB/screenshots/iphone-1206x2622/04-next-month.png" alt="February budget with editable variable costs" width="180"> | <img src="en-GB/screenshots/iphone-1320x2868/04-next-month.png" alt="Budget preview on the larger display" width="180"> |
| 5 · Insights over time | <img src="en-GB/screenshots/iphone-1206x2622/05-spending-trends.png" alt="Six-month comparison of spending and money kept" width="180"> | <img src="en-GB/screenshots/iphone-1320x2868/05-spending-trends.png" alt="Monthly and weekday spending charts on the larger display" width="180"> |
| 6 · Wealth | <img src="en-GB/screenshots/iphone-1206x2622/06-investments.png" alt="Two manually tracked investments and an illustrative projection" width="180"> | <img src="en-GB/screenshots/iphone-1320x2868/06-investments.png" alt="Investment totals and estimate on the larger display" width="180"> |

The current target is iPhone only. The [screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) list medium and large display formats and a separate iPhone Duo requirement starting in April 2027 for builds using the iOS 27.1 SDK or newer. Recheck the applicable sizes at submission. No iPad or Duo assets are included.

## Before submission

1. Run `python3 ios/app-store/verify.py` from the repository root. Review the layout at full size against the intended build. Repeat the captures if the UI or bundled text changes. Use only fictional data.
2. Review the [accessibility results and remaining checks](accessibility.md). Test common tasks with assistive technologies before declaring support. Keep the [physical iPhone work](https://github.com/Drakunal/ample/issues/34) open until the results have been reviewed.
3. Confirm the publishing entity, name availability, rights holder and year, SKU, permanent bundle ID, version, pricing and storefronts. The existing development ID and the Android fork’s identity do not establish iOS ownership.
4. Obtain the publisher's support page with real contact details, public privacy policy URL, effective date and private App Review contact. Reconcile the offline text with support retention, the final archive and observed data flows using the [release checklist](../release-readiness.md#privacy-review). No public address or legal details have been assumed.
5. Review age rating, content rights, export compliance, privacy answers and accessibility labels with the publisher. Confirm signing and distribution separately. Select manual release if the publisher wants a final review after approval.
