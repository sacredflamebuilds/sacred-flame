'use strict';
// Case 001 · M4 full app. Screens only: every rule lives in engine.js, every word in content.js
// (story text from the master, interface wording from interface.json). Documents render through
// doc-render.js, the same templates as the printed pack.
(function () {
  const BUILD = "M4-acbd041";
  const FILES = ["index.html", "tokens.css", "documents.css", "styles.css", "content.js", "art.js", "doc-render.js", "engine.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "atkinson-hyperlegible-latin-400-normal.woff2", "atkinson-hyperlegible-latin-700-normal.woff2", "cinzel-latin-400-normal.woff2", "cinzel-latin-700-normal.woff2", "recap.html", "clip-i2-hestia-cold-hearth.mp4", "clip-i2-hestia-cold-hearth-poster.webp", "clip-ii3-eris-objects.mp4", "clip-ii3-eris-objects-poster.webp", "clip-iv1-hermes-remembered.mp4", "clip-iv1-hermes-remembered-poster.webp", "clip-v2-apollo-broadcast.mp4", "clip-v2-apollo-broadcast-poster.webp", "clip-v6-apollo-impossible.mp4", "clip-v6-apollo-impossible-poster.webp", "clip-v10-hestia-restored.mp4", "clip-v10-hestia-restored-poster.webp", "clip-i8-dionysus-strawberries.mp4", "clip-i8-dionysus-strawberries-poster.webp", "clip-ii2-demeter-bread.mp4", "clip-ii2-demeter-bread-poster.webp", "clip-iii1-hephaestus-chocolate.mp4", "clip-iii1-hephaestus-chocolate-poster.webp", "clip-iii5-hephaestus-yes-no-no.mp4", "clip-iii5-hephaestus-yes-no-no-poster.webp", "clip-iv2-eris-cheese.mp4", "clip-iv2-eris-cheese-poster.webp", "clip-iv9-iris-post-office.mp4", "clip-iv9-iris-post-office-poster.webp", "clip-v7-eris-congrats.mp4", "clip-v7-eris-congrats-poster.webp", "clip-v7-hermes-congrats.mp4", "clip-v7-hermes-congrats-poster.webp", "clip-v7-hephaestus-congrats.mp4", "clip-v7-hephaestus-congrats-poster.webp", "clip-v7-iris-congrats.mp4", "clip-v7-iris-congrats-poster.webp", "clip-v8-hestia-farewell.mp4", "clip-v8-hestia-farewell-poster.webp", "illus-crime-scene.webp", "bg-olympus.webp", "picture-cheese.webp", "picture-envelopes.webp", "picture-feast.webp", "picture-hearth-doors.webp", "picture-morning-tea.webp", "picture-olympus-post.webp", "picture-provisions.webp", "picture-strawberries.webp", "picture-visitor-permit.webp", "portrait-apollo.webp", "portrait-apollo-2.webp", "portrait-demeter.webp", "portrait-eris.webp", "portrait-hephaestus.webp", "portrait-hermes.webp", "portrait-hestia.webp", "portrait-iris.webp"];
  const CACHE = 'case001-' + BUILD;
  const C = window.CASE_CONTENT;
  const T = C.interface;
  const E = window.Case001Engine.create(C);
  const D = window.Case001Docs;
  const KEY = {
    progress: 'case001.progress',
    good: 'case001.progress.lastgood',
    damaged: 'case001.progress.damaged',
    lock: 'case001.lock'
  };
  const IDLE_MS = 120000;
  const SETTLE_MS = 400; // a tap on a card shown less than this long ago is the tail of a double tap
  const root = document.getElementById('root');
  const ART = () => window.CASE001_ART || {};
  const fmt = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sceneById = E.sceneById;
  const docsById = E.docsById;

  // ------------------------------------------------------------------ storage
  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); return true; } catch (e) { return false; } }
  };
  // null = nothing stored, undefined = stored but unreadable. Older saves are upgraded (plan 4.3).
  function parseState(raw) {
    if (raw === null) return null;
    try { const s = E.upgrade(JSON.parse(raw)); if (s) return s; } catch (e) { /* unreadable */ }
    return undefined;
  }
  function loadProgress() {
    const rawP = store.get(KEY.progress);
    const rawG = store.get(KEY.good);
    const p = parseState(rawP);
    if (p) return { state: p, status: 'ok' };
    if (p === undefined) store.set(KEY.damaged, rawP); // keep the damaged copy, never silently erase
    const g = parseState(rawG);
    if (g) return { state: g, status: 'recovered' };
    if (rawP === null && rawG === null) return { state: E.fresh(), status: 'ok' };
    return { state: E.fresh(), status: 'lost' };
  }

  const loaded = loadProgress();
  let state = loaded.state;
  let loadStatus = loaded.status; // ok | recovered | lost
  let saveError = null;
  if (loadStatus === 'recovered' || (loadStatus === 'ok' && store.get(KEY.progress) !== null && JSON.parse(store.get(KEY.progress)).schemaVersion !== E.SCHEMA)) {
    store.set(KEY.progress, JSON.stringify(state));
  }

  // One save holds the whole step: release, puzzle result or choice, plus the move (A22).
  function commit(next) {
    if (!next) return false;
    next.saveSeq = (state.saveSeq || 0) + 1;
    next.appVersion = BUILD;
    const s = JSON.stringify(next);
    if (!store.set(KEY.progress, s) || store.get(KEY.progress) !== s) {
      saveError = T.errors.storageFull;
      return false;
    }
    store.set(KEY.good, s);
    state = next;
    saveError = null;
    if (loadStatus === 'lost') loadStatus = 'ok';
    return true;
  }
  // A player action: apply, save, redraw. Ignores the tail of a double tap (A22).
  function act(fn, opts) {
    if (!(opts && opts.noSettle) && Date.now() - ui.shownAt < SETTLE_MS) return;
    const n = fn(state);
    if (!n) return;
    const before = solvedCount(state);
    let ok = false;
    if (commit(n)) { ok = true; if (!(opts && opts.keepBack)) ui.back = 0; }
    render();
    if (ok && solvedCount(state) > before) { ui.confettiAt = Date.now(); confetti(); }
  }

  // ------------------------------------------------------------------ PIN and recovery code
  function readLock() {
    const raw = store.get(KEY.lock);
    if (raw === null) return null;
    try {
      const l = JSON.parse(raw);
      if (l && l.v === 1 && typeof l.salt === 'string' && typeof l.pinHash === 'string' && typeof l.recoveryHash === 'string') return l;
    } catch (e) { /* fall through */ }
    return null;
  }
  let lock = readLock();
  function saveLock(l) { if (store.set(KEY.lock, JSON.stringify(l))) { lock = l; return true; } saveError = T.errors.storageFull; return false; }

  async function sha(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function randomHex(n) {
    const a = new Uint8Array(n); crypto.getRandomValues(a);
    return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
  function makeRecoveryCode() {
    const a = new Uint8Array(8); crypto.getRandomValues(a);
    let s = '';
    for (let i = 0; i < 8; i++) s += CODE_ALPHABET[a[i] % CODE_ALPHABET.length];
    return s.slice(0, 4) + '-' + s.slice(4);
  }
  const normCode = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pinHash = (salt, pin) => sha('pin:' + salt + ':' + pin);
  const codeHash = (salt, code) => sha('code:' + salt + ':' + normCode(code));

  // ------------------------------------------------------------------ UI state (memory only)
  const ui = {
    mode: 'case',        // case | archive | doc | board | feast | desk | pin | parent
    back: 0,             // how far Back has stepped along the trail (rereading only, A8)
    docId: null, docSection: null, docReturn: 'archive',
    deskReturn: 'case',
    timeline: false,
    pinStage: 'pin',
    pinMsg: '',
    newPin: '',
    setupStep: lock && !lock.setupComplete ? 'offline' : 'pin',
    setupPin: '', setupCode: '', setupMsg: '',
    offline: { status: 'idle', missing: FILES.length },
    persist: null,
    restoreTarget: null,
    resetOpen: false,
    flash: '',
    shownAt: 0,
    lastActivity: Date.now()
  };

  // ------------------------------------------------------------------ DOM helpers
  const h = D.h;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/~~(.+?)~~/g, '<s>$1</s>');
  const btn = (label, onClick, attrs) => h('button', Object.assign({ type: 'button', on: { click: onClick } }, attrs || {}), label);

  // The five who can enter the chamber: portraits with names, board order, equal size (session 11 item 4).
  // Names come from the board; no other words. Used under Hestia's "Only five" sentence and atop the board.
  function lineUp() {
    const b = C.board;
    if (!b.order.every((g) => ART()['portrait-' + g])) return null;
    return h('ul', { class: 'line-up' }, b.order.map((g) => h('li', { 'data-god': g },
      h('span', { class: 'portrait', 'aria-hidden': 'true' }, D.pictureImg('portrait-' + g)),
      h('span', { class: 'line-up-name' }, b.names[g]))));
  }
  function addLineUp(el) {
    const p = Array.from(el.querySelectorAll('.md > p')).find((x) => /^Only five of us can enter/.test(x.textContent));
    const lu = p ? lineUp() : null;
    if (lu) p.parentNode.insertBefore(lu, p.nextSibling);
    return el;
  }
  function docEl(doc, opts) {
    const md = E.docMd(state, doc);
    const el = D.renderDocument(doc, Object.assign({ optionalLabel: null, artLabels: T.art || {}, mdOverride: md, portraitNames: T.portraitNames }, opts || {}));
    if (doc.id === 'statement-hermes' && T.labels.storyCattle) addStory(el, T.labels.storyCattle, T.labels.storyCattleText);
    return doc.id === 'case-rules' ? addLineUp(el) : el;
  }
  // A tap-to-open background note (a myth Leo may not know). Not evidence; no clue in it.
  function addStory(el, title, text) {
    const d = h('details', { class: 'story-note' },
      h('summary', null, h('span', { class: 'story-i', 'aria-hidden': 'true' }, 'i'), h('span', null, title)),
      h('p', null, text));
    (el.querySelector('article') || el).appendChild(d);
    return el;
  }
  // Written answers (II.4). Saved as Leo types; shown again under Case notes on the board.
  function answerBox(key, value, savedLabel) {
    const id = 'casenote-' + key.replace(/[^A-Za-z0-9]/g, '-');
    const ta = h('textarea', { id, rows: '2', maxlength: '600', autocomplete: 'off', spellcheck: 'true', class: 'case-answer' });
    ta.value = value || '';
    const saved = h('span', { class: 'saved', role: 'status' });
    let t = null;
    const save = () => { clearTimeout(t); t = null; const n = E.setCaseNote(state, key, ta.value); if (n && saveQuiet(n)) saved.textContent = savedLabel || T.labels.noteSaved; };
    ta.addEventListener('input', () => { saved.textContent = ''; clearTimeout(t); t = setTimeout(save, 600); });
    ta.addEventListener('blur', () => { if (t) save(); });
    return h('div', { class: 'note case-note' }, h('label', { for: id }, T.labels.yourAnswer), ta, saved);
  }
  // Short burst of confetti on a right answer. Purely decorative; off when the phone asks for reduced motion.
  function confetti() {
    try { if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) { return; }
    const old = document.querySelector('.confetti'); if (old) old.remove();
    const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    const colours = ['#d7bb81', '#b99a54', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2e86c1', '#8e44ad', '#fbf3e6'];
    for (let i = 0; i < 70; i++) {
      const bit = document.createElement('span');
      bit.style.left = (Math.random() * 100) + '%';
      bit.style.background = colours[i % colours.length];
      bit.style.animationDelay = (Math.random() * 0.35) + 's';
      bit.style.animationDuration = (1.4 + Math.random() * 0.9) + 's';
      bit.style.setProperty('--drift', ((Math.random() - 0.5) * 160) + 'px');
      bit.style.setProperty('--spin', (Math.random() * 720 - 360) + 'deg');
      if (i % 3 === 0) bit.className = 'round';
      layer.appendChild(bit);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 2600);
  }
  // ------------------------------------------------------------------ clips (master v1.7, Session 19)
  // Each clip sits at the top of its card and plays from Leo's tap, with sound. A replay icon (no words) sits
  // under it. When the phone asks for reduced motion it never starts by itself: first frame, plays on tap.
  const reducedMotion = () => { try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return true; } };
  const REPLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>';
  let lastTapAt = 0;
  ['pointerdown', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { lastTapAt = Date.now(); }, { capture: true, passive: true }));
  const fromTap = () => Date.now() - lastTapAt < 2500;
  function clipBlock(card, autoplay, onDone) {
    const info = (C.clips || {})[card.clip];
    if (!info) return null;
    const v = h('video', { class: 'clip-video', src: info.src, poster: info.poster, preload: 'auto', playsinline: '', 'webkit-playsinline': '',
      disablepictureinpicture: '', controlslist: 'nodownload nofullscreen noremoteplayback', 'data-clip': card.clip, 'aria-hidden': 'true' });
    v.playsInline = true; v.muted = false;
    const done = () => { if (onDone) { const f = onDone; onDone = null; f(); } };
    v.addEventListener('ended', done);
    v.addEventListener('error', done);
    v.addEventListener('click', () => { if (v.paused) { v.play().catch(done); } else { v.pause(); done(); } });
    const replay = h('button', { type: 'button', class: 'clip-replay', on: { click: () => { v.currentTime = 0; v.play().catch(() => {}); } } });
    replay.innerHTML = REPLAY_ICON;
    const box = h('figure', { class: 'clip', 'data-clip': card.clip }, v, h('div', { class: 'clip-bar' }, replay));
    if (autoplay && !reducedMotion()) {
      setTimeout(() => { if (v.isConnected) v.play().catch(done); }, card.stamp ? 1300 : 0);
      if (onDone) setTimeout(done, 15000); // never hold the confession if the clip stalls
    }
    else setTimeout(done, 0);
    return box;
  }
  function stopClips() { document.querySelectorAll('video.clip-video').forEach((v) => { try { v.pause(); } catch (e) { /* gone */ } }); }
  const solvedCount = (s) => Object.keys(s.puzzleStates || {}).filter((k) => s.puzzleStates[k] && s.puzzleStates[k].status === 'solved').length;
  // Text stored on a card (not a document): rendered in the same template family, no words added.
  function textCard(id, md, opts) {
    opts = opts || {};
    const tpl = opts.speaker === 'hestia' ? 'hestia-letter' : 'screen-title';
    return D.renderDocument({ id, template: tpl, md, essential: opts.essential }, { optionalLabel: null, onButton: opts.onButton });
  }
  // A line someone says inside a puzzle card (success, wrong answer, hint): text only, with the speaker's mark.
  function lineEl(line, cls) {
    const speaker = typeof line === 'object' && line ? line.speaker : null;
    const text = typeof line === 'string' ? line : (line.md || line.text || '');
    const box = h('div', { class: 'say ' + (cls || '') + (speaker ? ' say-' + speaker : '') });
    if (speaker === 'hestia' && ART()['mark-hestia']) box.appendChild(h('span', { class: 'say-mark', 'aria-hidden': 'true', html: ART()['mark-hestia'] }));
    const words = h('div', { class: 'say-words' });
    text.split(/\n[ \t]*\n/).forEach((p) => words.appendChild(h('p', { html: inline(p).replace(/\n/g, '<br>') })));
    box.appendChild(words);
    return box;
  }

  const PIN_ICON = '<svg viewBox="0 0 24 24" focusable="false"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2z"/></svg>';
  const LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z"/></svg>';

  function topbar(showProgress) {
    let prog = null;
    if (showProgress && state.started) {
      prog = h('span', { class: 'progress' }, T.progress.chapter + ' ' + E.chapterOf(state) + ' ' + T.progress.of + ' ' + C.chapters[C.chapters.length - 1]);
    }
    return h('header', { class: 'topbar' },
      h('span', { class: 'brand' }, h('span', { class: 'emblem', 'aria-hidden': 'true', html: ART()['shield-bureau'] || '' }), T.appName),
      prog,
      h('button', { class: 'lockbtn', type: 'button', 'aria-label': T.parent.title, html: LOCK_ICON, on: { click: openPin } }));
  }

  function go(mode) { ui.mode = mode; ui.docId = null; if (mode !== 'case') ui.timeline = false; render(); }
  function tabs(active) {
    const tab = (id, label) => h('button', { type: 'button', 'aria-current': active === id ? 'page' : null, on: { click: () => go(id) } }, label);
    return h('nav', { class: 'tabs', 'aria-label': T.appName },
      tab('case', T.nav.case), tab('archive', T.nav.archive),
      E.boardAvailable(state) ? tab('board', T.nav.board) : null,
      E.feastAvailable(state) ? tab('feast', T.nav.feast) : null);
  }

  // ------------------------------------------------------------------ render
  let lastScreenKey = '';
  let firstShow = false;
  function render() {
    document.documentElement.className = 'size-' + ((state.preferences && state.preferences.textSize) || 'medium');
    if (ui.mode !== 'case') stopClips();
    // Parent controls redraw when the offline check finishes; keep any fold the parent has opened open (Session 25).
    const keepOpen = ui.mode === 'parent' ? Array.from(root.querySelectorAll('details[open] > summary')).map((x) => x.textContent) : [];
    root.textContent = '';
    let key;
    if (!lock || !lock.setupComplete) { renderSetup(); key = 'setup-' + ui.setupStep; }
    else if (ui.mode === 'pin') { renderPin(); key = 'pin-' + ui.pinStage; }
    else if (ui.mode === 'parent') { renderParent(); key = 'parent'; }
    else if (!state.started) { renderStandby(); key = 'standby'; }
    else if (ui.mode === 'archive') { renderArchive(); key = 'archive'; }
    else if (ui.mode === 'doc') { key = renderDoc(); }
    else if (ui.mode === 'board' && E.boardAvailable(state)) { renderBoard(); key = 'board'; }
    else if (ui.mode === 'feast' && E.feastAvailable(state)) { renderFeast(); key = 'feast'; }
    else if (ui.mode === 'desk' && E.deskAvailable(state)) { renderDesk(); key = 'desk'; }
    else { ui.mode = 'case'; key = renderCase(); }
    if (key === 'parent' && lastScreenKey === 'parent' && keepOpen.length)
      root.querySelectorAll('details > summary').forEach((x) => { if (keepOpen.indexOf(x.textContent) >= 0) x.parentNode.open = true; });
    if (key !== lastScreenKey) {
      lastScreenKey = key;
      ui.shownAt = Date.now();
      const f = root.querySelector('[data-autofocus]') || root.querySelector('main');
      if (f) f.focus({ preventScroll: false });
      window.scrollTo(0, 0);
    }
    if (!history.state || history.state.case001 !== 'top') history.pushState({ case001: 'top' }, '');
    syncBars();
  }
  // Evidence desk fix (master v1.8 §11.12): the pinned crime scene strip sticks directly under the real top bar,
  // whatever its height on the phone or at large text, and each letter scrolls to just below the strip.
  let barObserver = null;
  function syncBars() {
    const set = () => {
      const tb = root.querySelector('.topbar');
      const pin = root.querySelector('.pinned');
      const rs = document.documentElement.style;
      rs.setProperty('--topbar-h', (tb ? Math.ceil(tb.getBoundingClientRect().height) : 0) + 'px');
      rs.setProperty('--pinned-h', (pin ? Math.ceil(pin.getBoundingClientRect().height) : 0) + 'px');
    };
    set();
    if (barObserver) barObserver.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      barObserver = new ResizeObserver(set);
      root.querySelectorAll('.topbar, .pinned').forEach((el) => barObserver.observe(el));
    }
  }

  function renderStandby() {
    root.appendChild(topbar(false));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' },
      h('div', { class: 'centre' }, h('h1', null, T.standby.title), h('p', null, T.standby.sub))));
  }

  // ------------------------------------------------------------------ the case: one card per screen
  function hintsBlock(card, live) {
    if (C.askHestiaCards.indexOf(card.id) < 0) return null;
    const p = C.puzzles[card.puzzle];
    const ps = E.puzzleState(state, card.puzzle);
    const box = h('section', { class: 'hints' });
    for (let i = 0; i < ps.hintLevel; i++) {
      const hint = p.hints[i];
      const item = lineEl({ speaker: 'hestia', text: hint.text || hint }, 'hint');
      item.insertBefore(h('p', { class: 'hint-label' }, fmt(T.labels.hintOf, { n: i + 1 })), item.firstChild);
      box.appendChild(item);
    }
    if (live && ps.hintLevel < p.hints.length) {
      // Bigger and marked with Hestia's flame so Leo notices it (session 11 item 7). Same words.
      const ask = btn(T.buttons.askHestia + (ps.hintLevel ? ' · ' + fmt(T.labels.hintOf, { n: ps.hintLevel + 1 }) : ''),
        () => act((s) => E.hint(s, card.id), { keepBack: true, noSettle: true }), { class: 'ask-hestia' });
      if (ART()['mark-hestia']) ask.insertBefore(h('span', { class: 'ask-mark', 'aria-hidden': 'true', html: ART()['mark-hestia'] }), ask.firstChild);
      box.appendChild(ask);
    }
    return box;
  }
  function resultBlock(card) {
    const p = C.puzzles[card.puzzle];
    const ps = E.puzzleState(state, card.puzzle);
    if (ps.status === 'solved') return h('section', { class: 'result right', role: 'status' }, (p.success || []).map((l) => lineEl(l, 'success')));
    if (ps.lastResult === 'wrong') return h('section', { class: 'result wrong', role: 'alert' }, lineEl(p.wrong, 'wrong'));
    return null;
  }

  function textPuzzle(card, live) {
    const ps = E.puzzleState(state, card.puzzle);
    const out = [];
    if (live && ps.status !== 'solved' && ps.status !== 'bypassed') {
      const id = 'answer-' + card.puzzle.replace('.', '-');
      const inp = h('input', { id, type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go', placeholder: T.labels.typeHere });
      if (ps.lastResult === 'wrong' && ps.lastResponse) inp.value = ps.lastResponse;
      const submit = () => act((s) => E.answer(s, card.id, inp.value), { noSettle: true });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      inp.addEventListener('focus', () => setTimeout(() => inp.scrollIntoView({ block: 'center' }), 300));
      out.push(h('form', { class: 'answer', on: { submit: (e) => { e.preventDefault(); submit(); } } },
        h('label', { for: id }, T.labels.yourAnswer), inp, h('button', { class: 'primary', type: 'submit' }, T.buttons.submit)));
    }
    return out;
  }
  function choicePuzzle(card, live) {
    const p = C.puzzles[card.puzzle];
    const ps = E.puzzleState(state, card.puzzle);
    const open = live && ps.status !== 'solved' && ps.status !== 'bypassed';
    // The catalogue sits one card back; keep it at hand while choosing (same document, folded).
    const ref = state.envelopeReadMode && sceneById[E.sceneFor(card.id)].cards.filter((c) => c.doc && E.isVisible(state, c.doc)).map((c) => docsById[c.doc]);
    return h('section', { class: 'choice' },
      (ref || []).map((d) => h('details', { class: 'fold' }, h('summary', null, d.archiveTitle), docEl(d, { context: 'case' }))),
      textCard(card.id + '-prompt', p.prompt),
      // Answer buttons in the same gold as Next, all alike (Session 22 follow-ups).
      h('div', { class: 'options' }, p.options.map((o) => h('button', {
        type: 'button', class: 'option primary' + (ps.status === 'solved' && o.id === p.answer ? ' chosen' : ''), disabled: !open,
        on: { click: () => act((s) => E.choose(s, card.id, o.id), { noSettle: true }) }
      }, o.text))));
  }
  function comparison(card, live) {
    const p = C.puzzles[card.puzzle];
    const ps = E.puzzleState(state, card.puzzle);
    const open = live && ps.status !== 'solved' && ps.status !== 'bypassed';
    const box = h('section', { class: 'comparison' });
    box.appendChild(textCard(card.id + '-prompt', p.prompt));
    box.appendChild(h('div', { class: 'compare-box' }, p.comparison.map((c) => h('figure', { class: 'compare-line fam-' + c.speaker },
      h('figcaption', null, docsById[c.source].archiveTitle), h('blockquote', { html: inline(c.text) })))));
    card.docs.forEach((id) => box.appendChild(h('details', { class: 'fold' }, h('summary', null, docsById[id].archiveTitle), docEl(docsById[id], { context: 'case' }))));
    const showTl = ui.timeline || ps.hintLevel >= 3;
    if (showTl) box.appendChild(D.timelineSvg(p.timeline, T.art.timeline));
    else box.appendChild(btn(T.buttons.timeline, () => { ui.timeline = true; render(); }));
    if (open) box.appendChild(h('div', { class: 'row yesno' },
      // Both in the same gold as Next (Session 22 follow-ups): the answer stands out, and gives nothing away.
      btn(T.buttons.yes, () => act((s) => E.choose(s, card.id, 'yes'), { noSettle: true }), { class: 'primary answer' }),
      btn(T.buttons.no, () => act((s) => E.choose(s, card.id, 'no'), { noSettle: true }), { class: 'primary answer' })));
    return box;
  }
  function mapPuzzle(card, live) {
    const p = C.puzzles[card.puzzle];
    const ps = E.puzzleState(state, card.puzzle);
    const open = live && ps.status !== 'solved' && ps.status !== 'bypassed';
    const fig = D.mapSvg(p.options, p.landmarks, T.art.map);
    if (open) {
      fig.querySelectorAll('.map-loc').forEach((g) => {
        g.addEventListener('click', () => act((s) => E.choose(s, card.id, g.getAttribute('data-option')), { noSettle: true }));
      });
      fig.classList.add('is-live');
    }
    return h('section', { class: 'map-puzzle' }, fig,
      // Answer buttons in the same gold as Next, all alike (Session 22 follow-ups).
      h('div', { class: 'options' }, p.options.map((o) => h('button', {
        type: 'button', class: 'option primary' + (ps.status === 'solved' && o.id === p.answer ? ' chosen' : ''), disabled: !open,
        on: { click: () => act((s) => E.choose(s, card.id, o.id), { noSettle: true }) }
      }, o.text))));
  }
  // Master v1.7: envelope records are paper only. Leo reads them, then taps this one button, which moves on.
  function releaseBlock(card, live) {
    if (!live || state.envelopeReadMode[card.envelopeRelease]) return null;
    return btn(T.buttons.readEvidence, () => act((s) => { const n = E.readEvidence(s, card.id); return n && E.next(n, card.id); }),
      { class: 'primary wide read-evidence' });
  }
  // Master v1.7 V.5: the Mortal Council name box. Leo types the thief's name after his spoken case.
  function nameBlock(card, live) {
    if (!live || state.finale.stage !== 'council') return null;
    const ps = E.puzzleState(state, card.puzzle || 'V.5');
    const inp = h('input', { id: 'name-thief', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go' });
    if (ps.lastResult === 'wrong' && ps.lastResponse) inp.value = ps.lastResponse;
    const submit = () => act((s) => E.nameThief(s, card.id, inp.value), { noSettle: true });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    inp.addEventListener('focus', () => setTimeout(() => inp.scrollIntoView({ block: 'center' }), 300));
    const out = [h('form', { class: 'answer name-thief', on: { submit: (e) => { e.preventDefault(); submit(); } } },
      h('label', { for: 'name-thief' }, T.labels.nameBox), inp, h('button', { class: 'primary', type: 'submit' }, T.buttons.nameSubmit))];
    if (ps.lastResult === 'wrong') {
      const pr = C.finale.prompts.find((x) => x.promptKey === (C.puzzles[card.puzzle || 'V.5'] || {}).wrongPrompt);
      if (pr) out.push(h('section', { class: 'result wrong', role: 'alert' }, lineEl({ speaker: 'hestia', text: pr.text }, 'wrong')));
    }
    return out;
  }
  function deskBlock(card, live) {
    if (!live) return state.deskStatus === 'reviewed' ? h('p', { class: 'cue' }, T.labels.deskReviewed) : null;
    return h('div', { class: 'stack desk-offer' },
      btn(T.desk.review, () => { if (E.deskOpen(state)) commit(E.deskOpen(state)); ui.deskReturn = 'case'; go('desk'); }, { class: state.deskStatus === 'reviewed' ? '' : 'primary' }),
      state.deskStatus === 'reviewed' ? h('p', { class: 'cue' }, T.labels.deskReviewed) : null,
      btn(T.desk.verbal, () => act((s) => E.deskLeave(s, card.id, 'verbal'))),
      state.deskStatus === 'reviewed' ? null : btn(T.desk.later, () => act((s) => E.deskLeave(s, card.id, 'later'))));
  }

  // Everything on one card, live (the current card) or read back (Back, A8: rereading changes nothing).
  function cardBody(card, live, onButton, opts) {
    const parts = [];
    opts = opts || {};
    const transition = live && firstShow && ((docsById[card.doc] || {}).transition || card.transition);
    // V.6 Branch A (master v1.7): CASE SOLVED stamp, then the clip, then the confession with a short shake.
    const reveal = !!(card.stamp && live && firstShow && fromTap() && !reducedMotion());
    let held = null;
    if (card.stamp) parts.push(h('div', { class: 'case-solved' + (reveal ? ' is-new' : ''), role: 'status' }, h('span', null, T.labels.caseSolved)));
    // On a green screen the stop's one clip is placed by renderCase at the top of the screen (master v1.8).
    if (card.clip && !opts.skipClip) {
      const autoplay = live && firstShow && fromTap();
      parts.push(clipBlock(card, autoplay, reveal ? () => { if (held) { held.classList.remove('is-held'); held.classList.add('shake'); } } : null));
    }
    if (card.picture) {
      const img = D.pictureImg('picture-' + card.picture);
      if (img) parts.push(h('figure', { class: 'scene-picture card-picture', 'aria-hidden': 'true' }, img));
    }
    if (card.screen) {
      const doc = { id: card.screen, template: 'screen-title', md: C.screens[card.screen], essential: card.essential };
      const el = D.renderDocument(doc, { onButton, context: 'case' });
      // Olympus behind the title card only (decorative, screen only).
      const bg = card.screen === 'I.2-title' ? D.pictureImg('bg-olympus') : null;
      parts.push(bg ? h('div', { class: 'title-backdrop' }, h('span', { class: 'backdrop-pic', 'aria-hidden': 'true' }, bg), el) : el);
    } else if (card.illustration) {
      // Wordless optional picture (A11). Only reached when the picture ships (engine skips it otherwise).
      const img = D.pictureImg('picture-' + card.illustration);
      if (img) parts.push(h('figure', { class: 'scene-picture card-picture', role: 'img', 'aria-label': (T.art || {})[card.illustration] || '' }, img));
    } else if (E.showsPaperCue(state, card)) {
      parts.push(h('div', { class: 'cue big', role: 'status' }, h('p', null, T.paperCues[card.paperCue])));
    } else if (card.doc) {
      const d = docsById[card.doc];
      // A card with a clip shows no picture (Session 26): the clip is the card's one image. Archive copies keep theirs.
      const el = docEl(Object.assign({}, d, { essential: card.essential }), { context: 'case', noPicture: !!(opts.joined || opts.noPicture || card.clip) });
      if (card.stamp && reveal) { el.classList.add('is-held'); held = el; }
      parts.push(el);
    } else if (card.destination) {
      parts.push(h('section', { class: 'result right destination-line' }, lineEl(E.cardText(state, card), 'success')));
    } else if (card.recap) {
      parts.push(btn(T.buttons.fullStory, openRecap, { class: 'primary wide full-story' }));
    } else if (card.questions) {
      const qc = textCard(card.id, card.questions.map((q) => '- ' + q).join('\n'), { essential: card.essential });
      if (live) qc.querySelectorAll('li').forEach((li, i) => li.appendChild(answerBox(card.id + ':' + i, (state.caseNotes || {})[card.id + ':' + i], T.labels.savedToBoard)));
      parts.push(qc);
    } else if (card.action === 'open-board') {
      if (T.labels.boardIntro) parts.push(h('p', { class: 'cue board-intro' }, T.labels.boardIntro));
      parts.push(textCard(card.id, C.board.prompt + '\n\n' + C.board.footer, { essential: card.essential }));
      parts.push(btn(T.nav.board, () => go('board'), { class: 'wide' }));
    } else if (card.promptKey) {
      parts.push(textCard(card.id, '# ' + card.header + '\n\n' + card.text));
    } else if (card.caseClosed) {
      parts.push(h('section', { class: 'case-closed' }, h('h1', null, card.text), h('p', null, T.caseClosed.archiveOpen),
        btn(T.nav.archive, () => go('archive'), { class: 'primary' })));
    } else if (card.text) {
      parts.push(textCard(card.id, card.text, { speaker: card.speaker, essential: card.essential }));
    }
    if (card.type === 'envelope-release') parts.push(releaseBlock(card, live));
    if (card.nameThief) (nameBlock(card, live) || []).forEach((x) => parts.push(x));
    if (card.puzzle && C.puzzles[card.puzzle] && C.puzzles[card.puzzle].kind !== 'name') {
      const k = C.puzzles[card.puzzle].kind;
      if (k === 'text') textPuzzle(card, live).forEach((x) => parts.push(x));
      else if (k === 'choice') parts.push(choicePuzzle(card, live));
      else if (k === 'yes-no') parts.push(comparison(card, live));
      else if (k === 'map') parts.push(mapPuzzle(card, live));
      if (k === 'text' || k === 'choice' || k === 'yes-no' || k === 'map') parts.push(resultBlock(card));
      // A solved destination puzzle: one wide button right under the success line (master v1.6).
      if (live && opts.onDestination && E.isDestinationSolved(state, card) && !state.insert)
        parts.push(btn(T.buttons.showDestination, opts.onDestination, { class: 'primary wide show-destination' }));
      parts.push(hintsBlock(card, live));
    }
    if (card.type === 'evidence-desk') parts.push(deskBlock(card, live));
    const wrap = h('div', { class: 'card' + (transition ? ' transition-' + transition : '') }, parts);
    return wrap;
  }

  // V.11 (master v1.7): the recap animation, in the app and offline. Its own Play, Pause, Restart and Sound controls.
  function openRecap() {
    closeRecap();
    stopClips();
    const frame = h('iframe', { src: C.recap, title: T.buttons.fullStory, allow: 'autoplay', class: 'recap-frame' });
    const layer = h('div', { class: 'recap-layer', role: 'dialog', 'aria-modal': 'true' }, frame,
      h('div', { class: 'recap-bar' }, btn(T.buttons.close, closeRecap, { class: 'primary recap-close' })));
    document.body.appendChild(layer);
    ui.recapOpen = true;
  }
  function closeRecap() { const l = document.querySelector('.recap-layer'); if (l) l.remove(); ui.recapOpen = false; }
  function trail() { return state.trail || []; }
  function renderCase() {
    stopClips();
    const tr = trail();
    if (ui.back > tr.length - 1) ui.back = Math.max(0, tr.length - 1);
    const live = ui.back === 0;
    const id = live ? E.currentId(state) : tr[tr.length - 1 - ui.back];
    const card = E.cardFor(id);
    const key = 'case-' + id + '-' + ui.back;
    firstShow = key !== lastScreenKey;
    const forward = () => { if (Date.now() - ui.shownAt < SETTLE_MS) return; ui.back--; render(); };
    const onNext = live ? () => act((s) => E.next(s, id)) : forward;
    const destination = live && E.isDestinationSolved(state, card) && !state.insert && E.canAdvance(state);
    // A card that sends the family to a real stop: its own colour and a map pin (session 11 item 1).
    const stop = E.isStopCard(state, id);
    const joinedIds = stop ? E.joinedCards(state, id) : [];
    // Master v1.8: a green screen opens with its clip, which replaces the stop's picture (one image per screen).
    // The clip comes from whichever card of the stop carries it; Iris's IV.9 clip goes when her notice is skipped.
    const stopClipCard = stop ? joinedIds.concat([id]).map((cid) => E.cardFor(cid)).find((c) => c && c.clip) : null;
    const body = cardBody(card, live, card.buttonFrom ? onNext : null,
      { onDestination: destination ? onNext : null, skipClip: !!stop, noPicture: !!stopClipCard });
    body.setAttribute('data-card', id);
    if (stop) {
      // Every card of the stop shows on this one green screen, in order, above the stop card (master v1.6).
      // Joined cards are read only here; the stop's own picture is the only picture.
      const joined = joinedIds.map((jid) => cardBody(E.cardFor(jid), false, null, { joined: true, skipClip: true }));
      joined.reverse().forEach((jb) => { while (jb.lastChild) body.insertBefore(jb.lastChild, body.firstChild); });
      if (stopClipCard) body.insertBefore(clipBlock(stopClipCard, live && firstShow && fromTap()), body.firstChild);
      body.classList.add('is-stop');
      body.insertBefore(h('div', { class: 'stop-pin', 'aria-hidden': 'true', html: PIN_ICON }), body.firstChild);
    }
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, body,
      saveError ? h('p', { class: 'msg bad', role: 'alert' }, saveError) : null));
    const canNext = live ? E.canAdvance(state) : true;
    const stopBtn = (C.stopButtons || {})[id];
    const label = (stop && live) ? (stopBtn ? T.buttons[stopBtn] : T.buttons.backFromStop)
      : (card.advance === 'continue' ? T.buttons.continue : (card.nextLabel ? T.buttons[card.nextLabel] : T.buttons.next));
    // On a stop card the one button moves on; an optional activity there is simply not done.
    const skippable = live && card.essential === false && !state.insert && !stop;
    const nav = h('div', { class: 'cardnav' },
      btn(T.buttons.back, back, { disabled: ui.back >= tr.length - 1 }),
      h('span', { class: 'spacer' }),
      skippable ? btn(T.buttons.skip, () => act((s) => E.skip(s, id))) : null,
      (!card.buttonFrom && canNext && !destination) ? btn(label, onNext, { class: 'primary' + (stop && live ? ' stop-next' : '') }) : null);
    root.appendChild(nav);
    root.appendChild(tabs('case'));
    return key;
  }
  function back() {
    if (ui.back < trail().length - 1) { ui.back++; render(); }
  }

  // ------------------------------------------------------------------ archive (A4: locked items never shown)
  function openDoc(id, section, from) { ui.mode = 'doc'; ui.docId = id; ui.docSection = section; ui.docReturn = from || 'archive'; render(); }
  function renderArchive() {
    const visible = E.visibleDocIds(state);
    const box = h('div', { class: 'archive' });
    if (E.deskAvailable(state)) box.appendChild(btn(T.desk.offer, () => { ui.deskReturn = 'archive'; if (E.deskOpen(state)) commit(E.deskOpen(state)); go('desk'); }, { class: 'wide desk-entry' }));
    C.sections.forEach((sec) => {
      const items = visible.filter((id) => (docsById[id].sections || []).indexOf(sec.id) >= 0);
      if (!items.length) return;
      box.appendChild(h('h2', null, sec.label));
      const list = items.map((id) => h('li', null, btn(docsById[id].archiveTitle, () => openDoc(id, sec.id))));
      (sec.links || []).forEach((l) => { if (visible.indexOf(l.to) >= 0) list.push(h('li', null, btn(l.label, () => openDoc(l.to, sec.id)))); });
      box.appendChild(h('ul', null, list));
    });
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, box));
    root.appendChild(tabs('archive'));
  }
  function renderDoc() {
    const d = docsById[ui.docId];
    if (!d || !E.isVisible(state, d.id)) { ui.mode = 'archive'; renderArchive(); return 'archive'; }
    const ret = ui.docReturn;
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, docEl(d, { context: ui.docSection })));
    root.appendChild(h('div', { class: 'cardnav' }, btn(T.buttons.close, () => go(ret))));
    root.appendChild(tabs(ret === 'board' ? 'board' : 'archive'));
    return 'doc-' + ui.docId;
  }

  // ------------------------------------------------------------------ suspect board (A13)
  function noteEditor(id, value, onSave) {
    const ta = h('textarea', { id, rows: '3', maxlength: '600', autocomplete: 'off', spellcheck: 'true' });
    ta.value = value || '';
    const saved = h('span', { class: 'saved', role: 'status' });
    return h('div', { class: 'note' },
      h('label', { for: id }, T.labels.noteFor), ta,
      h('div', { class: 'row' }, btn(T.buttons.saveNote, () => { if (onSave(ta.value)) { saved.textContent = T.labels.noteSaved; } }), saved));
  }
  function saveQuiet(n) { if (!n) return false; const ok = commit(n); return ok; }
  // Board My notes (master v1.7): free text, saved as Leo types, never checked or graded.
  function myNotesBox() {
    const ta = h('textarea', { id: 'my-notes', rows: '5', maxlength: '3000', autocomplete: 'off', spellcheck: 'true', class: 'my-notes' });
    ta.value = state.myNotes || '';
    const saved = h('span', { class: 'saved', role: 'status' });
    let tm = null;
    const save = () => { clearTimeout(tm); tm = null; if (saveQuiet(E.setMyNotes(state, ta.value))) saved.textContent = T.labels.noteSaved; };
    ta.addEventListener('input', () => { saved.textContent = ''; clearTimeout(tm); tm = setTimeout(save, 600); });
    ta.addEventListener('blur', () => { if (tm) save(); });
    return h('section', { class: 'my-notes-box note' }, h('h2', null, h('label', { for: 'my-notes' }, T.labels.myNotes)), ta, saved);
  }
  function renderBoard() {
    const b = C.board;
    const box = h('div', { class: 'board' }, h('h1', { class: 'screen-title' }, T.nav.board),
      T.labels.boardIntro ? h('p', { class: 'board-intro' }, T.labels.boardIntro) : null, myNotesBox(), lineUp(), h('p', { class: 'board-prompt' }, b.prompt));
    b.order.forEach((god) => {
      const cur = state.suspectStatuses[god] || (b.statuses.find((x) => x.default) || b.statuses[0]).id;
      const link = b.statementLinks[god];
      const card = h('article', { class: 'suspect', 'data-god': god },
        h('div', { class: 'suspect-head' + (ART()['portrait-' + god] ? ' has-portrait' : '') },
          ART()['portrait-' + god] ? h('span', { class: 'portrait', 'aria-hidden': 'true' }, D.pictureImg('portrait-' + god)) : null,
          h('h2', null, b.names[god]), h('span', { class: 'suspect-mark', 'aria-hidden': 'true', html: ART()[b.symbols[god]] || '' })),
        E.isVisible(state, link) ? btn(docsById[link].archiveTitle, () => openDoc(link, docsById[link].sections[0], 'board'), { class: 'link' }) : null,
        h('div', { class: 'row status', role: 'group', 'aria-label': b.names[god] }, b.statuses.map((st) => h('button', {
          type: 'button', 'aria-pressed': cur === st.id ? 'true' : 'false',
          on: { click: () => { if (saveQuiet(E.setSuspect(state, god, st.id))) render(); } }
        }, st.text))),
        noteEditor('note-' + god, state.suspectNotes[god], (v) => saveQuiet(E.setSuspectNote(state, god, v))));
      box.appendChild(card);
    });
    const notes = E.caseNoteKeys(state);
    if (notes.length) {
      const cn = h('section', { class: 'case-notes' }, h('h2', null, T.labels.caseNotes));
      notes.forEach((x) => cn.appendChild(h('div', { class: 'case-note-item' }, h('p', { class: 'case-q' }, x.question), answerBox(x.key, (state.caseNotes || {})[x.key]))));
      box.appendChild(cn);
    }
    box.appendChild(h('p', { class: 'board-footer' }, b.footer));
    box.appendChild(h('p', { class: 'small' }, T.labels.notesPrivate));
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, box));
    root.appendChild(tabs('board'));
  }

  // ------------------------------------------------------------------ Feast Inventory (never gates the case)
  function renderFeast() {
    const inv = C.inventory;
    const box = h('div', { class: 'feast' }, h('h1', { class: 'screen-title' }, T.nav.feast));
    if (E.isVisible(state, 'treasury-card')) {
      box.appendChild(h('p', { class: 'treasury' }, h('span', { class: 'treasury-mark', 'aria-hidden': 'true', html: ART()['mark-treasury'] || '' }),
        T.labels.treasury + ' ', h('strong', null, inv.treasury)));
    }
    const def = (inv.statuses.find((x) => x.default) || inv.statuses[0]).id;
    inv.items.forEach((it) => {
      const cur = state.inventory[it.id] || def;
      const row = h('article', { class: 'item' + (it.optional ? ' is-optional' : '') });
      if (it.nameEditable) {
        const id = 'cheese-' + it.id;
        const inp = h('input', { id, type: 'text', maxlength: '60', autocomplete: 'off', placeholder: it.text, 'aria-label': it.text });
        inp.value = state.cheeseNames[it.id] || '';
        inp.addEventListener('change', () => saveQuiet(E.setCheeseName(state, it.id, inp.value)));
        row.appendChild(inp);
      } else row.appendChild(h('h2', null, it.text));
      if (it.optional) row.appendChild(h('span', { class: 'optional-tag' }, T.labels.optional));
      row.appendChild(h('div', { class: 'row status', role: 'group', 'aria-label': it.text }, inv.statuses.map((st) => h('button', {
        type: 'button', 'aria-pressed': cur === st.id ? 'true' : 'false',
        on: { click: () => { if (saveQuiet(E.setItem(state, it.id, st.id))) render(); } }
      }, st.text))));
      box.appendChild(row);
    });
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, box));
    root.appendChild(tabs('feast'));
  }

  // ------------------------------------------------------------------ evidence desk (IV.7, plan 5.5)
  function pinnedFindings() {
    const f01 = docsById['f01-report'];
    // Plan 5.5: the three findings and the confidentiality sentence, as F01 states them.
    const part = f01.md.split(/\n[ \t]*\n/).filter((b) => /^Unusual findings:|^[ABC]\. /.test(b) || /^\*\*I have not told/.test(b)).join('\n\n');
    // Starts folded to one line (master v1.8 desk fix); Leo opens it when he wants the findings.
    const det = h('details', { class: 'pinned', open: ui.pinnedOpen === true },
      h('summary', null, f01.archiveTitle),
      D.renderDocument({ id: 'f01-pinned', template: 'bureau-report', md: part, essential: true }, {}));
    det.addEventListener('toggle', () => { ui.pinnedOpen = det.open; });
    return det;
  }
  function renderDesk() {
    const box = h('div', { class: 'desk' }, h('h1', { class: 'screen-title' }, T.desk.offer), pinnedFindings());
    E.deskLetterIds(state).forEach((id) => {
      const flagged = state.flaggedApolloMessageIds.indexOf(id) >= 0;
      box.appendChild(h('div', { class: 'desk-letter' + (flagged ? ' is-flagged' : '') },
        docEl(docsById[id], { context: 'f02' }),
        h('div', { class: 'row' }, h('button', {
          type: 'button', 'aria-pressed': flagged ? 'true' : 'false', class: 'flag',
          on: { click: () => { if (saveQuiet(E.toggleFlag(state, id))) render(); } }
        }, flagged ? T.buttons.unflag : T.buttons.flag)),
        noteEditor('desk-note-' + id, state.evidenceNotes[id], (v) => saveQuiet(E.setEvidenceNote(state, id, v)))));
    });
    box.appendChild(h('p', { class: 'small' }, T.labels.notesPrivate));
    const ret = ui.deskReturn;
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, box));
    root.appendChild(h('div', { class: 'cardnav' }, btn(ret === 'case' ? T.buttons.returnToCase : T.buttons.close, () => go(ret))));
    root.appendChild(tabs(ret === 'case' ? 'case' : 'archive'));
  }

  function askWorker(worker, type, ms) {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      const t = setTimeout(() => resolve(null), ms);
      ch.port1.onmessage = (e) => { clearTimeout(t); resolve(e.data); };
      try { worker.postMessage({ type }, [ch.port2]); } catch (e) { clearTimeout(t); resolve(null); }
    });
  }
  async function countMissingFromPage() {
    try {
      if (!(await caches.has(CACHE))) return FILES.length;
      const c = await caches.open(CACHE);
      let m = 0;
      for (const f of FILES) { if (!(await c.match(new URL(f, location.href).href))) m++; }
      return m;
    } catch (e) { return FILES.length; }
  }
  function waitForController(ms) {
    if (navigator.serviceWorker.controller) return Promise.resolve(navigator.serviceWorker.controller);
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(navigator.serviceWorker.controller), ms);
      navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(t); resolve(navigator.serviceWorker.controller); }, { once: true });
    });
  }
  async function register() {
    if (!('serviceWorker' in navigator)) return null;
    try { return await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }); } catch (e) { return null; }
  }
  async function offlineStatus(repair) {
    if (!('serviceWorker' in navigator) || !window.caches) return { status: 'notControlled', missing: FILES.length };
    let ctrl = navigator.serviceWorker.controller;
    const expected = new URL('sw.js', location.href).href;
    let missing = await countMissingFromPage();
    if (!ctrl || ctrl.scriptURL !== expected) return missing > 0 ? { status: 'missing', missing } : { status: 'notControlled', missing: 0 };
    const reply = await askWorker(ctrl, repair ? 'repair' : 'status', repair ? 60000 : 5000);
    if (!reply || reply.build !== BUILD) return { status: 'notControlled', missing };
    missing = reply.missing;
    return missing === 0 ? { status: 'ready', missing: 0 } : { status: 'missing', missing };
  }
  let checkRun = 0;
  async function runOfflineCheck(retry) {
    const run = ++checkRun;
    ui.offline = { status: 'checking', missing: ui.offline.missing };
    render();
    let res;
    try {
      if (retry) {
        const reg = await register();
        if (reg) { try { await reg.update(); } catch (e) { /* offline or host error */ } }
        await waitForController(15000);
        res = await offlineStatus(true);
      } else {
        await waitForController(3000);
        res = await offlineStatus(false);
      }
    } catch (e) { res = { status: 'notControlled', missing: FILES.length }; }
    if (run !== checkRun) return;
    ui.offline = res;
    render();
  }
  function offlineLine() {
    const o = ui.offline;
    if (o.status === 'checking') return T.offline.checking;
    if (o.status === 'ready') return fmt(T.offline.ready, { build: BUILD });
    if (o.status === 'missing') return fmt(T.offline.missing, { n: o.missing });
    if (o.status === 'notControlled') return T.offline.notControlled;
    return '';
  }
  function offlineBlock() {
    const ok = ui.offline.status === 'ready';
    return h('div', null,
      h('p', { class: 'msg' + (ok ? '' : ' bad'), role: 'status', 'aria-live': 'polite' }, offlineLine()),
      h('div', { class: 'row' },
        h('button', { type: 'button', disabled: ui.offline.status === 'checking', on: { click: () => runOfflineCheck(false) } }, T.setup.offlineCheck),
        ok ? null : h('button', { type: 'button', disabled: ui.offline.status === 'checking', on: { click: () => runOfflineCheck(true) } }, T.offline.retry)));
  }

  // ------------------------------------------------------------------ storage persistence
  async function refreshPersist() {
    try { ui.persist = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch (e) { ui.persist = false; }
  }
  async function requestPersist() {
    ui.persistAsked = true;
    try { ui.persist = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch (e) { ui.persist = false; }
    if (state.persistGranted !== ui.persist && (state.started || loadStatus !== 'lost')) {
      const n = clone(state); n.persistGranted = ui.persist; commit(n);
    }
    render();
  }
  function persistBlock() {
    return h('div', null,
      h('p', { class: 'msg' }, ui.persist ? T.setup.persistGranted : T.setup.persistNotGranted),
      ui.persist ? null : h('button', { type: 'button', on: { click: requestPersist } }, T.setup.persist));
  }

  // ------------------------------------------------------------------ setup (A19), shown before standby only
  function pinInput(id, onDone) {
    const inp = h('input', {
      id, type: 'password', inputmode: 'numeric', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off',
      spellcheck: 'false', maxlength: '4', 'data-autofocus': true, 'aria-label': id
    });
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 4);
      if (inp.value.length === 4) onDone(inp.value);
    });
    return inp;
  }

  function renderSetup() {
    const s = ui.setupStep;
    const body = h('div', { class: 'centre stack' }, h('h1', null, T.setup.title));
    if (s === 'pin' || s === 'pin2') {
      const label = s === 'pin' ? T.setup.pinChoose : T.setup.pinConfirm;
      const inp = pinInput('setup-' + s, (v) => {
        if (s === 'pin') { ui.setupPin = v; ui.setupStep = 'pin2'; ui.setupMsg = ''; }
        else if (v === ui.setupPin) { ui.setupCode = makeRecoveryCode(); ui.setupStep = 'code'; ui.setupMsg = ''; }
        else { ui.setupStep = 'pin'; ui.setupPin = ''; ui.setupMsg = T.setup.pinMismatch; }
        render();
      });
      inp.setAttribute('aria-label', label);
      body.appendChild(h('label', { for: inp.id }, label));
      body.appendChild(inp);
      if (ui.setupMsg) body.appendChild(h('p', { class: 'msg bad', role: 'alert' }, ui.setupMsg));
    } else if (s === 'code') {
      body.appendChild(h('div', { class: 'panel' },
        h('p', null, T.setup.recoveryShow),
        h('p', { class: 'code', 'data-testid': 'recovery-code' }, ui.setupCode)));
      body.appendChild(h('button', { class: 'primary', type: 'button', 'data-autofocus': true, on: { click: async () => {
        const salt = randomHex(16);
        const l = { v: 1, salt, pinHash: await pinHash(salt, ui.setupPin), recoveryHash: await codeHash(salt, ui.setupCode), setupComplete: false };
        if (saveLock(l)) { ui.setupPin = ''; ui.setupCode = ''; ui.setupStep = 'offline'; runOfflineCheck(false); }
        render();
      } } }, T.setup.recoveryConfirm));
    } else if (s === 'offline') {
      body.appendChild(h('div', { class: 'panel' }, offlineBlock()));
      // A19: setup moves on only once the offline check says ready.
      body.appendChild(h('button', { class: 'primary', type: 'button', disabled: ui.offline.status !== 'ready', on: { click: () => { ui.setupStep = 'persist'; refreshPersist().then(render); render(); } } }, T.buttons.next));
    } else if (s === 'persist') {
      body.appendChild(h('div', { class: 'panel' }, persistBlock()));
      // A19: the persistent-storage request must have been made (Chrome decides whether to grant it).
      body.appendChild(h('button', { class: 'primary', type: 'button', disabled: !(ui.persist || ui.persistAsked), on: { click: () => {
        const l = Object.assign({}, lock, { setupComplete: true });
        saveLock(l); render();
      } } }, T.setup.done));
    }
    if (saveError) body.appendChild(h('p', { class: 'msg bad', role: 'alert' }, saveError));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, body));
  }

  // ------------------------------------------------------------------ PIN entry and forgotten PIN
  function openPin() { ui.mode = 'pin'; ui.pinStage = 'pin'; ui.pinMsg = ''; ui.lastActivity = Date.now(); render(); }

  function renderPin() {
    const body = h('div', { class: 'centre stack' }, h('h1', null, T.parent.title));
    const msg = () => (ui.pinMsg ? h('p', { class: 'msg bad', role: 'alert' }, ui.pinMsg) : null);
    if (ui.pinStage === 'pin') {
      const inp = pinInput('pin-entry', async (v) => {
        if ((await pinHash(lock.salt, v)) === lock.pinHash) { ui.mode = 'parent'; ui.pinMsg = ''; openedParent(); }
        else { ui.pinMsg = T.parent.wrongPin; }
        render();
      });
      inp.setAttribute('aria-label', T.parent.enterPin);
      body.append(h('label', { for: 'pin-entry' }, T.parent.enterPin), inp, msg(),
        h('button', { type: 'button', on: { click: () => { ui.pinStage = 'recovery'; ui.pinMsg = ''; render(); } } }, T.parent.forgotPin));
    } else if (ui.pinStage === 'recovery') {
      const inp = h('input', { id: 'recovery-entry', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', spellcheck: 'false', 'data-autofocus': true, 'aria-label': T.parent.enterRecovery });
      const go = async () => {
        if ((await codeHash(lock.salt, inp.value)) === lock.recoveryHash) { ui.pinStage = 'newpin'; ui.pinMsg = ''; }
        else ui.pinMsg = T.errors.wrongRecovery;
        render();
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      body.append(h('label', { for: 'recovery-entry' }, T.parent.enterRecovery), inp, msg(),
        h('button', { class: 'primary', type: 'button', on: { click: go } }, T.buttons.next));
    } else {
      const first = ui.pinStage === 'newpin';
      const label = first ? T.parent.newPin : T.setup.pinConfirm;
      const inp = pinInput('pin-new-' + ui.pinStage, async (v) => {
        if (first) { ui.newPin = v; ui.pinStage = 'newpin2'; ui.pinMsg = ''; }
        else if (v === ui.newPin) {
          const l = Object.assign({}, lock, { pinHash: await pinHash(lock.salt, v) });
          ui.newPin = '';
          if (saveLock(l)) { ui.mode = 'parent'; openedParent(); }
        } else { ui.pinStage = 'newpin'; ui.newPin = ''; ui.pinMsg = T.setup.pinMismatch; }
        render();
      });
      inp.setAttribute('aria-label', label);
      body.append(h('label', { for: inp.id }, label), inp, msg());
    }
    body.appendChild(h('button', { type: 'button', on: { click: returnToInvestigator } }, T.buttons.close));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, body));
  }

  // ------------------------------------------------------------------ parent controls (A20, 5.5, 7.4)
  function openedParent() {
    ui.lastActivity = Date.now();
    ui.restoreTarget = null; ui.resetOpen = false; ui.flash = '';
    refreshPersist().then(() => { if (ui.mode === 'parent') render(); });
    runOfflineCheck(false);
  }
  function returnToInvestigator() {
    ui.mode = 'case'; ui.back = 0; ui.pinStage = 'pin'; ui.pinMsg = ''; ui.newPin = '';
    ui.restoreTarget = null; ui.resetOpen = false; ui.flash = '';
    render();
  }
  function lockParent() { stopClips(); if (ui.mode === 'parent' || ui.mode === 'pin') returnToInvestigator(); }
  // A parent action: save, stay in parent controls.
  function pact(fn) {
    const n = fn(state);
    if (n && commit(n)) { ui.back = 0; }
    render();
  }
  function startCase() { if (commit(E.start(state))) returnToInvestigator(); else render(); }
  function sceneLabel(s) { return s.id + ' · ' + s.parentTitle; }
  const section = (title, ...kids) => h('section', null, title ? h('h2', null, title) : null, kids);
  function answerText(sid) {
    const p = C.puzzles[sid];
    if (!p) return null;
    if (p.acceptedDisplay) return p.acceptedDisplay.join(' / ');
    if (p.kind === 'yes-no') return p.answer === 'yes' ? T.buttons.yes : T.buttons.no;
    if (p.options) { const o = p.options.find((x) => x.id === p.answer); return o ? o.text : null; }
    return null;
  }
  function toggleRow(label, help, on, onClick) {
    return h('div', { class: 'toggle' },
      h('button', { type: 'button', 'aria-pressed': on ? 'true' : 'false', on: { click: onClick } }, label + ': ' + (on ? T.parent.on : T.parent.off)),
      help ? h('p', { class: 'help' }, help) : null);
  }

  function nowSection() {
    const c = E.current(state);
    const s = sceneById[c.sceneId];
    const card = c.card;
    const out = h('section', { class: 'now' }, h('h2', null, T.parent.now),
      h('p', null, h('strong', null, sceneLabel(s))), h('p', { class: 'landmark' }, s.landmark));
    if (card.puzzle && C.puzzles[card.puzzle] && !state.insert) {
      const sid = card.puzzle;
      const p = C.puzzles[sid];
      const ps = E.puzzleState(state, sid);
      const ans = answerText(sid);
      if (ans) out.appendChild(h('p', null, T.parent.answer + ': ' + ans));
      if (ps.status === 'solved' || ps.status === 'bypassed') out.appendChild(h('p', null, ps.overridden ? T.parent.overridden : T.parent[ps.status]));
      else if (E.override(state, sid)) out.appendChild(btn(T.parent.override, () => pact((st) => E.override(st, sid)), { class: 'primary' }));
      if (p.kind === 'map') (C.parent.voiced || []).filter((v) => v.scene === c.sceneId).forEach((v) => out.appendChild(h('p', { class: 'voiced' }, T.parent.readAloud + ': ' + v.text)));
    }
    const ans = C.parent.answers[c.sceneId];
    if (ans) out.appendChild(h('p', null, T.parent.answer + ': ' + ans));
    if (card.essential === false && !state.insert && (!c.stage || c.stage === 'council' || E.canAdvance(state))) {
      out.appendChild(btn(T.parent.skip, () => pact((st) => E.skip(st, c.id))));
    }
    (C.parent.triggers || []).forEach((t) => {
      if (E.triggerAvailable(state, t)) out.appendChild(btn(t.label, () => { if (commit(E.trigger(state, t.id))) returnToInvestigator(); }));
    });
    return out;
  }

  function finaleSection() {
    const f = state.finale;
    if (!f.stage) return null;
    const box = h('section', { class: 'finale' }, h('h2', null, T.parent.hearing),
      h('p', null, T.parent.stageLabel + ': ' + (T.parent.stages[f.stage] || f.stage)),
      h('p', null, T.parent.promptsOffered + ': ' + (f.promptsOffered.length ? f.promptsOffered.map((k) => C.finale.prompts.find((p) => p.promptKey === k).parentLabel).join(', ') : T.parent.none)));
    const nps = E.puzzleState(state, 'V.5');
    if (nps.attemptCount) box.appendChild(h('p', null, T.parent.nameTried + ': ' + nps.attemptCount + (nps.lastResponse ? ' · ' + nps.lastResponse : '')));
    const ctl = (id) => C.finale.controls.find((x) => x.id === id);
    const can = (id, key) => !!E.finaleControl(state, id, key);
    const go2 = (id, key, toLeo) => () => { const n = E.finaleControl(state, id, key); if (n && commit(n)) { if (toLeo) returnToInvestigator(); else render(); } };
    if (can('confirm-correct')) box.appendChild(btn(ctl('confirm-correct').label, go2('confirm-correct', null, true), { class: 'primary' }));
    if (can('show-prompt', 'wrong-suspect')) {
      box.appendChild(h('h3', null, ctl('show-prompt').label));
      C.finale.prompts.forEach((p) => box.appendChild(h('div', { class: 'prompt-choice' },
        h('p', null, h('strong', null, p.parentLabel)), h('p', { class: 'help' }, p.text),
        h('div', { class: 'row' }, btn(T.parent.showPrompt, go2('show-prompt', p.promptKey, true)), btn(T.parent.askedAloud, go2('prompt-asked-aloud', p.promptKey, false))))));
    }
    const rec = ['recovery-b', 'recovery-c1', 'recovery-c2'].filter((id) => ctl(id).from.indexOf(f.stage) >= 0);
    if (rec.length) {
      if (!f.promptsOffered.length) box.appendChild(h('p', { class: 'help' }, T.parent.recoveryHidden));
      else rec.filter((id) => can(id)).forEach((id) => box.appendChild(btn(ctl(id).label, go2(id, null, true))));
    }
    ['back-to-council', 'guided-completion'].forEach((id) => { if (can(id)) box.appendChild(btn(ctl(id).label, go2(id, null, true))); });
    if (f.stage === 'closed') {
      if (f.certificateCued) box.appendChild(h('p', { class: 'cue-note' }, ctl('certificate-cue').label + ' · ' + T.parent.cueDone));
      else box.appendChild(btn(ctl('certificate-cue').label, go2('certificate-cue', null, false), { class: 'primary' }));
    }
    return box;
  }

  function daySection() {
    const size = (state.preferences && state.preferences.textSize) || 'medium';
    return h('section', null, h('h2', null, T.parent.dayTitle),
      toggleRow(T.parent.shortOnTime, T.parent.shortOnTimeHelp, state.shortOnTime, () => pact((s) => E.setShortOnTime(s, !s.shortOnTime))),
      toggleRow(T.parent.picnicOverride, T.parent.picnicHelp, !!state.preferences.picnicOverride, () => pact((s) => E.setPref(s, 'picnicOverride', !s.preferences.picnicOverride))),
      h('h3', null, T.parent.textSize),
      h('div', { class: 'row' }, ['small', 'medium', 'large'].map((k) => h('button', {
        type: 'button', 'aria-pressed': size === k ? 'true' : 'false',
        on: { click: () => pact((s) => E.setPref(s, 'textSize', k)) }
      }, T.parent[k]))));
  }

  function unlockSection() {
    const hidden = C.docs.filter((d) => E.canUnlock(state, d.id));
    if (!hidden.length) return null;
    return h('section', null, h('details', null, h('summary', null, T.parent.unlock),
      h('p', { class: 'help' }, T.parent.unlockHelp),
      h('ul', { class: 'plain' }, hidden.map((d) => h('li', null, btn(d.archiveTitle + ' · ' + (C.sections.find((x) => x.id === d.sections[0]) || {}).label,
        () => pact((s) => E.unlock(s, d.id))))))));
  }

  function answersSection() {
    const rows = [];
    C.playOrder.forEach((sid) => {
      Object.keys(C.puzzles).filter((k) => k === sid).forEach((k) => { const a = answerText(k); if (a) rows.push([sid + ' · ' + sceneById[sid].parentTitle, a]); });
      if (C.parent.answers[sid]) rows.push([sid + ' · ' + sceneById[sid].parentTitle, C.parent.answers[sid]]);
    });
    return h('section', null, h('details', null, h('summary', null, T.parent.answers),
      h('dl', { class: 'answers' }, [].concat(...rows.map((r) => [h('dt', null, r[0]), h('dd', null, r[1])])))));
  }
  function routeSection() {
    return h('section', null, h('details', null, h('summary', null, T.parent.route),
      h('p', { class: 'help' }, T.parent.routeHelp),
      h('ol', { class: 'route' }, C.parent.route.map((r) => h('li', null, h('strong', null, r.venue), r.backup ? ' (' + T.parent.backupVenue + ')' : '', h('br'), r.destination)))));
  }

  function renderParent() {
    const p = h('div', { class: 'parent' });
    p.appendChild(h('header', null, T.parent.title));
    const body = h('div', { class: 'body' });

    const alerts = [];
    if (loadStatus === 'recovered') alerts.push(T.errors.saveDamaged);
    if (loadStatus === 'lost') alerts.push(T.errors.saveLost);
    if (saveError) alerts.push(saveError);
    if (alerts.length) body.appendChild(h('section', { class: 'alert', role: 'alert' }, alerts.map((a) => h('p', { class: 'msg' }, a))));

    if (ui.restoreTarget) {
      const s = sceneById[ui.restoreTarget];
      const n = E.restore(state, s.id);
      body.appendChild(h('section', null,
        h('h2', null, T.parent.restoreToScene + ': ' + sceneLabel(s)),
        h('p', null, T.parent.restoreConfirm),
        h('ul', null, E.visibleDocIds(n).map((id) => h('li', null, docsById[id].archiveTitle))),
        h('div', { class: 'row' },
          btn(T.parent.restoreToScene, () => {
            if (commit(E.restore(state, s.id))) { loadStatus = 'ok'; ui.restoreTarget = null; returnToInvestigator(); } else render();
          }, { class: 'primary', 'data-autofocus': true }),
          btn(T.buttons.close, () => { ui.restoreTarget = null; render(); }))));
    } else if (ui.resetOpen) {
      const inp = h('input', { id: 'reset-word', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', spellcheck: 'false', 'data-autofocus': true, 'aria-label': T.parent.resetConfirm });
      const goBtn = btn(T.parent.reset, () => {
        if (inp.value.trim() !== T.parent.resetWord) return;
        if (commit(E.reset(state))) { loadStatus = 'ok'; ui.resetOpen = false; }
        render();
      }, { class: 'primary', disabled: true });
      inp.addEventListener('input', () => { goBtn.disabled = inp.value.trim() !== T.parent.resetWord; });
      body.appendChild(h('section', null, h('h2', null, T.parent.reset),
        h('label', { for: 'reset-word' }, T.parent.resetConfirm), inp,
        h('div', { class: 'row' }, goBtn, btn(T.buttons.close, () => { ui.resetOpen = false; render(); }))));
    } else {
      if (!state.started) body.appendChild(section(null, btn(T.parent.startCase, startCase, { class: 'primary', 'data-autofocus': true })));
      if (state.started) {
        body.appendChild(nowSection());
        const fin = finaleSection();
        if (fin) body.appendChild(fin);
        body.appendChild(daySection());
        const un = unlockSection();
        if (un) body.appendChild(un);
        body.appendChild(answersSection());
        body.appendChild(routeSection());
      }
      body.appendChild(section(T.parent.offlineCheck, offlineBlock(), h('p', { class: 'msg' }, T.parent.build + ' ' + BUILD)));
      body.appendChild(section(T.parent.persistence, persistBlock()));
      if (!state.started) body.appendChild(daySection());
      body.appendChild(h('section', { class: 'scenes' }, h('h2', null, T.parent.where + ' · ' + T.parent.restoreToScene),
        h('ul', null, C.playOrder.map((sid) => {
          const s = sceneById[sid];
          return h('li', null, btn([sceneLabel(s), h('span', { class: 'landmark' }, s.landmark)], () => { ui.restoreTarget = sid; render(); }));
        }))));
      body.appendChild(section(null, btn(T.parent.reset, () => { ui.resetOpen = true; render(); })));
    }
    p.appendChild(body);
    p.appendChild(h('div', { class: 'returnbar' }, btn(T.parent.returnToInvestigator, returnToInvestigator, { class: 'primary' })));
    root.appendChild(p);
  }

  // ------------------------------------------------------------------ auto-lock, back gesture
  ['pointerdown', 'keydown', 'input', 'touchstart'].forEach((ev) =>
    document.addEventListener(ev, () => { ui.lastActivity = Date.now(); }, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) lockParent(); });
  window.addEventListener('pagehide', lockParent);
  setInterval(() => {
    if ((ui.mode === 'parent' || ui.mode === 'pin') && Date.now() - ui.lastActivity >= IDLE_MS) lockParent();
  }, 5000);

  function handleBack() {
    if (!lock || !lock.setupComplete) return false;
    if (ui.recapOpen) { closeRecap(); return true; }
    if (ui.mode === 'parent' || ui.mode === 'pin') { returnToInvestigator(); return true; }
    if (ui.mode === 'doc') { go(ui.docReturn); return true; }
    if (ui.mode === 'desk') { go(ui.deskReturn); return true; }
    if (ui.mode === 'archive' || ui.mode === 'board' || ui.mode === 'feast') { go('case'); return true; }
    if (state.started && ui.back < trail().length - 1) { back(); return true; }
    return false; // title or standby: let the gesture leave the app
  }
  window.addEventListener('popstate', () => { if (handleBack() && (!history.state || history.state.case001 !== 'top')) history.pushState({ case001: 'top' }, ''); });

  // ------------------------------------------------------------------ start
  // Test hook for the builder's browser tests only. Reads, never writes. No PIN data.
  window.__case001 = { build: BUILD, files: FILES.slice(), get state() { return clone(state); }, get loadStatus() { return loadStatus; }, idleMs: IDLE_MS };

  history.replaceState({ case001: 'base' }, '');
  register().then(() => { if (lock && !lock.setupComplete) runOfflineCheck(false); });
  render();
})();
