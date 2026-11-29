/* Case 001 · game engine (plan 3, 3.1, 3.2, 4.3, 7.3).
   Pure rules, no screen and no storage. Every operation takes a saved state and returns a new one
   (or null when the move isn't allowed), so the app saves each step whole (A22) and the tests can
   walk every path without a browser. Runs in the page (window.Case001Engine) and in Node (tests). */
(function (root) {
  'use strict';
  const SCHEMA = 2;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const GATED = { text: true, choice: true, 'yes-no': true, map: true }; // Next waits for these (A5, A7)
  const RESOLVED = { solved: true, bypassed: true };
  const TRAIL_MAX = 400;

  function create(C) {
    // ---------------------------------------------------------------- indexes
    const docsById = {};
    C.docs.forEach((d) => { docsById[d.id] = d; });
    const sceneById = {};
    C.scenes.forEach((s) => { sceneById[s.id] = s; });
    const cardById = {};
    const sceneOfCard = {};
    C.scenes.forEach((s) => s.cards.forEach((c) => { cardById[c.id] = c; sceneOfCard[c.id] = s.id; }));
    const F = C.finale;
    F.prompts.forEach((c) => { cardById[c.id] = c; sceneOfCard[c.id] = 'V.6'; });
    Object.keys(F.cards).forEach((id) => { cardById[id] = F.cards[id]; sceneOfCard[id] = 'V.6'; });
    const promptCardId = (key) => { const p = F.prompts.find((x) => x.promptKey === key); return p ? p.id : null; };

    // The linear part runs I.2 to the Council screen (V.5). V.6 to V.8 follow the finale stages (plan 3.2).
    const linearEnd = C.playOrder.indexOf('V.5');
    const seq = [];
    C.playOrder.slice(0, linearEnd + 1).forEach((sid) => sceneById[sid].cards.forEach((card, i) => seq.push({ sceneId: sid, cardIndex: i, card })));
    const seqIndexOfCard = {};
    const firstIndexOfScene = {};
    seq.forEach((x, i) => {
      seqIndexOfCard[x.card.id] = i;
      if (!(x.sceneId in firstIndexOfScene)) firstIndexOfScene[x.sceneId] = i;
    });
    const COUNCIL = seq[seq.length - 1].card.id;
    const posOf = (i) => ({ sceneId: seq[i].sceneId, cardIndex: seq[i].cardIndex });
    const seqIndex = (s) => (s && s.position ? seq.findIndex((x) => x.sceneId === s.position.sceneId && x.cardIndex === s.position.cardIndex) : -1);

    const rel = { card: {}, scene: {}, envelope: {}, puzzle: {}, trigger: {} };
    const KEYS = { 'card-reached': ['card', 'card'], 'scene-entered': ['scene', 'scene'], 'envelope-released': ['envelope', 'envelope'],
      'puzzle-resolved': ['puzzle', 'puzzle'], 'parent-trigger': ['trigger', 'control'] };
    C.docs.forEach((d) => ((d.release && d.release.anyOf) || []).forEach((ev) => {
      const k = KEYS[ev.event];
      if (!k) return;
      (rel[k[0]][ev[k[1]]] = rel[k[0]][ev[k[1]]] || []).push(d.id);
    }));
    const firstOfScene = (id) => { const s = sceneById[sceneOfCard[id]]; return !!s && s.cards[0].id === id; };
    const arrivalReleases = (id) => (rel.card[id] || []).concat(firstOfScene(id) ? (rel.scene[sceneOfCard[id]] || []) : []);
    const deskLetters = (() => { const c = seq.find((x) => x.card.type === 'evidence-desk'); return c ? c.card.letters.slice() : []; })();
    const deskFrom = firstIndexOfScene['IV.8'];
    // Documents released only after the hearing (confession, recovery branches, and from v1.7 the break card, restoration,
    // feast, congratulations and farewell) are never unlockable by hand (A9): each of them names the thief.
    const FINALE_DOCS = C.docs.filter((d) => (d.release.anyOf || []).length && d.release.anyOf.every((e) => e.event === 'card-reached' && !(e.card in seqIndexOfCard))).map((d) => d.id);
    // Master v1.7: official records are paper only. They never ship, except Iris's verification on the IV.4 card (Session 20).
    const isPaper = (id) => !!(docsById[id] && docsById[id].paperOnly);
    // Where an event happened, for Restore to scene: the linear index, or past the end once the hearing has begun.
    const atIndex = (s) => (s.finale.stage ? seq.length : seqIndex(s));   // the desk opens from the archive any time after IV.6 (A21)
    const boardFrom = seqIndexOfCard['I.5-c5'];
    const feastFrom = seqIndexOfCard['I.8-c1'];

    // ---------------------------------------------------------------- state
    const freshFinale = () => ({ stage: null, cardIndex: 0, promptKey: null, promptsOffered: [], branchesUsed: [], resolved: false, restored: false, certificateCued: false });
    function fresh(prefs) {
      return {
        schemaVersion: SCHEMA, appVersion: '', started: false,
        position: null, trail: [], visitedCardIds: [],
        releasedItemIds: [], manualUnlockIds: [],
        envelopeReadMode: {}, suspectStatuses: {}, suspectNotes: {}, caseNotes: {},
        puzzleStates: {}, flaggedApolloMessageIds: [], evidenceNotes: {},
        deskStatus: 'available', inventory: {}, cheeseNames: {},
        searchAuthorised: false, finale: freshFinale(), insert: null, myNotes: '',
        manualUnlockAt: {}, triggersUsed: {},
        optionalSkipped: [], shortOnTime: false,
        preferences: prefs || { picnicOverride: false, textSize: 'medium' },
        persistGranted: null, saveSeq: 0
      };
    }
    const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
    function valid(s) {
      if (!isObj(s) || s.schemaVersion !== SCHEMA || typeof s.started !== 'boolean') return false;
      for (const k of ['trail', 'visitedCardIds', 'releasedItemIds', 'manualUnlockIds', 'flaggedApolloMessageIds', 'optionalSkipped']) if (!Array.isArray(s[k])) return false;
      for (const k of ['envelopeReadMode', 'suspectStatuses', 'suspectNotes', 'caseNotes', 'puzzleStates', 'evidenceNotes', 'inventory', 'cheeseNames', 'preferences', 'finale', 'manualUnlockAt', 'triggersUsed']) if (!isObj(s[k])) return false;
      if (s.started && seqIndex(s) < 0) return false;
      if (!s.started && s.position !== null) return false;
      const f = s.finale;
      if (!Array.isArray(f.promptsOffered) || !Array.isArray(f.branchesUsed)) return false;
      if (f.stage !== null && !(f.stage === 'prompt' || f.stage in F.stages)) return false;
      if (f.stage === 'prompt' && !promptCardId(f.promptKey)) return false;
      if (f.stage && f.stage !== 'prompt' && !F.stages[f.stage].cards[f.cardIndex]) return false;
      if (f.stage && seqIndex(s) !== seq.length - 1) return false;
      if (s.insert !== null && !docsById[s.insert]) return false;
      if (s.myNotes !== undefined && typeof s.myNotes !== 'string') return false;
      return true;
    }
    // Saves from an earlier build (M1/M2, schema 1) are upgraded, never discarded (plan 4.3).
    function upgrade(s) {
      if (isObj(s) && s.schemaVersion === SCHEMA) {
        if (!isObj(s.manualUnlockAt)) s.manualUnlockAt = {};
        if (!isObj(s.triggersUsed)) s.triggersUsed = {};
        if (!isObj(s.caseNotes)) s.caseNotes = {};   // added in build 13 (II.4 answers)
        if (typeof s.myNotes !== 'string') s.myNotes = '';   // added for master v1.7 (board My notes)
        return valid(s) ? s : null;
      }
      if (!isObj(s) || s.schemaVersion !== 1 || typeof s.started !== 'boolean') return null;
      const n = fresh(isObj(s.preferences) ? s.preferences : undefined);
      ['releasedItemIds', 'manualUnlockIds', 'visitedCardIds', 'optionalSkipped', 'flaggedApolloMessageIds'].forEach((k) => { if (Array.isArray(s[k])) n[k] = s[k].slice(); });
      ['envelopeReadMode', 'suspectStatuses', 'suspectNotes', 'puzzleStates', 'evidenceNotes', 'inventory'].forEach((k) => { if (isObj(s[k])) n[k] = clone(s[k]); });
      n.persistGranted = s.persistGranted === undefined ? null : s.persistGranted;
      n.saveSeq = s.saveSeq || 0;
      n.shortOnTime = !!s.shortOnTime;
      n.searchAuthorised = !!s.searchAuthorised;
      if (s.started) {
        n.started = true;
        n.position = s.position;
        const i = seqIndex(n);
        if (i < 0) return null;
        n.trail = seq.slice(0, i + 1).map((x) => x.card.id);
      }
      return valid(n) ? n : null;
    }

    // ---------------------------------------------------------------- reading the state
    const addUnique = (arr, ids) => (ids || []).forEach((id) => { if (arr.indexOf(id) < 0) arr.push(id); });
    function baseCurrent(s) {
      const f = s.finale;
      if (f.stage && f.stage !== 'council') {
        const id = f.stage === 'prompt' ? promptCardId(f.promptKey) : F.stages[f.stage].cards[f.cardIndex];
        return { id, card: cardById[id], sceneId: sceneOfCard[id], stage: f.stage };
      }
      const x = seq[seqIndex(s)];
      return { id: x.card.id, card: x.card, sceneId: x.sceneId, stage: f.stage };
    }
    function current(s) {
      if (!s.started) return null;
      const b = baseCurrent(s);
      if (s.insert) return { id: 'insert:' + s.insert, insert: s.insert, card: { id: 'insert:' + s.insert, type: 'letter', essential: true, doc: s.insert }, sceneId: b.sceneId, stage: b.stage };
      return b;
    }
    const currentId = (s) => { const c = current(s); return c ? c.id : null; };
    // Any card that ever appears on Leo's screen, by id (trail entries included).
    function cardFor(id) {
      if (id && id.indexOf('insert:') === 0) { const d = id.slice(7); return { id, type: 'letter', essential: true, doc: d }; }
      return cardById[id] || null;
    }
    const sceneFor = (id) => (id && id.indexOf('insert:') === 0 ? null : sceneOfCard[id] || null);
    function chapterOf(s) { const c = current(s); return c ? sceneById[c.sceneId].chapter : null; }
    function visibleDocIds(s) {
      const set = new Set(s.releasedItemIds.concat(s.manualUnlockIds));
      return C.docs.filter((d) => set.has(d.id)).map((d) => d.id);
    }
    const isVisible = (s, id) => visibleDocIds(s).indexOf(id) >= 0;
    function baseSkippable(s, card) {
      if (card.essential === false && s.shortOnTime) return true;
      if (card.illustration && (C.illustrations || []).indexOf(card.illustration) < 0) return true; // optional art not drawn (A11, 6.2)
      return false;
    }
    // Real-world stops (content/stops.json): the stop card is the last card of its group that will be shown.
    // A card Short on time skips is never the stop card, so the stop moves to the card before it.
    // Every card of a stop shows together on that one green screen, in order (master v1.6): the earlier
    // shown cards are "joined" to the stop card, passed over by Next (their documents still release)
    // and drawn above the stop card's own document.
    const STOPS = C.stops || [];
    const groupOf = (id) => STOPS.find((cards) => cards.indexOf(id) >= 0) || null;
    const shownInGroup = (s, g) => g.filter((cid) => cardById[cid] && !baseSkippable(s, cardById[cid]));
    function isStopCard(s, id) {
      const g = groupOf(id);
      if (!g) return false;
      const shown = shownInGroup(s, g);
      return shown.length > 0 && shown[shown.length - 1] === id;
    }
    function isJoined(s, id) {
      const g = groupOf(id);
      if (!g || !cardById[id] || baseSkippable(s, cardById[id])) return false;
      return !isStopCard(s, id);
    }
    function joinedCards(s, stopId) {
      if (!isStopCard(s, stopId)) return [];
      return shownInGroup(s, groupOf(stopId)).filter((cid) => cid !== stopId);
    }
    function skippable(s, card) { return baseSkippable(s, card) || isJoined(s, card.id); }
    // A solved destination puzzle: its Next button reads "Show me where we're going" (master v1.6).
    function isDestinationSolved(s, card) {
      const p = card && card.puzzle && C.puzzles[card.puzzle];
      return !!(p && p.destination && RESOLVED[puzzleState(s, card.puzzle).status]);
    }
    // A card that points at a folded paper record shows its cue (III.4, IV.5; master v1.7: paper only).
    const showsPaperCue = (s, card) => !!card.paperCue;
    function puzzleState(s, sid) { return s.puzzleStates[sid] || { status: 'unsolved', hintLevel: 0, attemptCount: 0, lastResponse: null, lastResult: null }; }
    function cardReady(s, card) {
      if (card.advance === 'parent-only') return false;
      if (card.type === 'envelope-release') return !!s.envelopeReadMode[card.envelopeRelease];
      if (card.type === 'evidence-desk') return s.deskStatus === 'reviewed';
      if (card.puzzle && C.puzzles[card.puzzle] && GATED[C.puzzles[card.puzzle].kind]) return !!RESOLVED[puzzleState(s, card.puzzle).status];
      return true;
    }
    function canAdvance(s) {
      if (!s.started) return false;
      if (s.insert) return true;
      const f = s.finale;
      if (f.stage && f.stage !== 'council') {
        if (f.stage === 'prompt' || f.stage === 'branchC1' || f.stage === 'branchC2' || f.stage === 'closed') return false;
        if (f.stage === 'branchB') return f.cardIndex < F.stages.branchB.cards.length - 1;
        return true;
      }
      return cardReady(s, baseCurrent(s).card);
    }

    // ---------------------------------------------------------------- moving
    function arrive(n, id, shown) {
      addUnique(n.releasedItemIds, arrivalReleases(id));
      const sid = sceneOfCard[id];
      if (sid === 'IV.8' && firstOfScene(id) && n.deskStatus === 'available') n.deskStatus = 'deferred'; // A21
      if (!shown) return;
      addUnique(n.visitedCardIds, [id]);
      n.trail.push(id);
      if (n.trail.length > TRAIL_MAX) n.trail.splice(0, n.trail.length - TRAIL_MAX);
      const c = cardById[id];
      if (c && c.finaleEntry && !n.finale.stage) { n.finale.stage = 'council'; n.finale.cardIndex = 0; }
      if (id === F.stages.branchA.cards[0] && !n.finale.resolved) n.finale.resolved = 'solved';
      if (F.restoredOn === id) n.finale.restored = true;
    }
    // Move on one shown card. Cards skipped on the way still release their documents (A14).
    function step(n, stopAt) {
      if (n.insert) { n.insert = null; n.trail.push(baseCurrent(n).id); return; }
      if (n.finale.stage && n.finale.stage !== 'council') { finaleStep(n, n.finale.stage, n.finale.cardIndex + 1); return; }
      let j = seqIndex(n) + 1;
      while (j < seq.length - 1 && j !== stopAt && skippable(n, seq[j].card)) { arrive(n, seq[j].card.id, false); j++; }
      n.position = posOf(j);
      arrive(n, seq[j].card.id, true);
    }
    function finaleStep(n, stage, idx) {
      const f = n.finale;
      while (stage) {
        const cards = F.stages[stage].cards;
        for (; idx < cards.length; idx++) {
          const id = cards[idx];
          if (!skippable(n, cardById[id])) { f.stage = stage; f.cardIndex = idx; arrive(n, id, true); return; }
          arrive(n, id, false);
        }
        stage = F.stages[stage].next;
        idx = 0;
      }
    }
    function next(s, renderedId) {
      if (currentId(s) !== renderedId || !canAdvance(s)) return null;
      const n = clone(s);
      step(n);
      return n;
    }
    function skip(s, renderedId) {
      const c = current(s);
      if (!c || c.id !== renderedId || s.insert || c.card.essential !== false) return null;
      if (c.stage && c.stage !== 'council' && !canAdvance(s)) return null;
      const n = clone(s);
      addUnique(n.optionalSkipped, [c.id]);
      step(n);
      return n;
    }
    function start(s) {
      const n = fresh(clone(s.preferences));
      n.persistGranted = s.persistGranted;
      n.saveSeq = s.saveSeq || 0;
      n.started = true;
      n.position = posOf(0);
      arrive(n, seq[0].card.id, true);
      return n;
    }

    // ---------------------------------------------------------------- envelopes (A3; master v1.7: paper only)
    // Leo taps "I've read the evidence" once he has read the envelope. Nothing is released on screen.
    function readEvidence(s, renderedId) { return chooseEnvelope(s, renderedId, 'paper'); }
    function chooseEnvelope(s, renderedId, mode) {
      const c = current(s);
      if (!c || c.id !== renderedId || s.insert || c.card.type !== 'envelope-release' || mode !== 'paper') return null;
      const env = c.card.envelopeRelease;
      if (s.envelopeReadMode[env]) return null;
      const n = clone(s);
      n.envelopeReadMode[env] = mode;
      addUnique(n.releasedItemIds, rel.envelope[env]);
      return n;
    }

    // ---------------------------------------------------------------- puzzles (A5, A6, A7)
    const norm = (v) => String(v === null || v === undefined ? '' : v).toUpperCase().replace(/[^A-Z]/g, '');
    function resolve(n, sid, status) {
      const ps = Object.assign(puzzleState(n, sid), { status });
      if (status === 'solved') ps.lastResult = 'right';
      n.puzzleStates[sid] = ps;
      addUnique(n.releasedItemIds, rel.puzzle[sid]);
      if (C.puzzles[sid].kind === 'map') n.searchAuthorised = true; // scheduled, not executed (master IV.8)
    }
    function livePuzzle(s, renderedId) {
      const c = current(s);
      if (!c || c.id !== renderedId || s.insert || !c.card.puzzle) return null;
      const p = C.puzzles[c.card.puzzle];
      return p ? { sid: c.card.puzzle, p } : null;
    }
    function answer(s, renderedId, value) {
      const lp = livePuzzle(s, renderedId);
      if (!lp || lp.p.kind !== 'text' || RESOLVED[puzzleState(s, lp.sid).status] || norm(value) === '') return null;
      const n = clone(s);
      const ps = puzzleState(n, lp.sid);
      ps.attemptCount += 1;
      ps.lastResponse = String(value).slice(0, 80);
      n.puzzleStates[lp.sid] = ps;
      if (lp.p.accepted.indexOf(norm(value)) >= 0) resolve(n, lp.sid, 'solved');
      else ps.lastResult = 'wrong';
      return n;
    }
    // Master v1.7 V.5: Leo names the thief on the Mortal Council screen, after his spoken case.
    // APOLLO (normalised) goes straight to the confession (Branch A). A wrong name shows the neutral
    // wrong-suspect prompt on the same screen, records it as offered, and keeps the box open. No lockout.
    function nameThief(s, renderedId, value) {
      const c = current(s);
      if (!c || c.id !== renderedId || s.insert || !c.card.nameThief || s.finale.stage !== 'council' || norm(value) === '') return null;
      const sid = c.card.puzzle || 'V.5';
      const p = C.puzzles[sid];
      if (!p) return null;
      const n = clone(s);
      const ps = puzzleState(n, sid);
      ps.attemptCount += 1;
      ps.lastResponse = String(value).slice(0, 40);
      if (p.accepted.indexOf(norm(value)) >= 0) {
        ps.status = 'solved'; ps.lastResult = 'right';
        n.puzzleStates[sid] = ps;
        n.finale.promptKey = null;
        finaleStep(n, 'branchA', 0);
      } else {
        ps.lastResult = 'wrong';
        n.puzzleStates[sid] = ps;
        addUnique(n.finale.promptsOffered, [p.wrongPrompt]);
      }
      return n;
    }
    function choose(s, renderedId, option) {
      const lp = livePuzzle(s, renderedId);
      if (!lp || !(lp.p.kind === 'choice' || lp.p.kind === 'map' || lp.p.kind === 'yes-no') || RESOLVED[puzzleState(s, lp.sid).status]) return null;
      const ok = lp.p.kind === 'yes-no' ? (option === 'yes' || option === 'no') : lp.p.options.some((o) => o.id === option);
      if (!ok) return null;
      const n = clone(s);
      const ps = puzzleState(n, lp.sid);
      ps.attemptCount += 1;
      ps.lastResponse = option;
      n.puzzleStates[lp.sid] = ps;
      if (option === lp.p.answer) resolve(n, lp.sid, 'solved');
      else ps.lastResult = 'wrong';
      return n;
    }
    function hint(s, renderedId) {
      const c = current(s);
      if (!c || c.id !== renderedId || C.askHestiaCards.indexOf(c.id) < 0) return null;
      const sid = c.card.puzzle;
      const p = C.puzzles[sid];
      const ps = puzzleState(s, sid);
      if (!p || ps.hintLevel >= p.hints.length) return null;
      const n = clone(s);
      n.puzzleStates[sid] = Object.assign(puzzleState(n, sid), { hintLevel: ps.hintLevel + 1 });
      return n;
    }
    // Parent override: marks the puzzle solved and shows its success card. Never fills in the answer (A5).
    function override(s, sid) {
      const c = current(s);
      if (!c || s.insert || c.card.puzzle !== sid || !GATED[(C.puzzles[sid] || {}).kind] || RESOLVED[puzzleState(s, sid).status]) return null;
      const n = clone(s);
      resolve(n, sid, 'solved');
      n.puzzleStates[sid].overridden = true;
      return n;
    }

    // ---------------------------------------------------------------- evidence desk (A21, 5.5)
    const deskAvailable = (s) => s.started && (seqIndex(s) >= deskFrom || !!s.finale.stage);
    function deskOpen(s) {
      if (!deskAvailable(s) || s.deskStatus === 'reviewed') return null;
      const n = clone(s); n.deskStatus = 'reviewed'; return n;
    }
    function deskLeave(s, renderedId, how) {
      const c = current(s);
      if (!c || c.id !== renderedId || s.insert || c.card.type !== 'evidence-desk' || (how !== 'verbal' && how !== 'later')) return null;
      const n = clone(s);
      n.deskStatus = how === 'verbal' ? 'reviewed' : (s.deskStatus === 'reviewed' ? 'reviewed' : 'deferred');
      step(n);
      return n;
    }
    const deskLetterIds = (s) => deskLetters.filter((id) => isVisible(s, id));
    function toggleFlag(s, docId) {
      if (!deskAvailable(s) || deskLetterIds(s).indexOf(docId) < 0) return null;
      const n = clone(s);
      const i = n.flaggedApolloMessageIds.indexOf(docId);
      if (i >= 0) n.flaggedApolloMessageIds.splice(i, 1); else n.flaggedApolloMessageIds.push(docId);
      return n;
    }
    function setEvidenceNote(s, docId, text) {
      if (!deskAvailable(s) || deskLetterIds(s).indexOf(docId) < 0) return null;
      const n = clone(s);
      const t = String(text || '').slice(0, 600);
      if (t.trim()) n.evidenceNotes[docId] = t; else delete n.evidenceNotes[docId];
      return n;
    }

    // ---------------------------------------------------------------- suspect board (A13) and Feast Inventory
    const boardAvailable = (s) => s.started && (seqIndex(s) >= boardFrom || !!s.finale.stage);
    const feastAvailable = (s) => s.started && (seqIndex(s) >= feastFrom || !!s.finale.stage);
    function setSuspect(s, god, status) {
      if (!boardAvailable(s) || C.board.order.indexOf(god) < 0 || !C.board.statuses.some((x) => x.id === status)) return null;
      const n = clone(s); n.suspectStatuses[god] = status; return n;
    }
    function setSuspectNote(s, god, text) {
      if (!boardAvailable(s) || C.board.order.indexOf(god) < 0) return null;
      const n = clone(s);
      const t = String(text || '').slice(0, 600);
      if (t.trim()) n.suspectNotes[god] = t; else delete n.suspectNotes[god];
      return n;
    }
    // II.4 written answers (Case notes on the board). Key: card id and question number. Never graded.
    const questionCards = seq.filter((x) => Array.isArray(x.card.questions)).map((x) => x.card)
      .filter((c, i, a) => a.findIndex((d) => d.id === c.id) === i);
    function caseNoteKeys(s) {
      // Only questions Leo has reached, in play order (hidden, not deleted, after a Restore to an earlier scene).
      const out = [];
      questionCards.forEach((c) => { if (s.visitedCardIds.indexOf(c.id) >= 0) c.questions.forEach((q, i) => out.push({ key: c.id + ':' + i, card: c.id, index: i, question: q.text || q })); });
      return out;
    }
    function setCaseNote(s, key, text) {
      const m = /^(.+):(\d+)$/.exec(String(key || ''));
      const c = m && questionCards.find((x) => x.id === m[1]);
      if (!c || !c.questions[+m[2]] || s.visitedCardIds.indexOf(c.id) < 0) return null;
      const n = clone(s);
      if (!isObj(n.caseNotes)) n.caseNotes = {};
      const t = String(text || '').slice(0, 600);
      if (t.trim()) n.caseNotes[key] = t; else delete n.caseNotes[key];
      return n;
    }
    // Board My notes (master v1.7): free text, saved as Leo types, never checked. Reset clears it; Restore keeps it.
    function setMyNotes(s, text) {
      if (!boardAvailable(s)) return null;
      const n = clone(s);
      n.myNotes = String(text || '').slice(0, 3000);
      return n;
    }
    function setItem(s, id, status) {
      if (!feastAvailable(s) || !C.inventory.items.some((x) => x.id === id) || !C.inventory.statuses.some((x) => x.id === status)) return null;
      const n = clone(s); n.inventory[id] = status; return n;
    }
    function setCheeseName(s, id, name) {
      const it = C.inventory.items.find((x) => x.id === id);
      if (!feastAvailable(s) || !it || !it.nameEditable) return null;
      const n = clone(s);
      const t = String(name || '').slice(0, 60);
      if (t.trim()) n.cheeseNames[id] = t; else delete n.cheeseNames[id];
      return n;
    }

    // ---------------------------------------------------------------- parent controls (A8, A14, A16, A20)
    function setShortOnTime(s, on) { const n = clone(s); n.shortOnTime = !!on; return n; }
    function setPref(s, k, v) { const n = clone(s); n.preferences[k] = v; return n; }
    function triggerAvailable(s, t) {
      if (!s.started || s.insert || s.finale.stage) return false;
      const sceneCards = sceneById[t.scene].cards.map((c) => c.id);
      return !(t.id in s.triggersUsed) && sceneCards.some((id) => s.visitedCardIds.indexOf(id) >= 0) && !isVisible(s, t.doc);
    }
    function trigger(s, id) {
      const t = (C.parent.triggers || []).find((x) => x.id === id);
      if (!t || !triggerAvailable(s, t)) return null;
      const n = clone(s);
      addUnique(n.releasedItemIds, rel.trigger[id] || [t.doc]);
      n.insert = t.doc;
      n.triggersUsed[id] = atIndex(s);
      n.trail.push('insert:' + t.doc);
      return n;
    }
    const canUnlock = (s, docId) => s.started && !!docsById[docId] && !isPaper(docId) && !isVisible(s, docId) && FINALE_DOCS.indexOf(docId) < 0;
    function unlock(s, docId) {
      if (!canUnlock(s, docId)) return null;
      const n = clone(s); n.manualUnlockIds.push(docId); n.manualUnlockAt[docId] = atIndex(s); return n;
    }
    function controlAvailable(s, ctl) {
      const f = s.finale;
      if (!s.started || !f.stage || ctl.from.indexOf(f.stage) < 0) return false;
      if (ctl.needsPrompt && !f.promptsOffered.length) return false;
      return true;
    }
    function finaleControl(s, controlId, key) {
      const ctl = F.controls.find((c) => c.id === controlId);
      if (!ctl || !controlAvailable(s, ctl)) return null;
      const usesKey = controlId === 'show-prompt' || controlId === 'prompt-asked-aloud';
      if (usesKey && !promptCardId(key)) return null;
      const n = clone(s);
      n.insert = null;
      const f = n.finale;
      if (usesKey) addUnique(f.promptsOffered, [key]);
      if (ctl.branch) addUnique(f.branchesUsed, [ctl.branch]);
      if (controlId === 'guided-completion') f.resolved = 'guided';
      if (controlId === 'certificate-cue') f.certificateCued = true;
      if (ctl.to === 'prompt') { f.stage = 'prompt'; f.cardIndex = 0; f.promptKey = key; arrive(n, promptCardId(key), true); }
      else if (ctl.to === 'council') { f.stage = 'council'; f.cardIndex = 0; f.promptKey = null; n.trail.push(COUNCIL); }
      else if (ctl.to !== 'same') { f.promptKey = null; finaleStep(n, ctl.to, 0); }
      return n;
    }

    // Restore to scene (A8): rebuild exactly what Leo could see on entering the scene, by replaying
    // the play order. Earlier unsolved puzzles become bypassed; later ones reset. Manual unlocks are
    // dropped. Board, Feast Inventory, notes and flags stay (hidden while their items are hidden).
    function restore(s, sceneId) {
      const at = C.playOrder.indexOf(sceneId);
      if (at < 0) return null;
      const n = start(s);
      ['suspectStatuses', 'suspectNotes', 'caseNotes', 'flaggedApolloMessageIds', 'evidenceNotes', 'inventory', 'cheeseNames'].forEach((k) => { n[k] = clone(s[k] || {}); });
      n.myNotes = typeof s.myNotes === 'string' ? s.myNotes : '';
      n.shortOnTime = !!s.shortOnTime;
      let target = sceneId in firstIndexOfScene ? firstIndexOfScene[sceneId] : seq.length - 1;
      // A scene that opens with a joined card lands on its stop's green screen, which shows that card too.
      while (target < seq.length - 1 && isJoined(n, seq[target].card.id)) target++;
      let guard = 0;
      while (seqIndex(n) < target && guard++ < 5000) {
        const card = seq[seqIndex(n)].card;
        if (card.type === 'envelope-release' && !n.envelopeReadMode[card.envelopeRelease]) {
          const env = card.envelopeRelease;
          n.envelopeReadMode[env] = 'paper';
          addUnique(n.releasedItemIds, rel.envelope[env]);
        }
        if (card.puzzle && C.puzzles[card.puzzle]) {
          const sid = card.puzzle;
          const prev = s.puzzleStates[sid];
          if (prev) n.puzzleStates[sid] = Object.assign(clone(prev), { status: prev.status });
          if (GATED[C.puzzles[sid].kind] && !RESOLVED[puzzleState(n, sid).status]) resolve(n, sid, 'bypassed');
          else if (GATED[C.puzzles[sid].kind]) resolve(n, sid, puzzleState(n, sid).status);
        }
        if (card.type === 'evidence-desk') n.deskStatus = s.deskStatus === 'reviewed' ? 'reviewed' : 'deferred';
        step(n, target);
      }
      if (target > deskFrom && s.deskStatus === 'reviewed') n.deskStatus = 'reviewed';
      // Unlocks and parent notes made before the target stay; later ones are dropped (A8).
      const afterHearing = sceneId in F.stageOfScene;
      const cut = afterHearing ? seq.length + 1 : target;
      const when = (m, k) => (m && k in m ? m[k] : Infinity);
      (s.manualUnlockIds || []).forEach((id) => { if (when(s.manualUnlockAt, id) < cut && !isVisible(n, id)) { n.manualUnlockIds.push(id); n.manualUnlockAt[id] = s.manualUnlockAt[id]; } });
      Object.keys(s.triggersUsed || {}).forEach((tid) => {
        if (s.triggersUsed[tid] < cut) { n.triggersUsed[tid] = s.triggersUsed[tid]; addUnique(n.releasedItemIds, rel.trigger[tid] || []); }
      });
      n.optionalSkipped = (s.optionalSkipped || []).filter((id) => id in seqIndexOfCard && seqIndexOfCard[id] < target);
      const f = n.finale;
      if (at > C.playOrder.indexOf('V.5')) {
        f.promptsOffered = s.finale.promptsOffered.slice();
        f.branchesUsed = s.finale.branchesUsed.slice();
      }
      if (afterHearing) {
        f.branchesUsed.forEach((b) => { const st = F.branchStage[b]; if (st) F.stages[st].cards.forEach((id) => arrive(n, id, false)); });
        f.resolved = s.finale.resolved || false;
        if (s.puzzleStates && s.puzzleStates['V.5']) n.puzzleStates['V.5'] = clone(s.puzzleStates['V.5']);
        finaleStep(n, 'branchA', 0);
        const order = ['branchA'];
        for (let st = F.stages.branchA.next; st; st = F.stages[st].next) order.push(st);
        const stop = order.indexOf(F.stageOfScene[sceneId]);
        let g = 0;
        while (order.indexOf(f.stage) < stop && g++ < 50) {
          // Land exactly on the target stage's first card, even if Short on time would skip it.
          if (f.cardIndex >= F.stages[f.stage].cards.length - 1 && order.indexOf(F.stages[f.stage].next) === stop) {
            f.stage = order[stop]; f.cardIndex = 0; arrive(n, F.stages[f.stage].cards[0], true);
          } else step(n);
        }
      }
      return n;
    }
    function reset(s) { const n = fresh(clone(s.preferences)); n.persistGranted = s.persistGranted; n.saveSeq = s.saveSeq || 0; return n; }

    // The text a player sees. The only change ever made is the picnic line (A16): from v1.7 on the V.9 destination card.
    function cardText(s, card) {
      const md = card.text && (card.text.md || card.text.text || card.text);
      const v = card.variant;
      if (v && s && s.preferences && s.preferences[v.setting]) return v.with;
      return md;
    }
    function docMd(s, doc) {
      const v = doc.variant;
      if (v && s && s.preferences && s.preferences[v.setting]) {
        if (doc.md.indexOf(v.replaceLine) < 0) throw new Error('variant line missing: ' + doc.id);
        return doc.md.replace(v.replaceLine, v.with + (v.terminalPunctuation || ''));
      }
      return doc.md;
    }

    return {
      SCHEMA, seq, cardById, sceneById, docsById, firstIndexOfScene, seqIndexOfCard, COUNCIL, deskLetters,
      fresh, valid, upgrade, start, current, currentId, cardFor, sceneFor, chapterOf, seqIndex, visibleDocIds, isVisible,
      skippable, isStopCard, isJoined, joinedCards, isDestinationSolved, showsPaperCue, puzzleState, canAdvance, cardReady,
      next, skip, canUnlock, FINALE_DOCS, isPaper, chooseEnvelope, readEvidence, nameThief, answer, choose, hint, override, norm, cardText,
      deskAvailable, deskOpen, deskLeave, deskLetterIds, toggleFlag, setEvidenceNote,
      boardAvailable, feastAvailable, setSuspect, setSuspectNote, setMyNotes, caseNoteKeys, setCaseNote, setItem, setCheeseName,
      setShortOnTime, setPref, triggerAvailable, trigger, unlock, controlAvailable, finaleControl, restore, reset, docMd
    };
  }

  const api = { create, SCHEMA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Case001Engine = api;
})(typeof window !== 'undefined' ? window : this);
