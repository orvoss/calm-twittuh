#!/usr/bin/env bash
# Update calm-twittuh from a permanent git clone.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ver() { sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' manifest.json | head -n1; }
OLD="$(ver)"
git pull --ff-only
NEW="$(ver)"
if [ "$OLD" = "$NEW" ]; then
  echo "Version: $NEW (no version change)"
else
  echo "Updated: $OLD -> $NEW"
fi
echo "Now click Reload on the extension in chrome://extensions, or use the Reload button in the Calm panel."
