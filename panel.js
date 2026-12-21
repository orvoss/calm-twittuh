const { DEFAULTS, THEMES, GLYPHS, NAV, merge } = globalThis.CALMX;
const $ = (s) => document.querySelector(s);
let S = DEFAULTS;

// On x.com the page passes its own light/dark state, which can differ from the OS
const PAGE_MODE = new URLSearchParams(location.search).get('page');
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
  save(patch);
  render();
}
// Sync storage rejects items over 8KB and rapid writes. Say so rather than losing the change silently.
function save(patch) {
  chrome.storage.sync.set(patch, () => {
    const err = chrome.runtime.lastError;
    const el = $('#saveError');
    el.hidden = !err;
    if (err) el.textContent = /quota/i.test(err.message) ? 'Not saved: too much text or too many changes at once.' : 'Not saved: ' + err.message;
  });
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

for (const [id, path] of [['#bellMode', 'bell.mode'], ['#dotTone', 'bell.dotTone'], ['#linkMode', 'links.mode']]) {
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

const mh = $('#mediaHeight');
mh.oninput = () => {
  $('#mediaHeightOut').textContent = mh.value + 'vh';
  if (EMBED) parent.postMessage({ calmx: 'mediaHeight', value: parseInt(mh.value, 10) }, '*');
};
mh.onchange = () => set('layout.mediaHeightVh', parseInt(mh.value, 10));

$('#pauseBtn').onclick = () => set('paused', !S.paused);

// Muted words: debounced save while typing, immediate on blur/change
const mw = $('#mutedWords');
let mwTimer;
const saveMuted = () => {
  clearTimeout(mwTimer);
  if (mw.value === (S.filters?.mutedWords ?? '')) return;
  const patch = { filters: { ...S.filters, mutedWords: mw.value } };
  S = merge(S, patch);
  save(patch);
};
function describeMuted() {
  const lines = mw.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bad = lines.filter((l) => {
    const m = /^\/(.+)\/([a-z]*)$/i.exec(l);
    if (!m) return false;
    try { new RegExp(m[1], m[2]); return false; } catch { return true; }
  });
  const el = $('#mutedInfo');
  el.classList.toggle('warn', bad.length > 0);
  el.textContent = bad.length ? `Invalid pattern, matched as plain text: ${bad[0]}`
    : lines.length ? `${lines.length} ${lines.length === 1 ? 'rule' : 'rules'} active` : '';
}
mw.oninput = () => { describeMuted(); clearTimeout(mwTimer); mwTimer = setTimeout(saveMuted, 350); };
mw.onchange = saveMuted;
mw.onblur = saveMuted;

// Platform-aware shortcut hint
const isMac = navigator.userAgentData?.platform === 'macOS' || /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const keys = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join('');
const mod = isMac ? keys('⌥', '⇧') : keys('Alt', 'Shift');
$('#kbdHint').innerHTML = `Hold ${mod}<kbd>M</kbd> on x.com to peek at the numbers. ${mod}<kbd>P</kbd> to pause.`;

// ---- Updates ----
const REPO = globalThis.CALMX.REPO;
const CACHE_KEY = 'calmx_update_cache';
const CACHE_TTL = 6 * 60 * 60 * 1000;
const currentVersion = chrome.runtime.getManifest().version;
$('#verText').textContent = 'v' + currentVersion;
let updateResult = null;
let updateError = '';

function compareVersions(a, b) {
  const pa = String(a).replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function renderUpdate(state) {
  const st = $('#updStatus');
  st.classList.remove('has-update');
  const zip = $('#updZip'), rel = $('#updRelease');
  zip.hidden = rel.hidden = true;
  if (state === 'checking') { st.textContent = 'Checking…'; return; }
  if (state === 'error' || !updateResult) {
    st.textContent = 'Update check failed';
    st.title = updateError;
    return;
  }
  if (updateResult.hasUpdate) {
    st.textContent = `v${updateResult.latestVersion} available`;
    st.classList.add('has-update');
    $('#tab-more').classList.add('has-update');
    st.title = updateResult.notes || '';
    zip.hidden = false;
    rel.hidden = false;
    rel.href = updateResult.releaseUrl;
  } else {
    st.textContent = 'Up to date';
    st.title = '';
  }
}

async function checkUpdates(force) {
  renderUpdate('checking');
  try {
    if (!force) {
      const c = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY];
      if (c && Date.now() - c.checkedAt < CACHE_TTL && c.currentVersion === currentVersion) {
        updateResult = c; renderUpdate(); return;
      }
    }
    let result;
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.ok) {
      const j = await res.json();
      const latest = String(j.tag_name || '').replace(/^v/i, '');
      const asset = (j.assets || []).find((a) => /\.zip$/i.test(a.name || ''));
      result = {
        latestVersion: latest, releaseUrl: j.html_url,
        zipUrl: asset?.browser_download_url || j.zipball_url,
        notes: j.name || j.body || '', source: 'release',
      };
    } else if (res.status === 404) {
      const r2 = await fetch(`https://raw.githubusercontent.com/${REPO}/main/manifest.json`, { cache: 'no-cache' });
      if (!r2.ok) throw new Error(`Repo ${REPO} not found (HTTP ${r2.status}). Is it private?`);
      const m = await r2.json();
      result = {
        latestVersion: String(m.version || ''), releaseUrl: 'https://github.com/' + REPO,
        zipUrl: 'https://github.com/' + REPO + '/archive/refs/heads/main.zip',
        notes: '', source: 'manifest',
      };
    } else throw new Error(res.status === 403 || res.status === 429 ? 'GitHub rate limit hit, try again later' : `GitHub HTTP ${res.status}`);
    if (!result.latestVersion) throw new Error('no version');
    result.hasUpdate = compareVersions(result.latestVersion, currentVersion) > 0;
    result = { checkedAt: Date.now(), currentVersion, ...result };
    updateResult = result;
    try { await chrome.storage.local.set({ [CACHE_KEY]: result }); } catch {}
    renderUpdate();
  } catch (e) {
    updateResult = null;
    updateError = e instanceof TypeError ? 'Offline or network blocked' : String(e?.message || e);
    renderUpdate('error');
  }
}

async function showAutoUpdate() {
  const el = $('#autoStatus');
  try {
    const res = await fetch(chrome.runtime.getURL('auto-update.json'), { cache: 'no-store' });
    if (!res.ok) throw 0;
    const s = await res.json();
    const mins = Math.round((Date.now() - s.checkedAt) / 60000);
    const ago = mins < 1 ? 'just now' : mins < 60 ? `${mins}m ago` : mins < 2880 ? `${Math.round(mins / 60)}h ago` : `${Math.round(mins / 1440)}d ago`;
    el.textContent = s.result === 'error' ? `Auto-update failed ${ago}` : `Auto-update on, checked ${ago}`;
    el.title = mins > 180 ? 'Not run recently: is the scheduled job still installed?' : '';
  } catch {
    el.closest('.row').hidden = true;
  }
}
showAutoUpdate();

$('#updCheck').onclick = () => checkUpdates(true);
// Save the release ZIP to Downloads, reveal it and open chrome://extensions. Downloading
// loose files doesn't work: Chrome renames .js/.json/.css/.html downloads to .txt (even
// as octet-stream blobs) and flags .js as dangerous on Windows. Same manifest
// "key" = same extension ID, so loading the new folder replaces the old install and
// settings carry over.

function waitForDownloads(ids) {
  const pending = new Set(ids);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      chrome.downloads.onChanged.removeListener(onChange);
      err ? reject(err) : resolve();
    };
    const onChange = (d) => {
      if (!pending.has(d.id) || !d.state) return;
      if (d.state.current === 'interrupted') {
        finish(new Error(d.error?.current || 'Download interrupted'));
      } else if (d.state.current === 'complete') {
        pending.delete(d.id);
        if (!pending.size) finish();
      }
    };
    chrome.downloads.onChanged.addListener(onChange);
    chrome.downloads.search({}, (items) => {
      for (const it of items) {
        if (!pending.has(it.id)) continue;
        if (it.state === 'interrupted') return finish(new Error(it.error || 'Download interrupted'));
        if (it.state === 'complete') pending.delete(it.id);
      }
      if (!pending.size) finish();
    });
  });
}

