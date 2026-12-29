#!/usr/bin/env bash
# Build with JDK 17+ and Android SDK 36. Credentials stay outside this checkout.
set -euo pipefail
cd "$(dirname "$0")"/..
test -f "$STUDIO_KEYSTORE"
test -f "$STUDIO_PASSWORD_FILE"
build="$ANDROID_HOME/build-tools/36.0.0"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
source android/ocr.sh
mkdir -p "$work"/{assets,classes,dex}
python3 - "$work/assets" <<'PY'
from pathlib import Path
from html.parser import HTMLParser
from sys import argv
import shutil
target=Path(argv[1])
src=Path('index.html').read_text()
class Assets(HTMLParser):
    def handle_starttag(self, tag, attrs):
        d=dict(attrs)
        path=d.get('src') if tag in ('script','img') else d.get('href') if tag=='link' else None
        if not path: return
        name=path.split('?')[0]
        assert name.startswith('./') and Path(name).parent==Path('.') and Path(name).suffix in ('.css','.js','.svg','.webmanifest','.webp')
        shutil.copy(name,target)
Assets().feed(src)
for f in ['LICENSE-lucide.txt','android/native.js']:
    shutil.copy(f,target)
(target/'index.html').write_text(src.replace('<meta charset="utf-8" />','<meta charset="utf-8" />\n    <script src="./native.js"></script>',1))
PY
"$build/aapt2" compile --dir android/res -o "$work/res.zip"
"$build/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml --rename-manifest-package com.hlhshiko.studio.readerplus --java "$work/generated" -A "$work/assets" -o "$work/unsigned.apk" "$work/res.zip"
java com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$build/core-lambda-stubs.jar" -classpath "$work/ocr.jar" -d "$work/classes" "$work/generated/com/hlhshiko/studio/R.java" android/src/com/hlhshiko/studio/*.java
"$build/d8" --release --min-api 26 --lib "$platform" --output "$work/dex" "$work/ocr.jar" "$work"/classes/com/hlhshiko/studio/*.class
reader_add_code "$work/unsigned.apk"
"$build/zipalign" -f -p 4 "$work/unsigned.apk" "$work/aligned.apk"
name=AI-Studio-Reader-20.4.apk
"$build/apksigner" sign --ks "$STUDIO_KEYSTORE" --ks-pass "file:$STUDIO_PASSWORD_FILE" --v4-signing-enabled false --out "$work/$name" "$work/aligned.apk"
"$build/apksigner" verify --verbose --print-certs "$work/$name"
"$build/zipalign" -c 4 "$work/$name"
cp "$work/$name" "$name"
sha256sum "$name" > "$name.sha256"
