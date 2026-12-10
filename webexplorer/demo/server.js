'use strict';
// Demo shop + a fake Auth0-style login server, for trying webexplorer locally.
//   app:  http://localhost:4100      auth: http://127.0.0.1:4101 (identifier-first, like Auth0 Universal Login)
//   user: qa@example.com / Passw0rd!
// DEMO_BUG=1 introduces regressions (a broken link and a JS error) to show what a failing test looks like.
const http = require('http');
const { URL } = require('url');

const APP = 'http://localhost:4100';
const AUTH = 'http://127.0.0.1:4101';
const BUG = process.env.DEMO_BUG === '1';
const PRODUCTS = [
  { id: 1, name: 'Coffee Mug', price: 250 },
  { id: 2, name: 'T-Shirt', price: 390 },
  { id: 3, name: 'Notebook', price: 120 },
];

const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => c.split('=')));
const body = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => r(new URLSearchParams(d))); });
const send = (res, html, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(html); };
const redirect = (res, to, headers = {}) => { res.writeHead(302, { location: to, ...headers }); res.end(); };

function layout(title, content, extra = '') {
  return `<!DOCTYPE html><html><head><title>${title} · Demo Shop</title><style>
body{font-family:sans-serif;margin:0}nav{background:#223;padding:10px}nav a{color:#fff;margin-right:14px}
main{padding:20px}.modal{position:fixed;inset:0;background:#0006;display:none;align-items:center;justify-content:center}
.modal.open{display:flex}.modal>div{background:#fff;padding:20px;border-radius:8px}.tab{display:none}.tab.on{display:block}
</style></head><body><nav><a href="/">Home</a><a href="/products">Products</a><a href="${BUG ? '/orderz' : '/orders'}">Orders</a>
<a href="/cart">Cart</a><a href="/settings">Settings</a><a href="/logout">Logout</a></nav><main>${content}</main>${extra}</body></html>`;
}

const app = http.createServer(async (req, res) => {
  const u = new URL(req.url, APP);
  if (u.pathname === '/callback') {
    return redirect(res, u.searchParams.get('state') || '/', { 'set-cookie': 'app_session=ok; Path=/; HttpOnly' });
  }
  if (cookies(req).app_session !== 'ok') {
    return redirect(res, `${AUTH}/authorize?redirect_uri=${encodeURIComponent(APP + '/callback')}&state=${encodeURIComponent(u.pathname)}`);
  }
  const p = u.pathname;
  if (p === '/') return send(res, layout('Home', `<h1>Welcome back</h1><p>Dashboard</p><a href="/products" data-testid="shop-now">Shop now</a> <button id="help-btn" onclick="document.getElementById('help').classList.add('open')">Help</button>`,
    `<div class="modal" id="help"><div role="dialog" aria-label="Help"><h2>Help</h2><p>Need help?</p><button onclick="document.getElementById('help').classList.remove('open')">Close</button> <a href="/contact">Contact us</a></div></div>`));
  if (p === '/products') return send(res, layout('Products', `<h1>Products</h1><ul>${PRODUCTS.map((x) => `<li><a href="/products/${x.id}">${x.name}</a> ${x.price}฿</li>`).join('')}</ul>`));
  const m = p.match(/^\/products\/(\d+)$/);
  if (m) {
    const x = PRODUCTS.find((q) => q.id === Number(m[1]));
    if (!x) return send(res, layout('Not found', '<h1>Not found</h1>'), 404);
    return send(res, layout(x.name, `<h1>Product detail</h1><h2>${x.name}</h2><p>${x.price}฿</p><button onclick="fetch('/api/cart',{method:'POST'}).then(()=>document.getElementById('added').classList.add('open'))">Add to cart</button> <a href="/products">Back to products</a>`,
      `<div class="modal" id="added"><div role="dialog" aria-label="Added to cart"><h2>Added to cart</h2><button onclick="document.getElementById('added').classList.remove('open')">Continue shopping</button> <a href="/cart">Go to cart</a></div></div>`));
  }
  if (p === '/api/cart') { res.writeHead(204); return res.end(); }
  if (p === '/cart') return send(res, layout('Cart', '<h1>Your cart</h1><p>1 item</p><a href="/checkout">Checkout</a> <button>Remove item</button>'));
  if (p === '/checkout' && req.method === 'POST') {
    const f = await body(req);
    if (!f.get('name') || !f.get('email')) return send(res, layout('Checkout', '<h1>Checkout</h1><p>Missing fields</p>'), 400);
    return redirect(res, '/checkout/done');
  }
  if (p === '/checkout') return send(res, layout('Checkout', `<h1>Checkout</h1><form method="post" action="/checkout">
<label>Name <input name="name" required></label><label>Email <input type="email" name="email" required></label>
<label>Address <textarea name="address"></textarea></label><button type="submit">Place order</button></form>`));
  if (p === '/checkout/done') return send(res, layout('Thank you', '<h1>Thank you for your order</h1><a href="/">Back to home</a>'));
  if (p === '/orders') return send(res, layout('Orders', '<h1>Orders</h1><table><tr><td><a href="/orders/1001">#1001</a></td></tr></table>'));
  if (p === '/orders/1001') return send(res, layout('Order', '<h1>Order detail</h1><p>Delivered</p><a href="https://example.com/track" target="_blank">Track parcel</a>'));
  if (p === '/settings') {
    const err = BUG ? '<script>window.addEventListener("load",()=>{ undefinedFunction(); })</script>' : '';
    return send(res, layout('Settings', `<h1>Settings</h1><div role="tablist"><button role="tab" onclick="show('profile')">Profile</button><button role="tab" onclick="show('security')">Security</button></div>
<div class="tab on" id="profile"><h2>Profile</h2><a href="/settings/edit">Edit profile</a></div>
<div class="tab" id="security"><h2>Security</h2><button>Change password</button><button>Delete account</button></div>
<script>function show(id){document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('on',t.id===id))}</script>${err}`));
  }
  if (p === '/settings/edit') return send(res, layout('Edit profile', '<h1>Edit profile</h1><form method="get" action="/settings"><input name="nickname"><button>Save</button></form>'));
  if (p === '/contact') return send(res, layout('Contact', '<h1>Contact</h1><a href="mailto:help@example.com">Email us</a>'));
  if (p === '/logout') return redirect(res, `${AUTH}/v2/logout`, { 'set-cookie': 'app_session=; Path=/; Max-Age=0' });
  return send(res, layout('Not found', '<h1>404 Not found</h1>'), 404);
});

