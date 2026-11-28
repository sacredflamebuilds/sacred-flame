/* Case 001 · shared document renderer (plan 6.1 step 3, 7.4).
   One template serves the app card, the archive view and the printed page. The renderer only
   restyles the stored text: it never adds, drops or reorders a word. tests/test_design.py checks
   that every document's rendered text equals its stored text.

   Exposes window.Case001Docs. Needs window.CASE001_ART (generated art bundle) for emblems. */
(function () {
  'use strict';
  const ART = () => window.CASE001_ART || {};

  // Template → visual family and emblem. Character colours tint borders and mastheads only (plan 5.2).
  const TEMPLATES = {
    'hestia-letter':       { family: 'hestia',      emblem: 'mark-hestia',           kind: 'letter' },
    'olympus-post-notice': { family: 'iris',        emblem: 'emblem-olympus-post',   kind: 'notice' },
    'olympus-post-record': { family: 'iris',        emblem: 'emblem-olympus-post',   kind: 'record' },
    'witness-statement':   { family: 'iris',        emblem: 'emblem-olympus-post',   kind: 'record' },
    'apollo-letter':       { family: 'apollo',      emblem: 'seal-apollo',           kind: 'letter' },
    'apollo-letter-dark':  { family: 'apollo-dark', emblem: 'seal-apollo-dark',      kind: 'letter' },
    'proclamation':        { family: 'apollo',      emblem: 'seal-apollo',           kind: 'proclamation' },
    'eris-note':           { family: 'eris',        emblem: 'mark-eris',             kind: 'note' },
    'hermes-slip':         { family: 'hermes',      emblem: 'emblem-hermes-express', kind: 'slip' },
    'hermes-receipt':      { family: 'hermes',      emblem: 'emblem-hermes-express', kind: 'record' },
    'hephaestus-form':     { family: 'hephaestus',  emblem: 'mark-hephaestus',       kind: 'record' },
    'catalogue':           { family: 'hephaestus',  emblem: 'mark-hephaestus',       kind: 'record' },
    'commission-record':   { family: 'hephaestus',  emblem: 'mark-hephaestus',       kind: 'record' },
    'bureau-report':       { family: 'bureau',      emblem: 'shield-bureau',         kind: 'record' },
    'inspection-report':   { family: 'bureau',      emblem: 'shield-bureau',         kind: 'record' },
    'journey-log':         { family: 'helios',      emblem: 'mark-cta-wheel',        kind: 'record' },
    'treasury-card':       { family: 'treasury',    emblem: 'mark-treasury',         kind: 'card' },
    'demeter-note':        { family: 'demeter',     emblem: null,                    kind: 'note' },
    'screen-title':        { family: 'bureau',      emblem: 'shield-bureau',         kind: 'screen' }
  };

  // A first line that opens with one of these is the document's masthead.
  const MASTHEADS = ['DIVINE INVESTIGATION BUREAU', 'OLYMPUS POST', 'HERMES EXPRESS', 'HEPHAESTUS & CO.',
    'CELESTIAL TRANSPORT AUTHORITY', 'THE DIVINE TREASURY', 'FROM THE SACRED HEARTH OF OLYMPUS',
    'OFFICIAL PROCLAMATION OF OLYMPUS', 'CONFIDENTIAL · RECOVERED EVIDENCE', 'COUNCIL OF OLYMPUS', 'INCOMING TRANSMISSION'];

  // A block whose first line is exactly one of these is a sign-off.
  const SIGNOFFS = ['Hestia', 'Iris', 'Apollo ☀', 'Apollo', 'Hermes', 'H.', 'ERIS', 'ERIS!!!', 'Helios', 'Dionysus', 'Demeter'];

  // Whole lines drawn as stamps. Wording stays live text and is always the master's own (plan 6.1).
  const STAMPS = {
    'HANDOVER INDEPENDENTLY VERIFIED': 'iris',
    'Statement verified by Iris · Olympus Post': 'iris',
    'Seal intact until authorised release': 'iris',
    'COLLECTED · 7:45 AM': 'workshop',
    'VISITOR ACCESS APPROVED': 'workshop',
    'WORKSHOP TEMPORARILY CLOSED · Due to unnecessary interruptions.': 'workshop',
    '**DELIVERED** (underlined twice)': 'delivered'
  };
  // A block opening with this line is an attached lodgement record (F06).
  const LODGEMENT = 'OLYMPUS POST · OFFICIAL LODGEMENT RECORD';

  // ---------------------------------------------------------------- DOM helpers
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
  // ☀ is drawn as Apollo's sun signature; the glyph stays as hidden text for screen readers (A15).
  function sunHtml() {
    return '<span class="sun-sig">' + (ART()['sun-signature'] || '') + '<span class="sr-only">☀</span></span>';
  }
  function inline(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/☀/g, sunHtml);
  }
  function art(name, cls) {
    const svg = ART()[name];
    if (!svg) return null;
    return h('span', { class: cls || 'emblem', html: svg });
  }

  function stampEl(line) {
    const kind = STAMPS[line];
    if (kind === 'delivered') {
      // D2: double underline, "(underlined twice)" kept as screen-reader text.
      return h('p', { class: 'stamp stamp-delivered', html: '<strong class="dbl">DELIVERED</strong><span class="sr-only"> (underlined twice)</span>' });
    }
    return h('p', { class: 'stamp stamp-' + kind, html: inline(line) });
  }

  // Tiny formatting subset (A15): bold, strikethrough, line break, heading, list, [BUTTON],
  // plus template roles: masthead, sign-off, stamp, key-value rows on records.
  function renderMd(md, opts) {
    opts = opts || {};
    const tpl = TEMPLATES[opts.template] || TEMPLATES['hestia-letter'];
    const box = h('div', { class: 'md' });
    const blocks = md.split(/\n[ \t]*\n/).map((b) => b.split('\n').map((l) => l.replace(/[ \t]+$/, '')));
    let header = null;
    let lodgement = null;

    blocks.forEach((lines, bi) => {
      // Masthead: first line of the first block
      if (bi === 0 && MASTHEADS.some((m) => lines[0].indexOf(m) === 0)) {
        header = h('header', { class: 'masthead' },
          art(tpl.emblem, 'emblem'),
          h('div', { class: 'masthead-words' },
            h('p', { class: 'masthead-line', html: inline(lines[0]) }),
            lines.slice(1).map((l) => /^\[([^\]]+)\]$/.test(l) ? null
              : h('p', { class: 'masthead-sub', html: inline(l).split(' · ').join('<span class="sep"> · </span>') }))));
        if (opts.fileNumber) header.appendChild(h('span', { class: 'file-tab' }, opts.fileNumber));
        box.appendChild(header);
        lines.slice(1).forEach((l) => { const m = l.match(/^\[([^\]]+)\]$/); if (m) box.appendChild(button(m[1], opts)); });
        return;
      }
      if (lines.length === 1 && /^#{1,3} /.test(lines[0])) {
        const lvl = lines[0].match(/^#+/)[0].length === 1 ? 'h2' : 'h3';
        box.appendChild(h(lvl, { class: 'doc-title', html: inline(lines[0].replace(/^#+ /, '')) }));
        return;
      }
      if (lines.every((l) => /^- /.test(l))) {
        box.appendChild(h('ul', null, lines.map((l) => h('li', { html: inline(l.slice(2)) }))));
        return;
      }
      if (lodgement) {
        // Every block after the lodgement heading belongs to the attached record.
        lines.forEach((l) => lodgement.appendChild(STAMPS[l] ? stampEl(l)
          : h('p', { class: SIGNOFFS.indexOf(l) >= 0 ? 'signature small' : 'line', html: inline(l) })));
        return;
      }
      if (lines[0] === LODGEMENT) {
        lodgement = h('section', { class: 'lodgement' },
          h('div', { class: 'lodgement-head' }, art('emblem-olympus-post', 'emblem small'), h('p', { class: 'masthead-line', html: inline(lines[0]) })));
        lines.slice(1).forEach((l) => lodgement.appendChild(STAMPS[l] ? stampEl(l) : h('p', { class: 'line', html: inline(l) })));
        box.appendChild(lodgement);
        return;
      }
      if (bi > 0 && SIGNOFFS.indexOf(lines[0]) >= 0) {
        const sig = h('div', { class: 'signoff' }, h('p', { class: 'signature', html: inline(lines[0]) }));
        lines.slice(1).forEach((l) => sig.appendChild(STAMPS[l] ? stampEl(l) : h('p', { class: 'sig-title', html: inline(l) })));
        box.appendChild(sig);
        return;
      }
      const kvBlock = tpl.kind === 'record' && lines.length > 1 && lines.every((l) => /^[A-Z][A-Za-z' ]{1,40}: \S/.test(l));
      if (kvBlock) {
        box.appendChild(h('div', { class: 'kv-block' }, lines.map((l) => {
          const i = l.indexOf(': ');
          return h('p', { class: 'kv' }, h('span', { class: 'k', html: inline(l.slice(0, i + 1)) }), ' ', h('span', { class: 'v', html: inline(l.slice(i + 2)) }));
        })));
        return;
      }
      let para = [];
      const flush = () => { if (para.length) { box.appendChild(h('p', { html: para.map(inline).join('<br>') })); para = []; } };
      lines.forEach((l) => {
        const m = l.match(/^\[([^\]]+)\]$/);
        if (m) { flush(); box.appendChild(button(m[1], opts)); }
        else if (STAMPS[l]) { flush(); box.appendChild(stampEl(l)); }
        else para.push(l);
      });
      flush();
    });
    if (!header && tpl.emblem && tpl.kind !== 'screen') {
      // No masthead line in the text: the emblem alone identifies the sender (plan 5.2).
      const hd = h('header', { class: 'masthead masthead-bare' }, art(tpl.emblem, 'emblem'));
      if (opts.fileNumber) hd.appendChild(h('span', { class: 'file-tab' }, opts.fileNumber));
      box.insertBefore(hd, box.firstChild);
    }
    return box;
  }

  function button(label, opts) {
    if (opts.print) return h('p', { class: 'print-button' }, label);
    return h('button', { class: 'primary inline-action', type: 'button', on: { click: opts.onButton || function () {} } }, label);
  }

  // ---------------------------------------------------------------- illustrations
  function illustration(doc, labels) {
    const key = doc.illustration;
    if (!key) return null;
    // A raster illustration (supplied artwork) gets its labels as a live-text SVG layer on top.
    const raster = ART()['raster-' + key];
    const svg = ART()['illus-' + key];
    if (!svg && !raster) return null;
    const fig = h('figure', { class: 'illus illus-' + key + (raster ? ' is-raster' : ''), role: 'img', 'aria-label': (labels && labels[key]) || '' });
    if (raster) {
      const r = JSON.parse(raster);
      fig.appendChild(h('img', { src: r.src, width: r.w, height: r.h, alt: '', decoding: 'async' }));
      if (ART()[r.overlay]) fig.appendChild(h('span', { class: 'overlay-wrap', html: ART()[r.overlay] }));
    } else fig.innerHTML = svg;
    (doc.illustrationLabels || []).forEach((lab, i) => {
      const slot = fig.querySelector('[data-slot="label-' + i + '"]');
      if (slot) slot.textContent = typeof lab === 'string' ? lab : lab.text;
    });
    return fig;
  }

  // Where an illustration sits: after this many top-level blocks (masthead included). Default: end.
  const ILLUS_AFTER = { 'crime-scene': 3, 'lanterns-catalogue': 1, 'lantern-inspection': 1 };

  // Decorative pictures (screen only, never print). Session 11 rule: any card may carry a picture,
  // but a picture must never show a clue or give an answer. A god's portrait heads what they write to Leo.
  const PORTRAIT_TEMPLATES = ['hestia-letter', 'eris-note', 'hermes-slip', 'apollo-letter', 'apollo-letter-dark',
    'hephaestus-form', 'olympus-post-notice', 'demeter-note'];
  // Scene pictures by document. at: 'top' (first thing in the document) or 'greeting' (after the first two blocks).
  const SCENE_PICTURES = {
    'case-rules': { key: 'picture-hearth-doors', at: 'top' },
    'hestia-strawberries': { key: 'picture-strawberries' },
    'iris-e01': { key: 'picture-envelopes' },
    'hestia-morning-tea': { key: 'picture-morning-tea' },
    'hephaestus-permit': { key: 'picture-visitor-permit' },
    'iris-e02': { key: 'picture-envelopes' },
    'iris-e03': { key: 'picture-envelopes' },
    'treasury-card': { key: 'picture-cheese' },
    'iris-postal': { key: 'picture-olympus-post' },
    'hestia-provisions': { key: 'picture-provisions' },
    'hestia-destination': { key: 'picture-garden-path' },
    'hestia-feast': { key: 'picture-feast' },
    'iris-e04': { key: 'picture-envelopes' },
    'iris-final': { key: 'picture-envelopes' },
    'hestia-farewell': { key: 'bg-olympus' }
  };
  // The F01 crime scene picture (same picture and A/B/C labels) under every Apollo letter to Leo. All four,
  // so the picture never marks which letters hold a slip (master I.7, III.6; session 12).
  const CRIME_SCENE_UNDER = ['apollo-letter-1', 'apollo-letter-2', 'apollo-letter-3', 'apollo-letter-4'];
  function pictureImg(key, cls) {
    const raw = ART()[key];
    if (!raw) return null;
    const r = JSON.parse(raw);
    return h('img', { class: cls || null, src: r.src, width: r.w, height: r.h, alt: '', decoding: 'async' });
  }
  function portraitRow(doc, names) {
    if (PORTRAIT_TEMPLATES.indexOf(doc.template) < 0 || !names || !names[doc.speaker]) return null;
    const img = pictureImg('portrait-' + doc.speaker);
    if (!img) return null;
    return h('div', { class: 'portrait-row' }, h('span', { class: 'portrait', 'aria-hidden': 'true' }, img),
      h('span', { class: 'portrait-name' }, names[doc.speaker]));
  }

  const EXTRA_FIGURES = { 'f01-report': [{ key: 'f01-clocks', after: 2 }] };

  // Seal beside the line that names it (commission record) without adding any words.
  function placeSeal(box, doc) {
    if (!doc.seal || doc.illustration) return;
    const target = Array.from(box.querySelectorAll('p')).find((p) => /registered seal/i.test(p.textContent));
    const seal = art(doc.seal, 'seal-figure');
    if (target && seal) target.parentNode.insertBefore(seal, target.nextSibling);
  }

  function renderDocument(doc, opts) {
    opts = opts || {};
    const tpl = TEMPLATES[doc.template] || TEMPLATES['hestia-letter'];
    const showFile = doc.fileNumber && !(doc.id === 'statement-apollo' && opts.context !== 'f02');
    const article = h('article', {
      class: 'doc tpl-' + doc.template + ' fam-' + tpl.family + ' kind-' + tpl.kind + (opts.print ? ' is-print' : ''),
      'data-doc': doc.id
    });
    if (doc.essential === false && opts.optionalLabel) article.appendChild(h('span', { class: 'optional-tag' }, opts.optionalLabel));
    const pr = opts.print ? null : portraitRow(doc, opts.portraitNames);
    if (pr) article.appendChild(pr);
    const md = (opts.mdOverride !== undefined) ? opts.mdOverride : doc.md;
    const box = renderMd(md, { template: doc.template, fileNumber: showFile ? doc.fileNumber : null, onButton: opts.onButton, print: opts.print });
    const fig = illustration(doc, opts.artLabels);
    if (fig) {
      const n = ILLUS_AFTER[doc.illustration];
      const ref = (n !== undefined) ? box.children[n] : null;
      box.insertBefore(fig, ref || null);
    }
    // Extra figures that show what the text already says (no new facts): F01's two times as clocks.
    (EXTRA_FIGURES[doc.id] || []).forEach((x) => {
      const svg = ART()['illus-' + x.key];
      if (!svg) return;
      const ef = h('figure', { class: 'illus illus-' + x.key, role: 'img', 'aria-label': (opts.artLabels && opts.artLabels[x.key]) || '' });
      ef.innerHTML = svg;
      box.insertBefore(ef, box.children[x.after] || null);
    });
    placeSeal(box, doc);
    const spec = (opts.print || opts.noPicture) ? null : SCENE_PICTURES[doc.id];
    const sp = spec ? pictureImg(spec.key) : null;
    if (sp) box.insertBefore(h('figure', { class: 'scene-picture', 'aria-hidden': 'true' }, sp), box.children[spec.at === 'top' ? 0 : 2] || null);
    if (!opts.print && CRIME_SCENE_UNDER.indexOf(doc.id) >= 0) {
      const cs = illustration({ illustration: 'crime-scene' }, opts.artLabels);
      if (cs) { cs.classList.add('under-letter'); box.appendChild(cs); }
    }
    article.appendChild(box);
    if (opts.sceneId && opts.print) article.appendChild(h('footer', { class: 'scene-id' }, opts.sceneId));
    return article;
  }

  // ---------------------------------------------------------------- timeline (IV.4), drawn from data
  function minutes(t) { const p = t.split(':'); return (+p[0]) * 60 + (+p[1]); }
  function timelineSvg(tl, ariaLabel) {
    // Portrait-first: a 400-unit-wide drawing shows at roughly full size on the phone.
    const W = 400, x0 = 26, x1 = 374, y = 74;
    const a = minutes(tl.from), b = minutes(tl.to);
    const X = (t) => x0 + (x1 - x0) * (minutes(t) - a) / (b - a);
    const lab = (o) => esc(typeof o === 'string' ? o : (o && o.text) || '');
    const T = (x, yy, txt, size, weight, anchor) => '<text x="' + x + '" y="' + yy + '" text-anchor="' + (anchor || 'middle') +
      '" class="label" font-size="' + size + '" font-weight="' + (weight || 400) + '" fill="#1f1a14">' + txt + '</text>';
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' 196" class="art timeline">';
    // claimed interval: hatched band, so it never depends on colour
    s += '<rect x="' + x0 + '" y="' + (y - 16) + '" width="' + (x1 - x0) + '" height="32" fill="#f3e6c8" stroke="#6b5a2e" stroke-width="2"/>';
    for (let hx = x0 + 4; hx < x1 - 8; hx += 13) s += '<path d="M' + hx + ' ' + (y + 16) + ' L' + (hx + 10) + ' ' + (y - 16) + '" stroke="#c9b27c" stroke-width="2"/>';
    s += T((x0 + x1) / 2, y - 28, lab(tl.labels.interval), 20, 700);
    tl.ticks.forEach((t) => {
      const x = X(t);
      s += '<path d="M' + x + ' ' + (y + 16) + ' L' + x + ' ' + (y + 28) + '" stroke="#1f1a14" stroke-width="2"/>';
      s += T(x, y + 48, esc(t), 17, 400, t === tl.from ? 'start' : (t === tl.to ? 'end' : 'middle'));
    });
    const mx = X(tl.mark);
    s += '<path d="M' + mx + ' ' + (y - 22) + ' L' + mx + ' ' + (y + 70) + '" stroke="#1f1a14" stroke-width="3"/>';
    s += '<path d="M' + mx + ' ' + (y - 10) + ' L' + (mx + 10) + ' ' + y + ' L' + mx + ' ' + (y + 10) + ' L' + (mx - 10) + ' ' + y + ' Z" fill="#1f1a14"/>';
    s += T(W - 4, y + 94, esc(tl.mark), 20, 700, 'end');
    s += T(W - 4, y + 118, lab(tl.labels.mark), 18, 700, 'end');
    s += '</svg>';
    const fig = h('figure', { class: 'illus illus-timeline', role: 'img', 'aria-label': ariaLabel || '' });
    fig.innerHTML = s;
    return fig;
  }

  // ---------------------------------------------------------------- fictional Olympus map (IV.8)
  // Geography follows the option wording: the pavilion is west, the hearth chamber north.
  // Every location gets the same size and treatment, so the map never points at an answer.
  // Portrait-first (400 wide) so labels show at about 17 px on the phone.
  const MAP_POS = { hearth: [200, 92], pavilion: [100, 262], workshop: [300, 262], 'feast-hall': [200, 556], square: [200, 448] };
  function wrapWords(t, max) {
    const out = []; let cur = '';
    t.split(' ').forEach((w) => { if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); });
    if (cur) out.push(cur);
    return out;
  }
  function mapSvg(options, landmarks, ariaLabel) {
    const text = (o) => (typeof o.text === 'string' ? o.text : '');
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 730" class="art map">';
    s += '<path d="M24 60 C40 14 140 10 200 24 C260 8 360 14 378 62 C398 140 394 590 378 668 C362 720 260 722 200 710 C140 724 36 718 22 668 C6 590 8 140 24 60 Z" fill="#f4ecdb" stroke="#9c8a63" stroke-width="3"/>';
    const c = MAP_POS.square;
    ['hearth', 'pavilion', 'workshop', 'feast-hall'].forEach((id) => {
      const p = MAP_POS[id];
      s += '<path d="M' + c[0] + ' ' + c[1] + ' L' + p[0] + ' ' + p[1] + '" stroke="#cdbb94" stroke-width="12" stroke-linecap="round"/>';
    });
    // public square: a label only, not selectable
    s += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="22" fill="#e9dcc0" stroke="#9c8a63" stroke-width="2"/>';
    (landmarks || []).forEach((l) => {
      s += '<text x="' + c[0] + '" y="' + (c[1] + 46) + '" text-anchor="middle" class="label" font-size="17" fill="#4a4136">' + esc(text(l)) + '</text>';
    });
    // One box size for every location, whatever its label length (equal treatment).
    const parts = options.map((o) => { const t = text(o), k = t.indexOf(' (');
      return { name: k > 0 ? t.slice(0, k) : t, extra: k > 0 ? t.slice(k + 1) : '' }; });
    const maxLines = Math.max.apply(null, parts.map((q) => wrapWords(q.name, 15).length));
    const anyExtra = parts.some((q) => q.extra);
    const bw = 164, bh = 96 + 22 * (maxLines - 1) + (anyExtra ? 22 : 0);
    options.forEach((o) => {
      const p = MAP_POS[o.id];
      if (!p) return;
      const [x, y] = p;
      const t = text(o), k = t.indexOf(' (');
      const name = k > 0 ? t.slice(0, k) : t, extra = k > 0 ? t.slice(k + 1) : '';
      const lines = wrapWords(name, 15);
      s += '<g class="map-loc" data-option="' + esc(o.id) + '">';
      s += '<rect class="tap" x="' + (x - bw / 2) + '" y="' + (y - 50) + '" width="' + bw + '" height="' + bh + '" rx="12" fill="#fbf3e6" stroke="#6b5a2e" stroke-width="2"/>';
      // a small temple front: the same building for every location
      s += '<path d="M' + (x - 22) + ' ' + (y - 18) + ' L' + x + ' ' + (y - 36) + ' L' + (x + 22) + ' ' + (y - 18) + ' Z" fill="#d7bb81" stroke="#6b5a2e" stroke-width="2"/>';
      s += '<rect x="' + (x - 20) + '" y="' + (y - 18) + '" width="40" height="20" fill="#fbf3e6" stroke="#6b5a2e" stroke-width="2"/>';
      for (let cc = -12; cc <= 12; cc += 12) s += '<path d="M' + (x + cc) + ' ' + (y - 16) + ' L' + (x + cc) + ' ' + y + '" stroke="#6b5a2e" stroke-width="2"/>';
      lines.forEach((ln, i) => {
        s += '<text x="' + x + '" y="' + (y + 24 + i * 22) + '" text-anchor="middle" class="label" font-size="19" font-weight="700" fill="#1f1a14">' + esc(ln) + '</text>';
      });
      if (extra) s += '<text x="' + x + '" y="' + (y + 24 + lines.length * 22) + '" text-anchor="middle" class="label" font-size="16" fill="#1f1a14">' + esc(extra) + '</text>';
      s += '</g>';
    });
    s += '<path d="M362 44 L370 68 L362 62 L354 68 Z" fill="#1f1a14"/><text x="362" y="38" text-anchor="middle" class="label" font-size="18" font-weight="700" fill="#1f1a14">N</text>';
    s += '</svg>';
    const fig = h('figure', { class: 'illus illus-map', role: 'img', 'aria-label': ariaLabel || '' });
    fig.innerHTML = s;
    return fig;
  }

  window.Case001Docs = { TEMPLATES, renderMd, renderDocument, timelineSvg, mapSvg, h, pictureImg, SCENE_PICTURES, CRIME_SCENE_UNDER };
})();
