// Playwright harness for the admin /dashboard/analytics retoken (brief 16
// §12 Q7 lighter pass, dataviz skill loaded first per the brief's table):
// overflow at 390/768/1440, failed/empty/populated states, focus retention,
// and a rendered-colour check that no literal hex leaked into a computed
// style (the actual thing ui-audit.sh's regex can't see - it only reads
// source text). Run with browser_run_code_unsafe { filename }. Needs
// `next dev` for client/web_console on 127.0.0.1:3111. admin.analytics()
// returns Analytics (lib/api.ts), mocked with a real HTTP route.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/analytics';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 140)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  await page.bringToFront();

  const day = (i) => { const d = new Date(); d.setDate(d.getDate() - (29 - i)); return d.toISOString().slice(0, 10); };
  // Mixed sign gain/loss so the zero-reference-line addition actually has
  // something to cross, and a couple of zero-activity days so isEmpty's
  // "all zero" branch stays distinguishable from real activity in the mock.
  const DAYS_MANY = Array.from({ length: 30 }, (_, i) => ({
    date: day(i),
    kwh_consumed: i % 7 === 0 ? 0 : Math.round((1.2 + (i % 5) * 0.8) * 100) / 100,
    credits_issued: i % 7 === 0 ? 0 : (i % 6) + 1,
    gain_loss_php: Math.round((((i % 5) - 2) * 18.4) * 100) / 100,
  }));
  let mode = 'many';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/analytics')) {
      if (mode === 'failed') return r.fulfill(json({ error: 'boom' }, 500));
      if (mode === 'empty') return r.fulfill(json({ days: [] }));
      if (mode === 'allzero') return r.fulfill(json({ days: DAYS_MANY.map((d) => ({ ...d, kwh_consumed: 0, credits_issued: 0, gain_loss_php: 0 })) }));
      return r.fulfill(json({ days: DAYS_MANY }));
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
    await page.goto(BASE + '/dashboard/analytics', { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important} *,*::before,*::after{animation-duration:0.001ms!important;animation-delay:0s!important;transition-duration:0.001ms!important}' });
    await page.waitForTimeout(900);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length;
    return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, overflowingEls: over, title: document.title };
  });

  const results = {};

  for (const [scheme, w, h, tag] of [['dark', 1440, 900, 'dark-1440'], ['light', 390, 844, 'light-390'], ['light', 768, 1024, 'light-768'], ['dark', 320, 700, 'dark-320']]) {
    await load(scheme, w, h);
    results[tag] = await measure();
    await page.screenshot({ path: `${OUT}/ours-${tag}.png`, fullPage: true });
  }

  // Rendered colour check: the Net Gain/Loss total should compute to the
  // token colour, not a stray literal - confirms cssVariablesResolver is
  // actually feeding the .totalValue[data-tone] rule, not just that no hex
  // string exists in source (ui-audit.sh can't see computed style).
  await load('dark', 1440, 900);
  const toneColors = await page.evaluate(() => {
    const vals = [...document.querySelectorAll('main p')].filter((p) => p.className.includes('totalValue'));
    return vals.map((p) => ({ text: p.textContent, tone: p.dataset.tone ?? null, color: getComputedStyle(p).color }));
  });
  results.toneColors = toneColors;

  // Failed state + retry + focus landing
  await load('dark', 1440, 900, 'failed');
  await page.waitForTimeout(300);
  results.failed = await measure();
  await page.screenshot({ path: `${OUT}/ours-dark-failed.png` });
  mode = 'many';
  const retryBtn = page.getByRole('button', { name: /try again/i });
  await retryBtn.click();
  await page.waitForTimeout(700);
  results.afterRetryFocus = await page.evaluate(() => ({ id: document.activeElement?.id, tag: document.activeElement?.tagName }));
  results.afterRetryHasCharts = await page.evaluate(() => document.querySelectorAll('.recharts-wrapper').length);

  // Empty state (no rows at all)
  await load('light', 1440, 900, 'empty');
  await page.waitForTimeout(400);
  results.empty = await measure();
  results.emptyChartCount = await page.evaluate(() => document.querySelectorAll('[class*="emptyChart"]').length);
  await page.screenshot({ path: `${OUT}/ours-light-empty.png` });

  // All-zero state (rows exist, every value is 0 - same isEmpty branch as above)
  await load('light', 1440, 900, 'allzero');
  await page.waitForTimeout(400);
  results.allZeroChartCount = await page.evaluate(() => document.querySelectorAll('[class*="emptyChart"]').length);

  results.consoleErrors = errors.slice(0, 10);
  return results;
}
