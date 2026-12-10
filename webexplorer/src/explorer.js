'use strict';
// Learns the app: starting from the first page, clicks every button and link on every
// page it finds, remembers where each one leads, and keeps going until no new pages appear.
const fs = require('fs');
const path = require('path');
const {
  snapshot, performStep, attachMonitor, normalizeUrl, similarity, shortHash, describe,
} = require('./page');
const { gotoAuthed, openBrowser, isAuthUrl } = require('./auth');
const { loadMemory, saveMemory, reachState } = require('./memory');

function specOf(it) {
  const { key, role, name, tag, testid, id, href, inForm, submit } = it;
  return { key, role, name, tag, testid, id, href, inForm, submit };
}

function hostAllowed(url, cfg) {
  try { return cfg.allowedHosts.includes(new URL(url).host); } catch { return false; }
}

function labelOf(snap) {
  return snap.dialogName ? `${snap.h1 || snap.title || snap.urlKey} ⧉ ${snap.dialogName}` : (snap.h1 || snap.title || snap.urlKey);
}

function addState(mem, snap, kind, via) {
  let key = snap.baseKey;
  const viewName = kind === 'view' ? ((via && via.spec.name) || shortHash(snap.itemKeys.join('|'))) : null;
  if (viewName) key = `${snap.baseKey} ~ ${viewName}`;
  while (mem.states[key]) key += "'";
  const st = {
    key, kind, baseKey: snap.baseKey,
    url: kind === 'page' ? snap.url : null,
    label: labelOf(snap) + (viewName ? ` · ${viewName}` : ''),
    title: snap.title, h1: snap.h1, itemKeys: snap.itemKeys,
    via: via || null,
    discoveredAt: new Date().toISOString(),
    actions: {},
  };
  mem.states[key] = st;
  return st;
}

// Decide which remembered state the page is in after a click from `src`.
function classify(mem, src, srcSnap, after, cfg) {
  const same = Object.values(mem.states).filter((s) => s.baseKey === after.baseKey);
  if (after.baseKey === src.baseKey) {
    const before = new Set(srcSnap.itemKeys);
    const added = after.itemKeys.filter((k) => !before.has(k));
    if (!added.length && after.h1 === srcSnap.h1) return { type: 'same', state: src };
  }
  let best = null;
  let bestSim = 0.8;
  for (const s of same) {
    if (s.key === src.key) continue;
    const sim = similarity(s.itemKeys, after.itemKeys);
    if (sim >= bestSim) { best = s; bestSim = sim; }
  }
  if (best) return { type: 'navigate', state: best };
  const plain = same.find((s) => s.kind !== 'view');
  if (after.baseKey === src.baseKey) {
    // Same URL, new buttons appeared (a tab, an accordion, a wizard step): a new view, within limits.
    const views = same.filter((s) => s.kind === 'view').length;
    if (views >= cfg.explore.maxViewsPerPage) return { type: 'same', state: src };
    return { type: 'navigate', newKind: 'view' };
  }
  if (plain) return { type: 'navigate', state: plain };
  return { type: 'navigate', newKind: after.dialogName ? 'dialog' : 'page' };
}

// Where plain links go, learned from every page: the nav bar does not need re-clicking on each page.
function linkKnowledge(mem) {
  const map = new Map();
  for (const s of Object.values(mem.states)) {
    for (const a of Object.values(s.actions)) {
      if (!a.hrefAbs || a.inferred) continue;
      const to = a.result.type === 'same' ? s.key : a.result.type === 'navigate' ? a.result.to : null;
      if (to && mem.states[to] && mem.states[to].kind === 'page') map.set(a.hrefAbs, to);
    }
  }
  return map;
}

function inferable(it) {
  return it.tag === 'a' && it.absHref && /^https?:/.test(it.absHref) && it.href &&
    !it.href.startsWith('#') && !/^javascript:/i.test(it.href);
}

async function shot(page, cfg, st) {
  const rel = path.join('shots', `${shortHash(st.key)}.png`);
  await page.screenshot({ path: path.join(cfg.dataDir, rel) }).catch(() => {});
  st.shot = rel;
}

