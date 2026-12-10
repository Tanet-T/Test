'use strict';
// The "memory": a JSON site map of every page/state the explorer has seen,
// every button on it, and where each button led. Saved after every page.
const fs = require('fs');
const { matchesState, performStep, snapshot } = require('./page');
const { gotoAuthed } = require('./auth');

function loadMemory(cfg) {
  if (fs.existsSync(cfg.memoryPath)) return JSON.parse(fs.readFileSync(cfg.memoryPath, 'utf8'));
  return { version: 1, baseUrl: cfg.baseUrl, startKey: null, createdAt: new Date().toISOString(), states: {} };
}

function saveMemory(cfg, mem) {
  mem.updatedAt = new Date().toISOString();
  const tmp = cfg.memoryPath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(mem, null, 2));
  fs.renameSync(tmp, cfg.memoryPath);
}

// Bring the page into remembered state `st`: open its URL directly, or replay the
// click that first led there (from its parent state) when a direct visit does not work.
async function reachState(page, st, mem, cfg, depth = 0) {
  if (st.url && st.reachMode !== 'via') {
    await gotoAuthed(page, st.url, cfg);
    if (matchesState(await snapshot(page, cfg), st)) return true;
  }
  if (st.via && depth < cfg.explore.maxReachDepth) {
    const parent = mem.states[st.via.from];
    if (parent && (await reachState(page, parent, mem, cfg, depth + 1))) {
      const r = await performStep(page, st.via.spec, cfg);
      if (r.popup) await r.popup.close().catch(() => {});
      if (r.ok && matchesState(await snapshot(page, cfg), st)) {
        if (st.url) st.reachMode = 'via';
        return true;
      }
    }
  }
  return false;
}

// Path of clicks from the start page to `key`, following the order of discovery.
function pathTo(mem, key) {
  const steps = [];
  const seen = new Set();
  let st = mem.states[key];
  while (st && st.via && !seen.has(st.key)) {
    seen.add(st.key);
    steps.unshift({ from: st.via.from, to: st.key, spec: st.via.spec });
    st = mem.states[st.via.from];
  }
  return steps;
}

// One journey per "last page": every state that did not lead anywhere new.
function buildJourneys(mem) {
  const hasChild = new Set(Object.values(mem.states).filter((s) => s.via).map((s) => s.via.from));
  return Object.values(mem.states)
    .filter((s) => s.key !== mem.startKey && !hasChild.has(s.key) && s.via)
    .map((s) => ({ name: s.label || s.key, target: s.key, steps: pathTo(mem, s.key) }))
    .filter((j) => j.steps.length && j.steps[0].from === mem.startKey)
    .sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { loadMemory, saveMemory, reachState, pathTo, buildJourneys };
