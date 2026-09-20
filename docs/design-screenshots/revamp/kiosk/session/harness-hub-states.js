async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/session/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const now = Date.now();
  const port = (n, busy, el = 754, rem = 1046) => ({ port: n, available: !busy, relay_on: busy, voltage: 0, current: 0, watts: 0, remaining_seconds: busy ? rem : null, elapsed_seconds: busy ? el : null, started_at: busy ? new Date(now - el * 1000).toISOString() : null, metering: 'untrusted' });
  const ok = { entrance: 'ok', bin_top: 'ok', bin_bot: 'ok' };
  let S; let seq = 0;
  const frame = () => ({ type: 'ports', ports: S.ports, fsmState: 'idle', bottleAtEntrance: false, binLevel: S.binLevel ?? 42, binStatus: 'ok', binAlmostFull: !!S.almostFull, binFull: false, ultrasonic: { entrance_cm: 30, bin_top_cm: 60, bin_bot_cm: 80 }, ultrasonicFault: S.fault ?? ok, sensorLink: true });
  await page.route(API + '/**', async (route) => {
    const r = route.request(); const u = r.url();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const j = (b) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/users/me/credits')) return j({ credit_balance: S.credits });
    if (u.includes('/tariff')) return j({ tiers: [{ label: 'Small', max_ml: 350, credits: 1 }, { label: 'Medium', max_ml: 500, credits: 2 }, { label: 'Large', max_ml: null, credits: 3 }], minutes_per_credit: 10, max_charging_seconds: 3600 });
    if (u.includes('/events')) {
      await page.waitForTimeout(seq === 0 ? 50 : 1500);
      seq += 1;
      const events = [frame()];
      if (S.reject && seq === 2) events.push({ type: 'unsupportedLoad', port: 3, watts: 900, maxWatts: 130, refundedCredits: 1, message: 'A device that is not a phone, power bank or laptop was plugged into port 3. This kiosk charges phones, power banks and laptops only. Your 1 credit(s) were refunded.' });
      return j({ seq, events });
    }
    if (u.includes('/ports')) return j(S.ports);
    return j({});
  });
  await page.route(BASE + '/api/health-ai', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ online: true }) }));
  await page.setViewportSize({ width: 1080, height: 1920 });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 120)); });
  const scenarios = [
    ['hub-normal', 'default', { credits: 12, ports: [port(1, false), port(2, true), port(3, false), port(4, true, 2410, 590)] }],
    ['hub-easter-egg', 'male', { credits: 12, ports: [port(1, false), port(2, true), port(3, false), port(4, true, 2410, 590)] }],
    ['hub-zero-credits', 'default', { credits: 0, ports: [port(1, false), port(2, false), port(3, false), port(4, false)] }],
    ['hub-A6-entrance-fault', 'default', { credits: 12, ports: [port(1, false), port(2, false), port(3, false), port(4, false)], fault: { entrance: 'no_echo_start', bin_top: 'ok', bin_bot: 'ok' } }],
    ['hub-A4-almost-full', 'default', { credits: 5, ports: [port(1, false), port(2, true), port(3, false), port(4, false)], almostFull: true, binLevel: 88 }],
    ['hub-A11-refused-device', 'default', { credits: 5, ports: [port(1, false), port(2, true), port(3, false), port(4, false)], reject: true }],
    ['hub-no-port-data', 'default', { credits: 5, ports: [] }],
    ['hub-slots-full', 'default', { credits: 5, ports: [port(1, true), port(2, true, 300, 290), port(3, true), port(4, true, 2410, 590)], pressCharge: true }],
  ];
  const results = {};
  for (const [name, mascot, state] of scenarios) {
    S = state; seq = 0;
    // Seed on a 404 page: the K2 guard acts only on home, /auth and visit
    // pages, so it cannot end (and reload) the visit mid-seed.
    await page.goto(BASE + '/__seed');
    await page.waitForTimeout(500);
    await page.evaluate(() => { sessionStorage.clear(); sessionStorage.setItem('token', 'demo.kiosk.token'); sessionStorage.setItem('session', '999'); sessionStorage.setItem('user', JSON.stringify({ id: 7, name: 'Maria Santos', credit_balance: 12 })); });
    await page.goto(BASE + '/session?mascot=' + mascot);
    await page.waitForTimeout(state.fault ? 8000 : 4500);
    const e = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
    if (e[0] !== 1080 || e[1] !== 1920 || Math.abs(e[2] - 1) > 0.01) throw new Error('bad viewport ' + e);
    if (state.pressCharge) { await page.getByRole('button', { name: /Charge now/ }).click(); await page.waitForTimeout(800); }
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.screenshot({ path: OUT + name + '.png', animations: 'disabled' });
    results[name] = await page.evaluate(() => ({
      deposit: document.querySelector('button[aria-describedby="deposit-why"], button:has(#deposit-why)')?.disabled,
      charge: [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Charge now'))?.disabled,
      notice: document.querySelector('[role="alert"], [role="status"]')?.textContent?.slice(0, 90) ?? null,
      overflow: document.documentElement.scrollHeight > 1920,
      railBottom: Math.round(document.querySelector('section[aria-label="Charging slots"]')?.getBoundingClientRect().bottom ?? 0),
    }));
  }
  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  return { results, errs: [...new Set(errs)] };
}
