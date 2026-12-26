<p align="center">
  <img src="docs/images/ample-icon.png" width="112" height="112" alt="Ample icon">
</p>

<h1 align="center">Ample</h1>

<p align="center">
  A calm, private budget and goal tracker for Android.<br>
  No account, no ads, no tracking. Your data stays on your phone.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download the latest APK</b></a>
</p>

https://github.com/user-attachments/assets/1e38403f-614e-4f52-a40e-9d85005c1419

<p align="center">
  <img src="docs/images/screens/home.png" width="31%" alt="Home, showing what is left at month end, a bar of where the money goes, and fixed costs">
  <img src="docs/images/screens/add-spend.png" width="31%" alt="Add spend, with a keypad, categories and a date">
  <img src="docs/images/screens/activity.png" width="31%" alt="Activity, listing spends and loan repayments by day">
</p>
<p align="center">
  <img src="docs/images/screens/insights.png" width="31%" alt="Insights, with highlights and a spending pace chart">
  <img src="docs/images/screens/wealth.png" width="31%" alt="Wealth, showing investments and how long the emergency fund lasts">
  <img src="docs/images/screens/goal.png" width="31%" alt="A goal, with progress, the expected date and the monthly amount needed">
</p>
<p align="center"><sub>The video and screenshots use sample data.</sub></p>

## Features

- **Know what's left.** Home shows what will still be in your account at month end, after spending, bills and investments.
- **Log a spend in seconds.** Type the amount, pick a category, done. There's also a home screen shortcut and a Quick Settings tile.
- **Mark bills paid with one tap.** Change or skip a fixed cost for a single month without touching your plan.
- **Plan each month.** Set your income, fixed costs, variable costs and investments from this month on. Preview next month and see how changing a variable cost affects what’s left before you save. The new amount starts next month and lasts until the next scheduled change.
- **Save toward goals.** Link investments to a house, a car or a trip, and see when you'll get there.
- **See your patterns.** Spending pace, categories, monthly trends and a 10-year projection of your investments.
- **Track money you lend.** Record who owes you, and put full or partial repayments back wherever you like.
- **Light and dark themes** that follow your phone.

## Install

Ample needs Android 10 or newer.

1. Open the [latest release](../../releases/latest) on your phone and download `ample.apk`.
2. Open the file, and allow installs from your browser if Android asks.

Updates install over the old version and keep your data.

To hear about new versions, add `https://github.com/Drakunal/ample` to [Obtainium](https://github.com/ImranR98/Obtainium), a free app that installs and updates apps straight from GitHub.

## Privacy and backups

Everything is stored on your phone, and Ample itself uploads nothing. If you have Google's phone backup turned on, Android may include Ample's data in it, as it does for other apps. It backs itself up about twice a day to `Documents/Ample`, keeping the latest 30 backups plus the first of each month. You can restore any of them from **Plan > Backup**.

Keep a separate backup before moving to an older version. Versions before [scheduled changes were protected](https://github.com/Drakunal/ample/pull/5) can drop next month’s amounts when you edit this month’s plan.

## Development

Ample is plain HTML, CSS and JavaScript with no framework, wrapped for Android with [Capacitor](https://capacitorjs.com).

```bash
npm install
npm run serve          # preview at http://localhost:5191
npx cap sync android   # copy the web app into the Android project
```

| Folder | What's inside |
| --- | --- |
| `www/` | The app itself |
| `android/` | The Android project: backups, shortcut and Quick Settings tile |
| `design/` | Icon source files |

Every push to `main` builds a signed APK with GitHub Actions and publishes it as a release. A fork needs its own signing key in the `NEST_KEYSTORE_B64` and `NEST_KEYSTORE_PASSWORD` repository secrets.

Ample was first called Nest, so the package id is still `com.drakunal.nest`. Planned work is in [BACKLOG.md](BACKLOG.md).

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), or [open an issue](../../issues/new/choose).

## License

Ample is open source under the [MIT License](LICENSE). The bundled fonts, Newsreader and Figtree, use the SIL Open Font License; their licence files are in `www/fonts/`.
