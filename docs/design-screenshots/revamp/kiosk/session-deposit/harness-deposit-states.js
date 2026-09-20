async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const ok = { entrance: 'ok', bin_top: 'ok', bin_bot: 'ok' };
  const free = [1, 2, 3, 4].map((n) => ({ port: n, available: true, relay_on: false, voltage: 0, current: 0, watts: 0, remaining_seconds: null, elapsed_seconds: null, started_at: null }));
  let S = {}; let seq = 0; let approved = false; let detectCalls = 0;
  const frame = (extra = {}) => ({ type: 'ports', ports: free, fsmState: 'idle', bottleAtEntrance: false, binLevel: 42, binStatus: 'ok', binAlmostFull: false, binFull: false, ultrasonic: { entrance_cm: 30, bin_top_cm: 60, bin_bot_cm: 80 }, ultrasonicFault: S.fault ?? ok, sensorLink: true, ...extra });

  // The camera: a synthetic feed (a bottle-ish shape that moves), or a denial for F4.
  await page.addInitScript(() => {
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia = async () => {
      if (location.search.includes('camfail')) throw new DOMException('denied', 'NotAllowedError');
      const c = document.createElement('canvas'); c.width = 640; c.height = 480;
      const x = c.getContext('2d'); let t = 0;
      setInterval(() => { t++; x.fillStyle = '#26332d'; x.fillRect(0, 0, 640, 480); x.fillStyle = '#a9d8ea'; x.fillRect(270 + Math.sin(t / 8) * 10, 110, 100, 290); x.fillStyle = '#1f7a3a'; x.fillRect(296 + Math.sin(t / 8) * 10, 76, 48, 38); x.fillStyle = '#ffffff'; x.fillRect(270 + Math.sin(t / 8) * 10, 210, 100, 60); }, 80);
      return c.captureStream(12);
    };
  });

  await page.route(API + '/**', async (route) => {
    const r = route.request(); const u = r.url();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const j = (b, st = 200) => route.fulfill({ status: st, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/bottle/approve')) { approved = true; return S.approveFails ? j({ error: 'boom' }, 500) : j({ ok: true, deposit_id: 77 }); }
    if (u.includes('/bottle/reject')) return j({ rejected: true });
    if (u.includes('/users/me/credits')) return j({ credit_balance: S.credits ?? 5 });
    if (u.includes('/events')) {
      await page.waitForTimeout(seq === 0 ? 50 : 900);
      seq += 1;
      const events = [];
      if (S.entranceAt && seq === S.entranceAt) events.push(frame({ bottleAtEntrance: true, fsmState: 'scanning' }));
      else events.push(frame({ fsmState: approved ? 'confirming' : 'idle' }));
      if (seq > (S.entranceAt ?? 1e9)) events.push({ type: 'nudgeDone', seq, stillMs: 300 });
      if (S.confirm && approved) events.push({ type: 'bottleInBin', confirmed: true, deposit_id: 77, credits_awarded: 2 });
      return j({ seq, events });
    }
    return j({});
  });
  await page.route(BASE + '/api/detect**', async (route) => {
    detectCalls += 1;
    if (S.detect === 'hang') return; // never answers: the client's own limit must fire
    if (S.detect === 'down') return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"ai down"}' });
    const res = S.detect === 'accept' ? { detected: true, confidence: 0.86, brand: 'Nature Spring', volume_ml: 500, condition: 'good' }
      : { detected: false, confidence: 0.05, brand: null, volume_ml: null, condition: null };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(res) });
  });
  await page.route(BASE + '/api/health-ai', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"online":true}' }));

  await page.setViewportSize({ width: 1080, height: 1920 });
  const guard = async () => { const e = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]); if (e[0] !== 1080 || e[1] !== 1920 || Math.abs(e[2] - 1) > 0.01) throw new Error('bad viewport ' + e); };
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 110)); });
  const seed = async (extra = {}) => {
    await page.goto(BASE + '/__seed'); await page.waitForTimeout(400);
    await page.evaluate((x) => { sessionStorage.clear(); sessionStorage.setItem('token', 'demo.kiosk.token'); sessionStorage.setItem('session', '999'); sessionStorage.setItem('user', JSON.stringify({ id: 7, name: 'Maria Santos', credit_balance: 5 })); for (const [k, v] of Object.entries(x)) sessionStorage.setItem(k, v); }, extra);
  };
  const shot = async (dir, name) => { await guard(); await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); await page.screenshot({ path: OUT + dir + '/' + name + '.png', animations: 'disabled' }); };
  const phase = () => page.evaluate(() => document.querySelector('h1')?.textContent ?? null);
  const R = {};
  const run = async (state, url) => { S = state; seq = 0; approved = false; detectCalls = 0; await seed(state.storage); await page.goto(BASE + url); };

  // Deposit phases
  await run({ credits: 5 }, '/session/deposit?mode=credit');
  await page.waitForTimeout(3500); R.waiting = await phase(); await shot('session-deposit', 'deposit-waiting');
  await run({ entranceAt: 2, detect: 'none' }, '/session/deposit?mode=credit');
  await page.waitForTimeout(5000); R.scanning = await phase(); await shot('session-deposit', 'deposit-scanning');
  await run({ entranceAt: 2, detect: 'accept' }, '/session/deposit?mode=credit');
  await page.waitForTimeout(5000); R.binWait = await phase(); await shot('session-deposit', 'deposit-bin-wait');
  await run({ entranceAt: 2, detect: 'accept', confirm: true }, '/session/deposit?mode=credit');
  await page.waitForTimeout(4200); R.confirmed = await phase(); await shot('session-deposit', 'deposit-bin-confirmed');
  await page.waitForURL('**/session/result**', { timeout: 10000 }); await page.waitForTimeout(1500);
  R.acceptedResult = await phase(); await shot('session-result', 'result-A8-accepted');
  // Outcomes on the deposit page
  await run({}, '/session/deposit?mode=credit&camfail=1');
  await page.waitForTimeout(3000); R.F4 = await phase(); await shot('session-deposit', 'deposit-F4-camera-off');
  await run({ fault: { entrance: 'no_echo_start', bin_top: 'ok', bin_bot: 'ok' } }, '/session/deposit?mode=credit');
  await page.waitForTimeout(6500); R.K4 = await phase(); await shot('session-deposit', 'deposit-K4-A6-entrance-fault');
  await run({ entranceAt: 2, detect: 'accept', approveFails: true }, '/session/deposit?mode=credit');
  await page.waitForTimeout(5500); R.F1 = await phase(); await shot('session-deposit', 'deposit-F1-server');
  // D6: a scanner outage ends after two failed looks, not six
  for (const mode of ['down', 'hang']) {
    await run({ entranceAt: 2, detect: mode }, '/session/deposit?mode=credit');
    const t0 = Date.now();
    await page.waitForURL('**/session/result**', { timeout: 70000 });
    R['D6-' + mode] = { ms: Date.now() - t0, reason: (page.url().match(/reason=([a-z_]+)/) || [])[1], detectCalls };
  }
  // Roles: <main> stays a landmark; faults alert, warnings are polite
  await run({}, '/session/result?mode=credit&status=rejected&reason=scanner_unavailable'); await page.waitForTimeout(1500);
  R.rolesFault = await page.evaluate(() => ({ mainRole: document.querySelector('main')?.getAttribute('role'), live: document.querySelector('main [role]')?.getAttribute('role') }));
  await run({}, '/session/result?mode=credit&status=rejected&reason=low_confidence&conf=0.31'); await page.waitForTimeout(1500);
  R.rolesWarn = await page.evaluate(() => document.querySelector('main [role]')?.getAttribute('role'));
  // Reduced motion: the ring is stepped from the seconds left, never empty
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await run({}, '/session/result?mode=credit&status=rejected&reason=nothing_detected'); await page.waitForTimeout(4200);
  R.reducedRing = await page.evaluate(() => { const c = document.querySelectorAll('main svg circle')[1]; return { offset: c?.getAttribute('stroke-dashoffset'), cls: c?.getAttribute('class'), text: document.querySelector('main p:last-of-type')?.textContent }; });
  await shot('session-result', 'result-reduced-motion-ring');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Reject reasons C1-C5
  for (const [reason, extra] of [['nothing_detected', ''], ['low_confidence', '&conf=0.31'], ['scanner_unavailable', ''], ['bin_not_detected', ''], ['bin_timeout', '']]) {
    await run({}, `/session/result?mode=credit&status=rejected&reason=${reason}${extra}`);
    await page.waitForTimeout(2200); R['C-' + reason] = await phase(); await shot('session-result', 'result-' + reason);
  }
  // Bin full, with and without credits
  await run({ credits: 5 }, '/session/bin-full'); await page.waitForTimeout(2500); R.binFull5 = await phase(); await shot('session-bin-full', 'bin-full-with-credits');
  await run({ credits: 0 }, '/session/bin-full'); await page.waitForTimeout(2500); await shot('session-bin-full', 'bin-full-no-credits');
  // K1 for real: a reject screen goes home by itself and ends the visit
  await run({}, '/session/result?mode=credit&status=rejected&reason=nothing_detected');
  await page.waitForURL('**/start', { timeout: 25000 });
  R.K1 = { landed: page.url().replace(/^https?:\/\/[^/]+/, ''), storage: await page.evaluate(() => Object.keys(sessionStorage)) };
  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  return { R, errs: [...new Set(errs)] };
}
