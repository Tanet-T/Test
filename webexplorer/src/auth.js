'use strict';
// Logs in through Auth0 (Universal Login, identifier-first, classic Lock, MFA with TOTP)
// and keeps the session in a storage-state file so later runs skip the login.
const fs = require('fs');
const { chromium } = require('playwright');
const { totp } = require('./totp');
const { settle } = require('./page');

const USERNAME = '#username, input[name=username], input[name=email], input[type=email]';
const PASSWORD = '#password, input[name=password], input[type=password]';
const OTP = '#code, input[name=code], input[name=otp], input[autocomplete=one-time-code]';
const SUBMIT = [
  'button[type=submit][name=action]:not([value=decline]):visible',
  'button.auth0-lock-submit:visible',
  'button[type=submit]:visible',
  'input[type=submit]:visible',
].join(', ');

function isAuthUrl(url, cfg) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.host === cfg.baseHost) return false;
  if (u.hostname.endsWith('.auth0.com')) return true;
  return (cfg.auth.auth0Hosts || []).includes(u.host) || (cfg.auth.auth0Hosts || []).includes(u.hostname);
}

async function visible(page, sel) {
  const l = page.locator(sel).first();
  return (await l.count()) > 0 && l.isVisible().catch(() => false);
}

async function isLoggedIn(page, cfg) {
  if (isAuthUrl(page.url(), cfg)) return false;
  if (cfg.auth.loginButtonText) {
    const btn = page.getByRole('button', { name: cfg.auth.loginButtonText })
      .or(page.getByRole('link', { name: cfg.auth.loginButtonText }));
    if (await btn.first().isVisible().catch(() => false)) return false;
  }
  if (cfg.auth.loggedInSelector) return visible(page, cfg.auth.loggedInSelector);
  return true;
}

async function performLogin(page, cfg) {
  const user = process.env[cfg.auth.usernameEnv];
  const pass = process.env[cfg.auth.passwordEnv];
  const secret = process.env[cfg.auth.totpSecretEnv];
  if (!user || !pass) {
    throw new Error(`ต้องตั้ง environment variable ${cfg.auth.usernameEnv} และ ${cfg.auth.passwordEnv} ของบัญชีทดสอบก่อน`);
  }
  if (!isAuthUrl(page.url(), cfg) && cfg.auth.loginButtonText) {
    const btn = page.getByRole('button', { name: cfg.auth.loginButtonText })
      .or(page.getByRole('link', { name: cfg.auth.loginButtonText })).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click();
      await settle(page, cfg);
    }
  }
  const deadline = Date.now() + cfg.auth.timeoutMs;
  let passwordSent = false;
  while (isAuthUrl(page.url(), cfg) && Date.now() < deadline) {
    let acted = false;
    const u = page.locator(USERNAME).first();
    if (await visible(page, USERNAME) && !(await u.inputValue().catch(() => 'x'))) {
      await u.fill(user);
      acted = true;
    }
    if (await visible(page, PASSWORD)) {
      await page.locator(PASSWORD).first().fill(pass);
      passwordSent = true;
      acted = true;
    }
    if (await visible(page, OTP)) {
      if (!secret) throw new Error(`บัญชีนี้เปิด MFA อยู่ ต้องตั้ง ${cfg.auth.totpSecretEnv} (TOTP secret) ด้วย`);
      await page.locator(OTP).first().fill(totp(secret));
      acted = true;
    }
    const consent = page.locator('button[value=accept]:visible').first();
    if (!acted && (await consent.count())) {
      await consent.click();
      await settle(page, cfg);
      continue;
    }
    const err = page.locator('#error-element-password, #error-element-username, .ulp-input-error-message, .auth0-global-message-error').first();
    if (passwordSent && (await err.isVisible().catch(() => false))) {
      throw new Error(`Auth0 ปฏิเสธการล็อกอิน: ${(await err.innerText()).trim()}`);
    }
    const submit = page.locator(SUBMIT).first();
    if (acted && (await submit.count())) {
      await submit.click();
      await settle(page, cfg);
    } else {
      await page.waitForTimeout(500);
    }
  }
  await settle(page, cfg);
  if (isAuthUrl(page.url(), cfg)) throw new Error(`ล็อกอินไม่สำเร็จ ยังค้างที่ ${page.url()}`);
  if (!(await isLoggedIn(page, cfg))) throw new Error('กลับมาที่แอปแล้ว แต่ยังไม่เห็นสถานะล็อกอิน (ตรวจ auth.loggedInSelector)');
  await page.context().storageState({ path: cfg.storageStatePath });
}

// Go to a URL; if the app bounces us to Auth0 (no session or expired), log in and go again.
async function gotoAuthed(page, url, cfg) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: cfg.explore.navTimeoutMs }).catch(() => {});
  await settle(page, cfg);
  if (cfg.auth.enabled && !(await isLoggedIn(page, cfg))) {
    await performLogin(page, cfg);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: cfg.explore.navTimeoutMs }).catch(() => {});
    await settle(page, cfg);
  }
}

async function openBrowser(cfg, { headed = false, fresh = false } = {}) {
  const browser = await chromium.launch({ headless: headed ? false : cfg.headless });
  const opts = { viewport: cfg.viewport, ignoreHTTPSErrors: true };
  if (!fresh && fs.existsSync(cfg.storageStatePath)) opts.storageState = cfg.storageStatePath;
  const context = await browser.newContext(opts);
  return { browser, context };
}

module.exports = { isAuthUrl, isLoggedIn, performLogin, gotoAuthed, openBrowser };