function planActions(st, items, cfg, refresh, links, mem) {
  const deny = cfg.explore.denyPatterns.map((p) => new RegExp(p, 'i'));
  const patternCount = {};
  const todo = [];
  const now = new Date().toISOString();
  for (const it of items) {
    const known = st.actions[it.key];
    const record = (result) => {
      if (!known) st.actions[it.key] = { spec: specOf(it), label: describe(it), result, firstSeen: now, lastSeen: now };
      else known.lastSeen = now;
    };
    const href = it.href || '';
    if (deny.some((re) => re.test(it.name) || re.test(href) || re.test(it.testid || '') || re.test(it.id || ''))) {
      record({ type: 'skipped', reason: 'อยู่ในรายการห้ามกด (denyPatterns)' });
      continue;
    }
    if (it.download || /^(mailto|tel|sms):/i.test(href)) {
      record({ type: 'skipped', reason: 'ลิงก์ดาวน์โหลด/อีเมล/โทร' });
      continue;
    }
    if (it.absHref && /^https?:/.test(it.absHref)) {
      if (!hostAllowed(it.absHref, cfg)) {
        record({ type: 'external', url: it.absHref });
        continue;
      }
      if (!it.absHref.includes('#') || !href.startsWith('#')) {
        const pk = normalizeUrl(it.absHref, cfg);
        patternCount[pk] = (patternCount[pk] || 0) + 1;
        if (!known && patternCount[pk] > cfg.explore.samePatternLimit) continue; // e.g. the 50th product link
      }
    }
    if (known && !refresh) {
      known.lastSeen = now;
      continue;
    }
    const knownTo = inferable(it) && links.get(it.absHref);
    if (knownTo && !(known && known.inferred === false)) {
      st.actions[it.key] = {
        spec: specOf(it), label: describe(it), hrefAbs: it.absHref, inferred: true,
        result: knownTo === st.key ? { type: 'same' } : { type: 'navigate', to: knownTo },
        firstSeen: known ? known.firstSeen : now, lastSeen: now,
      };
      continue;
    }
    if (todo.length < cfg.explore.maxActionsPerState) todo.push(it);
  }
  return todo;
}

function arrow(result, mem) {
  switch (result.type) {
    case 'navigate': return `→ ${mem.states[result.to] ? mem.states[result.to].label : result.to}`;
    case 'same': return '↺ อยู่หน้าเดิม';
    case 'newtab': return `⧉ แท็บใหม่ ${result.url}`;
    case 'external': return `↗ ออกนอกระบบ ${result.url}`;
    case 'auth': return '🔒 ไปหน้าล็อกอิน';
    case 'error': return `✗ ${result.detail || result.error}`;
    default: return result.type;
  }
}

