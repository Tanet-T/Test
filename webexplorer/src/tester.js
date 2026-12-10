'use strict';
// Replays what the explorer learned and checks the app still behaves the same:
//  - journeys: click through from the first page to each last page, in one go
//  - edges:    every remembered button still exists and still leads to the same place
// Any console error, JS exception, 5xx or 404 page along the way is a failure too.
const fs = require('fs');
const path = require('path');
const { snapshot, performStep, attachMonitor, matchesState, normalizeUrl, problemsOf, shortHash, describe } = require('./page');
const { gotoAuthed, openBrowser, isAuthUrl } = require('./auth');
const { loadMemory, reachState, buildJourneys } = require('./memory');
const { writeReports } = require('./report');

function expectedText(mem, key) {
  const s = mem.states[key];
  return s ? `${s.label} (${s.key})` : key;
}

async function failShot(page, runDir, name) {
  const rel = path.join('shots', `${shortHash(name + Date.now())}.png`);
  await page.screenshot({ path: path.join(runDir, rel) }).catch(() => {});
  return rel;
}

async function runTests(cfg, opts = {}) {
  const log = opts.log || console.log;
  const mem = loadMemory(cfg);
  if (!mem.startKey) throw new Error('ยังไม่มีความจำ ต้องรัน "wx explore" ก่อน');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = path.join(cfg.dataDir, 'runs', stamp);
  fs.mkdirSync(path.join(runDir, 'shots'), { recursive: true });
  const { browser, context } = await openBrowser(cfg, { headed: opts.headed });
  const page = await context.newPage();
  const mon = attachMonitor(page, cfg);
  const results = [];
  const t0 = Date.now();

  const record = async (r) => {
    if (r.status === 'failed') r.screenshot = await failShot(page, runDir, r.name);
    results.push(r);
    const icon = { passed: '✓', failed: '✗', warning: '!' }[r.status] || '-';
    log(`${icon} ${r.name}${r.status === 'failed' ? `\n    ${r.problems.join('\n    ')}` : ''}`);
  };

  try {
    const doJourneys = opts.only ? opts.only === 'journeys' : cfg.test.journeys;
    const doEdges = opts.only ? opts.only === 'edges' : cfg.test.edges;

    if (doJourneys) {
      const journeys = buildJourneys(mem);
      log(`\n== Journeys: เดินจากหน้าแรกไปหน้าสุดท้าย (${journeys.length} เส้นทาง) ==`);
      for (const j of journeys) {
        const started = Date.now();
        const r = { kind: 'journey', name: `เส้นทาง: ${mem.states[mem.startKey].label} ⇒ ${j.name}`, steps: [], problems: [] };
        mon.reset();
        await gotoAuthed(page, mem.states[mem.startKey].url, cfg);
        r.problems.push(...problemsOf(mon.take(), cfg));
        for (const step of j.steps) {
          const res = await performStep(page, step.spec, cfg);
          if (res.popup) await res.popup.close().catch(() => {});
          const snap = await snapshot(page, cfg);
          const ok = res.ok && matchesState(snap, mem.states[step.to]);
          const errs = problemsOf(mon.take(), cfg);
          r.steps.push({ action: describe(step.spec), expected: mem.states[step.to].label, actual: snap.urlKey, ok: ok && !errs.length });
          if (!res.ok) r.problems.push(`ขั้นที่ ${r.steps.length}: ${res.detail}`);
          else if (!ok) r.problems.push(`ขั้นที่ ${r.steps.length}: กด ${describe(step.spec)} ควรไป ${expectedText(mem, step.to)} แต่ไปที่ ${snap.baseKey}`);
          r.problems.push(...errs.map((e) => `ขั้นที่ ${r.steps.length}: ${e}`));
          if (!ok) break;
        }
        r.status = r.problems.length ? 'failed' : 'passed';
        r.ms = Date.now() - started;
        await record(r);
      }
    }

    if (doEdges) {
      log('\n== ทดสอบทุกปุ่มที่จำไว้ ==');
      for (const st of Object.values(mem.states)) {
        const actions = Object.values(st.actions).filter((a) => ['navigate', 'same', 'newtab'].includes(a.result.type) && (!a.inferred || cfg.test.includeInferredLinks));
        if (!actions.length) continue;
        for (const a of actions) {
          const started = Date.now();
          const r = { kind: 'edge', page: st.label, name: `${st.label}: ${a.label}`, problems: [] };
          mon.reset();
          if (!(await reachState(page, st, mem, cfg))) {
            r.problems.push(`เข้าหน้า ${expectedText(mem, st.key)} ไม่ได้ (ตอนนี้อยู่ที่ ${page.url()})`);
          } else {
            const before = await snapshot(page, cfg);
            const unknown = before.items.filter((i) => !st.actions[i.key] && !st.itemKeys.includes(i.key));
            if (unknown.length) r.note = `มีปุ่มใหม่ที่ยังไม่ได้เรียนรู้: ${unknown.slice(0, 5).map(describe).join(', ')}`;
            mon.take();
            const res = await performStep(page, a.spec, cfg);
            if (!res.ok) {
              r.problems.push(res.detail || res.error);
            } else if (a.result.type === 'newtab') {
              if (!res.popup) r.problems.push('ควรเปิดแท็บใหม่ แต่ไม่เปิด');
              else {
                await res.popup.waitForLoadState('domcontentloaded').catch(() => {});
                const u = res.popup.url();
                if (a.result.urlKey && normalizeUrl(u, cfg) !== a.result.urlKey) r.problems.push(`แท็บใหม่ควรเป็น ${a.result.urlKey} แต่เป็น ${u}`);
                await res.popup.close().catch(() => {});
              }
            } else {
              const after = await snapshot(page, cfg);
              const want = a.result.type === 'same' ? st : mem.states[a.result.to];
              if (isAuthUrl(after.url, cfg)) r.problems.push('ถูกเด้งไปหน้าล็อกอิน (session หลุด/สิทธิ์ไม่พอ)');
              else if (want && !matchesState(after, want)) {
                r.problems.push(`ควรไป ${expectedText(mem, want.key)} แต่ไปที่ ${after.baseKey}${after.h1 ? ` ("${after.h1}")` : ''}`);
              }
            }
            r.problems.push(...problemsOf(mon.take(), cfg));
          }
          r.status = r.problems.length ? 'failed' : r.note ? 'warning' : 'passed';
          r.ms = Date.now() - started;
          await record(r);
        }
      }
    }
  } finally {
    await browser.close();
  }

  const summary = {
    startedAt: new Date(t0).toISOString(),
    durationMs: Date.now() - t0,
    baseUrl: cfg.baseUrl,
    total: results.length,
    passed: results.filter((r) => r.status === 'passed').length,
    warnings: results.filter((r) => r.status === 'warning').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
  const files = writeReports(runDir, summary, results);
  return { summary, results, runDir, files };
}

module.exports = { runTests };
