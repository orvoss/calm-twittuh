// calm x — content script.
// Finds things by shape and meaning (aria labels, engagement attributes, link targets, metric words)
// rather than X's class names, then tags them with calmx-* classes. calm.css decides what to hide
// based on the classes the current settings put on <html>, so settings changes apply instantly.
(() => {
  const { DEFAULTS, THEMES, GLYPHS, NAV, merge } = globalThis.CALMX;
  const root = document.documentElement;
  let S = DEFAULTS;
  let host, btn, frame, open = false;

  // ---------------------------------------------------------------- settings → <html>
  const SPLIT_ROUTE = /^\/(messages|i\/chat|chat|settings)(\/|$)/;
  function updateRoute() {
    if (SPLIT_ROUTE.test(location.pathname)) root.dataset.calmxRoute = 'split';
    else delete root.dataset.calmxRoute;
  }

  function apply() {
    const cls = [];
    for (const [k, on] of Object.entries(S.metrics)) if (on) cls.push('calmx-h-' + k);
    for (const [k, on] of Object.entries(S.ui)) if (on) cls.push('calmx-u-' + k);
    for (const [k, on] of Object.entries(S.layout || {})) if (typeof on === 'boolean' && on) cls.push('calmx-l-' + k);
    for (const [k, on] of Object.entries(S.nav)) if (on) cls.push('calmx-n-' + k);
    for (const [k, on] of Object.entries(S.notifPage)) if (on && k !== 'mentionsFirst') cls.push('calmx-nf-' + k);
    const keep = [...root.classList].filter(c => !/^calmx-[hunfl]+-/.test(c));
    root.className = [...keep, ...cls].join(' ');

    const colW = Math.max(640, Math.min(1200, Number(S.layout?.width) || 860));
    root.style.setProperty('--calmx-col-width', colW + 'px');
    updateRoute();

    root.dataset.calmxBell = S.bell.mode;
    root.dataset.calmxDot = S.bell.dotTone;
    root.dataset.calmxTitle = S.bell.titleCount ? '1' : '0';
    root.style.setProperty('--calmx-glyph', JSON.stringify(GLYPHS[S.bell.glyph] ?? GLYPHS.circle));

    const t = THEMES[S.theme];
    if (t && t.mode) {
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
    }
    if (S.fontScale && S.fontScale !== 1) root.style.setProperty('--x-font-scale', S.fontScale, 'important');
    else root.style.removeProperty('--x-font-scale');

    fixTitle();
    if (document.body) {
      scan(document.body);
      scanLayout();
      if (host) requestAnimationFrame(placeLauncher);
    }
  }

  // ---------------------------------------------------------------- metrics
  const COUNT = /^\s*\d[\d.,\s  ]{0,12}\s*[^\s\d]{0,6}\s*$/;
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
  const METRIC = /^\s*(\d[\d.,\s  ]{0,12}\s*(?:[KMBkmb]|t\.|milj\.|tuh\.|mrd\.)?)\s*([^\d]{3,22}?)\s*$/;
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

  function catFromButton(btn) {
    const eng = btn.closest('[data-engagement-action]')?.getAttribute('data-engagement-action');
    if (eng && ENGAGE[eng]) return ENGAGE[eng];
    const label = (btn.getAttribute('aria-label') || '') + ' ' + (btn.getAttribute('href') || '');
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
      const btn = el.closest('[data-engagement-action], button, [role="button"], a, [role="link"]');
      if (btn && (btn.hasAttribute('data-engagement-action') || btn.querySelector('svg')) && btn.textContent.trim().length <= 20) {
        const cat = catFromButton(btn);
        tag(el, cat);
        if (cat === 'views') btn.closest('[data-engagement-action], button, a')?.classList.add('calmx-viewsbtn');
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

  // ---------------------------------------------------------------- bell, chat, title, favicon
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
    link.classList.add(kind === 'notif' ? 'calmx-notif' : 'calmx-chat');
    // CSS-only: classes on X's own elements, no inserted nodes (inserting into React's tree is unsafe)
    const icon = link.querySelector('svg');
    if (icon) {
      icon.classList.add(kind === 'notif' ? 'calmx-notif-icon' : 'calmx-chat-icon');
      const box = icon.parentElement;
      if (box) box.classList.add('calmx-iconbox', kind === 'notif' ? 'calmx-iconbox-notif' : 'calmx-iconbox-chat');
    }
    // Tag badges: any number in the link, or a tiny filled circle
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
    link.classList.toggle('calmx-unread', unread);
  }

  function scanLinks() {
    const calm = S.bell.mode !== 'x';
    if (!calm) return;
    document.querySelectorAll(NOTIF_SEL).forEach(l => { if (!l.closest('main')) calmLink(l, 'notif'); });
    if (S.bell.chat) document.querySelectorAll(CHAT_SEL).forEach(l => { if (!l.closest('main')) calmLink(l, 'chat'); });
  }

  // page-world.js strips the count from X's title writes and leaves it on <html data-calmx-count>.
  // Never write the title or favicon from here: X re-asserts them, and any fight freezes the page.
  function fixTitle() {
    const m = /^\((\d+)\+?\)\s*/.exec(document.title);
    titleCount = m ? +m[1] : +(root.dataset.calmxCount || 0);
  }

  // ---------------------------------------------------------------- interface
  const SECTIONS = [
    [/what.?s happening|trending|trends for you|today.?s news|news for you|explore/i, 'calmx-sec-trends'],
    [/who to follow|you might like|relevant people|suggested for you/i, 'calmx-sec-follow'],
    [/premium|subscribe|upgrade|verified/i, 'calmx-sec-premium'],
    [/grok/i, 'calmx-grok'],
  ];

  function scanInterface() {
    const main = document.querySelector('main');
    const mainRight = main ? main.getBoundingClientRect().right : Infinity;

    for (const aside of document.querySelectorAll('aside')) {
      const r = aside.getBoundingClientRect();
      if (r.width && r.left >= mainRight - 4) aside.classList.add('calmx-rightbar');
    }
    // Sidebar cards by heading text
    for (const h of document.querySelectorAll('aside h2, aside h3, aside [role="heading"]')) {
      const card = h.closest('section') || h.parentElement?.parentElement;
      if (!card || card.closest('main')) continue;
      for (const [re, c] of SECTIONS) if (re.test(h.textContent)) { card.classList.add(c); break; }
    }
    // Left nav items by link target (outside the timeline)
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.closest('main, article')) continue;
      const href = a.getAttribute('href').replace(/^https:\/\/(x|twitter)\.com/, '');
      for (const [key, frags] of Object.entries(NAV)) {
        if (frags.some(f => href === f || href.startsWith(f + '/') || href.startsWith(f + '?'))) { a.classList.add('calmx-nav-' + key); break; }
      }
      if (/\/i\/premium|verified-choose|premium_sign_up/.test(href) && !a.className.includes('calmx-nav-')) a.classList.add('calmx-upsell');
    }
    // Grok buttons inside posts and floating
    for (const b of document.querySelectorAll('[aria-label*="Grok" i], [data-icon*="grok" i]')) {
      (b.closest('button, a, [role="button"]') || b).classList.add('calmx-grok');
    }
    // Ads
    for (const art of document.querySelectorAll('article:not(.calmx-adchecked)')) {
      art.classList.add('calmx-adchecked');
      const w = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
      let n, isAd = false;
      while ((n = w.nextNode())) { const t = n.nodeValue.trim(); if ((t === 'Ad' || t === 'Promoted' || t === 'Mainos') && !n.parentElement.closest('[lang]:not(html)')) { isAd = true; break; } }
      if (isAd) art.classList.add('calmx-ad');
    }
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
        // Climb to the list item: the ancestor whose parent holds several siblings
        let item = el;
        while (item.parentElement && item.parentElement !== main && item.parentElement.children.length < 3) item = item.parentElement;
        if (item.parentElement && item !== main) item.classList.add(c);
        break;
      }
    }
  }

  // Click "Following" on home / "Mentions" on notifications once per visit
  let lastPath = '';
  function autoTabs() {
    if (location.pathname === lastPath) return;
    const path = location.pathname;
    const want = path === '/home' && S.ui.followingFirst ? /^following$/i
      : path === '/notifications' && S.notifPage.mentionsFirst ? /^mentions$/i : null;
    if (!want) { lastPath = path; return; }
    const tab = [...document.querySelectorAll('[role="tab"], [role="tablist"] a, [role="tablist"] button, main nav a')]
      .find(t => want.test(t.textContent.trim()));
    if (!tab) return; // try again on the next mutation
    lastPath = path;
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
  }

  // ---------------------------------------------------------------- layout (wide & classic Twitter UI)
  function isNarrowCap(el, minPx, maxPx) {
    if (!el || el.classList.contains('calmx-w-expand') || el.classList.contains('calmx-w-media')) return false;
    const mw = parseFloat(getComputedStyle(el).maxWidth);
    return Number.isFinite(mw) && mw >= minPx && mw <= maxPx;
  }

  function tagPostLabel(btn) {
    btn.classList.add('calmx-tweet-btn');
    const txt = btn.textContent.trim();
    if (/^post$/i.test(txt)) {
      // Find the innermost span/div holding the "Post" label so React's text node stays intact
      const leaf = [...btn.querySelectorAll('span, div')].find(
        e => e.children.length === 0 && /^post$/i.test(e.textContent.trim())
      );
      if (leaf) leaf.classList.add('calmx-post-to-tweet');
    } else {
      for (const old of btn.querySelectorAll('.calmx-post-to-tweet')) old.classList.remove('calmx-post-to-tweet');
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
        const btn = img.closest('button, [role="button"]');
        if (btn && (scope || btn.getBoundingClientRect().top > innerHeight * 0.6)) { acct = btn; break; }
      }
    }
    return acct || null;
  }

  const VBAR_CLASSES = [
    'calmx-leftbar-vp',
    'calmx-leftbar-vfill',
    'calmx-leftbar-vscroll',
    'calmx-leftbar-vstack',
    'calmx-leftbar-vitem',
    'calmx-leftbar-vshrink',
    'calmx-leftbar-vfirst',
    'calmx-leftbar-vlast',
    'calmx-leftbar-vspacer',
    'calmx-leftbar-vacct',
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

  let leftbarRO = null, observedLeftbar = null, observedNavEl = null, vscrollEl = null;
  const onVScroll = () => { if (host) requestAnimationFrame(placeLauncher); };

  function observeLeftbar(el) {
    if (!el || el === observedLeftbar || typeof ResizeObserver !== 'function') return;
    if (!leftbarRO) leftbarRO = new ResizeObserver(() => { if (host) requestAnimationFrame(placeLauncher); });
    if (observedLeftbar) leftbarRO.unobserve(observedLeftbar);
    observedLeftbar = el;
    leftbarRO.observe(el);
  }

  function observeVScroll(scrollEl, navEl) {
    if (scrollEl !== vscrollEl) {
      if (vscrollEl) vscrollEl.removeEventListener('scroll', onVScroll);
      vscrollEl = scrollEl || null;
      if (vscrollEl) vscrollEl.addEventListener('scroll', onVScroll, { passive: true });
    }
    if (navEl && navEl !== observedNavEl && typeof ResizeObserver === 'function') {
      if (!leftbarRO) leftbarRO = new ResizeObserver(() => { if (host) requestAnimationFrame(placeLauncher); });
      if (observedNavEl) leftbarRO.unobserve(observedNavEl);
      observedNavEl = navEl;
      leftbarRO.observe(navEl);
    }
  }

  function tagLeftbarVertical(leftbar, homeLink) {
    const clearAll = () => { for (const c of VBAR_CLASSES) syncClassSet(leftbar, c, null); };

    // 1. Find the viewport-height pinned wrapper (fixed/sticky) holding homeLink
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

    // 2. Locate key landmarks inside vp
    const acctBtn = findAccountSwitcher(leftbar);
    const hasAcctInVp = !!(acctBtn && vp.contains(acctBtn));
    const brandLogo = [...vp.querySelectorAll('a[href="/home"], a[href="https://x.com/home"], a[aria-label="X" i], a[aria-label="Twitter" i]')]
      .find(a => a !== homeLink && !a.contains(homeLink) && !homeLink.contains(a) && a.querySelector('svg') && a.textContent.trim() === '')
      || null;
    const composeBtn = vp.querySelector('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"], .calmx-side-compose')
      || [...vp.querySelectorAll('a, button, [role="button"]')].find(b => /^(post|tweet|julkaise)$/i.test(b.textContent.trim()))
      || null;
    const navEl = homeLink.closest('nav');

    // 3. Find the vertical flex/scroll container holding the nav stack (+ optional account slot)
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

    // 4. Identify direct children of scrollContainer: nav stack, spacers, and optional account slot
    const directChildren = [...scrollContainer.children];
    const acctSlot = hasAcctInVp ? directChildren.find(c => c.contains(acctBtn)) || null : null;
    const scrollHomeSlot = directChildren.find(c => c.contains(homeLink)) || null;
    if (!scrollHomeSlot || scrollHomeSlot === acctSlot) { clearAll(); return; }

    // Keep the Twitter/X brand logo pinned at its normal top position and center the nav items below it.
    let stackContainer = scrollContainer;
    const vstacks = new Set();
    let logoSlot = null;

    if (brandLogo && scrollContainer.contains(brandLogo)) {
      const logoHomeLca = lca(brandLogo, homeLink, scrollContainer);
      const validLca = logoHomeLca
        && scrollContainer.contains(logoHomeLca)
        && (logoHomeLca === scrollContainer || !hasAcctInVp || !logoHomeLca.contains(acctBtn))
        && (!composeBtn || !scrollContainer.contains(composeBtn) || (acctSlot && acctSlot.contains(composeBtn)) || logoHomeLca.contains(composeBtn));
      if (validLca) {
        const lcaChildren = [...logoHomeLca.children];
        const candLogo = lcaChildren.find(c => c.contains(brandLogo)) || null;
        const candHome = lcaChildren.find(c => c.contains(homeLink)) || null;
        if (candLogo && candHome && candLogo !== candHome
          && lcaChildren.indexOf(candLogo) < lcaChildren.indexOf(candHome)) {
          stackContainer = logoHomeLca;
          logoSlot = candLogo;
          for (let cur = stackContainer; cur && cur !== scrollContainer && cur !== leftbar.parentElement; cur = cur.parentElement) {
            vstacks.add(cur);
          }
        }
      }
    }

    const spacers = new Set();
    const vitems = new Set();
    const vshrinks = new Set();

    if (stackContainer !== scrollContainer) {
      for (const child of directChildren) {
        if (child === acctSlot || child === scrollHomeSlot) continue;
        const cs = getComputedStyle(child);
        if (cs.display === 'none' || cs.position === 'fixed' || cs.position === 'absolute') continue;
        const isEmpty = child.textContent.trim() === '' && !child.querySelector('svg, img, a, button, [role="button"]');
        if (isEmpty) spacers.add(child);
        else vitems.add(child);
      }
    }

    const stackChildren = [...stackContainer.children];
    const logoIdx = logoSlot ? stackChildren.indexOf(logoSlot) : -1;
    const centeredSlots = [];
    for (let i = 0; i < stackChildren.length; i++) {
      const child = stackChildren[i];
      if (child === acctSlot) continue;
      const cs = getComputedStyle(child);
      if (cs.display === 'none' || cs.position === 'fixed' || cs.position === 'absolute') continue;
      const isEmpty = child.textContent.trim() === '' && !child.querySelector('svg, img, a, button, [role="button"]');
      if (isEmpty) {
        spacers.add(child);
        continue;
      }
      vitems.add(child);
      if (!child.matches('a, button, [role="button"]')) vshrinks.add(child);
      if (logoIdx !== -1 && i <= logoIdx) continue;
      centeredSlots.push(child);
    }
    if (!centeredSlots.length) { clearAll(); return; }

    // 5. Collect intermediate wrappers strictly between vp and scrollContainer
    const fills = new Set();
    for (let cur = scrollContainer.parentElement; cur && cur !== vp && cur !== leftbar.parentElement; cur = cur.parentElement) {
      fills.add(cur);
    }

    syncClassSet(leftbar, 'calmx-leftbar-vp', vp);
    syncClassSet(leftbar, 'calmx-leftbar-vfill', fills);
    syncClassSet(leftbar, 'calmx-leftbar-vscroll', scrollContainer);
    syncClassSet(leftbar, 'calmx-leftbar-vstack', vstacks);
    syncClassSet(leftbar, 'calmx-leftbar-vitem', vitems);
    syncClassSet(leftbar, 'calmx-leftbar-vshrink', vshrinks);
    syncClassSet(leftbar, 'calmx-leftbar-vfirst', centeredSlots[0]);
    syncClassSet(leftbar, 'calmx-leftbar-vlast', centeredSlots[centeredSlots.length - 1]);
    syncClassSet(leftbar, 'calmx-leftbar-vspacer', spacers);
    syncClassSet(leftbar, 'calmx-leftbar-vacct', acctSlot);

    observeVScroll(scrollContainer, centeredSlots[0]);
  }

  function tagShellAndSidebar(main) {
    const found = findShell(main);
    if (!found) return;
    const { shell, leftbar, mainSlot, homeLink } = found;
    shell.classList.add('calmx-shell');
    mainSlot.classList.add('calmx-main-slot');
    observeLeftbar(leftbar);

    // Uncap any centered ancestor of shell that restricts full-width layout
    for (let anc = shell.parentElement; anc && anc !== document.body; anc = anc.parentElement) {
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
      // Constrain every structural wrapper from homeLink up to leftbar (including fixed/sticky inner columns)
      for (let cur = homeLink.parentElement; cur && cur !== leftbar; cur = cur.parentElement) {
        cur.classList.add('calmx-leftbar-inner');
        const cs = getComputedStyle(cur);
        const w = parseFloat(cs.width);
        const mw = parseFloat(cs.minWidth);
        if (cur.parentElement === leftbar || cs.position === 'fixed' || cs.position === 'sticky'
          || (Number.isFinite(w) && w >= 195 && w <= 360) || (Number.isFinite(mw) && mw >= 195 && mw <= 360)) {
          cur.classList.add('calmx-leftbar-fixed');
        }
      }
      // Also catch any sibling wrappers inside leftbar with X's fixed ~275px width
      for (const d of leftbar.querySelectorAll('div, header, nav, aside')) {
        if (d.closest('a, button, [role="button"]')) continue;
        if (d.classList.contains('calmx-leftbar-fixed')) continue;
        const cs = getComputedStyle(d);
        const w = parseFloat(cs.width);
        const mw = parseFloat(cs.minWidth);
        if ((Number.isFinite(w) && w >= 195 && w <= 360) || (Number.isFinite(mw) && mw >= 195 && mw <= 360)) {
          d.classList.add('calmx-leftbar-inner', 'calmx-leftbar-fixed');
        }
      }
      // Tag the sidebar Post/Tweet button independently of classicTwitter so its width always matches the compact sidebar
      for (const b of leftbar.querySelectorAll('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"], a, button, [role="button"]')) {
        if (b.matches('a[href="/compose/post"], a[href="/compose/tweet"], [data-testid="SideNav_NewTweet_Button"]')
          || /^(post|tweet|julkaise)$/i.test(b.textContent.trim())) {
          b.classList.add('calmx-side-compose');
        }
      }
    }

    tagLeftbarVertical(leftbar, homeLink);
  }

  function scanLayout() {
    updateRoute();
    const L = S.layout || {};
    const split = SPLIT_ROUTE.test(location.pathname);

    // Always tag classic sidebarColumn fallback so Focus / Wide both hide it
    const sc = document.querySelector('[data-testid="sidebarColumn"]');
    if (sc) sc.classList.add('calmx-rightbar');

    const main = document.querySelector('main');
    // Tag outer flex shell & left sidebar for both Wide timeline and Focus mode
    if (main && !split && (L.wide || S.ui?.focus)) {
      tagShellAndSidebar(main);
    }

    // 1. Wide timeline layout
    if (L.wide && !split && main) {
      let primary = main.querySelector('[data-testid="primaryColumn"]');
      if (!primary) {
        const anchor = main.querySelector('[role="tablist"], article');
        if (anchor) {
          let cur = anchor.parentElement;
          while (cur && cur !== main) {
            const mw = parseFloat(getComputedStyle(cur).maxWidth);
            if (Number.isFinite(mw) && mw >= 520 && mw <= 680) primary = cur;
            cur = cur.parentElement;
          }
        }
      }
      if (primary) primary.classList.add('calmx-primary-col');

      // Expand any width-capped structural wrappers inside main (never modals/dialogs)
      const scope = primary || main;
      for (const el of scope.querySelectorAll(':scope > div, :scope > div > div, :scope > section, [role="tablist"]')) {
        if (el.closest('[role="dialog"], [aria-modal="true"], article, aside')) continue;
        if (isNarrowCap(el, 500, 660)) el.classList.add('calmx-w-expand');
      }

      // Inline composer: remove inner width caps and align toolbar icons left + Post/Tweet right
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

      const box = scope.querySelector('[data-testid="tweetTextarea_0"], [contenteditable="true"][role="textbox"], [contenteditable="true"]');
      if (box && !box.closest('[role="dialog"], [aria-modal="true"]')) {
        let comp = box.parentElement;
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
          // Expand any narrow-capped ancestor between comp and scope (without touching avatar-indented columns that already reach the right edge)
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
          // Climb from submit to the toolbar row that holds both the icon buttons and the submit button
          let bar = submit.parentElement;
          while (bar && bar !== comp && bar.querySelectorAll('button, [role="button"]').length < 3) bar = bar.parentElement;
          if (bar && bar !== comp) {
            barSet.add(bar);
            // Tag the direct child of bar containing submit so margin-left: auto pushes it flush right
            let submitSlot = submit;
            while (submitSlot.parentElement && submitSlot.parentElement !== bar) submitSlot = submitSlot.parentElement;
            if (submitSlot.parentElement === bar) submitSet.add(submitSlot);
            // Expand every ancestor between bar and comp so nothing caps the toolbar width
            let anc = bar.parentElement;
            while (anc && anc !== comp) {
              if (isRowFlexSibling(anc)) flexSet.add(anc);
              else innerSet.add(anc);
              anc = anc.parentElement;
            }
          }
          // Also expand ancestors of the textbox up to comp
          let tAnc = box.parentElement;
          while (tAnc && tAnc !== comp) {
            if (isRowFlexSibling(tAnc)) flexSet.add(tAnc);
            else innerSet.add(tAnc);
            tAnc = tAnc.parentElement;
          }
        }
      }

      syncClassSet(scope, 'calmx-composer', compSet);
      syncClassSet(scope, 'calmx-composer-inner', innerSet);
      syncClassSet(scope, 'calmx-composer-flex', flexSet);
      syncClassSet(scope, 'calmx-composer-bar', barSet);
      syncClassSet(scope, 'calmx-composer-submit', submitSet);

      // Media wrappers inside tweets that X caps at ~510-600px
      for (const art of scope.querySelectorAll('article:not(.calmx-w-checked)')) {
        art.classList.add('calmx-w-checked');
        for (const d of art.querySelectorAll('div')) {
          if (d.closest('[data-post-avatar]')) continue;
          if (!d.querySelector('img, video')) continue;
          if (isNarrowCap(d, 480, 640)) d.classList.add('calmx-w-media');
        }
      }
    }

    // 2. Classic Twitter look (blue bird logo, blue "Tweet" buttons, classic blue accents)
    if (L.classicTwitter) {
      for (const a of document.querySelectorAll('a[href="/home"], a[href="https://x.com/home"]')) {
        if (a.closest('main')) continue;
        // Brand logo has an svg and no visible nav text label (distinct from the "Home" nav item)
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
      }
    }

    // 3. Minimal account switcher (avatar only at bottom left)
    if (L.minimalAccount) {
      const acct = findAccountSwitcher();
      if (acct) {
        acct.classList.add('calmx-account-btn');
        const img = acct.querySelector('img[src*="profile_images"]') || acct.querySelector('img');
        if (img) {
          // Climb to the highest avatar-only wrapper (no text and no svg) inside acct
          let av = img;
          while (
            av.parentElement &&
            av.parentElement !== acct &&
            av.parentElement.textContent.trim() === '' &&
            !av.parentElement.querySelector('svg')
          ) {
            av = av.parentElement;
          }
          // Walk from av up to acct, marking the kept path at every level so name, @handle, and "..." all hide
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
    if (rootNode.nodeType === Node.TEXT_NODE) checkText(rootNode);
    else if (rootNode.nodeType === Node.ELEMENT_NODE) {
      const w = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) checkText(n);
    }
  }

  let pending = new Set(), queued = false, lastGlobal = 0;
  function flush() {
    queued = false;
    const batch = pending; pending = new Set();
    for (const n of batch) if (n.isConnected) scan(n);
    const now = performance.now();
    if (now - lastGlobal > 250) {
      lastGlobal = now;
      fixTitle(); scanLinks(); scanInterface(); scanLayout(); autoTabs(); if (document.body) placeLauncher();
    } else if (!queued) { queued = true; setTimeout(flush, 260); }
  }
  function queue(n) {
    if (n) pending.add(n);
    if (!queued) { queued = true; requestAnimationFrame(flush); }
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
  // ---------------------------------------------------------------- persistent settings backup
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
    S = merge(DEFAULTS, clean);
    apply();
  }

  const initialBackup = readBackup();
  if (initialBackup) S = merge(DEFAULTS, initialBackup);
  apply(); // saved backup or defaults immediately, before storage answers
  chrome.storage.sync.get(null, (stored) => syncFromStorage(stored, true));
  chrome.storage.onChanged.addListener(() => {
    chrome.storage.sync.get(null, (stored) => syncFromStorage(stored, false));
  });

  if (document.body) start();
  else new MutationObserver((_, o) => { if (document.body) { o.disconnect(); start(); } }).observe(root, { childList: true });

  // ---------------------------------------------------------------- in-page launcher
  // A "Calm" item that sits under X's left menu and opens the panel in a popover.
  // It lives in its own shadow root on <html>, positioned over the menu, so nothing is
  // inserted into X's React tree.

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
          font: inherit; text-align: left; transition: background .15s;
        }
        .btn:hover, .btn[aria-expanded=true] { background: color-mix(in srgb, currentColor 9%, transparent); }
        .btn:focus-visible { outline: 2px solid color-mix(in srgb, currentColor 60%, transparent); outline-offset: 2px; }
        .btn svg { flex: none; width: 26px; height: 26px; }
        .btn.compact { justify-content: center; padding: 0; }
        .btn.compact .lbl { display: none; }
        .pop {
          position: fixed; z-index: 2147483001; display: none;
          width: 400px; border: 0; border-radius: 18px; overflow: hidden;
          box-shadow: 0 0 0 1px rgba(127,127,127,.22), 0 24px 60px -12px rgba(0,0,0,.35), 0 8px 20px -8px rgba(0,0,0,.2);
          background: transparent; color-scheme: normal;
          opacity: 0; transform: translateY(6px) scale(.985); transform-origin: left bottom;
          transition: opacity .16s ease, transform .2s cubic-bezier(.2,.8,.3,1);
        }
        .pop.on { opacity: 1; transform: none; }
        @media (prefers-reduced-motion: reduce) { .pop { transition: none; } }
      </style>
      <button class="btn" part="btn" aria-label="calm x settings" aria-expanded="false" title="calm x">
        <svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
          <circle cx="13" cy="13" r="9.2"/>
          <path d="M5.6 15.6h14.8M8.4 19h9.2"/>
        </svg>
        <span class="lbl">Calm</span>
      </button>
      <iframe class="pop" title="calm x settings"></iframe>`;
    btn = sh.querySelector('.btn');
    frame = sh.querySelector('.pop');
    btn.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    root.append(host);
  }

  function togglePanel(force) {
    open = force ?? !open;
    btn.setAttribute('aria-expanded', open);
    if (open) {
      if (!frame.src) frame.src = chrome.runtime.getURL('panel.html?embed');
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
    // Climb to the container holding the whole menu (several links/buttons)
    let list = home.parentElement;
    while (list && list.querySelectorAll('a[href], button').length < 6) list = list.parentElement;
    if (!list) return null;
    const items = [...list.querySelectorAll('a[href], button')].filter(e => {
      if (e.classList.contains('calmx-brand-logo')) return false;
      const r = e.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent).trim();
      // Menu items have an icon; skip the Post / compose button
      return r.width > 30 && r.height > 30 && r.height < 80 && e.querySelector('svg')
        && !/^(post|tweet|julkaise)$/i.test(name) && !/compose/.test(e.getAttribute('href') || '');
    });
    // The last menu-sized item ("More") that sits above the Post button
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

  function placeLauncher() {
    if (!host || !host.isConnected) buildLauncher();
    const m = findMenu();
    const vh = innerHeight, vw = innerWidth;
    let b;
    if (m) {
      const r = m.last.getBoundingClientRect();
      const label = [...m.home.querySelectorAll('span, div, p')].find(
        e => e.children.length === 0 && e.textContent.trim().length > 0 && !e.closest('svg')
      ) || m.home.querySelector('span, div:not(:has(svg))');
      const cs = getComputedStyle(label || m.home);
      btn.style.color = getComputedStyle(m.home).color;
      btn.style.fontFamily = cs.fontFamily;
      btn.style.fontSize = cs.fontSize;
      const labelVisible = m.home.getBoundingClientRect().width > 84
        || !!(label && label.textContent.trim().length > 0 && label.getBoundingClientRect().width > 10);
      const compact = !labelVisible;
      // Open up a slot under the last menu item so the Post button moves down instead of being covered
      const addedMore = !m.last.classList.contains('calmx-more');
      if (addedMore) m.last.classList.add('calmx-more');
      const gap = Math.round(r.height + 8) + 'px';
      const prevGap = root.style.getPropertyValue('--calmx-gap');
      if (prevGap !== gap) root.style.setProperty('--calmx-gap', gap);
      const rNow = (addedMore || prevGap !== gap) ? m.last.getBoundingClientRect() : r;
      btn.classList.toggle('compact', compact);
      b = {
        left: rNow.left,
        top: rNow.bottom + 4,
        width: compact ? rNow.height : Math.min(Math.max(rNow.width, 116), 156),
        height: rNow.height,
      };
    } else {
      btn.classList.add('compact');
      btn.style.color = getComputedStyle(document.body).color;
      b = { left: 16, top: vh - 66, width: 50, height: 50 };
    }

    if (b.top + b.height <= 0 || b.top >= vh
      || isCoveredByModal({ left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height, width: b.width, height: b.height }, m?.last)) {
      btn.style.display = 'none';
      if (open) togglePanel(false);
      return;
    }

    Object.assign(btn.style, { display: 'flex', left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });

    if (open) {
      const W = Math.min(400, vw - 24), H = Math.min(760, vh - 32);
      let left = b.left + b.width + 12;
      if (left + W > vw - 12) left = Math.max(12, vw - W - 12);
      const top = Math.max(16, Math.min(b.top + b.height - H, vh - H - 16));
      Object.assign(frame.style, { left: left + 'px', top: top + 'px', width: W + 'px', height: H + 'px' });
    }
  }

  addEventListener('resize', () => {
    scanLayout();
    if (host) placeLauncher();
  });
  addEventListener('popstate', () => {
    scanLayout();
    if (host) requestAnimationFrame(placeLauncher);
  });
  addEventListener('click', () => {
    if (host) requestAnimationFrame(placeLauncher);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (open) togglePanel(false);
      else if (host) requestAnimationFrame(placeLauncher);
    }
  });
  addEventListener('mousedown', (e) => { if (open && !e.composedPath().includes(host)) togglePanel(false); }, true);
  addEventListener('message', (e) => {
    if (e.origin + '/' !== chrome.runtime.getURL('')) return;
    if (e.data?.calmx === 'close') togglePanel(false);
    else if (e.data?.calmx === 'reset') writeBackup(null);
    else if (e.data?.calmx === 'width') {
      const colW = Math.max(640, Math.min(1200, Number(e.data.value) || 860));
      root.style.setProperty('--calmx-col-width', colW + 'px');
      if (host) requestAnimationFrame(placeLauncher);
    }
  });

  // ---------------------------------------------------------------- peek
  addEventListener('keydown', (e) => { if (e.altKey && e.shiftKey && e.code === 'KeyM') root.classList.add('calmx-peek'); });
  addEventListener('keyup', () => root.classList.remove('calmx-peek'));
  addEventListener('blur', () => root.classList.remove('calmx-peek'));
})();
