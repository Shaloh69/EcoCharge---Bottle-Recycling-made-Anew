// Playwright harness for the admin /login redo (brief 16 §5 gate).
// Run with the Playwright MCP's browser_run_code_unsafe { filename }.
// Needs `next dev` for client/web_console on 127.0.0.1:3111 (NODE_OPTIONS=
// --dns-result-order=ipv4first). Mocks /health and /api/auth/login WITH CORS
// headers, because the live API only allows the deployed origins - the real
// probe from a dev origin is a CORS failure, which is the environment, not the
// page. `?mascot=default|male` forces the 1-in-100 roll.
// Second pass 2026-09-22: also exercises every finding of the design review.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/admin/login';
  const BASE = 'http://127.0.0.1:3111/login';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (body, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 160)));

  let healthMode = 'ok';
  let loginMode = 'bad';
  let loginRequests = 0;
  await page.route('**/health', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (healthMode === 'down') return r.abort('failed');
    return r.fulfill(json({ status: 'ok', ts: '2026-09-22T09:14:37.000Z' }));
  });
  await page.route('**/api/auth/login', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    loginRequests++;
    if (loginMode === 'abort') return r.abort('failed');
    if (loginMode === 'bad') return r.fulfill(json({ error: 'invalid credentials' }, 401));
    return r.fulfill(json({ access_token: 'x', user: { id: 1, name: 'Ops', email: 'ops@ecocharge.test', is_admin: false } }));
  });

  const setScheme = async (s) => { await page.evaluate((v) => localStorage.setItem('mantine-color-scheme-value', v), s); };
  const load = async (q, scheme, w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + q, { waitUntil: 'networkidle', timeout: 60000 });
    await setScheme(scheme);
    await page.reload({ waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    // React must have attached to the form before anything is typed or clicked: after a
    // cold `next dev` start the bundle can take seconds, and a click before that submits
    // the form natively (a page reload, no error alert).
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps')); }, null, { timeout: 60000 });
    await page.waitForTimeout(900);
    const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 }));
    if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard failed ' + JSON.stringify(g));
  };

  const res = { shots: {}, checks: {}, review: {} };
  const R = res.review;
  const vps = { 1440: [1440, 900], 768: [768, 1024], 390: [390, 844] };

  // rendered contrast of the primary button, computed from what the browser painted
  const cr = () => page.evaluate(() => {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); return 0.2126 * lin(m[0]) + 0.7152 * lin(m[1]) + 0.0722 * lin(m[2]); };
    const c = getComputedStyle(document.querySelector('button[type=submit]'));
    const x = L(c.color), y = L(c.backgroundColor);
    return { label: c.color, fill: c.backgroundColor, ratio: Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 };
  });

  for (const scheme of ['dark', 'light']) {
    for (const [k, [w, h]] of Object.entries(vps)) {
      await load('?mascot=default', scheme, w, h);
      await page.screenshot({ path: `${OUT}/ours-${scheme}-${k}.png` });
      const m = await page.evaluate(() => {
        const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
        const btn = document.querySelector('button[type=submit]'); const bb = btn.getBoundingClientRect();
        const hit = document.elementFromPoint(bb.left + bb.width / 2, bb.top + bb.height / 2);
        const h = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
        const seg = [...document.querySelectorAll('[role=radiogroup] label')].map((l) => { const b = l.getBoundingClientRect(); return Math.round(b.width) + 'x' + Math.round(b.height); });
        return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, docH: document.documentElement.scrollHeight, innerH: innerHeight, form: r('form'), panel: r('aside'), mascot: r('img[data-mascot]'), hitIsButton: !!(hit && btn.contains(hit)), targets: { button: h('button[type=submit]'), email: h('input[type=email]'), seg } };
      });
      m.buttonRendered = await cr();
      res.shots[`${scheme}-${k}`] = m;
    }
  }

  // The easter egg (forced) - dark desktop, light phone
  await load('?mascot=male', 'dark', 1440, 900); await page.screenshot({ path: `${OUT}/ours-egg-dark-1440.png` });
  res.checks.egg1440 = await page.evaluate(() => document.querySelector('img[data-mascot]')?.getAttribute('data-mascot'));
  await load('?mascot=male', 'light', 390, 844); await page.screenshot({ path: `${OUT}/ours-egg-light-390.png` });

  // Failure: wrong password -> inline error BELOW the button, focus back on the password
  await load('?mascot=default', 'dark', 1440, 900);
  await page.getByLabel('Email').fill('ops@ecocharge.test');
  await page.locator('input[autocomplete=current-password]').fill('wrong-password');
  const topBefore = await page.evaluate(() => Math.round(document.querySelector('input[type=email]').getBoundingClientRect().top));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForSelector('form [role=alert]', { timeout: 8000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/ours-error-dark-1440.png` });
  R.wrongPassword = { text: await page.locator('form [role=alert]').first().innerText(), emailMovedPx: (await page.evaluate(() => Math.round(document.querySelector('input[type=email]').getBoundingClientRect().top))) - topBefore, focusIsPassword: await page.evaluate(() => document.activeElement?.getAttribute('autocomplete')) };

  // A non-admin account is refused with its own sentence
  loginMode = 'nonadmin';
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForFunction(() => document.querySelector('form [role=alert]')?.textContent?.includes("isn't an admin"), null, { timeout: 8000 });
  R.nonAdmin = { text: await page.locator('form [role=alert]').first().innerText(), stayedOnLogin: page.url().includes('/login') };
  loginMode = 'bad';

  // The door status when the API cannot be reached
  healthMode = 'down';
  await load('?mascot=default', 'dark', 1440, 900);
  await page.screenshot({ path: `${OUT}/ours-down-dark-1440.png` });
  R.doorDown = await page.locator('aside').innerText();
  healthMode = 'ok';

  // Rendered button: rest, hover, pressed - both themes; focus rings on both fields
  for (const scheme of ['dark', 'light']) {
    await load('?mascot=default', scheme, 1440, 900);
    const btn = page.locator('button[type=submit]');
    const rest = await cr();
    await btn.hover(); await page.waitForTimeout(300);
    const hover = await cr();
    const bb = await btn.boundingBox();
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await page.waitForTimeout(200);
    const pressed = await page.evaluate(() => getComputedStyle(document.querySelector('button[type=submit]')).transform);
    await page.mouse.up(); await page.mouse.move(5, 5);
    await page.locator('input[type=email]').focus();
    const eRing = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('input[type=email]')); return [c.outlineStyle, c.outlineWidth, c.outlineColor]; });
    await page.locator('input[autocomplete=current-password]').focus();
    const pRing = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.mantine-PasswordInput-input')); return [c.outlineStyle, c.outlineWidth, c.outlineColor]; });
    R['button-' + scheme] = { rest, hover, pressedTransform: pressed, focusRing: { email: eRing, password: pRing } };
  }

  // Empty submit sends nothing and points at the field
  await load('?mascot=default', 'dark', 1440, 900);
  loginRequests = 0;
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForSelector('form [role=alert]');
  R.emptySubmit = { requests: loginRequests, text: await page.locator('form [role=alert]').innerText(), focusType: await page.evaluate(() => document.activeElement?.getAttribute('type')) };

  // Server unreachable: a real sentence, and focus returns to the password
  loginMode = 'abort';
  await page.getByLabel('Email').fill('ops@ecocharge.test'); await page.locator('input[autocomplete=current-password]').fill('x');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForFunction(() => /reach the server/.test(document.querySelector('form [role=alert]')?.textContent || ''), null, { timeout: 8000 });
  await page.waitForTimeout(300);
  R.networkDown = { text: await page.locator('form [role=alert]').innerText(), focusIsPassword: await page.evaluate(() => document.activeElement?.getAttribute('autocomplete')), noRawFetchText: !(await page.locator('body').innerText()).includes('Failed to fetch') };
  await page.screenshot({ path: `${OUT}/ours-network-down-dark-1440.png` });
  loginMode = 'bad';

  // The reveal toggle is reachable by keyboard and says its state
  await load('?mascot=default', 'light', 1440, 900);
  await page.locator('input[type=email]').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  const tog = await page.evaluate(() => { const a = document.activeElement; return { label: a.getAttribute('aria-label'), pressed: a.getAttribute('aria-pressed'), hidden: a.getAttribute('aria-hidden') }; });
  await page.keyboard.press('Space'); await page.waitForTimeout(150);
  R.reveal = { before: tog, afterSpace: await page.evaluate(() => ({ type: document.querySelector('input[autocomplete=current-password]').type, label: document.activeElement.getAttribute('aria-label'), pressed: document.activeElement.getAttribute('aria-pressed') })) };

  // Theme: ONE click from light to dark, radio semantics
  await page.locator('[role=radiogroup] label').nth(2).click(); await page.waitForTimeout(200); // Light, System, Dark
  R.themeOneClick = { stored: await page.evaluate(() => localStorage.getItem('mantine-color-scheme-value')), attr: await page.evaluate(() => document.documentElement.getAttribute('data-mantine-color-scheme')), radios: await page.getByRole('radio').count() };

  // Only the API state is a live region
  R.liveRegions = await page.locator('aside [aria-live]').count();

  // The blob drifts on the PATH: the svg box must not move (it exposed a strip)
  const box = () => page.evaluate(() => { const r = document.querySelector('aside svg').getBoundingClientRect(); return { svg: [r.left, r.top, r.width, r.height].map(Math.round), pathT: getComputedStyle(document.querySelector('aside svg path')).transform }; });
  const d1 = await box(); await page.waitForTimeout(3500); const d2 = await box();
  R.drift = { svgBoxStill: JSON.stringify(d1.svg) === JSON.stringify(d2.svg), pathMoved: d1.pathT !== d2.pathT };

  // Short and wide desktop windows: the mascot must stay off the headline
  for (const [w, h, scheme] of [[1280, 600, 'dark'], [1366, 680, 'dark'], [1920, 1080, 'light']]) {
    await load('?mascot=default', scheme, w, h);
    await page.screenshot({ path: `${OUT}/ours-${scheme}-${w}x${h}.png` });
    R[`window-${w}x${h}`] = await page.evaluate(() => { const st = document.querySelector('aside p').getBoundingClientRect(), m = document.querySelector('img[data-mascot]').getBoundingClientRect(); return { statementBottom: Math.round(st.bottom), mascotTop: Math.round(m.top), clearance: Math.round(m.top - st.bottom), scrollW: document.documentElement.scrollWidth, innerW: innerWidth }; });
  }

  // Reduced motion: the entrance must collapse to nothing
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load('?mascot=default', 'dark', 1440, 900);
  res.checks.reducedMotion = await page.evaluate(() => { const m = document.querySelector('img[data-mascot]'); return m ? getComputedStyle(m).animationDuration : null; });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  res.checks.consoleErrors = errors;
  return res;
}
