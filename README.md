<p align="center">
  <img src="docs/images/ample-icon.png" width="128" height="128" alt="Ample icon">
</p>

<h1 align="center">Ample</h1>
<p align="center"><b>Expense &amp; Goal Tracker</b><br>Track what you spend, plan each month, and save toward the things that matter.</p>

> Ample used to be called Nest. The package id is still `com.drakunal.nest`, so updates install over the old app and keep your data.

## What it does

- **Home** shows what will be **left in your account** at month end: income minus spending, investing and cash lent. Tap the number for how it's worked out. The bar splits the month into spent, still planned, invested and left over, and fixed costs and investments each get one tap to mark them paid. Tap **Pay** on a fixed cost once it's paid. Tap a fixed cost's amount to change it or skip it for that month only; the plan and other months stay as they were. Pay is dated today, and a cost added from Add spend goes on the date you pick.
- **Add spend** opens a quick keypad sheet with item chips, Today or Yesterday or any date, and an optional note. You can also open it from the home screen shortcut or the Quick Settings tile.
- **Bills paid early** count in the month they're for. Salary that lands on the last working day often pays next month's rent, so a spend can be dated up to the end of next month. In the last week of the month there's a "1 Dec"-style chip, and Home can step one month ahead to Pay or Invest for it. November shows how much is already paid toward December, and Activity marks those spends as Upcoming.
- **Lent** keeps track of money you lend: who, how much, when, and whether it came from your savings account or an investment. Log it from Add spend ("Lending, not spending?"). Activity shows each loan and repayment on its day, and a "Lent out" line at the top opens the Lent page, where Got back puts some or all of it into your savings account or any investment.
- **Activity** lists every spend so you can edit or delete it, with multi-step undo.
- **Plan** is where your budget lives:
  - **Income** sources.
  - **Fixed costs** such as rent, bills, EMIs and subscriptions.
  - **Variable costs** such as groceries, food and shopping.
  - **Investments.**

  Changing an amount applies from this month on. Earlier months keep what they had, so your history stays true.
- **Goals** shows savings targets with a date and a monthly amount. A goal can be linked to investments, and Ample works out when you'll get there from your planned savings and how your investments grow.
- **Insights** has three short views: **This month** (what you're keeping, up to three highlights, spending pace and categories), **Over time** (6-month trend and a 3-month weekday pattern) and **Wealth** (what your investments are worth and a 10-year projection).
- **Tours** walk you through the app on first launch, and through Goals the first time you open it.
- **Swipe** between tabs.
- **Tide theme**, a calm dark and light palette that follows the phone's setting. It uses Figtree and Newsreader, bundled so they work offline.

## The icon

A ring about two thirds full of water. It stands for money that's enough, with room to spare, and it doubles as a progress ring for goals.

<p align="center"><img src="docs/images/icon-home-screens.png" alt="The Ample icon on a dark wallpaper, a teal wallpaper, and with Android themed icons on"></p>

It's an adaptive vector icon in the app's light Tide colours: background `#F1F1EE`, ring `#15191B`, water `#2B7A70`. The ring sits at about 55% of the visible tile, because launchers show only the middle two thirds of an adaptive icon. A one-colour layer lets it follow the wallpaper when Android's themed icons are on.

How it was chosen, from four directions (drawn here on the first, dark background; the final icon uses the light Paper background):

<p align="center"><img src="docs/images/logo-concepts.png" alt="Four logo concepts: Heaped bowl, Tide A, Full ring (chosen) and Serif a"></p>

The design files are in [`design/`](design):

| File | What it is |
| --- | --- |
| `design/ample-icon/ample-icon.svg` | Master icon |
| `design/ample-icon/ample-mark-light.svg` | The ring on its own, for light backgrounds |
| `design/ample-icon/store/ample-512.png` | 512 px Play Store icon |
| `design/ample-icon/android/` | Adaptive icon resources, already copied into `android/app/src/main/res` |
| `design/ample-icon/ample-icon-preview.html` | Preview sheet with mock home screens |
| `design/ample-logo-concepts.html` | The four original concepts |

## Get the app

Every push to `main` builds a signed APK in GitHub Actions and publishes it under **Releases** as `v1.0.<run number>`. On your phone, open the latest release, download `ample.apk` and open it.

Updates install over the old version and keep your data, because every build is signed with the same key. CI reads the key from the `NEST_KEYSTORE_B64` and `NEST_KEYSTORE_PASSWORD` repository secrets, and the key itself stays out of git.

## Where your data lives

Your data stays only on your phone. Nothing is sent anywhere.

- The app keeps its data in its own storage and keeps a native copy in sync, so a WebView reset can't wipe it.
- **Automatic backups** run about twice a day, around 3 am and 3 pm, and again when you open the app after a missed one. They're saved to **Documents/Ample** on the phone. Backups made before the rename stay in Documents/Nest. Ample keeps the latest 30, plus the first backup of every month.
- **Plan > Backup** shows when the last backup ran, lets you copy one, and lets you restore from a file.

## How it's built

Plain HTML, CSS and JavaScript in `www/`, with no framework. Capacitor 8 wraps it as an Android app.

The native side, in `android/`, adds:

- A backup plugin.
- A WorkManager job for the twice-daily backups.
- The home screen shortcut and the Quick Settings tile.

```bash
npm run serve        # preview at http://localhost:5191
npx cap sync android # copy www/ into the Android project
```

## Before the Play Store

- Decide whether to move the package id from `com.drakunal.nest` to an Ample one. It can only change before the first Play Store upload, and it would install as a separate app, so data would need a backup and restore.
- Turn off `webContentsDebuggingEnabled` in `capacitor.config.json`.
- Build an AAB instead of an APK.
- Write a privacy policy and the store listing.
- Run a closed test.
