// Playwright harness for the admin /dashboard/charging redo (brief 16 §5 gate):
// the six standard shots (dark/light x 1440/768/390), 320, measurements
// (overflow, rendered contrast, sort toggle, REAL server status filter,
// server pagination), and the empty/failed states. Run with
// browser_run_code_unsafe { filename }. Needs `next dev` for client/web_console
// on 127.0.0.1:3111. admin.charging(page,status) returns Paginated<ChargingSession>
// (lib/api.ts), so /api/admin/charging is mocked with one real HTTP route
// (CORS headers), honouring ?status= for real, server-paginated 15/page.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/charging';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 140)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  await page.bringToFront();

  const USERS = [{ name: 'Ada Reyes', email: 'ada@ecocharge.example' }, { name: 'Marco Dizon', email: 'marco.d@ecocharge.example' }, { name: 'Liza Santos', email: 'liza.santos@ecocharge.example' }, null];
  const KIOSKS = [{ name: 'Kiosk-001' }, { name: 'Kiosk-002' }, null];
  const STATUSES = ['completed', 'completed', 'active', 'interrupted', 'error'];
  const ALL = Array.from({ length: 28 }, (_, i) => {
    const status = STATUSES[i % STATUSES.length];
    const startedMin = 8 + i * 41;
    return {
      id: 500 - i, user_id: (i % USERS.length) + 1, kiosk_id: (i % KIOSKS.length) + 1, port_number: (i % 4) + 1,
      credits_used: [2, 4, 6, 1, 3][i % 5], duration_seconds: status === 'active' ? 0 : [600, 1500, 2700, 300, 900][i % 5],
      watt_snapshot: 214.6, status, started_at: ago(startedMin), ended_at: status === 'active' ? null : ago(startedMin - 12),
      user: USERS[i % USERS.length], kiosk: KIOSKS[i % KIOSKS.length],
    };
  });
  const paginate = (all, p, size) => { p = Math.max(1, Number(p) || 1); return { items: all.slice((p - 1) * size, p * size), total: all.length, pages: Math.max(1, Math.ceil(all.length / size)), page: p }; };
  let mode = 'many';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    const pageParam = (u.match(/[?&]page=(\d+)/) || [])[1];
    const statusParam = (u.match(/[?&]status=([a-z]+)/) || [])[1];
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/charging')) {
      if (mode === 'failed') return r.fulfill(json({ error: 'boom' }, 500));
      if (mode === 'empty') return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
      const set = statusParam ? ALL.filter((c) => c.status === statusParam) : ALL;
      return r.fulfill(json(paginate(set, pageParam, 15)));
    }
    if (u.includes('/alerts')) return r.fulfill(json([]));
    if (u.includes('/kiosks')) return r.fulfill(json([]));
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });

  const load = async (scheme, w, h, m = 'many') => {
    mode = m;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + '/dashboard/charging', { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important} *,*::before,*::after{animation-duration:0.001ms!important;animation-delay:0s!important;transition-duration:0.001ms!important}' });
    await page.waitForTimeout(700);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length;
    const rows = [...document.querySelectorAll('tbody tr')];
    return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, overflowingEls: over, rows: rows.length, title: document.title };
  });
  const cr = (sel) => page.evaluate((q) => {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = (c) => { let m = c.match(/[\d.]+/g).map(Number); if (c.startsWith('color(')) m = m.map((v) => v * 255); return 0.2126 * lin(m[0]) + 0.7152 * lin(m[1]) + 0.0722 * lin(m[2]); };
    const e = document.querySelector(q); if (!e) return null; const c = getComputedStyle(e);
    let el = e, bg = c.backgroundColor; while ((bg === 'rgba(0, 0, 0, 0)' || bg.endsWith(', 0)')) && el.parentElement) { el = el.parentElement; bg = getComputedStyle(el).backgroundColor; }
    const x = L(c.color), y = L(bg);
    return { fg: c.color, bg, ratio: Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 };
  }, sel);

  const res = { shots: {}, review: {} }; const R = res.review;
  for (const scheme of ['dark', 'light']) {
    for (const [k, [w, h]] of Object.entries({ 1440: [1440, 900], 768: [768, 1024], 390: [390, 844] })) {
      await load(scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png` });
      res.shots[`${scheme}-${k}`] = await measure();
    }
  }
  await load('light', 320, 640); await page.screenshot({ path: `${OUT}/ours-light-320.png` }); res.shots['light-320'] = await measure();

  for (const scheme of ['dark', 'light']) {
    await load(scheme, 1440, 900);
    R['contrast-' + scheme] = {
      title: await cr('h1'), headerCell: await cr('th'), bodyText: await cr('tbody td'), kioskLink: await cr('tbody a'),
      pillActive: await cr('[class*=pill][data-tone=ok]'), pillError: await cr('[class*=pill][data-tone=bad]'),
      pillInterrupted: await cr('[class*=pill][data-tone=warn]'), pillCompleted: await cr('[class*=pill]:not([data-tone=ok]):not([data-tone=bad]):not([data-tone=warn])'),
      credits: await cr('[class*=credits]'), select: await cr('[aria-label="Filter by status"]'), count: await cr('[class*=count]'),
    };
  }

  // Sort toggle (Credits: 5 distinct values, unlikely to tie with the
  // default Started-desc order - Port ties too often against it to be a
  // reliable "did the click do anything" check).
  await load('dark', 1440, 900);
  const firstDesc = await page.evaluate(() => document.querySelectorAll('tbody tr')[0]?.textContent);
  await page.click('th button:has-text("Credits")');
  await page.waitForTimeout(150);
  const firstAsc = await page.evaluate(() => document.querySelectorAll('tbody tr')[0]?.textContent);
  R.sortToggle = { changed: firstDesc !== firstAsc };

  // REAL server-side status filter: choosing "Active" must fire ?status=active.
  await load('dark', 1440, 900);
  const reqPromise = page.waitForRequest((req) => req.url().includes('/api/admin/charging') && req.url().includes('status=active'), { timeout: 5000 }).then(() => true).catch(() => false);
  await page.click('[aria-label="Filter by status"]');
  await page.getByRole('option', { name: 'Active', exact: true }).click();
  R.statusFilter = { realServerRequest: await reqPromise };
  await page.waitForTimeout(300);
  R.statusFilter.rowsAllActive = await page.evaluate(() => [...document.querySelectorAll('tbody tr')].every((r) => r.textContent.includes('Active')));
  R.statusFilter.count = await page.evaluate(() => document.querySelector('[class*=count]')?.textContent);

  // Server pagination on the unfiltered log.
  await load('dark', 1440, 900);
  const pageReq = page.waitForRequest((req) => req.url().includes('/api/admin/charging?page=2'), { timeout: 5000 }).then(() => true).catch(() => false);
  await page.click('button[aria-label="Next page"]');
  R.pagination = { realServerRequest: await pageReq };

  // Focus retention after Next (the Deposits bug class).
  await load('dark', 1440, 900);
  await page.focus('button[aria-label="Next page"]');
  await page.click('button[aria-label="Next page"]');
  await page.waitForTimeout(500);
  R.focusAfterNext = await page.evaluate(() => document.activeElement === document.body);

  // Empty and failed states, both themes.
  for (const scheme of ['dark', 'light']) {
    await load(scheme, 1440, 900, 'empty');
    await page.screenshot({ path: `${OUT}/ours-${scheme}-empty.png` });
    await load(scheme, 1440, 900, 'failed');
    await page.screenshot({ path: `${OUT}/ours-${scheme}-failed.png` });
  }

  res.errors = errors;
  return res;
}
