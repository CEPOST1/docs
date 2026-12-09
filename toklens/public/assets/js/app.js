/* TokLens front-end. No inline handlers, no innerHTML with remote data (XSS-safe). */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const root = document.documentElement;
  const lang = root.lang || 'en';
  let T = {};
  try { T = JSON.parse($('#i18n')?.textContent || '{}'); } catch (_) { /* ignore */ }

  /** Tiny DOM builder: el('a', {href, class}, child, 'text') — text is always textContent. */
  function el(tag, attrs = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return n;
  }
  function icon(name, cls = '') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', ('ic ' + cls).trim());
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name);
    svg.append(use);
    return svg;
  }
  /** Only allow our own relative proxy URLs into src/href. */
  const safe = (u) => (typeof u === 'string' && /^\/(media|stream)\?/.test(u) ? u : null);
  const safeExt = (u) => (typeof u === 'string' && /^https:\/\/www\.tiktok\.com\//.test(u) ? u : null);

  const nf = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
  const compact = (n) => (typeof n === 'number' ? nf.format(n) : '');
  const dur = (s) => (s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

  function toast(msg) {
    const box = $('.toasts');
    if (!box) return;
    const t = el('div', { class: 'toast glass', text: msg });
    box.append(t);
    setTimeout(() => t.remove(), 2800);
  }

  // ---------------------------------------------------------------- theme
  $('[data-theme-toggle]')?.addEventListener('click', () => {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    const apply = () => { root.dataset.theme = next; try { localStorage.setItem('theme', next); } catch (_) {} };
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
    else apply();
  });

  // ---------------------------------------------------------------- liquid glass refraction (Chromium only)
  const brands = navigator.userAgentData?.brands?.map((b) => b.brand).join(' ') || '';
  const desktop = !matchMedia('(pointer: coarse)').matches && innerWidth > 900;
  if (desktop && /Chromium|Google Chrome|Microsoft Edge/.test(brands) && !matchMedia('(prefers-reduced-transparency: reduce)').matches) {
    root.classList.add('lg-refract');
  }

  // pointer-following light on .lit surfaces
  if (desktop) document.addEventListener('pointermove', (e) => {
    const t = e.target instanceof Element ? e.target.closest('.lit') : null;
    if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', `${e.clientX - r.left}px`);
    t.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  // ---------------------------------------------------------------- search forms
  $$('form[data-search]').forEach((f) => {
    const input = f.querySelector('input');
    input?.addEventListener('paste', () => {
      setTimeout(() => {
        // Turn a pasted profile link into a clean username on username forms.
        if (input.name !== 'url') {
          const m = input.value.match(/tiktok\.com\/@([A-Za-z0-9._]{2,24})/i);
          if (m && !/\/(video|photo)\//.test(input.value)) input.value = m[1];
        }
      }, 0);
    });
    f.addEventListener('submit', () => {
      const b = f.querySelector('button[type=submit]');
      if (b) { b.setAttribute('aria-busy', 'true'); b.querySelector('.btn-label')?.replaceChildren(T.loading || '…'); }
    });
  });
  // reset busy state on back/forward cache restore
  window.addEventListener('pageshow', (e) => { if (e.persisted) $$('[aria-busy="true"]').forEach((b) => b.removeAttribute('aria-busy')); });

  // ---------------------------------------------------------------- copy / share / reload
  document.addEventListener('click', async (e) => {
    const c = e.target.closest?.('[data-copy]');
    if (c) {
      try { await navigator.clipboard.writeText(c.dataset.copy); toast(T.copied || 'Copied'); } catch (_) {}
      return;
    }
    const s = e.target.closest?.('[data-share]');
    if (s) {
      const data = { title: s.dataset.title || document.title, url: location.href };
      if (navigator.share) { try { await navigator.share(data); } catch (_) {} }
      else { try { await navigator.clipboard.writeText(location.href); toast(T.copied || 'Copied'); } catch (_) {} }
      return;
    }
    if (e.target.closest?.('[data-reload]')) { e.preventDefault(); location.reload(); }
  });

  // ---------------------------------------------------------------- local time for timestamps
  try {
    // Only localise if the browser actually supports this language (e.g. Sorani often isn't).
    if (!Intl.DateTimeFormat.supportedLocalesOf([lang]).length) throw new Error('unsupported');
    const df = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeStyle: 'short' });
    $$('[data-ts]').forEach((t) => {
      const ts = Number(t.dataset.ts);
      if (ts > 0) { t.title = t.textContent; t.textContent = df.format(new Date(ts * 1000)); }
    });
  } catch (_) { /* keep server UTC text */ }

  // ---------------------------------------------------------------- account age: instant calc for numeric IDs
  const ageInput = $('.page-age form[data-search] input');
  const ageLive = $('[data-age-live]');
  if (ageInput && ageLive && typeof BigInt === 'function') {
    const calc = () => {
      const v = ageInput.value.trim();
      if (!/^\d{15,19}$/.test(v)) { ageLive.hidden = true; return; }
      const ts = Number(BigInt(v) >> 32n);
      if (ts < 1388534400 || ts > Date.now() / 1000 + 86400) { ageLive.hidden = false; ageLive.textContent = T.ageOld || ''; return; }
      ageLive.hidden = false;
      ageLive.textContent = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(ts * 1000));
    };
    ageInput.addEventListener('input', calc);
    calc();
  }

  // ---------------------------------------------------------------- player dialog
  const dlg = $('#player');
  function openPlayer(v) {
    if (!dlg) return;
    $('.modal-title', dlg).textContent = v.desc || (v.author?.uniqueId ? '@' + v.author.uniqueId : '');
    const media = $('.modal-media', dlg);
    media.replaceChildren();
    if (Array.isArray(v.images) && v.images.length) {
      const strip = el('div', { class: 'photo-strip' });
      v.images.forEach((img, i) => {
        const src = safe(img.src);
        if (src) strip.append(el('a', { class: 'photo', href: safe(img.dl) || src, download: true }, el('img', { src, alt: `${T.photo || 'Photo'} ${i + 1}`, loading: 'lazy' })));
      });
      media.append(strip);
    } else if (safe(v.stream)) {
      media.append(el('video', { src: safe(v.stream), poster: safe(v.cover), controls: true, playsinline: true, autoplay: true, preload: 'metadata' }));
    } else if (safe(v.cover)) {
      media.append(el('img', { src: safe(v.cover), alt: '' }));
    }
    const meta = $('.modal-meta', dlg);
    meta.replaceChildren(
      ...[['plays', 'eye', T.views], ['likes', 'heart', T.likes], ['comments', 'comment', T.comments], ['shares', 'share', T.shares]]
        .filter(([k]) => typeof v[k] === 'number')
        .map(([k, ic, label]) => el('span', { title: label }, icon(ic), compact(v[k])))
    );
    if (v.created) meta.append(el('span', {}, icon('calendar'), new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(v.created * 1000))));
    const actions = $('.modal-actions', dlg);
    actions.replaceChildren();
    const labels = { hd: T.hd, nowm: T.nowm, wm: T.wm, mp3: T.mp3 };
    let first = true;
    for (const k of ['hd', 'nowm', 'wm', 'mp3']) {
      const href = safe(v.dl?.[k]);
      if (!href) continue;
      actions.append(el('a', { class: 'btn ' + (first ? 'btn-primary' : 'glass lit'), href, download: true }, icon(k === 'mp3' ? 'music' : 'download'), labels[k] || k));
      first = false;
    }
    const ext = safeExt(v.url);
    if (ext) actions.append(el('a', { class: 'btn glass lit', href: ext, target: '_blank', rel: 'nofollow noopener noreferrer' }, icon('external'), T.openTiktok || 'TikTok'));
    dlg.showModal();
  }
  dlg?.addEventListener('close', () => { $('video', dlg)?.pause(); $('.modal-media', dlg).replaceChildren(); });
  dlg?.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

  // server-rendered cards (story viewer page)
  document.addEventListener('click', (e) => {
    const card = e.target.closest?.('[data-video]');
    if (!card) return;
    try { openPlayer(JSON.parse(card.dataset.video)); } catch (_) {}
  });

  // ---------------------------------------------------------------- relative time ("2 hours ago")
  const rtfLang = (() => { try { return Intl.RelativeTimeFormat.supportedLocalesOf([lang]).length ? lang : 'en'; } catch (_) { return 'en'; } })();
  function ago(ts) {
    if (!ts) return '';
    try {
      const rtf = new Intl.RelativeTimeFormat(rtfLang, { numeric: 'auto' });
      const d = Math.round(ts - Date.now() / 1000);
      const a = Math.abs(d);
      if (a < 60) return rtf.format(d, 'second');
      if (a < 3600) return rtf.format(Math.round(d / 60), 'minute');
      if (a < 86400) return rtf.format(Math.round(d / 3600), 'hour');
      return rtf.format(Math.round(d / 86400), 'day');
    } catch (_) { return ''; }
  }
  $$('[data-ago]').forEach((n) => { const t = ago(Number(n.dataset.ago)); if (t) n.textContent = t; });

  // ---------------------------------------------------------------- story viewer (full screen, progress bars, auto-advance)
  const sv = $('#story-viewer');
  const SV = { list: [], i: 0, who: '', raf: 0, timer: 0, video: null, audio: null };
  const IMAGE_MS = 5000;

  function svStop() {
    cancelAnimationFrame(SV.raf);
    clearTimeout(SV.timer);
    if (SV.video) { SV.video.pause(); SV.video = null; }
    if (SV.audio) { SV.audio.pause(); SV.audio = null; }
    const media = sv && $('.sv-media', sv);
    if (media) media.replaceChildren();
  }
  function svFill(i, ratio) {
    const bar = sv.querySelectorAll('.sv-bar > i')[i];
    if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
  }
  function svShow(i) {
    if (!sv) return;
    svStop();
    if (i < 0) i = 0;
    if (i >= SV.list.length) {
      if (SV.more) {
        const more = SV.more;
        SV.more = null;
        more().then((extra) => {
          if (extra && extra.length) {
            SV.list = SV.list.concat(extra);
            $('.sv-bars', sv).append(...extra.map(() => el('span', { class: 'sv-bar' }, el('i'))));
            svShow(i);
          } else { sv.close(); }
        }).catch(() => sv.close());
        return;
      }
      sv.close();
      return;
    }
    SV.i = i;
    const v = SV.list[i];
    sv.querySelectorAll('.sv-bar > i').forEach((b, k) => { b.style.transform = `scaleX(${k < i ? 1 : 0})`; });
    $('.sv-who', sv).textContent = SV.who || (v.author && (v.author.nickname || v.author.uniqueId)) || '';
    $('.sv-time', sv).textContent = ago(v.created);
    const media = $('.sv-media', sv);

    const img = Array.isArray(v.images) && v.images.length ? safe(v.images[0].src) : null;
    const stream = safe(v.stream);
    if (img || !stream) {
      const src = img || safe(v.cover);
      if (src) media.append(el('img', { src, alt: '' }));
      const audio = safe(v.audio);
      if (audio) { SV.audio = new Audio(audio); SV.audio.play().catch(() => {}); }
      const t0 = performance.now();
      const tick = (now) => {
        const r = (now - t0) / IMAGE_MS;
        svFill(i, r);
        if (r >= 1) svShow(i + 1); else SV.raf = requestAnimationFrame(tick);
      };
      SV.raf = requestAnimationFrame(tick);
    } else {
      const video = el('video', { src: stream, poster: safe(v.cover), playsinline: true, preload: 'auto' });
      SV.video = video;
      media.append(video);
      video.addEventListener('ended', () => svShow(i + 1));
      video.addEventListener('error', () => { SV.timer = setTimeout(() => svShow(i + 1), 1500); });
      video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
      const tick = () => {
        if (video.duration) svFill(i, video.currentTime / video.duration);
        SV.raf = requestAnimationFrame(tick);
      };
      SV.raf = requestAnimationFrame(tick);
    }

    const stats = $('.sv-stats', sv);
    if (stats) {
      stats.replaceChildren(...[['plays', 'eye', T.views], ['likes', 'heart', T.likes], ['comments', 'comment', T.comments], ['shares', 'share', T.shares]]
        .filter(([k]) => typeof v[k] === 'number')
        .map(([k, ic, label]) => el('span', { title: label }, icon(ic), compact(v[k]))));
    }
    const actions = $('.sv-actions', sv);
    actions.replaceChildren();
    const labels = { hd: T.hd, nowm: T.nowm, mp3: T.mp3 };
    for (const k of ['hd', 'nowm', 'mp3']) {
      const href = safe(v.dl && v.dl[k]);
      if (href) actions.append(el('a', { class: 'btn glass', href, download: true }, icon(k === 'mp3' ? 'music' : 'download'), labels[k] || k));
    }
    const imgDl = img && v.images[0].dl ? safe(v.images[0].dl) : null;
    if (imgDl) actions.append(el('a', { class: 'btn glass', href: imgDl, download: true }, icon('image'), T.download || ''));
  }
  function openStories(list, start, who, more) {
    if (!sv || !list.length) return;
    SV.list = list;
    SV.who = who || '';
    SV.more = more || null;
    $('.sv-bars', sv).replaceChildren(...list.map(() => el('span', { class: 'sv-bar' }, el('i'))));
    sv.showModal();
    svShow(start || 0);
  }
  sv?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sv]');
    if (!b) return;
    if (b.dataset.sv === 'close') sv.close();
    else svShow(SV.i + (b.dataset.sv === 'next' ? 1 : -1));
  });
  sv?.addEventListener('keydown', (e) => {
    const rtl = root.dir === 'rtl';
    if (e.key === 'ArrowRight') { e.preventDefault(); svShow(SV.i + (rtl ? -1 : 1)); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); svShow(SV.i + (rtl ? 1 : -1)); }
  });
  sv?.addEventListener('close', svStop);
  // swipe down to close (phones)
  let touchY = null;
  sv?.addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
  sv?.addEventListener('touchend', (e) => { if (touchY !== null && e.changedTouches[0].clientY - touchY > 90) sv.close(); touchY = null; }, { passive: true });

  // server-rendered story grid (story viewer page)
  document.addEventListener('click', (e) => {
    const card = e.target.closest?.('[data-story-index]');
    if (!card) return;
    const box = card.closest('[data-story-list]');
    let list = [];
    try { list = JSON.parse(box.dataset.storyList); } catch (_) {}
    openStories(list, Number(card.dataset.storyIndex) || 0, box.dataset.storyWho || '');
  });

  // ---------------------------------------------------------------- story highlights (pinned stories)
  async function loadHighlights(box) {
    if (!box || box.dataset.loaded) return;
    box.dataset.loaded = '1';
    const row = $('.hl-row', box);
    try {
      const data = await api('/api/highlights', { u: box.dataset.user, id: box.dataset.uid || '' }, box.dataset.token);
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) return;
      items.forEach((h) => {
        const cover = safe(h.cover);
        const b = el('button', { class: 'hl', type: 'button', role: 'listitem', 'aria-label': h.title || T.highlights || '' },
          el('span', { class: 'hl-ring' }, cover ? el('img', { src: cover, alt: '', loading: 'lazy' }) : el('span', { class: 'hl-fallback' }, icon('stories'))),
          el('span', { class: 'hl-name', text: h.title || '★' }),
          h.count ? el('span', { class: 'hl-count', text: String(h.count) }) : null);
        b.addEventListener('click', async () => {
          if (b.getAttribute('aria-busy') === 'true') return;
          b.setAttribute('aria-busy', 'true');
          try {
            let cursor = '0';
            const page = async () => {
              const r = await api('/api/highlight', { h: h.id, cursor }, box.dataset.token);
              cursor = String(r.cursor || '0');
              return { items: Array.isArray(r.items) ? r.items : [], more: !!r.hasMore };
            };
            const first = await page();
            if (!first.items.length) { toast(T.noStories || ''); return; }
            const loader = (hasMore) => hasMore ? async () => { const n = await page(); SV.more = loader(n.more); return n.items; } : null;
            openStories(first.items, 0, h.title || '', loader(first.more));
          } catch (err) {
            toast(err.message);
          } finally {
            b.removeAttribute('aria-busy');
          }
        });
        row.append(b);
      });
      box.hidden = false;
    } catch (_) { /* highlights are optional: stay hidden on error */ }
  }
  $$('[data-highlights][data-autoload]').forEach(loadHighlights);

  function storyCard(v, i, list, who) {
    const card = el('button', { class: 'vcard scard', type: 'button', 'aria-label': 'story ' + (i + 1) });
    const cover = safe(v.cover) || (v.images?.[0] && safe(v.images[0].src));
    card.append(cover ? el('img', { src: cover, alt: '', loading: 'lazy', decoding: 'async' }) : el('span', { class: 'cover-fallback' }, icon('stories')));
    if (v.created) card.append(el('span', { class: 'vcard-badge', text: ago(v.created) }));
    if (v.images?.length) card.append(el('span', { class: 'vcard-badge vcard-dur' }, icon('image'), String(v.images.length)));
    if (typeof v.plays === 'number') card.append(el('span', { class: 'vcard-meta' }, el('span', { class: 'vcard-stats' }, el('span', {}, icon('eye'), compact(v.plays)), typeof v.likes === 'number' ? el('span', {}, icon('heart'), compact(v.likes)) : null)));
    card.append(el('span', { class: 'vcard-play' }, icon('play')));
    card.addEventListener('click', () => openStories(list, i, who));
    return card;
  }

  // ---------------------------------------------------------------- video card
  function videoCard(v) {
    const card = el('button', { class: 'vcard', type: 'button', 'aria-label': v.desc || 'video' });
    const cover = safe(v.cover);
    card.append(cover ? el('img', { src: cover, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : el('span', { class: 'cover-fallback' }, icon('video')));
    if (v.pinned) card.append(el('span', { class: 'vcard-badge pin' }, icon('pin'), T.pinned || 'Pinned'));
    else if (v.images?.length) card.append(el('span', { class: 'vcard-badge' }, icon('image'), String(v.images.length)));
    if (v.duration > 0 && !v.images?.length) card.append(el('span', { class: 'vcard-badge vcard-dur', text: dur(v.duration) }));
    card.append(el('span', { class: 'vcard-play' }, icon('play')));
    card.append(el('span', { class: 'vcard-meta' },
      v.desc ? el('span', { class: 'vcard-desc', text: v.desc }) : null,
      el('span', { class: 'vcard-stats' },
        typeof v.plays === 'number' ? el('span', {}, icon('eye'), compact(v.plays)) : null,
        typeof v.likes === 'number' ? el('span', {}, icon('heart'), compact(v.likes)) : null,
        typeof v.comments === 'number' ? el('span', {}, icon('comment'), compact(v.comments)) : null)));
    card.addEventListener('click', () => openPlayer(v));
    return card;
  }

  // ---------------------------------------------------------------- feeds (videos / stories)
  async function api(path, params, token) {
    const url = path + '?' + new URLSearchParams({ ...params, t: token }).toString();
    const res = await fetch(url, { headers: { 'X-Token': token, Accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status === 429) throw new Error(T.rate || 'rate');
    if (res.status === 403) {
      let code = '';
      try { code = (await res.clone().json()).error || ''; } catch (_) {}
      if (code === 'verify') { // browser check expired: re-check once, never loop
        let tried = false;
        try { tried = sessionStorage.getItem('tl_reverify') === '1'; sessionStorage.setItem('tl_reverify', '1'); } catch (_) { tried = true; }
        if (!tried) { location.reload(); throw new Error(T.loading || '…'); }
        throw new Error(`${T.error || 'error'} (verify)`);
      }
    }
    if (res.ok) { try { sessionStorage.removeItem('tl_reverify'); } catch (_) {} }
    if (!res.ok) {
      let code = '';
      try { code = (await res.json()).error || ''; } catch (_) {}
      throw new Error(`${T.error || 'error'} (${res.status}${code ? ' · ' + code : ''})`);
    }
    return res.json();
  }

  function skeletons(n) {
    return Array.from({ length: n }, () => el('div', { class: 'vcard skeleton', 'aria-hidden': 'true' }));
  }

  function setupFeed(panel) {
    const kind = panel.dataset.feed;
    const grid = el('div', { class: 'vgrid', 'aria-live': 'polite' });
    const more = el('div', { class: 'feed-more' });
    panel.append(grid, more);
    let cursor = '0';
    let loading = false;
    let done = false;
    let started = false;
    let paused = false; // set after an error so infinite scroll doesn't hammer the server

    const empty = (msg) => grid.replaceChildren(el('p', { class: 'feed-empty glass muted', text: msg }));

    async function load() {
      if (loading || done) return;
      paused = false;
      loading = true;
      started = true;
      const sk = skeletons(kind === 'stories' ? 4 : 8);
      grid.append(...sk);
      more.replaceChildren();
      try {
        const params = kind === 'stories' ? { u: panel.dataset.user, id: panel.dataset.uid || '' } : { u: panel.dataset.user, cursor };
        const data = await api(kind === 'stories' ? '/api/stories' : '/api/videos', params, panel.dataset.token);
        sk.forEach((s) => s.remove());
        const items = Array.isArray(data.items) ? data.items : [];
        if (kind === 'stories') {
          grid.classList.add('sgrid');
          const who = ($('.profile-name bdi')?.textContent || '').trim();
          items.forEach((v, i) => grid.append(storyCard(v, i, items, who)));
          if (items.length) $('.avatar-ring')?.classList.add('has-stories');
        } else {
          items.forEach((v) => grid.append(videoCard(v)));
        }
        if (kind === 'videos') {
          cursor = String(data.cursor || '0');
          done = !data.hasMore;
          const region = $('[data-region]');
          if (data.region && region && region.querySelector('.muted')) {
            region.replaceChildren(document.createTextNode(String(data.region).slice(0, 4) + ' '), el('span', { class: 'muted small', text: `(${T.fromVideos || ''})` }));
          }
        } else {
          done = true;
        }
        if (!grid.children.length) empty(kind === 'stories' ? (data.available === false ? T.storiesUnavailable : T.noStories) : T.noVideos);
        if (!done) more.append(el('button', { class: 'btn glass lit', type: 'button', onclick: load }, T.loadMore || 'More'));
      } catch (err) {
        sk.forEach((s) => s.remove());
        paused = true;
        more.replaceChildren(el('p', { class: 'muted small', text: err.message }), el('button', { class: 'btn glass lit', type: 'button', onclick: load }, T.retry || 'Retry'));
      } finally {
        loading = false;
      }
    }

    // infinite scroll for videos
    if (kind === 'videos' && 'IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        if (entries.some((x) => x.isIntersecting) && started && !done && !paused) load();
      }, { rootMargin: '600px' }).observe(more);
    }
    return { load, get started() { return started; } };
  }

  const feeds = {};
  $$('[data-feed]').forEach((p) => { feeds[p.dataset.feed] = setupFeed(p); });
  feeds.videos?.load();

  // ---------------------------------------------------------------- tabs (ARIA tabs pattern)
  const tabs = $$('[role="tab"]');
  function selectTab(tab) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    });
    const panelEl = document.getElementById(tab.getAttribute('aria-controls'));
    const kind = panelEl?.dataset.feed;
    if (kind && feeds[kind] && !feeds[kind].started) feeds[kind].load();
    if (kind === 'stories') loadHighlights(panelEl.querySelector('[data-highlights]'));
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      let next = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (root.dir === 'rtl') next = -next;
      if (next) {
        e.preventDefault();
        const n = tabs[(i + next + tabs.length) % tabs.length];
        n.focus();
        selectTab(n);
      }
    });
  });

  // ---------------------------------------------------------------- stat count-up animation
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        const target = Number(en.target.dataset.count);
        const final = en.target.textContent;
        if (!(target > 0)) return;
        const t0 = performance.now();
        const step = (now) => {
          const p = Math.min(1, (now - t0) / 1100);
          const eased = 1 - Math.pow(1 - p, 3);
          en.target.textContent = p < 1 ? compact(Math.round(target * eased)) : final;
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    }, { threshold: .4 });
    $$('[data-count]').forEach((n) => io.observe(n));
  }

  // ---------------------------------------------------------------- PWA
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
})();
