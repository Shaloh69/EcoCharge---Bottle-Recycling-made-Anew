// Playwright harness for the admin /dashboard/kiosks/[id] redo (brief 16 §5 gate).
// Run with browser_run_code_unsafe { filename }. Needs `next dev` for client/web_console
// on 127.0.0.1:3111. The live API allows only the deployed origins (CORS), so /api/admin
// is MOCKED here (real shapes from lib/api.ts). NOTHING here can reach the real kiosk:
// every write (start a port, edit, delete) is captured and asserted, never forwarded.
//
// The event feed is a queue the harness controls, so a telemetry frame can be pushed on
// demand (heartbeat bars, "Switching on" -> "Charging", waiting -> data).
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/kiosk-detail';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (b, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));

  const FAKE_KEY = 'ec_test_NOT-A-REAL-KEY_7f3a91c2d4e6';
  const LIST = [
    { id: 1, name: 'Kiosk-001', location: 'UC Lapu-Lapu and Mandaue campus, main gate', status: 'online', last_seen_at: ago(0.1), bin_level: 88, api_key: FAKE_KEY },
    { id: 2, name: 'Kiosk-002', location: 'Library', status: 'online', last_seen_at: ago(0.5), bin_level: 40, api_key: 'ec_test_other' },
    { id: 3, name: 'Kiosk-003 (Staging)', location: 'Engineering annex', status: 'offline', last_seen_at: ago(190), bin_level: null, api_key: 'ec_test_third' },
    { id: 4, name: 'Kiosk-004', location: '', status: 'online', last_seen_at: null, bin_level: null },
  ];
  const FRAME = (over = {}) => ({
    type: 'telemetry', kioskId: 1, fsmState: 'awaiting_approval', bottleAtEntrance: true, binLevel: 88, binStatus: 'ok',
    ultrasonic: { entrance_cm: 483.2, bin_top_cm: 400, bin_bot_cm: 61.4 },
    ultrasonicFault: { entrance: 'ok', bin_top: 'no_echo_start', bin_bot: 'ok', idle_high: '0,0,0/20' },
    sensorLink: true,
    portData: [
      { port: 1, current: 0.02, voltage: 0.4, relay_on: false, watts: 0.1 },
      { port: 2, current: 1.12, voltage: 219.4, relay_on: true },
      { port: 3, current: 0.01, voltage: 1.5, relay_on: false, welded_relay_suspected: true },
      { port: 4, current: 16.2, voltage: 220.1, relay_on: true, overcurrent: true, watts: 3500 },
    ],
    portStatus: [
      { port: 1, available: true, relay_on: false, watts: 0, remaining_seconds: null, elapsed_seconds: null, voltage_valid: false },
      { port: 2, available: false, relay_on: true, watts: 214.6, watts_measured: true, voltage_valid: true, remaining_seconds: 840, elapsed_seconds: 60, device_class: 'laptop', device_label: 'Laptop', energy_wh: 3.2, energy_budget_wh: 60, metering: 'enforced' },
      { port: 3, available: true, relay_on: false, watts: 0, remaining_seconds: null, elapsed_seconds: null, voltage_valid: false, metering: 'untrusted' },
      { port: 4, available: false, relay_on: true, watts: 3500, watts_measured: true, voltage_valid: true, remaining_seconds: 100, elapsed_seconds: 10, device_class: 'unsupported', device_label: 'Unsupported device', metering: 'monitoring' },
    ],
    ...over,
  });
  const COMMANDS = [
    { id: 12, command_type: 'activate_port', payload: { port: 2, duration_seconds: 900 }, status: 'ACKED', created_at: ago(3), acked_at: ago(3) },
    { id: 11, command_type: 'reject_bottle', payload: {}, status: 'FAILED', created_at: ago(40) },
    { id: 10, command_type: 'ping', payload: {}, status: 'PENDING', created_at: ago(0.2) },
    { id: 9, command_type: 'open_conveyor', payload: {}, status: 'EXPIRED', created_at: ago(700) },
    { id: 8, command_type: 'set_something_new', payload: { a: 1, b: 'x' }, status: 'ACKED', created_at: ago(2000), acked_at: ago(2000) },
  ];

  // A headed browser window that is covered by other windows has its animation frames throttled
  // to ~1/s even though visibilityState says 'visible': Mantine's dialog transitions then take
  // 2-3 s and every timing below lies. (Measured: harness-modal-timing.js.)
  await page.bringToFront();
  // the login page (used only to seed the session) probes /health; the real API would fail CORS here
  await page.route('**/health', (r) => r.fulfill(json({ status: 'ok', ts: '2026-09-22T09:14:37.000Z' })));
  let mode = 'full'; // full | waiting | slow | failed | nokey | nofault
  let cmdMode = 'ok'; // ok | empty | fail
  let queue = []; let seq = 1; const writes = [];
  // Each page load is a generation. A long-poll left over from an earlier load must never
  // consume an event queued for the current page (it would fulfil a dead request).
  let gen = 0;
  await page.route('**/api/admin/**', async (r) => {
    const req = r.request(); const u = req.url(); const m = req.method();
    try {
      if (m === 'OPTIONS') return await r.fulfill({ status: 204, headers: cors });
      if (u.includes('/events')) {
        if (u.includes('after=-1')) {
          const ev = mode === 'waiting' ? [FRAME({ kioskId: 2 })] : mode === 'nofault' ? [FRAME({ ultrasonicFault: undefined, ultrasonic: { entrance_cm: 400, bin_top_cm: 83.2, bin_bot_cm: 61.4 } })] : mode === 'full' || mode === 'slow' || mode === 'nokey' ? [FRAME()] : [];
          return await r.fulfill(json({ seq, events: ev }));
        }
        const mine = gen;
        for (let i = 0; i < 80 && queue.length === 0 && gen === mine; i++) await page.waitForTimeout(300);
        if (gen !== mine) return await r.abort('aborted');
        seq++; return await r.fulfill(json({ seq, events: queue.splice(0) }));
      }
      if (mode === 'slow') await page.waitForTimeout(2500);
      let path = u.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
      if (/\/kiosks\/\d+\/commands$/.test(path)) {
        if (cmdMode === 'fail') return await r.fulfill(json({ error: 'boom' }, 500));
        return await r.fulfill(json(cmdMode === 'empty' ? [] : COMMANDS));
      }
      if (/\/kiosks\/\d+\/command$/.test(path) && m === 'POST') { writes.push({ m, path, body: JSON.parse(req.postData() || '{}') }); return await r.fulfill(json({ command_id: 99, command_type: 'x', queued: true })); }
      if (/\/kiosks\/\d+$/.test(path) && m === 'PUT') { writes.push({ m, path, body: JSON.parse(req.postData() || '{}') }); return await r.fulfill(json({ ...LIST[0], ...JSON.parse(req.postData() || '{}') })); }
      if (/\/kiosks\/\d+$/.test(path) && m === 'DELETE') { writes.push({ m, path }); return await r.fulfill(json({ deleted: true })); }
      if (/\/api\/admin\/kiosks$/.test(path)) {
        if (mode === 'failed') return await r.fulfill(json({ error: 'boom' }, 500));
        return await r.fulfill(json(mode === 'nokey' ? LIST.map((k) => ({ ...k, api_key: undefined })) : LIST));
      }
      if (path.endsWith('/alerts')) return await r.fulfill(json([{ type: 'kiosk_offline', kiosk_id: 3, kiosk_name: 'Kiosk-003 (Staging)', message: 'Kiosk-003 (Staging) has not reported in 3 hours', severity: 'high', timestamp: ago(190) }]));
      return await r.fulfill(json({ items: [], total: 0, pages: 1, page: 1 }));
    } catch (e) { /* the page navigated away mid-request */ }
  });

  const load = async (path, scheme, w, h, md = 'full', cm = 'ok') => {
    gen++; mode = md; cmdMode = cm; queue = []; writes.length = 0;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([v, u]) => { localStorage.setItem('mantine-color-scheme-value', v); sessionStorage.setItem('admin_token', 'mock'); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, { id: 1, name: 'Ada Reyes', email: 'ada@ecocharge.example', is_admin: true }]);
    await page.goto(BASE + path, { waitUntil: 'load', timeout: 90000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForSelector('h1', { timeout: 60000 });
    await page.waitForTimeout(md === 'slow' ? 500 : 1800);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g));
  };
  const measure = () => page.evaluate(() => {
    const over = [...document.querySelectorAll('main *')].filter((e) => { if (e.closest('svg')) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).map((e) => e.tagName + '.' + String(e.className).slice(0, 30));
    const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    const cols = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).gridTemplateColumns.split(' ').length : null; };
    const tileRow = document.querySelector('dl[class*=tiles] > div');
    return {
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, over: over.slice(0, 4),
      h1: document.querySelector('h1')?.textContent, portCols: cols('[class*=ports]'), cols: cols('[class*=cols]'), tilesCols: cols('dl[class*=tiles]'),
      tilesRowLayout: tileRow ? getComputedStyle(tileRow).display : null,
      status: box('section[aria-label=Connection]'), bigPill: document.querySelector('[class*=big]')?.textContent,
      ports: [...document.querySelectorAll('article')].map((a) => a.querySelector('h3')?.textContent + ': ' + [...a.querySelectorAll('[class*=pill]')].map((p) => p.textContent).filter((t, i, arr) => arr.indexOf(t) === i).join('/')),
    };
  });
  const cr = (sel) => page.evaluate((q) => {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = (c) => { let m = c.match(/[\d.]+/g).map(Number); if (c.startsWith('color(')) m = m.map((v) => v * 255); return 0.2126 * lin(m[0]) + 0.7152 * lin(m[1]) + 0.0722 * lin(m[2]); };
    const e = document.querySelector(q); if (!e) return null; const c = getComputedStyle(e);
    let el = e, bg = c.backgroundColor; while ((bg === 'rgba(0, 0, 0, 0)' || bg.endsWith(', 0)') || bg.endsWith('/ 0)')) && el.parentElement) { el = el.parentElement; bg = getComputedStyle(el).backgroundColor; }
    const x = L(c.color), y = L(bg);
    return { fg: c.color, bg, ratio: Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 };
  }, sel);

  const res = { shots: {}, r: {} }; const R = res.r;
  const P = '/dashboard/kiosks/1?mascot=default';

  // ---- the page, 2 schemes x 3 viewports, plus 320 -------------------------------------
  for (const scheme of ['dark', 'light']) {
    for (const [k, [w, h]] of Object.entries({ 1440: [1440, 900], 768: [768, 1024], 390: [390, 844] })) {
      await load(P, scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png` });
      res.shots[`${scheme}-${k}`] = await measure();
    }
  }
  await load(P, 'light', 320, 640); await page.screenshot({ path: `${OUT}/ours-light-320.png` }); res.shots['light-320'] = await measure();
  await load(P, 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-dark-1440-full.png`, fullPage: true });
  await load(P, 'light', 390, 844); await page.screenshot({ path: `${OUT}/ours-light-390-full.png`, fullPage: true });

  // ---- sensors judged from the fault field (brief 11) -----------------------------------
  await load(P, 'dark', 1440, 900);
  R.sensorsFault = await page.evaluate(() => [...document.querySelectorAll('section[aria-labelledby=sensors-h] li')].map((li) => li.innerText.replace(/\s+/g, ' ')));
  R.sensorFacts = await page.evaluate(() => document.querySelector('section[aria-labelledby=sensors-h] dl')?.innerText.replace(/\s+/g, ' '));
  await load(P, 'dark', 1440, 900, 'nofault');
  R.sensorsNoFaultField = await page.evaluate(() => [...document.querySelectorAll('section[aria-labelledby=sensors-h] li')].map((li) => li.innerText.replace(/\s+/g, ' ')));
  await page.screenshot({ path: `${OUT}/ours-nofault-dark-1440.png` });

  // ---- states ---------------------------------------------------------------------------
  await load(P, 'dark', 1440, 900, 'slow'); await page.screenshot({ path: `${OUT}/ours-loading-dark-1440.png` });
  await load(P, 'dark', 1440, 900, 'waiting'); await page.screenshot({ path: `${OUT}/ours-waiting-dark-1440.png` }); R.waiting = await measure();
  R.waitingSensors = await page.evaluate(() => document.querySelector('section[aria-labelledby=sensors-h]')?.innerText.replace(/\s+/g, ' '));
  R.waitingBin = await page.evaluate(() => document.querySelector('section[aria-labelledby=bin-h]')?.innerText.replace(/\s+/g, ' '));
  // with no reading the port's state is unknown: no Start on any port until one arrives
  R.waitingStartDisabled = await page.evaluate(() => [...document.querySelectorAll('article')].map((a) => [...a.querySelectorAll('button')].find((b) => /Start/.test(b.textContent))?.getAttribute('aria-disabled')));
  await load(P, 'light', 390, 844, 'waiting'); await page.screenshot({ path: `${OUT}/ours-waiting-light-390.png` });
  await load('/dashboard/kiosks/3?mascot=default', 'dark', 1440, 900, 'waiting'); await page.screenshot({ path: `${OUT}/ours-offline-dark-1440.png` }); R.offline = await measure();
  R.offlineText = await page.evaluate(() => [...document.querySelectorAll('main p')].map((p) => p.textContent).filter((t) => /offline|isn't reporting|expire/i.test(t)));
  await load('/dashboard/kiosks/3?mascot=male', 'light', 1440, 900, 'waiting'); await page.screenshot({ path: `${OUT}/ours-offline-egg-light-1440.png` });
  await load('/dashboard/kiosks/999?mascot=default', 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-notfound-dark-1440.png` }); R.notFound = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 200));
  await load(P, 'dark', 1440, 900, 'failed'); await page.screenshot({ path: `${OUT}/ours-failed-dark-1440.png` }); R.failed = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 200));
  await load(P, 'dark', 1440, 900, 'nokey'); R.noKey = await page.evaluate(() => document.querySelector('section[aria-labelledby=key-h]')?.innerText.replace(/\s+/g, ' '));
  await load(P, 'dark', 1440, 900, 'full', 'empty'); await page.screenshot({ path: `${OUT}/ours-cmd-empty-dark-1440.png` }); R.cmdEmpty = await page.evaluate(() => document.querySelector('section[aria-labelledby=log-h]')?.innerText.replace(/\s+/g, ' '));
  await load(P, 'dark', 1440, 900, 'full', 'fail'); R.cmdFail = await page.evaluate(() => [...document.querySelectorAll('[role=alert]')].map((e) => e.textContent.slice(0, 80)));

  // ---- the device key: masked by default, Show reveals, never in the DOM text until asked -
  await load(P, 'dark', 1440, 900);
  const keySec = 'section[aria-labelledby=key-h]';
  R.keyMasked = await page.evaluate((s) => document.querySelector(s + ' code').textContent, keySec);
  R.keyInBodyTextBefore = await page.evaluate((k) => document.body.innerText.includes(k), FAKE_KEY);
  await page.getByRole('button', { name: 'Show' }).click(); await page.waitForTimeout(200);
  R.keyShown = await page.evaluate((s) => document.querySelector(s + ' code').textContent, keySec);
  R.showPressed = await page.getByRole('button', { name: 'Hide' }).getAttribute('aria-pressed'); // must be null: the label flips, no second signal
  await page.screenshot({ path: `${OUT}/ours-key-shown-dark-1440.png` });
  try { await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE }); } catch (e) { R.clipboardGrant = 'not grantable: ' + String(e).slice(0, 60); }
  await page.getByRole('button', { name: 'Copy' }).click(); await page.waitForTimeout(400);
  R.clipboard = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'unreadable: ' + e.name));
  await page.getByRole('button', { name: 'Hide' }).click();
  R.keyMaskedAgain = await page.evaluate((s) => document.querySelector(s + ' code').textContent, keySec);

  // ---- starting a port: the exact request, "Switching on", then "Charging" ---------------
  await load(P, 'dark', 1440, 900);
  const card1 = page.locator('article').filter({ hasText: 'Port 1' });
  await card1.locator('select').selectOption('60');
  await card1.getByRole('button', { name: 'Start' }).click();
  await page.waitForTimeout(700);
  R.startWrites = writes.filter((x) => x.m === 'POST');
  R.card1AfterStart = await card1.innerText().then((t) => t.replace(/\s+/g, ' ').slice(0, 80));
  await page.screenshot({ path: `${OUT}/ours-switching-dark-1440.png` });
  queue.push(FRAME({ portData: FRAME().portData.map((p) => (p.port === 1 ? { ...p, relay_on: true, voltage: 219.8, current: 0.5, watts: 98 } : p)) }));
  await page.waitForTimeout(1800);
  R.card1AfterFrame = await card1.innerText().then((t) => t.replace(/\s+/g, ' ').slice(0, 80));
  R.card1HasStop = await card1.getByRole('button', { name: 'Stop' }).count();
  // Stop -> the request, and the pending state
  await card1.getByRole('button', { name: 'Stop' }).click(); await page.waitForTimeout(500);
  R.stopWrites = writes.filter((x) => x.m === 'POST').slice(-1);

  // ---- heartbeat: bars fill as frames arrive, a silent stretch is a "missed" bar --------
  await load(P, 'dark', 1440, 900);
  await page.waitForTimeout(5300); queue.push(FRAME()); await page.waitForTimeout(10600); queue.push(FRAME()); await page.waitForTimeout(1500);
  R.heartbeat = await page.evaluate(() => { const bars = [...document.querySelectorAll('[role=img] > span[data-state]')]; const c = {}; bars.forEach((b) => { c[b.dataset.state] = (c[b.dataset.state] || 0) + 1; }); return { total: bars.length, ...c, label: document.querySelector('[role=img][aria-label*="interval"], [role=img][aria-label*="Listening"]')?.getAttribute('aria-label') }; });
  await page.screenshot({ path: `${OUT}/ours-heartbeat-dark-1440.png` });

  // ---- edit and delete dialogs: focus, Escape, return of focus, the exact requests --------
  // Polled, not slept: report WHAT has focus and how long it took.
  const opened = async (label) => page.evaluate(async (l) => {
    const c = performance.now();
    while (performance.now() - c < 4000) {
      const a = document.activeElement;
      if (document.querySelector('[role=dialog]') && a && a.closest('[role=dialog]')) return { ms: Math.round(performance.now() - c), focus: a.tagName + '|' + (a.getAttribute('aria-label') || (a.textContent || '').trim().slice(0, 16) || a.getAttribute('data-autofocus') || '') + '|value=' + (a.value ?? ''), for: l };
      await new Promise((r) => setTimeout(r, 20));
    }
    return { ms: null, focus: 'NEVER moved into the dialog', active: document.activeElement?.tagName + '|' + (document.activeElement?.textContent || '').trim().slice(0, 16), for: l };
  }, label);
  const closed = async () => page.evaluate(async () => {
    const c = performance.now();
    while (performance.now() - c < 4000) { if (!document.querySelector('[role=dialog]')) return { ms: Math.round(performance.now() - c), focusOn: (document.activeElement?.textContent || '').trim().slice(0, 16) }; await new Promise((r) => setTimeout(r, 20)); }
    return { ms: null, focusOn: 'dialog never left the DOM' };
  });
  await load(P, 'dark', 1440, 900);
  await page.getByRole('button', { name: 'Edit' }).click();
  R.editOpened = await opened('edit');
  await page.waitForTimeout(450); // let the 200 ms fade-in finish before the screenshot
  await page.screenshot({ path: `${OUT}/ours-edit-dark-1440.png` });
  R.editCloseButtonName = await page.evaluate(() => document.querySelector('[role=dialog] .mantine-CloseButton-root')?.getAttribute('aria-label'));
  await page.getByRole('textbox', { name: 'Name' }).fill('Kiosk-001 (Main gate)');
  await page.getByRole('button', { name: 'Save' }).click();
  R.editSavedThenClosed = await closed();
  R.editWrite = writes.filter((x) => x.m === 'PUT');
  await page.getByRole('button', { name: 'Edit' }).click();
  R.editReopened = await opened('edit again');
  await page.keyboard.press('Escape');
  R.editEscape = await closed();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  R.deleteOpened = await opened('delete');
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${OUT}/ours-delete-dark-1440.png` });
  R.deleteRendered = { rest: await cr('[role=dialog] [class*=modalActions] button:last-of-type') };
  await page.locator('[role=dialog] button', { hasText: 'Delete kiosk' }).hover(); await page.waitForTimeout(300);
  R.deleteRendered.hover = await cr('[role=dialog] [class*=modalActions] button:last-of-type');
  await page.locator('[role=dialog] button', { hasText: 'Delete kiosk' }).click();
  await page.waitForURL('**/dashboard/kiosks', { timeout: 30000, waitUntil: 'commit' }).catch(() => {});
  await page.waitForTimeout(1200);
  R.deleteWrite = writes.filter((x) => x.m === 'DELETE'); R.afterDeleteUrl = page.url().replace(BASE, '');
  await load(P, 'light', 1440, 900);
  await page.getByRole('button', { name: 'Delete', exact: true }).click(); await opened('delete light');
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${OUT}/ours-delete-light-1440.png` });
  R.deleteRenderedLight = { rest: await cr('[role=dialog] [class*=modalActions] button:last-of-type') };
  await page.locator('[role=dialog] button', { hasText: 'Delete kiosk' }).hover(); await page.waitForTimeout(300);
  R.deleteRenderedLight.hover = await cr('[role=dialog] [class*=modalActions] button:last-of-type');

  // ---- rendered contrast of the loud things, both schemes -------------------------------
  for (const scheme of ['dark', 'light']) {
    await load(P, scheme, 1440, 900);
    R['contrast-' + scheme] = {
      bigPill: await cr('[class*=big]'),
      portPill: await cr('article [class*=pill]'),
      startButton: await cr('article:nth-of-type(1) .mantine-Button-root'),
      stopButton: await cr('article:nth-of-type(2) .mantine-Button-root'),
      binNoteWarn: await cr('[class*=binNote]'),
      commandPill: await cr('table [class*=pill]'),
      sensorProblemPill: await cr('section[aria-labelledby=sensors-h] [class*=pill]'),
      tileValue: await cr('dl[class*=tiles] dd'),
      h2: await cr('h2'),
    };
  }

  // ---- the heartbeat bars against the card they sit on: meaningful graphics need 3:1 (WCAG 1.4.11)
  const barPair = () => page.evaluate(() => {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const rgb = (c) => { let m = c.match(/[\d.]+/g).map(Number); if (c.startsWith('color(')) m = m.map((v) => v * 255); return m; };
    const L = (m) => 0.2126 * lin(m[0]) + 0.7152 * lin(m[1]) + 0.0722 * lin(m[2]);
    const opaque = (c) => c !== 'rgba(0, 0, 0, 0)' && !c.endsWith(', 0)') && !c.endsWith('/ 0)');
    const out = {};
    for (const st of ['got', 'missed', 'now']) {
      const el = document.querySelector('[role=img] > span[data-state=' + st + ']');
      if (!el) { out[st] = 'no such bar'; continue; }
      const cs = getComputedStyle(el);
      let card = el.parentElement; while (card && !opaque(getComputedStyle(card).backgroundColor)) card = card.parentElement;
      const fill = st === 'now' ? cs.borderTopColor : cs.backgroundColor;
      const x = L(rgb(fill)), y = L(rgb(getComputedStyle(card).backgroundColor));
      out[st] = Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
    }
    return out;
  });
  for (const scheme of ['dark', 'light']) {
    await load(P, scheme, 1440, 900);
    await page.waitForTimeout(12000); // long enough for two silent five-second bars to appear
    R['heartbeatBars-' + scheme] = await barPair();
    if (scheme === 'light') await page.screenshot({ path: `${OUT}/ours-heartbeat-light-1440.png` });
  }

  // ======== the design review's findings (2026-09-22), each one verified ==================
  const label = (el) => el ? (el.getAttribute('aria-label') || (el.textContent || '').trim()).slice(0, 30) : null;

  // HIGH 1: focus survives a command, and a double press sends ONE command
  await load(P, 'dark', 1440, 900);
  const fwd = page.getByRole('button', { name: 'Forward' });
  await fwd.focus(); await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  R.focusAfterForward = await page.evaluate(() => { const a = document.activeElement; return a.tagName + '|' + (a.textContent || '').trim(); });
  await page.waitForTimeout(3000);
  R.focusAfterForwardSettled = await page.evaluate(() => { const a = document.activeElement; return a.tagName + '|' + (a.textContent || '').trim(); });
  R.forwardWrites = writes.filter((x) => x.body && x.body.command_type === 'open_conveyor').length;
  await load(P, 'dark', 1440, 900);
  const startBtn = page.getByRole('button', { name: 'Start port 1' });
  await startBtn.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); // a fast double press
  await page.waitForTimeout(500);
  R.doublePressStartWrites = writes.filter((x) => x.body && x.body.command_type === 'activate_port').length;
  R.startAriaWhilePending = await page.evaluate(() => { const b = document.querySelector('button[aria-label="Start port 1"]'); return { ariaDisabled: b?.getAttribute('aria-disabled'), nativeDisabled: b?.disabled, focused: document.activeElement === b }; });
  queue.push(FRAME({ portData: FRAME().portData.map((p) => (p.port === 1 ? { ...p, relay_on: true, voltage: 219.8, current: 0.5, watts: 98 } : p)), portStatus: FRAME().portStatus.map((q) => (q.port === 1 ? { ...q, relay_on: true, voltage_valid: true, remaining_seconds: 45 } : q)) }));
  await page.waitForTimeout(1800);
  R.focusAfterStartToStopSwap = await page.evaluate(() => { const a = document.activeElement; return a.tagName + '|' + a.getAttribute('aria-label'); });
  R.port1TimeLeft = await page.locator('article').filter({ hasText: 'Port 1' }).innerText().then((t) => t.replace(/\s+/g, ' '));

  // HIGH 2: after the skip link, the first control is reachable and not under the sticky bars
  await load(P, 'dark', 1440, 900);
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  R.afterSkipLink = await page.evaluate(() => { const a = document.activeElement; const b = a.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { focused: (a.textContent || '').trim().slice(0, 12), top: Math.round(b.top), belowHeaderAndStrip: b.top >= 72 + 30, topmostAtCentreIsIt: !!hit && (a === hit || a.contains(hit)) }; });

  // HIGH 3: a dead socket shows dashes, and no "estimated" note sits beside a dash
  await load(P, 'dark', 1440, 900);
  R.portReadouts = await page.evaluate(() => [...document.querySelectorAll('article')].map((a) => ({ port: a.querySelector('h3').textContent, dd: [...a.querySelectorAll('dd')].map((d) => d.textContent), note: /estimated/.test(a.innerText), left: /left/.test(a.innerText), hasSelect: !!a.querySelector('select'), welded: /may be live/.test(a.innerText) })));

  // MEDIUM 4: the one-place summary of what needs a person
  R.attention = await page.evaluate(() => [...document.querySelectorAll('section[aria-labelledby=attn-h] a')].map((a) => a.textContent.trim() + ' -> ' + a.getAttribute('href')));
  R.attentionTone = await page.evaluate(() => document.querySelector('section[aria-labelledby=attn-h]')?.getAttribute('data-tone'));
  R.overcurrentStopIsSolid = await page.evaluate(() => { const b = document.querySelector('button[aria-label="Stop port 4"]'); return b ? { variant: b.getAttribute('data-variant'), text: b.textContent.trim() } : null; });
  R.weldedStartIsNotPrimary = await page.evaluate(() => document.querySelector('button[aria-label="Start port 3"]')?.getAttribute('data-variant'));

  // MEDIUM 5: offline and never-seen are ONE calm scene, not 25 restatements
  for (const [id, tag] of [[3, 'offline'], [4, 'neverSeen']]) {
    await load('/dashboard/kiosks/' + id + '?mascot=default', 'light', 1440, 900, 'waiting');
    await page.waitForTimeout(11000); // long enough for amber bars to appear IF they were going to
    R[tag] = await page.evaluate(() => ({
      pill: document.querySelector('[class*=big]')?.textContent, tiles: !!document.querySelector('dl[class*=tiles]'), ports: document.querySelectorAll('article').length,
      scene: document.querySelector('main [class*=sceneTitle]')?.textContent, action: [...document.querySelectorAll('main a')].filter((a) => /See alerts/.test(a.textContent)).map((a) => a.getAttribute('href')),
      waitingWords: (document.querySelector('main').innerText.match(/Waiting/g) || []).length, dashes: (document.querySelector('main').innerText.match(/—/g) || []).length,
      bars: (() => { const c = {}; document.querySelectorAll('[role=img] > span[data-state]').forEach((b) => { c[b.dataset.state] = (c[b.dataset.state] || 0) + 1; }); return c; })(),
      controlsStillThere: !!document.querySelector('section[aria-labelledby=controls-h]'),
    }));
    await page.screenshot({ path: `${OUT}/ours-${tag}-light-1440.png` });
  }

  // MEDIUM 6: 320px - the strip fits and no reading spills out of its tile
  await load(P, 'light', 320, 640);
  R.at320 = await page.evaluate(() => {
    const strip = document.querySelector('[role=img][aria-label*="interval"], [role=img][aria-label*="Listening"]');
    const card = document.querySelector('section[aria-label=Connection]');
    const cr = card.getBoundingClientRect(); const bars = [...strip.children].map((b) => b.getBoundingClientRect());
    const dd = [...document.querySelectorAll('article dd')].filter((d) => d.scrollWidth > d.clientWidth + 1).map((d) => d.textContent);
    return { stripFits: strip.scrollWidth <= strip.clientWidth + 1, lastBarRight: Math.round(bars[bars.length - 1].right), cardRight: Math.round(cr.right), barWidths: [...new Set(bars.map((b) => Math.round(b.width * 10) / 10))], overflowingReadings: dd, readoutLayout: getComputedStyle(document.querySelector('article dl')).display + '/' + getComputedStyle(document.querySelector('article dl')).gridTemplateColumns.split(' ').length + ' cols', scrollW: document.documentElement.scrollWidth, innerW: innerWidth };
  });
  await page.screenshot({ path: `${OUT}/ours-light-320-ports.png`, fullPage: true });

  // the chips are 24px pills whose LINK area is grown to 44px by ::after: hit-test 9px above and below each
  await load(P, 'dark', 1440, 900);
  R.chipHitArea = await page.evaluate(() => [...document.querySelectorAll('section[aria-labelledby=attn-h] a')].map((a) => { const r = a.getBoundingClientRect(); const cx = r.left + r.width / 2; const up = document.elementFromPoint(cx, r.top - 9); const down = document.elementFromPoint(cx, r.bottom + 9); return { text: a.textContent.trim().slice(0, 18), pill: Math.round(r.height), upHitsLink: !!up && (up === a || a.contains(up)), downHitsLink: !!down && (down === a || a.contains(down)) }; }));
  // MEDIUM 7: touch targets - every control at least 44px in both directions (inline text links excepted)
  const small = () => page.evaluate(() => [...document.querySelectorAll('main button, main a, main select, main input, header button, [role=dialog] button, [role=dialog] input, .mantine-CloseButton-root')]
    .filter((e) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (b.width === 0 || cs.visibility === 'hidden') return false; if (e.tagName === 'A' && e.closest('p')) return false; return b.height < 43.5 || b.width < 43.5; })
    .map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 22) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)));
  await load(P, 'dark', 1440, 900); R.smallTargets1440 = await small();
  await load(P, 'light', 390, 844); R.smallTargets390 = await small();
  await load(P, 'dark', 1440, 900, 'full', 'fail'); R.smallTargetsFail = await page.evaluate(() => [...document.querySelectorAll('[role=alert] button')].map((b) => Math.round(b.getBoundingClientRect().height)));
  await load(P, 'dark', 1440, 900); await page.getByRole('button', { name: 'Edit' }).click(); await opened('t'); await page.waitForTimeout(450);
  R.smallTargetsDialog = await small();

  // MEDIUM 8: a blank name is refused WITH a message
  await page.getByRole('textbox', { name: 'Name' }).fill('   ');
  const putsBefore = writes.filter((x) => x.m === 'PUT').length;
  await page.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(400);
  R.blankName = await page.evaluate(() => { const i = document.querySelector('[role=dialog] input:not([type=hidden])'); return { error: [...document.querySelectorAll('[role=dialog] [class*=error], [role=dialog] [data-error]')].map((e) => e.textContent.trim()).filter(Boolean).slice(0, 2), ariaInvalid: i?.getAttribute('aria-invalid'), stillOpen: !!document.querySelector('[role=dialog]') }; });
  R.blankNameSentPut = writes.filter((x) => x.m === 'PUT').length - putsBefore;
  await page.screenshot({ path: `${OUT}/ours-edit-blank-dark-1440.png` });

  // MEDIUM 9: names and semantics
  await load(P, 'dark', 1440, 900);
  R.startStopNames = await page.evaluate(() => [...document.querySelectorAll('article button')].map((b) => b.getAttribute('aria-label')));
  R.docTitle = await page.evaluate(() => document.title);
  R.binMeter = await page.evaluate(() => { const m = document.querySelector('[role=meter]'); return m ? { valuenow: m.getAttribute('aria-valuenow'), text: m.getAttribute('aria-valuetext'), label: m.getAttribute('aria-label') } : null; });
  R.binCard = await page.evaluate(() => document.querySelector('section[aria-labelledby=bin-h]').innerText.replace(/\s+/g, ' '));
  R.tableCaption = await page.evaluate(() => document.querySelector('table caption')?.textContent);
  await load('/dashboard/kiosks/999?mascot=default', 'dark', 1440, 900); R.notFoundH1 = await page.evaluate(() => document.querySelector('h1').textContent);
  await load(P, 'dark', 1440, 900, 'failed'); R.failedH1 = await page.evaluate(() => document.querySelector('h1').textContent); R.failedCopy = await page.evaluate(() => document.querySelector('main').innerText.replace(/\s+/g, ' ').slice(0, 160));

  // MEDIUM 11: the bin's number is the hero; a bin-sensor fault is pointed out beside it
  await load(P, 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-dark-1440-review.png`, fullPage: true });

  // ---- keyboard ---------------------------------------------------------------------------
  await load(P, 'light', 1440, 900);
  const stops = []; for (let i = 0; i < 22; i++) { await page.keyboard.press('Tab'); stops.push(await page.evaluate(() => { const a = document.activeElement; return (a.getAttribute('aria-label') || (a.textContent || '').trim() || a.getAttribute('href') || a.tagName).slice(0, 26); })); }
  R.tabStops = stops;
  R.focusRing = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return [c.outlineStyle, c.outlineWidth]; });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load(P, 'dark', 1440, 900);
  R.reducedMotion = await page.evaluate(() => { const c = document.querySelector('article'); return c ? getComputedStyle(c).animationDuration : null; });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  R.consoleErrors = [...new Set(errors)];
  return res;
}
