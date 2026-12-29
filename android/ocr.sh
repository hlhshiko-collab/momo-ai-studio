# Sourced by the app and offline QA builds. Pin both binaries and keep them outside git.
cache="${READER_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/ai-studio/tess-4.9.0}"
mkdir -p "$cache" "$work/assets/ocr"
reader_dependency() {
    local dest="$cache/$1" url="$2" digest="$3"
    if [[ ! -f "$dest" ]]; then
        curl --proto '=https' --proto-redir '=https' --retry 2 -fsSL "$url" -o "$work/$1"
        echo "$digest  $work/$1" | sha256sum -c -
        cp "$work/$1" "$dest"
    fi
    echo "$digest  $dest" | sha256sum -c -
}
reader_dependency reader.aar \
  https://jitpack.io/cz/adaptech/tesseract4android/tesseract4android/4.9.0/tesseract4android-4.9.0.aar \
  bce5d6413a1a5ae3d7240033fbbc851ba3217d0a08d9769400e17a077f42cb2a
reader_dependency chi_sim.traineddata \
  https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/chi_sim.traineddata \
  a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730
cp "$cache/chi_sim.traineddata" android/ocr/*.txt "$work/assets/ocr/"
unzip -p "$cache/reader.aar" classes.jar > "$work/ocr.jar"

reader_add_code() {
    python3 - "$1" "$work/dex/classes.dex" "$cache/reader.aar" <<'PY'
import zipfile,sys
with zipfile.ZipFile(sys.argv[1],'a',compression=zipfile.ZIP_DEFLATED) as apk, zipfile.ZipFile(sys.argv[3]) as aar:
    apk.write(sys.argv[2],'classes.dex')
    for path in aar.namelist():
        if path.startswith(('jni/arm64-v8a/','jni/armeabi-v7a/','jni/x86_64/')) and path.endswith('.so'):
            apk.writestr('lib/'+path[4:],aar.read(path))
PY
}
