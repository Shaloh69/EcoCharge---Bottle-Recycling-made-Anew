// The shell's skip link (added with the kiosks page; it serves every admin page).
// Checks: it is the FIRST Tab stop, it is on screen when focused and off screen when
// not, Enter moves focus into <main>, and the next Tab is the first control in the page.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/kiosks';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b) => ({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  await page.route('**/api/admin/**', async (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.includes('/events')) { if (u.includes('after=-1')) return r.fulfill(json({ seq: 1, events: [] })); await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/api/admin/kiosks')) return r.fulfill(json([{ id: 1, name: 'Kiosk-001', location: 'Gate', status: 'online', last_seen_at: new Date().toISOString(), bin_level: 40 }]));
    if (u.includes('/alerts')) return r.fulfill(json([]));
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });
  const out = {};
  for (const scheme of ['dark', 'light']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify({ id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true })); document.cookie = 'admin_authed=1; path=/'; }, [scheme]);
    await page.goto(BASE + '/dashboard/kiosks?mascot=default', { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(1500);
    const box = () => page.evaluate(() => { const a = document.querySelector('a[href="#main"]'); const b = a.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left) }; });
    const r = { unfocused: await box() };
    await page.keyboard.press('Tab');
    r.firstStop = await page.evaluate(() => document.activeElement.textContent);
    r.focused = await box();
    r.color = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return { fg: c.color, bg: c.backgroundColor }; });
    if (scheme === 'dark') await page.screenshot({ path: `${OUT}/ours-skiplink-focus-dark-1440.png`, clip: { x: 0, y: 0, width: 720, height: 200 } });
    await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    r.afterEnter = await page.evaluate(() => document.activeElement.id + ' ' + document.activeElement.tagName);
    await page.keyboard.press('Tab');
    r.nextStop = await page.evaluate(() => (document.activeElement.textContent || document.activeElement.getAttribute('aria-label') || '').slice(0, 30));
    out[scheme] = r;
  }
  return out;
}
