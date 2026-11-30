/*!
 * <climate-compare> — swipe between the USDA plant hardiness map and the
 * Köppen-Geiger climate map. Images and marker positions are pre-rendered by
 * tools/climate-maps/render.py into media/climate/.
 *
 *   <climate-compare region="us" src-base="https://…/media/climate/">
 *     <h3 slot="title">…</h3>
 *     <p slot="intro">…</p>
 *     <p slot="caption-a">…</p>   caption for marker pair "a"
 *     <p slot="caption-b">…</p>   caption for marker pair "b" (US only)
 *   </climate-compare>
 *
 * Attributes: region ("us" | "world"), src-base (folder with layout.json and
 * the .webp images), start (divider position 0–100, default 50),
 * pair-a-title / pair-b-title (caption headings; defaults are built from the
 * marker city names).
 *
 * Theming follows the Squarespace theme variables, like case-study-cards.js.
 */
(() => {
  if (customElements.get('climate-compare')) return;

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const layoutCache = new Map();
  const loadLayout = (base) => {
    if (!layoutCache.has(base)) {
      layoutCache.set(base, fetch(new URL('layout.json', base)).then((r) => {
        if (!r.ok) throw new Error(`layout.json ${r.status}`);
        return r.json();
      }));
    }
    return layoutCache.get(base);
  };

  /* Same 6×6 texture geometry as Planet A's renderPatternImage.ts, as SVG. */
  const TEXTURE_MARKS = {
    'none': '',
    'dots-sparse': '<circle cx="3" cy="3" r=".7"/>',
    'dots-dense': '<circle cx="1.5" cy="1.5" r=".6"/><circle cx="4.5" cy="4.5" r=".6"/>',
    'diag-right': '<path d="M0 6 6 0" stroke-width=".8"/>',
    'diag-left': '<path d="M0 0 6 6" stroke-width=".8"/>',
    'horizontal': '<path d="M0 3h6" stroke-width=".8"/>',
    'vertical': '<path d="M3 0v6" stroke-width=".8"/>',
    'cross-hatch': '<path d="M0 6 6 0M0 0l6 6" stroke-width=".6"/>',
    'grid': '<path d="M0 3h6M3 0v6" stroke-width=".6"/>',
  };
  let swatchId = 0;
  const swatch = (bg, mark, texture) => {
    const id = `cc-sw-${++swatchId}`;
    const marks = TEXTURE_MARKS[texture] || '';
    return `<svg class="sw" viewBox="0 0 18 18" aria-hidden="true">
      <defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="${bg}"/><g fill="${mark}" stroke="${mark}" stroke-linecap="round">${marks}</g>
      </pattern></defs><rect width="18" height="18" rx="3" fill="url(#${id})"/></svg>`;
  };

  const STYLE = /* css */ `
    :host {
      --_text: var(--cc-text, var(--paragraphMediumColor, #182a39));
      --_muted: var(--cc-muted, #415d77);
      --_accent: var(--cc-accent, #007c85);
      --_surface: var(--cc-surface, #ffffff);
      --_line: var(--cc-line, rgba(24, 42, 57, .14));
      --_heading-font: var(--cc-heading-font, var(--heading-font-font-family, Georgia, serif));
      --_body-font: var(--cc-body-font, var(--body-font-font-family, system-ui, sans-serif));
      --_radius: var(--cc-radius, 20px);
      --_pill: var(--cc-pill-radius, var(--primary-button-rounded-border-top-left-radius, 999px));
      --_pos: 50%;
      display: block;
      container-type: inline-size;
      color: var(--_text);
      font-family: var(--_body-font);
      text-align: start;
    }
    * { box-sizing: border-box; }
    .card {
      background: var(--_surface);
      border: 1px solid var(--_line);
      border-radius: var(--_radius);
      padding: clamp(14px, 3.5cqw, 32px);
    }
    ::slotted([slot="title"]) {
      font-family: var(--_heading-font) !important;
      font-weight: 400 !important;
      font-size: clamp(1.35rem, 1rem + 2cqw, 2rem) !important;
      line-height: 1.2 !important;
      margin: 0 0 8px !important;
      color: var(--_text) !important;
    }
    ::slotted([slot="intro"]) {
      margin: 0 0 18px !important;
      font-size: 1rem !important;
      line-height: 1.55 !important;
      color: var(--_text) !important;
      max-width: none !important;
    }

    /* ---------- the swipe stage ---------- */
    .stage {
      position: relative;
      width: 100%;
      aspect-ratio: var(--_ratio, 16 / 9);
      touch-action: pan-y;
      user-select: none;
      -webkit-user-select: none;
      cursor: ew-resize;
      -webkit-tap-highlight-color: transparent;
    }
    .stage img {
      position: absolute; inset: 0;
      width: 100%; height: 100%;
      display: block;
      pointer-events: none;
      -webkit-user-drag: none;
    }
    .top { clip-path: inset(0 calc(100% - var(--_pos)) 0 0); }
    .sides {
      display: flex; justify-content: space-between; gap: 8px;
      margin-bottom: 8px;
    }
    .side {
      font: 600 clamp(.75rem, .6rem + .6cqw, .875rem)/1.2 var(--_body-font);
      padding: 6px 12px;
      border-radius: var(--_pill);
      border: 1px solid var(--_line);
      color: var(--_text);
      white-space: nowrap;
    }
    .side.left::before { content: "← "; }
    .side.right::after { content: " →"; }

    .divider {
      position: absolute; top: 0; bottom: 0;
      left: var(--_pos);
      width: 0;
      z-index: 4;
      pointer-events: none;
    }
    .divider::before {
      content: ""; position: absolute; top: 0; bottom: 0; left: -1px; width: 2px;
      background: var(--_text);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, .8);
    }
    .handle {
      position: absolute; top: 50%; left: 0;
      width: 44px; height: 44px;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      background: var(--_text);
      color: #fff;
      display: grid; place-items: center;
      box-shadow: 0 2px 8px rgba(24, 42, 57, .3), 0 0 0 2px #fff;
    }
    .handle svg { width: 22px; height: 22px; }
    .range:focus-visible ~ .divider .handle { outline: 3px solid var(--_accent); outline-offset: 3px; }
    .range {
      position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0;
      overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;
    }

    /* inset frames (US territories) */
    .inset {
      position: absolute;
      border: 1px solid var(--_line);
      border-radius: 8px;
      pointer-events: none;
      z-index: 1;
    }
    .inset span {
      position: absolute; top: 4px; left: 6px; right: 4px;
      font: 500 clamp(.5625rem, .3rem + 1cqw, .75rem)/1.15 var(--_body-font);
      color: var(--_muted);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    @container (max-width: 520px) { .inset span { display: none; } }

    /* city markers */
    .marker {
      position: absolute;
      transform: translate(-50%, -50%);
      width: 12px; height: 12px;
      border-radius: 50%;
      border: 2px solid #fff;
      background: var(--_text);
      box-shadow: 0 0 0 1px var(--_text);
      pointer-events: none;
      z-index: 2;
    }
    .marker[data-pair="b"] { background: #fff; border: 3px solid var(--_text); box-shadow: 0 0 0 1px #fff; }
    .marker b {
      position: absolute; left: 14px; top: 50%;
      transform: translateY(-50%);
      font: 600 clamp(.625rem, .45rem + .8cqw, .8125rem)/1 var(--_body-font);
      color: var(--_text);
      white-space: nowrap;
      padding: 3px 6px;
      border-radius: 6px;
      background: rgba(255, 255, 255, .9);
    }
    .marker[data-flip] b { left: auto; right: 14px; }

    /* ---------- below the map ---------- */
    .disclaimer {
      margin: 12px 0 0;
      font-size: .875rem;
      line-height: 1.45;
      color: var(--_text);
    }
    .disclaimer strong { font-weight: 600; }
    .pairs {
      display: grid;
      gap: 12px;
      margin-top: 20px;
    }
    @container (min-width: 720px) { .pairs.two { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    .pair {
      border: 1px solid var(--_line);
      border-radius: 14px;
      padding: 14px 16px;
      min-width: 0;
    }
    .pair h4 {
      margin: 0 0 8px;
      font: 600 1rem/1.3 var(--_body-font);
      display: flex; align-items: center; gap: 8px;
    }
    .pair h4 i {
      flex: none; width: 12px; height: 12px; border-radius: 50%;
      background: var(--_text); border: 2px solid #fff; box-shadow: 0 0 0 1px var(--_text);
    }
    .pair[data-pair="b"] h4 i { background: #fff; border: 3px solid var(--_text); box-shadow: none; }
    .pair dl { margin: 0 0 8px; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; font-size: .875rem; line-height: 1.4; }
    .pair dt { color: var(--_muted); }
    .pair dd { margin: 0; }
    ::slotted([slot^="caption"]) { margin: 0 !important; font-size: .9375rem !important; line-height: 1.5 !important; color: var(--_text) !important; }

    details { margin-top: 18px; border-top: 1px solid var(--_line); padding-top: 12px; }
    summary {
      cursor: pointer;
      font: 600 .9375rem/1.3 var(--_body-font);
      color: var(--_accent);
      min-height: 44px; display: flex; align-items: center;
    }
    summary:focus-visible { outline: 3px solid var(--_accent); outline-offset: 2px; border-radius: 4px; }
    .legends { display: grid; gap: 20px; margin-top: 8px; }
    @container (min-width: 720px) { .legends { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); } }
    .legends h5 { margin: 0 0 8px; font: 600 .875rem/1.3 var(--_body-font); }
    .legends ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px 14px; font-size: .8125rem; line-height: 1.25; }
    .usda ul { grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); }
    .koppen ul { grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); }
    .legends li { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .legends li span { min-width: 0; }
    .sw { flex: none; width: 18px; height: 18px; }
    .chip { flex: none; width: 18px; height: 18px; border-radius: 3px; }
    .credits { margin: 14px 0 0; font-size: .75rem; line-height: 1.5; color: var(--_muted); }
    .error { padding: 24px; color: var(--_muted); }
  `;

  const ARROWS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6 3 12l6 6M15 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const ALT = {
    us: {
      usda: 'USDA plant hardiness zones for the United States, Alaska, Hawaii and Puerto Rico, colored by coldest winter temperature.',
      koppen: 'Köppen-Geiger climate zones for the United States, Alaska, Hawaii and Puerto Rico, showing deserts, steppes, Mediterranean, humid subtropical and continental climates.',
    },
    world: {
      usda: 'World map. USDA plant hardiness zones exist only for the United States; every other country is marked as having no USDA data.',
      koppen: 'World map of Köppen-Geiger climate zones covering every continent.',
    },
  };

  class ClimateCompare extends HTMLElement {
    static get observedAttributes() { return ['region', 'src-base', 'start']; }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._pos = 50;
    }

    connectedCallback() { this._render(); }
    attributeChangedCallback(_n, a, b) { if (a !== b && this.isConnected) this._render(); }

    async _render() {
      const region = this.getAttribute('region') === 'world' ? 'world' : 'us';
      const base = new URL(this.getAttribute('src-base') || './media/climate/', document.baseURI).href;
      this._pos = Math.min(100, Math.max(0, Number(this.getAttribute('start') ?? 50) || 50));
      const token = (this._token = {});
      let layout;
      try {
        layout = await loadLayout(base);
      } catch (e) {
        this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="card"><slot name="title"></slot><p class="error">The climate maps could not be loaded.</p></div>`;
        console.warn('[climate-compare]', e);
        return;
      }
      if (token !== this._token) return;
      const view = layout[region];
      const alt = ALT[region];
      const W = view.width, H = view.height;

      const markers = view.markers.map((m) => `
        <span class="marker" data-pair="${esc(m.pair)}" ${(m.flip ?? m.x > 0.85) ? 'data-flip' : ''} style="left:${m.x * 100}%;top:${m.y * 100}%">
          <b>${esc(m.name)}</b></span>`).join('');
      const insets = view.insets.map((f) => `
        <div class="inset" style="left:${f.x * 100}%;top:${f.y * 100}%;width:${f.w * 100}%;height:${f.h * 100}%">
          <span>${esc(f.label)}</span></div>`).join('');

      const pairs = [...new Set(view.markers.map((m) => m.pair))];
      const kName = Object.fromEntries(view.legend.koppen.map((k) => [k.code, k.name]));
      const pairCards = pairs.map((p) => {
        const ms = view.markers.filter((m) => m.pair === p);
        const title = this.getAttribute(`pair-${p}-title`) ||
          (region === 'world' ? 'Mediterranean climate twins' : ms.map((m) => m.name).join(' ↔ '));
        let usdaRow, kRow;
        if (region === 'us') {
          usdaRow = `<dt>USDA</dt><dd>${ms.map((m) => `${esc(m.name)} ${esc(m.usda)}`).join(' · ')} <em>(the same)</em></dd>`;
          kRow = `<dt>Köppen</dt><dd>${ms.map((m) => `${esc(m.name)} ${esc(m.koppen)}${kName[m.koppen] ? ` (${esc(kName[m.koppen])})` : ''}`).join(' · ')}</dd>`;
        } else {
          // Group cities by climate code: "Csa Hot-summer Mediterranean: Los Angeles, Perth, Rome"
          const withZone = ms.filter((m) => m.usda);
          usdaRow = `<dt>USDA</dt><dd>${withZone.length
            ? `Only ${withZone.map((m) => `${esc(m.name)} (${esc(m.usda)})`).join(', ')}. The others have no USDA zone.`
            : 'None of these places has a USDA zone.'}</dd>`;
          const byCode = {};
          ms.forEach((m) => (byCode[m.koppen] ||= []).push(m.name));
          kRow = `<dt>Köppen</dt><dd>${Object.entries(byCode).map(([code, names]) =>
            `<strong>${esc(code)}</strong> ${esc(kName[code] || '')}: ${names.map(esc).join(', ')}`).join('<br>')}</dd>`;
        }
        return `<article class="pair" data-pair="${esc(p)}">
          <h4><i aria-hidden="true"></i>${esc(title)}</h4>
          <dl>${usdaRow}${kRow}</dl>
          <slot name="caption-${esc(p)}"></slot>
        </article>`;
      }).join('');

      const usdaLegend = view.legend.usda.map((z) =>
        `<li><span class="chip" style="background:${z.color}"></span><span title="${esc(z.label)}">${esc(z.zone)}</span></li>`).join('') +
        (view.legend.usdaNoData ? `<li style="grid-column:1/-1">${swatch('#e5e5e5', '#a3a3a3', 'diag-left')}<span>No USDA data</span></li>` : '');
      const koppenLegend = view.legend.koppen.map((k) =>
        `<li>${swatch(k.bg, k.mark, k.texture)}<span><strong>${esc(k.code)}</strong> ${esc(k.name)}</span></li>`).join('');

      this.shadowRoot.innerHTML = `
        <style>${STYLE}</style>
        <div class="card">
          <slot name="title"></slot>
          <slot name="intro"></slot>
          <div class="sides" aria-hidden="true"><span class="side left">USDA hardiness</span><span class="side right">Köppen climate</span></div>
          <div class="stage" style="--_ratio:${W} / ${H}; --_pos:${this._pos}%">
            <img class="bottom" src="${base}${region}-koppen.webp" width="${W}" height="${H}" alt="${esc(alt.koppen)}" loading="lazy" decoding="async" draggable="false">
            <img class="top" src="${base}${region}-usda.webp" width="${W}" height="${H}" alt="${esc(alt.usda)}" loading="lazy" decoding="async" draggable="false">
            ${insets}
            ${markers}
            <input class="range" type="range" min="0" max="100" step="1" value="${this._pos}"
              aria-label="Compare maps: left of the divider is USDA hardiness zones, right is Köppen climate zones">
            <div class="divider" aria-hidden="true"><div class="handle">${ARROWS}</div></div>
          </div>
          <p class="disclaimer"><strong>Not the official USDA Plant Hardiness Zone Map.</strong>
            Recolored and reprojected from USDA/Oregon State 2023 data for comparison.</p>
          <div class="pairs ${pairs.length > 1 ? 'two' : ''}">${pairCards}</div>
          <details>
            <summary>Show map key</summary>
            <div class="legends">
              <section class="usda"><h5>USDA hardiness zones (coldest winter night)</h5><ul>${usdaLegend}</ul></section>
              <section class="koppen"><h5>Köppen climate zones on this map</h5><ul>${koppenLegend}</ul></section>
            </div>
          </details>
          <p class="credits">Sources: ${esc(layout.credits.usda)} ${esc(layout.credits.koppen)} Boundaries: ${esc(layout.credits.boundaries)}</p>
        </div>`;
      this._wire();
    }

    _wire() {
      const root = this.shadowRoot;
      const stage = root.querySelector('.stage');
      const range = root.querySelector('.range');
      const set = (pct) => {
        this._pos = Math.min(100, Math.max(0, pct));
        stage.style.setProperty('--_pos', `${this._pos}%`);
        if (Number(range.value) !== Math.round(this._pos)) range.value = String(Math.round(this._pos));
        range.setAttribute('aria-valuetext', `${Math.round(this._pos)}% USDA, ${100 - Math.round(this._pos)}% Köppen`);
      };
      const fromEvent = (e) => {
        const r = stage.getBoundingClientRect();
        return ((e.clientX - r.left) / r.width) * 100;
      };
      set(this._pos);
      range.addEventListener('input', () => set(Number(range.value)));

      // Mouse/pen: press anywhere and drag. Touch: only a horizontal drag
      // moves the divider, so a vertical swipe still scrolls the page.
      let drag = null;
      // Without this, the browser's own mousedown handling moves focus to the
      // page after we focus the range, so arrow keys stop working after a drag.
      stage.addEventListener('mousedown', (e) => e.preventDefault());
      stage.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, active: e.pointerType !== 'touch' };
        if (drag.active) {
          try { stage.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
          set(fromEvent(e));
          range.focus({ preventScroll: true });
        }
      });
      stage.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.active) {
          const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
          if (dy > 8 && dy > dx) { drag = null; return; }
          if (dx < 6) return;
          drag.active = true;
          try { stage.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
        }
        set(fromEvent(e));
      });
      const end = (e) => {
        if (drag && e.pointerId === drag.id) {
          // a touch tap (no drag) jumps the divider to the tapped point
          if (!drag.active && e.type === 'pointerup') set(fromEvent(e));
          drag = null;
        }
      };
      stage.addEventListener('pointerup', end);
      stage.addEventListener('pointercancel', end);
    }
  }

  customElements.define('climate-compare', ClimateCompare);
})();