async function downloadZip() {
  const st = $('#updStatus');
  const tag = 'v' + updateResult.latestVersion;
  const zipName = `calm-twittuh-${tag}.zip`;
  const url = updateResult.zipUrl || `https://github.com/${REPO}/releases/download/${tag}/${zipName}`;
  st.textContent = 'Downloading ZIP…';
  const id = await chrome.downloads.download({
    url,
    filename: zipName,
    conflictAction: 'overwrite',
    saveAs: false,
  });
  await waitForDownloads([id]);
  const [item] = await chrome.downloads.search({ id });
  const zipPath = item?.filename || `Downloads/${zipName}`;
  const dir = zipPath.replace(/\.zip$/i, '');
  try { await navigator.clipboard.writeText(dir); } catch {}
  st.textContent = `Saved ${zipName}. ${isMac ? 'Double-click it to unzip' : 'Extract it'}, then click Load unpacked and pick the folder.`;
  st.title = zipPath;
  chrome.tabs.create({ url: 'chrome://extensions' });
  try { chrome.downloads.show(id); } catch {}
}

async function downloadUpdate() {
  const st = $('#updStatus'), btn = $('#updZip');
  btn.disabled = true;
  try {
    await downloadZip();
  } catch (e) {
    const msg = String(e?.message || e);
    st.textContent = `Download failed (${msg})`;
    st.title = msg;
  } finally {
    btn.disabled = false;
  }
}

