// Playwright harness for the admin /dashboard/alerts redo (brief 16 §5 gate) - PART 1:
// the six standard shots (dark/light x 1440/768/390), 320, and the measurements
// (overflow, rendered contrast, hit-test, column alignment).
// Run with browser_run_code_unsafe { filename }. Needs `next dev` for
// client/web_console on 127.0.0.1:3111. The live API allows only the deployed
// origins (CORS), so /api/admin is MOCKED (real shapes from lib/api.ts and the
// wording of server/server_main/src/routes/admin.ts GET /alerts) and a session is seeded.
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
  await page.route('**/api/admin/**', async (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.includes('/events')) {
      if (u.includes('after=-1')) return r.fulfill(json({ seq: 1, events: [{ type: 'telemetry', kioskId: 1, binLevel: 38, portData: [] }] }));
      await page.waitForTimeout(25000); return r.fulfill(json({ seq: 2, events: [] }));
    }
    if (mode === 'slow') await page.waitForTimeout(2500);
    if (u.includes('/api/admin/kiosks')) return r.fulfill(json(FLEET));
    if (u.includes('/alerts')) { const set = mode === 'slow' ? SETS.mixed : SETS[mode]; return set === null ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json(set)); }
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
  const measure = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length;
    const rows = [...document.querySelectorAll('[role=row]')].filter((r) => !r.querySelector('[role=columnheader]'));
    const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    return {
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, overflowingEls: over, rows: rows.length,
      order: rows.map((r) => r.querySelector('a')?.textContent.slice(0, 12) + '|' + r.querySelector('[class*=pill]')?.textContent),
      headline: document.querySelector('[class*=headline], [class*=clear]')?.textContent,
      chips: [...document.querySelectorAll('[class*=chips] > *')].map((c) => c.textContent.replace(/\s+/g, ' ')),
      checked: document.querySelector('[class*=checked]')?.textContent,
      summary: box(document.querySelector('[aria-label="Alerts at a glance"]')),
      feed: box(document.querySelector('[aria-label="Open alerts"]')),
      title: document.title,
    };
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
      await load('/dashboard/alerts?mascot=default', scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png` });
      res.shots[`${scheme}-${k}`] = await measure();
    }
  }
  await load('/dashboard/alerts?mascot=default', 'light', 320, 640); await page.screenshot({ path: `${OUT}/ours-light-320.png` }); res.shots['light-320'] = await measure();
  // rendered contrast, both themes (a token check cannot see what Mantine paints)
  for (const scheme of ['dark', 'light']) {
    await load('/dashboard/alerts?mascot=default', scheme, 1440, 900);
    R['contrast-' + scheme] = {
      headlineNumber: await cr('[class*=big]'),
      headlineWords: await cr('[class*=bigWords]'),
      sentence: await cr('[class*=sentence]'),
      checked: await cr('[class*=checked]'),
      pillBad: await cr('[class*=row][data-tone=bad] [class*=pill]'),
      pillWarn: await cr('[class*=row][data-tone=warn] [class*=pill]'),
      linkOnBad: await cr('[class*=row][data-tone=bad] a'),
      titleOnBad: await cr('[class*=row][data-tone=bad] [class*=title]'),
      detailOnBad: await cr('[class*=row][data-tone=bad] [class*=detail]'),
      whenOnBad: await cr('[class*=row][data-tone=bad] [class*=when]'),
      atOnBad: await cr('[class*=row][data-tone=bad] [class*=at]'),
      subOnBad: await cr('[class*=row][data-tone=bad] [class*=sub]'),
      detailOnWarn: await cr('[class*=row][data-tone=warn] [class*=detail]'),
      note: await cr('[class*=notes] dd'),
      noteLabel: await cr('[class*=notes] dt'),
      headLabel: await cr('[role=columnheader]'),
    };
  }
  // Design review found the stretched .link::after covering EVERY text element in the
  // row, not just empty space, so nothing but the kiosk name could be selected or
  // copied. Fixed: .sub/.what/.since get position:relative so text stays on top
  // (selectable, and a click there does nothing rather than navigating); the empty
  // space around them still hits the link. Both halves of that trade-off, verified:
  await load('/dashboard/alerts?mascot=default', 'dark', 1440, 900);
  R.hit = await page.evaluate(() => {
    const row = document.querySelector('[class*=row][data-tone=bad]');
    const since = row.querySelector('[class*=since]').getBoundingClientRect();
    const onText = document.elementFromPoint(since.left + 20, since.top + 10);
    const b = row.getBoundingClientRect();
    const onEmptySpace = document.elementFromPoint(b.left + b.width - 40, b.top + b.height - 6);
    return {
      textStaysUnclickable: onText?.tagName !== 'A',
      textCursor: getComputedStyle(onText).cursor,
      emptySpaceHitsLink: onEmptySpace?.tagName === 'A',
      emptySpaceHref: onEmptySpace?.getAttribute('href'),
    };
  });
  res.errors = errors;
  return res;
}
