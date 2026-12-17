#!/usr/bin/env bash
# Regenerates the TypeScript contract clients in packages/ from the built wasm.
set -euo pipefail
cd "$(dirname "$0")/.."
for c in till capital factory mock_blend usdc_swap; do
  dir="packages/${c//_/-}"
  # keep our package.json edits (name, sdk version)
  cp "$dir/package.json" "/tmp/tf-pkg-$c.json" 2>/dev/null || true
  stellar contract bindings typescript --wasm "wasm/tillfront_$c.wasm" --output-dir "$dir" --overwrite >/dev/null
  [ -f "/tmp/tf-pkg-$c.json" ] && cp "/tmp/tf-pkg-$c.json" "$dir/package.json"
done
echo "bindings regenerated"