const loginPage = (inner) => `<!DOCTYPE html><html><head><title>Log in | Demo</title></head><body><main><h1>Welcome</h1>${inner}</main></body></html>`;
const auth = http.createServer(async (req, res) => {
  const u = new URL(req.url, AUTH);
  const st = u.searchParams.get('state') || '';
  const cb = u.searchParams.get('redirect_uri') || `${APP}/callback`;
  const back = `${cb}?code=demo&state=${encodeURIComponent(st)}`;
  const q = `redirect_uri=${encodeURIComponent(cb)}&state=${encodeURIComponent(st)}`;
  if (u.pathname === '/authorize') {
    if (cookies(req).auth0 === 'sso') return redirect(res, back);
    return redirect(res, `/u/login/identifier?${q}`);
  }
  if (u.pathname === '/u/login/identifier') {
    if (req.method === 'POST') {
      const f = await body(req);
      return redirect(res, `/u/login/password?${q}&u=${encodeURIComponent(f.get('username') || '')}`);
    }
    return send(res, loginPage(`<form method="post"><input id="username" name="username" type="text"><button type="submit" name="action" value="default">Continue</button></form>`));
  }
  if (u.pathname === '/u/login/password') {
    if (req.method === 'POST') {
      const f = await body(req);
      if (f.get('username') === 'qa@example.com' && f.get('password') === 'Passw0rd!') return redirect(res, back, { 'set-cookie': 'auth0=sso; Path=/' });
      return send(res, loginPage('<div id="error-element-password">Wrong email or password</div>'), 401);
    }
    return send(res, loginPage(`<form method="post"><input type="hidden" name="username" value="${u.searchParams.get('u') || ''}"><input id="password" name="password" type="password"><button type="submit" name="action" value="default">Continue</button></form>`));
  }
  if (u.pathname === '/v2/logout') return send(res, loginPage('<p>Logged out</p>'), 200, { 'set-cookie': 'auth0=; Path=/; Max-Age=0' });
  return send(res, 'not found', 404);
});

app.listen(4100, () => console.log(`demo app  ${APP}${BUG ? '  (DEMO_BUG on)' : ''}`));
auth.listen(4101, () => console.log(`demo auth ${AUTH}`));
