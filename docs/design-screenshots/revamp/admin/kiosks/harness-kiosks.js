// Playwright harness for the admin /dashboard/kiosks redo (brief 16 §5 gate).
// Run with browser_run_code_unsafe { filename }. Needs `next dev` for
// client/web_console on 127.0.0.1:3111. The live API allows only the deployed
// origins (CORS), so /api/admin is MOCKED here (real shapes from lib/api.ts) and
// a session is seeded. The fleet fixture is chosen to break things: a long name,
// an empty location, an offline kiosk, a FULL bin, an error, a null bin reading,
// an "online" kiosk last seen 400 minutes ago (the stale-status bug), and an
// "online" kiosk whose last_seen_at is NULL (never reported - a real DB state).
// Variants: one kiosk, three (no toolbar), all offline, thirty, empty, failed.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/kiosks';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));

  const FLEET = [
    { id: 1, name: 'Kiosk-001', location: 'UC Lapu-Lapu and Mandaue campus, main gate', status: 'online', last_seen_at: ago(0.1), bin_level: 38 },
    { id: 2, name: 'Kiosk-002 (Library lobby, level 2, east wing, near the reading room)', location: 'Library', status: 'online', last_seen_at: ago(0.5), bin_level: 88 },
    { id: 3, name: 'Kiosk-003 (Staging)', location: 'Engineering annex', status: 'offline', last_seen_at: ago(190), bin_level: null },
    { id: 4, name: 'Kiosk-004', location: 'Gym', status: 'online', last_seen_at: ago(0.2), bin_level: 97 },
    { id: 5, name: 'Kiosk-005', location: 'Cafeteria', status: 'error', last_seen_at: ago(3), bin_level: 12 },
    { id: 6, name: 'Kiosk-006', location: '', status: 'online', last_seen_at: ago(0.3), bin_level: 55 },
    { id: 7, name: 'Kiosk-007', location: 'Dorm A', status: 'online', last_seen_at: ago(400), bin_level: 20 },
    { id: 10, name: 'Kiosk-010', location: 'Registrar', status: 'online', last_seen_at: null, bin_level: null },
  ];
  const MANY = Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, name: `Kiosk-${String(i + 11).padStart(3, '0')}`, location: ['Gym', 'Library', 'Cafeteria', 'Dorm B', 'Registrar'][i % 5], status: i % 9 === 0 ? 'offline' : 'online', last_seen_at: ago(i % 9 === 0 ? 300 : 0.2), bin_level: (i * 7) % 100 }));
  const SETS = {
    full: FLEET,
    slow: FLEET,
    live: FLEET,
    empty: [],
    failed: null,
    one: [FLEET[0]],
    few: [FLEET[0], FLEET[3], FLEET[5]],
    alloff: FLEET.map((k) => ({ ...k, status: 'offline', last_seen_at: ago(300) })),
    many: MANY,
  };
  let mode = 'full';
  let liveSent = false;
  await page.route('**/api/admin/**', async (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.includes('/events')) {
      if (u.includes('after=-1')) return r.fulfill(json({ seq: 1, events: [{ type: 'telemetry', kioskId: 6, binLevel: 57, portData: [] }] }));
      // 'live' mode: a few seconds later the feed says kiosk 4's bin was emptied.
      if (mode === 'live' && !liveSent) { await page.waitForTimeout(4000); liveSent = true; return r.fulfill(json({ seq: 2, events: [{ type: 'telemetry', kioskId: 4, binLevel: 9, portData: [] }] })); }
      await page.waitForTimeout(25000); return r.fulfill(json({ seq: 2, events: [] }));
    }
    if (mode === 'slow') await page.waitForTimeout(2500);
    // a kiosk's own sub-resources (its command log) are not the fleet list: answering them with it once crashed the detail page
    if (/\/kiosks\/\d+\/commands/.test(u)) return r.fulfill(json([]));
    if (u.includes('/api/admin/kiosks')) return SETS[mode] === null ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json(SETS[mode]));
    if (u.includes('/alerts')) return r.fulfill(json([{ type: 'kiosk_offline', kiosk_id: 3, kiosk_name: 'Kiosk-003 (Staging)', message: 'Kiosk-003 (Staging) has not reported in 3 hours', severity: 'high', timestamp: ago(190) }]));
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });

  const load = async (path, scheme, w, h, m = 'full') => {
    mode = m; liveSent = false;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(m === 'slow' ? 500 : 1500);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const cards = [...document.querySelectorAll('a[href^="/dashboard/kiosks/"]')];
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length;
    const grid = document.querySelector('ul');
    const tb = document.querySelector('[class*=toolbar]');
    const box = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    return {
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, cards: cards.length,
      order: cards.map((c) => c.querySelector('h2').textContent.slice(0, 11)),
      pills: cards.map((c) => [...c.querySelectorAll('[class*=pill]')].map((p) => p.textContent).join('+')),
      notes: cards.map((c) => c.querySelector('[class*=binNote]')?.textContent),
      cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
      overflowingEls: over,
      headline: document.querySelector('[class*=headline]')?.textContent,
      chips: [...document.querySelectorAll('[class*=chips] > *')].map((c) => c.textContent),
      count: document.querySelector('[class*=count]')?.textContent,
      toolbar: tb ? [...tb.children].map(box) : null,
      url: location.search,
    };
  });
  const cr = (sel) => page.evaluate((q) => {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    // color-mix() backgrounds compute as color(srgb 0.13 0.12 0.11): channels are 0-1, not 0-255
    const L = (c) => { let m = c.match(/[\d.]+/g).map(Number); if (c.startsWith('color(')) m = m.map((v) => v * 255); return 0.2126 * lin(m[0]) + 0.7152 * lin(m[1]) + 0.0722 * lin(m[2]); };
    const e = document.querySelector(q); if (!e) return null; const c = getComputedStyle(e);
    let el = e, bg = c.backgroundColor; while ((bg === 'rgba(0, 0, 0, 0)' || bg.endsWith(', 0)')) && el.parentElement) { el = el.parentElement; bg = getComputedStyle(el).backgroundColor; }
    const x = L(c.color), y = L(bg);
    return { fg: c.color, bg, ratio: Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 };
  }, sel);

  const res = { shots: {}, review: {} }; const R = res.review;
  for (const scheme of ['dark', 'light']) {
    for (const [k, [w, h]] of Object.entries({ 1440: [1440, 900], 768: [768, 1024], 390: [390, 844] })) {
      await load('/dashboard/kiosks?mascot=default', scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png` });
      res.shots[`${scheme}-${k}`] = await measure();
    }
  }
  await load('/dashboard/kiosks?mascot=default', 'light', 320, 640); await page.screenshot({ path: `${OUT}/ours-light-320.png` }); res.shots['light-320'] = await measure();
  // the states: loading, first-load failure, empty, one kiosk, three (no toolbar), all offline, thirty
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'slow'); await page.screenshot({ path: `${OUT}/ours-loading-dark-1440.png` });
  R.loadingSkeletonH = await page.evaluate(() => Math.round(document.querySelector('[class*=skeletons] > *')?.getBoundingClientRect().height ?? -1));
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'empty'); await page.screenshot({ path: `${OUT}/ours-empty-dark-1440.png` });
  R.empty = { summary: await page.locator('[aria-label="Fleet at a glance"]').count(), text: await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 160)) };
  await load('/dashboard/kiosks?mascot=default', 'light', 390, 844, 'empty'); await page.screenshot({ path: `${OUT}/ours-empty-light-390.png` });
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'failed'); await page.screenshot({ path: `${OUT}/ours-failed-dark-1440.png` });
  R.failedFirst = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 200));
  R.failedFirstHasTryAgain = await page.getByRole('button', { name: 'Try again' }).count();
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'one'); await page.screenshot({ path: `${OUT}/ours-one-dark-1440.png` }); R.one = await measure();
  await load('/dashboard/kiosks?mascot=default', 'light', 1440, 900, 'few'); await page.screenshot({ path: `${OUT}/ours-few-light-1440.png` }); R.few = await measure();
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'alloff'); await page.screenshot({ path: `${OUT}/ours-alloffline-dark-1440.png` }); R.alloff = await measure();
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'many'); await page.screenshot({ path: `${OUT}/ours-many-dark-1440.png` }); R.many = await measure();
  await load('/dashboard/kiosks?mascot=male', 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-egg-dark-1440.png` });
  await load('/dashboard/kiosks?mascot=male', 'light', 390, 844); await page.screenshot({ path: `${OUT}/ours-egg-light-390.png` });

  // interactions: search, filter, sort, no-match and clear, URL state, then open a card
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900);
  R.rendered = { nameOnBadCard: await cr('a[data-attention=bad] h2'), noteOnBadCard: await cr('a[data-attention=bad] [class*=binNote]'), whereOnBadCard: await cr('a[data-attention=bad] p'), pillOffline: await cr('a[data-attention=bad] [class*=pill]'), noteOnWarnCard: await cr('a[data-attention=warn] [class*=binNote]') };
  await page.getByLabel('Filter kiosks').fill('lib'); await page.waitForTimeout(600);
  R.search = await measure();
  await page.getByLabel('Filter kiosks').fill('zzz'); await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/ours-nomatch-dark-1440.png` });
  R.noMatch = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 220));
  await page.getByRole('button', { name: 'Clear the filter' }).click(); await page.waitForTimeout(600);
  R.afterClear = { cards: (await measure()).cards, url: (await measure()).url, inputValue: await page.getByLabel('Filter kiosks').inputValue() };
  await page.locator('[role=radiogroup] label', { hasText: 'Not online' }).click(); await page.waitForTimeout(400);
  R.offlineFilter = await measure();
  await page.screenshot({ path: `${OUT}/ours-filter-notonline-dark-1440.png` });
  await page.locator('[role=radiogroup] label', { hasText: 'All' }).click();
  await page.getByRole('textbox', { name: 'Sort kiosks' }).click(); await page.getByRole('option', { name: 'Name' }).click(); await page.waitForTimeout(400);
  R.sortByName = await measure();
  await page.getByRole('textbox', { name: 'Sort kiosks' }).click(); await page.getByRole('option', { name: 'Last seen' }).click(); await page.waitForTimeout(400);
  R.sortBySeen = await measure();
  // the filter is in the URL: reload it and the same view returns
  await page.goto(BASE + '/dashboard/kiosks?mascot=default&status=offline&sort=name', { waitUntil: 'load' }); await page.waitForTimeout(1500);
  R.urlRestored = { cards: (await measure()).cards, order: (await measure()).order, radios: await page.evaluate(() => [...document.querySelectorAll('[role=radiogroup]')].map((g) => g.querySelector('input:checked')?.value)), sortShown: await page.getByRole('textbox', { name: 'Sort kiosks' }).inputValue() };
  // Back from a kiosk must return to the SAME view (kiosk 3 is offline, so the card is on screen)
  // wait on the URL, not a timer: the first visit to /kiosks/[id] compiles cold in `next dev`
  await page.locator('a[href="/dashboard/kiosks/3"]').first().click();
  await page.waitForURL('**/dashboard/kiosks/3', { timeout: 90000 }); await page.waitForTimeout(800);
  R.opened = page.url().replace(BASE, '');
  await page.goBack(); await page.waitForURL('**/dashboard/kiosks?**', { timeout: 30000 }); await page.waitForTimeout(1500);
  const back = await measure();
  R.afterBack = { url: back.url, cards: back.cards, order: back.order };

  // the ORDER must not move under a reader when live data arrives: kiosk 4's bin is
  // emptied by the feed at ~4 s; its note changes, the order does not.
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900, 'live');
  const before = await measure();
  await page.waitForTimeout(6500);
  const after = await measure();
  R.frozenOrder = { sameOrder: JSON.stringify(before.order) === JSON.stringify(after.order), before: before.order.slice(0, 3), noteOfKiosk4: [before.notes[before.order.indexOf('Kiosk-004')], after.notes[after.order.indexOf('Kiosk-004')]] };
  await page.getByRole('button', { name: 'Refresh' }).click(); await page.waitForTimeout(1200);
  R.afterRefreshOrder = (await measure()).order;

  // keyboard: tab order reaches the toolbar and then the cards
  await load('/dashboard/kiosks?mascot=default', 'light', 1440, 900);
  const stops = []; for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); stops.push(await page.evaluate(() => { const a = document.activeElement; return (a.getAttribute('aria-label') || a.getAttribute('href') || a.tagName).slice(0, 34); })); }
  R.tabStops = stops;
  R.focusRing = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return [c.outlineStyle, c.outlineWidth]; });
  R.cardAria = await page.evaluate(() => document.querySelector('a[data-attention=bad]')?.getAttribute('aria-label'));

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load('/dashboard/kiosks?mascot=default', 'dark', 1440, 900);
  R.reducedMotion = await page.evaluate(() => { const c = document.querySelector('ul > li'); return c ? getComputedStyle(c).animationDuration : null; });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  R.consoleErrors = [...new Set(errors)];
  return res;
}
