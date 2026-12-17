#!/usr/bin/env bash
# Builds all contracts to optimized wasm in ./wasm (used by tests and deploy).
set -euo pipefail
cd "$(dirname "$0")/.."
for pkg in tillfront-till tillfront-capital tillfront-factory tillfront-mock-blend tillfront-usdc-swap; do
  stellar contract build --package "$pkg" --out-dir wasm "$@" >/dev/null 2>&1 || { echo "build failed: $pkg"; exit 1; }
done
ls -l wasm/*.wasm
