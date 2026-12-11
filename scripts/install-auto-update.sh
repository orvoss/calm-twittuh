#!/usr/bin/env bash
# One-time setup: run scripts/update.sh at login and every hour, so new releases
# apply automatically. No sudo needed.
#   macOS: a launchd agent.  Linux: a systemd user timer.
# Usage: scripts/install-auto-update.sh [--uninstall]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="com.orvoss.calm-twittuh.update"
UNINSTALL=0; [ "${1:-}" = --uninstall ] && UNINSTALL=1
chmod +x "$ROOT/scripts/update.sh"

if [ "$(uname)" = "Darwin" ]; then
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  if [ "$UNINSTALL" = 1 ]; then rm -f "$PLIST"; echo "Auto-update removed."; exit 0; fi
  mkdir -p "$(dirname "$PLIST")"
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$ROOT/scripts/update.sh</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>3600</integer>
  <key>StandardOutPath</key><string>/tmp/calm-twittuh-update.log</string>
  <key>StandardErrorPath</key><string>/tmp/calm-twittuh-update.log</string>
</dict></plist>
PLIST
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  echo "Auto-update installed (launchd, hourly + at login). Log: /tmp/calm-twittuh-update.log"
  exit 0
fi

UNIT="$HOME/.config/systemd/user"
systemctl --user disable --now calm-twittuh-update.timer 2>/dev/null || true
if [ "$UNINSTALL" = 1 ]; then
  rm -f "$UNIT/calm-twittuh-update.service" "$UNIT/calm-twittuh-update.timer"
  systemctl --user daemon-reload; echo "Auto-update removed."; exit 0
fi
mkdir -p "$UNIT"
cat > "$UNIT/calm-twittuh-update.service" <<UNIT
[Unit]
Description=Update calm-twittuh
[Service]
Type=oneshot
ExecStart=/bin/bash "$ROOT/scripts/update.sh"
UNIT
cat > "$UNIT/calm-twittuh-update.timer" <<UNIT
[Unit]
Description=Update calm-twittuh hourly
[Timer]
OnStartupSec=2min
OnUnitActiveSec=1h
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now calm-twittuh-update.timer
echo "Auto-update installed (systemd user timer, hourly). Log: journalctl --user -u calm-twittuh-update"