$('#updZip').onclick = () => { if (updateResult?.hasUpdate) downloadUpdate(); };
$('#updReload').onclick = () => chrome.runtime.reload();

// ---- Backup ----
function backupMsg(text) {
  const el = $('#backupStatus');
  el.textContent = text;
  clearTimeout(backupMsg.t);
  backupMsg.t = setTimeout(() => { el.textContent = 'Settings backup'; }, 2500);
}
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(S, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'calm-twittuh-settings.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupMsg('Exported');
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    const clean = {};
    for (const k of Object.keys(DEFAULTS)) if (data[k] !== undefined) clean[k] = data[k];
    if (!Object.keys(clean).length) throw new Error('no settings');
    S = merge(DEFAULTS, clean);
    save(S);
    render();
    backupMsg('Imported');
  } catch {
    backupMsg('Invalid JSON file');
  }
};

// Two clicks: this wipes every setting and the backup
const resetBtn = $('#reset');
const disarmReset = () => { resetBtn.classList.remove('armed'); resetBtn.textContent = 'Reset everything'; };
resetBtn.onblur = disarmReset;
resetBtn.onclick = () => {
  if (!resetBtn.classList.contains('armed')) {
    resetBtn.classList.add('armed');
    resetBtn.textContent = 'Click again to reset';
    return;
  }
  disarmReset();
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
    const dark = PAGE_MODE ? PAGE_MODE === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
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
  const vh = S.layout?.mediaHeightVh ?? DEFAULTS.layout.mediaHeightVh;
  mh.value = vh;
  $('#mediaHeightOut').textContent = vh + 'vh';
  $('#mediaHeightWrap').style.display = S.layout?.mediaMaxHeight ? '' : 'none';
  for (const b of $('#linkMode').children) b.setAttribute('aria-checked', b.dataset.v === S.links?.mode);
  if (document.activeElement !== mw) mw.value = S.filters?.mutedWords ?? '';
  describeMuted();
  $('#focusRow').classList.toggle('sub-dim', !!S.layout?.wide);
  $('#focusHint').hidden = !S.layout?.wide;
  syncRadios();
  document.body.classList.toggle('is-paused', !!S.paused);
  const pb = $('#pauseBtn');
  pb.setAttribute('aria-pressed', !!S.paused);
  pb.textContent = S.paused ? 'Resume' : 'Pause';
}

