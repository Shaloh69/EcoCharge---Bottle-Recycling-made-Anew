async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  let S = {}; const deletes = [];

  await page.route(API + '/**', async (route) => {
    const r = route.request(); const u = r.url();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const j = (b, st = 200) => route.fulfill({ status: st, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'DELETE' && u.includes('/api/kiosk/sessions/')) { deletes.push(u.split('/').pop()); return j({ ended: true }); }
    if (u.includes('/users/me/credits')) return S.creditsFail ? j({ error: 'x' }, 500) : j({ credit_balance: S.credits ?? 7 });
    if (u.includes('/api/kiosk/tariff')) return j({ tiers: [], minutes_per_credit: 5, max_charging_seconds: 3600 });
    return j({});
  });

  await page.setViewportSize({ width: 1080, height: 1920 });
  const guard = async () => { const e = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]); if (e[0] !== 1080 || e[1] !== 1920 || Math.abs(e[2] - 1) > 0.01) throw new Error('bad viewport ' + e); };
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 110)); });
  const seed = async (extra = {}) => {
    await page.goto(BASE + '/__seed'); await page.waitForTimeout(400);
    await page.evaluate((x) => { sessionStorage.clear(); sessionStorage.setItem('token', 'demo.kiosk.token'); sessionStorage.setItem('session', '999'); sessionStorage.setItem('user', JSON.stringify({ id: 7, name: 'Maria Santos', credit_balance: 5 })); for (const [k, v] of Object.entries(x)) sessionStorage.setItem(k, v); }, extra);
  };
  const shot = async (name) => { await guard(); await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); await page.screenshot({ path: OUT + 'receipt/' + name + '.png', animations: 'disabled' }); };
  const state = () => page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, rows: [...document.querySelectorAll('dl > div')].map((d) => d.innerText.replace(/\s+/g, ' ')), note: document.querySelector('main > p')?.textContent, keys: Object.keys(sessionStorage) }));
  const R = {};

  S = {}; await seed({ lastDeposit: JSON.stringify({ credits_awarded: 2, deposit_id: 77 }) });
  await page.goto(BASE + '/receipt/credit'); await page.waitForTimeout(2500);
  R.credit = await state(); await shot('receipt-credit');

  S = { creditsFail: true }; await seed({});
  await page.goto(BASE + '/receipt/credit'); await page.waitForTimeout(2500);
  R.creditMissing = await state(); await shot('receipt-credit-missing-figures');

  S = {}; const started = new Date(Date.now() - 60000).toISOString();
  await seed({ chargingSession: JSON.stringify({ id: 5, port_number: 3, credits_used: 2, duration_seconds: 600, status: 'active', started_at: started }) });
  await page.goto(BASE + '/receipt/charge?station=3'); await page.waitForTimeout(2500);
  R.charge = await state(); await shot('receipt-charge');

  // Left alone: the countdown takes it home.
  const t0 = Date.now();
  await page.waitForURL('**/start**', { timeout: 20000 });
  R.homeAfterMs = Date.now() - t0 + 2500;
  R.keysAtStart = await page.evaluate(() => Object.keys(sessionStorage));
  R.deletes = deletes; R.errs = errs;
  return R;
}
