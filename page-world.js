// Runs in the page's own JS world, before X's code.
//
// 1. Tab title: X re-asserts document.title whenever it differs from what X wrote (e.g. "(3) Home / X").
//    So filtering has two halves: writes are filtered (removing the count and optionally renaming "/ X" -> "/ Twitter"),
//    and reads return X's raw value so X never fights us. The stripped count is exposed on <html data-calmx-count>.
// 2. Classic Twitter favicon: uses the same read/write reflection on <link rel*="icon"> so X never loops.
// 3. Clean copied links: strips tracking parameters (?s=&t=...) and optionally rewrites status URLs to fxtwitter/vxtwitter.
(() => {
  const html = document.documentElement;
  const paused = () => html.dataset.calmxPaused === '1';
  const stripCount = () => !paused() && (html.dataset.calmxBell || 'dot') !== 'x' && html.dataset.calmxTitle !== '0';
  const classic = () => !paused() && html.dataset.calmxClassic === '1';
  const linkMode = () => (paused() ? 'off' : (html.dataset.calmxLinks || 'clean'));

  // ---------------------------------------------------------------- tab title
  const PREFIX = /^\((\d+)\+?\)\s*/;
  let rawTitle = null;
  let shownTitle = null;

  function computeTitle(v) {
    if (typeof v !== 'string') return v;
    const m = PREFIX.exec(v);
    const n = m ? m[1] : '0';
    if (html.dataset.calmxCount !== n) html.dataset.calmxCount = n;
    rawTitle = v;
    let out = m && stripCount() ? v.slice(m[0].length) : v;
    if (classic()) {
      out = out.replace(/(\s*\/\s*)X$/, '$1Twitter').replace(/^X$/, 'Twitter');
    }
    shownTitle = out;
    return out;
  }

  const reflectTitle = (real) => (rawTitle !== null && real === shownTitle ? rawTitle : real);

  const origDocTitle = Object.getOwnPropertyDescriptor(Document.prototype, 'title');

  function wrap(proto, prop, isTitle) {
    const d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set || !d.get) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable,
      get() { const v = d.get.call(this); return isTitle(this) ? reflectTitle(v) : v; },
      set(v) { d.set.call(this, isTitle(this) ? computeTitle(v) : v); },
    });
  }
  const titleText = (n) => n.parentNode !== null && n.parentNode.nodeName === 'TITLE';

  wrap(Document.prototype, 'title', () => true);
  wrap(Node.prototype, 'nodeValue', titleText);
  wrap(CharacterData.prototype, 'data', titleText);
  wrap(Node.prototype, 'textContent', (n) => n.nodeName === 'TITLE' || titleText(n));

  function syncTitle() {
    if (!origDocTitle?.get || !origDocTitle?.set) return;
    const current = rawTitle !== null ? rawTitle : origDocTitle.get.call(document);
    if (typeof current !== 'string' || !current) return;
    const next = computeTitle(current);
    if (origDocTitle.get.call(document) !== next) origDocTitle.set.call(document, next);
  }

  // Installed-app (PWA) dock badge
  if (navigator.setAppBadge) {
    const set = navigator.setAppBadge.bind(navigator);
    navigator.setAppBadge = (n) => (stripCount() ? (navigator.clearAppBadge?.() ?? Promise.resolve()) : set(n));
  }

  // ---------------------------------------------------------------- classic Twitter favicon
  const BIRD_FAVICON = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
    '<path fill="#1d9bf0" d="M23.643 4.937c-.835.37-1.732.62-2.675.733a4.67 4.67 0 0 0 2.048-2.578 9.3 9.3 0 0 1-2.958 1.13 4.66 4.66 0 0 0-7.938 4.25 13.229 13.229 0 0 1-9.602-4.868c-.4.69-.63 1.49-.63 2.342A4.66 4.66 0 0 0 3.96 9.824a4.647 4.647 0 0 1-2.11-.583v.06a4.66 4.66 0 0 0 3.737 4.568 4.692 4.692 0 0 1-2.104.08 4.661 4.661 0 0 0 4.352 3.234 9.348 9.348 0 0 1-5.786 1.995 9.5 9.5 0 0 1-1.112-.065 13.175 13.175 0 0 0 7.14 2.093c8.57 0 13.255-7.098 13.255-13.254 0-.2-.005-.402-.014-.602a9.47 9.47 0 0 0 2.323-2.41z"/>' +
    '</svg>'
  );
  const rawIconHref = new WeakMap();
  const isIconLink = (el) => el instanceof HTMLLinkElement && /\bicon\b/i.test(el.rel || el.getAttribute('rel') || '');

  const linkHrefDesc = Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'href');
  if (linkHrefDesc?.get && linkHrefDesc?.set) {
    Object.defineProperty(HTMLLinkElement.prototype, 'href', {
      configurable: true,
      enumerable: linkHrefDesc.enumerable,
      get() {
        const real = linkHrefDesc.get.call(this);
        if (isIconLink(this) && real === BIRD_FAVICON && rawIconHref.has(this)) {
          return rawIconHref.get(this);
        }
        return real;
      },
      set(v) {
        if (isIconLink(this)) {
          if (v !== BIRD_FAVICON) rawIconHref.set(this, v);
          linkHrefDesc.set.call(this, classic() ? BIRD_FAVICON : v);
          return;
        }
        linkHrefDesc.set.call(this, v);
      },
    });
  }

  const origSetAttr = Element.prototype.setAttribute;
  const origGetAttr = Element.prototype.getAttribute;
  const wrappedLinks = new WeakSet();
  function wrapIconLink(link) {
    if (wrappedLinks.has(link)) return;
    wrappedLinks.add(link);
    Object.defineProperty(link, 'setAttribute', {
      configurable: true,
      value(name, value) {
        if (typeof name === 'string' && name.toLowerCase() === 'href' && isIconLink(this)) {
          if (value !== BIRD_FAVICON) rawIconHref.set(this, String(value));
          return origSetAttr.call(this, name, classic() ? BIRD_FAVICON : value);
        }
        return origSetAttr.call(this, name, value);
      },
    });
    Object.defineProperty(link, 'getAttribute', {
      configurable: true,
      value(name) {
        const val = origGetAttr.call(this, name);
        if (typeof name === 'string' && name.toLowerCase() === 'href' && isIconLink(this) && val === BIRD_FAVICON && rawIconHref.has(this)) {
          return rawIconHref.get(this);
        }
        return val;
      },
    });
  }

  function syncFavicon() {
    if (!linkHrefDesc?.get || !linkHrefDesc?.set) return;
    const links = document.querySelectorAll('link[rel*="icon"]');
    const wantClassic = classic();
    for (const link of links) {
      wrapIconLink(link);
      const real = linkHrefDesc.get.call(link);
      if (real && real !== BIRD_FAVICON && !rawIconHref.has(link)) rawIconHref.set(link, real);
      if (wantClassic) {
        if (real !== BIRD_FAVICON) linkHrefDesc.set.call(link, BIRD_FAVICON);
      } else if (real === BIRD_FAVICON && rawIconHref.has(link)) {
        linkHrefDesc.set.call(link, rawIconHref.get(link));
      }
    }
  }

  // Watch html dataset attributes set by content.js so toggles apply immediately
  new MutationObserver(() => {
    syncTitle();
    syncFavicon();
  }).observe(html, {
    attributes: true,
    attributeFilter: ['data-calmx-bell', 'data-calmx-title', 'data-calmx-classic', 'data-calmx-paused'],
  });

  // Also catch newly injected or updated <link rel="icon"> tags in <head>
  const headObs = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') {
        if (isIconLink(m.target)) { syncFavicon(); return; }
      } else {
        for (const n of m.addedNodes) {
          if (isIconLink(n)) { syncFavicon(); return; }
        }
      }
    }
  });
  const watchHead = () => {
    if (document.head) {
      headObs.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'rel'] });
      syncFavicon();
      syncTitle();
    }
  };
  if (document.head) watchHead();
  else new MutationObserver((_, o) => { if (document.head) { o.disconnect(); watchHead(); } }).observe(html, { childList: true });

  // ---------------------------------------------------------------- clean copied links
  const TRACKING_PARAMS = new Set(['s', 't', 'ref_src', 'ref_url', 'mx', 'cn', 's_cid', 'twclid']);
  const X_HOST = /^(www\.|mobile\.)?(x|twitter)\.com$/i;
  const STATUS_PATH = /^\/([^/]+\/status\/\d+|i\/status\/\d+)(\/.*)?$/;

  function rewriteUrl(text) {
    const mode = linkMode();
    if (mode === 'off' || typeof text !== 'string') return text;
    const trimmed = text.trim();
    if (!/^https?:\/\/\S+$/i.test(trimmed)) return text;
    let url;
    try { url = new URL(trimmed); } catch { return text; }
    if (!X_HOST.test(url.hostname)) return text;

    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || /^utm_/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    if ((mode === 'fxtwitter' || mode === 'vxtwitter') && STATUS_PATH.test(url.pathname)) {
      url.hostname = mode + '.com';
    }
    return text.replace(trimmed, url.toString());
  }

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text) => origWrite(rewriteUrl(text));
  }

  document.addEventListener('copy', (e) => {
    if (linkMode() === 'off') return;
    const sel = window.getSelection?.()?.toString();
    if (!sel) return;
    const cleaned = rewriteUrl(sel);
    if (cleaned !== sel && e.clipboardData) {
      e.clipboardData.setData('text/plain', cleaned);
      e.preventDefault();
    }
  });
})();