// ---- Tabs & find ----
const TAB_KEY = 'calmx_panel_tab';
const tabs = [...$('#tabs').children];
const panes = [...document.querySelectorAll('.pane')];
const find = $('#find');

function showTab(key) {
  if (!tabs.some((t) => t.dataset.v === key)) key = tabs[0].dataset.v;
  for (const t of tabs) {
    const on = t.dataset.v === key;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
  }
  for (const p of panes) p.hidden = p.dataset.pane !== key;
  try { localStorage.setItem(TAB_KEY, key); } catch {}
}
const currentTab = () => tabs.find((t) => t.getAttribute('aria-selected') === 'true')?.dataset.v;

for (const t of tabs) t.onclick = () => { if (find.value) { find.value = ''; applyFind(); } showTab(t.dataset.v); scrollTo(0, 0); };

// Filters rows across every tab. A match on a section title keeps the whole section.
const ROWS = '.toggles > label, .theme, .chip, .slider, .row, .seg, .glyphs, textarea';
function applyFind() {
  const q = find.value.trim().toLowerCase();
  document.body.classList.toggle('finding', !!q);
  for (const el of document.querySelectorAll('.miss')) el.classList.remove('miss');
  $('#findEmpty').hidden = true;
  if (!q) { showTab(currentTab()); return; }
  let any = false;
  for (const p of panes) {
    p.hidden = false;
    for (const sec of p.querySelectorAll('section')) {
      if (sec.querySelector('h2').textContent.toLowerCase().includes(q)) { any = true; continue; }
      let hit = false;
      for (const row of sec.querySelectorAll(ROWS)) {
        const text = [row.textContent, row.getAttribute('aria-label'), row.previousElementSibling?.matches('h3') ? row.previousElementSibling.textContent : ''].join(' ');
        const ok = text.toLowerCase().includes(q);
        row.classList.toggle('miss', !ok);
        hit ||= ok;
      }
      sec.classList.toggle('miss', !hit);
      any ||= hit;
    }
  }
  $('#findEmpty').hidden = any;
}
find.oninput = applyFind;
find.onkeydown = (e) => {
  if (e.key === 'Escape' && find.value) { e.stopPropagation(); e.preventDefault(); find.value = ''; applyFind(); }
};

// Arrow keys move within tabs and radio groups; Tab moves between them
function syncRadios() {
  for (const g of document.querySelectorAll('[role=radiogroup]')) {
    const items = [...g.querySelectorAll('[role=radio]')];
    const on = items.find((b) => b.getAttribute('aria-checked') === 'true') || items[0];
    for (const b of items) b.tabIndex = b === on ? 0 : -1;
  }
}
document.addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const group = step && e.target.closest('[role=radiogroup], [role=tablist]');
  if (!group) return;
  e.preventDefault();
  const items = [...group.querySelectorAll('[role=radio], [role=tab]')].filter((b) => !b.classList.contains('miss'));
  const next = items[(items.indexOf(e.target) + step + items.length) % items.length];
  next.click();
  next.focus();
});

let savedTab = null;
try { savedTab = localStorage.getItem(TAB_KEY); } catch {}
showTab(savedTab);

function load() {
  chrome.storage.sync.get(null, (stored) => {
    S = merge(DEFAULTS, stored || {});
    render();
    // Stay hidden until the saved theme is on, then allow transitions from the next frame
    document.body.classList.add('ready');
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('animate')));
  });
}
load();
chrome.storage.onChanged.addListener((_, area) => { if (area === 'sync') load(); });
checkUpdates(false);
