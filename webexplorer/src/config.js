'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  baseUrl: 'http://localhost:3000',
  startPath: '/',
  // Hosts the explorer may navigate inside. Defaults to the host of baseUrl.
  allowedHosts: [],
  dataDir: '.wx',
  headless: true,
  viewport: { width: 1366, height: 850 },
  auth: {
    enabled: true,
    // Auth0 hosts. *.auth0.com is always recognised; add your custom domain here (e.g. "login.example.com").
    auth0Hosts: [],
    // Text of the app's own "Log in" button, if the app shows a landing page before redirecting to Auth0.
    loginButtonText: null,
    // Optional CSS selector that only exists when logged in (e.g. "[data-testid=user-menu]").
    loggedInSelector: null,
    usernameEnv: 'WX_USERNAME',
    passwordEnv: 'WX_PASSWORD',
    totpSecretEnv: 'WX_TOTP_SECRET',
    timeoutMs: 30000,
  },
  explore: {
    maxStates: 60,
    maxActionsPerState: 40,
    maxReachDepth: 6,
    // How many links leading to the same URL pattern (e.g. /products/:id) to try per page.
    samePatternLimit: 2,
    // Max extra views (tabs, wizard steps...) learned for one URL.
    maxViewsPerPage: 6,
    settleMs: 400,
    navTimeoutMs: 20000,
    fillForms: true,
    keepQueryParams: [],
    // Buttons/links whose name or href matches one of these are never clicked.
    denyPatterns: [
      'log ?out', 'sign ?out', 'ออกจากระบบ',
      'delete', 'remove', 'destroy', 'deactivate', 'unsubscribe', 'ลบ', 'ยกเลิกบัญชี',
    ],
    // Values to type into form fields, by field name/id. Unlisted fields get sensible test data.
    formData: {},
  },
  test: {
    journeys: true,
    edges: true,
    // Links the explorer did not click because the same link was already clicked on another page.
    includeInferredLinks: false,
    failOnConsoleError: true,
    failOnPageError: true,
    failOnHttp5xx: true,
    failOnHttp4xxPage: true,
    ignoreConsolePatterns: [],
  },
};

function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(a, b) {
  if (!isPlainObject(b)) return b === undefined ? a : b;
  const out = { ...a };
  for (const k of Object.keys(b)) {
    out[k] = isPlainObject(a && a[k]) ? deepMerge(a[k], b[k]) : b[k];
  }
  return out;
}

function loadConfig(file) {
  const p = path.resolve(file || 'wx.config.json');
  if (!fs.existsSync(p)) {
    throw new Error(`ไม่พบไฟล์ config: ${p}\nคัดลอก wx.config.example.json เป็น wx.config.json แล้วแก้ baseUrl ก่อน`);
  }
  const cfg = deepMerge(DEFAULTS, JSON.parse(fs.readFileSync(p, 'utf8')));
  if (process.env.WX_BASE_URL) cfg.baseUrl = process.env.WX_BASE_URL;
  cfg.configDir = path.dirname(p);
  cfg.dataDir = path.resolve(cfg.configDir, cfg.dataDir);
  const base = new URL(cfg.baseUrl);
  cfg.baseHost = base.host;
  if (!cfg.allowedHosts.length) cfg.allowedHosts = [base.host];
  cfg.startUrl = new URL(cfg.startPath, cfg.baseUrl).href;
  cfg.storageStatePath = path.join(cfg.dataDir, 'auth-state.json');
  cfg.memoryPath = path.join(cfg.dataDir, 'site-map.json');
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  return cfg;
}

module.exports = { loadConfig, DEFAULTS };
