/*!
 * Case Study Cards — <case-study-card> + <case-study-grid> + <case-study-header> + <case-study-footer>
 * Self-contained web components for embedding in Squarespace (or any site).
 * Styles live in Shadow DOM, so nothing here can restyle the host site and
 * the host site's CSS can't break the cards.
 *
 * Theming: colors and fonts fall back to Squarespace's own theme variables
 * (--heading-font-font-family, --paragraphMediumColor, …), which inherit into
 * the Shadow DOM, so the cards follow the site's Site Styles automatically.
 */
(() => {
  if (window.customElements.get('case-study-card')) return; // safe to load twice

  /* ------------------------------------------------------------------ */
  /* Shared helpers                                                      */
  /* ------------------------------------------------------------------ */

  const mqHover = matchMedia('(hover: hover) and (pointer: fine)');
  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const PLATFORM_NAMES = {
    ios: 'iOS', ipados: 'iPadOS', android: 'Android', web: 'Web', macos: 'macOS',
    windows: 'Windows', watchos: 'watchOS', visionos: 'visionOS', tvos: 'tvOS',
    desktop: 'Desktop', mobile: 'Mobile', tablet: 'Tablet', kiosk: 'Kiosk',
  };

  const ICON = {
    lock: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.25 7V5.25a2.75 2.75 0 0 1 5.5 0V7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="3" y="7" width="10" height="7.25" rx="1.75" fill="currentColor"/></svg>',
    shield: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 2.75 3.5v4c0 3.3 2.2 5.9 5.25 7 3.05-1.1 5.25-3.7 5.25-7v-4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M5.6 8.1 7.3 9.8l3.2-3.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.3v9.4a.6.6 0 0 0 .9.5l7.4-4.7a.6.6 0 0 0 0-1L5.9 2.8a.6.6 0 0 0-.9.5z" fill="currentColor"/></svg>',
  };

  /* Design tokens shared by the card and the grid. Every value can be
     overridden with a --csc-* property, and most fall back to the
     Squarespace theme variable of the section the cards sit in. */
  const TOKENS = /* css */ `
    --_text: var(--csc-text, var(--paragraphMediumColor, #182a39));
    --_muted: var(--csc-muted, #415d77);
    --_accent: var(--csc-accent, #007c85);
    --_accent-contrast: var(--csc-accent-contrast, #ffffff);
    --_page-bg: var(--csc-page-bg, var(--siteBackgroundColor, #eef6f7));
    --_surface: var(--csc-surface, #ffffff);
    --_line: var(--csc-line, rgba(24, 42, 57, .12));
    --_card-radius: var(--csc-card-radius, 20px);
    --_pad: var(--csc-card-padding, clamp(14px, 4.5%, 22px));
    --_skeleton: var(--csc-skeleton, #dbe8eb);
    --_skeleton-hi: var(--csc-skeleton-highlight, #f2f8f9);
    --_panel-radius: var(--csc-panel-radius, 12px);
    --_offset: var(--csc-shadow-offset, 8px);
    --_pill: var(--csc-pill-radius, var(--primary-button-rounded-border-top-left-radius, 999px));
    --_heading-font: var(--csc-heading-font, var(--heading-font-font-family, Georgia, serif));
    --_body-font: var(--csc-body-font, var(--body-font-font-family, system-ui, sans-serif));
    --_live: var(--csc-live, #006b73);
    --_live-bg: var(--csc-live-bg, #d3eef0);
    --_progress: var(--csc-progress, #7f5200);
    --_progress-bg: var(--csc-progress-bg, #fbeccb);
    --_chip: var(--csc-chip, #182a39);
    --_chip-bg: var(--csc-chip-bg, rgba(24, 42, 57, .07));
    --_focus: var(--csc-focus, #007c85);
    --_ease: cubic-bezier(.2, .7, .2, 1);
  `;

  /* One IntersectionObserver for every card in "scroll" mode: the card crossing
     the middle of the screen plays; everything else pauses. */
  const scrollPlayer = (() => {
    const inBand = new Set();
    let active = null;
    const pick = () => {
      const mid = innerHeight / 2;
      let best = null, bestDist = Infinity;
      inBand.forEach((card) => {
        const r = card.getBoundingClientRect();
        const d = Math.abs(r.top + r.height / 2 - mid);
        if (d < bestDist) { bestDist = d; best = card; }
      });
      if (best !== active) {
        active?._pause();
        active = best;
        active?._play();
      }
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) inBand.add(e.target); else inBand.delete(e.target);
      });
      pick();
    }, { rootMargin: '-45% 0px -45% 0px', threshold: 0 }); // a band across the middle 10% of the screen
    return {
      add(card) { io.observe(card); },
      remove(card) {
        io.unobserve(card);
        inBand.delete(card);
        if (active === card) { active._pause(); active = null; pick(); }
      },
    };
  })();

  /* Loads the poster only when a card gets near the viewport. */
  const nearViewport = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      nearViewport.unobserve(e.target);
      e.target.getRootNode().host._loadPoster();
    });
  }, { rootMargin: '400px 0px' });

  /* ------------------------------------------------------------------ */
  /* <case-study-card>                                                   */
  /* ------------------------------------------------------------------ */

  const CARD_CSS = /* css */ `
    :host {
      ${TOKENS}
      --_gradient: linear-gradient(135deg, #4fb0ba, #3fa2ac);
      --_panel-shadow: rgba(24, 42, 57, .22);
      --_ratio: 16 / 9;
      display: block;
      min-width: 0;
      color: var(--_text);
      font-family: var(--_body-font);
      text-align: start; /* don't inherit a centered Squarespace section */
      -webkit-font-smoothing: antialiased;
    }
    :host([hidden]) { display: none; }
    * { box-sizing: border-box; }

    .card {
      position: relative;
      display: grid;
      grid-template-rows: auto 1fr;
      height: 100%;
      background: var(--_surface);
      border: 1px solid var(--_line);
      border-radius: var(--_card-radius);
      overflow: hidden; /* clips the full-bleed hero to the card's corners */
      transition: border-color .35s var(--_ease), box-shadow .35s var(--_ease);
    }
    :host(:hover) .card {
      border-color: color-mix(in srgb, var(--_text) 22%, transparent);
      box-shadow: 0 18px 36px -24px rgba(11, 26, 38, .35);
    }
    /* focus ring drawn inside, since the card clips its overflow */
    .card:has(.title-link:focus-visible) { outline: 3px solid var(--_focus); outline-offset: -3px; }

    /* ---------- hero: full-bleed gradient panel; the demo frame carries the site's hard offset shadow ---------- */
    .media {
      position: relative;
      padding: clamp(18px, 7%, 36px) clamp(18px, 7%, 36px) calc(clamp(18px, 7%, 36px) + var(--_offset) / 2);
      background: var(--_gradient);
      isolation: isolate;
    }
    .frame {
      position: relative;
      aspect-ratio: var(--_ratio);
      max-width: 100%;
      border-radius: 8px;
      overflow: hidden;
      background: rgba(255, 255, 255, .5);
      box-shadow: var(--_offset) var(--_offset) 0 var(--_panel-shadow);
      transition: transform .35s var(--_ease), box-shadow .35s var(--_ease);
    }
    :host(:hover) .frame,
    .card:has(.title-link:focus-visible) .frame {
      transform: translate(-3px, -3px);
      box-shadow: calc(var(--_offset) + 3px) calc(var(--_offset) + 3px) 0 var(--_panel-shadow);
    }
    .frame img, .frame video {
      position: absolute; inset: 0;
      width: 100%; height: 100%;
      object-fit: cover;
      display: block;
    }
    .frame video { opacity: 0; transition: opacity .3s ease; }
    :host([data-playing]) .frame video { opacity: 1; }

    .hint {
      position: absolute; right: 10px; bottom: 10px;
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 10px 5px 8px;
      border-radius: var(--_pill);
      background: rgba(24, 42, 57, .78);
      color: #fff;
      font: 600 11px/1 var(--_body-font);
      letter-spacing: .02em;
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      transition: opacity .25s ease, transform .25s ease;
      pointer-events: none;
    }
    .hint svg { width: 10px; height: 10px; }
    :host([data-playing]) .hint,
    :host(:not([data-mode="hover"])) .hint,
    :host(:not([data-has-video])) .hint { opacity: 0; transform: translateY(4px); }

    /* status sits on the image, opposite the Preview hint */
    .on-image {
      position: absolute; left: 10px; bottom: 10px;
      z-index: 1;
      pointer-events: none;
    }
    .on-image .chip {
      height: 24px;
      padding: 0 10px;
      font-size: 12px; font-weight: 600;
      background: rgba(255, 255, 255, .94);
      box-shadow: 0 2px 8px -2px rgba(11, 26, 38, .3);
    }
    .on-image .chip.status-live { background: rgba(255, 255, 255, .94); }
    .on-image .chip.status-in-progress { background: rgba(255, 255, 255, .94); }

    .buffering {
      position: absolute; right: 10px; top: 10px;
      width: 18px; height: 18px;
      border-radius: 50%;
      border: 2px solid rgba(255,255,255,.45);
      border-top-color: #fff;
      opacity: 0;
      animation: spin .8s linear infinite;
      transition: opacity .2s;
      pointer-events: none;
    }
    :host([data-buffering]) .buffering { opacity: 1; }

    /* ---------- text ---------- */
    .body {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 18px var(--_pad) var(--_pad);
      min-width: 0;
    }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px;
      height: 26px;
      padding: 0 11px;
      border-radius: var(--_pill);
      background: var(--_chip-bg);
      color: var(--_chip);
      font: 500 13px/1 var(--_body-font);
      white-space: nowrap;
    }
    .chip svg { width: 12px; height: 12px; flex: none; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .chip.status-live { background: var(--_live-bg); color: var(--_live); }
    .chip.status-in-progress { background: var(--_progress-bg); color: var(--_progress); }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; position: relative; }
    .status-live .dot::after {
      content: ""; position: absolute; inset: -3px; border-radius: 50%;
      border: 1.5px solid currentColor; opacity: 0;
      animation: pulse 2.2s ease-out infinite;
    }
    .status-in-progress .dot { background: transparent; border: 1.75px solid currentColor; }
    .status-in-progress .dot::after {
      content: ""; position: absolute; inset: 0; border-radius: 50%;
      background: conic-gradient(currentColor 0 50%, transparent 0);
      transform: scale(.55);
    }

    .meta {
      margin: 0;
      display: flex; flex-wrap: wrap; align-items: center; gap: 2px 7px;
      color: var(--_muted);
      font-size: 14px; line-height: 1.45;
    }
    .meta .company { color: var(--_text); font-weight: 700; }
    .meta .sep { opacity: .5; }

    .title-link { color: inherit; text-decoration: none; outline: none; display: block; }
    /* Stretch the title's link over the whole card: one link, one tab stop. */
    .title-link::after { content: ""; position: absolute; inset: 0; z-index: 2; border-radius: var(--_card-radius); }

    ::slotted([slot="title"]) {
      margin: 0 !important;
      font-family: var(--_heading-font) !important;
      font-weight: 400 !important;
      font-size: var(--csc-title-size, 1.6rem) !important;
      line-height: 1.15 !important;
      letter-spacing: -0.02em !important;
      color: var(--_text) !important;
      text-wrap: balance;
    }
    ::slotted([slot="description"]) {
      margin: 0 !important;
      font-family: var(--_body-font) !important;
      font-size: var(--csc-description-size, 1.0625rem) !important;
      line-height: 1.55 !important;
      color: var(--_text) !important;
    }

    .footer {
      margin-top: auto;
      padding-top: 6px;
      display: flex; flex-wrap: nowrap; align-items: center; justify-content: space-between;
      gap: 12px;
    }
    .footer .facts { flex: 1 1 auto; min-width: 0; }
    .footer .cta { flex: none; }
    .facts {
      margin: 0;
      display: flex; flex-wrap: wrap; align-items: center; gap: 4px 0;
      color: var(--_muted);
      font-size: 14px; line-height: 1.4;
      font-variant-numeric: tabular-nums;
    }
    .facts { column-gap: 12px; }
    .facts .platforms { white-space: nowrap; }
    .facts .year { font-weight: 700; color: var(--_text); }

    /* matches the site's outlined pill "View Case Study" button; fills on hover */
    .cta {
      display: inline-flex; align-items: center;
      min-height: 44px;
      padding: 0 22px;
      border: 2px solid var(--_accent);
      border-radius: var(--_pill);
      color: var(--_accent);
      font: 700 15px/1 var(--_body-font);
      white-space: nowrap;
      transition: background-color .25s ease, color .25s ease;
    }
    :host(:hover) .cta,
    .card:has(.title-link:focus-visible) .cta { background: var(--_accent); color: var(--_accent-contrast); }

    /* ---------- horizontal (extra-large screens): alternating rows, like the site ---------- */
    :host([data-layout="horizontal"]) .card {
      grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr);
      grid-template-rows: none;
      align-items: stretch;
    }
    /* the panel fills its whole half of the card, top to bottom and out to the edge */
    :host([data-layout="horizontal"]) .media {
      display: flex; align-items: center;
      padding: clamp(24px, 4%, 40px);
    }
    :host([data-layout="horizontal"]) .frame { width: 100%; }
    :host([data-layout="horizontal"][data-flip]) .media { order: 2; }
    :host([data-layout="horizontal"][data-flip]) .card,
    :host([data-layout="horizontal"][data-flip]) .skeleton { grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr); }
    :host([data-layout="horizontal"]) .body { padding: clamp(24px, 3.5%, 48px); gap: 16px; justify-content: center; }
    /* title and description use the full width of the text column */
    :host([data-layout="horizontal"]) ::slotted([slot="title"]) { font-size: var(--csc-title-size-lg, 2.6rem) !important; max-width: none !important; width: 100%; text-wrap: pretty; }
    :host([data-layout="horizontal"]) ::slotted([slot="description"]) { font-size: var(--csc-description-size-lg, 1.125rem) !important; max-width: none !important; width: 100%; }
    :host([data-layout="horizontal"]) .footer { margin-top: 8px; flex-direction: column; align-items: flex-start; gap: 20px; }

    /* ---------- loading skeleton ---------- */
    .skeleton {
      position: absolute; inset: 0;
      z-index: 3;
      display: grid;
      grid-template-rows: auto 1fr;
      background: var(--_surface);
      pointer-events: none;
      transition: opacity .45s ease, visibility 0s linear .45s;
    }
    :host([data-state="ready"]) .skeleton { opacity: 0; visibility: hidden; }
    .sk-media {
      padding: clamp(18px, 7%, 36px) clamp(18px, 7%, 36px) calc(clamp(18px, 7%, 36px) + var(--_offset) / 2);
      background: var(--_skeleton);
    }
    .sk-media div { aspect-ratio: var(--_ratio); border-radius: 8px; }
    .sk-body { padding: 18px var(--_pad) var(--_pad); display: flex; flex-direction: column; gap: 12px; }
    .sk-row { display: flex; gap: 6px; }
    .sk { border-radius: 6px; height: 12px; }
    .shimmer {
      background: linear-gradient(90deg, var(--_skeleton) 0%, var(--_skeleton-hi) 40%, var(--_skeleton) 80%) 0 0 / 250% 100%;
      animation: shimmer 1.3s linear infinite;
    }
    .sk-media .shimmer { background-image: linear-gradient(90deg, rgba(255,255,255,.3) 0%, rgba(255,255,255,.75) 40%, rgba(255,255,255,.3) 80%); }
    :host([data-layout="horizontal"]) .skeleton {
      grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr);
      grid-template-rows: none;
      align-items: stretch;
    }
    :host([data-layout="horizontal"]) .sk-media { display: flex; align-items: center; padding: clamp(24px, 4%, 40px); }
    :host([data-layout="horizontal"]) .sk-media div { width: 100%; }
    :host([data-layout="horizontal"][data-flip]) .sk-media { order: 2; }
    :host([data-layout="horizontal"][data-flip]) .skeleton { grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr); }
    :host([data-layout="horizontal"]) .sk-body { padding: clamp(24px, 3.5%, 48px); justify-content: center; }

    @keyframes shimmer { to { background-position: -250% 0; } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pulse { 0% { opacity: .9; transform: scale(.6); } 80%, 100% { opacity: 0; transform: scale(1.6); } }

    /* ---------- mockup: the clip already contains its device mockup and coloured panel ----------
       The frame keeps its size (so heroes line up across a row) but drops its shadow, and the image/video
       fill the whole hero instead. Set gradient-from/to to the clip's panel colour so any edges blend in. */
    :host([mockup]) .media { overflow: hidden; } /* keeps the hover zoom inside the hero */
    :host([mockup]) .frame { position: static; background: none; box-shadow: none; border-radius: 0; overflow: visible; transform: none; }
    :host([mockup]:hover) .frame, :host([mockup]) .card:has(.title-link:focus-visible) .frame { transform: none; box-shadow: none; }
    :host([mockup]) .frame img, :host([mockup]) .frame video { object-fit: contain; transition: opacity .3s ease, transform .5s var(--_ease); }
    :host([mockup]:hover) .frame img, :host([mockup]:hover) .frame video { transform: scale(1.03); }

    @media (prefers-reduced-motion: reduce) {
      .frame, .cta { transition: none; }
      :host(:hover) .frame, .card:has(.title-link:focus-visible) .frame { transform: none; }
      :host([mockup]:hover) .frame img, :host([mockup]:hover) .frame video { transform: none; }
      .shimmer, .status-live .dot::after, .buffering { animation: none; }
    }
  `;

  const SKELETON = `
    <div class="skeleton" aria-hidden="true">
      <div class="sk-media"><div class="shimmer"></div></div>
      <div class="sk-body">
        <div class="sk-row"><div class="sk shimmer" style="width:130px;height:26px;border-radius:999px"></div></div>
        <div class="sk shimmer" style="width:55%"></div>
        <div class="sk shimmer" style="width:85%;height:24px"></div>
        <div class="sk shimmer" style="width:100%"></div>
        <div class="sk shimmer" style="width:70%"></div>
        <div class="sk-row" style="justify-content:space-between;align-items:center;margin-top:6px"><div class="sk shimmer" style="width:30%"></div><div class="sk shimmer" style="width:150px;height:44px;border-radius:999px"></div></div>
      </div>
    </div>`;

  class CaseStudyCard extends HTMLElement {
    static get observedAttributes() {
      return ['href', 'status', 'company', 'product', 'feature', 'confidential', 'protected',
        'year', 'platforms', 'video', 'poster', 'gradient', 'gradient-from', 'gradient-via',
        'gradient-to', 'gradient-angle', 'shadow-color', 'media-ratio', 'play-mode', 'layout',
        'target', 'cta'];
    }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._posterLoaded = false;
      this._wantPlay = false;
      this._mode = 'none';
      this._onEnter = () => { if (this._mode === 'hover') this._play(); };
      this._onLeave = () => { if (this._mode === 'hover' && !this.matches(':focus-within')) this._pause(); };
      this._onFocusIn = () => { if (this._mode === 'hover') this._play(); };
      this._onFocusOut = () => { if (this._mode === 'hover' && !this.matches(':hover')) this._pause(); };
      this._onMQ = () => this._applyMode();
    }

    connectedCallback() {
      if (!this._built) this._build();
      this.setAttribute('data-state', this._posterLoaded ? 'ready' : 'loading');
      this._card.setAttribute('aria-busy', String(!this._posterLoaded));
      this.addEventListener('pointerenter', this._onEnter);
      this.addEventListener('pointerleave', this._onLeave);
      this.addEventListener('focusin', this._onFocusIn);
      this.addEventListener('focusout', this._onFocusOut);
      mqHover.addEventListener?.('change', this._onMQ);
      mqReduce.addEventListener?.('change', this._onMQ);
      nearViewport.observe(this._media);
      this._applyMode();
    }

    disconnectedCallback() {
      this.removeEventListener('pointerenter', this._onEnter);
      this.removeEventListener('pointerleave', this._onLeave);
      this.removeEventListener('focusin', this._onFocusIn);
      this.removeEventListener('focusout', this._onFocusOut);
      mqHover.removeEventListener?.('change', this._onMQ);
      mqReduce.removeEventListener?.('change', this._onMQ);
      nearViewport.unobserve(this._media);
      if (this._mode === 'scroll') scrollPlayer.remove(this);
      this._mode = 'none';
      this._pause();
    }

    attributeChangedCallback(name) {
      if (!this._built) return;
      if (name === 'poster') { this._posterLoaded = false; this._loadPoster(); return; }
      if (name === 'video') { this._video.removeAttribute('src'); this._videoSet = false; this.toggleAttribute('data-has-video', !!this.getAttribute('video')); return; }
      if (name === 'play-mode') { this._applyMode(); return; }
      if (name === 'layout') { this._syncLayout(); return; }
      this._renderBody();
      this._applyGradient();
    }

    /* ---------- build ---------- */
    _build() {
      this._built = true;
      this.shadowRoot.innerHTML = `
        <style>${CARD_CSS}</style>
        <article class="card" part="card">
          <div class="media" part="media">
            <div class="frame" part="frame">
              <img class="poster" alt="" decoding="async">
              <video muted playsinline loop preload="none" tabindex="-1" aria-hidden="true" disablepictureinpicture disableremoteplayback></video>
              <span class="on-image"></span>
              <span class="hint" aria-hidden="true">${ICON.play}Preview</span>
              <span class="buffering" aria-hidden="true"></span>
            </div>
          </div>
          <div class="body" part="body"></div>
          ${SKELETON}
        </article>`;
      const $ = (s) => this.shadowRoot.querySelector(s);
      this._card = $('.card');
      this._media = $('.media');
      this._img = $('.poster');
      this._video = $('video');
      this._body = $('.body');
      this._onImage = $('.on-image');
      this._video.muted = true; // must be set as a property too for iOS autoplay

      this._video.addEventListener('waiting', () => this.toggleAttribute('data-buffering', this._wantPlay));
      this._video.addEventListener('playing', () => {
        this.removeAttribute('data-buffering');
        if (this._wantPlay) this.setAttribute('data-playing', '');
      });
      this._video.addEventListener('error', () => { this.removeAttribute('data-buffering'); this.removeAttribute('data-playing'); });

      this._img.addEventListener('load', () => this._markReady());
      this._img.addEventListener('error', () => this._markReady());

      this.toggleAttribute('data-has-video', !!this.getAttribute('video'));
      this._renderBody();
      this._applyGradient();
      this._syncLayout();
    }

    _renderBody() {
      const a = (n) => (this.getAttribute(n) || '').trim();
      const status = a('status').toLowerCase().replace(/\s+/g, '-');
      // status rides on the hero image, next to the Preview hint
      let statusChip = '';
      if (status === 'live') statusChip = '<span class="chip status-live"><span class="dot" aria-hidden="true"></span>Live</span>';
      else if (status === 'in-progress' || status === 'inprogress') statusChip = '<span class="chip status-in-progress"><span class="dot" aria-hidden="true"></span>In progress</span>';
      this._onImage.innerHTML = statusChip;

      // one access tag: the lock icon says "password", the text says why
      const chips = [];
      const isProtected = this.hasAttribute('protected');
      const reason = this.hasAttribute('confidential') ? (a('confidential') || 'Confidential') : '';
      if (isProtected && reason) chips.push(`<span class="chip access" title="Password protected">${ICON.lock}<span aria-hidden="true">${esc(reason)}</span><span class="sr">Password protected, ${esc(reason)}</span></span>`);
      else if (isProtected) chips.push(`<span class="chip access">${ICON.lock}Password protected</span>`);
      else if (reason) chips.push(`<span class="chip access">${ICON.shield}${esc(reason)}</span>`);

      const metaParts = [
        a('company') && `<span class="company">${esc(a('company'))}</span>`,
        a('product') && `<span>${esc(a('product'))}</span>`,
        a('feature') && `<span>${esc(a('feature'))}</span>`,
      ].filter(Boolean);
      const meta = metaParts.length
        ? `<p class="meta">${metaParts.join('<span class="sep" aria-hidden="true">›</span>')}</p>` : '';

      const platforms = a('platforms').split(',').map((p) => p.trim()).filter(Boolean)
        .map((p) => PLATFORM_NAMES[p.toLowerCase()] || p);
      const facts = [
        a('year') && `<span class="year">${esc(a('year'))}</span>`,
        platforms.length && `<span class="platforms">${platforms.map(esc).join(' · ')}</span>`,
      ].filter(Boolean).join('');

      // cta="" hides the button; no attribute uses the default label
      const ctaLabel = this.hasAttribute('cta') ? a('cta') : 'View case study';

      const href = a('href') || '#';
      const target = a('target');
      const targetAttrs = target ? ` target="${esc(target)}"${target === '_blank' ? ' rel="noopener"' : ''}` : '';

      this._body.innerHTML = `
        ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
        ${meta}
        <a class="title-link" href="${esc(href)}"${targetAttrs}><slot name="title"></slot></a>
        <slot name="description"></slot>
        <div class="footer">
          <p class="facts">${facts}</p>
          ${ctaLabel ? `<span class="cta" aria-hidden="true">${esc(ctaLabel)}</span>` : ''}
        </div>`;
    }

    _applyGradient() {
      const get = (n) => (this.getAttribute(n) || '').trim();
      let g;
      if (get('gradient')) g = get('gradient');
      else if (get('gradient-from') || get('gradient-to')) {
        const angle = get('gradient-angle') || '135deg';
        const stops = [get('gradient-from'), get('gradient-via'), get('gradient-to')].filter(Boolean);
        if (stops.length === 1) stops.push(stops[0]);
        g = `linear-gradient(${/^\d+$/.test(angle) ? angle + 'deg' : angle}, ${stops.join(', ')})`;
      }
      if (g) this.style.setProperty('--_gradient', g); else this.style.removeProperty('--_gradient');

      // offset shadow: explicit color, or a darker shade of the panel's last color stop
      const base = get('shadow-color') || get('gradient-to') || get('gradient-from');
      if (get('shadow-color')) this.style.setProperty('--_panel-shadow', get('shadow-color'));
      else if (base) this.style.setProperty('--_panel-shadow', `color-mix(in srgb, ${base} 68%, #0b1a26)`);
      else this.style.removeProperty('--_panel-shadow');

      const ratio = get('media-ratio');
      if (ratio) this.style.setProperty('--_ratio', ratio.replace(':', ' / ')); else this.style.removeProperty('--_ratio');
    }

    _syncLayout() {
      const own = this.getAttribute('layout');
      const layout = (own === 'horizontal' || own === 'vertical') ? own : (this._gridLayout || 'vertical');
      this.setAttribute('data-layout', layout);
      this.toggleAttribute('data-flip', layout === 'horizontal' && !!this._gridFlip);
    }
    /** Called by <case-study-grid>. */
    _setGridLayout(layout, flip) { this._gridLayout = layout; this._gridFlip = flip; this._syncLayout(); }

    /* ---------- loading ---------- */
    _loadPoster() {
      const src = this.getAttribute('poster');
      if (!src) { this._markReady(); return; }
      if (this._img.getAttribute('src') === src && this._img.complete) { this._markReady(); return; }
      this._img.src = src;
      if (this._img.complete && this._img.naturalWidth) this._markReady();
    }

    _markReady() {
      if (this._posterLoaded) return;
      const delay = Number(this.getAttribute('debug-delay')) || 0; // for testing the loading state
      const done = () => {
        this._posterLoaded = true;
        this.setAttribute('data-state', 'ready');
        this._card.setAttribute('aria-busy', 'false');
      };
      const decoded = this._img.decode ? this._img.decode().catch(() => {}) : Promise.resolve();
      decoded.then(() => (delay ? setTimeout(done, delay) : done()));
    }

    /* ---------- playback ---------- */
    _resolveMode() {
      if (!this.getAttribute('video') || mqReduce.matches) return 'none';
      const grid = this.closest('case-study-grid');
      const pref = (this.getAttribute('play-mode') || grid?.getAttribute('play-mode') || 'auto').toLowerCase();
      if (pref === 'none' || pref === 'hover' || pref === 'scroll') return pref;
      return mqHover.matches ? 'hover' : 'scroll';
    }

    _applyMode() {
      if (!this._built || !this.isConnected) return;
      const next = this._resolveMode();
      if (next === this._mode) return;
      if (this._mode === 'scroll') scrollPlayer.remove(this);
      this._pause();
      this._mode = next;
      this.setAttribute('data-mode', next);
      if (next === 'scroll') scrollPlayer.add(this);
      if (next === 'hover' && this.matches(':hover')) this._play();
    }

    _play() {
      const src = this.getAttribute('video');
      if (!src || this._mode === 'none') return;
      this._wantPlay = true;
      if (!this._videoSet) {
        this._video.src = src;
        this._video.preload = 'auto';
        this._videoSet = true;
      }
      if (this._video.readyState < 3) this.setAttribute('data-buffering', '');
      const p = this._video.play();
      if (p && p.catch) {
        p.then(() => { if (this._wantPlay) this.setAttribute('data-playing', ''); else this._video.pause(); })
          .catch(() => { // autoplay refused (e.g. iOS Low Power Mode): keep showing the poster
            this.removeAttribute('data-buffering');
            this.removeAttribute('data-playing');
          });
      }
    }

    _pause() {
      this._wantPlay = false;
      this.removeAttribute('data-playing');
      this.removeAttribute('data-buffering');
      if (this._video && !this._video.paused) this._video.pause();
    }
  }

  /* ------------------------------------------------------------------ */
  /* <case-study-grid>                                                   */
  /* ------------------------------------------------------------------ */

  const GRID_CSS = /* css */ `
    :host {
      ${TOKENS}
      display: block;
      text-align: start;
      font-family: var(--_body-font);
      color: var(--_text);
    }
    * { box-sizing: border-box; }
    .grid {
      display: grid;
      grid-template-columns: repeat(var(--_cols, 1), minmax(0, 1fr));
      column-gap: var(--csc-gap, clamp(24px, 3vw, 44px));
      row-gap: var(--csc-row-gap, clamp(44px, 5vw, 72px));
      align-items: stretch;
    }
    :host([data-layout="horizontal"]) .grid { row-gap: var(--csc-row-gap-lg, clamp(28px, 2.5vw, 40px)); }

    /* ---------- credit callout: a small code snippet, deliberately lighter than a card ---------- */
    .credit {
      align-self: center;
      justify-self: start;
      width: 100%;
      max-width: 480px;
      display: grid;
      gap: 14px;
      margin: 0;
    }
    .credit[hidden] { display: none; }
    :host([data-columns="1"]) .credit { justify-self: center; }
    .code {
      margin: 0;
      padding: 18px 20px;
      border-radius: 12px;
      background: var(--csc-code-bg, #182a39);
      color: rgba(255, 255, 255, .62);
      font: 400 13.5px/1.7 var(--csc-mono, ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace);
      overflow-x: auto;
      white-space: pre;
      box-shadow: 0 16px 32px -24px rgba(11, 26, 38, .6);
    }
    .code .c { color: rgba(255, 255, 255, .45); font-style: italic; }
    .code .t { color: #7fd6dd; }
    .code .a { color: #f2c75c; }
    .code .s { color: #e9a6f7; }
    .code .caret { display: inline-block; width: .55em; height: 1.1em; margin-left: 2px; vertical-align: -0.2em; background: #7fd6dd; animation: blink 1.1s step-end infinite; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .caption { margin: 0; padding: 0 4px; color: var(--_muted); font-size: .9375rem; line-height: 1.55; }
    .caption a { color: var(--_accent); font-weight: 600; text-underline-offset: 3px; white-space: nowrap; }
    .caption a:hover { text-decoration-thickness: 2px; }
    .caption a:focus-visible { outline: 3px solid var(--_focus); outline-offset: 2px; border-radius: 2px; }

    @keyframes blink { 50% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .code .caret { animation: none; } }
  `;

  class CaseStudyGrid extends HTMLElement {
    static get observedAttributes() {
      return ['horizontal-from', 'two-up-from', 'three-up-from', 'credit-designed-by', 'credit-built-with', 'credit-text', 'credit-href', 'credit-label', 'no-credit', 'play-mode', 'alternate'];
    }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.innerHTML = `
        <style>${GRID_CSS}</style>
        <div class="grid" part="grid">
          <slot></slot>
          <figure class="credit" part="credit" hidden></figure>
        </div>`;
      this._grid = this.shadowRoot.querySelector('.grid');
      this._credit = this.shadowRoot.querySelector('.credit');
      this._slot = this.shadowRoot.querySelector('slot');
      this._slot.addEventListener('slotchange', () => this._layout());
      this._ro = new ResizeObserver(() => this._layout());
    }

    connectedCallback() {
      this._ro.observe(this);
      this._renderCredit();
      this._layout();
    }
    disconnectedCallback() { this._ro.disconnect(); }

    attributeChangedCallback(name) {
      if (!this.isConnected) return;
      if (name === 'play-mode') { this._cards().forEach((c) => c._applyMode?.()); return; }
      if (name.startsWith('credit') || name === 'no-credit') this._renderCredit();
      this._layout();
    }

    _cards() {
      return this._slot.assignedElements().filter((el) => el.localName === 'case-study-card' && !el.hidden);
    }

    _num(name, fallback) { const n = parseFloat(this.getAttribute(name)); return Number.isFinite(n) ? n : fallback; }

    _layout() {
      const w = this.offsetWidth; // layout width, ignores any CSS transform scaling
      if (!w) return;
      const horizontalFrom = this._num('horizontal-from', 1320);
      const threeFrom = this._num('three-up-from', 900);
      const twoFrom = this._num('two-up-from', 600);
      let cols, layout = 'vertical';
      if (w >= horizontalFrom) { cols = 1; layout = 'horizontal'; }
      else if (w >= threeFrom) cols = 3;
      else if (w >= twoFrom) cols = 2;
      else cols = 1;

      this._grid.style.setProperty('--_cols', cols);
      this.setAttribute('data-columns', cols);
      this.setAttribute('data-layout', layout);

      // rows alternate image left / image right, like the site's case-study list
      const alternate = this.getAttribute('alternate') !== 'false';
      const cards = this._cards();
      cards.forEach((c, i) => c._setGridLayout?.(layout, alternate && i % 2 === 1));

      // the credit fills the gap in the last row; with no gap it gets a row of its own
      const empty = cols > 1 ? (cols - (cards.length % cols)) % cols : 0;
      this._credit.hidden = this.hasAttribute('no-credit');
      this._credit.style.gridColumn = empty > 0 ? `span ${empty}` : '1 / -1';
    }

    _renderCredit() {
      const a = (n, d) => (this.getAttribute(n) ?? d);
      const by = a('credit-designed-by', ''), withWho = a('credit-built-with', 'Claude');
      const href = this.getAttribute('credit-href');
      const attr = (k, v) => v ? `\n  <span class="a">${k}</span>=<span class="s">"${esc(v)}"</span>` : '';
      this._credit.innerHTML = `
        <pre class="code" aria-hidden="true"><span class="c">&lt;!-- the cards above --&gt;</span>
<span class="t">&lt;case-study-card</span>${attr('designed-by', by)}${attr('built-with', withWho)}<span class="t">&gt;</span><span class="caret"></span></pre>
        <figcaption class="caption">${esc(a('credit-text', `Custom web components${by ? `, designed by ${by}` : ''} and built with ${withWho}.`))}${href ? ` <a href="${esc(href)}" target="_blank" rel="noopener">${esc(a('credit-label', 'See the code'))}<span class="sr"> (opens in a new tab)</span></a>` : ''}</figcaption>`;
    }
  }

  /* ------------------------------------------------------------------ */
  /* <case-study-header>: the hero at the top of a project page         */
  /* ------------------------------------------------------------------ */

  const HEADER_CSS = /* css */ `
    :host {
      ${TOKENS}
      --_media-bg: #10212e;
      --_overlay: var(--csc-header-overlay, 11, 26, 38); /* RGB of the scrim over the demo */
      --_on: #ffffff;
      --_on-muted: rgba(255, 255, 255, .78);
      --_on-line: rgba(255, 255, 255, .2);
      --_on-accent: var(--csc-header-accent, #8fdde3);
      --_solid: var(--csc-header-solid, min(64cqi, calc(660px + var(--_inset, 0px))));
      display: block;
      container-type: inline-size;
      color: var(--_on);
      font-family: var(--_body-font);
      text-align: start;
      -webkit-font-smoothing: antialiased;
    }
    * { box-sizing: border-box; }

    /* the demo is the header's background; the text sits on a scrim on top of it */
    .hero {
      position: relative;
      display: flex;
      align-items: center;
      min-height: var(--csc-header-height, clamp(440px, 42cqi, 560px));
      background: var(--_media-bg);
      border-radius: var(--_card-radius);
      overflow: hidden;
      isolation: isolate;
    }
    /* full-bleed by default: edge to edge of the window, square corners. Add the contained attribute to keep it inside the block. */
    :host(:not([contained])) .hero { border-radius: 0; }
    .media { position: absolute; inset: 0; z-index: -2; background: var(--_media-bg); }
    /* the whole demo stays in view, a little smaller than the header, pinned right */
    .media img, .media video {
      position: absolute; inset: 0; width: 100%; height: 100%; display: block;
      object-fit: contain; object-position: right center;
      transform: scale(var(--csc-header-media-scale, .92)); transform-origin: 96% 50%;
      /* feather the clip's edges into the fill: browsers draw video colours a few shades off the same CSS colour,
         so a hard edge would show as a faint box */
      -webkit-mask-image: linear-gradient(to bottom, transparent, #000 8%, #000 92%, transparent), linear-gradient(to left, transparent, #000 6%);
      -webkit-mask-composite: source-in;
      mask-image: linear-gradient(to bottom, transparent, #000 8%, #000 92%, transparent), linear-gradient(to left, transparent, #000 6%);
      mask-composite: intersect;
    }
    .media video { opacity: 0; transition: opacity .4s ease; }
    :host([data-playing]) .media video { opacity: 1; }

    /* --_solid: how far the darkest part reaches; by default exactly the text column */
    .scrim {
      position: absolute; inset: 0; z-index: -1; pointer-events: none;
      background: linear-gradient(90deg,
        rgba(var(--_overlay), .95) 0, rgba(var(--_overlay), .95) var(--_solid),
        rgba(var(--_overlay), .5) calc(var(--_solid) + 16cqi), rgba(var(--_overlay), .12) 100%);
    }

    /* texture="frosted halftone grain" (any combination): finishes on top of the scrim */
    .blur, .texture { position: absolute; inset: 0; z-index: -1; pointer-events: none; display: none; }
    .blur, .texture { -webkit-mask-image: var(--_mask); mask-image: var(--_mask); }
    :host([texture~="frosted"]) .blur {
      display: block;
      -webkit-backdrop-filter: blur(16px) saturate(1.15); backdrop-filter: blur(16px) saturate(1.15);
      --_mask: linear-gradient(90deg, #000 0, #000 var(--_solid), transparent calc(var(--_solid) + 18cqi));
    }
    :host([texture~="halftone"]) .texture, :host([texture~="grain"]) .texture { display: block; }
    :host([texture~="halftone"]) .texture {
      background-image: radial-gradient(circle at center, rgba(var(--_overlay), .95) 0 1.4px, transparent 1.9px);
      background-size: 6px 6px;
      /* one column of a 12-column grid, starting where the text column ends */
      --_band: var(--csc-header-halftone-width, calc(100cqi / 12));
      --_mask: linear-gradient(90deg, transparent var(--_solid), #000 calc(var(--_solid) + var(--_band) / 2), transparent calc(var(--_solid) + var(--_band)));
    }
    :host([texture~="grain"]) .texture {
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      background-size: 160px;
      opacity: var(--csc-header-grain, .24);
      --_mask: linear-gradient(90deg, #000 0, #000 calc(var(--_solid) + 8cqi), transparent calc(var(--_solid) + 30cqi));
    }
    :host([texture~="halftone"][texture~="grain"]) .texture {
      background-image: radial-gradient(circle at center, rgba(var(--_overlay), .95) 0 1.4px, transparent 1.9px);
    }

    .content {
      /* --_inset: how far the page's content column sits from the window edge, so the text lines up with the rest of the page */
      width: min(100%, calc(620px + var(--_inset, 0px)), 62%);
      padding: clamp(28px, 4cqi, 52px);
      padding-inline-start: max(clamp(28px, 4cqi, 52px), var(--_inset, 0px));
      display: flex; flex-direction: column; gap: 18px;
    }

    /* 1 · project name */
    ::slotted([slot="title"]) {
      margin: 0 !important;
      font-family: var(--_heading-font) !important;
      font-weight: 400 !important;
      font-size: var(--csc-header-title-size, clamp(2.1rem, 4.4cqi, 3.3rem)) !important;
      line-height: 1.05 !important;
      letter-spacing: -0.02em !important;
      color: var(--_on) !important;
      text-wrap: balance;
      text-shadow: 0 1px 18px rgba(var(--_overlay), .5);
    }

    /* 2 · project details */
    .details { display: flex; flex-direction: column; gap: 12px; }
    .status { margin: 0 0 -2px; display: flex; }
    /* the role can wrap; duration and platforms keep their natural width so dates never break mid-way */
    .facts { display: grid; grid-template-columns: minmax(0, 1fr) max-content max-content; gap: 10px 28px; margin: 0; }
    .facts > div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    dt, .label { color: var(--_on-muted); font: 700 11px/1.2 var(--_body-font); letter-spacing: .09em; text-transform: uppercase; }
    dd { margin: 0; font: 600 .98rem/1.3 var(--_body-font); }
    .group { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
    .group .label { flex: none; min-width: 5.6em; }
    ul { list-style: none; margin: 0; padding: 0; }
    .tools { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px;
      height: 26px; padding: 0 11px;
      border-radius: var(--_pill);
      background: rgba(255, 255, 255, .14); color: var(--_on);
      font: 500 13px/1 var(--_body-font); white-space: nowrap;
      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
    }
    .chip svg { width: 12px; height: 12px; flex: none; }
    .chip.status-live { background: var(--_live-bg); color: var(--_live); font-weight: 600; }
    .chip.status-in-progress { background: var(--_progress-bg); color: var(--_progress); font-weight: 600; }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; position: relative; }
    .status-live .dot::after { content: ""; position: absolute; inset: -3px; border-radius: 50%; border: 1.5px solid currentColor; opacity: 0; animation: pulse 2.2s ease-out infinite; }
    .status-in-progress .dot { background: transparent; border: 1.75px solid currentColor; }
    .status-in-progress .dot::after { content: ""; position: absolute; inset: 0; border-radius: 50%; background: conic-gradient(currentColor 0 50%, transparent 0); transform: scale(.55); }
    .features { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: .95rem; line-height: 1.45; }
    .features li { display: inline-flex; align-items: baseline; gap: 6px; }
    .features li::before { content: ""; flex: none; width: 10px; height: 6px; border: solid var(--_on-accent); border-width: 0 0 2px 2px; transform: translateY(-3px) rotate(-45deg); }
    .features li[hidden] { display: none; }
    .features li.more-item::before { display: none; }
    .more {
      appearance: none; border: 0; background: none; padding: 0;
      color: var(--_on-accent); font: 600 .95rem/1.45 var(--_body-font);
      text-decoration: underline; text-underline-offset: 3px; cursor: pointer;
    }
    .more:focus-visible { outline: 3px solid var(--_on-accent); outline-offset: 2px; border-radius: 2px; }

    /* 3 · company */
    .company { display: flex; flex-direction: column; gap: 4px; padding-top: 14px; border-top: 1px solid var(--_on-line); }
    .company-name { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font: 700 1rem/1.3 var(--_body-font); }
    ::slotted([slot="blurb"]) {
      margin: 0 !important;
      color: var(--_on-muted) !important;
      font-family: var(--_body-font) !important;
      font-size: .95rem !important;
      line-height: 1.5 !important;
    }

    /* 4 · industry, feature */
    .tags { display: flex; flex-wrap: wrap; gap: 6px; }
    .tag { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border: 1px solid rgba(255, 255, 255, .4); border-radius: 6px; color: var(--_on-muted); font: 600 12px/1 var(--_body-font); letter-spacing: .02em; }

    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

    /* phones and narrow blocks: the demo shows clearly across the top, then fades into the scrim under the text */
    @container (max-width: 760px) {
      .hero { align-items: flex-end; min-height: 0; background: rgb(var(--_overlay)); }
      .media { inset: 0 0 auto 0; aspect-ratio: 16 / 9; }
      .media img, .media video { object-fit: cover; object-position: 50% 50%; transform: none; -webkit-mask-image: none; mask-image: none; }
      .scrim {
        background: linear-gradient(180deg,
          rgba(var(--_overlay), .05) 0, rgba(var(--_overlay), .2) 30cqi,
          rgba(var(--_overlay), .95) 54cqi, rgb(var(--_overlay)) 100%);
      }
      .content { width: 100%; padding: calc(42cqi) max(20px, var(--_inset, 0px)) 24px; }
      :host([texture~="frosted"]) .blur { --_mask: linear-gradient(180deg, transparent 24cqi, #000 50cqi); }
      :host([texture~="halftone"]) .texture { --_mask: linear-gradient(180deg, transparent 30cqi, #000 37cqi, transparent 44cqi); }
      :host([texture~="grain"]) .texture { --_mask: linear-gradient(180deg, transparent 20cqi, #000 52cqi); }
    }
    @container (max-width: 520px) { .facts { grid-template-columns: max-content minmax(0, 1fr); column-gap: 24px; } .facts > div:first-child { grid-column: 1 / -1; } }

    @keyframes pulse { 0% { opacity: .9; transform: scale(.6); } 80%, 100% { opacity: 0; transform: scale(1.6); } }
    @media (prefers-reduced-motion: reduce) {
      .status-live .dot::after { animation: none; }
      .media video { display: none; }
    }
  `;

  class CaseStudyHeader extends HTMLElement {
    static get observedAttributes() {
      return ['status', 'role', 'duration', 'platforms', 'tools', 'features', 'max-features', 'company',
        'protected', 'confidential', 'industry', 'feature', 'video', 'poster', 'media-color', 'texture', 'contained'];
    }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.innerHTML = `
        <style>${HEADER_CSS}</style>
        <header class="hero" part="hero">
          <div class="media" part="media" aria-hidden="true">
            <img class="poster" alt="" decoding="async" fetchpriority="high">
            <video muted playsinline loop preload="none" tabindex="-1" disablepictureinpicture disableremoteplayback></video>
          </div>
          <div class="blur"></div><div class="scrim"></div><div class="texture"></div>
          <div class="content">
            <slot name="title"></slot>
            <div class="details"></div>
            <div class="company"><p class="company-name"></p><slot name="blurb"></slot></div>
            <ul class="tags" aria-label="Industry and feature"></ul>
          </div>
        </header>`;
      const $ = (s) => this.shadowRoot.querySelector(s);
      this._img = $('.poster'); this._video = $('video'); this._media = $('.media');
      this._details = $('.details'); this._company = $('.company-name'); this._tags = $('.tags');
      this._expanded = false;
      this._video.addEventListener('playing', () => this.setAttribute('data-playing', ''));
      this._onMQ = () => this._sync();
    }

    connectedCallback() {
      this._render();
      this._io = new IntersectionObserver(([e]) => { this._visible = e.isIntersecting; this._sync(); }, { threshold: 0.15 });
      this._io.observe(this);
      mqReduce.addEventListener?.('change', this._onMQ);
      this._onResize = () => { cancelAnimationFrame(this._raf); this._raf = requestAnimationFrame(() => this._bleed()); };
      addEventListener('resize', this._onResize);
      this._ro = new ResizeObserver(this._onResize);
      if (this.parentElement) this._ro.observe(this.parentElement);
      this._bleed();
    }
    disconnectedCallback() {
      this._io?.disconnect(); this._ro?.disconnect(); removeEventListener('resize', this._onResize);
      mqReduce.removeEventListener?.('change', this._onMQ); this._video.pause();
    }

    /* Full-bleed: stretch from the block to the window edges (without the scrollbar), and remember how far
       the page's content column is from the edge so the text still lines up with it. */
    _bleed() {
      const st = this.style;
      st.width = ''; st.marginLeft = ''; st.maxWidth = '';
      if (this.hasAttribute('contained')) { st.removeProperty('--_inset'); return; }
      const left = this.getBoundingClientRect().left, vw = document.documentElement.clientWidth;
      st.width = `${vw}px`; st.maxWidth = 'none'; st.marginLeft = `${-left}px`;
      st.setProperty('--_inset', `${Math.max(0, Math.round(left))}px`);
    }
    attributeChangedCallback(name) { if (!this.isConnected) return; if (name === 'contained') this._bleed(); this._render(); }

    _list(name, sep) { return (this.getAttribute(name) || '').split(sep).map((s) => s.trim()).filter(Boolean); }

    _render() {
      const a = (n) => this.getAttribute(n) || '';
      const status = a('status');
      const chip = status === 'live' ? '<span class="chip status-live"><span class="dot" aria-hidden="true"></span>Live</span>'
        : status === 'in-progress' ? '<span class="chip status-in-progress"><span class="dot" aria-hidden="true"></span>In progress</span>' : '';
      const platforms = this._list('platforms', ',').map((p) => PLATFORM_NAMES[p.toLowerCase()] || p).join(', ');
      const facts = [['Role', a('role')], ['Duration', a('duration')], ['Platforms', platforms]].filter(([, v]) => v)
        .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
      const tools = this._list('tools', ',');
      const feats = this._list('features', ';');
      const max = parseInt(a('max-features'), 10) || 4;
      const cut = !this._expanded && feats.length > max + 1 ? max : feats.length; // never hide just one
      this._details.innerHTML = `
        ${chip ? `<p class="status"><span class="sr">Status: </span>${chip}</p>` : ''}
        ${facts ? `<dl class="facts">${facts}</dl>` : ''}
        ${tools.length ? `<div class="group"><span class="label" id="tl">Tools</span><ul class="tools" aria-labelledby="tl">${tools.map((t) => `<li class="chip">${esc(t)}</li>`).join('')}</ul></div>` : ''}
        ${feats.length ? `<div class="group"><span class="label" id="fl">Completed</span><ul class="features" id="fs" aria-labelledby="fl">${
          feats.map((f, i) => `<li${i >= cut ? ' hidden' : ''}>${esc(f)}</li>`).join('')}${
          feats.length > cut || this._expanded && feats.length > max + 1 ? `<li class="more-item"><button class="more" type="button" aria-expanded="${this._expanded}" aria-controls="fs">${this._expanded ? 'Show less' : `+${feats.length - cut} more`}</button></li>` : ''}</ul></div>` : ''}`;
      this._details.querySelector('.more')?.addEventListener('click', () => { this._expanded = !this._expanded; this._render(); this._details.querySelector('.more')?.focus(); });

      const isProtected = this.hasAttribute('protected');
      const reason = this.hasAttribute('confidential') ? (a('confidential') || 'Confidential') : '';
      const access = isProtected && reason ? `<span class="chip">${ICON.lock}<span aria-hidden="true">${esc(reason)}</span><span class="sr">Password protected, ${esc(reason)}</span></span>`
        : isProtected ? `<span class="chip">${ICON.lock}Password protected</span>`
        : reason ? `<span class="chip">${ICON.shield}${esc(reason)}</span>` : '';
      this._company.innerHTML = `${esc(a('company'))}${access}`;
      this._company.hidden = !a('company') && !access;
      this._tags.innerHTML = [a('industry'), a('feature')].filter(Boolean).map((t) => `<li class="tag">${esc(t)}</li>`).join('');

      if (a('media-color')) this.style.setProperty('--_media-bg', a('media-color')); else this.style.removeProperty('--_media-bg');
      const poster = a('poster');
      if (poster && this._img.getAttribute('src') !== poster) this._img.src = poster;
      this._media.hidden = !poster && !a('video');
      this._sync();
    }

    /* plays while the header is on screen; never loads the video for reduced-motion visitors */
    _sync() {
      const src = this.getAttribute('video');
      if (!src || mqReduce.matches || !this._visible) { this._video.pause(); this.removeAttribute('data-playing'); return; }
      if (this._video.getAttribute('src') !== src) { this._video.src = src; this._video.preload = 'auto'; }
      this._video.play().catch(() => {}); // autoplay refused (e.g. Low Power Mode): poster stays
    }
  }

  /* ------------------------------------------------------------------ */
  /* <case-study-footer>: more projects + contact, for the site footer  */
  /* ------------------------------------------------------------------ */

  const FOOTER_ICON = {
    mail: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="3.25" width="12.5" height="9.5" rx="1.75" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m2.5 4.5 5.5 4.25 5.5-4.25" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    linkedin: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.6 5.9h2v6.6h-2zM4.6 2.75a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM7 5.9h1.9v.9h.03c.27-.5.92-1.04 1.9-1.04 2.03 0 2.4 1.33 2.4 3.07v3.67h-2V9.25c0-.78-.01-1.78-1.08-1.78-1.09 0-1.25.85-1.25 1.72v3.31H7z"/></svg>',
    unlock: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.25 7V5.25a2.75 2.75 0 0 1 5.35-.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="3" y="7" width="10" height="7.25" rx="1.75" fill="currentColor"/></svg>',
    arrow: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9.5M8.75 4.25 12.5 8l-3.75 3.75" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  const FOOTER_CSS = /* css */ `
    :host {
      ${TOKENS}
      --_bg: var(--csc-footer-bg, #00adb8);           /* the site's own teal (Squarespace accent) */
      --_ink: var(--csc-footer-ink, #10212e);         /* navy text on the teal: 6:1 */
      --_ink-line: rgba(16, 33, 46, .25);
      --_card-bg: var(--csc-footer-card-bg, #ffffff); /* white cards, navy text */
      --_card-ink: var(--csc-footer-card-ink, #10212e);
      --_card-muted: #415d77;
      --_card-accent: #007c85;
      --_name: var(--csc-footer-name, #ffffff);
      --_eyebrow: var(--csc-footer-label, var(--_ink));
      --_on: #ffffff;
      --_on-muted: rgba(255, 255, 255, .82);
      --_on-line: rgba(255, 255, 255, .18);
      --_on-accent: var(--csc-footer-accent, #8fdde3);
      display: block;
      container-type: inline-size;
      color: var(--_ink);
      font-family: var(--_body-font);
      text-align: start;
      -webkit-font-smoothing: antialiased;
    }
    * { box-sizing: border-box; }
    ul { list-style: none; margin: 0; padding: 0; }
    .band {
      display: grid; gap: 36px 56px;
      padding: clamp(28px, 4.5cqi, 56px);
      background: var(--_bg);
      border-radius: var(--_card-radius);
    }
    .eyebrow { margin: 0 0 16px; color: var(--_eyebrow); font: 700 12px/1 var(--_body-font); letter-spacing: .1em; text-transform: uppercase; }

    /* more projects: text-only compact cards with the homepage cards' hard offset shadow, in each project's colour */
    .projects ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr)); gap: 18px 20px; padding: 0 8px 8px 0; }
    .proj {
      --_c: var(--_on-accent);
      --_shadow: color-mix(in srgb, var(--_c) 72%, #0b1a26);
      display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px;
      height: 100%; padding: 14px 16px;
      border-radius: 12px;
      background: var(--_card-bg);
      border: 1px solid rgba(16, 33, 46, .14);
      box-shadow: 6px 6px 0 var(--_shadow);
      color: var(--_card-ink); text-decoration: none;
      transition: transform .3s var(--_ease), box-shadow .3s var(--_ease), border-color .25s ease;
    }
    .proj:hover { transform: translate(-3px, -3px); box-shadow: 9px 9px 0 var(--_shadow); border-color: rgba(16, 33, 46, .35); }
    .proj:focus-visible { outline: 3px solid var(--_ink); outline-offset: 3px; }
    .proj-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .proj-title { display: block; font: 400 1.12rem/1.2 var(--_heading-font); letter-spacing: -0.01em; }
    .proj-company { display: block; margin-top: 4px; color: var(--_card-muted); font-size: 13px; line-height: 1.3; }
    .proj-text { min-width: 0; }
    .proj-company .fit { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .go { width: 16px; height: 16px; color: var(--_card-muted); transition: transform .25s ease, color .25s ease; }
    .proj:hover .go { transform: translateX(3px); color: var(--_card-ink); }
    .pill {
      display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;
      height: 20px; padding: 0 8px; border-radius: var(--_pill);
      font: 700 11px/1 var(--_body-font); letter-spacing: .05em; text-transform: uppercase;
    }
    .pill svg { width: 10px; height: 10px; flex: none; }
    .viewing { background: var(--_card-accent); color: #ffffff; }
    .locked { background: rgba(16, 33, 46, .08); color: var(--_card-ink); }
    .unlocked { background: transparent; color: var(--_card-accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--_card-accent) 55%, transparent); }
    /* the page you're on */
    .proj.is-current { border: 2px solid var(--_card-accent); padding: 13px 15px; }

    /* contact */
    .contact { display: flex; flex-direction: column; gap: 6px; }
    .name { margin: 0; color: var(--_name); font: 400 clamp(1.5rem, 3cqi, 2rem)/1.1 var(--_heading-font); letter-spacing: -0.015em; }
    .role { margin: 0; color: var(--_name); font-size: .98rem; line-height: 1.45; }
    .links { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
    .btn {
      display: inline-flex; align-items: center; gap: 8px;
      min-height: 44px; padding: 0 20px;
      border: 2px solid var(--_ink); border-radius: var(--_pill);
      color: var(--_ink); text-decoration: none;
      font: 700 15px/1 var(--_body-font);
      transition: background-color .25s ease, color .25s ease;
    }
    .btn svg { width: 16px; height: 16px; flex: none; }
    .btn:hover { background: var(--_ink); color: #ffffff; }
    .btn:focus-visible { outline: 3px solid var(--_ink); outline-offset: 3px; }

    @container (min-width: 900px) {
      .band.with-projects { grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr); }
      .band.with-projects .contact { padding-left: 40px; border-left: 1px solid var(--_ink-line); }
      .band:not(.with-projects) .contact { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 32px; }
      .band:not(.with-projects) .links { grid-column: 2; grid-row: 1 / span 2; margin-top: 0; }
    }
    @container (max-width: 899px) {
      .band.with-projects .contact { padding-top: 28px; border-top: 1px solid var(--_ink-line); }
    }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    @media (prefers-reduced-motion: reduce) { .proj, .go, .btn { transition: none; } .proj:hover { transform: none; } }
  `;

  class CaseStudyFooter extends HTMLElement {
    static get observedAttributes() { return ['name', 'role', 'email', 'linkedin', 'heading', 'hide-projects-on', 'current', 'exclude-current', 'current-label', 'no-unlock-check']; }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._mo = new MutationObserver(() => this._render());
      this._unlocked = new Set(); // paths this visitor has already entered the password for
      try { JSON.parse(sessionStorage.getItem('csc-unlocked') || '[]').forEach((p) => this._unlocked.add(p)); } catch (e) { /* storage blocked */ }
    }
    connectedCallback() {
      this._render();
      this._mo.observe(this, { childList: true, subtree: true, attributes: true });
      // check the locked projects once the footer is close to the screen, not on page load
      this._io = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        this._io.disconnect();
        this._checkLocks();
      }, { rootMargin: '600px 0px' });
      this._io.observe(this);
      this._ro = new ResizeObserver(() => this._fitCompanies());
      this._ro.observe(this);
      document.fonts?.ready.then(() => this._fitCompanies()); // widths change once the web fonts arrive
    }
    disconnectedCallback() { this._mo.disconnect(); this._io?.disconnect(); this._ro?.disconnect(); }

    /* Several companies on one card: show as many as fit on one line, then "+N more" (full list in the tooltip and for screen readers). */
    _fitCompanies() {
      this.shadowRoot.querySelectorAll('.proj-company[data-list]').forEach((el) => {
        const list = JSON.parse(el.dataset.list), fit = el.querySelector('.fit');
        const room = fit.getBoundingClientRect().width, range = document.createRange();
        for (let k = list.length; k >= 1; k--) {
          fit.textContent = list.slice(0, k).join(', ') + (k < list.length ? ` +${list.length - k} more` : '');
          range.selectNodeContents(fit); // the text's real (sub-pixel) width, so nothing gets cut off mid-word
          if (range.getBoundingClientRect().width <= room) break;
        }
      });
    }

    _remember(path) {
      this._unlocked.add(path);
      try { sessionStorage.setItem('csc-unlocked', JSON.stringify([...this._unlocked])); } catch (e) { /* storage blocked */ }
    }

    /* A Squarespace password page answers 401 until the visitor has entered its password, then 200. */
    async _checkLocks() {
      if (this.hasAttribute('no-unlock-check')) return;
      const todo = (this._projects || []).filter((p) => p.locked && !p.unlocked && p.sameOrigin);
      if (!todo.length) return;
      const results = await Promise.all(todo.map((p) =>
        fetch(p.path, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store', redirect: 'follow' })
          .then((r) => (r.ok ? p.path : null)).catch(() => null)));
      const opened = results.filter(Boolean);
      if (opened.length) { opened.forEach((p) => this._remember(p)); this._render(); }
    }
    attributeChangedCallback() { if (this.isConnected) this._render(); }

    _render() {
      const a = (n, d = '') => this.getAttribute(n) ?? d;
      const norm = (p) => (p || '/').replace(/\/+$/, '') || '/';
      const here = norm(a('current') || location.pathname);
      // every project shows on every page; the one you're on is highlighted (or left out with exclude-current)
      const hideOn = a('hide-projects-on', '').split(',').map((x) => x.trim()).filter(Boolean).map(norm);
      const exclude = this.hasAttribute('exclude-current');
      // projects are plain links inside the element, so they also work for search engines and without JS
      const projects = hideOn.includes(here) ? [] : [...this.querySelectorAll('a[href]')]
        .map((el) => {
          const url = new URL(el.href, location.href), path = norm(url.pathname), current = path === here;
          // you can only be reading a password page after entering its password
          if (current && el.hasAttribute('data-protected')) this._remember(path);
          return { href: el.getAttribute('href'), title: el.textContent.trim(),
            companies: (el.dataset.company || '').split(';').map((x) => x.trim()).filter(Boolean),
            color: el.dataset.color || '', locked: el.hasAttribute('data-protected'), unlocked: this._unlocked.has(path),
            path, sameOrigin: url.origin === location.origin, current };
        })
        .filter((p) => !(exclude && p.current));
      this._projects = projects;

      const email = a('email'), linkedin = a('linkedin');
      this.shadowRoot.innerHTML = `
        <style>${FOOTER_CSS}</style>
        <div class="band${projects.length ? ' with-projects' : ''}" part="band">
          ${projects.length ? `<nav class="projects" aria-labelledby="mp">
            <h2 class="eyebrow" id="mp">${esc(a('heading', 'Projects'))}</h2>
            <ul>${projects.map((p) => `<li><a class="proj${p.current ? ' is-current' : ''}" href="${esc(p.href)}"${p.current ? ' aria-current="page"' : ''}${/^#[0-9a-f]{3,8}$/i.test(p.color) ? ` style="--_c:${p.color}"` : ''}>
              <span class="proj-text">${p.current || p.locked ? `<span class="proj-tags">${p.current ? `<span class="pill viewing">${esc(a('current-label', 'Viewing'))}</span>` : ''}${p.locked ? (p.unlocked
                ? `<span class="pill unlocked">${FOOTER_ICON.unlock}<span aria-hidden="true">Unlocked</span><span class="sr">Password entered</span></span>`
                : `<span class="pill locked">${ICON.lock}<span aria-hidden="true">Locked</span><span class="sr">Password protected</span></span>`) : ''}</span>` : ''}<span class="proj-title">${esc(p.title)}</span>${p.companies.length > 1
                ? `<span class="proj-company" data-list="${esc(JSON.stringify(p.companies))}" title="${esc(p.companies.join(', '))}"><span class="fit" aria-hidden="true">${esc(p.companies.join(', '))}</span><span class="sr">${esc(p.companies.join(', '))}</span></span>`
                : p.companies.length ? `<span class="proj-company">${esc(p.companies[0])}</span>` : ''}</span>
              ${p.current ? '' : `<span class="go">${FOOTER_ICON.arrow}</span>`}</a></li>`).join('')}</ul>
          </nav>` : ''}
          <div class="contact">
            ${projects.length ? '<h2 class="eyebrow">Get in touch</h2>' : ''}
            ${a('name') ? `<p class="name">${esc(a('name'))}</p>` : ''}
            ${a('role') ? `<p class="role">${esc(a('role'))}</p>` : ''}
            <ul class="links">
              ${email ? `<li><a class="btn" href="mailto:${esc(email)}">${FOOTER_ICON.mail}Email</a></li>` : ''}
              ${linkedin ? `<li><a class="btn" href="${esc(linkedin)}" target="_blank" rel="noopener">${FOOTER_ICON.linkedin}LinkedIn<span class="sr"> (opens in a new tab)</span></a></li>` : ''}
            </ul>
          </div>
        </div>`;
      this._fitCompanies();
    }
  }

  customElements.define('case-study-card', CaseStudyCard);
  if (!customElements.get('case-study-grid')) customElements.define('case-study-grid', CaseStudyGrid);
  if (!customElements.get('case-study-header')) customElements.define('case-study-header', CaseStudyHeader);
  if (!customElements.get('case-study-footer')) customElements.define('case-study-footer', CaseStudyFooter);
})();
