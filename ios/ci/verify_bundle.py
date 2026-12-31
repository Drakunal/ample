"""Check an actual Xcode product against the current Ample checkout."""

import json
import plistlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def plist(path):
    with path.open("rb") as stream:
        return plistlib.load(stream)


def verify_privacy(manifest):
    if (manifest.get("NSPrivacyTracking") is not False
            or manifest.get("NSPrivacyTrackingDomains") != []
            or manifest.get("NSPrivacyCollectedDataTypes") != []):
        raise ValueError("Review changes to tracking and collection before distribution")
    for entry in manifest.get("NSPrivacyAccessedAPITypes", []):
        reasons = entry.get("NSPrivacyAccessedAPITypeReasons")
        if (entry.get("NSPrivacyAccessedAPIType") == "NSPrivacyAccessedAPICategoryFileTimestamp"
                and isinstance(reasons, list) and "C617.1" in reasons):
            return
    raise ValueError("Review the file metadata reason for BackupFiles.readCopy")


def verify(app):
    info = plist(app / "Info.plist")
    bundle_id = info["CFBundleIdentifier"]
    shortcut = {
        "UIApplicationShortcutItemType": bundle_id + ".add-spend",
        "UIApplicationShortcutItemTitle": "Add spend",
        "UIApplicationShortcutItemIconType": "UIApplicationShortcutIconTypeAdd",
    }
    if info.get("UIApplicationShortcutItems") != [shortcut]:
        raise ValueError("Expected one generic Add spend shortcut for the built bundle ID")

    config = json.loads((app / "capacitor.config.json").read_text())
    if not {"AppPlugin", "HapticsPlugin"}.issubset(config.get("packageClassList", [])):
        raise ValueError("Capacitor plugin registration is incomplete. Run npm run sync:ios")

    # Xcode can convert XML resources to binary property lists during the build.
    manifest = plist(app / "PrivacyInfo.xcprivacy")
    if manifest != plist(ROOT / "ios/App/App/PrivacyInfo.xcprivacy"):
        raise ValueError("Packaged privacy manifest differs from the app target")
    verify_privacy(manifest)
    for framework in ("Capacitor", "Cordova"):
        sdk = plist(app / "Frameworks" / (framework + ".framework") / "PrivacyInfo.xcprivacy")
        if sdk.get("NSPrivacyTracking") or sdk.get("NSPrivacyCollectedDataTypes"):
            raise ValueError(f"Review changes to {framework} privacy declarations")

    # Capacitor adds its own Cordova stubs to public/. Check each source asset.
    web = ROOT / "www"
    files = [p for p in web.rglob("*") if p.is_file() and p.name != ".DS_Store"]
    if not {web / "index.html", web / "app.js", web / "styles.css"}.issubset(files):
        raise ValueError("Missing shared app sources")
    for source in files:
        relative = source.relative_to(web)
        if source.read_bytes() != (app / "public" / relative).read_bytes():
            raise ValueError(f"Stale bundled asset {relative}. Run npm run sync:ios")
    print(f"Verified {app.parent.name} with {len(files)} web assets, shortcut, plugins and manifests.")


if __name__ == "__main__":
    try:
        verify(Path(sys.argv[1]))
    except (OSError, KeyError, ValueError, plistlib.InvalidFileException) as error:
        sys.exit(f"iPhone bundle verification failed. {error}")
