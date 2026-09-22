// Playwright harness for the admin /dashboard/ml-review retoken (brief 16
// §12 Q7 lighter pass): overflow at 390/768/1440, failed/empty states, focus
// retention, sort toggle, and - the actual bug this pass fixed - real
// server-side pagination reaching every row instead of only page 1's 20.
// Run with browser_run_code_unsafe { filename }. Needs `next dev` for
// client/web_console on 127.0.0.1:3111. admin.mlReview(page) returns
// Paginated<Deposit> (lib/api.ts), mocked with a real HTTP route (CORS
// headers), same shape as the four gated pages' harnesses.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/ml-review';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 140)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  await page.bringToFront();

  const BRANDS = ['Absolute', 'Wilkins', 'Nature Spring', 'Summit', ''];
  const CONDITIONS = ['perfect', 'perfect', 'imperfect', 'perfect', null];
  // 47 rows at a 20-row mock page size -> 3 pages, deliberately more than one
  // page: the bug this pass fixed was the old code reading `.items` off a
  // Paginated<Deposit> and silently dropping everything past page 1.
  const ALL = Array.from({ length: 47 }, (_, i) => ({
    id: 990 - i, session_id: 200 - (i % 22), brand: BRANDS[i % BRANDS.length],
    volume_ml: [500, 500, 1000, 350, 1500][i % 5], condition: CONDITIONS[i % CONDITIONS.length],
    confidence: [0.3, 0.55, 0.68, 0.42, 0.61][i % 5], credits_awarded: [1, 1, 2, 1, 2][i % 5],
    timestamp: ago(2 + i * 19),
  }));
  const paginate = (all, p, size) => { p = Math.max(1, Number(p) || 1); return { items: all.slice((p - 1) * size, p * size), total: all.length, pages: Math.max(1, Math.ceil(all.length / size)), page: p }; };
  let mode = 'many';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    const pageParam = (u.match(/[?&]page=(\d+)/) || [])[1];
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/ml-review')) {
      if (mode === 'failed') return r.fulfill(json({ error: 'boom' }, 500));
      if (mode === 'empty') return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
      return r.fulfill(json(paginate(ALL, pageParam, 20)));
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
    await page.goto(BASE + '/dashboard/ml-review', { waitUntil: 'load', timeout: 60000 });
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

  const results = {};

  // 1) Standard viewport/theme matrix
  for (const [scheme, w, h, tag] of [['dark', 1440, 900, 'dark-1440'], ['light', 390, 844, 'light-390'], ['light', 768, 1024, 'light-768'], ['dark', 320, 700, 'dark-320']]) {
    await load(scheme, w, h);
    const m = await measure();
    results[tag] = m;
    await page.screenshot({ path: `${OUT}/ours-${tag}.png`, fullPage: tag !== 'dark-1440' });
  }

  // 2) Pagination actually reaches every row (the real bug fixed this pass)
  await load('dark', 1440, 900);
  const p1 = await measure();
  const nextBtn = page.getByRole('button', { name: /next/i });
  await nextBtn.click();
  await page.waitForTimeout(400);
  const p2 = await measure();
  await nextBtn.click();
  await page.waitForTimeout(400);
  const p3 = await measure();
  results.pagination = { p1Rows: p1.rows, p2Rows: p2.rows, p3Rows: p3.rows, totalSeenAcrossPages: p1.rows + p2.rows + p3.rows };
  await page.screenshot({ path: `${OUT}/ours-dark-page3.png` });

  // 3) Focus retention after Next (refocus-guard class of bug on other pages)
  const focusAfterNext = await page.evaluate(() => document.activeElement === document.body);
  results.focusAfterNext = focusAfterNext;

  // 4) Failed state + retry + focus landing
  await load('dark', 1440, 900, 'failed');
  await page.waitForTimeout(300);
  const failedShot = await measure();
  results.failed = failedShot;
  await page.screenshot({ path: `${OUT}/ours-dark-failed.png` });
  mode = 'many';
  const retryBtn = page.getByRole('button', { name: /try again/i });
  await retryBtn.click();
  await page.waitForTimeout(500);
  const afterRetry = await page.evaluate(() => ({ id: document.activeElement?.id, tag: document.activeElement?.tagName }));
  results.afterRetryFocus = afterRetry;

  // 5) Empty state
  await load('light', 1440, 900, 'empty');
  await page.waitForTimeout(300);
  results.empty = await measure();
  await page.screenshot({ path: `${OUT}/ours-light-empty.png` });

  // 6) Sort toggle - Confidence column (default sort asc), full desc/asc/desc cycle
  await load('dark', 1440, 900);
  const confHeader = page.getByRole('columnheader', { name: /confidence/i });
  const firstId = () => page.locator('tbody tr').first().locator('td').first().innerText();
  const desc0 = await firstId();
  await confHeader.click();
  await page.waitForTimeout(200);
  const asc0 = await firstId();
  await confHeader.click();
  await page.waitForTimeout(200);
  const desc1 = await firstId();
  results.sort = { desc0, asc0, desc1, changed: desc0 !== asc0, reverted: desc0 === desc1 };

  results.consoleErrors = errors.slice(0, 10);
  return results;
}
