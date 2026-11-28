'use strict';
// Case 001 · M1 offline skeleton.
// Setup and standby, saved progress with a last-good copy, PIN and recovery code,
// parent controls shell with Return to investigator and auto-lock, offline check,
// and the first three scenes in play order. Wording comes from content.js only.
(function () {
  const BUILD = "M1-69e7769";
  const FILES = ["index.html", "styles.css", "app.js", "content.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];
  const CACHE = 'case001-' + BUILD;
  const C = window.CASE_CONTENT;
  const T = C.interface;
  const SCHEMA = 1;
  const KEY = {
    progress: 'case001.progress',
    good: 'case001.progress.lastgood',
    damaged: 'case001.progress.damaged',
    lock: 'case001.lock'
  };
  const IDLE_MS = 120000;
  const SETTLE_MS = 400; // a tap on a card shown less than this long ago is the tail of a double tap
  const root = document.getElementById('root');

  // ------------------------------------------------------------------ content index
  const docsById = {};
  C.docs.forEach((d) => { docsById[d.id] = d; });
  const sceneById = {};
  C.scenes.forEach((s) => { sceneById[s.id] = s; });
  const seq = [];
  C.playOrder.forEach((sid) => {
    sceneById[sid].cards.forEach((card, i) => seq.push({ sceneId: sid, cardIndex: i, card }));
  });
  const seqIndexOf = (pos) => (pos ? seq.findIndex((x) => x.sceneId === pos.sceneId && x.cardIndex === pos.cardIndex) : -1);
  const posOf = (i) => ({ sceneId: seq[i].sceneId, cardIndex: seq[i].cardIndex });

  function releasesAt(i) {
    const x = seq[i];
    const out = [];
    C.docs.forEach((d) => {
      ((d.release && d.release.anyOf) || []).forEach((ev) => {
        if (ev.event === 'card-reached' && ev.card === x.card.id) out.push(d.id);
        if (ev.event === 'scene-entered' && ev.scene === x.sceneId && x.cardIndex === 0) out.push(d.id);
      });
    });
    return out;
  }
  function releasesUpTo(i) {
    const s = new Set();
    for (let j = 0; j <= i; j++) releasesAt(j).forEach((id) => s.add(id));
    return Array.from(s);
  }
  const fmt = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));

  // ------------------------------------------------------------------ storage
  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); return true; } catch (e) { return false; } }
  };

  function freshState(prefs) {
    return {
      schemaVersion: SCHEMA, appVersion: BUILD, started: false,
      position: null, visitedCardIds: [],
      releasedItemIds: [], manualUnlockIds: [],
      envelopeReadMode: {}, suspectStatuses: {}, suspectNotes: {},
      puzzleStates: {}, flaggedApolloMessageIds: [], evidenceNotes: {},
      deskStatus: 'available', inventory: {}, cheeseNames: [],
      searchAuthorised: false,
      finale: { stage: null, promptsOffered: [], branchesUsed: [], resolved: false, restored: false },
      optionalSkipped: [], shortOnTime: false,
      preferences: prefs || { picnicOverride: false, textSize: 'medium' },
      persistGranted: null, saveSeq: 0
    };
  }
  function validState(s) {
    return !!s && typeof s === 'object' && s.schemaVersion === SCHEMA &&
      typeof s.started === 'boolean' &&
      Array.isArray(s.releasedItemIds) && Array.isArray(s.manualUnlockIds) && Array.isArray(s.visitedCardIds) &&
      !!s.preferences && typeof s.preferences === 'object' &&
      (s.position === null || (typeof s.position === 'object' && typeof s.position.sceneId === 'string' && Number.isInteger(s.position.cardIndex))) &&
      (!s.started || seqIndexOf(s.position) >= 0);
  }
  // null = nothing stored, undefined = stored but unreadable
  function parseState(raw) {
    if (raw === null) return null;
    try { const s = JSON.parse(raw); if (validState(s)) return s; } catch (e) { /* unreadable */ }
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
    if (rawP === null && rawG === null) return { state: freshState(), status: 'ok' };
    return { state: freshState(), status: 'lost' };
  }

  const loaded = loadProgress();
  let state = loaded.state;
  let loadStatus = loaded.status; // ok | recovered | lost
  let saveError = null;
  if (loadStatus === 'recovered') { store.set(KEY.progress, JSON.stringify(state)); }

  const clone = (o) => JSON.parse(JSON.stringify(o));

  // One save holds the whole step: release, puzzle result or choice, plus the move (A22).
  function commit(next) {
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
  const isPin = (s) => /^\d{4}$/.test(s);

  // ------------------------------------------------------------------ UI state (memory only)
  const ui = {
    mode: 'case',        // case | archive | doc | pin | parent
    back: 0,             // how far Back has stepped from the current card (rereading only)
    docId: null,
    pinStage: 'pin',     // pin | recovery | newpin | newpin2
    pinMsg: '',
    newPin: '',
    setupStep: lock && !lock.setupComplete ? 'offline' : 'pin',
    setupPin: '', setupCode: '', setupMsg: '',
    offline: { status: 'idle', missing: FILES.length },
    persist: null,
    restoreTarget: null,
    resetOpen: false,
    shownAt: 0,
    lastActivity: Date.now()
  };

  // ------------------------------------------------------------------ DOM helpers
  function h(tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'on') { for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]); }
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (let i = 2; i < arguments.length; i++) {
      const c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach((x) => { if (x) el.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
    }
    return el;
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/~~(.+?)~~/g, '<s>$1</s>');

  // Tiny formatting subset (A15): bold, strikethrough, line break, heading, list, [BUTTON].
  function renderMd(md, onButton) {
    const box = h('div', { class: 'md' });
    md.split(/\n[ \t]*\n/).forEach((block) => {
      const lines = block.split('\n').map((l) => l.replace(/[ \t]+$/, ''));
      if (lines.length === 1 && /^#{1,3} /.test(lines[0])) {
        const lvl = lines[0].match(/^#+/)[0].length === 1 ? 'h2' : 'h3';
        box.appendChild(h(lvl, { html: inline(lines[0].replace(/^#+ /, '')) }));
        return;
      }
      if (lines.every((l) => /^- /.test(l))) {
        box.appendChild(h('ul', null, lines.map((l) => h('li', { html: inline(l.slice(2)) }))));
        return;
      }
      let para = [];
      const flush = () => { if (para.length) { box.appendChild(h('p', { html: para.map(inline).join('<br>') })); para = []; } };
      lines.forEach((l) => {
        const m = l.match(/^\[([^\]]+)\]$/);
        if (m) {
          flush();
          box.appendChild(h('button', { class: 'primary inline-action', type: 'button', on: { click: onButton } }, m[1]));
        } else para.push(l);
      });
      flush();
    });
    return box;
  }

  const LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z"/></svg>';

  function topbar(showProgress) {
    let prog = null;
    if (showProgress && state.started) {
      const ch = sceneById[seq[seqIndexOf(state.position)].sceneId].chapter;
      prog = h('span', { class: 'progress' }, T.progress.chapter + ' ' + ch + ' ' + T.progress.of + ' ' + C.chapters[C.chapters.length - 1]);
    }
    return h('header', { class: 'topbar' },
      h('span', { class: 'brand' }, T.appName),
      prog,
      h('button', { class: 'lockbtn', type: 'button', 'aria-label': T.parent.title, html: LOCK_ICON, on: { click: openPin } }));
  }

  function tabs(active) {
    const tab = (id, label) => h('button', {
      type: 'button', 'aria-current': active === id ? 'page' : null,
      on: { click: () => { ui.mode = id; ui.docId = null; render(); } }
    }, label);
    return h('nav', { class: 'tabs', 'aria-label': T.appName }, tab('case', T.nav.case), tab('archive', T.nav.archive));
  }

  // ------------------------------------------------------------------ render
  let lastScreenKey = '';
  function render() {
    document.documentElement.className = 'size-' + ((state.preferences && state.preferences.textSize) || 'medium');
    root.textContent = '';
    let key;
    if (!lock || !lock.setupComplete) { renderSetup(); key = 'setup-' + ui.setupStep; }
    else if (ui.mode === 'pin') { renderPin(); key = 'pin-' + ui.pinStage; }
    else if (ui.mode === 'parent') { renderParent(); key = 'parent'; }
    else if (!state.started) { renderStandby(); key = 'standby'; }
    else if (ui.mode === 'archive') { renderArchive(); key = 'archive'; }
    else if (ui.mode === 'doc') { renderDoc(); key = 'doc-' + ui.docId; }
    else { ui.mode = 'case'; key = renderCase(); }
    if (key !== lastScreenKey) {
      lastScreenKey = key;
      ui.shownAt = Date.now();
      const f = root.querySelector('[data-autofocus]') || root.querySelector('main');
      if (f) f.focus({ preventScroll: false });
      window.scrollTo(0, 0);
    }
    if (!history.state || history.state.case001 !== 'top') history.pushState({ case001: 'top' }, '');
  }

  function renderStandby() {
    root.appendChild(topbar(false));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' },
      h('div', { class: 'centre' }, h('h1', null, T.standby.title), h('p', null, T.standby.sub))));
  }

  function currentIndex() { return seqIndexOf(state.position); }

  function renderCase() {
    const i = currentIndex();
    if (ui.back > i) ui.back = i;
    const v = i - ui.back;
    const x = seq[v];
    const card = x.card;
    const md = card.screen ? C.screens[card.screen] : docsById[card.doc].md;
    const renderedId = card.id;
    const doc = h('article', { class: 'doc', 'aria-label': x.sceneId },
      card.essential === false ? h('span', { class: 'optional-tag' }, T.labels.optional) : null,
      renderMd(md, () => next(renderedId)));
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, doc,
      saveError ? h('p', { class: 'msg bad', role: 'alert' }, saveError) : null));
    const atEnd = v === seq.length - 1;
    const nav = h('div', { class: 'cardnav' },
      h('button', { type: 'button', disabled: v === 0, on: { click: back } }, T.buttons.back),
      h('span', { class: 'spacer' }),
      (card.buttonFrom || atEnd) ? null : h('button', { class: 'primary', type: 'button', on: { click: () => next(renderedId) } }, T.buttons.next));
    root.appendChild(nav);
    root.appendChild(tabs('case'));
    return 'case-' + renderedId;
  }

  function back() {
    if (currentIndex() - ui.back > 0) { ui.back++; render(); }
  }

  function next(renderedId) {
    if (Date.now() - ui.shownAt < SETTLE_MS) return; // second tap of a double tap lands on the new card: ignore
    const i = currentIndex();
    if (ui.back > 0) {
      if (seq[i - ui.back].card.id !== renderedId) return;
      ui.back--; render(); return;
    }
    if (seq[i].card.id !== renderedId || i + 1 >= seq.length) return;
    const n = clone(state);
    n.position = posOf(i + 1);
    releasesAt(i + 1).forEach((id) => { if (n.releasedItemIds.indexOf(id) < 0) n.releasedItemIds.push(id); });
    const cid = seq[i + 1].card.id;
    if (n.visitedCardIds.indexOf(cid) < 0) n.visitedCardIds.push(cid);
    commit(n);
    render();
  }

  function visibleDocIds(s) {
    const set = new Set(s.releasedItemIds.concat(s.manualUnlockIds));
    return C.docs.filter((d) => set.has(d.id)).map((d) => d.id);
  }

  function renderArchive() {
    const visible = visibleDocIds(state);
    const box = h('div', { class: 'archive' });
    C.sections.forEach((sec) => {
      const items = visible.filter((id) => (docsById[id].sections || []).indexOf(sec.id) >= 0);
      if (!items.length) return; // locked items are not shown at all (A4)
      box.appendChild(h('h2', null, sec.label));
      box.appendChild(h('ul', null, items.map((id) => h('li', null,
        h('button', { type: 'button', on: { click: () => { ui.mode = 'doc'; ui.docId = id; render(); } } }, docsById[id].archiveTitle)))));
    });
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, box));
    root.appendChild(tabs('archive'));
  }

  function renderDoc() {
    const d = docsById[ui.docId];
    if (!d || visibleDocIds(state).indexOf(d.id) < 0) { ui.mode = 'archive'; return renderArchive(); }
    root.appendChild(topbar(true));
    root.appendChild(h('main', { class: 'main', tabindex: '-1' }, h('article', { class: 'doc' }, renderMd(d.md, () => {}))));
    root.appendChild(h('div', { class: 'cardnav' },
      h('button', { type: 'button', on: { click: () => { ui.mode = 'archive'; render(); } } }, T.buttons.close)));
    root.appendChild(tabs('archive'));
  }

  // ------------------------------------------------------------------ offline check (plan 4.2)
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
      body.appendChild(h('button', { class: 'primary', type: 'button', on: { click: () => { ui.setupStep = 'persist'; refreshPersist().then(render); render(); } } }, T.buttons.next));
    } else if (s === 'persist') {
      body.appendChild(h('div', { class: 'panel' }, persistBlock()));
      body.appendChild(h('button', { class: 'primary', type: 'button', on: { click: () => {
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

  // ------------------------------------------------------------------ parent controls shell (A20, 5.5)
  function openedParent() {
    ui.lastActivity = Date.now();
    ui.restoreTarget = null; ui.resetOpen = false;
    refreshPersist().then(() => { if (ui.mode === 'parent') render(); });
    runOfflineCheck(false);
  }

  function returnToInvestigator() {
    ui.mode = 'case'; ui.back = 0; ui.pinStage = 'pin'; ui.pinMsg = ''; ui.newPin = '';
    ui.restoreTarget = null; ui.resetOpen = false;
    render();
  }
  function lockParent() { if (ui.mode === 'parent' || ui.mode === 'pin') returnToInvestigator(); }

  function startCase() {
    const n = clone(state);
    n.started = true;
    n.position = posOf(0);
    n.releasedItemIds = releasesUpTo(0);
    n.manualUnlockIds = [];
    n.visitedCardIds = [seq[0].card.id];
    if (commit(n)) returnToInvestigator(); else render();
  }

  function restoreState(sceneId) {
    const t = seq.findIndex((x) => x.sceneId === sceneId && x.cardIndex === 0);
    const full = C.fullPlayOrder;
    const at = full.indexOf(sceneId);
    const n = clone(state);
    n.started = true;
    n.position = posOf(t);
    n.releasedItemIds = releasesUpTo(t);
    n.manualUnlockIds = [];
    n.visitedCardIds = seq.slice(0, t + 1).map((x) => x.card.id);
    Object.keys(n.puzzleStates || {}).forEach((sid) => {
      if (full.indexOf(sid) >= at) delete n.puzzleStates[sid];
      else if (n.puzzleStates[sid].status === 'unsolved') n.puzzleStates[sid].status = 'bypassed';
    });
    n.searchAuthorised = at > full.indexOf('IV.8');
    if (at <= full.indexOf('V.5')) n.finale = { stage: null, promptsOffered: [], branchesUsed: [], resolved: false, restored: false };
    return { n, t };
  }

  function sceneLabel(s) { return s.id + ' · ' + s.parentTitle; }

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
      const { n } = restoreState(s.id);
      const titles = visibleDocIds(n).map((id) => docsById[id].archiveTitle);
      body.appendChild(h('section', null,
        h('h2', null, T.parent.restoreToScene + ': ' + sceneLabel(s)),
        h('p', null, T.parent.restoreConfirm),
        h('ul', null, titles.map((tt) => h('li', null, tt))),
        h('div', { class: 'row' },
          h('button', { class: 'primary', type: 'button', 'data-autofocus': true, on: { click: () => {
            const r = restoreState(s.id);
            if (commit(r.n)) { loadStatus = 'ok'; ui.restoreTarget = null; returnToInvestigator(); } else render();
          } } }, T.parent.restoreToScene),
          h('button', { type: 'button', on: { click: () => { ui.restoreTarget = null; render(); } } }, T.buttons.close))));
    } else if (ui.resetOpen) {
      const inp = h('input', { id: 'reset-word', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', spellcheck: 'false', 'data-autofocus': true, 'aria-label': T.parent.resetConfirm });
      const go = h('button', { class: 'primary', type: 'button', disabled: true, on: { click: () => {
        if (inp.value.trim() !== T.parent.resetWord) return;
        if (commit(freshState(clone(state.preferences)))) { loadStatus = 'ok'; ui.resetOpen = false; }
        render();
      } } }, T.parent.reset);
      inp.addEventListener('input', () => { go.disabled = inp.value.trim() !== T.parent.resetWord; });
      body.appendChild(h('section', null,
        h('h2', null, T.parent.reset),
        h('label', { for: 'reset-word' }, T.parent.resetConfirm), inp,
        h('div', { class: 'row' }, go, h('button', { type: 'button', on: { click: () => { ui.resetOpen = false; render(); } } }, T.buttons.close))));
    } else {
      if (!state.started) {
        body.appendChild(h('section', null,
          h('button', { class: 'primary', type: 'button', 'data-autofocus': true, on: { click: startCase } }, T.parent.startCase)));
      }
      body.appendChild(h('section', null, h('h2', null, T.parent.offlineCheck), offlineBlock(),
        h('p', { class: 'msg' }, T.parent.build + ' ' + BUILD)));
      body.appendChild(h('section', null, h('h2', null, T.parent.persistence), persistBlock()));
      const size = (state.preferences && state.preferences.textSize) || 'medium';
      body.appendChild(h('section', null, h('h2', null, T.parent.textSize),
        h('div', { class: 'row' }, ['small', 'medium', 'large'].map((k) => h('button', {
          type: 'button', 'aria-pressed': size === k ? 'true' : 'false',
          on: { click: () => { const n = clone(state); n.preferences.textSize = k; commit(n); render(); } }
        }, T.parent[k])))));
      body.appendChild(h('section', { class: 'scenes' }, h('h2', null, T.parent.restoreToScene),
        h('ul', null, C.playOrder.map((sid) => {
          const s = sceneById[sid];
          return h('li', null, h('button', { type: 'button', on: { click: () => { ui.restoreTarget = sid; render(); } } },
            sceneLabel(s), h('span', { class: 'landmark' }, s.landmark)));
        }))));
      body.appendChild(h('section', null,
        h('button', { type: 'button', on: { click: () => { ui.resetOpen = true; render(); } } }, T.parent.reset)));
    }
    p.appendChild(body);
    p.appendChild(h('div', { class: 'returnbar' },
      h('button', { class: 'primary', type: 'button', on: { click: returnToInvestigator } }, T.parent.returnToInvestigator)));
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
    if (ui.mode === 'parent' || ui.mode === 'pin') { returnToInvestigator(); return true; }
    if (ui.mode === 'doc') { ui.mode = 'archive'; render(); return true; }
    if (ui.mode === 'archive') { ui.mode = 'case'; render(); return true; }
    if (state.started && currentIndex() - ui.back > 0) { back(); return true; }
    return false; // title or standby: let the gesture leave the app
  }
  window.addEventListener('popstate', () => { if (handleBack() && (!history.state || history.state.case001 !== 'top')) history.pushState({ case001: 'top' }, ''); });

  // ------------------------------------------------------------------ start
  // Test hook for the builder's browser tests only. Reads, never writes.
  window.__case001 = { build: BUILD, files: FILES.slice(), get state() { return clone(state); }, get loadStatus() { return loadStatus; }, idleMs: IDLE_MS };

  history.replaceState({ case001: 'base' }, '');
  register().then(() => { if (lock && !lock.setupComplete) runOfflineCheck(false); });
  render();
})();
