// ================================================================
// assets/js/theme.js — The site's theme colour, chosen in the panel.
//
// A classic script, loaded right after tokens.css by every page, so the
// colour is in place before the first paint. From one colour it makes a
// light and a dark version of the tokens in tokens.css: each token keeps
// its lightness, so text stays as readable as in the default look.
// No colour chosen = tokens.css as it is.
// ================================================================
(function () {
  const KEY = 'atq_theme_color', HEX = /^#[0-9a-f]{6}$/i;
  // Tokens that follow the theme colour. Status colours (red, green …) never change.
  const TOKENS = ['--dark', '--dark-2', '--dark-3', '--dark-4', '--dark-5', '--text', '--text-muted', '--text-dim',
    '--brand', '--brand-light', '--brand-soft', '--lead', '--border', '--border-dim', '--hover', '--mint'];

  // ── Colour maths (OKLCH: equal lightness looks equally light) ─────
  const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const toLinear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const toGamma  = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;

  function toLch(hex) {
    const [r, g, b] = rgbOf(hex).map(toLinear);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
    const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
    const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
    const B = .0259040371 * l + .7827717662 * m - .808675766 * s;
    return { L: .2104542553 * l + .793617785 * m - .0040720468 * s, C: Math.hypot(A, B), H: Math.atan2(B, A) };
  }

  /** Less colourful until the screen can show it. */
  function toHex({ L, C, H }) {
    for (let c = C; ; c -= .004) {
      const A = Math.max(c, 0) * Math.cos(H), B = Math.max(c, 0) * Math.sin(H);
      const l = (L + .3963377774 * A + .2158037573 * B) ** 3;
      const m = (L - .1055613458 * A - .0638541728 * B) ** 3;
      const s = (L - .0894841775 * A - 1.291485548 * B) ** 3;
      const rgb = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
        -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
      if (c <= 0 || rgb.every(v => v > -.0005 && v < 1.0005)) {
        return '#' + rgb.map(v => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('');
      }
    }
  }

  const luminance = hex => { const [r, g, b] = rgbOf(hex).map(toLinear); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast  = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  /** The colour itself, or the nearest darker/lighter one that reads well on `on`. */
  function readable(lch, on, min, step) {
    let c = { ...lch };
    while (contrast(toHex(c), on) < min && c.L > 0 && c.L < 1) c = { ...c, L: c.L + step };
    return toHex(c);
  }
  const textOn = hex => contrast(hex, '#ffffff') >= contrast(hex, '#071a1c') ? '#FFFFFF' : '#071A1C';

  // ── The default tokens, read from tokens.css ──────────────────────
  function defaults() {
    const sheet = [...document.styleSheets].find(s => /\/tokens\.css/.test(s.href || ''));
    const pick  = sel => {
      const rule = [...sheet.cssRules].find(r => r.selectorText === sel), out = {};
      for (const t of [...TOKENS, '--petrol']) { const v = rule.style.getPropertyValue(t).trim(); if (HEX.test(v)) out[t] = v; }
      return out;
    };
    return { dark: pick(':root'), light: pick('body.light') };
  }

  function palette(hex) {
    const base = defaults(), own = toLch(hex), k = Math.min(1.5, own.C / toLch(base.dark['--petrol']).C);
    const grey = own.C < .012;
    const tint = tokens => Object.fromEntries(Object.entries(tokens).map(([name, value]) => {
      const t = toLch(value);
      // Backgrounds stay as quiet as the default ones; the accents may be stronger.
      const strength = /^--(brand|hover)/.test(name) ? k : Math.min(k, .8);
      return [name, toHex({ L: t.L, C: grey ? 0 : t.C * strength, H: own.H })];
    }));
    const dark = tint(base.dark), light = tint(base.light);
    // Bands with white text on them (footer, panel sidebar).
    dark['--petrol'] = readable(own, '#ffffff', 8.5, -.01);
    // On light pages the chosen colour itself, darker only when it would be hard to read.
    const surface = light['--dark-4'];
    light['--brand'] = readable(own, surface, 5.2, -.01);
    const b = toLch(light['--brand']);
    light['--brand-light'] = readable({ ...b, L: b.L + .08 }, '#ffffff', 5, -.01);
    light['--hover']       = readable({ ...b, L: Math.max(b.L + .14, .5), C: grey ? 0 : Math.max(b.C, .09) }, light['--lead'], 4.6, -.01);
    dark['--brand']        = readable(toLch(dark['--brand']), dark['--dark-4'], 5.5, .01);
    dark['--hover']        = dark['--brand'];
    for (const [set, alpha] of [[dark, true], [light, false]]) {
      set['--brand-rgb'] = rgbOf(set['--brand']).map(v => Math.round(v * 255)).join(',');
      if (alpha) set['--border'] = `rgba(${set['--brand-rgb']},.28)`;
    }
    return { dark, light };
  }

  // ── Putting it on the page ────────────────────────────────────────
  const css = set => Object.entries(set).map(([k, v]) => `${k}:${v}`).join(';');
  let current = null;

  function apply(hex, keep = true) {
    hex = HEX.test(hex || '') ? hex.toLowerCase() : '';
    if (keep) try { hex ? localStorage.setItem(KEY, hex) : localStorage.removeItem(KEY); } catch (_) { /* private mode */ }
    if (hex === current) return;
    current = hex;
    let el = document.getElementById('theme-colors');
    if (!hex) el?.remove();
    else {
      const p = palette(hex);
      if (!el) { el = document.createElement('style'); el.id = 'theme-colors'; document.head.append(el); }
      el.textContent = `:root{${css(p.dark)}} body.light{${css(p.light)}}`;
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', petrol());
  }
  const petrol = () => getComputedStyle(document.documentElement).getPropertyValue('--petrol').trim() || '#063B3F';

  window.siteTheme = { apply, palette, contrast, textOn, petrol, get color() { return current || ''; } };
  try { apply(localStorage.getItem(KEY)); } catch (_) { current = ''; }
  // Someone arriving at a story or a section should not see the home page first.
  // site-news-render.js shows the page; the timer is for when it cannot.
  if (window === top && document.querySelector('meta[property="og:image"]') && location.pathname !== '/') {
    const root = document.documentElement;
    root.classList.add('arriving');
    setTimeout(() => root.classList.remove('arriving'), 6000);
  }
  // Another tab, or the members page inside the panel.
  addEventListener('storage', e => { if (e.key === KEY) apply(e.newValue, false); });
})();
