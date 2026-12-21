# calm twittuh

A fork of [lauriparonen/calm-x](https://github.com/lauriparonen/calm-x) — a Chrome extension that lets you use the X web client with your cognitive sovereignty intact — extended with an optional wide classic Twitter UI, OLED Twitter themes, and a self-updating install.

- **Wide classic Twitter UI.** Toggle **Wide timeline** to drop the right sidebar and cleanly align the feed, composer toolbar, engagement bar, and media cards. Column width is adjustable (640–1100px). With the sidebar gone, a **quick search button** (or <kbd>/</kbd>) stands in for it: <kbd>Enter</kbd> searches, <kbd>Shift</kbd><kbd>Enter</kbd> shows latest posts, and `@name` opens a profile. Optionally cap tall media with a max-height. **Classic Twitter look** brings back the blue bird logo and favicon, a "/ Twitter" tab title, blue "Tweet" buttons, and "Tweet", "Retweet" and "Tweets" labels. **Minimal account button** reduces the bottom-left switcher to an avatar.
- **Hides engagement metrics.** Replies, reposts, likes, views, bookmarks, follower counts, profile post counts and trend counts can each be turned off separately. Hold <kbd>Alt</kbd><kbd>Shift</kbd><kbd>M</kbd> to peek; a small floating indicator shows while you do. **Master Pause** (<kbd>Alt</kbd><kbd>Shift</kbd><kbd>P</kbd>, or the panel's **Pause** button) switches every change off at once.
- **Quiets the notification bell.** The bell becomes a small symbol with one unassuming dot when something's there, never a number. The count also goes from the tab title and the installed-app badge.
- **Filters the notifications page.** "Liked your post", "reposted your post" and "followed you" can be hidden, leaving replies and mentions.
- **Controls feed and media.**
  - Hide the "For you" tab (lock to Following) and the "Discover more" filler under threads.
  - Hide "Who to follow" (inline and sidebar), ads (including late-hydrating ones), promoted trends, and reposts or quotes in the timeline.
  - Pause video autoplay, hide the bottom-right Messages dock, and show exact timestamps.
  - Mute keywords or `/regex/` patterns client-side.
  - Clean copied links: strip tracking parameters, or rewrite post links to `fxtwitter` or `vxtwitter`.
- **Cleans up the interface.** You can also hide trends, Premium upsells, Grok and verified badges, turn on focus mode, and choose which left-menu links to remove.
- **Adds reading themes.** Fourteen themes use bundled open-source typefaces: **Twitter Black** (OLED), **Twitter Dim** (dark blue), Editorial, Evening paper, Library, Moss, Nocturne, Gallery, Swiss, Riso, Dusk, Mono, Mono night and Blueprint.
- **Backs up your settings.** Export or import them as JSON. They're also mirrored automatically into `x.com`'s `localStorage`, so they survive removing and re-loading the extension.

Settings live in a control panel with five tabs (Look, Quiet, Feed, Tidy, More) and a **Find a setting** box. Open it from the **Calm** item under X's left menu or from the extension's toolbar icon.

## Install & Updating

First install: clone this repo, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the folder. Then turn on automatic updates once on that machine:

```sh
scripts/install-auto-update.sh          # macOS / Linux (no sudo)
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-auto-update.ps1   # Windows (no admin)
```

This runs `scripts/update.*` at login and every hour (launchd / systemd user timer / Task Scheduler). It does a `git pull` for a git clone, otherwise it downloads the latest release ZIP and copies it over the folder. The extension sees the new version on disk within a minute and reloads itself. Refresh open x.com tabs to pick it up. The panel shows **Auto-update on, checked …** when the job is running. On macOS, keep the folder outside Desktop, Documents and Downloads, which background jobs can't read without Full Disk Access. Remove it with `--uninstall` / `-Uninstall`.

The other ways to stay current:

### 1. One permanent clone (recommended)

Keep a single `git clone` folder and never remove or reinstall the extension. To update, pull and reload:

```sh
./scripts/update.sh      # macOS / Linux
```

```powershell
.\scripts\update.ps1     # Windows
```

Both run `git pull --ff-only` and print the old and new version. Then click **Reload** in the Calm panel (under **Updates & backup**).

### 2. In-panel update checker

The panel checks GitHub Releases (falling back to `main`'s `manifest.json`) and shows a subtle blue dot on the Calm launcher when a newer version is out. **Download update** saves the release ZIP (`calm-twittuh-vX.Y.Z.zip`) to Downloads, reveals it in Finder / File Explorer and opens `chrome://extensions`: unzip it (double-click on macOS) and pick the folder with **Load unpacked**. (Chrome renames individually downloaded `.js`/`.json` files to `.txt`, so the update has to come as a ZIP.) It replaces the old install (same extension ID), so settings carry over.

### 3. Silent background updates (optional)

Releases published from a `v*` tag attach a signed `.crx` and `updates.xml` when the repo has a `CRX_PRIVATE_KEY` secret (otherwise only the ZIP). A one-time policy script lets Chrome install and update from them without any clicks:

```sh
sudo scripts/install-chrome-policy.sh --force-install    # macOS / Linux
```

```powershell
.\scripts\install-chrome-policy.ps1 -ForceInstall        # Windows, elevated
```

Without `--force-install` / `-ForceInstall` it only allowlists the extension and GitHub as an install source. Add `--browser chromium` on Linux or macOS for Chromium, and `--uninstall` / `-Uninstall` to undo. Restart the browser and check `chrome://policy`.

## How it works

X ships UI changes often, so nothing here depends on X's generated class names.

- **Metrics** are found by shape and meaning. That includes the `data-engagement-action` attributes, aria labels, links to follower and quote lists, and numbers next to metric words. `content.js` tags them with `calmx-m-*` classes, and `calm.css` hides whichever categories are switched off.
- **First paint.** Settings are applied at `document_start` from the `localStorage` mirror. New nodes are tagged in the frame they mount, and the app is held transparent (900ms at most, enforced in CSS) until the layout is ready, then fades in.
- **Themes** redefine X's own design tokens (`--x-bg-primary`, `--x-neutral-*`, `--x-blue-*`, …) from a handful of palette variables. `tokens.css` holds that mapping and `themes.css` holds the typography. `layout.css` handles the wide layout.
- **The tab title, favicon and copied links** are handled in the page's own JS world (`page-world.js`). X re-asserts its title whenever it changes. So the filter removes the count on write (and applies the classic "/ Twitter" title and favicon) and hands X back its own value on read. Otherwise the two fight and freeze the page. The same script cleans or rewrites links on copy.
- **The in-page button and popover** live in a shadow root outside X's React tree.

## Fonts

All fonts are bundled from [Fontsource](https://fontsource.org) under the SIL Open Font License. Licenses are in `fonts/licenses/`.
