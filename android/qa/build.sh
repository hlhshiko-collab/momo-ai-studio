#!/usr/bin/env bash
# Separate package, no network permission, disposable test signing key. The release build ignores this folder.
set -euo pipefail
cd "$(dirname "$0")/../.."
build="$ANDROID_HOME/build-tools/36.0.0"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
source android/ocr.sh
mkdir -p "$work"/{classes,dex}
java com.sun.tools.javac.Main -encoding UTF-8 -d "$work/tests" android/src/com/hlhshiko/studio/ReaderProgress.java android/qa/ReaderProgressTest.java
java -cp "$work/tests" com.hlhshiko.studio.ReaderProgressTest
sed -e '/permission.INTERNET/d' -e 's|android:label="@string/app"|android:label="Reader QA"|' android/AndroidManifest.xml > "$work/AndroidManifest.xml"
"$build/aapt2" compile --dir android/res -o "$work/res.zip"
"$build/aapt2" link -I "$platform" --manifest "$work/AndroidManifest.xml" --rename-manifest-package com.hlhshiko.studio.readercheck --java "$work/generated" -A "$work/assets" -o "$work/check.apk" "$work/res.zip"
java com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$build/core-lambda-stubs.jar" -classpath "$work/ocr.jar" -d "$work/classes" "$work/generated/com/hlhshiko/studio/R.java" android/src/com/hlhshiko/studio/{Reader*,VisionCall}.java android/qa/StudioActivity.java
"$build/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work/ocr.jar" "$work"/classes/com/hlhshiko/studio/*.class
reader_add_code "$work/check.apk"
"$build/zipalign" -f 4 "$work/check.apk" "$work/aligned.apk"
keytool -genkeypair -alias qa -keyalg EC -dname 'CN=Local Reader Test Only' -validity 3 -keystore "$work/check.p12" -storepass localtest -noprompt
"$build/apksigner" sign --ks "$work/check.p12" --ks-pass pass:localtest --v4-signing-enabled false --out "${1:?choose an output path outside the repository}" "$work/aligned.apk"
"$build/aapt2" dump permissions "$1"
