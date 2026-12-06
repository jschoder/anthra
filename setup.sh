#!/usr/bin/env bash
# One-time setup for a fresh clone: dev dependencies + Chromium for the renderer-browser tests.
# --with-deps installs Chromium's system libraries via apt; Playwright invokes sudo itself (prompts for a password).
set -euo pipefail
cd "$(dirname "$0")"

npm ci
sudo npx playwright install --with-deps chromium
