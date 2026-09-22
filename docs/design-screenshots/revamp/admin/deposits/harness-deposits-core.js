// Playwright harness for the admin /dashboard/deposits redo (brief 16 §5 gate):
// the six standard shots (dark/light x 1440/768/390), 320, measurements
// (overflow, rendered contrast, sort toggle, server pagination), and the
// empty/failed states. Run with browser_run_code_unsafe { filename }. Needs
// `next dev` for client/web_console on 127.0.0.1:3111. admin.deposits(page)
// returns Paginated<Deposit> (lib/api.ts), so /api/admin/deposits is mocked
// with one real HTTP route (CORS headers), server-paginated 15/page.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/deposits';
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
  const ALL = Array.from({ length: 34 }, (_, i) => ({
    id: 900 - i, session_id: 200 - (i % 22), brand: BRANDS[i % BRANDS.length],
    volume_ml: [500, 500, 1000, 350, 1500][i % 5], condition: CONDITIONS[i % CONDITIONS.length],
    confidence: [0.97, 0.61, 0.88, 0.99, 0.72][i % 5], credits_awarded: [2, 2, 4, 1, 6][i % 5],
    timestamp: ago(5 + i * 37),
  }));
  const paginate = (all, p, size) => { p = Math.max(1, Number(p) || 1); return { items: all.slice((p - 1) * size, p * size), total: all.length, pages: Math.max(1, Math.ceil(all.length / size)), page: p }; };
  let mode = 'many';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    const pageParam = (u.match(/[?&]page=(\d+)/) || [])[1];
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/deposits')) {
      if (mode === 'failed') return r.fulfill(json({ error: 'boom' }, 500));
      if (mode === 'empty') return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
      return r.fulfill(json(paginate(ALL, pageParam, 15)));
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
    await page.goto(BASE + '/dashboard/deposits', { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important} *,*::before,*::after{animation-duration:0.001ms!important;animation-delay:0s!important;transition-duration:0.001ms!important}' });
    await page.waitForTimeout(700);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).length;
    const rows = [...document.querySelectorAll('tbody tr')];
    return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, overflowingEls: over, rows: rows.length, title: document.title, count: document.querySelector('[class*=count]')?.textContent };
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
      title: await cr('h1'), description: await cr('header p'), headerCell: await cr('th'), sortBtn: await cr('th button'),
      bodyText: await cr('tbody td'), brand: await cr('tbody td [class*=brand]'), volume: await cr('tbody td [class*=volume]'),
      pillOk: await cr('[class*=pill][data-tone=ok]'), pillWarn: await cr('[class*=pill][data-tone=warn]'), pillMuted: await cr('[class*=pill]:not([data-tone])'),
      confidenceOk: await cr('[class*=confidence][data-tone=ok]'), confidenceWarn: await cr('[class*=confidence][data-tone=warn]'),
      credits: await cr('[class*=credits]'), pageStatus: await cr('nav[aria-label=Pagination] span'), count: await cr('[class*=count]'),
    };
  }

  // Sort toggle: clicking "Volume" reorders the current page.
  await load('dark', 1440, 900);
  const firstVolDesc = await page.evaluate(() => document.querySelectorAll('tbody tr')[0]?.textContent);
  await page.click('th button:has-text("Volume")');
  await page.waitForTimeout(150);
  const firstVolAsc = await page.evaluate(() => document.querySelectorAll('tbody tr')[0]?.textContent);
  R.sortToggle = { changed: firstVolDesc !== firstVolAsc };

  // Server pagination: 34 rows / 15 per page = 3 pages; Next requests page=2 for real.
  await load('dark', 1440, 900);
  let sawPage2 = false;
  page.once('request', () => {});
  const reqPromise = page.waitForRequest((req) => req.url().includes('/api/admin/deposits?page=2'), { timeout: 5000 }).then(() => sawPage2 = true).catch(() => {});
  R.pagination = { initialStatus: await page.evaluate(() => document.querySelector('nav[aria-label=Pagination] span')?.textContent) };
  await page.click('button[aria-label="Next page"]');
  await reqPromise;
  await page.waitForTimeout(200);
  R.pagination.realServerRequest = sawPage2;
  R.pagination.afterNext = await page.evaluate(() => document.querySelector('nav[aria-label=Pagination] span')?.textContent);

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
