'use strict';
const fs = require('fs');
const path = require('path');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
:root{--bg:#f6f7f9;--card:#fff;--ink:#1d2330;--mute:#677085;--line:#e3e6ec;--ok:#1f8a4c;--bad:#c62f2f;--warn:#b7791f;--accent:#3557d4}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,"Noto Sans Thai",sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:1100px;margin:0 auto;padding:28px 20px 60px}h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:28px 0 10px}
.mute{color:var(--mute)}.tiles{display:flex;gap:12px;flex-wrap:wrap;margin:18px 0}
.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 18px;min-width:130px}
.tile b{display:block;font-size:26px}.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:10px 0}
.card.failed{border-left:4px solid var(--bad)}.card.passed{border-left:4px solid var(--ok)}.card.warning{border-left:4px solid var(--warn)}
.card h3{font-size:15px;margin:0}ul{margin:6px 0 0;padding-left:20px}code{font-size:13px;background:#eef0f4;padding:1px 5px;border-radius:4px}
img.shot{max-width:100%;max-height:420px;object-fit:cover;object-position:top;border:1px solid var(--line);border-radius:6px;margin-top:10px}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
details summary{cursor:pointer;color:var(--accent)}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}
.pill{display:inline-block;font-size:12px;padding:1px 8px;border-radius:99px;background:#eef0f4;color:var(--mute);margin-left:6px}
`;

function card(r) {
  const steps = r.steps && r.steps.length
    ? `<details><summary>${r.steps.length} ขั้นตอน</summary><table><tr><th></th><th>กด</th><th>ควรไป</th><th>ไปจริง</th></tr>${r.steps.map((s) => `<tr><td>${s.ok ? '✓' : '✗'}</td><td>${esc(s.action)}</td><td>${esc(s.expected)}</td><td><code>${esc(s.actual)}</code></td></tr>`).join('')}</table></details>`
    : '';
  return `<div class="card ${r.status}"><h3>${{ passed: '✓', failed: '✗', warning: '!' }[r.status]} ${esc(r.name)} <span class="pill">${(r.ms / 1000).toFixed(1)}s</span></h3>
${r.problems.length ? `<ul class="bad">${r.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
${r.note ? `<p class="warn">${esc(r.note)}</p>` : ''}${steps}
${r.screenshot ? `<img class="shot" src="${esc(r.screenshot)}" alt="screenshot ตอนพัง">` : ''}</div>`;
}

function htmlReport(summary, results) {
  const failed = results.filter((r) => r.status === 'failed');
  const rest = results.filter((r) => r.status !== 'failed');
  const verdict = summary.failed ? '<span class="bad">ยังไม่พร้อมปล่อย</span>' : '<span class="ok">พร้อมปล่อย</span>';
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ผลทดสอบ ${esc(summary.baseUrl)}</title><style>${CSS}</style></head><body><main>
<h1>ผลทดสอบก่อนปล่อย: ${verdict}</h1>
<div class="mute">${esc(summary.baseUrl)} · ${esc(new Date(summary.startedAt).toLocaleString('th-TH'))} · ใช้เวลา ${(summary.durationMs / 1000).toFixed(0)} วินาที</div>
<div class="tiles"><div class="tile"><b>${summary.total}</b>ทั้งหมด</div><div class="tile ok"><b>${summary.passed}</b>ผ่าน</div>
<div class="tile bad"><b>${summary.failed}</b>ไม่ผ่าน</div><div class="tile warn"><b>${summary.warnings}</b>ควรดู</div></div>
${failed.length ? `<h2 class="bad">ไม่ผ่าน (${failed.length})</h2>${failed.map(card).join('')}` : ''}
<h2>รายการอื่น (${rest.length})</h2>${rest.map(card).join('')}
</main></body></html>`;
}

function junit(summary, results) {
  const cases = results.map((r) => {
    const name = esc(r.name);
    const cls = r.kind === 'journey' ? 'journeys' : esc(`edges.${r.page}`);
    const fail = r.status === 'failed' ? `<failure message="${esc(r.problems[0] || 'failed')}">${esc(r.problems.join('\n'))}</failure>` : '';
    return `  <testcase classname="${cls}" name="${name}" time="${(r.ms / 1000).toFixed(2)}">${fail}</testcase>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="webexplorer" tests="${summary.total}" failures="${summary.failed}" time="${(summary.durationMs / 1000).toFixed(1)}">\n${cases.join('\n')}\n</testsuite>\n`;
}

function writeReports(runDir, summary, results) {
  const files = {
    html: path.join(runDir, 'report.html'),
    json: path.join(runDir, 'results.json'),
    junit: path.join(runDir, 'junit.xml'),
  };
  fs.writeFileSync(files.html, htmlReport(summary, results));
  fs.writeFileSync(files.json, JSON.stringify({ summary, results }, null, 2));
  fs.writeFileSync(files.junit, junit(summary, results));
  return files;
}

// A browsable picture of what the explorer remembers: every page, its buttons, and where they go.
function mapHtml(mem) {
  const states = Object.values(mem.states);
  const ids = new Map(states.map((s, i) => [s.key, `S${i}`]));
  const lines = ['flowchart LR'];
  for (const s of states) lines.push(`  ${ids.get(s.key)}["${s.label.replace(/["\[\]]/g, "'").slice(0, 40)}"]`);
  // Only the path each page was first found by: the full graph (nav bar on every page) is unreadable.
  for (const s of states) {
    if (s.via && ids.has(s.via.from)) {
      lines.push(`  ${ids.get(s.via.from)} -->|"${(s.via.spec.name || s.via.spec.key).replace(/["|\[\]]/g, "'").slice(0, 24)}"| ${ids.get(s.key)}`);
    }
  }
  const res = (a) => {
    const r = a.result;
    if (r.type === 'navigate') return `→ <a href="#${ids.get(r.to)}">${esc(mem.states[r.to] ? mem.states[r.to].label : r.to)}</a>`;
    return esc({ same: '↺ หน้าเดิม', newtab: `⧉ แท็บใหม่ ${r.url}`, external: `↗ ${r.url}`, auth: '🔒 หน้าล็อกอิน', skipped: `⊘ ข้าม: ${r.reason}`, error: `✗ ${r.detail || r.error}` }[r.type] || r.type);
  };
  const cards = states.map((s) => `<div class="card" id="${ids.get(s.key)}"><h3>${esc(s.label)}${s.key === mem.startKey ? '<span class="pill">หน้าแรก</span>' : ''}<span class="pill">${esc(s.kind)}</span></h3>
<div class="mute"><code>${esc(s.key)}</code></div>${s.shot ? `<img class="shot" src="${esc(s.shot)}" loading="lazy">` : ''}
<table>${Object.values(s.actions).map((a) => `<tr><td>${esc(a.label)}</td><td>${res(a)}</td></tr>`).join('')}</table></div>`).join('');
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>แผนที่เว็บ ${esc(mem.baseUrl)}</title><style>${CSS}</style></head><body><main>
<h1>แผนที่ที่เรียนรู้ไว้</h1><div class="mute">${esc(mem.baseUrl)} · ${states.length} หน้า · อัปเดต ${esc(new Date(mem.updatedAt).toLocaleString('th-TH'))}</div>
<h2>แผนภาพ</h2><pre class="mermaid card">${esc(lines.join('\n'))}</pre>
<h2>ทุกหน้า</h2><div class="grid">${cards}</div></main>
<script type="module">import m from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';m.initialize({startOnLoad:true});</script>
</body></html>`;
}

module.exports = { writeReports, mapHtml };
