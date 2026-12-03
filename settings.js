// Shared by the content script and the control panel.
globalThis.CALMX = {
  DEFAULTS: {
    theme: 'x',
    fontScale: 1,
    metrics: {
      replies: true, reposts: true, likes: true, views: true, bookmarks: true,
      follows: true, profile: true, trends: true, other: true,
    },
    bell: {
      mode: 'dot',          // 'dot' | 'silent' | 'x'
      glyph: 'circle',
      dotTone: 'quiet',     // 'quiet' | 'accent'
      titleCount: true,     // strip "(3)" from the tab title
      chat: true,           // same calm treatment for the messages badge
    },
    notifPage: {
      likes: true,          // hide "liked your post"
      reposts: true,        // hide "reposted your post"
      follows: false,       // hide "followed you"
      mentionsFirst: false, // open notifications on the Mentions tab
    },
    ui: {
      trends: false, whoToFollow: true, premium: true, grok: true,
      ads: true, verified: false, focus: false, followingFirst: false,
    },
    layout: {
      wide: true,             // wide centered timeline, no right sidebar, aligned composer & bars
      width: 860,             // column width in px (640-1100)
      classicTwitter: false,  // classic blue bird logo, "Tweet" buttons, Twitter blue accents
      minimalAccount: false,  // bottom-left account switcher shows avatar only
    },
    nav: {
      grok: true, premium: true, verifiedOrgs: true, communities: false, lists: false,
      bookmarks: false, explore: false, jobs: true, business: true, articles: false, monetization: true,
    },
  },

  // style: reading treatment (serif / sans / mono). display: heading face. displayWeight for single-weight display faces.
  THEMES: {
    x:         { label: 'X default', mode: null },
    midnight:  { label: 'Twitter Black', note: 'Inter · OLED', mode: 'dark', style: 'sans',
                 light: '#e7e9ea', dark: '#000000', accent: '#1d9bf0',
                 font: "'cx Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },

    editorial: { label: 'Editorial', note: 'Newsreader', mode: 'light', style: 'serif',
                 light: '#f5f1e8', dark: '#1c1a16', accent: '#9e3320',
                 font: "'cx Newsreader', 'Iowan Old Style', Georgia, serif" },
    evening:   { label: 'Evening paper', note: 'Literata · Fraunces', mode: 'dark', style: 'serif',
                 light: '#e8e0cf', dark: '#16140f', accent: '#d48d6c',
                 font: "'cx Literata', Georgia, serif", display: "'cx Fraunces', Georgia, serif" },
    library:   { label: 'Library', note: 'Crimson Pro', mode: 'light', style: 'serif',
                 light: '#ede3cc', dark: '#2a2018', accent: '#7d2f1e',
                 font: "'cx Crimson Pro', Georgia, serif", size: 1.12 },
    moss:      { label: 'Moss', note: 'EB Garamond', mode: 'dark', style: 'serif',
                 light: '#e4e0cf', dark: '#17201a', accent: '#b9c78c',
                 font: "'cx EB Garamond', Garamond, Georgia, serif", size: 1.1 },
    nocturne:  { label: 'Nocturne', note: 'Fraunces', mode: 'dark', style: 'serif',
                 light: '#e8e3f0', dark: '#141219', accent: '#c4a7ff',
                 font: "'cx Fraunces', Georgia, serif" },
    gallery:   { label: 'Gallery', note: 'Inter · Instrument Serif', mode: 'light', style: 'sans',
                 light: '#f2f0eb', dark: '#121212', accent: '#121212',
                 font: "'cx Inter', system-ui, sans-serif", display: "'cx Instrument Serif', Georgia, serif", displayWeight: 400 },
    swiss:     { label: 'Swiss', note: 'Instrument Sans', mode: 'light', style: 'sans',
                 light: '#ffffff', dark: '#0b0b0b', accent: '#e2231a',
                 font: "'cx Instrument Sans', 'Helvetica Neue', Helvetica, sans-serif" },
    riso:      { label: 'Riso', note: 'Space Grotesk', mode: 'light', style: 'sans',
                 light: '#f3e7dc', dark: '#1d2a6e', accent: '#ff4f7b',
                 font: "'cx Space Grotesk', system-ui, sans-serif" },
    dusk:      { label: 'Dusk', note: 'Geist', mode: 'dark', style: 'sans',
                 light: '#dde0e6', dark: '#1b1e24', accent: '#8db3d6',
                 font: "'cx Geist', system-ui, sans-serif" },
    mono:      { label: 'Mono', note: 'IBM Plex Mono', mode: 'light', style: 'mono',
                 light: '#ffffff', dark: '#121212', accent: '#121212',
                 font: "'cx IBM Plex Mono', ui-monospace, Menlo, monospace" },
    terminal:  { label: 'Mono night', note: 'Fragment Mono', mode: 'dark', style: 'mono',
                 light: '#d9d9d2', dark: '#0d0d0c', accent: '#d9d9d2',
                 font: "'cx Fragment Mono', ui-monospace, Menlo, monospace" },
    blueprint: { label: 'Blueprint', note: 'Plex Mono · Space Grotesk', mode: 'dark', style: 'mono',
                 light: '#dbe6f5', dark: '#0f2340', accent: '#ffd166',
                 font: "'cx IBM Plex Mono', ui-monospace, monospace", display: "'cx Space Grotesk', sans-serif" },
  },

  GLYPHS: {
    circle:   '◦',
    ring:     '○',
    diamond:  '◇',
    tilde:    '~',
    asterisk: '⁂',
    leaf:     '❦',
    none:     '',
  },

  // href fragments for left-nav items
  NAV: {
    grok: ['/i/grok'],
    premium: ['/i/premium', '/i/verified-choose', '/i/premium_sign_up', '/i/premium-business'],
    verifiedOrgs: ['/i/verified-orgs-signup', '/i/organizations'],
    communities: ['/communities'],
    lists: ['/lists'],
    bookmarks: ['/i/bookmarks', '/bookmarks'],
    explore: ['/explore'],
    jobs: ['/jobs', '/i/jobs'],
    business: ['/i/business', '/i/flow/business'],
    articles: ['/compose/articles', '/i/articles'],
    monetization: ['/i/monetization', '/i/creator-studio', '/i/account_analytics'],
  },
};

globalThis.CALMX.merge = function merge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k in over) {
    if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && base[k] && typeof base[k] === 'object') out[k] = merge(base[k], over[k]);
    else if (over[k] !== undefined) out[k] = over[k];
  }
  return out;
};
