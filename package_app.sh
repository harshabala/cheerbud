#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="/tmp/cheerbud-desktop-build"
OUTPUT_DIR="$ROOT_DIR/dist"

echo "[1/5] Preparing clean build workspace: $BUILD_DIR"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"

rsync -a \
  --delete \
  --exclude .git \
  --exclude node_modules \
  --exclude dist \
  --exclude uploads \
  "$ROOT_DIR/" "$BUILD_DIR/"

cd "$BUILD_DIR"

echo "[2/5] Installing dependencies"
npm install

echo "[3/5] Building macOS app bundle"
npm run desktop:pack

APP_PATH="$(find "$BUILD_DIR/dist" -type d -name "*.app" | head -n 1)"
if [[ -z "$APP_PATH" ]]; then
  echo "No .app bundle was produced."
  exit 1
fi

echo "[4/5] Copying app bundle back to project dist/"
mkdir -p "$OUTPUT_DIR"
rsync -a --delete "$APP_PATH" "$OUTPUT_DIR/"

echo "[5/5] Done"
echo "Desktop app available at: $OUTPUT_DIR/$(basename "$APP_PATH")"
