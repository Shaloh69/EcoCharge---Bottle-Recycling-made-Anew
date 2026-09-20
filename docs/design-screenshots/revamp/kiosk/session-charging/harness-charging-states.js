async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/session-charging/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const ok = { entrance: 'ok', bin_top: 'ok', bin_bot: 'ok' };
  const port = (n, extra = {}) => ({ port: n, available: true, relay_on: false, voltage: 0, current: 0, watts: 0, remaining_seconds: null, elapsed_seconds: null, started_at: null, ...extra });
  let S = {}; let seq = 0; const starts = [];
  const frame = () => ({
    type: 'ports',
    ports: S.ports ?? [port(1), port(2), port(3), port(4)],
    fsmState: 'idle', bottleAtEntrance: false, binLevel: 42, binStatus: 'ok', binAlmostFull: false, binFull: false,
    ultrasonic: { entrance_cm: 30, bin_top_cm: 60, bin_bot_cm: 80 },
    ultrasonicFault: ok, sensorLink: S.link === false ? false : true,
  });

  await page.route(API + '/**', async (route) => {
    const r = route.request(); const u = r.url();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const j = (b, st = 200) => route.fulfill({ status: st, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/charging/start')) {
      starts.push(JSON.parse(r.postData() || '{}'));
      if (S.start === '409') return j({ error: 'port already in use' }, 409);
      if (S.start === '400') return j({ error: 'insufficient credits' }, 400);
      if (S.start === 'down') return route.abort('failed');
      return j({ charging_session: { id: 5, port_number: starts[starts.length - 1].port_number, credits_used: starts[starts.length - 1].credits, duration_seconds: starts[starts.length - 1].credits * 5 * 60, status: 'active', started_at: new Date().toISOString() }, new_balance: 1 }, 201);
    }
    if (u.includes('/users/me/credits')) return j({ credit_balance: S.credits ?? 7 });
    if (u.includes('/kiosk/tariff')) return j({ tiers: [], minutes_per_credit: 5, max_charging_seconds: S.maxSeconds ?? 3600 });
    if (u.includes('/events')) {
      await page.waitForTimeout(seq === 0 ? 50 : 900); seq += 1;
      const events = [frame()];
      // >= 2, not === 2: the PREVIOUS page's in-flight long-poll resolves
      // during the navigation and would otherwise eat the one event.
      if (S.refused && seq >= 2) events.push({ type: 'unsupportedLoad', port: 3, watts: 940, maxWatts: 100, refundedCredits: 2, message: 'That looks like an appliance, not a phone.' });
      return j({ seq, events });
    }
    if (u.includes('/ports')) return j({ ports: frame().ports });
    return j({});
  });
  await page.route(BASE + '/api/health-ai', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"online":true}' }));

  await page.setViewportSize({ width: 1080, height: 1920 });
  const guard = async () => { const e = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]); if (e[0] !== 1080 || e[1] !== 1920 || Math.abs(e[2] - 1) > 0.01) throw new Error('bad viewport ' + e); };
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); });
  const seed = async () => {
    await page.goto(BASE + '/__seed'); await page.waitForTimeout(300);
    await page.evaluate(() => { sessionStorage.clear(); sessionStorage.setItem('token', 'demo.kiosk.token'); sessionStorage.setItem('session', '999'); sessionStorage.setItem('user', JSON.stringify({ id: 7, name: 'Maria Santos', credit_balance: 7 })); });
  };
  const shot = async (name) => { await guard(); await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); await page.screenshot({ path: OUT + name + '.png', animations: 'disabled' }); };
  const run = async (state, url = '/session/charging') => { S = state; seq = 0; starts.length = 0; await seed(); await page.goto(BASE + url); await page.waitForTimeout(2600); };
  const pick = async (n) => { await page.getByRole('button', { name: new RegExp('Slot ' + n) }).first().click(); await page.waitForTimeout(500); };
  const bar = () => page.evaluate(() => { const ps = [...document.querySelectorAll('main p')]; return ps.map((p) => p.innerText.replace(/\s+/g, ' ')).filter((x) => x.includes('min') || x.includes('slot') || x.includes('Slot') || x.includes('credit')).slice(0, 4); });
  const R = {};

  // Normal: pick a slot, step the time up, confirm
  await run({});
  R.idle = await bar(); await shot('charging-idle');
  await pick(2);
  await page.getByRole('button', { name: 'More time' }).click();
  await page.getByRole('button', { name: 'More time' }).click();
  await page.waitForTimeout(400);
  R.picked = await bar(); await shot('charging-slot-picked');
  await page.getByRole('button', { name: /Start charging/ }).click();
  await page.waitForURL('**/receipt/charge**', { timeout: 8000 });
  R.started = { sent: starts[0], url: page.url().split('?')[1] };

  // The cap: 7 credits but only 10 minutes allowed = 2 credits max
  await run({ maxSeconds: 600 });
  R.cap = await bar();
  R.capPlusDisabled = await page.getByRole('button', { name: 'More time' }).isDisabled();
  await page.getByRole('button', { name: 'More time' }).click().catch(() => {});
  await page.waitForTimeout(300);
  R.capAfterPlus = await bar(); await shot('charging-at-cap');

  // F8: the slot goes in the moment before confirming
  await run({ start: '409' }); await pick(1);
  await page.getByRole('button', { name: /Start charging/ }).click();
  await page.waitForTimeout(1500);
  R.f8 = await page.evaluate(() => document.querySelector('h1')?.textContent);
  await shot('charging-F8-port-taken');
  // F8: not enough credits
  await run({ start: '400' }); await pick(1);
  await page.getByRole('button', { name: /Start charging/ }).click();
  await page.waitForTimeout(1500);
  R.f8credits = await page.evaluate(() => document.querySelector('h1')?.textContent);
  await shot('charging-F8-not-enough-credits');
  // F1: the server is unreachable
  await run({ start: 'down' }); await pick(1);
  await page.getByRole('button', { name: /Start charging/ }).click();
  await page.waitForTimeout(1500);
  R.f1 = await page.evaluate(() => document.querySelector('h1')?.textContent);
  await shot('charging-F1-server');
  // A5/K4: the A-to-B link is down, so no relay can close
  await run({ link: false }); await page.waitForTimeout(3000);
  R.a5 = await page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, p: document.querySelector('main [role] p')?.textContent }));
  await shot('charging-K4-link-down');
  // Every slot busy
  await run({ ports: [1, 2, 3, 4].map((n) => port(n, { available: false, relay_on: true, watts: 7, remaining_seconds: 300 + n * 120, elapsed_seconds: 100, started_at: new Date().toISOString() })) });
  R.busy = await page.evaluate(() => document.querySelector('main h2')?.textContent);
  R.confirmDisabled = await page.getByRole('button', { name: /Start charging/ }).isDisabled();
  await shot('charging-all-busy');
  // A11: a device was refused mid-visit - the banner rides above the rail
  await run({ refused: true });
  await page.waitForTimeout(2200);
  R.a11 = await page.evaluate(() => {
    const rail = document.querySelector('section[aria-label="Charging slots"]');
    const panel = document.querySelector('aside');
    return {
      banner: document.body.innerText.includes('switched off'),
      railBottom: Math.round(rail.getBoundingClientRect().bottom),
      panelTop: Math.round(panel.getBoundingClientRect().top),
    };
  });
  await shot('charging-A11-refused-device');
  // No port data at all (a failed fetch): the bar must not claim "all busy"
  await run({ ports: [] });
  R.noData = await page.evaluate(() => {
    const bar = [...document.querySelectorAll('main > div')].pop();
    return bar ? bar.innerText.replace(/\s+/g, ' ') : null;
  });
  await shot('charging-no-port-data');
  // No credits: the button stays off and the card says why
  await run({ credits: 0 }); await pick(1);
  R.noCredits = await page.evaluate(() => ({
    disabled: document.querySelector('main + div, main')?.innerText.includes('Recycle a bottle first'),
    startDisabled: [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Start charging'))?.disabled,
  }));
  await shot('charging-no-credits');
  // The easter egg layout
  await run({}, '/session/charging?mascot=male'); await shot('charging-easter-egg');

  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  return { R, errs: [...new Set(errs)] };
}
