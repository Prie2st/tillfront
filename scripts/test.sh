#!/usr/bin/env bash
# Builds the wasm, then runs the integration tests against it.
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/build.sh >/dev/null
cargo test "$@"
