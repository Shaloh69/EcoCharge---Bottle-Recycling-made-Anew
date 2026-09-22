// Playwright harness for the admin /dashboard/alerts redo - PART 2: every state and
// interaction. Same mock and same setup as harness-alerts-core.js (needs `next dev`
// for client/web_console on 127.0.0.1:3111). Every check writes down which output
// would distinguish pass from fail, and reads it.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/alerts';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  await page.bringToFront();

  const FLEET = [
    { id: 1, name: 'Kiosk-001', location: 'UC Lapu-Lapu and Mandaue campus, main gate', status: 'online', last_seen_at: ago(0.1), bin_level: 38 },
    { id: 2, name: 'Kiosk-002', location: 'Library', status: 'online', last_seen_at: ago(0.5), bin_level: 88 },
    { id: 3, name: 'Kiosk-003 (Staging)', location: 'Engineering annex', status: 'offline', last_seen_at: ago(190), bin_level: null },
    { id: 4, name: 'Kiosk-004', location: 'Gym', status: 'online', last_seen_at: ago(0.2), bin_level: 97 },
    { id: 7, name: 'Kiosk-007 (Library lobby, level 2, east wing, near the reading room)', location: 'Dorm A', status: 'online', last_seen_at: ago(400), bin_level: 84 },
    { id: 10, name: 'Kiosk-010', location: 'Registrar', status: 'online', last_seen_at: null, bin_level: null },
  ];
  const off = (id, name, min) => ({ type: 'offline', kiosk_id: id, kiosk_name: name, message: `Kiosk "${name}" has been offline for more than 2 minutes`, severity: 'high', timestamp: ago(min) });
  const bin = (id, name, pct, min, sev) => ({ type: 'bin_full', kiosk_id: id, kiosk_name: name, message: `Kiosk "${name}" bin level is at ${pct}%`, severity: sev, timestamp: ago(min) });
  const SETS = {
    mixed: [bin(4, 'Kiosk-004', 97, 0.2, 'critical'), off(3, 'Kiosk-003 (Staging)', 190), bin(2, 'Kiosk-002', 88, 0.5, 'medium')],
    one: [off(3, 'Kiosk-003 (Staging)', 190)],
    clear: [],
    many: [
      bin(4, 'Kiosk-004', 97, 0.2, 'critical'), off(3, 'Kiosk-003 (Staging)', 190), off(10, 'Kiosk-010', 4000),
      off(7, 'Kiosk-007 (Library lobby, level 2, east wing, near the reading room)', 400),
      bin(7, 'Kiosk-007 (Library lobby, level 2, east wing, near the reading room)', 84, 400, 'medium'),
      bin(2, 'Kiosk-002', 88, 0.5, 'medium'),
      { type: 'overcurrent', kiosk_id: 1, kiosk_name: 'Kiosk-001', message: 'Port 4 tripped: 16.2 A', severity: 'critical', timestamp: ago(3) },
    ],
    failed: null,
  };
  let mode = 'mixed';
  let alertCalls = 0;
  await page.route('**/api/admin/**', async (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.includes('/events')) {
      if (u.includes('after=-1')) return r.fulfill(json({ seq: 1, events: [{ type: 'telemetry', kioskId: 1, binLevel: 38, portData: [] }] }));
      await page.waitForTimeout(25000); return r.fulfill(json({ seq: 2, events: [] }));
    }
    if (mode === 'slow') await page.waitForTimeout(2500);
    if (/\/kiosks\/\d+\/commands/.test(u)) return r.fulfill(json([]));
    if (u.includes('/api/admin/kiosks')) return r.fulfill(json(FLEET));
    if (u.includes('/alerts')) { alertCalls++; const set = mode === 'slow' ? SETS.mixed : SETS[mode]; return set === null ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json(set)); }
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });

  const load = async (path, scheme, w, h, m = 'mixed') => {
    mode = m;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(m === 'slow' ? 500 : 1800);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const rows = () => page.evaluate(() => [...document.querySelectorAll('[role=row]')].filter((r) => !r.querySelector('[role=columnheader]')).map((r) => ({
    kiosk: r.querySelector('a')?.textContent.slice(0, 24), sev: r.querySelector('[class*=pill]')?.textContent,
    title: r.querySelector('[class*=title]')?.textContent, detail: r.querySelector('[class*=detail]')?.textContent, since: r.querySelector('[class*=when]')?.textContent,
    at: r.querySelector('[class*="_at__"]')?.textContent ?? null, sub: r.querySelector('[class*=sub]')?.textContent })));
  const main = () => page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 260));
  const noOverflow = () => page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: innerWidth, over: [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length }));

  const res = { review: {} }; const R = res.review;

  // ---- states -----------------------------------------------------------------
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'slow'); await page.screenshot({ path: `${OUT}/ours-loading-dark-1440.png` });
  R.loading = { skeletons: await page.locator('[class*=mantine-Skeleton], .mantine-Skeleton-root').count(), text: await main() };
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'clear'); await page.screenshot({ path: `${OUT}/ours-clear-dark-1440.png` });
  R.clear = { text: await main(), rows: (await rows()).length, tabTitle: await page.title(), bandTone: await page.evaluate(() => document.querySelector('[aria-label="Alerts at a glance"]').getAttribute('data-tone')) };
  await load('/dashboard/alerts?mascot=default', 'light', 390, 844, 'clear'); await page.screenshot({ path: `${OUT}/ours-clear-light-390.png` }); R.clear390 = await noOverflow();
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'failed'); await page.screenshot({ path: `${OUT}/ours-failed-dark-1440.png` });
  R.failedFirst = { text: await main(), tryAgain: await page.getByRole('button', { name: 'Try again' }).count() };
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'one'); await page.screenshot({ path: `${OUT}/ours-one-dark-1440.png` });
  R.one = { rows: await rows(), toolbar: await page.getByLabel('Filter alerts').count(), text: await main() };
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'many'); await page.screenshot({ path: `${OUT}/ours-many-dark-1440.png`, fullPage: true });
  R.many = { rows: await rows(), toolbar: await page.getByLabel('Filter alerts').count(), overflow: await noOverflow() };
  await load('/dashboard/alerts?mascot=default', 'light', 390, 844, 'many'); await page.screenshot({ path: `${OUT}/ours-many-light-390.png`, fullPage: true }); R.many390 = await noOverflow();
  await load('/dashboard/alerts?mascot=male', 'light', 1440, 900); await page.screenshot({ path: `${OUT}/ours-egg-light-1440.png` });
  R.eggMascot = await page.evaluate(() => [...document.querySelectorAll('[data-mascot]')].map((m) => m.getAttribute('data-mascot')));
  await load('/dashboard/alerts?mascot=male', 'dark', 390, 844); await page.screenshot({ path: `${OUT}/ours-egg-dark-390.png` });

  // ---- filter, search, URL state (7 alerts, so the toolbar shows) ------------
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'many');
  await page.locator('[role=radiogroup] label', { hasText: 'Not reporting' }).click(); await page.waitForTimeout(500);
  R.filterOffline = { url: await page.evaluate(() => location.search), rows: (await rows()).map((r) => r.kiosk + '|' + r.title), count: await page.locator('p[aria-live=polite]').first().textContent() };
  await page.screenshot({ path: `${OUT}/ours-filter-offline-dark-1440.png` });
  await page.locator('[role=radiogroup] label', { hasText: 'Bins' }).click(); await page.waitForTimeout(500);
  R.filterBins = { rows: (await rows()).map((r) => r.kiosk + '|' + r.title) };
  await page.locator('[role=radiogroup] label', { hasText: 'All' }).click(); await page.waitForTimeout(400);
  await page.getByLabel('Filter alerts').fill('lib'); await page.waitForTimeout(700);
  R.search = { rows: (await rows()).map((r) => r.kiosk + '|' + r.title), url: await page.evaluate(() => location.search) };
  await page.getByLabel('Filter alerts').fill('zzz'); await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/ours-nomatch-dark-1440.png` });
  R.noMatch = await main();
  await page.getByRole('button', { name: 'Clear the filter' }).click(); await page.waitForTimeout(700);
  R.afterClear = { rows: (await rows()).length, url: await page.evaluate(() => location.search), input: await page.getByLabel('Filter alerts').inputValue() };
  // the URL restores the same view
  await page.goto(BASE + '/dashboard/alerts?mascot=default&type=offline&q=kiosk-00', { waitUntil: 'load' }); await page.waitForTimeout(1800);
  R.urlRestored = { rows: (await rows()).map((r) => r.kiosk), radio: await page.evaluate(() => document.querySelector('[aria-label="Kind of alert"] input:checked')?.value), input: await page.getByLabel('Filter alerts').inputValue() };
  // a hidden filter must not hide alerts: with only 3 alerts the toolbar is gone, so ?type= is ignored
  await load('/dashboard/alerts?mascot=default&type=offline', 'dark', 1440, 900, 'mixed');
  R.hiddenFilterIgnored = { toolbar: await page.getByLabel('Filter alerts').count(), rows: (await rows()).length };
  await load('/dashboard/alerts?mascot=default&type=bogus', 'dark', 1440, 900, 'many'); R.bogusType = { rows: (await rows()).length, radio: await page.evaluate(() => document.querySelector('[aria-label="Kind of alert"] input:checked')?.value) };

  // ---- refresh, and a refresh that fails ------------------------------------
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'mixed');
  const before = alertCalls;
  await page.getByRole('button', { name: 'Refresh' }).click(); await page.waitForTimeout(1200);
  R.refreshSentRequest = { alertCallsBefore: before, after: alertCalls, checked: await page.locator('[class*=checked]').textContent() };
  mode = 'failed';
  await page.getByRole('button', { name: 'Refresh' }).click(); await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/ours-failed-later-dark-1440.png` });
  R.failedLater = { banner: await page.locator('[role=alert]', { hasText: "couldn't refresh" }).innerText().catch(() => null), rows: (await rows()).length, checked: await page.locator('[class*=checked]').textContent() };
  mode = 'mixed';
  await page.getByRole('button', { name: 'Try again' }).first().click(); await page.waitForTimeout(1200);
  R.recovered = { banner: await page.locator('[role=alert]', { hasText: "couldn't refresh" }).count(), checked: await page.locator('[class*=checked]').textContent() };

  // ---- keyboard: the row's link takes the focus, its ring is on the whole row ---
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'mixed');
  await page.evaluate(() => document.querySelector('[class*=row] a').focus());
  R.focus = await page.evaluate(() => { const a = document.activeElement; const ps = getComputedStyle(a, '::after'); return { tag: a.tagName, href: a.getAttribute('href'), afterOutline: ps.outlineStyle + ' ' + ps.outlineWidth, ownOutline: getComputedStyle(a).outlineStyle }; });
  await page.screenshot({ path: `${OUT}/ours-focus-dark-1440.png` });
  await page.keyboard.press('Enter'); await page.waitForURL('**/dashboard/kiosks/4', { timeout: 30000 }).catch(() => {});
  R.enterOpens = await page.evaluate(() => location.pathname);
  // Back returns to the alerts page with its title restored
  await page.goBack({ waitUntil: 'load' }); await page.waitForTimeout(1500);
  R.back = { path: await page.evaluate(() => location.pathname), title: await page.title() };

  // ---- reduced motion: the ambient pulse and entrance stop ---------------------
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'mixed');
  R.motionOn = await page.evaluate(() => ({ beat: getComputedStyle(document.querySelector('[class*=beat]')).animationDuration, iter: getComputedStyle(document.querySelector('[class*=beat]')).animationIterationCount }));
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(300);
  R.motionReduced = await page.evaluate(() => ({ beat: getComputedStyle(document.querySelector('[class*=beat]')).animationDuration, iter: getComputedStyle(document.querySelector('[class*=beat]')).animationIterationCount }));
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // ---- the accessibility tree of the feed ------------------------------------
  R.aria = await page.getByRole('table', { name: 'Open alerts' }).ariaSnapshot();

  // ---- the wording of every kind, from the 'many' set --------------------------
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900, 'many');
  R.wording = await rows();
  res.errors = errors;
  return res;
}
