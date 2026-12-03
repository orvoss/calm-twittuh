// Runs in the page's own JS world, before X's code.
//
// X re-asserts its tab title: it reads document.title and rewrites it whenever it differs from
// "(3) Home / X". So hiding the count has two halves:
//   - writes into <title> are filtered (the tab shows "Home / X")
//   - reads from X's code get back exactly what X wrote, so X never sees a difference and never retries
// Without the second half, X and the filter loop forever and freeze the page.
//
// The stripped count is left on <html data-calmx-count> for the content script's quiet dot.
(() => {
  const html = document.documentElement;
  const calm = () => (html.dataset.calmxBell || 'dot') !== 'x' && html.dataset.calmxTitle !== '0';
  const PREFIX = /^\((\d+)\+?\)\s*/;

  let raw = null;      // last title X asked for
  let shown = null;    // what we actually put in the DOM for it

  function filter(v) {
    if (typeof v !== 'string') return v;
    const m = PREFIX.exec(v);
    const n = m ? m[1] : '0';
    if (html.dataset.calmxCount !== n) html.dataset.calmxCount = n;
    raw = v;
    shown = m && calm() ? v.slice(m[0].length) : v;
    return shown;
  }
  // Report X's own value back to it while the DOM still holds our filtered version of it
  const reflect = (real) => (raw !== null && real === shown ? raw : real);

  function wrap(proto, prop, isTitle) {
    const d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set || !d.get) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable,
      get() { const v = d.get.call(this); return isTitle(this) ? reflect(v) : v; },
      set(v) { d.set.call(this, isTitle(this) ? filter(v) : v); },
    });
  }
  const titleText = (n) => n.parentNode !== null && n.parentNode.nodeName === 'TITLE';

  wrap(Document.prototype, 'title', () => true);
  wrap(Node.prototype, 'nodeValue', titleText);
  wrap(CharacterData.prototype, 'data', titleText);
  wrap(Node.prototype, 'textContent', (n) => n.nodeName === 'TITLE' || titleText(n));

  // Installed-app (PWA) dock badge
  if (navigator.setAppBadge) {
    const set = navigator.setAppBadge.bind(navigator);
    navigator.setAppBadge = (n) => (calm() ? (navigator.clearAppBadge?.() ?? Promise.resolve()) : set(n));
  }
})();
