// Is a slow dialog the APP or the BROWSER? Six open/close cycles of the Edit dialog, each with
// the animation-frame gap sampled alongside. If a slow close coincides with a big frame gap,
// the browser was stalled (an occluded window pauses requestAnimationFrame, and Mantine's
// transitions ride on it); if the close is slow with steady frames, the app is at fault.
// Run with browser_run_code_unsafe { filename }; needs `next dev` on 127.0.0.1:3111.
async (page) => {
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  await page.route('**/health', (r) => r.fulfill(json({ status: 'ok', ts: '2026-09-22T09:14:37.000Z' })));
  await page.route('**/api/admin/**', async (r) => {
    const u = r.request().url(); const m = r.request().method();
    try {
      if (m === 'OPTIONS') return await r.fulfill({ status: 204, headers: cors });
      if (u.includes('/events')) { await page.waitForTimeout(25000); return await r.fulfill(json({ seq: 1, events: [] })); }
      if (/\/kiosks\/\d+\/commands/.test(u)) return await r.fulfill(json([]));
      if (/\/api\/admin\/kiosks/.test(u)) return await r.fulfill(json([{ id: 1, name: 'Kiosk-001', location: 'Gate', status: 'online', last_seen_at: new Date().toISOString(), bin_level: 40, api_key: 'ec_test_x' }]));
      if (u.includes('/alerts')) return await r.fulfill(json([]));
      return await r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
    } catch (e) { /* navigated away */ }
  });
  await page.bringToFront(); // an occluded headed window has its animation frames throttled to ~1/s
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { localStorage.setItem('mantine-color-scheme-value', 'dark'); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify({ id: 1, name: 'Ada', email: 'a@b.c', is_admin: true })); document.cookie = 'admin_authed=1; path=/'; });
  await page.goto(BASE + '/dashboard/kiosks/1?mascot=default', { waitUntil: 'load' });
  await page.waitForSelector('h1'); await page.waitForTimeout(2500);

  const cycles = [];
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => {
      window.__gap = 0; window.__run = true; let last = performance.now();
      const tick = () => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - last); last = n; if (window.__run) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.getByRole('button', { name: 'Edit' }).click();
    const open = await page.evaluate(async () => {
      const c = performance.now();
      while (performance.now() - c < 6000) { const a = document.activeElement; if (a && a.closest('[role=dialog]')) return Math.round(performance.now() - c); await new Promise((r) => setTimeout(r, 10)); }
      return null;
    });
    await page.keyboard.press('Escape');
    const close = await page.evaluate(async () => {
      const c = performance.now();
      while (performance.now() - c < 6000) { if (!document.querySelector('[role=dialog]')) return Math.round(performance.now() - c); await new Promise((r) => setTimeout(r, 10)); }
      return null;
    });
    const gap = await page.evaluate(() => { window.__run = false; return Math.round(window.__gap); });
    cycles.push({ openFocusMs: open, closeMs: close, maxFrameGapMs: gap });
    await page.waitForTimeout(600);
  }
  return { cycles, hidden: await page.evaluate(() => document.hidden), visibility: await page.evaluate(() => document.visibilityState) };
}
