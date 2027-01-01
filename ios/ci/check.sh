#!/bin/bash
# Run after npm ci. Use a new Simulator so tests cannot access an existing plan.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/ample-ios.XXXXXXXX")
sim=''
cleanup() {
  if [[ -n "$sim" ]]; then
    xcrun simctl delete "$sim" || echo "Could not remove test Simulator $sim" >&2
  fi
  rm -rf "$work"
}
trap cleanup EXIT

xcodebuild -version
swift test --package-path ios-support/AmpleStorage --scratch-path "$work/host"
# Hosted images and local Xcode installations ship different iOS runtimes.
read -r model runtime < <(xcrun simctl list runtimes --json | node -e '
  const { runtimes } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  for (const runtime of runtimes.filter(r => r.isAvailable && r.platform === "iOS")
      .sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }))) {
    const phone = runtime.supportedDeviceTypes.find(d => d.identifier.includes(".iPhone-"));
    if (phone) {
      console.log(phone.identifier, runtime.identifier);
      process.exit(0);
    }
  }
  console.error("Install an iOS Simulator runtime in Xcode.");
  process.exit(1);
')
sim=$(xcrun simctl create "Ample storage tests" "$model" "$runtime")
(
  cd ios-support/AmpleStorage
  xcodebuild test -scheme AmpleStorage -destination "platform=iOS Simulator,id=$sim" \
    -derivedDataPath "$work/tests" -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO
)

npm run sync:ios
build() {
  local configuration=$1 destination=$2 sdk=$3
  xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration "$configuration" \
    -destination "generic/platform=$destination" -derivedDataPath "$work/app" \
    -onlyUsePackageVersionsFromResolvedFile CODE_SIGNING_ALLOWED=NO build
  python3 ios/ci/verify_bundle.py "$work/app/Build/Products/$configuration-$sdk/App.app"
}

build Debug 'iOS Simulator' iphonesimulator
build Release iOS iphoneos
