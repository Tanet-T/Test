#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('../src/config');

const HELP = `webexplorer (wx) — เรียนรู้เว็บแอปเอง แล้วใช้ทดสอบก่อนปล่อยให้ผู้ใช้

คำสั่ง:
  wx login     ล็อกอินผ่าน Auth0 แล้วเก็บ session ไว้ (ใช้ --headed เพื่อดูหน้าจอ)
  wx explore   เดินสำรวจทุกหน้า กดทุกปุ่ม จำว่าแต่ละปุ่มพาไปไหน (รันซ้ำได้: จะเรียนรู้เฉพาะของใหม่)
  wx test      ทดสอบตามที่จำไว้ ได้รายงาน HTML + JUnit; exit code 1 ถ้ามีข้อผิดพลาด
  wx map       สร้างหน้า HTML แสดงแผนที่ทุกหน้าและทุกปุ่ม
  wx show      สรุปสิ่งที่จำไว้ในเทอร์มินัล
  wx forget    ลบความจำทั้งหมด (เริ่มเรียนรู้ใหม่)

ตัวเลือก:
  --config <file>     ไฟล์ config (ค่าเริ่มต้น wx.config.json)
  --headed            เปิดเบราว์เซอร์ให้เห็น
  --refresh           (explore) กดทุกปุ่มใหม่หมด ไม่ใช้ผลเดิม
  --max-states <n>    (explore) จำนวนหน้าสูงสุดที่จะเดิน
  --only journeys|edges  (test) รันเฉพาะแบบเส้นทาง หรือเฉพาะทีละปุ่ม

Environment: WX_USERNAME, WX_PASSWORD, WX_TOTP_SECRET (ถ้ามี MFA), WX_BASE_URL (ทับ baseUrl)
`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (['config', 'maxStates', 'only'].includes(k)) out[k] = argv[++i];
    else out[k] = true;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (!cmd || args.help || cmd === 'help') { console.log(HELP); return 0; }
  const cfg = loadConfig(args.config);

  switch (cmd) {
    case 'login': {
      const { openBrowser, performLogin, isLoggedIn } = require('../src/auth');
      const { settle } = require('../src/page');
      const { browser, context } = await openBrowser(cfg, { headed: args.headed, fresh: true });
      try {
        const page = await context.newPage();
        await page.goto(cfg.startUrl, { waitUntil: 'domcontentloaded' });
        await settle(page, cfg);
        if (!(await isLoggedIn(page, cfg))) await performLogin(page, cfg);
        await context.storageState({ path: cfg.storageStatePath });
        console.log(`✓ ล็อกอินสำเร็จ อยู่ที่ ${page.url()}\n  เก็บ session ไว้ที่ ${cfg.storageStatePath}`);
      } finally { await browser.close(); }
      return 0;
    }
    case 'explore': {
      const { explore } = require('../src/explorer');
      const s = await explore(cfg, { headed: args.headed, refresh: args.refresh, maxStates: args.maxStates && Number(args.maxStates) });
      console.log(`\n✓ สำรวจเสร็จ: เดิน ${s.visited} หน้า, เจอหน้าใหม่ ${s.newStates}, ลองกดใหม่ ${s.newActions} ปุ่ม, ปุ่มหายไป ${s.removedActions}`);
      console.log(`  ความจำตอนนี้: ${s.totalStates} หน้า / ${s.totalActions} ปุ่ม → ${cfg.memoryPath}`);
      if (s.problems) console.log(`  ⚠ ระหว่างสำรวจพบ error ${s.problems} จุด (ดูใน "wx map")`);
      return 0;
    }
    case 'test': {
      const { runTests } = require('../src/tester');
      const { summary, files } = await runTests(cfg, { headed: args.headed, only: args.only });
      console.log(`\n${summary.failed ? '✗ ไม่ผ่าน' : '✓ ผ่าน'}: ${summary.passed}/${summary.total} ผ่าน, ${summary.failed} ไม่ผ่าน, ${summary.warnings} ควรดู`);
      console.log(`  รายงาน: ${files.html}\n  JUnit:  ${files.junit}`);
      return summary.failed ? 1 : 0;
    }
    case 'map': {
      const { loadMemory } = require('../src/memory');
      const { mapHtml } = require('../src/report');
      const out = path.join(cfg.dataDir, 'site-map.html');
      fs.writeFileSync(out, mapHtml(loadMemory(cfg)));
      console.log(`✓ แผนที่: ${out}`);
      return 0;
    }
    case 'show': {
      const { loadMemory } = require('../src/memory');
      const mem = loadMemory(cfg);
      for (const s of Object.values(mem.states)) {
        console.log(`\n${s.key === mem.startKey ? '🏠 ' : ''}${s.label}  [${s.key}]`);
        for (const a of Object.values(s.actions)) {
          const r = a.result;
          const to = r.type === 'navigate' ? `→ ${mem.states[r.to] ? mem.states[r.to].label : r.to}` : r.type === 'skipped' ? `⊘ ${r.reason}` : r.type === 'same' ? '↺' : `${r.type} ${r.url || r.detail || ''}`;
          console.log(`   ${a.label}  ${to}`);
        }
      }
      return 0;
    }
    case 'forget':
      fs.rmSync(cfg.memoryPath, { force: true });
      fs.rmSync(path.join(cfg.dataDir, 'shots'), { recursive: true, force: true });
      console.log('✓ ลบความจำแล้ว');
      return 0;
    default:
      console.log(HELP);
      return 2;
  }
}

main().then((code) => process.exit(code), (e) => {
  console.error(`✗ ${e.message}`);
  if (process.env.WX_DEBUG) console.error(e.stack);
  process.exit(2);
});
