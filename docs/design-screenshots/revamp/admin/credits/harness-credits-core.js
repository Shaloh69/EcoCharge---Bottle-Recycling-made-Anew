// Playwright harness for the admin /dashboard/credits redo (brief 16 §5 gate):
// the six standard shots (dark/light x 1440/768/390), 320, measurements
// (overflow, rendered contrast, sort toggle, server pagination), the
// adjustment-form modal (validation + the honest not-saved message), and the
// empty/failed states. Run with browser_run_code_unsafe { filename }. Needs
// `next dev` for client/web_console on 127.0.0.1:3111. admin.transactions(page)
// returns Paginated<Transaction> and admin.users() a bare User[] (lib/api.ts),
// so both are mocked with real HTTP routes (CORS headers).
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/credits';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 140)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  await page.bringToFront();

  const USERS = [{ name: 'Ada Reyes', email: 'ada@ecocharge.example' }, { name: 'Marco Dizon', email: 'marco.d@ecocharge.example' }, { name: 'Liza Santos', email: 'liza.santos@ecocharge.example' }, null];
  const REF = ['bottle_deposit', 'bottle_deposit', 'charging_session', 'charging_refund', null];
  const ALL = Array.from({ length: 26 }, (_, i) => {
    const earn = i % 3 !== 2;
    return {
      id: 700 - i, user_id: (i % USERS.length) + 1, type: earn ? 'EARN' : 'SPEND', amount: [1, 2, 4, 6, 3][i % 5],
      balance_after: 20 + ((i * 3) % 40), ref_type: earn ? REF[i % 3] : 'charging_session', ref_id: 1000 + i,
      timestamp: ago(4 + i * 33), user: USERS[i % USERS.length],
    };
  });
  const ADMIN_USERS = [
    { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', credit_balance: 24, is_admin: true, created_at: ago(60000) },
    { id: 2, name: 'Marco Dizon', email: 'marco.d@ecocharge.example', credit_balance: 8, is_admin: false, created_at: ago(40000) },
    { id: 3, name: 'Liza Santos', email: 'liza.santos@ecocharge.example', credit_balance: 0, is_admin: false, created_at: ago(20000) },
  ];
  const paginate = (all, p, size) => { p = Math.max(1, Number(p) || 1); return { items: all.slice((p - 1) * size, p * size), total: all.length, pages: Math.max(1, Math.ceil(all.length / size)), page: p }; };
  let mode = 'many';
  await page.route('**/api/admin/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = r.request().url();
    const pageParam = (u.match(/[?&]page=(\d+)/) || [])[1];
    if (u.includes('/events')) { await page.waitForTimeout(25000); return r.fulfill(json({ seq: 1, events: [] })); }
    if (u.includes('/transactions')) {
      if (mode === 'failed') return r.fulfill(json({ error: 'boom' }, 500));
      if (mode === 'empty') return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
      return r.fulfill(json(paginate(ALL, pageParam, 15)));
    }
    if (u.includes('/users')) return r.fulfill(json(ADMIN_USERS));
    if (u.includes('/alerts')) return r.fulfill(json([]));
    if (u.includes('/kiosks')) return r.fulfill(json([]));
    return r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
  });

  const load = async (scheme, w, h, m = 'many') => {
    mode = m;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + '/dashboard/credits', { waitUntil: 'load', timeout: 60000 });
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
      title: await cr('h1'), headerCell: await cr('th'), bodyText: await cr('tbody td'),
      pillEarn: await cr('[class*=pill][data-tone=ok]'), pillSpend: await cr('[class*=pill]:not([data-tone=ok])'),
      amountEarn: await cr('[class*=amount][data-type=earn]'), amountSpend: await cr('[class*=amount][data-type=spend]'),
      reference: await cr('[class*=reference]'), count: await cr('[class*=count]'),
    };
  }

  // Sort toggle.
  await load('dark', 1440, 900);
  const firstDesc = await page.evaluate(() => document.querySelectorAll('tbody tr')[0]?.textContent);
  await page.click('th button:has-text("Amount")');
  await page.waitForTimeout(150);
  const firstAsc = await page.evaluate(() => document.querySelectorAll('tbody tr')[0]?.textContent);
  R.sortToggle = { changed: firstDesc !== firstAsc };

  // Server pagination.
  await load('dark', 1440, 900);
  const pageReq = page.waitForRequest((req) => req.url().includes('/api/admin/transactions?page=2'), { timeout: 5000 }).then(() => true).catch(() => false);
  await page.click('button[aria-label="Next page"]');
  R.pagination = { realServerRequest: await pageReq };

  // Focus retention after Next.
  await load('dark', 1440, 900);
  await page.focus('button[aria-label="Next page"]');
  await page.click('button[aria-label="Next page"]');
  await page.waitForTimeout(500);
  R.focusAfterNext = await page.evaluate(() => document.activeElement === document.body);

  // The adjustment form: open, submit empty (validation), fill, submit (honest not-saved toast, modal stays open, fields NOT cleared).
  await load('dark', 1440, 900);
  await page.click('button:has-text("Adjust credits")');
  await page.waitForTimeout(300);
  R.modalOpened = await page.evaluate(() => !!document.querySelector('[role=dialog]'));
  await page.click('button:has-text("Save adjustment")');
  await page.waitForTimeout(200);
  R.emptyValidation = await page.evaluate(() => document.body.textContent.includes('Pick a user.') && document.body.textContent.includes('Enter a positive amount.') && document.body.textContent.includes('Say why'));
  // Fill the form.
  await page.click('#adjust-user');
  await page.waitForTimeout(300);
  await page.getByRole('option').first().click();
  await page.fill('#adjust-amount', '5');
  await page.fill('#adjust-reason', 'Refunded after a kiosk fault the review is testing.');
  await page.click('button:has-text("Save adjustment")');
  await page.waitForTimeout(300);
  R.notSavedToastShown = await page.evaluate(() => document.body.textContent.includes('Not saved'));
  R.modalStillOpenAfterSubmit = await page.evaluate(() => !!document.querySelector('[role=dialog]'));
  R.reasonFieldPreserved = await page.evaluate(() => document.querySelector('#adjust-reason')?.value?.includes('Refunded'));
  // Escape closes and resets.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  R.modalClosedByEscape = await page.evaluate(() => !document.querySelector('[role=dialog]'));
  await page.click('button:has-text("Adjust credits")');
  await page.waitForTimeout(300);
  R.formResetOnReopen = await page.evaluate(() => (document.querySelector('#adjust-reason')?.value ?? '') === '');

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
