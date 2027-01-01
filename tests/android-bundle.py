"""Check the packaged debug APK after :app:assembleDebug. Run with the Android SDK installed."""

import json
import os
import shutil
import subprocess
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
APK = ROOT / "android/app/build/outputs/apk/debug/app-debug.apk"
A = "{http://schemas.android.com/apk/res/android}"


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def apk_xml(*args):
    # The APK contains binary XML. Decode it with the SDK's command-line tools.
    tool = shutil.which("apkanalyzer") or Path(os.environ["ANDROID_HOME"]) / "cmdline-tools/latest/bin/apkanalyzer"
    return ElementTree.fromstring(subprocess.check_output([tool, *args, APK]))


def verify_assets(apk):
    web = ROOT / "www"
    files = [p for p in web.rglob("*") if p.is_file() and p.name != ".DS_Store"]
    require({web / "index.html", web / "app.js", web / "styles.css"}.issubset(files), "Missing web entry files")
    for source in files:
        path = "assets/public/" + source.relative_to(web).as_posix()
        require(path in apk.namelist() and apk.read(path) == source.read_bytes(), f"Missing or stale {path}")

    plugins = {p["classpath"] for p in json.loads(apk.read("assets/capacitor.plugins.json"))}
    for name in ("com.capacitorjs.plugins.app.AppPlugin", "com.capacitorjs.plugins.haptics.HapticsPlugin"):
        require(name in plugins, f"Missing Capacitor plugin {name}")
    print(f"Verified {len(files)} packaged web files and App and Haptics plugins.")


def verify_entry_points():
    package = json.loads((ROOT / "capacitor.config.json").read_text())["appId"]
    manifest = apk_xml("manifest", "print")
    require(manifest.get("package") == package, "APK package differs from the Capacitor app ID")
    target = package + ".MainActivity"
    activity = manifest.find(f"./application/activity[@{A}name='{target}']")
    require(activity is not None and activity.get(A + "exported") == "true", "Missing exported MainActivity")
    require(activity.find(f"meta-data[@{A}name='android.app.shortcuts'][@{A}resource]") is not None,
            "Missing launcher shortcut registration")

    shortcuts = apk_xml("resources", "xml", "--file", "res/xml/shortcuts.xml")
    intent = shortcuts.find(f"shortcut[@{A}shortcutId='add_spend'][@{A}enabled='true']/intent")
    require(intent is not None and intent.get(A + "targetPackage") == package
            and intent.get(A + "targetClass") == target and intent.get(A + "data") == "nest://add"
            and intent.get(A + "action") == "android.intent.action.VIEW", "Invalid Add spend shortcut")

    tile = manifest.find(f"./application/service[@{A}name='{package}.AddSpendTileService']")
    require(tile is not None and tile.get(A + "exported") == "true"
            and tile.get(A + "permission") == "android.permission.BIND_QUICK_SETTINGS_TILE"
            and tile.find(f"intent-filter/action[@{A}name='android.service.quicksettings.action.QS_TILE']") is not None,
            "Invalid Quick Settings tile registration")
    print("Verified MainActivity, Add spend shortcut and Quick Settings tile registration.")


if __name__ == "__main__":
    with ZipFile(APK) as apk:
        verify_assets(apk)
    verify_entry_points()