async function explore(cfg, opts = {}) {
  const log = opts.log || console.log;
  const mem = loadMemory(cfg);
  mem.baseUrl = cfg.baseUrl;
  const maxStates = opts.maxStates || cfg.explore.maxStates;
  fs.mkdirSync(path.join(cfg.dataDir, 'shots'), { recursive: true });
  const { browser, context } = await openBrowser(cfg, { headed: opts.headed });
  const page = await context.newPage();
  const mon = attachMonitor(page, cfg);
  const stats = { visited: 0, newStates: 0, newActions: 0, removedActions: 0, problems: 0 };

  try {
    await gotoAuthed(page, cfg.startUrl, cfg);
    const s0 = await snapshot(page, cfg);
    let start = mem.startKey && mem.states[mem.startKey];
    if (!start || start.baseKey !== s0.baseKey) {
      start = Object.values(mem.states).find((s) => s.baseKey === s0.baseKey && s.kind === 'page') || addState(mem, s0, 'page');
    }
    mem.startKey = start.key;
    const queue = [start.key];
    const queued = new Set(queue);

    while (queue.length && stats.visited < maxStates) {
      const st = mem.states[queue.shift()];
      stats.visited++;
      mon.reset();
      if (!(await reachState(page, st, mem, cfg))) {
        st.unreachable = true;
        log(`✗ เข้าหน้านี้ไม่ได้แล้ว: ${st.label}`);
        continue;
      }
      delete st.unreachable;
      const snap = await snapshot(page, cfg);
      Object.assign(st, { title: snap.title, h1: snap.h1, itemKeys: snap.itemKeys, lastVisited: new Date().toISOString() });
      const loadObs = mon.take();
      if (Object.keys(loadObs).length) { st.loadProblems = loadObs; stats.problems++; } else delete st.loadProblems;
      if (!st.shot || opts.refresh) await shot(page, cfg, st);
      log(`\n▶ [${stats.visited}] ${st.label}   (${st.key}, ${snap.items.length} ปุ่ม/ลิงก์)`);

      // Buttons remembered from last time that are gone now.
      const present = new Set(snap.itemKeys);
      for (const k of Object.keys(st.actions)) {
        if (!present.has(k)) {
          log(`   − ปุ่มหายไป: ${st.actions[k].label}`);
          delete st.actions[k];
          stats.removedActions++;
        }
      }

      const todo = planActions(st, snap.items, cfg, opts.refresh, linkKnowledge(mem), mem);
      let fresh = true;
      for (const it of todo) {
        if (!fresh && !(await reachState(page, st, mem, cfg))) {
          log('   ✗ กลับมาหน้านี้ไม่ได้ ข้ามปุ่มที่เหลือ');
          break;
        }
        fresh = false;
        const spec = specOf(it);
        mon.reset();
        const r = await performStep(page, spec, cfg);
        let result;
        if (!r.ok) {
          result = { type: 'error', error: r.error, detail: r.detail };
        } else if (r.popup) {
          await r.popup.waitForLoadState('domcontentloaded').catch(() => {});
          result = { type: 'newtab', url: r.popup.url() };
          if (hostAllowed(result.url, cfg)) result.urlKey = normalizeUrl(result.url, cfg);
          await r.popup.close().catch(() => {});
        } else {
          const after = await snapshot(page, cfg);
          if (isAuthUrl(after.url, cfg)) {
            result = { type: 'auth', url: after.url };
          } else if (!hostAllowed(after.url, cfg)) {
            result = { type: 'external', url: after.url };
          } else {
            const c = classify(mem, st, snap, after, cfg);
            let target = c.state;
            if (!target) {
              target = addState(mem, after, c.newKind, { from: st.key, spec });
              stats.newStates++;
              await shot(page, cfg, target);
              log(`   ★ เจอหน้าใหม่: ${target.label}`);
            }
            result = c.type === 'same' ? { type: 'same' } : { type: 'navigate', to: target.key };
            if (r.formFilled) result.formFilled = r.formFilled;
          }
        }
        const obs = mon.take();
        const now = new Date().toISOString();
        st.actions[spec.key] = {
          spec, label: describe(spec), result, inferred: false,
          firstSeen: (st.actions[spec.key] || {}).firstSeen || now, lastSeen: now,
        };
        if (inferable(it)) st.actions[spec.key].hrefAbs = it.absHref;
        if (Object.keys(obs).length) { st.actions[spec.key].observed = obs; stats.problems++; }
        stats.newActions++;
        log(`   • ${describe(spec)} ${arrow(result, mem)}${Object.keys(obs).length ? '  ⚠ พบ error' : ''}`);
      }

      for (const a of Object.values(st.actions)) {
        if (a.result.type === 'navigate' && !queued.has(a.result.to) && mem.states[a.result.to]) {
          queued.add(a.result.to);
          queue.push(a.result.to);
        }
      }
      saveMemory(cfg, mem);
    }
    if (queue.length) log(`\n(หยุดที่ ${maxStates} หน้า ยังเหลือ ${queue.length} หน้าในคิว เพิ่ม --max-states ได้)`);
    await context.storageState({ path: cfg.storageStatePath }).catch(() => {});
  } finally {
    saveMemory(cfg, mem);
    await browser.close();
  }
  stats.totalStates = Object.keys(mem.states).length;
  stats.totalActions = Object.values(mem.states).reduce((n, s) => n + Object.keys(s.actions).length, 0);
  return stats;
}

module.exports = { explore };
