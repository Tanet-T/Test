'use strict';
// Everything that looks at or acts on a live page: finding clickable elements,
// fingerprinting the page, clicking, filling forms and watching for errors.
const crypto = require('crypto');

const SELECTOR = [
  'a[href]', 'button', 'input[type=submit]', 'input[type=button]', 'input[type=image]',
  '[role=button]', '[role=link]', '[role=tab]', '[role=menuitem]', '[role=option]',
  '[role=switch]', 'summary', '[onclick]',
].join(',');

// Runs inside the browser. With `mark` it tags the element whose key equals `mark`
// (so the same naming logic is used to record and to replay); otherwise it lists elements.
function collectInPage({ selector, mark }) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.01;
  };
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const dialogs = [...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog[open],[aria-modal=true]')].filter(visible);
  const scope = dialogs.length ? dialogs[dialogs.length - 1] : document;
  let dialogName = null;
  if (dialogs.length) {
    const lb = scope.getAttribute('aria-labelledby');
    dialogName = clean(
      scope.getAttribute('aria-label') ||
      (lb && document.getElementById(lb) && document.getElementById(lb).innerText) ||
      (scope.querySelector('h1,h2,h3,h4') && scope.querySelector('h1,h2,h3,h4').innerText) ||
      'dialog',
    ).slice(0, 60);
  }
  const counts = {};
  const items = [];
  if (mark) document.querySelectorAll('[data-wx-target]').forEach((e) => e.removeAttribute('data-wx-target'));
  for (const el of scope.querySelectorAll(selector)) {
    const outer = el.parentElement && el.parentElement.closest(selector);
    if (outer && (scope === document || scope.contains(outer))) continue; // nested clickable: keep the outer one
    if (!visible(el)) continue;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const role = el.getAttribute('role') ||
      (tag === 'a' ? 'link' : ['button', 'input', 'summary'].includes(tag) ? 'button' : 'clickable');
    const lb = el.getAttribute('aria-labelledby');
    const img = el.querySelector('img[alt]');
    const name = clean(
      el.getAttribute('aria-label') ||
      (lb && document.getElementById(lb) && document.getElementById(lb).innerText) ||
      el.innerText || el.value || el.getAttribute('title') || (img && img.alt) || '',
    ).slice(0, 80);
    const testid = el.getAttribute('data-testid') || el.getAttribute('data-test') ||
      el.getAttribute('data-cy') || el.getAttribute('data-qa') || null;
    const rawId = el.id;
    const id = rawId && /^[A-Za-z][\w-]*$/.test(rawId) && !/\d{4,}/.test(rawId) &&
      !/^(radix|headlessui|react|mui|ember)/i.test(rawId) ? rawId : null;
    const form = el.closest('form');
    const submit = !!form && ((tag === 'button' && (type === '' || type === 'submit')) || (tag === 'input' && type === 'submit'));
    const base = testid ? `testid=${testid}` : id ? `#${id}` : `${role}:${name}`;
    counts[base] = (counts[base] === undefined ? -1 : counts[base]) + 1;
    const key = base + (counts[base] ? `[${counts[base]}]` : '');
    if (mark) {
      if (key === mark) {
        el.setAttribute('data-wx-target', '1');
        return { marked: true };
      }
      continue;
    }
    items.push({
      key, role, name, tag, testid, id, submit,
      inForm: !!form,
      href: tag === 'a' ? el.getAttribute('href') : null,
      absHref: tag === 'a' ? el.href : null,
      download: tag === 'a' && el.hasAttribute('download'),
    });
  }
  if (mark) return { marked: false };
  const h1 = document.querySelector('h1');
  return { dialogName, items, title: document.title, h1: h1 ? clean(h1.innerText).slice(0, 80) : '' };
}

function normalizeUrl(u, cfg) {
  const x = new URL(u);
  const isId = (s) => /^\d+$/.test(s) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ||
    /^[0-9a-f]{16,}$/i.test(s) ||
    (/^[A-Za-z0-9_-]{20,}$/.test(s) && /\d/.test(s));
  const p = x.pathname.split('/').map((s) => (isId(s) ? ':id' : s)).join('/') || '/';
  let k = (x.host === cfg.baseHost ? '' : x.host) + p;
  const keep = (cfg.explore.keepQueryParams || []).filter((q) => x.searchParams.has(q));
  if (keep.length) k += '?' + keep.map((q) => `${q}=${x.searchParams.get(q)}`).join('&');
  if (x.hash.startsWith('#/')) k += x.hash.split('?')[0];
  return k;
}

