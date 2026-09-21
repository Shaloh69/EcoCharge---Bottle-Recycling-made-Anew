// Playwright harness for the admin shell + /dashboard redo (brief 16 §5 gate).
// Run with browser_run_code_unsafe { filename }. Needs `next dev` for
// client/web_console on 127.0.0.1:3111. The live API allows only the deployed
// origins (CORS), so every /api/admin call is MOCKED here with CORS headers and
// a signed-in session is seeded (sessionStorage token + the admin_authed cookie
// the middleware checks). The mocks use the real response shapes from lib/api.ts.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/dashboard';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));

  const DATA = {
    overview: { total_users: 58, total_deposits: 1240, active_charging: 2, total_credits_earned: 3720, kiosks_online: 2 },
    kiosks: [
      { id: 1, name: 'Kiosk-001', location: 'Main gate', status: 'online', last_seen_at: ago(0.2), bin_level: 42 },
      { id: 2, name: 'Kiosk-002', location: 'Library lobby', status: 'online', last_seen_at: ago(1), bin_level: 87 },
      { id: 3, name: 'Kiosk-003 (Staging)', location: 'Engineering annex', status: 'offline', last_seen_at: ago(190), bin_level: null },
    ],
    alerts: [
      { type: 'kiosk_offline', kiosk_id: 3, kiosk_name: 'Kiosk-003 (Staging)', message: 'Kiosk-003 (Staging) has not reported in 3 hours', severity: 'high', timestamp: ago(190) },
      { type: 'bin_level', kiosk_id: 2, kiosk_name: 'Kiosk-002', message: 'Kiosk-002 bin is 87% full', severity: 'medium', timestamp: ago(12) },
    ],
    deposits: [
      { id: 91, session_id: 30, brand: 'Wilkins', volume_ml: 500, condition: 'good', confidence: 0.96, credits_awarded: 2, timestamp: ago(3) },
      { id: 90, session_id: 30, brand: 'Coca-Cola', volume_ml: 350, condition: 'good', confidence: 0.91, credits_awarded: 2, timestamp: ago(9) },
      { id: 89, session_id: 29, brand: 'Unknown brand', volume_ml: 500, condition: 'crushed', confidence: 0.58, credits_awarded: 1, timestamp: ago(44) },
      { id: 88, session_id: 28, brand: 'Summit', volume_ml: 1000, condition: 'good', confidence: 0.94, credits_awarded: 3, timestamp: ago(130) },
      { id: 87, session_id: 27, brand: 'Nestle Pure Life', volume_ml: 500, condition: 'good', confidence: 0.88, credits_awarded: 2, timestamp: ago(400) },
    ],
  };
  let mode = 'full'; // full | slow | empty | partial | quiet
  const pause = (ms) => page.waitForTimeout(ms);
  await page.route('**/api/admin/**', async (r) => {
    const req = r.request(); const u = req.url();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.includes('/api/admin/events')) {
      if (u.includes('after=-1')) return r.fulfill(json({ seq: 1, events: [{ type: 'telemetry', kioskId: 2, binLevel: 91, portData: [] }, { type: 'overview', kiosks_online: 2 }] }));
      await pause(25000); return r.fulfill(json({ seq: 1, events: [] }));
    }
    if (mode === 'slow') await pause(2500);
    if (u.includes('/api/admin/overview')) return r.fulfill(json(mode === 'empty' ? { total_users: 0, total_deposits: 0, active_charging: 0, total_credits_earned: 0, kiosks_online: 0 } : mode === 'quiet' ? { ...DATA.overview, kiosks_online: 3 } : DATA.overview));
    if (u.includes('/api/admin/kiosks')) return r.fulfill(json(mode === 'empty' ? [] : mode === 'quiet' ? DATA.kiosks.map((k) => ({ ...k, status: 'online', bin_level: 30 })) : DATA.kiosks));
    if (u.includes('/api/admin/alerts')) return r.fulfill(json(mode === 'empty' || mode === 'quiet' ? [] : DATA.alerts));
    if (u.includes('/api/admin/deposits')) return mode === 'partial' ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json({ items: mode === 'empty' ? [] : DATA.deposits, total: 5, pages: 1, page: 1 }));
    return r.fulfill(json({}, 404));
  });

  const load = async (q, scheme, w, h, m = 'full') => {
    mode = m;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + '/dashboard' + q, { waitUntil: 'load', timeout: 60000 }); // NOT networkidle: the events long-poll is held open on purpose
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(m === 'slow' ? 500 : 1400);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
    const over = [...document.querySelectorAll('main *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).slice(0, 3).map((e) => e.tagName + '.' + String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).slice(0, 40) + ' right=' + Math.round(e.getBoundingClientRect().right));
    return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, content: r('main#main'), hero: r('section[aria-label="Fleet status"]'), mascot: r('img[data-mascot]'), overflowingEls: over, h1: document.querySelector('h1')?.textContent, live: document.querySelector('[aria-live]')?.textContent, alertStrip: !!document.querySelector('[role=alert]'), navCount: document.querySelector('a[href="/dashboard/alerts"] span[aria-label]')?.textContent || null };
  });

  const res = { shots: {}, review: {} };
  const R = res.review;
  for (const scheme of ['dark', 'light']) {
    for (const [k, [w, h]] of Object.entries({ 1440: [1440, 900], 768: [768, 1024], 390: [390, 844] })) {
      await load('?mascot=default', scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png`, fullPage: false });
      res.shots[`${scheme}-${k}`] = await measure();
    }
  }
  // full-page height at 1440 dark (does the whole page read well below the fold?)
  await load('?mascot=default', 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-dark-1440-full.png`, fullPage: true });

  await load('?mascot=default', 'dark', 1440, 900, 'slow'); await page.screenshot({ path: `${OUT}/ours-loading-dark-1440.png` });
  await load('?mascot=default', 'dark', 1440, 900, 'empty'); await page.screenshot({ path: `${OUT}/ours-empty-dark-1440.png` }); R.empty = await measure();
  await load('?mascot=default', 'light', 390, 844, 'empty'); await page.screenshot({ path: `${OUT}/ours-empty-light-390.png` });
  await load('?mascot=default', 'dark', 1440, 900, 'partial'); await page.screenshot({ path: `${OUT}/ours-partial-dark-1440.png` }); R.partialAlert = await page.evaluate(() => [...document.querySelectorAll('[role=alert]')].map((e) => e.textContent.slice(0, 90)));
  await load('?mascot=default', 'light', 1440, 900, 'quiet'); await page.screenshot({ path: `${OUT}/ours-quiet-light-1440.png` }); R.quiet = await measure();
  await load('?mascot=male', 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-egg-dark-1440.png` });
  await load('?mascot=male', 'light', 390, 844); await page.screenshot({ path: `${OUT}/ours-egg-light-390.png` });

  // mobile drawer: opens, lists every page, closes on choosing one
  await load('?mascot=default', 'dark', 390, 844);
  await page.getByRole('button', { name: 'Open navigation' }).click(); await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/ours-drawer-dark-390.png` });
  R.drawer = { links: await page.locator('[role=dialog] a').count(), activePage: await page.locator('[role=dialog] a[aria-current=page]').innerText() };
  await page.locator('[role=dialog] a[href="/dashboard/kiosks"]').click();
  R.drawerClosedAfterNav = await page.waitForSelector('[role=dialog]', { state: 'detached', timeout: 8000 }).then(() => true).catch(() => false);
  await page.waitForURL('**/dashboard/kiosks**', { timeout: 30000 }).catch(() => {}); // the drawer closes before the route lands: wait on the URL, not the dialog
  R.navigatedTo = page.url().replace(BASE, '');

  // desktop keyboard + hit-test + rendered contrast of the active nav item
  await load('?mascot=default', 'dark', 1440, 900);
  const cr = (fgSel) => page.evaluate((sel) => {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); return 0.2126 * lin(m[0]) + 0.7152 * lin(m[1]) + 0.0722 * lin(m[2]); };
    const e = document.querySelector(sel); const c = getComputedStyle(e);
    let bgEl = e, bg = c.backgroundColor; while (bg === 'rgba(0, 0, 0, 0)' && bgEl.parentElement) { bgEl = bgEl.parentElement; bg = getComputedStyle(bgEl).backgroundColor; }
    const x = L(c.color), y = L(bg);
    return { fg: c.color, bg, ratio: Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 };
  }, fgSel);
  R.contrastDark = { activeNav: await cr('a[aria-current=page]'), h1: await cr('h1'), heroSentence: await cr('section[aria-label="Fleet status"] p:last-of-type'), kioskSub: await cr('section[aria-label=Kiosks] li span:nth-child(2)') };
  const link = page.locator('a[href="/dashboard/kiosks"]').first(); const bb = await link.boundingBox();
  R.hitNavKiosks = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href'), [bb.x + bb.width / 2, bb.y + bb.height / 2]);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  R.firstTabStops = await page.evaluate(() => document.activeElement.getAttribute('href') || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName);
  R.focusRing = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return [c.outlineStyle, c.outlineWidth]; });
  R.pulseClassOnLive = await page.evaluate(() => document.querySelectorAll('.ec-num').length);

  // ---- the design review's findings, each exercised --------------------------
  // BLOCKER: after a real scroll the alert strip must sit BELOW the sticky header
  await load('?mascot=default', 'dark', 1440, 900);
  await page.evaluate(() => window.scrollTo(0, 700)); await page.waitForTimeout(400);
  R.scroll = await page.evaluate(() => { const h = document.querySelector('header').getBoundingClientRect(); const st = document.querySelector('[role=alert]')?.getBoundingClientRect(); return { scrollY: Math.round(window.scrollY), headerTop: Math.round(h.top), headerBottom: Math.round(h.bottom), stripTop: st ? Math.round(st.top) : null, stripOverHeader: st ? st.top < h.bottom - 1 : null, bodyOverflowY: getComputedStyle(document.body).overflowY }; });
  await page.screenshot({ path: `${OUT}/ours-dark-1440-scrolled.png` });
  // HIGH: the page-header blob must end above the hero card
  await load('?mascot=default', 'light', 1440, 900);
  R.blobVsHero = await page.evaluate(() => ({ blobBottom: Math.round(document.querySelector('main svg').getBoundingClientRect().bottom), heroTop: Math.round(document.querySelector('section[aria-label="Fleet status"]').getBoundingClientRect().top) }));
  // MEDIUM: one roll per screen - every mascot on the page must agree
  await load('?mascot=male', 'dark', 1440, 900, 'empty');
  R.rollAgrees = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-mascot]')].map((e) => e.getAttribute('data-mascot')))]);
  // small widths: the header must not overflow
  for (const w of [360, 320]) {
    await load('?mascot=default', 'dark', w, 740);
    R['header' + w] = await page.evaluate(() => { const h = document.querySelector('header'); return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, headerOverflow: h.scrollWidth > h.clientWidth + 1, toolsRight: Math.round(document.querySelector('header > div:last-child').getBoundingClientRect().right) }; });
    await page.screenshot({ path: `${OUT}/ours-dark-${w}.png` });
  }
  // the bin meter survives on a phone; the drawer's close button is named and 44px
  await load('?mascot=default', 'dark', 390, 844);
  R.meterAt390 = await page.evaluate(() => [...document.querySelectorAll('section[aria-label=Kiosks] [role=img], section[aria-label=Kiosks] [role=meter]')].map((e) => { const b = e.getBoundingClientRect(); return (e.getAttribute('aria-valuetext') || e.getAttribute('aria-label')) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height); }));
  await page.getByRole('button', { name: 'Open navigation' }).click(); await page.waitForSelector('[role=dialog] a', { timeout: 8000 }); await page.waitForTimeout(400);
  R.drawerClose =await page.evaluate(() => { const b = document.querySelector('[role=dialog] button.mantine-Drawer-close, [role=dialog] .mantine-CloseButton-root'); if (!b) return null; const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), size: Math.round(r.width) + 'x' + Math.round(r.height) }; });
  R.drawerLinkHeights = await page.evaluate(() => [...new Set([...document.querySelectorAll('[role=dialog] a')].map((a) => Math.round(a.getBoundingClientRect().height)))]);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  R.escapeClosed = (await page.locator('[role=dialog]').count()) === 0;
  R.focusAfterEscape = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

  // reduced motion
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load('?mascot=default', 'dark', 1440, 900);
  R.reducedMotion = await page.evaluate(() => { const m = document.querySelector('img[data-mascot]'); return m ? getComputedStyle(m).animationDuration : null; });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  R.consoleErrors = [...new Set(errors)];
  return res;
}
