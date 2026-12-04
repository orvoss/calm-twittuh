#!/usr/bin/env bash
# Optional one-time helper: let Chrome/Chromium on Linux or macOS install and
# silently auto-update calm-twittuh from GitHub Releases (.crx + updates.xml).
#
# Usage:
#   sudo scripts/install-chrome-policy.sh [--force-install] [--id EXT_ID] [--browser chrome|chromium]
#   sudo scripts/install-chrome-policy.sh --uninstall
#
# Always sets ExtensionInstallAllowlist and ExtensionInstallSources.
# With --force-install it also sets ExtensionInstallForcelist (installs and
# updates automatically, and the user cannot remove it).
# Requires a release built with the CRX_PRIVATE_KEY secret (updates.xml present).
set -euo pipefail

EXT_ID="fbohjdaiodgboajpekklkeabiabdpccb"   # computed from manifest.json "key"
UPDATE_URL="https://github.com/orvoss/calm-twittuh/releases/latest/download/updates.xml"
SOURCES=("https://github.com/orvoss/calm-twittuh/*" "https://objects.githubusercontent.com/*")
FORCE=0; UNINSTALL=0; BROWSER=chrome

while [ $# -gt 0 ]; do
  case "$1" in
    --force-install) FORCE=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --id) EXT_ID="${2:?}"; shift ;;
    --browser) BROWSER="${2:?}"; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

if [ "$(uname)" = "Darwin" ]; then
  DOMAIN="com.google.Chrome"; [ "$BROWSER" = chromium ] && DOMAIN="org.chromium.Chromium"
  if [ "$UNINSTALL" = 1 ]; then
    for k in ExtensionInstallAllowlist ExtensionInstallSources ExtensionInstallForcelist; do
      defaults delete "$DOMAIN" "$k" 2>/dev/null || true
    done
    echo "Removed calm-twittuh policies. Restart the browser."; exit 0
  fi
  defaults write "$DOMAIN" ExtensionInstallAllowlist -array "$EXT_ID"
  defaults write "$DOMAIN" ExtensionInstallSources -array "${SOURCES[@]}"
  [ "$FORCE" = 1 ] && defaults write "$DOMAIN" ExtensionInstallForcelist -array "$EXT_ID;$UPDATE_URL"
  echo "Policies written for $DOMAIN. Restart the browser and check chrome://policy."
  exit 0
fi

# Linux
DIR="/etc/opt/chrome/policies/managed"
[ "$BROWSER" = chromium ] && DIR="/etc/chromium/policies/managed"
FILE="$DIR/calm-twittuh.json"
if [ "$UNINSTALL" = 1 ]; then
  rm -f "$FILE"; echo "Removed $FILE. Restart the browser."; exit 0
fi
mkdir -p "$DIR"
FORCE_JSON=""
[ "$FORCE" = 1 ] && FORCE_JSON=$',\n  "ExtensionInstallForcelist": ["'"$EXT_ID;$UPDATE_URL"'"]'
cat > "$FILE" <<JSON
{
  "ExtensionInstallAllowlist": ["$EXT_ID"],
  "ExtensionInstallSources": ["${SOURCES[0]}", "${SOURCES[1]}"]$FORCE_JSON
}
JSON
chmod 644 "$FILE"
echo "Wrote $FILE. Restart the browser and check chrome://policy."
