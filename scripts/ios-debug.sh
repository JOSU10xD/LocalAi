#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

target="${1:-simulator}"
mode="${2:-metro}"
case "$target:$mode" in
  simulator:metro|simulator:embedded|device:metro) ;;
  *) echo "Usage: $0 simulator [metro|embedded] | device" >&2; exit 2 ;;
esac

if ! command -v xcodebuild >/dev/null; then
  echo "An Xcode Mac is required to build Verdant for iOS." >&2
  exit 1
fi

root="$PWD"
build_dir="$root/ios/build/verdant-debug-$target"
if [[ "$mode" == embedded ]]; then build_dir="$build_dir-embedded"; fi
mkdir -p "$build_dir"

dependencies="$(
  xcodebuild -version
  uname -m
  node --version
  npm --version
  shasum package.json package-lock.json
)"
if [[ ! -d node_modules || "$(cat ios/build/verdant-npm.inputs 2>/dev/null || true)" != "$dependencies" ]]; then
  npm ci --no-audit --no-fund
  printf '%s\n' "$dependencies" > ios/build/verdant-npm.inputs
fi

pods="$(
  printf '%s\n' "$dependencies"
  shasum ios/Podfile
  if [[ -f ios/Podfile.lock ]]; then shasum ios/Podfile.lock; fi
  shasum ios/Verdant.xcodeproj/project.pbxproj
)"
if [[ ! -f ios/Pods/Manifest.lock || ! -d ios/Verdant.xcworkspace ||
      "$(cat ios/build/verdant-pods.inputs 2>/dev/null || true)" != "$pods" ]]; then
  (cd ios && pod install)
  {
    printf '%s\n' "$dependencies"
    shasum ios/Podfile ios/Podfile.lock
    shasum ios/Verdant.xcodeproj/project.pbxproj
  } > ios/build/verdant-pods.inputs
fi

common=(-workspace ios/Verdant.xcworkspace -scheme Verdant -configuration Debug
  -derivedDataPath "$build_dir" COMPILER_INDEX_STORE_ENABLE=NO)

if [[ "$target" == simulator ]]; then
  bundle_settings=(SKIP_BUNDLING=1)
  if [[ "$mode" == embedded ]]; then bundle_settings=(FORCE_BUNDLING=1); fi
  if [[ -n "${VERDANT_SIMULATOR_ARCH:-}" ]]; then
    bundle_settings+=("ARCHS=$VERDANT_SIMULATOR_ARCH" ONLY_ACTIVE_ARCH=NO)
  fi
  xcodebuild "${common[@]}" -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
    CODE_SIGNING_ALLOWED=NO "${bundle_settings[@]}" build
  app="$build_dir/Build/Products/Debug-iphonesimulator/Verdant.app"
  test -x "$app/Verdant"
  if [[ "$mode" == embedded ]]; then
    test -s "$app/main.jsbundle"
  else
    test ! -e "$app/main.jsbundle"
  fi
else
  export_options="${MOBAI_EXPORT_OPTIONS:-${VERDANT_EXPORT_OPTIONS:-}}"
  if [[ ! -f "$export_options" ]]; then
    echo "Set VERDANT_EXPORT_OPTIONS to a development export options plist or use MobAI signing." >&2
    exit 2
  fi
  signing=()
  if [[ -n "${VERDANT_DEVELOPMENT_TEAM:-}" ]]; then
    signing+=("DEVELOPMENT_TEAM=$VERDANT_DEVELOPMENT_TEAM" -allowProvisioningUpdates)
  fi
  xcodebuild "${common[@]}" -sdk iphoneos -destination 'generic/platform=iOS' \
    -archivePath "$build_dir/Verdant.xcarchive" ${signing[@]+"${signing[@]}"} SKIP_BUNDLING=1 archive
  xcodebuild -exportArchive -archivePath "$build_dir/Verdant.xcarchive" \
    -exportOptionsPlist "$export_options" -exportPath "$build_dir/export"
  /usr/bin/codesign --verify "$build_dir/Verdant.xcarchive/Products/Applications/Verdant.app"
  shopt -s nullglob
  ipas=("$build_dir"/export/*.ipa)
  test "${#ipas[@]}" -eq 1
  unzip -tq "${ipas[0]}"
fi
