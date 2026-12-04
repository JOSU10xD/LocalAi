#!/usr/bin/env bash
set -euo pipefail

apk="$(find android/app/build/outputs/apk/release -name '*x86_64*release.apk' -print -quit)"
if [[ -z "$apk" ]]; then
  apk="$(find android/app/build/outputs/apk/release -name '*universal*release.apk' -o -name 'app-release.apk' | head -n 1)"
fi
test -n "$apk"
adb install "$apk"
adb shell am start -W -n com.localai/.MainActivity

for attempt in {1..15}; do
  adb shell uiautomator dump /sdcard/verdant-window.xml >/dev/null || continue
  window="$(adb shell cat /sdcard/verdant-window.xml)"
  if [[ "$window" == *'Could not open local storage'* ]]; then
    echo 'Verdant reported a native storage failure.'
    break
  fi
  if [[ "$window" == *'Download MiniCPM'* ]]; then
    echo 'Verdant passed its native FTS5 create, search, and delete probe.'
    exit 0
  fi
  sleep 1
done

printf '%s\n' "${window:-No accessibility tree was available.}"
adb logcat -d -s ReactNativeJS AndroidRuntime
exit 1