function shortHash(s) {
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);
}

function similarity(aKeys, bKeys) {
  const a = new Set(aKeys);
  const b = new Set(bKeys);
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const k of a) if (b.has(k)) inter++;
  return inter / (a.size + b.size - inter);
}

async function snapshot(page, cfg) {
  const url = page.url();
  let c;
  try {
    c = await page.evaluate(collectInPage, { selector: SELECTOR, mark: null });
  } catch {
    c = { items: [], dialogName: null, title: '', h1: '' };
  }
  const urlKey = /^https?:/.test(url) ? normalizeUrl(url, cfg) : url;
  const baseKey = urlKey + (c.dialogName ? ` ⧉ ${c.dialogName}` : '');
  return { url, urlKey, baseKey, dialogName: c.dialogName, title: c.title, h1: c.h1, items: c.items, itemKeys: c.items.map((i) => i.key) };
}

// Does the live page (snap) look like the remembered state st?
function matchesState(snap, st) {
  if (snap.baseKey !== st.baseKey) return false;
  if (st.kind === 'view') return similarity(snap.itemKeys, st.itemKeys) >= 0.5;
  return true;
}

async function settle(page, cfg) {
  await page.waitForTimeout(250);
  await page.waitForLoadState('domcontentloaded', { timeout: cfg.explore.navTimeoutMs }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(cfg.explore.settleMs);
}

function testValueFor(f, cfg) {
  const fd = cfg.explore.formData || {};
  for (const k of [f.name, f.id]) if (k && fd[k] !== undefined) return String(fd[k]);
  const hint = `${f.name} ${f.id} ${f.placeholder} ${f.autocomplete} ${f.label}`.toLowerCase();
  switch (f.type) {
    case 'email': return 'qa.tester@example.com';
    case 'password': return 'Test-Passw0rd!';
    case 'number': case 'range': return f.min || '1';
    case 'tel': return '0812345678';
    case 'url': return 'https://example.com';
    case 'date': return '2026-01-15';
    case 'datetime-local': return '2026-01-15T10:00';
    case 'time': return '10:00';
    case 'month': return '2026-01';
    case 'color': return '#336699';
    default: break;
  }
  if (/mail/.test(hint)) return 'qa.tester@example.com';
  if (/phone|tel|mobile|เบอร์/.test(hint)) return '0812345678';
  if (/zip|postal|ไปรษณีย์/.test(hint)) return '10110';
  if (/first/.test(hint)) return 'QA';
  if (/last|sur/.test(hint)) return 'Tester';
  if (/name|ชื่อ/.test(hint)) return 'QA Tester';
  if (/address|ที่อยู่/.test(hint)) return '123 Test Road';
  if (/city|เมือง/.test(hint)) return 'Bangkok';
  if (/search|ค้นหา/.test(hint)) return 'test';
  if (f.tag === 'textarea') return 'Automated test by webexplorer';
  return 'test';
}

// Fills the empty fields of the form that contains `loc`, so submit buttons go somewhere.
async function fillForm(loc, cfg) {
  const form = loc.locator('xpath=ancestor::form[1]');
  const fields = form.locator('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=file]):not([disabled]):not([readonly]), textarea:not([disabled]), select:not([disabled])');
  const n = await fields.count();
  let filled = 0;
  for (let i = 0; i < n; i++) {
    const f = fields.nth(i);
    if (!(await f.isVisible().catch(() => false))) continue;
    const info = await f.evaluate((e) => {
      const lbl = e.labels && e.labels[0] ? e.labels[0].innerText : '';
      return {
        tag: e.tagName.toLowerCase(), type: (e.getAttribute('type') || 'text').toLowerCase(),
        name: e.name || '', id: e.id || '', placeholder: e.placeholder || '', label: lbl,
        autocomplete: e.getAttribute('autocomplete') || '', value: e.value, checked: e.checked,
        required: e.required, min: e.getAttribute('min') || '', options: e.options ? e.options.length : 0,
      };
    });
    try {
      if (info.type === 'checkbox') {
        if (info.required && !info.checked) { await f.check(); filled++; }
      } else if (info.type === 'radio') {
        if (info.name && !(await form.locator(`input[type=radio][name="${info.name}"]:checked`).count())) { await f.check(); filled++; }
      } else if (info.tag === 'select') {
        if (!info.value && info.options > 1) { await f.selectOption({ index: 1 }); filled++; }
      } else if (!info.value) {
        await f.fill(testValueFor(info, cfg));
        filled++;
      }
    } catch { /* field refused the value: leave it */ }
  }
  return filled;
}

// Click the element remembered as `spec` on the current page.
async function performStep(page, spec, cfg) {
  const r = await page.evaluate(collectInPage, { selector: SELECTOR, mark: spec.key }).catch((e) => ({ marked: false, err: e.message }));
  if (!r.marked) return { ok: false, error: 'element-not-found', detail: `หาไม่เจอ: ${describe(spec)}` };
  const loc = page.locator('[data-wx-target="1"]').first();
  let formFilled = 0;
  if (spec.inForm && cfg.explore.fillForms) formFilled = await fillForm(loc, cfg).catch(() => 0);
  let popup = null;
  const onPage = (p) => { popup = p; };
  page.context().on('page', onPage);
  page.once('dialog', (d) => d.accept().catch(() => {}));
  try {
    await loc.click({ timeout: 5000 });
  } catch (e) {
    page.context().off('page', onPage);
    return { ok: false, error: 'click-failed', detail: e.message.split('\n')[0] };
  }
  await settle(page, cfg);
  page.context().off('page', onPage);
  return { ok: true, popup, formFilled };
}

function describe(spec) {
  const what = spec.role === 'link' ? 'ลิงก์' : 'ปุ่ม';
  return `${what} "${spec.name || spec.testid || spec.id || spec.key}"`;
}

// Collects console errors, uncaught exceptions and bad HTTP responses between reset() calls.
function attachMonitor(page, cfg) {
  const ignore = (cfg.test.ignoreConsolePatterns || []).map((p) => new RegExp(p, 'i'));
  const bucket = { consoleErrors: [], pageErrors: [], http5xx: [], http4xxPage: [] };
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/status of (4|5)\d\d/.test(t)) return; // already reported by the response listener
    if (!ignore.some((re) => re.test(t))) bucket.consoleErrors.push(t.slice(0, 300));
  });
  page.on('pageerror', (e) => bucket.pageErrors.push(String(e.message || e).slice(0, 300)));
  page.on('response', (res) => {
    const s = res.status();
    if (s >= 500) bucket.http5xx.push(`${s} ${res.request().method()} ${res.url()}`);
    else if (s >= 400 && res.request().isNavigationRequest() && res.frame() === page.mainFrame()) {
      bucket.http4xxPage.push(`${s} ${res.url()}`);
    }
  });
  return {
    bucket,
    reset() { for (const k of Object.keys(bucket)) bucket[k] = []; },
    take() {
      const copy = {};
      for (const k of Object.keys(bucket)) if (bucket[k].length) copy[k] = [...bucket[k]];
      for (const k of Object.keys(bucket)) bucket[k] = [];
      return copy;
    },
  };
}

function problemsOf(obs, cfg) {
  const out = [];
  const t = cfg.test;
  if (t.failOnConsoleError && obs.consoleErrors) out.push(...obs.consoleErrors.map((e) => `Console error: ${e}`));
  if (t.failOnPageError && obs.pageErrors) out.push(...obs.pageErrors.map((e) => `JavaScript exception: ${e}`));
  if (t.failOnHttp5xx && obs.http5xx) out.push(...obs.http5xx.map((e) => `Server error: ${e}`));
  if (t.failOnHttp4xxPage && obs.http4xxPage) out.push(...obs.http4xxPage.map((e) => `Page not found/forbidden: ${e}`));
  return out;
}

module.exports = {
  SELECTOR, collectInPage, normalizeUrl, shortHash, similarity, snapshot, matchesState,
  settle, fillForm, performStep, describe, attachMonitor, problemsOf,
};
