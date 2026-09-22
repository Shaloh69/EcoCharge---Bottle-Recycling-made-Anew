// Playwright harness for /dashboard/sessions - PART 2: the states core didn't
// cover (empty, failed-to-load, filtered-to-nothing), both themes at 1440.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/sessions';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  await page.bringToFront();

  const ONE = [{ id: 1, user_id: 1, kiosk_id: 1, started_at: ago(20), ended_at: null, user: { name: 'Ada Reyes', email: 'ada@ecocharge.example' }, kiosk: { name: 'Kiosk-001' } }];
  const SETS = { empty: [], failed: null, one: ONE };
  let mode = 'empty';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/sessions')) { const set = SETS[mode]; return set === null ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json(set)); }
    if (u.includes('/alerts')) return r.fulfill(json([]));
    if (u.includes('/kiosks')) return r.fulfill(json([]));
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });

  const load = async (scheme, m) => {
    mode = m;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + '/dashboard/sessions', { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important} *,*::before,*::after{animation-duration:0.001ms!important;animation-delay:0s!important;transition-duration:0.001ms!important}' });
    await page.waitForTimeout(700);
  };

  for (const scheme of ['dark', 'light']) {
    await load(scheme, 'empty');
    await page.screenshot({ path: `${OUT}/ours-${scheme}-empty.png` });
    await load(scheme, 'failed');
    await page.screenshot({ path: `${OUT}/ours-${scheme}-failed.png` });
  }

  // Filtered-to-nothing: one real session, search for something that matches none.
  await load('dark', 'one');
  await page.fill('input[aria-label="Filter sessions"]', 'zzz-nomatch');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/ours-dark-filtered-empty.png` });
  const clearWorks = await page.evaluate(() => document.body.textContent.includes('No session matches that.'));

  return { clearWorks };
}
