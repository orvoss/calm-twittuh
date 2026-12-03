const { DEFAULTS, THEMES, GLYPHS, NAV, merge } = globalThis.CALMX;
const $ = (s) => document.querySelector(s);
let S = DEFAULTS;

const EMBED = location.search.includes('embed');
if (EMBED) document.body.classList.add('embed');
else if (window.innerWidth > 600) document.body.classList.add('tab');
// Inside x.com's popover: Escape closes it
addEventListener('keydown', (e) => { if (EMBED && e.key === 'Escape') parent.postMessage({ calmx: 'close' }, '*'); });

const NAV_LABELS = {
  grok: 'Grok', premium: 'Premium', verifiedOrgs: 'Verified Orgs', communities: 'Communities',
  lists: 'Lists', bookmarks: 'Bookmarks', explore: 'Explore', jobs: 'Jobs', business: 'Business',
  articles: 'Articles', monetization: 'Creator Studio',
};

function get(path) { return path.split('.').reduce((o, k) => o?.[k], S); }
function set(path, value) {
  const [a, b] = path.split('.');
  const patch = b ? { [a]: { ...S[a], [b]: value } } : { [a]: value };
  S = merge(S, patch);
  chrome.storage.sync.set(patch);
  render();
}

// Build static controls once
const themesEl = $('#themes');
for (const [key, t] of Object.entries(THEMES)) {
  const b = document.createElement('button');
  b.className = 'theme'; b.dataset.v = key; b.setAttribute('role', 'radio');
  const sw = document.createElement('span'); sw.className = 'sw'; sw.textContent = 'Aa';
  if (t.mode) {
    sw.style.background = t.mode === 'light' ? t.light : t.dark;
    sw.style.color = t.mode === 'light' ? t.dark : t.light;
    sw.style.fontFamily = t.display || t.font;
    if (t.displayWeight) sw.style.fontWeight = t.displayWeight;
    sw.style.setProperty('--sw-accent', t.accent);
  } else {
    sw.style.background = 'linear-gradient(135deg, #fff 50%, #000 50%)';
    sw.style.color = '#1d9bf0'; sw.style.fontFamily = '-apple-system, sans-serif';
    sw.style.setProperty('--sw-accent', '#1d9bf0');
  }
  const name = document.createElement('span'); name.className = 'tname';
  const n1 = document.createElement('b'); n1.textContent = t.label;
  const n2 = document.createElement('small'); n2.textContent = t.note || 'Chirp';
  if (t.mode) n1.style.fontFamily = t.font;
  name.append(n1, n2);
  b.append(sw, name);
  b.onclick = () => set('theme', key);
  themesEl.append(b);
}

const glyphsEl = $('#glyphs');
for (const [key, ch] of Object.entries(GLYPHS)) {
  const b = document.createElement('button');
  b.className = 'glyph dot'; b.dataset.v = key; b.setAttribute('role', 'radio');
  b.title = key;
  if (ch) b.textContent = ch; else { const l = document.createElement('span'); l.className = 'lbl'; l.textContent = 'none'; b.append(l); }
  b.onclick = () => set('bell.glyph', key);
  glyphsEl.append(b);
}

const navEl = $('#nav');
for (const key of Object.keys(NAV)) {
  const b = document.createElement('button');
  b.className = 'chip'; b.dataset.k = key; b.textContent = NAV_LABELS[key] || key;
  b.onclick = () => set('nav.' + key, !S.nav[key]);
  navEl.append(b);
}

for (const [id, path] of [['#bellMode', 'bell.mode'], ['#dotTone', 'bell.dotTone']]) {
  for (const b of $(id).querySelectorAll('button')) { b.setAttribute('role', 'radio'); b.onclick = () => set(path, b.dataset.v); }
}

for (const cb of document.querySelectorAll('input[data-k]')) cb.onchange = () => set(cb.dataset.k, cb.checked);

const fs = $('#fontScale');
fs.oninput = () => { $('#fontScaleOut').textContent = Math.round(fs.value * 100) + '%'; };
fs.onchange = () => set('fontScale', parseFloat(fs.value));

const cw = $('#colWidth');
cw.oninput = () => {
  $('#colWidthOut').textContent = cw.value + 'px';
  if (EMBED) parent.postMessage({ calmx: 'width', value: parseInt(cw.value, 10) }, '*');
};
cw.onchange = () => set('layout.width', parseInt(cw.value, 10));

$('#reset').onclick = () => {
  chrome.storage.sync.clear(() => {
    chrome.storage.sync.set({ _reset: Date.now() });
  });
  if (EMBED) parent.postMessage({ calmx: 'reset' }, '*');
  S = DEFAULTS;
  render();
};

function render() {
  // Panel wears the chosen theme
  const t = THEMES[S.theme];
  const r = document.documentElement;
  if (t?.mode) {
    r.dataset.mode = t.mode;
    r.style.setProperty('--bg', t.mode === 'light' ? t.light : t.dark);
    r.style.setProperty('--fg', t.mode === 'light' ? t.dark : t.light);
    r.style.setProperty('--accent', t.accent);
    r.style.setProperty('--font', t.display || t.font);
    r.style.setProperty('--display-weight', t.displayWeight || 400);
  } else {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    r.dataset.mode = dark ? 'dark' : 'light';
    r.style.setProperty('--bg', dark ? '#0f0f0f' : '#ffffff');
    r.style.setProperty('--fg', dark ? '#e7e9ea' : '#0f1419');
    r.style.setProperty('--accent', '#1d9bf0');
    r.style.setProperty('--font', "'cx Newsreader', Georgia, serif");
    r.style.setProperty('--display-weight', 400);
  }

  for (const b of themesEl.children) b.setAttribute('aria-checked', b.dataset.v === S.theme);
  for (const b of glyphsEl.children) {
    b.setAttribute('aria-checked', b.dataset.v === S.bell.glyph);
    b.classList.toggle('dot', S.bell.mode === 'dot');
  }
  for (const b of $('#bellMode').children) b.setAttribute('aria-checked', b.dataset.v === S.bell.mode);
  for (const b of $('#dotTone').children) b.setAttribute('aria-checked', b.dataset.v === S.bell.dotTone);
  const calm = S.bell.mode !== 'x';
  glyphsEl.style.opacity = calm ? 1 : 0.35;
  $('#dotTone').style.display = S.bell.mode === 'dot' ? '' : 'none';
  for (const cb of document.querySelectorAll('input[data-k]')) cb.checked = !!get(cb.dataset.k);
  for (const b of navEl.children) b.setAttribute('aria-pressed', !!S.nav[b.dataset.k]);
  fs.value = S.fontScale;
  $('#fontScaleOut').textContent = Math.round(S.fontScale * 100) + '%';
  const w = S.layout?.width ?? DEFAULTS.layout.width;
  cw.value = w;
  $('#colWidthOut').textContent = w + 'px';
  $('#colWidthWrap').style.display = S.layout?.wide ? '' : 'none';
}

chrome.storage.sync.get(null, (stored) => { S = merge(DEFAULTS, stored || {}); render(); });
render();
