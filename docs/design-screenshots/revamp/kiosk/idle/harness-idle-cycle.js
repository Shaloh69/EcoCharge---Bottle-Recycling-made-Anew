async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/idle/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route(API + '/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const j = (b) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.url().includes('/kiosk/tariff')) return j({ tiers: [{ label: 'up to 500 ml', max_ml: 500, credits: 1 }, { label: '501–1000 ml', max_ml: 1000, credits: 2 }, { label: 'above 1000 ml', max_ml: null, credits: 3 }], minutes_per_credit: 5, max_charging_seconds: 3600 });
    if (r.url().includes('/events')) { await page.waitForTimeout(900); return j({ seq: 1, events: [] }); }
    return j({});
  });
  await page.setViewportSize({ width: 1080, height: 1920 });
  const guard = async () => { const e = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]); if (e[0] !== 1080 || e[1] !== 1920 || Math.abs(e[2] - 1) > 0.01) throw new Error('bad viewport ' + e); };
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)); });
  const shot = async (name, anim) => { await guard(); await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); await page.screenshot({ path: OUT + name + '.png', animations: anim ? 'allow' : 'disabled' }); };
  const R = {};

  await page.goto(BASE + '/start');
  await page.waitForTimeout(1500);
  // The idle screen shows after HOME_IDLE_MS (30 s) with no interaction.
  await page.waitForSelector('video', { timeout: 40000 });
  await page.waitForTimeout(2500);
  R.video = await page.evaluate(() => {
    const v = document.querySelector('video');
    const r = v.getBoundingClientRect();
    return {
      currentTime: Number(v.currentTime.toFixed(2)),
      paused: v.paused,
      muted: v.muted,
      duration: Number.isFinite(v.duration) ? Number(v.duration.toFixed(2)) : null,
      src: (v.currentSrc || '').split('/').pop(),
      rightEdge: Math.round(r.right),
      width: Math.round(r.width),
      height: Math.round(r.height),
      videoWidth: v.videoWidth,
    };
  });
  await shot('idle-video', true);

  // After the video the silent pages run; each holds PAGE_MS (6 s).
  await page.waitForFunction(() => !document.querySelector('video'), null, { timeout: 25000 });
  await page.waitForTimeout(1200);
  R.firstPage = await page.evaluate(() => {
    const ps = [...document.querySelectorAll('p')].map((p) => p.innerText.trim());
    const dots = document.querySelectorAll('[aria-hidden] > span.rounded-full').length;
    return { title: ps[0], message: ps[1], hint: ps[ps.length - 1], dots };
  });
  await shot('idle-fact-1', true);
  await page.waitForTimeout(6200);
  R.secondPage = await page.evaluate(() => [...document.querySelectorAll('p')].map((p) => p.innerText.trim())[0]);
  await shot('idle-fact-2', true);

  // A touch anywhere leaves
  await page.mouse.click(540, 900);
  await page.waitForTimeout(1200);
  R.afterTouch = await page.evaluate(() => ({ url: location.pathname, hasVideo: !!document.querySelector('video'), h1: document.querySelector('h1')?.textContent?.slice(0, 40) }));

  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  return { R, errs: [...new Set(errs)] };
}
