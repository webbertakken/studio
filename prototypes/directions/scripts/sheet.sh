#!/bin/sh
# Usage: sheet.sh <round> <name> <columns> <width> <capture keys...>; writes captures/<name>.jpg
set -eu
round="$1"; name="$2"; columns="$3"; width="$4"; shift 4
cd "$(dirname "$0")/../captures/$round"
files=""
for key in "$@"; do files="$files $key.png"; done
montage $files -tile "${columns}x" -geometry 1000x+4+4 -background '#444' "../$name.png"
ffmpeg -loglevel error -y -i "../$name.png" -vf "scale=$width:-1" -q:v 3 "../$name.jpg"
rm "../$name.png"
echo "captures/$name.jpg"
