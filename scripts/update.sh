#!/usr/bin/env bash
# Update calm-twittuh in place to the latest GitHub release.
# - git clone: git pull --ff-only
# - otherwise: download the release ZIP and copy it over this folder (manifest.json last)
# The extension notices the new manifest version and reloads itself within a minute.
# Writes auto-update.json (shown in the panel). Run by the scheduled job from
# scripts/install-auto-update.sh, or by hand.
set -euo pipefail
REPO="orvoss/calm-twittuh"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ver() { sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${1:-manifest.json}" | head -n1; }
status() {
  printf '{"checkedAt":%s000,"result":"%s","version":"%s"}\n' "$(date +%s)" "$1" "$(ver)" > auto-update.json.tmp
  mv -f auto-update.json.tmp auto-update.json
}
trap 'status error' ERR

OLD="$(ver)"
if [ -d .git ]; then
  git pull --ff-only -q
else
  TAG="$(curl -fsS "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
  LATEST="${TAG#v}"
  [ -n "$LATEST" ] || { echo "Could not read latest release" >&2; false; }
  if [ "$LATEST" != "$OLD" ]; then
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"; status error' ERR
    curl -fsSL -o "$TMP/u.zip" "https://github.com/$REPO/releases/download/$TAG/calm-twittuh-v$LATEST.zip"
    mkdir "$TMP/x" && (cd "$TMP/x" && unzip -q ../u.zip)
    [ "$(ver "$TMP/x/manifest.json")" = "$LATEST" ] || { echo "ZIP has unexpected contents" >&2; false; }
    mv "$TMP/x/manifest.json" "$TMP/manifest.json"
    cp -R "$TMP/x/." "$ROOT/"
    cp "$TMP/manifest.json" "$ROOT/manifest.json"
    rm -rf "$TMP"
  fi
fi
NEW="$(ver)"
if [ "$OLD" = "$NEW" ]; then echo "Version: $NEW (up to date)"; status current
else echo "Updated: $OLD -> $NEW (the extension reloads itself within a minute)"; status "updated from $OLD"; fi
