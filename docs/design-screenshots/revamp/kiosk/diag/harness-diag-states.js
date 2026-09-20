async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/diag/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const port = (n, extra = {}) => ({ port: n, available: true, relay_on: false, voltage: 0, current: 0, watts: 0, voltage_valid: true, watts_measured: 0.1, metering: 'untrusted', remaining_seconds: null, elapsed_seconds: null, started_at: null, ...extra });
  let S = {}; let seq = 0;
  const frame = () => ({
    type: 'ports',
    ports: S.ports ?? [port(1), port(2, { relay_on: true, voltage: 231, current: 0.06, watts_measured: 6.9 }), port(3), port(4)],
    fsmState: 'idle', bottleAtEntrance: false, binLevel: S.bin ?? 42, binStatus: S.binStatus ?? 'ok', binAlmostFull: false, binFull: false,
    ultrasonic: S.us ?? { entrance_cm: 31.4, bin_top_cm: 60.2, bin_bot_cm: 88.9 },
    ultrasonicFault: S.fault ?? { entrance: 'ok', bin_top: 'ok', bin_bot: 'ok' },
    sensorLink: S.link === false ? false : true,
  });

  await page.route(API + '/**', async (route) => {
    const r = route.request(); const u = r.url();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const j = (b, st = 200) => route.fulfill({ status: st, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/events')) { await page.waitForTimeout(seq === 0 ? 50 : 900); seq += 1; return j({ seq, events: [frame()] }); }
    if (u.includes('/ports')) return j({ ports: frame().ports });
    return j({});
  });
  await page.route(BASE + '/api/health-backend', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: S.backend === 'down' ? '{"online":false,"error":"fetch failed"}' : '{"online":true}' }));
  await page.route(BASE + '/api/health-ai', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: S.ai === 'down' ? '{"online":false,"error":"connect ECONNREFUSED 127.0.0.1:30012"}' : '{"online":true,"model":"yolov8n-bottle"}' }));

  await page.setViewportSize({ width: 1080, height: 1920 });
  const guard = async () => { const e = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]); if (e[0] !== 1080 || e[1] !== 1920 || Math.abs(e[2] - 1) > 0.01) throw new Error('bad viewport ' + e); };
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); });
  const shot = async (name) => { await guard(); await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); await page.screenshot({ path: OUT + name + '.png', animations: 'disabled' }); };
  const rows = () => page.evaluate(() => [...document.querySelectorAll('section[aria-label="Live sensors"] > div')].map((d) => d.innerText.replace(/\s+/g, ' ')).slice(0, 8));
  const R = {};
  const open = async (state) => { S = state; seq = 0; await page.goto(BASE + '/diag'); await page.waitForTimeout(2600); };

  await open({});
  R.beforeRun = await page.evaluate(() => [...document.querySelectorAll('main ul li')].map((l) => l.innerText.replace(/\s+/g, ' ')));
  await shot('diag-not-run');
  await page.getByRole('button', { name: /Run the checks/ }).click();
  await page.waitForTimeout(1800);
  R.afterRun = await page.evaluate(() => [...document.querySelectorAll('main ul li')].map((l) => l.innerText.replace(/\s+/g, ' ')));
  R.sensors = await rows();
  await shot('diag-all-ok');

  // A faulted sensor set: each code renders its own explanation
  await open({ ai: 'down', link: false, binStatus: 'no_echo', bin: null, fault: { entrance: 'no_echo_start', bin_top: 'stuck_high', bin_bot: 'high_before_trig' } });
  await page.getByRole('button', { name: /Run the checks/ }).click();
  await page.waitForTimeout(1800);
  R.faultRows = await rows();
  await shot('diag-faults');

  // A real echo beyond the old 399.5 cm threshold must read as a DISTANCE now
  await open({ us: { entrance_cm: 483.2, bin_top_cm: 60.2, bin_bot_cm: 88.9 }, fault: { entrance: 'ok', bin_top: 'ok', bin_bot: 'ok' } });
  R.longEcho = (await rows()).find((r) => r.startsWith('Entrance'));

  // Sound: mute is the shipped default; turning it on persists.
  // Clear it first - the setting SURVIVES between runs (that is the point),
  // so a second run would otherwise open with sound already on.
  await open({});
  await page.evaluate(() => localStorage.removeItem('kiosk.sound'));
  await page.reload(); await page.waitForTimeout(1800);
  R.soundDefault = await page.evaluate(() => document.querySelector('section[aria-label="Sound"]')?.innerText.replace(/\s+/g, ' '));
  await page.getByRole('button', { name: 'Turn sound on' }).click();
  await page.waitForTimeout(300);
  R.stored = await page.evaluate(() => localStorage.getItem('kiosk.sound'));
  R.sliderEnabled = !(await page.locator('#diag-volume').isDisabled());
  await shot('diag-sound-on');
  await page.reload(); await page.waitForTimeout(1500);
  R.afterReload = await page.evaluate(() => localStorage.getItem('kiosk.sound'));

  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  return { R, errs: [...new Set(errs)] };
}
