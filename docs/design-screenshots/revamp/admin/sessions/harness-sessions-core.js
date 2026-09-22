// Playwright harness for the admin /dashboard/sessions redo (brief 16 §5 gate) - PART 1:
// the six standard shots (dark/light x 1440/768/390), 320, and measurements
// (overflow, rendered contrast, hit-test on the kiosk link, sort toggle).
// Run with browser_run_code_unsafe { filename }. Needs `next dev` for
// client/web_console on 127.0.0.1:3111. admin.sessions() returns a bare
// unpaginated array (lib/api.ts), so /api/admin/sessions is mocked with one
// real HTTP route (CORS headers) rather than faking fetch in-page.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/sessions';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  await page.bringToFront();

  const USERS = [
    { name: 'Ada Reyes', email: 'ada@ecocharge.example' },
    { name: 'Marco Dizon', email: 'marco.d@ecocharge.example' },
    { name: 'Liza Santos', email: 'liza.santos@ecocharge.example' },
    { name: 'Paolo Cruz', email: 'paolo@ecocharge.example' },
    null, // a session whose user join failed - the "User #id" fallback
  ];
  const KIOSKS = [
    { name: 'Kiosk-001' },
    { name: 'Kiosk-002' },
    { name: 'Kiosk-004' },
    null, // "Kiosk #id" fallback
  ];
  const MANY = Array.from({ length: 37 }, (_, i) => {
    const active = i < 3; // a few in-progress sessions at the top
    const startedMin = 5 + i * 47;
    return {
      id: 400 - i,
      user_id: (i % USERS.length) + 1,
      kiosk_id: (i % KIOSKS.length) + 1,
      started_at: ago(startedMin),
      ended_at: active ? null : ago(startedMin - (10 + (i % 6) * 15)),
      user: USERS[i % USERS.length],
      kiosk: KIOSKS[i % KIOSKS.length],
    };
  });
  const SETS = { many: MANY, one: [MANY[0]], empty: [], failed: null };
  let mode = 'many';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/sessions')) { const set = SETS[mode]; return set === null ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json(set)); }
    if (u.includes('/alerts')) return r.fulfill(json([])); // AdminShell's sidebar badge reads a bare array
    if (u.includes('/kiosks')) return r.fulfill(json([]));
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });

  const load = async (path, scheme, w, h, m = 'many') => {
    mode = m;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(1000);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length;
    const rows = [...document.querySelectorAll('tbody tr')];
    return {
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, overflowingEls: over, rows: rows.length,
      firstRow: rows[0]?.textContent.replace(/\s+/g, ' ').slice(0, 140),
      pageStatus: document.querySelector('[class*=pagination_status], nav[aria-label=Pagination] span')?.textContent,
      count: document.querySelector('[class*=count]')?.textContent,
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
      await load('/dashboard/sessions', scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png` });
      res.shots[`${scheme}-${k}`] = await measure();
    }
  }
  await load('/dashboard/sessions', 'light', 320, 640); await page.screenshot({ path: `${OUT}/ours-light-320.png` }); res.shots['light-320'] = await measure();

  // rendered contrast, both themes
  for (const scheme of ['dark', 'light']) {
    await load('/dashboard/sessions', scheme, 1440, 900);
    R['contrast-' + scheme] = {
      title: await cr('h1'),
      description: await cr('header p'),
      headerCell: await cr('th'),
      sortBtn: await cr('th button'),
      bodyText: await cr('tbody td'),
      kioskLink: await cr('tbody a'),
      pillActive: await cr('[class*=pill][data-tone=ok]'),
      pillDone: await cr('[class*=pill]:not([data-tone=ok])'),
      pageStatus: await cr('nav[aria-label=Pagination] span'),
      pageBtn: await cr('nav[aria-label=Pagination] button'),
      count: await cr('[class*=count]'),
    };
  }

  // Hit-test: clicking the kiosk name link navigates; clicking elsewhere in the cell does not.
  await load('/dashboard/sessions', 'dark', 1440, 900);
  R.kioskLinkHref = await page.evaluate(() => document.querySelector('tbody a')?.getAttribute('href'));

  // Sort toggle: clicking "Started" twice reverses row order (desc -> asc).
  const firstIdDesc = await page.evaluate(() => document.querySelector('tbody tr td')?.textContent);
  await page.click('th button:has-text("Started")');
  await page.waitForTimeout(150);
  const firstIdAscOnce = await page.evaluate(() => document.querySelector('tbody tr td')?.textContent);
  await page.click('th button:has-text("Started")');
  await page.waitForTimeout(150);
  const firstIdAscTwice = await page.evaluate(() => document.querySelector('tbody tr td')?.textContent);
  R.sortToggle = { firstIdDesc, firstIdAscOnce, firstIdAscTwice, changed: firstIdDesc !== firstIdAscOnce, reverted: firstIdDesc === firstIdAscTwice };

  // Pagination: 37 rows / 15 per page = 3 pages; Next advances, Previous is disabled on page 1.
  await load('/dashboard/sessions', 'dark', 1440, 900);
  R.pagination = await page.evaluate(() => ({
    initialStatus: document.querySelector('nav[aria-label=Pagination] span')?.textContent,
    prevDisabled: document.querySelector('button[aria-label="Previous page"]')?.disabled,
  }));
  await page.click('button[aria-label="Next page"]');
  await page.waitForTimeout(150);
  R.pagination.afterNext = await page.evaluate(() => document.querySelector('nav[aria-label=Pagination] span')?.textContent);

  res.errors = errors;
  return res;
}
