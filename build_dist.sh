#!/usr/bin/env bash
# Assemble one standalone folder per actor in dist/<name>/ (shared engine + that actor's .actor config).
# Publish: cd dist/<name> && apify push   (after `apify login`).
set -euo pipefail
cd "$(dirname "$0")"
python3 gen_actor_configs.py >/dev/null
python3 gen_readmes.py >/dev/null
rm -rf dist && mkdir -p dist
for cfg in .actor variants/*/.actor; do
  name=$(python3 -c "import json,sys;print(json.load(open('$cfg/actor.json'))['name'])")
  out="dist/$name"; mkdir -p "$out"
  cp -R src package.json Dockerfile .dockerignore "$out/"
  [ -f package-lock.json ] && cp package-lock.json "$out/"
  cp -R "$cfg" "$out/.actor"
  cp "$cfg/README.md" "$out/README.md"
  echo "built $out"
done
