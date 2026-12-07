#!/bin/bash
# Copies a curated set of real studio outputs (read-only, R2 bucket minigames-studio-assets-production, EU)
# into public/work. Needs ~/.secrets/cloudflare-api-token with R2 read. Keys are listed in scripts/work-keys.txt.
set -euo pipefail
token="$(cat ~/.secrets/cloudflare-api-token)"
account=56af47fda5f6c4707d5779c5b1da06f2
bucket=minigames-studio-assets-production
target="$(dirname "$0")/../public/work"
mkdir -p "$target" /tmp/seed-work
while read -r name key; do
  curl -sf -H "Authorization: Bearer $token" -H "cf-r2-jurisdiction: eu" \
    "https://api.cloudflare.com/client/v4/accounts/$account/r2/buckets/$bucket/objects/$key" -o "/tmp/seed-work/$name.src"
  ffmpeg -loglevel error -y -i "/tmp/seed-work/$name.src" -vf "scale='min(960,iw)':-2" -q:v 82 "$target/$name.webp"
done < "$(dirname "$0")/work-keys.txt"
ls "$target" | wc -l
