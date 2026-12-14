#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Installing frontend dependencies..."
bun install --frozen-lockfile

echo "Building renderer bundle..."
bun run build:renderer

echo "Building native Rust release binary..."
(cd src-rust && cargo build --release)

BIN_PATH="$ROOT_DIR/src-rust/target/release/focused"
echo "Built: $BIN_PATH"
