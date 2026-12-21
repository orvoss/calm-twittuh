// calm twittuh — content script.
// Finds things by shape and meaning (aria labels, engagement attributes, link targets, metric words)
// rather than X's class names, then tags them with calmx-* classes. calm.css and layout.css decide
// what to hide or restyle based on classes on <html>, so settings changes apply instantly.
(() => {
  const { DEFAULTS, THEMES, GLYPHS, NAV, merge } = globalThis.CALMX;
  const root = document.documentElement;
  try { root.dataset.calmxVersion = chrome.runtime.getManifest().version; } catch {}
  let S = DEFAULTS;
  let host, btn, frame, peekPill, toastPill, searchBtn, searchBox, searchInput;
  let open = false, searchOpen = false, hasUpdate = false, toastTimer = null;

  // ---------------------------------------------------------------- muted words
  let lastMutedRaw = null;
  let mutedRules = [];

  function compileMutedRules(raw) {
    const str = typeof raw === 'string' ? raw : '';
    if (str === lastMutedRaw) return false;
    lastMutedRaw = str;
    mutedRules = [];
    for (const line of str.split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      const reMatch = /^\/(.+)\/([gimsuy]*)$/.exec(s);
      if (reMatch) {
        try {
          mutedRules.push(new RegExp(reMatch[1], reMatch[2].replace(/[gy]/g, '')));
          continue;
        } catch {
          // fall through to literal substring match if regex is invalid
        }
      }
      mutedRules.push(s.toLowerCase());
    }
    return true;
  }

  function matchesMuted(text) {
    if (!mutedRules.length || !text) return false;
    let lower = null;
    for (const rule of mutedRules) {
      if (typeof rule === 'string') {
        if (lower === null) lower = text.toLowerCase();
        if (lower.includes(rule)) return true;
      } else if (rule.test(text)) {
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- settings → <html>
  const SPLIT_ROUTE = /^\/(messages|i\/chat|chat|settings)(\/|$)/;
  const STATUS_ROUTE = /^\/([^/]+\/status\/\d+|i\/status\/\d+)(\/|$)/;
  const FOLLOW_LIST_ROUTE = /^\/[^/]+\/(followers|following|verified_followers|followers_you_follow|subscribers)(\/|$)|^\/i\/connect_people(\/|$)/;
  const SEARCH_ROUTE = /^\/(search|explore)(\/|$)/;

  function updateRoute() {
    if (SPLIT_ROUTE.test(location.pathname)) root.dataset.calmxRoute = 'split';
    else delete root.dataset.calmxRoute;
  }

  // ---------------------------------------------------------------- first paint
  // X mounts its shell in stages. While html.calmx-boot is set, calm.css keeps the app transparent
  // (X's splash stays visible) until the layout is tagged, then it fades in already in its final
  // shape. The hold is a finite CSS animation, so the page shows even if this script fails.
  const BG_KEY = 'calmx_bg_v1';
  const BOOT_HOLD_MS = 900;   // keep in sync with calmx-hold in calm.css
  const BOOT_MAX_MS = 6000;   // pages without <main> (login, errors)
  let booting = false, bootTimer = 0, mainSeen = false;

  function beginBoot() {
    if (S.paused) return;
    booting = true;
    if (!THEMES[S.theme]?.mode) {
      // No calm theme: reuse the last background seen, so dark mode doesn't start with a white flash
      try {
        const bg = localStorage.getItem(BG_KEY);
        if (bg && /^rgb/.test(bg)) root.style.setProperty('--calmx-boot-bg', bg);
      } catch {}
    }
    root.classList.add('calmx-boot');
    bootTimer = setTimeout(endBoot, BOOT_MAX_MS);
  }

  function endBoot() {
    if (!booting) return;
    booting = false;
    clearTimeout(bootTimer);
    root.classList.remove('calmx-boot');
    root.style.removeProperty('--calmx-boot-bg');
    if (!S.paused && mainSeen) {
      root.classList.add('calmx-reveal');
      setTimeout(() => root.classList.remove('calmx-reveal'), 400);
    }
    settle();
    if (document.body) placeLauncher();
    setTimeout(rememberBackground, 1500);
  }

  function checkBoot() {
    if (!booting) return;
    const main = document.querySelector('main');
    if (!main) return;
    if (!mainSeen) {
      mainSeen = true;
      clearTimeout(bootTimer);
      bootTimer = setTimeout(endBoot, BOOT_HOLD_MS);
    }
    const needsShell = (S.layout?.wide || S.ui?.focus) && !SPLIT_ROUTE.test(location.pathname);
    if (!needsShell || document.querySelector('.calmx-shell')) endBoot();
  }

  function pageBackground() {
    for (const el of [document.body, root]) {
      const bg = el && getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) return bg;
    }
    return '';
  }
  function rememberBackground() {
    if (root.dataset.calmxMode) return;
    try { const bg = pageBackground(); if (bg) localStorage.setItem(BG_KEY, bg); } catch {}
  }

  // Early passes can run before a wrapper's children exist. Re-check once things have settled.
  let settleTimers = [];
  function settle() {
    settleTimers.forEach(clearTimeout);
    settleTimers = [400, 1500].map(ms => setTimeout(() => {
      if (S.paused || !document.body) return;
      invalidateLayoutCache();
      scanLayout(true);
      scheduleLauncher();
    }, ms));
  }

  // Start fetching the theme's typeface before any text needs it
  function preloadFonts(t) {
    for (const f of [t.font, t.display]) {
      const family = f?.split(',')[0];
      if (!family) continue;
      for (const w of [400, 700]) document.fonts?.load(`${w} 16px ${family}`).catch(() => {});
    }
  }

  function clearThemeVars() {
    for (const v of ['light', 'dark', 'accent', 'font', 'display', 'display-weight', 'size']) root.style.removeProperty('--c-' + v);
  }

  function apply() {
    const paused = !!S.paused;
    root.dataset.calmxPaused = paused ? '1' : '0';
    root.dataset.calmxLinks = S.links?.mode || 'clean';

    const keep = [...root.classList].filter(c => !/^calmx-[hunfl]+-/.test(c));

    if (paused) {
      root.className = keep.join(' ');
      endBoot();
      root.dataset.calmxBell = 'x';
      root.dataset.calmxTitle = '0';
      root.dataset.calmxClassic = '0';
      delete root.dataset.calmxTheme;
      delete root.dataset.calmxMode;
      delete root.dataset.calmxStyle;
      delete root.dataset.calmxDisplayWeight;
      clearThemeVars();
      root.style.removeProperty('--x-font-scale');
      updateRoute();
      if (btn) btn.classList.add('is-paused');
      if (searchBtn) searchBtn.style.display = 'none';
      if (searchOpen) toggleSearch(false);
      if (document.body && host) requestAnimationFrame(placeLauncher);
      return;
    }

    const cls = [];
    for (const [k, on] of Object.entries(S.metrics)) if (on) cls.push('calmx-h-' + k);
    for (const [k, on] of Object.entries(S.ui)) if (on) cls.push('calmx-u-' + k);
    for (const [k, on] of Object.entries(S.layout || {})) if (typeof on === 'boolean' && on) cls.push('calmx-l-' + k);
    for (const [k, on] of Object.entries(S.nav)) if (on) cls.push('calmx-n-' + k);
    for (const [k, on] of Object.entries(S.notifPage)) if (on && k !== 'mentionsFirst') cls.push('calmx-nf-' + k);
    root.className = [...keep, ...cls].join(' ');

    const colW = Math.max(640, Math.min(1200, Number(S.layout?.width) || 860));
    root.style.setProperty('--calmx-col-width', colW + 'px');
    const mediaVh = Math.max(45, Math.min(85, Number(S.layout?.mediaHeightVh) || 65));
    root.style.setProperty('--calmx-media-max-h', mediaVh + 'vh');
    updateRoute();

    root.dataset.calmxBell = S.bell.mode;
    root.dataset.calmxDot = S.bell.dotTone;
    root.dataset.calmxTitle = S.bell.titleCount ? '1' : '0';
    root.dataset.calmxClassic = S.layout?.classicTwitter ? '1' : '0';
    root.style.setProperty('--calmx-glyph', JSON.stringify(GLYPHS[S.bell.glyph] ?? GLYPHS.circle));

    const t = THEMES[S.theme];
    if (t && t.mode) {
      if (root.dataset.calmxTheme !== S.theme) preloadFonts(t);
      root.dataset.calmxTheme = S.theme;
      root.dataset.calmxMode = t.mode;
      root.style.setProperty('--c-light', t.light);
      root.style.setProperty('--c-dark', t.dark);
      root.style.setProperty('--c-accent', t.accent);
      root.style.setProperty('--c-font', t.font);
      root.dataset.calmxStyle = t.style || 'sans';
      if (t.display) root.style.setProperty('--c-display', t.display); else root.style.removeProperty('--c-display');
      if (t.displayWeight) { root.style.setProperty('--c-display-weight', t.displayWeight); root.dataset.calmxDisplayWeight = t.displayWeight; }
      else { root.style.removeProperty('--c-display-weight'); delete root.dataset.calmxDisplayWeight; }
      root.style.setProperty('--c-size', t.size || 1);
    } else {
      delete root.dataset.calmxTheme;
      delete root.dataset.calmxMode;
      delete root.dataset.calmxStyle;
      delete root.dataset.calmxDisplayWeight;
      clearThemeVars();
    }
    if (S.fontScale && S.fontScale !== 1) root.style.setProperty('--x-font-scale', S.fontScale, 'important');
    else root.style.removeProperty('--x-font-scale');

    if (btn) btn.classList.remove('is-paused');

    const mutedChanged = compileMutedRules(S.filters?.mutedWords);
    invalidateLayoutCache();
    fixTitle();
    if (document.body) {
      scan(document.body);
      scanInterface(true);
      scanArticles(mutedChanged);
      scanLayout(true);
      if (S.ui?.noAutoplay) pausePlayingFeedVideos();
      if (host) requestAnimationFrame(placeLauncher);
    }
  }

  // ---------------------------------------------------------------- metrics
  const COUNT = /^\s*\d[\d.,\s\u00a0\u202f]{0,12}\s*[^\s\d]{0,6}\s*$/;
  const WORD_CAT = [
    [/^(views?|näyttökertaa|katselukertaa)$/i, 'views'],
    [/^(reposts?|retweets?|quotes?|quote (posts?|tweets?)|uudelleenjulkaisua|lainausta)$/i, 'reposts'],
    [/^(likes?|tykkäystä|tykkäys)$/i, 'likes'],
    [/^(replies|reply|vastausta)$/i, 'replies'],
    [/^(bookmarks?|kirjanmerkkiä)$/i, 'bookmarks'],
    [/^(followers?|following|subscribers?|seuraajaa|seurattavaa)$/i, 'follows'],
    [/^(posts?|tweets?|julkaisua)$/i, 'posts'],
    [/^(affiliates?)$/i, 'profile'],
    [/^(members?|listeners?|votes?|jäsentä|ääntä)$/i, 'other'],
  ];
  const METRIC = /^\s*(\d[\d.,\s\u00a0\u202f]{0,12}\s*(?:[KMBkmb]|t\.|milj\.|tuh\.|mrd\.)?)\s*([^\d]{3,22}?)\s*$/;
  const ENGAGE = { reply: 'replies', retweet: 'reposts', quote: 'reposts', like: 'likes', generic: 'views', view: 'views', analytics: 'views', bookmark: 'bookmarks' };
  const LINK_CAT = [
    [/\/(verified_)?followers$|\/following$|\/followers_you_follow$|\/subscribers$/, 'follows'],
    [/\/affiliates$/, 'profile'],
    [/\/(quotes|retweets|reposts)$/, 'reposts'],
    [/\/likes$/, 'likes'],
    [/\/analytics$/, 'views'],
  ];
  const SKIP = '[lang]:not(html), [contenteditable="true"], textarea, input';
  const HEADER_NAV_SKIP = 'nav[aria-label="Footer"]';

  function tag(el, cat) {
    if (!el) return;
    const c = 'calmx-m-' + cat;
    if (!el.classList.contains(c)) el.classList.add(c);
  }

  function catFromButton(btnEl) {
    const eng = btnEl.closest('[data-engagement-action]')?.getAttribute('data-engagement-action');
    if (eng && ENGAGE[eng]) return ENGAGE[eng];
    const label = (btnEl.getAttribute('aria-label') || '') + ' ' + (btnEl.getAttribute('href') || '');
    if (/in_reply_to|repl/i.test(label)) return 'replies';
    if (/repost|retweet|quote/i.test(label)) return 'reposts';
    if (/\blike/i.test(label)) return 'likes';
    if (/view|analytics/i.test(label)) return 'views';
    if (/bookmark/i.test(label)) return 'bookmarks';
    return 'other';
  }

  function checkText(node) {
    const text = node.nodeValue;
    if (!text || !/\d/.test(text) || text.length > 40) return;
    const el = node.parentElement;
    if (!el || el.closest(SKIP) || el.closest(HEADER_NAV_SKIP)) return;
    if (el.closest('.calmx-notif, .calmx-chat')) return; // badges are handled by the bell logic

    const isCount = COUNT.test(text);

    // 1. Links to follower / quote / like lists
    if (isCount) {
      const a = el.closest('a[href]');
      if (a) {
        const href = a.getAttribute('href');
        for (const [re, cat] of LINK_CAT) if (re.test(href)) return tag(el, cat);
      }
    }

    // 2. Count inside an engagement / icon button
    if (isCount) {
      const b = el.closest('[data-engagement-action], button, [role="button"], a, [role="link"]');
      if (b && (b.hasAttribute('data-engagement-action') || b.querySelector('svg')) && b.textContent.trim().length <= 20) {
        const cat = catFromButton(b);
        tag(el, cat);
        if (cat === 'views') b.closest('[data-engagement-action], button, a')?.classList.add('calmx-viewsbtn');
        return;
      }
    }

    // 3. Number + metric word ("1.2K Views", "74.5K posts", "85 Affiliates"), in one node or split across a few
    let a = el;
    for (let i = 0; i < 4 && a; i++, a = a.parentElement) {
      const t = a.textContent;
      if (t.length > 60) break;
      const m = METRIC.exec(t);
      if (!m) continue;
      let cat = null;
      for (const [re, c] of WORD_CAT) if (re.test(m[2].trim())) { cat = c; break; }
      if (!cat) continue;
      if (cat === 'posts') cat = a.closest('aside') || location.pathname.startsWith('/explore') ? 'trends' : 'profile';
      return tag(a, cat);
    }
  }

  // ---------------------------------------------------------------- bell, chat, title
  const NOTIF_SEL = 'a[href="/notifications"], a[href^="/notifications?"], a[href="https://x.com/notifications"]';
  const CHAT_SEL = 'a[href="/messages"], a[href^="/i/chat"], a[href="/chat"], a[href="https://x.com/messages"]';
  let titleCount = 0;

  function isDotBadge(e) {
    if (e.children.length || e.textContent.trim() || e.closest('svg')) return false;
    const r = e.getBoundingClientRect();
    if (!r.width || r.width > 14 || r.height > 14) return false;
    const cs = getComputedStyle(e);
    return parseFloat(cs.borderRadius) >= r.width / 2 - 1 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
  }

  function calmLink(link, kind) {
    const cls = kind === 'notif' ? 'calmx-notif' : 'calmx-chat';
    if (!link.classList.contains(cls)) link.classList.add(cls);
    // CSS-only: classes on X's own elements, no inserted nodes (inserting into React's tree is unsafe)
    const icon = link.querySelector('svg');
    if (icon) {
      const iconCls = kind === 'notif' ? 'calmx-notif-icon' : 'calmx-chat-icon';
      if (!icon.classList.contains(iconCls)) icon.classList.add(iconCls);
      const box = icon.parentElement;
      if (box) {
        const boxKind = kind === 'notif' ? 'calmx-iconbox-notif' : 'calmx-iconbox-chat';
        if (!box.classList.contains('calmx-iconbox')) box.classList.add('calmx-iconbox');
        if (!box.classList.contains(boxKind)) box.classList.add(boxKind);
      }
    }
    let unread = false;
    for (const e of link.querySelectorAll('*')) {
      if (e.classList.contains('calmx-badge')) { unread = true; continue; }
      if (e.closest('svg')) continue;
      const own = [...e.childNodes].some(n => n.nodeType === 3 && /\d/.test(n.nodeValue));
      if (own || isDotBadge(e)) { e.classList.add('calmx-badge'); unread = true; }
    }
    if (/\d/.test(link.getAttribute('aria-label') || '')) unread = true;
    if (kind === 'notif' && titleCount > 0) unread = true;
    if (kind === 'notif' && location.pathname.startsWith('/notifications')) unread = false;
    if (link.classList.contains('calmx-unread') !== unread) link.classList.toggle('calmx-unread', unread);
  }

  function scanLinks() {
    if (S.paused || S.bell.mode === 'x') return;
    document.querySelectorAll(NOTIF_SEL).forEach(l => { if (!l.closest('main')) calmLink(l, 'notif'); });
    if (S.bell.chat) document.querySelectorAll(CHAT_SEL).forEach(l => { if (!l.closest('main')) calmLink(l, 'chat'); });
  }

  // page-world.js strips the count from X's title writes and leaves it on <html data-calmx-count>.
  function fixTitle() {
    const m = /^\((\d+)\+?\)\s*/.exec(document.title);
    titleCount = m ? +m[1] : +(root.dataset.calmxCount || 0);
  }

  // ---------------------------------------------------------------- articles (ads, reposts, quotes, mutes, exact dates)
  const cellOf = (art) => art.closest('[data-testid="cellInnerDiv"]') || art;
  const adState = new WeakMap(); // art -> { len, tries }
  const AD_LABEL_RE = /^(Ad|Promoted|Mainos|Promoted by\b.+)$/i;
  const REPOST_RE = /\b(reposted|retweeted)\b/i;

  const dateFmtSameYear = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const dateFmtOtherYear = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function formatExactTime(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return (d.getFullYear() === new Date().getFullYear() ? dateFmtSameYear : dateFmtOtherYear).format(d);
  }

  function checkArticleAd(art) {
    const cell = cellOf(art);
    if (cell.classList.contains('calmx-ad') || art.classList.contains('calmx-ad')) return;
    const textLen = art.textContent.length;
    const prev = adState.get(art);
    // Re-check if text length changed (handles late-hydrating Ad badges), up to 4 settled checks
    if (prev && prev.len === textLen && prev.tries >= 3) return;
    adState.set(art, { len: textLen, tries: prev && prev.len === textLen ? prev.tries + 1 : 1 });

    const w = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.trim();
      if (!t || t.length > 60) continue;
      if (AD_LABEL_RE.test(t) && !n.parentElement.closest('[lang]:not(html)')) {
        cell.classList.add('calmx-ad');
        return;
      }
    }
  }

  function isFocalStatusArticle(art) {
    const m = /^\/(?:[^/]+|i)\/status\/(\d+)/.exec(location.pathname);
    if (!m) return false;
    const id = m[1];
    // On a tweet detail page, the focal tweet has no link wrapping its main timestamp or matches the exact status id
    const links = art.querySelectorAll(`a[href*="/status/${id}"]`);
    if (links.length === 0) {
      // Focal tweet often has a timestamp link directly to /status/<id> or analytics link /status/<id>/analytics
      return !!art.querySelector('a[href$="/analytics"]');
    }
    return !!art.querySelector(`a[href*="/status/${id}/analytics"], a[href*="/status/${id}/likes"], a[href*="/status/${id}/retweets"]`);
  }

  function checkArticleFilters(art, forceMute) {
    const cell = cellOf(art);
    const onDetail = STATUS_ROUTE.test(location.pathname);

    // Repost detection (timeline only)
    if (!onDetail && !cell.classList.contains('calmx-is-repost')) {
      const sc = art.querySelector('[data-testid="socialContext"]');
      if (sc && REPOST_RE.test(sc.textContent)) {
        cell.classList.add('calmx-is-repost');
      }
    }

    // Quote tweet detection (timeline only)
    if (!onDetail && !cell.classList.contains('calmx-is-quote')) {
      let hasQuote = !!art.querySelector('[data-testid="quoteTweet"]');
      if (!hasQuote) {
        // X renders embedded quote tweets as a nested [role="link"] containing its own avatar or timestamp or User-Name
        const nestedLinks = art.querySelectorAll('div[role="link"][tabindex="0"]');
        for (const nl of nestedLinks) {
          if (nl.querySelector('time, [data-testid="User-Name"], [data-testid="Tweet-User-Avatar"]')) {
            hasQuote = true;
            break;
          }
        }
      }
      if (hasQuote) cell.classList.add('calmx-is-quote');
    }

    // Client-side muted words / regex
    if (mutedRules.length > 0 || forceMute) {
      if (!mutedRules.length) {
        cell.classList.remove('calmx-muted');
      } else if (!(onDetail && isFocalStatusArticle(art))) {
        let combined = '';
        for (const langEl of art.querySelectorAll('[lang]:not(html)')) {
          combined += ' ' + langEl.textContent;
        }
        cell.classList.toggle('calmx-muted', matchesMuted(combined));
      } else {
        cell.classList.remove('calmx-muted');
      }
    }

    // Exact timestamps (CSS ::after via data-calmx-time)
    if (S.ui?.exactDates) {
      for (const timeEl of art.querySelectorAll('time[datetime]:not([data-calmx-time])')) {
        const formatted = formatExactTime(timeEl.getAttribute('datetime'));
        if (formatted) timeEl.dataset.calmxTime = formatted;
      }
    }
  }

  // Media wrappers inside tweets that X caps at ~510-600px
  function tagArticleMedia(art) {
    if (!S.layout?.wide || SPLIT_ROUTE.test(location.pathname) || !art.closest('main')) return;
    art.classList.add('calmx-w-checked');
    for (const d of art.querySelectorAll('div:has(img, video)')) {
      if (d.closest('[data-post-avatar]')) continue;
      if (isNarrowCap(d, 480, 640)) d.classList.add('calmx-w-media');
    }
  }

  function scanArticles(forceMute = false) {
    if (S.paused) return;
    const arts = document.querySelectorAll('article');
    for (const art of arts) {
      checkArticleAd(art);
      checkArticleFilters(art, forceMute);
    }
    // Promoted trends / Explore items
    for (const tr of document.querySelectorAll('[data-testid="trend"]:not(.calmx-ad)')) {
      if (/\bPromoted by\b/i.test(tr.textContent)) {
        (tr.closest('[data-testid="cellInnerDiv"]') || tr).classList.add('calmx-ad');
      }
    }
  }

  // ---------------------------------------------------------------- video autoplay control
  // X re-creates / swaps the <video> element when playback starts (poster -> stream, quality switch),
  // and its play overlay is not always inside the <video>. So we remember the tweet (article) the user
  // interacted with, not just the exact element, otherwise the fresh element gets paused right away.
  const userAllowedVideos = new WeakSet();
  const userAllowedArticles = new WeakSet();
  const GESTURE_WINDOW_MS = 5000;
  let lastGesture = { article: null, at: 0 };

  function noteGesture(target) {
    if (!target || typeof target.closest !== 'function') return;
    const article = target.closest('article');
    lastGesture = { article, at: Date.now() };
    const wrap = target.closest('video, [data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="playButton"]');
    if (!wrap) return;
    if (article) userAllowedArticles.add(article);
    if (wrap.tagName === 'VIDEO') userAllowedVideos.add(wrap);
    else for (const v of wrap.querySelectorAll('video')) userAllowedVideos.add(v);
  }

  function isUserAllowed(v) {
    if (userAllowedVideos.has(v)) return true;
    const article = v.closest('article');
    if (article && userAllowedArticles.has(article)) return true;
    if (article && lastGesture.article === article && Date.now() - lastGesture.at < GESTURE_WINDOW_MS) return true;
    return false;
  }

  document.addEventListener('pointerdown', (e) => noteGesture(e.target), true);
  document.addEventListener('click', (e) => noteGesture(e.target), true);
  document.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'k') noteGesture(e.target);
  }, true);

  document.addEventListener('play', (e) => {
    if (S.paused || !S.ui?.noAutoplay) return;
    const v = e.target;
    if (!(v instanceof HTMLVideoElement)) return;
    if (!v.closest('article') || v.closest('[role="dialog"], [aria-modal="true"]')) return;
    if (isUserAllowed(v)) { userAllowedVideos.add(v); return; }
    v.pause();
  }, true);

  function pausePlayingFeedVideos() {
    for (const v of document.querySelectorAll('article video')) {
      if (isUserAllowed(v) || v.closest('[role="dialog"], [aria-modal="true"]')) continue;
      if (!v.paused) v.pause();
    }
  }

  // ---------------------------------------------------------------- interface (sidebar, inline cards, discover more, DM dock, tabs)
  const SECTIONS = [
    [/what.?s happening|trending|trends for you|today.?s news|news for you|explore/i, 'calmx-sec-trends'],
    [/who to follow|you might like|relevant people|suggested for you|creators for you/i, 'calmx-sec-follow'],
    [/premium|subscribe|upgrade|verified/i, 'calmx-sec-premium'],
    [/grok/i, 'calmx-grok'],
  ];
  const INLINE_FOLLOW_HEADING = /^(who to follow|creators for you|suggested for you|you might like)$/i;
  const DISCOVER_MORE_HEADING = /^(discover more|sourced from across x)$/i;

  function scanInlineMainCells(main) {
    const cells = main.querySelectorAll('[data-testid="cellInnerDiv"]');
    if (!cells.length) return;
    const onDetail = STATUS_ROUTE.test(location.pathname);
    const onFollowList = FOLLOW_LIST_ROUTE.test(location.pathname);
    let inDiscoverMore = false;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (inDiscoverMore) {
        cell.classList.add('calmx-discover-more');
        continue;
      }
      if (cell.querySelector('article')) continue;
      const txt = cell.textContent.trim();
      if (!txt) continue;

      // "Discover more" separator inside a status thread hides itself and all following filler cells
      if (onDetail && txt.length <= 60 && DISCOVER_MORE_HEADING.test(txt)) {
        inDiscoverMore = true;
        cell.classList.add('calmx-discover-more');
        continue;
      }

      // Inline "Who to follow" / "Creators for you" blocks injected into the main timeline
      if (!onFollowList && txt.length <= 80 && INLINE_FOLLOW_HEADING.test(txt)) {
        cell.classList.add('calmx-sec-follow');
        for (let j = i + 1; j < cells.length; j++) {
          const sib = cells[j];
          if (sib.querySelector('article')) break;
          const isFollowUser = !!sib.querySelector('[data-testid="UserCell"]');
          const isShowMore = !!sib.querySelector('a[href*="/i/connect_people"], a[href*="/i/related_users"]')
            || /^show more$/i.test(sib.textContent.trim());
          if (isFollowUser || isShowMore) {
            sib.classList.add('calmx-sec-follow');
            if (isShowMore) break;
          } else {
            break;
          }
        }
        continue;
      }

      // Inline Premium upsell cards in main
      if (txt.length <= 240 && /subscribe to premium|upgrade to premium/i.test(txt) && cell.querySelector('a[href*="/i/premium"]')) {
        cell.classList.add('calmx-sec-premium');
      }
    }
  }

  function scanInterface(force = false) {
    if (S.paused) return;
    const main = document.querySelector('main');
    let mainRight = null;

    for (const aside of document.querySelectorAll('aside:not(.calmx-aside-checked)')) {
      if (mainRight === null) mainRight = main ? main.getBoundingClientRect().right : Infinity;
      const inMainSlotRight = !!(aside.closest('.calmx-main-slot') && !aside.closest('main'));
      const r = aside.getBoundingClientRect();
      if (inMainSlotRight || r.width) {
        aside.classList.add('calmx-aside-checked');
        if (inMainSlotRight || r.left >= mainRight - 4) aside.classList.add('calmx-rightbar');
      }
    }

    // Sidebar cards by heading text
    for (const h of document.querySelectorAll('aside h2:not(.calmx-h-checked), aside h3:not(.calmx-h-checked), aside [role="heading"]:not(.calmx-h-checked)')) {
      const card = h.closest('section') || h.parentElement?.parentElement;
      if (!card || card.closest('main') || !h.textContent.trim()) continue;
      h.classList.add('calmx-h-checked');
      for (const [re, c] of SECTIONS) if (re.test(h.textContent)) { card.classList.add(c); break; }
    }

    // Left nav items by link target (outside the timeline)
    for (const a of document.querySelectorAll('a[href]:not(.calmx-nav-checked)')) {
      if (a.closest('main, article')) continue;
      a.classList.add('calmx-nav-checked');
      const href = a.getAttribute('href').replace(/^https:\/\/(x|twitter)\.com/, '');
      for (const [key, frags] of Object.entries(NAV)) {
        if (frags.some(f => href === f || href.startsWith(f + '/') || href.startsWith(f + '?'))) { a.classList.add('calmx-nav-' + key); break; }
      }
      if (/\/i\/premium|verified-choose|premium_sign_up/.test(href) && !a.className.includes('calmx-nav-')) a.classList.add('calmx-upsell');
    }

    // Grok buttons inside posts and floating
    for (const b of document.querySelectorAll('[aria-label*="Grok" i]:not(.calmx-grok), [data-icon*="grok" i]:not(.calmx-grok)')) {
      const target = b.closest('button, a, [role="button"]') || b;
      if (!target.classList.contains('calmx-grok')) target.classList.add('calmx-grok');
    }

    // Floating bottom-right Messages dock fallback (in addition to [data-testid="DMDrawer"])
    if (S.ui?.hideDmDrawer || force) {
      const layers = document.getElementById('layers');
      if (layers) {
        for (const el of layers.querySelectorAll('[data-testid="DMDrawer"], div')) {
          if (el.classList.contains('calmx-dm-drawer')) continue;
          if (el.getAttribute('data-testid') === 'DMDrawer') { el.classList.add('calmx-dm-drawer'); continue; }
          if (el.children.length > 0 && el.querySelector('h2, [role="heading"]')) {
            const h = el.querySelector('h2, [role="heading"]');
            if (h && /^messages$/i.test(h.textContent.trim())) {
              const r = el.getBoundingClientRect();
              if (r.width >= 260 && r.width <= 460 && r.bottom >= innerHeight - 12 && r.right >= innerWidth - 40) {
                el.classList.add('calmx-dm-drawer');
              }
            }
          }
        }
      }
    }

    // Home "For you" tab tagging
    if (location.pathname === '/home' && main) {
      for (const tab of main.querySelectorAll('[role="tab"]:not(.calmx-tab-foryou), [role="tablist"] a:not(.calmx-tab-foryou), [role="tablist"] button:not(.calmx-tab-foryou)')) {
        if (/^for you$/i.test(tab.textContent.trim())) {
          const item = tab.closest('[role="presentation"]') || tab;
          item.classList.add('calmx-tab-foryou');
        }
      }
    }

    // Inline timeline cards ("Who to follow", "Discover more", Premium)
    if (main) scanInlineMainCells(main);

    if (location.pathname.startsWith('/notifications')) scanNotificationsPage();
  }

  const NF = [
    [/\bliked\b|\btykkäsi/i, 'calmx-nf-like'],
    [/\breposted\b|\bretweeted\b|uudelleenjulkaisi/i, 'calmx-nf-repost'],
    [/\bfollowed you\b|alkoi seurata/i, 'calmx-nf-follow'],
  ];
  function scanNotificationsPage() {
    const main = document.querySelector('main');
    if (!main) return;
    const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue;
      if (t.length > 120) continue;
      const el = n.parentElement;
      if (!el || el.closest('[lang]:not(html), .calmx-nf-like, .calmx-nf-repost, .calmx-nf-follow')) continue;
      for (const [re, c] of NF) {
        if (!re.test(t)) continue;
        let item = el;
        while (item.parentElement && item.parentElement !== main && item.parentElement.children.length < 3) item = item.parentElement;
        if (item.parentElement && item !== main) item.classList.add(c);
        break;
      }
    }
  }

  // Click "Following" on home (always enforce when hideForYou is on, or once per visit when followingFirst is on)
  // and "Mentions" on notifications once per visit.
  let lastPath = '', tabTries = 0;
  function autoTabs() {
    if (S.paused) return;
    const path = location.pathname;

    if (path === '/home' && S.ui?.hideForYou) {
      const tabs = [...document.querySelectorAll('[role="tab"], [role="tablist"] a, [role="tablist"] button, main nav a')];
      const following = tabs.find(t => /^following$/i.test(t.textContent.trim()));
      if (following && following.getAttribute('aria-selected') !== 'true') {
        following.click();
      }
      lastPath = path;
      return;
    }

    if (path === lastPath) return;
    const want = path === '/home' && S.ui.followingFirst ? /^following$/i
      : path === '/notifications' && S.notifPage.mentionsFirst ? /^mentions$/i : null;
    if (!want) { lastPath = path; tabTries = 0; return; }
    const tab = [...document.querySelectorAll('[role="tab"], [role="tablist"] a, [role="tablist"] button, main nav a')]
      .find(t => want.test(t.textContent.trim()));
    if (!tab) return; // try again on the next mutation
    // A click can land before X has attached its handlers, so confirm it took and retry a few times
    const selected = tab.getAttribute('aria-selected');
    if (selected !== 'true') tab.click();
    if (selected === 'false' && ++tabTries < 4) { setTimeout(() => queue(null), 300); return; }
    lastPath = path;
    tabTries = 0;
  }

  // ---------------------------------------------------------------- layout (wide & classic Twitter UI)
  let layoutCache = { shell: null, leftbar: null, path: '', vw: 0, vh: 0, modeKey: '' };
  function invalidateLayoutCache() {
    layoutCache.modeKey = '';
  }

  function isNarrowCap(el, minPx, maxPx) {
    if (!el || el.classList.contains('calmx-w-expand') || el.classList.contains('calmx-w-media')) return false;
    const mw = parseFloat(getComputedStyle(el).maxWidth);
    return Number.isFinite(mw) && mw >= minPx && mw <= maxPx;
  }

  function tagPostLabel(b) {
    if (!b.classList.contains('calmx-tweet-btn')) b.classList.add('calmx-tweet-btn');
    const txt = b.textContent.trim();
    if (/^post$/i.test(txt)) {
      const leaf = [...b.querySelectorAll('span, div')].find(
        e => e.children.length === 0 && /^post$/i.test(e.textContent.trim())
      );
      if (leaf && !leaf.classList.contains('calmx-post-to-tweet')) leaf.classList.add('calmx-post-to-tweet');
    } else {
      for (const old of b.querySelectorAll('.calmx-post-to-tweet')) old.classList.remove('calmx-post-to-tweet');
    }
  }

  const CLASSIC_RENAMES = [
    [/^repost$/i, 'Retweet'],
    [/^undo repost$/i, 'Undo Retweet'],
    [/^reposts$/i, 'Retweets'],
    [/^posts$/i, 'Tweets'],
  ];

  function tagClassicLabel(el) {
    if (el.classList.contains('calmx-classic-rename')) return;
    if (el.children.length > 0 || el.closest('[lang]:not(html), [contenteditable="true"]')) return;
    const txt = el.textContent.trim();
    if (!txt || txt.length > 16) return;
    for (const [re, replacement] of CLASSIC_RENAMES) {
      if (re.test(txt)) {
        const fs = getComputedStyle(el).fontSize;
        if (fs && fs !== '0px') el.style.setProperty('--calmx-classic-fs', fs);
        el.dataset.calmxClassicLabel = replacement;
        el.classList.add('calmx-classic-rename');
        return;
      }
    }
  }

  function findHomeNavLink() {
    const homeLinks = [...document.querySelectorAll('a[href="/home"], a[href="https://x.com/home"]')]
      .filter(a => !a.closest('main'));
    return homeLinks.find(a => a.textContent.trim().length > 0)
      || homeLinks.find(a => !a.classList.contains('calmx-brand-logo') && /home/i.test(a.getAttribute('aria-label') || ''))
      || homeLinks[homeLinks.length - 1]
      || null;
  }

  function findShell(main) {
    const homeLink = findHomeNavLink();
    if (!homeLink) return null;
    const mainAncs = new Set();
    for (let cur = main.parentElement; cur && cur !== document.body; cur = cur.parentElement) {
      mainAncs.add(cur);
    }
    let leftbar = homeLink;
    let shell = null;
    while (leftbar.parentElement && leftbar.parentElement !== document.body) {
      if (mainAncs.has(leftbar.parentElement)) {
        shell = leftbar.parentElement;
        break;
      }
      leftbar = leftbar.parentElement;
    }
    if (!shell) return null;
    let mainSlot = main;
    while (mainSlot.parentElement && mainSlot.parentElement !== shell) {
      mainSlot = mainSlot.parentElement;
    }
    if (leftbar === mainSlot) return null;
    return { shell, leftbar, mainSlot, homeLink };
  }

  function lca(a, b, limit) {
    if (!a || !b) return a || b || null;
    if (a === b) return a;
    if (a.contains(b)) return a;
    if (b.contains(a)) return b;
    const ancs = new Set();
    for (let cur = a; cur && cur !== limit?.parentElement; cur = cur.parentElement) {
      ancs.add(cur);
      if (cur === limit) break;
    }
    for (let cur = b; cur && cur !== limit?.parentElement; cur = cur.parentElement) {
      if (ancs.has(cur)) return cur;
      if (cur === limit) break;
    }
    return null;
  }

  function findAccountSwitcher(scope) {
    const rootEl = scope || document;
    let acct = rootEl.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]')
      || [...rootEl.querySelectorAll('button[aria-label*="Account" i], [role="button"][aria-label*="Account" i]')].find(b => !b.closest('main, [role="dialog"]'));
    if (!acct) {
      for (const img of rootEl.querySelectorAll('img[src*="profile_images"]')) {
        if (img.closest('main, article, [role="dialog"], nav')) continue;
        const b = img.closest('button, [role="button"]');
        if (b && (scope || b.getBoundingClientRect().top > innerHeight * 0.6)) { acct = b; break; }
      }
    }
    return acct || null;
  }

  const VBAR_CLASSES = [
    'calmx-leftbar-vp',
    'calmx-leftbar-vfill',
    'calmx-leftbar-vscroll',
    'calmx-leftbar-vitem',
    'calmx-leftbar-vshrink',
    'calmx-leftbar-vspacer',
    'calmx-leftbar-vacct',
    'calmx-leftbar-vnav',
  ];

  function syncClassSet(scope, cls, targets) {
    const keep = targets instanceof Set ? targets : new Set(targets ? [targets] : []);
    for (const el of scope.querySelectorAll('.' + cls)) {
      if (!keep.has(el)) el.classList.remove(cls);
    }
    if (scope.classList.contains(cls) && !keep.has(scope)) scope.classList.remove(cls);
    for (const el of keep) {
      if (el && !el.classList.contains(cls)) el.classList.add(cls);
    }
  }

  let leftbarRO = null, observedVp = null, observedNavEl = null, vscrollEl = null, lastVpWidth = -1;
  let launcherRaf = 0;
  function scheduleLauncher() {
    if (!host || launcherRaf) return;
    launcherRaf = requestAnimationFrame(() => {
      launcherRaf = 0;
      placeLauncher();
    });
  }
  const onVScroll = () => scheduleLauncher();

  function clearLeftbarObservers() {
    if (vscrollEl) {
      vscrollEl.removeEventListener('scroll', onVScroll);
      vscrollEl = null;
    }
    if (leftbarRO) {
      if (observedVp) { leftbarRO.unobserve(observedVp); observedVp = null; }
      if (observedNavEl) { leftbarRO.unobserve(observedNavEl); observedNavEl = null; }
    }
    lastVpWidth = -1;
  }

  // Observe only the 100dvh sticky viewport wrapper and <nav> (not the document-height
  // left grid column, which resizes on every feed scroll/tweet load).
  function observeLeftbarViewport(vp, scrollEl, navEl) {
    if (scrollEl !== vscrollEl) {
      if (vscrollEl) vscrollEl.removeEventListener('scroll', onVScroll);
      vscrollEl = scrollEl || null;
      if (vscrollEl) vscrollEl.addEventListener('scroll', onVScroll, { passive: true });
    }
    if (typeof ResizeObserver !== 'function') return;
    if (!leftbarRO) {
      leftbarRO = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.target === observedVp) {
            const w = entry.contentRect.width;
            if (lastVpWidth >= 0 && Math.abs(w - lastVpWidth) > 1) {
              invalidateLayoutCache();
            }
            lastVpWidth = w;
          }
        }
        scheduleLauncher();
      });
    }
    if (vp && vp !== observedVp) {
      if (observedVp) leftbarRO.unobserve(observedVp);
      observedVp = vp;
      lastVpWidth = -1;
      leftbarRO.observe(vp);
    }
    if (navEl !== observedNavEl) {
      if (observedNavEl) leftbarRO.unobserve(observedNavEl);
      observedNavEl = navEl || null;
      if (observedNavEl) leftbarRO.observe(observedNavEl);
    }
  }

  function tagLeftbarVertical(leftbar, homeLink) {
    const clearAll = () => {
      for (const c of VBAR_CLASSES) syncClassSet(leftbar, c, null);
      clearLeftbarObservers();
    };

    let vp = null;
    for (let cur = homeLink.parentElement; cur && cur !== leftbar.parentElement; cur = cur.parentElement) {
      const pos = getComputedStyle(cur).position;
      if (pos === 'fixed' || pos === 'sticky') { vp = cur; break; }
      if (cur === leftbar) break;
    }
    if (!vp) {
      for (let cur = homeLink.parentElement; cur && cur !== leftbar; cur = cur.parentElement) {
        const r = cur.getBoundingClientRect();
        const mh = parseFloat(getComputedStyle(cur).minHeight);
        if ((r.height >= innerHeight * 0.85 && r.height <= innerHeight * 1.08)
          || (Number.isFinite(mh) && mh >= innerHeight * 0.85)) {
          vp = cur;
          break;
        }
      }
    }
    if (!vp) { clearAll(); return; }

    const acctBtn = findAccountSwitcher(leftbar);
    const hasAcctInVp = !!(acctBtn && vp.contains(acctBtn));
    const brandLogo = [...vp.querySelectorAll('a[href="/home"], a[href="https://x.com/home"], a[aria-label="X" i], a[aria-label="Twitter" i]')]
      .find(a => a !== homeLink && !a.contains(homeLink) && !homeLink.contains(a) && a.querySelector('svg') && a.textContent.trim() === '')
      || null;
    if (brandLogo && !brandLogo.classList.contains('calmx-brand-logo')) brandLogo.classList.add('calmx-brand-logo');
    const composeBtn = vp.querySelector('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"], .calmx-side-compose')
      || [...vp.querySelectorAll('a, button, [role="button"]')].find(b => /^(post|tweet|julkaise)$/i.test(b.textContent.trim()))
      || null;
    const navEl = homeLink.closest('nav');

    let scrollContainer = null;
    if (hasAcctInVp) {
      scrollContainer = lca(homeLink, acctBtn, vp);
    } else {
      let navGroup = homeLink;
      for (const node of [brandLogo, composeBtn, navEl]) {
        if (node && vp.contains(node)) navGroup = lca(navGroup, node, vp) || navGroup;
      }
      if (navGroup === vp) {
        scrollContainer = vp;
      } else {
        for (let cur = navGroup.parentElement; cur && cur !== vp.parentElement; cur = cur.parentElement) {
          const cs = getComputedStyle(cur);
          if (cs.overflowY === 'auto' || cs.overflowY === 'scroll' || /flex/.test(cs.display)) {
            scrollContainer = cur;
            break;
          }
          if (cur === vp) break;
        }
        if (!scrollContainer) scrollContainer = vp;
      }
    }
    if (!scrollContainer) { clearAll(); return; }

    const directChildren = [...scrollContainer.children];
    const acctSlot = hasAcctInVp ? directChildren.find(c => c.contains(acctBtn)) || null : null;
    const homeSlot = directChildren.find(c => c.contains(homeLink)) || null;
    if (!homeSlot || homeSlot === acctSlot) { clearAll(); return; }

    const navSlots = [];
    const spacers = new Set();
    for (const child of directChildren) {
      if (child === acctSlot) continue;
      const cs = getComputedStyle(child);
      if (cs.display === 'none' || cs.position === 'fixed' || cs.position === 'absolute') continue;
      const isEmpty = child.textContent.trim() === '' && !child.querySelector('svg, img, a, button, [role="button"]');
      if (isEmpty) spacers.add(child);
      else navSlots.push(child);
    }
    if (!navSlots.length) { clearAll(); return; }

    const fills = new Set();
    if (scrollContainer !== vp) {
      for (let cur = scrollContainer.parentElement; cur && cur !== vp && cur !== leftbar.parentElement; cur = cur.parentElement) {
        fills.add(cur);
      }
    }

    const vitems = new Set(navSlots);
    const vshrinks = new Set(navSlots.filter(el => !el.matches('a, button, [role="button"]')));
    // Wrappers between the nav slot and the links (incl. <nav>): keep them in flow and clear
    // size containment so the slot sizes naturally to its links in pure CSS.
    const vnavs = new Set();
    for (let cur = homeLink.parentElement; cur && cur !== homeSlot; cur = cur.parentElement) {
      if (cur.tagName === 'NAV' || cur.contains(navEl)) vnavs.add(cur);
    }

    syncClassSet(leftbar, 'calmx-leftbar-vp', vp);
    syncClassSet(leftbar, 'calmx-leftbar-vfill', fills);
    syncClassSet(leftbar, 'calmx-leftbar-vscroll', scrollContainer);
    syncClassSet(leftbar, 'calmx-leftbar-vitem', vitems);
    syncClassSet(leftbar, 'calmx-leftbar-vshrink', vshrinks);
    syncClassSet(leftbar, 'calmx-leftbar-vspacer', spacers);
    syncClassSet(leftbar, 'calmx-leftbar-vacct', acctSlot);
    syncClassSet(leftbar, 'calmx-leftbar-vnav', vnavs);

    observeLeftbarViewport(vp, scrollContainer, navEl && homeSlot.contains(navEl) ? navEl : homeSlot);
  }

  function tagShellAndSidebar(main, force) {
    const modeKey = `${!!S.layout?.wide}:${!!S.ui?.focus}:${!!S.layout?.minimalAccount}`;
    if (!force && layoutCache.shell?.isConnected && layoutCache.leftbar?.isConnected
      && layoutCache.path === location.pathname && layoutCache.vw === innerWidth && layoutCache.vh === innerHeight
      && layoutCache.modeKey === modeKey) {
      return;
    }

    const found = findShell(main);
    if (!found) return;
    const { shell, leftbar, mainSlot, homeLink } = found;
    shell.classList.add('calmx-shell');
    mainSlot.classList.add('calmx-main-slot');

    for (let anc = shell.parentElement; anc && anc !== document.body; anc = anc.parentElement) {
      if (anc.classList.contains('calmx-shell-wrap')) continue;
      const mw = parseFloat(getComputedStyle(anc).maxWidth);
      if (Number.isFinite(mw) && mw >= 900 && mw <= 1500) anc.classList.add('calmx-shell-wrap');
    }

    const labelEl = [...homeLink.querySelectorAll('span, div, p')].find(
      e => e.children.length === 0 && e.textContent.trim().length > 0 && !e.closest('svg')
    );
    const homeW = homeLink.getBoundingClientRect().width;
    const expanded = homeW > 84 || !!(labelEl && labelEl.getBoundingClientRect().width > 10);
    leftbar.classList.toggle('calmx-leftbar', expanded);
    leftbar.classList.toggle('calmx-leftbar-compact', !expanded);

    if (expanded) {
      for (let cur = homeLink.parentElement; cur && cur !== leftbar; cur = cur.parentElement) {
        cur.classList.add('calmx-leftbar-inner');
        if (cur.classList.contains('calmx-leftbar-fixed')) continue;
        const cs = getComputedStyle(cur);
        const w = parseFloat(cs.width);
        const mw = parseFloat(cs.minWidth);
        if (cur.parentElement === leftbar || cs.position === 'fixed' || cs.position === 'sticky'
          || (Number.isFinite(w) && w >= 195 && w <= 360) || (Number.isFinite(mw) && mw >= 195 && mw <= 360)) {
          cur.classList.add('calmx-leftbar-fixed');
        }
      }
      for (const d of leftbar.querySelectorAll('div, header, nav, aside')) {
        if (d.classList.contains('calmx-leftbar-fixed') || d.closest('a, button, [role="button"]')) continue;
        const cs = getComputedStyle(d);
        const w = parseFloat(cs.width);
        const mw = parseFloat(cs.minWidth);
        if ((Number.isFinite(w) && w >= 195 && w <= 360) || (Number.isFinite(mw) && mw >= 195 && mw <= 360)) {
          d.classList.add('calmx-leftbar-inner', 'calmx-leftbar-fixed');
        }
      }
      for (const b of leftbar.querySelectorAll('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"], a, button, [role="button"]')) {
        if (b.classList.contains('calmx-side-compose')) continue;
        if (b.matches('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"]')
          || /^(post|tweet|julkaise)$/i.test(b.textContent.trim())) {
          b.classList.add('calmx-side-compose');
        }
      }
    }

    tagLeftbarVertical(leftbar, homeLink);
    layoutCache = { shell, leftbar, path: location.pathname, vw: innerWidth, vh: innerHeight, modeKey };
  }

  const STRUCTURAL_WRAP_TAGS = new Set(['DIV', 'SECTION', 'MAIN', 'HEADER', 'NAV', 'FORM']);
  const SKIP_WRAP_ROLES = new Set(['dialog', 'menu', 'listbox', 'tooltip']);

  function hasMultiTrackGrid(el) {
    const cs = getComputedStyle(el);
    if (!cs.display.includes('grid')) return false;
    const gtc = cs.gridTemplateColumns;
    return !!gtc && gtc !== 'none' && gtc.trim().split(/\s+/).length >= 2;
  }

  // Walk structural wrappers inside the timeline column at any depth (stopping before
  // tweets, sidebars, lists of items, dialogs, and SVGs) so deep 600px caps around <ul>
  // or tab/composer wrappers expand to --calmx-col-width.
  function expandWideWrappers(scope) {
    const stack = [...scope.children];
    while (stack.length) {
      const el = stack.pop();
      const tag = el.tagName;
      if (tag === 'ARTICLE' || tag === 'ASIDE' || tag === 'SVG' || tag === 'SCRIPT' || tag === 'STYLE') continue;
      const role = el.getAttribute('role');
      if (SKIP_WRAP_ROLES.has(role) || el.getAttribute('aria-modal') === 'true') continue;
      if (!el.classList.contains('calmx-composer-flex') && isNarrowCap(el, 500, 660)) {
        el.classList.add('calmx-w-expand');
      }
      if (STRUCTURAL_WRAP_TAGS.has(tag)) {
        for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
      }
    }
  }

  let taggedComposerBox = null;
  let taggedComposerScopeW = 0;

  function scanLayout(force = false) {
    if (S.paused) return;
    updateRoute();
    const L = S.layout || {};
    const split = SPLIT_ROUTE.test(location.pathname);

    const sc = document.querySelector('[data-testid="sidebarColumn"]:not(.calmx-rightbar)');
    if (sc) sc.classList.add('calmx-rightbar');

    const main = document.querySelector('main');
    if (main && !split && (L.wide || S.ui?.focus)) {
      tagShellAndSidebar(main, force);
    }

    // 1. Wide timeline layout
    if (L.wide && !split && main) {
      let primary = main.querySelector('.calmx-primary-col, [data-testid="primaryColumn"]');
      if (!primary) {
        const onlyChild = main.children.length === 1 ? main.firstElementChild : null;
        if (onlyChild && onlyChild.tagName === 'DIV'
          && !onlyChild.querySelector('.calmx-rightbar, [data-testid="sidebarColumn"], aside')
          && onlyChild.querySelector('[role="tablist"], article, section')) {
          primary = onlyChild;
        }
      }
      if (!primary) {
        const anchor = main.querySelector('[role="tablist"], article');
        if (anchor) {
          let cur = anchor.parentElement;
          while (cur && cur !== main) {
            const mw = parseFloat(getComputedStyle(cur).maxWidth);
            if (Number.isFinite(mw) && mw >= 520 && mw <= 680
              && !cur.querySelector('.calmx-rightbar, [data-testid="sidebarColumn"], aside')) {
              primary = cur;
            }
            cur = cur.parentElement;
          }
        }
      }
      if (primary) primary.classList.add('calmx-primary-col');

      // Collapse any multi-column grid or narrow cap between primary and .calmx-main-slot
      for (let cur = (primary || main).parentElement; cur && cur !== document.body && !cur.classList.contains('calmx-shell'); cur = cur.parentElement) {
        if (!cur.classList.contains('calmx-main-slot') && !cur.classList.contains('calmx-wide-grid') && hasMultiTrackGrid(cur)) {
          cur.classList.add('calmx-wide-grid');
        }
        if (cur !== main && !cur.classList.contains('calmx-main-slot') && isNarrowCap(cur, 500, 660)) {
          cur.classList.add('calmx-w-expand');
        }
        if (cur.classList.contains('calmx-main-slot')) break;
      }

      const scope = primary || main;
      let hasNewStructural = false;
      for (const el of scope.querySelectorAll('section:not(.calmx-w-seen), ul:not(.calmx-w-seen), [role="tablist"]:not(.calmx-w-seen)')) {
        el.classList.add('calmx-w-seen');
        if (!el.closest('article, aside, [role="dialog"], [aria-modal="true"]')) hasNewStructural = true;
      }
      if (force || scope.dataset.calmxWrappersPath !== location.pathname || hasNewStructural) {
        expandWideWrappers(scope);
        scope.dataset.calmxWrappersPath = location.pathname;
      }

      // Inline composer: only re-compute when composer box mounts/changes, column width shifts, or forced
      const box = scope.querySelector('[data-testid="tweetTextarea_0"], [contenteditable="true"][role="textbox"], [contenteditable="true"]');
      const activeBox = box && !box.closest('[role="dialog"], [aria-modal="true"]') ? box : null;
      const curScopeW = activeBox ? scope.getBoundingClientRect().width : 0;
      if (force || activeBox !== taggedComposerBox || (activeBox && Math.abs(curScopeW - taggedComposerScopeW) > 40)) {
        taggedComposerBox = activeBox;
        taggedComposerScopeW = curScopeW;
        const isRowFlexSibling = (el) => {
          const p = el?.parentElement;
          if (!p || p.children.length < 2) return false;
          const pcs = getComputedStyle(p);
          if (!/flex/.test(pcs.display) || !pcs.flexDirection.startsWith('row')) return false;
          let flowSibs = 0;
          for (const c of p.children) {
            const ccs = getComputedStyle(c);
            if (ccs.display === 'none' || ccs.position === 'absolute' || ccs.position === 'fixed') continue;
            flowSibs++;
            if (flowSibs >= 2) return true;
          }
          return false;
        };

        const compSet = new Set();
        const innerSet = new Set();
        const flexSet = new Set();
        const barSet = new Set();
        const submitSet = new Set();

        if (activeBox) {
          let comp = activeBox.parentElement;
          let submit = null;
          while (comp && comp !== scope) {
            submit = comp.querySelector('[data-testid="tweetButtonInline"]')
              || [...comp.querySelectorAll('button, [role="button"]')].find(
                b => /^(post|tweet|reply)$/i.test(b.textContent.trim())
              );
            if (submit) break;
            comp = comp.parentElement;
          }
          if (comp && comp !== scope && submit) {
            if (isRowFlexSibling(comp)) flexSet.add(comp);
            else compSet.add(comp);
            const scopeRect = scope.getBoundingClientRect();
            const scopeW = scopeRect.width;
            let pAnc = comp.parentElement;
            while (pAnc && pAnc !== scope) {
              const pRect = pAnc.getBoundingClientRect();
              const pW = pRect.width;
              const gapRight = scopeRect.right - pRect.right;
              if (isNarrowCap(pAnc, 460, 660) || (scopeW > 700 && pW >= 420 && pW <= 660 && gapRight > 40)) {
                if (isRowFlexSibling(pAnc)) flexSet.add(pAnc);
                else pAnc.classList.add('calmx-w-expand');
              }
              pAnc = pAnc.parentElement;
            }
            let bar = submit.parentElement;
            while (bar && bar !== comp && bar.querySelectorAll('button, [role="button"]').length < 3) bar = bar.parentElement;
            if (bar && bar !== comp) {
              barSet.add(bar);
              let submitSlot = submit;
              while (submitSlot.parentElement && submitSlot.parentElement !== bar) submitSlot = submitSlot.parentElement;
              if (submitSlot.parentElement === bar) submitSet.add(submitSlot);
              let anc = bar.parentElement;
              while (anc && anc !== comp) {
                if (isRowFlexSibling(anc)) flexSet.add(anc);
                else innerSet.add(anc);
                anc = anc.parentElement;
              }
            }
            let tAnc = activeBox.parentElement;
            while (tAnc && tAnc !== comp) {
              if (isRowFlexSibling(tAnc)) flexSet.add(tAnc);
              else innerSet.add(tAnc);
              tAnc = tAnc.parentElement;
            }
          }
        }

        if (activeBox && !compSet.size && !flexSet.size) taggedComposerBox = null; // toolbar not mounted yet: retry

        syncClassSet(scope, 'calmx-composer', compSet);
        syncClassSet(scope, 'calmx-composer-inner', innerSet);
        syncClassSet(scope, 'calmx-composer-flex', flexSet);
        syncClassSet(scope, 'calmx-composer-bar', barSet);
        syncClassSet(scope, 'calmx-composer-submit', submitSet);
      }

      for (const art of scope.querySelectorAll('article:not(.calmx-w-checked)')) tagArticleMedia(art);
    }

    // 2. Classic Twitter look (blue bird logo, blue "Tweet" buttons, "Retweet"/"Tweets" labels)
    if (L.classicTwitter) {
      for (const a of document.querySelectorAll('a[href="/home"]:not(.calmx-brand-logo), a[href="https://x.com/home"]:not(.calmx-brand-logo)')) {
        if (a.closest('main')) continue;
        if (a.querySelector('svg') && a.textContent.trim() === '') a.classList.add('calmx-brand-logo');
      }
      for (const b of document.querySelectorAll('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"], [data-testid="tweetButtonInline"], [data-testid="tweetButton"]')) {
        tagPostLabel(b);
      }
      if (main) {
        for (const b of main.querySelectorAll('button, [role="button"]')) {
          if (b.closest('article')) continue;
          if (/^(post|tweet)$/i.test(b.textContent.trim())) tagPostLabel(b);
        }
        // Profile "Posts" tab and post-detail "Reposts" stat label
        for (const el of main.querySelectorAll('[role="tab"] span, a[href$="/retweets"] span, a[href$="/reposts"] span')) {
          tagClassicLabel(el);
        }
      }
      // Repost dropdown menu ("Repost" / "Undo repost")
      for (const el of document.querySelectorAll('[role="menuitem"] span, [role="menuitem"] div')) {
        tagClassicLabel(el);
      }
    }

    // 3. Minimal account switcher (avatar only at bottom left)
    if (L.minimalAccount) {
      const acct = findAccountSwitcher();
      if (acct && !acct.classList.contains('calmx-account-btn')) {
        acct.classList.add('calmx-account-btn');
        const img = acct.querySelector('img[src*="profile_images"]') || acct.querySelector('img');
        if (img) {
          let av = img;
          while (
            av.parentElement &&
            av.parentElement !== acct &&
            av.parentElement.textContent.trim() === '' &&
            !av.parentElement.querySelector('svg')
          ) {
            av = av.parentElement;
          }
          let cur = av;
          while (cur && cur !== acct) {
            cur.classList.add('calmx-account-keep');
            if (cur.parentElement) cur.parentElement.classList.add('calmx-account-row');
            cur = cur.parentElement;
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- scanning
  function scan(rootNode) {
    if (S.paused) return;
    if (rootNode.nodeType === Node.TEXT_NODE) checkText(rootNode);
    else if (rootNode.nodeType === Node.ELEMENT_NODE) {
      const w = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) checkText(n);
    }
  }

  // Two speeds. New nodes are handled in the frame they mount, before they are painted. The
  // page-wide pass also runs in that frame when page structure mounts, otherwise at most every 250ms.
  const STRUCTURE = 'main, nav, aside, [role="tablist"], [role="menu"], [role="dialog"], [data-testid="tweetTextarea_0"], [contenteditable="true"]';
  const GLOBAL_EVERY = 250;
  let pending = new Set(), frameQueued = false, trailing = 0, lastGlobal = -Infinity, settledPath = location.pathname;

  function globalPass() {
    clearTimeout(trailing);
    trailing = 0;
    const throttleOk = performance.now() - lastGlobal > GLOBAL_EVERY;
    lastGlobal = performance.now();
    fixTitle();
    if (!S.paused) {
      if (location.pathname !== settledPath) { settledPath = location.pathname; settle(); }
      scanLinks();
      scanInterface();
      scanArticles();
      scanLayout();
      if (throttleOk) autoTabs();
      else if (location.pathname !== lastPath) trailing = setTimeout(globalPass, GLOBAL_EVERY + 10);
    }
    checkBoot();
    if (document.body) placeLauncher();
  }

  function flush() {
    frameQueued = false;
    const batch = pending; pending = new Set();
    let structural = booting;
    if (!S.paused) {
      const arts = new Set();
      let cells = false;
      for (const n of batch) {
        if (!n.isConnected) continue;
        scan(n);
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        if (layoutCache.leftbar?.contains(n)) { invalidateLayoutCache(); structural = true; }
        const own = n.closest('article');
        if (own) { arts.add(own); continue; }
        for (const a of n.querySelectorAll('article')) arts.add(a);
        cells ||= !!n.closest('[data-testid="cellInnerDiv"]') || !!n.querySelector('[data-testid="cellInnerDiv"]');
        structural ||= n.matches(STRUCTURE) || !!n.querySelector(STRUCTURE);
      }
      for (const art of arts) {
        checkArticleAd(art);
        checkArticleFilters(art);
        tagArticleMedia(art);
      }
      if (cells && !structural) {
        const main = document.querySelector('main');
        if (main) scanInlineMainCells(main);
      }
    }
    const since = performance.now() - lastGlobal;
    if (structural || since > GLOBAL_EVERY) globalPass();
    else if (!trailing) trailing = setTimeout(globalPass, GLOBAL_EVERY + 10 - since);
  }
  function queue(n) {
    if (n) pending.add(n);
    if (!frameQueued) { frameQueued = true; requestAnimationFrame(flush); }
  }

  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') {
        const el = m.target.parentElement;
        if (el && /calmx-m-/.test(el.className) && !/\d/.test(el.textContent)) el.className = el.className.replace(/\s*calmx-m-\w+/g, '');
        queue(m.target);
      } else if (m.type === 'childList') {
        for (const n of m.addedNodes) queue(n);
        if (m.target.nodeName === 'TITLE' || m.target.nodeName === 'HEAD') queue(null);
      } else queue(null);
    }
  });

  function start() {
    scan(document.body);
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'data-calmx-count'] });
    queue(null);
  }

  // ---------------------------------------------------------------- persistent settings backup & update dot
  // Mirror settings to x.com's localStorage so preferences survive removing & re-loading unpacked ZIPs.
  const LS_KEY = 'calmx_settings_v1';
  function readBackup() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
    } catch { return null; }
  }
  function writeBackup(obj) {
    try {
      if (!obj || Object.keys(obj).length === 0) localStorage.removeItem(LS_KEY);
      else localStorage.setItem(LS_KEY, JSON.stringify(obj));
    } catch {}
  }
  function cleanStored(stored) {
    const out = {};
    for (const [k, v] of Object.entries(stored || {})) {
      if (k !== '_reset') out[k] = v;
    }
    return out;
  }

  function syncFromStorage(stored, allowRestore) {
    const raw = stored || {};
    const keys = Object.keys(raw);
    const clean = cleanStored(raw);
    if (keys.length === 0) {
      const backup = allowRestore ? readBackup() : null;
      if (backup && Object.keys(backup).length > 0) {
        S = merge(DEFAULTS, backup);
        apply();
        try { chrome.storage.sync.set(backup); } catch {}
        return;
      }
      S = DEFAULTS;
      apply();
      return;
    }
    if (Object.keys(clean).length === 0 && raw._reset) {
      writeBackup(null);
      S = DEFAULTS;
      apply();
      return;
    }
    writeBackup(clean);
    const next = merge(DEFAULTS, clean);
    // Usually identical to the backup applied at document_start: skip the second full pass
    if (JSON.stringify(next) === JSON.stringify(S)) return;
    S = next;
    apply();
  }

  function syncUpdateIndicator(cache) {
    hasUpdate = !!cache?.hasUpdate;
    if (btn) btn.classList.toggle('has-update', hasUpdate);
  }

  let EXT_ORIGIN = '';
  try { EXT_ORIGIN = chrome.runtime.getURL(''); } catch {}
  const extAlive = () => {
    try { return Boolean(chrome?.runtime?.id); } catch { return false; }
  };

  const initialBackup = readBackup();
  if (initialBackup) S = merge(DEFAULTS, initialBackup);
  beginBoot();
  apply();
  try {
    chrome.storage.sync.get(null, (stored) => syncFromStorage(stored, true));
  } catch {}
  try {
    chrome.storage.local.get('calmx_update_cache', (res) => syncUpdateIndicator(res?.calmx_update_cache));
  } catch {}
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.calmx_update_cache) {
        syncUpdateIndicator(changes.calmx_update_cache.newValue);
        return;
      }
      if (area === 'sync') {
        try { chrome.storage.sync.get(null, (stored) => syncFromStorage(stored, false)); } catch {}
      }
    });
  } catch {}

  if (document.body) start();
  else new MutationObserver((_, o) => { if (document.body) { o.disconnect(); start(); } }).observe(root, { childList: true });

  // ---------------------------------------------------------------- in-page launcher, quick search, peek pill & toast
  function buildLauncher() {
    host = document.createElement('div');
    host.id = 'calmx-root';
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = `
      <style>
        :host { all: initial; }
        .btn {
          position: fixed; z-index: 2147483000; display: none; align-items: center; gap: 20px;
          box-sizing: border-box; padding: 0 12px; border: 0; border-radius: 999px;
          background: transparent; color: inherit; cursor: pointer;
          font: inherit; text-align: left; transition: background .15s, opacity .15s;
        }
        @keyframes in { from { opacity: 0; } }
        .btn, .qsearch-btn { animation: in .28s ease; }
        .btn:hover, .btn[aria-expanded=true] { background: color-mix(in srgb, currentColor 9%, transparent); }
        .btn:focus-visible { outline: 2px solid color-mix(in srgb, currentColor 60%, transparent); outline-offset: 2px; }
        .btn .ico { position: relative; display: inline-flex; flex: none; }
        .btn svg { flex: none; width: 26px; height: 26px; }
        .btn.compact { justify-content: center; padding: 0; }
        .btn.compact .lbl { display: none; }
        .btn.is-paused { opacity: 0.55; }
        .btn.has-update .ico::after {
          content: ""; position: absolute; top: 1px; right: 0;
          width: 7px; height: 7px; border-radius: 50%;
          background: #1d9bf0; box-shadow: 0 0 0 2px rgba(0,0,0,.35);
        }
        .pop {
          position: fixed; z-index: 2147483001; display: none;
          width: 400px; border: 0; border-radius: 18px; overflow: hidden;
          box-shadow: 0 0 0 1px rgba(127,127,127,.22), 0 24px 60px -12px rgba(0,0,0,.35), 0 8px 20px -8px rgba(0,0,0,.2);
          background: transparent; color-scheme: normal;
          opacity: 0; transform: translateY(6px) scale(.985); transform-origin: left bottom;
          transition: opacity .16s ease, transform .2s cubic-bezier(.2,.8,.3,1);
        }
        .pop.on { opacity: 1; transform: none; }
        .qsearch-btn {
          position: fixed; top: 14px; right: 18px; z-index: 2147482998;
          display: none; align-items: center; gap: 8px;
          padding: 7px 12px; border-radius: 999px;
          border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
          background: color-mix(in srgb, currentColor 5%, transparent);
          backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
          color: inherit; cursor: pointer;
          font: 500 13px/1 var(--c-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
          opacity: 0.78; transition: opacity .15s, background .15s, border-color .15s;
        }
        .qsearch-btn:hover { opacity: 1; background: color-mix(in srgb, currentColor 10%, transparent); }
        .qsearch-btn svg { width: 15px; height: 15px; flex: none; }
        .qsearch-btn kbd {
          font: 500 11px/1 ui-monospace, Menlo, monospace; opacity: 0.65;
          padding: 2px 5px; border-radius: 4px;
          border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
        }
        .qsearch-box {
          position: fixed; top: 14px; right: 18px; z-index: 2147483002;
          display: none; align-items: center; gap: 8px;
          box-sizing: border-box; width: min(320px, calc(100vw - 36px));
          padding: 8px 12px; border-radius: 999px;
          border: 1px solid color-mix(in srgb, var(--qs-fg) 22%, transparent);
          background: color-mix(in srgb, var(--qs-bg) 94%, transparent); color: var(--qs-fg);
          animation: grow .18s cubic-bezier(.2,.8,.3,1); transform-origin: right center;
          backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
          box-shadow: 0 12px 32px rgba(0,0,0,.35);
          font: 14px/1.3 var(--c-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
        }
        @keyframes grow { from { opacity: 0; transform: scale(.94); } }
        .qsearch-box:focus-within { border-color: var(--qs-accent); }
        .qsearch-box svg { width: 16px; height: 16px; opacity: 0.65; flex: none; }
        .qsearch-box input {
          flex: 1; min-width: 0; border: 0; outline: 0; background: transparent;
          color: inherit; font: inherit;
        }
        .qsearch-box input::-webkit-search-cancel-button { display: none; }
        .pill {
          animation: in .16s ease;
          position: fixed; bottom: 16px; right: 18px; z-index: 2147483003;
          display: none; align-items: center; gap: 6px;
          padding: 6px 12px; border-radius: 999px;
          background: rgba(18, 18, 20, 0.88); color: #f5f5f5;
          border: 1px solid rgba(255,255,255,.14);
          backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
          font: 500 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          pointer-events: none;
        }
        .pill .dot { width: 6px; height: 6px; border-radius: 50%; background: #1d9bf0; }
        @media (prefers-reduced-motion: reduce) { .pop { transition: none; } .btn, .qsearch-btn, .qsearch-box, .pill { animation: none; } }
      </style>
      <button class="btn" part="btn" aria-label="calm twittuh settings" aria-expanded="false" title="calm twittuh">
        <span class="ico">
          <svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
            <circle cx="13" cy="13" r="9.2"/>
            <path d="M5.6 15.6h14.8M8.4 19h9.2"/>
          </svg>
        </span>
        <span class="lbl">Calm</span>
      </button>
      <iframe class="pop" title="calm twittuh settings"></iframe>
      <button class="qsearch-btn" aria-label="Search X" title="Quick search (/)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>
        </svg>
        <span>Search</span>
        <kbd>/</kbd>
      </button>
      <form class="qsearch-box" role="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>
        </svg>
        <input type="search" placeholder="Search, or @name" aria-label="Search X, or type @name to open a profile" title="Enter: top results. Shift+Enter: latest." autocomplete="off" spellcheck="false" />
      </form>
      <div class="pill" id="peekPill"><span class="dot"></span><span>Peeking at numbers</span></div>
      <div class="pill" id="toastPill"></div>`;

    btn = sh.querySelector('.btn');
    frame = sh.querySelector('.pop');
    searchBtn = sh.querySelector('.qsearch-btn');
    searchBox = sh.querySelector('.qsearch-box');
    searchInput = searchBox.querySelector('input');
    peekPill = sh.querySelector('#peekPill');
    toastPill = sh.querySelector('#toastPill');

    btn.classList.toggle('has-update', hasUpdate);
    btn.classList.toggle('is-paused', !!S.paused);
    btn.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });

    searchBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleSearch(true); });
    searchBox.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = searchInput.value.trim();
      toggleSearch(false);
      if (!q) return;
      goSearch(q, false);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); toggleSearch(false); }
      else if (e.key === 'Enter' && e.shiftKey && !e.isComposing) {
        e.preventDefault();
        const q = searchInput.value.trim();
        toggleSearch(false);
        if (q) goSearch(q, true);
      }
    });
    // Load the panel as soon as the pointer heads for the button, so it opens filled in
    btn.addEventListener('pointerenter', loadPanel);
    btn.addEventListener('focus', loadPanel);

    root.append(host);
  }

  // "@name" opens the profile, anything else searches (latest = newest posts first)
  function goSearch(q, latest) {
    const handle = /^@(\w{1,15})$/.exec(q);
    location.assign(handle ? '/' + handle[1]
      : '/search?q=' + encodeURIComponent(q) + '&src=typed_query' + (latest ? '&f=live' : ''));
  }

  // Judge by what X is showing, not the OS setting: the two often differ
  function pageIsLight() {
    if (root.dataset.calmxMode) return root.dataset.calmxMode === 'light';
    const [r, g, b] = (pageBackground().match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    return r * 0.299 + g * 0.587 + b * 0.114 > 140;
  }

  function loadPanel() {
    if (frame.src) return true;
    if (!extAlive()) return false;
    try {
      frame.src = chrome.runtime.getURL('panel.html?embed&page=' + (pageIsLight() ? 'light' : 'dark'));
      return true;
    } catch { return false; }
  }

  function showToast(msg) {
    if (!toastPill) return;
    toastPill.textContent = msg;
    toastPill.style.display = 'inline-flex';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastPill.style.display = 'none'; }, 1600);
  }

  function toggleSearch(force) {
    if (!searchBox || !searchBtn) return;
    searchOpen = force ?? !searchOpen;
    if (searchOpen) {
      const themed = !S.paused && THEMES[S.theme]?.mode ? THEMES[S.theme] : null;
      const light = pageIsLight();
      const pal = themed || { light: '#f7f9f9', dark: '#16181c', accent: '#1d9bf0' };
      searchBox.style.setProperty('--qs-bg', light ? pal.light : pal.dark);
      searchBox.style.setProperty('--qs-fg', light ? pal.dark : pal.light);
      searchBox.style.setProperty('--qs-accent', pal.accent);
      // Stay inside the empty space beside the timeline when it is wide enough
      const right = document.querySelector('main')?.getBoundingClientRect().right;
      const gap = right ? innerWidth - right - 36 : 0;
      searchBox.style.width = gap >= 200 && gap < 320 ? gap + 'px' : '';
      searchBtn.style.display = 'none';
      searchBox.style.display = 'flex';
      searchInput.value = '';
      requestAnimationFrame(() => searchInput.focus());
    } else {
      searchBox.style.display = 'none';
      placeQuickSearch();
    }
  }

  function placeQuickSearch() {
    if (!searchBtn || !searchBox) return;
    const rightHidden = !S.paused && (S.layout?.wide || S.ui?.focus) && !SPLIT_ROUTE.test(location.pathname);
    const want = rightHidden && S.layout?.quickSearch !== false && !SEARCH_ROUTE.test(location.pathname);
    if (!want || searchOpen) {
      if (!searchOpen) searchBtn.style.display = 'none';
      return;
    }
    // Hide when viewport has little empty space on the right or a modal covers it
    const main = document.querySelector('main');
    const rightGap = main ? innerWidth - main.getBoundingClientRect().right : 0;
    const modalOpen = MEDIA_MODAL_ROUTE.test(location.pathname)
      || [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].some(d => d.getBoundingClientRect().width > 200);
    if (rightGap < 120 || modalOpen) {
      searchBtn.style.display = 'none';
      return;
    }
    searchBtn.style.color = getComputedStyle(document.body).color;
    searchBtn.style.display = 'inline-flex';
  }

  function togglePanel(force) {
    const next = force ?? !open;
    if (next && !loadPanel()) {
      showToast('Extension reloaded. Refresh the page.');
      return;
    }
    open = next;
    btn.setAttribute('aria-expanded', open);
    if (open) {
      frame.style.display = 'block';
      placeLauncher();
      requestAnimationFrame(() => frame.classList.add('on'));
    } else {
      frame.classList.remove('on');
      setTimeout(() => { if (!open) frame.style.display = 'none'; }, 180);
    }
  }

  function findMenu() {
    const home = findHomeNavLink();
    if (!home) return null;
    let list = home.parentElement;
    while (list && list.querySelectorAll('a[href], button').length < 6) list = list.parentElement;
    if (!list) return null;
    const items = [...list.querySelectorAll('a[href], button')].filter(e => {
      if (e.classList.contains('calmx-brand-logo')) return false;
      const r = e.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent).trim();
      return r.width > 30 && r.height > 30 && r.height < 80 && e.querySelector('svg')
        && !/^(post|tweet|julkaise)$/i.test(name) && !/compose/.test(e.getAttribute('href') || '');
    });
    const homeR = home.getBoundingClientRect();
    const sameColumn = items.filter(e => Math.abs(e.getBoundingClientRect().left - homeR.left) < 24);
    const last = sameColumn.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).pop();
    return last ? { home, last } : null;
  }

  const MEDIA_MODAL_ROUTE = /\/(photo|video|media)\/\d+(\/|$)|\/i\/display(\/|$)/;

  function isCoveredByModal(rect, menuNode) {
    if (MEDIA_MODAL_ROUTE.test(location.pathname)) return true;
    const vw = innerWidth, vh = innerHeight;
    for (const dlg of document.querySelectorAll('[role="dialog"], [aria-modal="true"]')) {
      const dr = dlg.getBoundingClientRect();
      if (dr.width < 100 || dr.height < 100) continue;
      const coversViewport = dr.width >= vw * 0.75 && dr.height >= vh * 0.75;
      const overlapsBtn = rect.left < dr.right && rect.right > dr.left && rect.top < dr.bottom && rect.bottom > dr.top;
      if (coversViewport || overlapsBtn) return true;
    }
    if (menuNode && typeof document.elementsFromPoint === 'function') {
      const cx = Math.max(0, Math.min(vw - 1, rect.left + Math.min(24, rect.width / 2)));
      const cy = Math.max(0, Math.min(vh - 1, rect.top + rect.height / 2));
      const top = document.elementsFromPoint(cx, cy).find(el => el !== host && !host.contains(el));
      if (top) {
        if (top.closest('[role="dialog"], [aria-modal="true"]')) return true;
        const layers = document.getElementById('layers');
        if (layers && layers.contains(top) && !layers.contains(menuNode)) return true;
      }
    }
    return false;
  }

  let lastMoreEl = null;

  function setBtnStyle(prop, val) {
    if (btn.style[prop] !== val) btn.style[prop] = val;
  }

  function placeLauncher() {
    if (!host || !host.isConnected) buildLauncher();
    if (booting) return; // appears with the page, not ahead of it
    const m = findMenu();
    const vh = innerHeight, vw = innerWidth;
    let b;
    if (m) {
      const r = m.last.getBoundingClientRect();
      const label = [...m.home.querySelectorAll('span, div, p')].find(
        e => e.children.length === 0 && e.textContent.trim().length > 0 && !e.closest('svg')
      ) || m.home.querySelector('span, div:not(:has(svg))');
      const cs = getComputedStyle(label || m.home);
      setBtnStyle('color', getComputedStyle(m.home).color);
      setBtnStyle('fontFamily', cs.fontFamily);
      setBtnStyle('fontSize', cs.fontSize);
      const labelVisible = m.home.getBoundingClientRect().width > 84
        || !!(label && label.textContent.trim().length > 0 && label.getBoundingClientRect().width > 10);
      const compact = !labelVisible;
      let movedMore = false;
      if (lastMoreEl && lastMoreEl !== m.last) {
        lastMoreEl.classList.remove('calmx-more');
        movedMore = true;
      }
      lastMoreEl = m.last;
      const addedMore = !m.last.classList.contains('calmx-more');
      if (addedMore) m.last.classList.add('calmx-more');
      const gap = Math.round(r.height + 8) + 'px';
      const prevGap = root.style.getPropertyValue('--calmx-gap');
      if (prevGap !== gap) root.style.setProperty('--calmx-gap', gap);
      const rNow = (addedMore || movedMore || prevGap !== gap) ? m.last.getBoundingClientRect() : r;
      if (btn.classList.contains('compact') !== compact) btn.classList.toggle('compact', compact);
      b = {
        left: rNow.left,
        top: rNow.bottom + 4,
        width: compact ? rNow.height : Math.min(Math.max(rNow.width, 116), 156),
        height: rNow.height,
      };
    } else {
      if (!btn.classList.contains('compact')) btn.classList.add('compact');
      setBtnStyle('color', getComputedStyle(document.body).color);
      b = { left: 16, top: vh - 66, width: 50, height: 50 };
    }

    if (b.top + b.height <= 0 || b.top >= vh
      || isCoveredByModal({ left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height, width: b.width, height: b.height }, m?.last)) {
      setBtnStyle('display', 'none');
      if (open) togglePanel(false);
      placeQuickSearch();
      return;
    }

    setBtnStyle('display', 'flex');
    setBtnStyle('left', b.left + 'px');
    setBtnStyle('top', b.top + 'px');
    setBtnStyle('width', b.width + 'px');
    setBtnStyle('height', b.height + 'px');

    if (open) {
      const W = Math.min(400, vw - 24), H = Math.min(760, vh - 32);
      let left = b.left + b.width + 12;
      if (left + W > vw - 12) left = Math.max(12, vw - W - 12);
      const top = Math.max(16, Math.min(b.top + b.height - H, vh - H - 16));
      Object.assign(frame.style, { left: left + 'px', top: top + 'px', width: W + 'px', height: H + 'px' });
    }

    placeQuickSearch();
  }

  function isEditable(el) {
    if (!el || typeof el.closest !== 'function') return false;
    return !!el.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
  }

  addEventListener('resize', () => {
    invalidateLayoutCache();
    scanLayout(true);
    if (host) placeLauncher();
  });
  addEventListener('popstate', () => {
    invalidateLayoutCache();
    scanLayout(true);
    if (host) requestAnimationFrame(placeLauncher);
  });
  addEventListener('click', () => {
    if (host) requestAnimationFrame(placeLauncher);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (searchOpen) toggleSearch(false);
      else if (open) togglePanel(false);
      else if (host) requestAnimationFrame(placeLauncher);
      return;
    }
    if (isEditable(e.target) || (host && e.composedPath().includes(host))) return;

    // Quick search shortcut ("/") when right sidebar is hidden
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey
      && !S.paused && (S.layout?.wide || S.ui?.focus) && S.layout?.quickSearch !== false
      && !SPLIT_ROUTE.test(location.pathname) && !SEARCH_ROUTE.test(location.pathname)) {
      e.preventDefault();
      e.stopPropagation();
      toggleSearch(true);
      return;
    }

    // Master pause toggle (Alt+Shift+P)
    if (e.altKey && e.shiftKey && e.code === 'KeyP') {
      e.preventDefault();
      const next = !S.paused;
      S = merge(S, { paused: next });
      try { chrome.storage.sync.set({ paused: next }); } catch {}
      apply();
      showToast(next ? 'Calm paused' : 'Calm resumed');
      return;
    }

    // Peek at hidden numbers (hold Alt+Shift+M)
    if (!S.paused && e.altKey && e.shiftKey && e.code === 'KeyM') {
      e.preventDefault();
      root.classList.add('calmx-peek');
      if (peekPill) peekPill.style.display = 'inline-flex';
    }
  });
  addEventListener('keyup', () => {
    root.classList.remove('calmx-peek');
    if (peekPill) peekPill.style.display = 'none';
  });
  addEventListener('blur', () => {
    root.classList.remove('calmx-peek');
    if (peekPill) peekPill.style.display = 'none';
  });
  addEventListener('mousedown', (e) => {
    const inHost = e.composedPath().includes(host);
    if (open && !inHost) togglePanel(false);
    if (searchOpen && !inHost) toggleSearch(false);
  }, true);
  addEventListener('message', (e) => {
    if (!EXT_ORIGIN || e.origin + '/' !== EXT_ORIGIN) return;
    if (e.data?.calmx === 'close') togglePanel(false);
    else if (e.data?.calmx === 'reset') writeBackup(null);
    else if (e.data?.calmx === 'width') {
      const colW = Math.max(640, Math.min(1200, Number(e.data.value) || 860));
      root.style.setProperty('--calmx-col-width', colW + 'px');
      if (host) requestAnimationFrame(placeLauncher);
    } else if (e.data?.calmx === 'mediaHeight') {
      const vh = Math.max(45, Math.min(85, Number(e.data.value) || 65));
      root.style.setProperty('--calmx-media-max-h', vh + 'vh');
    }
  });
})();
