# calm x

A Chrome extension that lets you use the X web client with your cognitive sovereignty intact. Inspired by and extrapolated from [yusukesaitoh/calm-twitter](https://github.com/yusukesaitoh/calm-twitter), which recently stopped working after X shipped a UI update.

- **Hides engagement metrics.** Replies, reposts, likes, views, bookmarks, follower counts, profile post counts and trend counts can each be turned off separately. Hold <kbd>Alt</kbd><kbd>Shift</kbd><kbd>M</kbd> to peek.
- **Quiets the notification bell.** The bell becomes a small symbol with one unassuming dot when something's there, never a number. The count also goes from the tab title and the installed-app badge.
- **Filters the notifications page.** "Liked your post" and "reposted your post" can be hidden, leaving replies and mentions.
- **Cleans up the interface.** You can hide trends, "Who to follow", Premium upsells, Grok, ads and verified badges, and turn on focus mode. You can also choose which left-menu links to remove.
- **Adds reading themes.** Twelve themes use bundled open-source typefaces: Editorial, Evening paper, Library, Moss, Nocturne, Gallery, Swiss, Riso, Dusk, Mono, Mono night and Blueprint.

Settings live in a control panel. Open it from the **Calm** item under X's left menu or from the extension's toolbar icon.

## Install

1. Clone this repo.
2. Open `chrome://extensions`and turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.

## How it works

X ships UI changes often, so nothing here depends on X's generated class names.

- **Metrics** are found by shape and meaning. That includes the `data-engagement-action` attributes, aria labels, links to follower and quote lists, and numbers next to metric words. `content.js` tags them with `calmx-m-*` classes, and `calm.css` hides whichever categories are switched off.
- **Themes** redefine X's own design tokens (`--x-bg-primary`, `--x-neutral-*`, `--x-blue-*`, …) from a handful of palette variables. `tokens.css` holds that mapping and `themes.css` holds the typography.
- **The tab title** is filtered in the page's own JS world (`page-world.js`). X re-asserts its title whenever it changes. So the filter removes the count on write and hands X back its own value on read. Otherwise the two fight and freeze the page.
- **The in-page button and popover** live in a shadow root outside X's React tree.

## Fonts

All fonts are bundled from [Fontsource](https://fontsource.org) under the SIL Open Font License. Licenses are in `fonts/licenses/`.
