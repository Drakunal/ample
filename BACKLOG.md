# Ample backlog

These findings come from the UX review on 30 Nov 2026, which scored the app 6.5/10. Tick items off as they ship.

## Do now (affects daily use)
- [x] **Home numbers agree.**
  - "Invested" shows only what is actually invested, with "₹X still to invest" beside it.
  - The tip under the big number splits "to spend" and "to invest".
  - The over-budget note now says the daily amount already allows for the overspend, rather than zeroing it.
  - Drop the "Left over" stat, which repeats the hero, so the grid stays at four.
- [x] **Each tab opens on the current month.** Stepping to December on Home must not leave Activity or Insights on December.

## Polish (when convenient)
- [ ] **Add spend sheet:** item chips wrap instead of scrolling sideways, "Other" is always visible, and fixed costs come last.
- [x] **Toasts:** wrap to two lines instead of cutting off ("₹1,080 over" gets hidden), and always show in the same position.
- [ ] **Goals list:** show "Target Jun 2029" with "on pace for Nov 2034" underneath, not the projected date alone.
- [ ] **Lending words:** use "Lend" and "Got back" everywhere. Today the Lent page says "Add loan", "Got money back" and "Add".
- [x] **Lent stat:** when something is lent this month, fold it into the hero tip instead of a fifth stat on its own row.
- [ ] **Plan copy:** it says "Tap Invested on Home", but the button is "Invest".
- [ ] **Contrast:** raise the faint text colour to at least 4.5:1 in dark and light mode, since placeholders and hints are hard to read.
- [ ] **Tap targets:** make the Insights switch and the Need/Want buttons at least 44 px tall.
- [ ] **Bottom padding:** lists get enough room at the bottom that the floating Add spend button never covers an amount.
- [ ] **Page fades:** make them about half as long.
- [ ] **Activity:** the selected filter chip stays in view.

From the full test on 21 Dec 2026:
- [ ] **Bill paid by tap, then added with a different amount:** both count, as a second payment. Decide whether the new one should replace the first.
- [ ] **Goal amounts:** the keyboard's Go key does nothing.
- [ ] **Tour replayed from Plan:** Skip lands on Home instead of going back to Plan.
- [ ] **Undo message** can cover the Create goal button for a few seconds.

## Bigger (separate pieces of work)
- [ ] **Change only next month's budget.** Plan edits can start "from December" when you're planning ahead. Today every edit applies from the current month.
- [ ] **Goal page:** when the required monthly saving is unrealistic (for example ₹67,344 a month), offer a gentler option such as a later date or a lower price, and use the same savings figure as Home.
- [ ] **First run for new users:**
  - Hide the hero and stats until there is income.
  - Move shortcut tips (long-press, quick settings tile) out of the welcome tour.
  - Offer "Start in December" when setting up late in a month.
  - Don't show "Save 100%" before anything is planned.
- [ ] **Weekly view:** a way to answer "can I spend more this week?". Today there is only a per-day figure.
- [ ] **Lending inside the Add spend sheet:** one keypad flow for spending and lending. Low priority.

## Before the Play Store
- [ ] Decide whether to move the package id from `com.drakunal.nest` to an Ample id. That can only happen before the first upload, and the app would install as a separate one.
- [ ] Turn off `webContentsDebuggingEnabled` in `capacitor.config.json`.
- [ ] Build an AAB instead of an APK.
- [ ] Write a privacy policy and the store listing ("Ample: Expense & Goal Tracker").
- [ ] Run a closed test (12 testers for 14 days).
