#!/usr/bin/env bash
# Downloads the free CC0 / CC-BY sources for the Elf Workshop into scripts/models/src/.
# Every source and licence is listed in public/models/CREDITS.md.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p src
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"

# Kenney packs use the public "continue without donating" link on each asset page.
kenney() {
  local slug=$1 jar id url
  jar=$(mktemp)
  id=$(curl -fsS -A "$UA" -c "$jar" -b "$jar" "https://kenney.nl/assets/$slug" | grep -oE "data-download-id='[0-9a-f]+'" | head -1 | cut -d"'" -f2)
  url=$(curl -fsS -A "$UA" -c "$jar" -b "$jar" -H "Referer: https://kenney.nl/assets/$slug" -H "Origin: https://kenney.nl" \
    "https://kenney.nl/download-link/$id" | python3 -c 'import sys,json;print(json.load(sys.stdin)["url"])')
  curl -fsSL -A "$UA" -b "$jar" -H "Referer: https://kenney.nl/assets/$slug" -o "src/$slug.zip" "$url"
  rm -rf "src/$slug" && unzip -q -o "src/$slug.zip" -d "src/$slug" && rm "src/$slug.zip" "$jar"
}

kenney holiday-kit
kenney furniture-kit
curl -fsSL -o src/RobotExpressive.glb https://threejs.org/examples/models/gltf/RobotExpressive/RobotExpressive.glb
curl -fsSL -o src/smartphone.glb https://static.poly.pizza/68a8586b-e540-431c-b42e-e3c6bc691e11.glb
curl -fsSL -o src/tophat.glb https://static.poly.pizza/8b57048e-81b3-49cb-b6d9-6b23ace1a92c.glb
curl -fsSL -o src/santahat.glb https://static.poly.pizza/51164ca4-bfc0-4033-8a51-51743e221d5e.glb
curl -fsSL -o src/studio_small_09_1k.hdr https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr
echo "Sources ready in scripts/models/src"
