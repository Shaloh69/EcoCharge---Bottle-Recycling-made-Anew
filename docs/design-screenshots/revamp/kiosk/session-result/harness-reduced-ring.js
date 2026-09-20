async (page) => {
  const BASE = 'http://127.0.0.2:3113';
  const API = 'https://usually-general-executed-smaller.trycloudflare.com';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route(API + '/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (r.url().includes('/events')) { await page.waitForTimeout(900); return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"seq":1,"events":[]}' }); }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"credit_balance":5}' });
  });
  await page.setViewportSize({ width: 1080, height: 1920 });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)); });
  const seed = async (name) => {
    await page.goto(BASE + '/__seed'); await page.waitForTimeout(300);
    await page.evaluate((n) => { sessionStorage.clear(); sessionStorage.setItem('token', 'demo.kiosk.token'); sessionStorage.setItem('session', '999'); sessionStorage.setItem('user', JSON.stringify({ id: 7, name: n, credit_balance: 5 })); }, name);
  };
  const ring = () => page.evaluate(() => {
    const c = [...document.querySelectorAll('circle.countdown-sweep')][0];
    const cs = c && getComputedStyle(c);
    return { anim: cs?.animationName, offset: cs?.strokeDashoffset };
  });
  const R = {};
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed('Maria Santos');
  await page.goto(BASE + '/session/result?mode=credit&status=rejected&reason=nothing_detected');
  await page.waitForTimeout(1200); R.resultEarly = await ring();
  await page.waitForTimeout(3000); R.resultLater = await ring();
  await page.screenshot({ path: OUT + 'session-result/result-reduced-motion-ring.png' });
  await seed('Maximiliano Fernandez');
  await page.goto(BASE + '/auth/linked'); await page.waitForTimeout(2200);
  R.linked = await ring();
  R.linkedTitle = await page.evaluate(() => { const h = document.querySelector('h1'); const r = h.getBoundingClientRect(); return { text: h.textContent, h: Math.round(r.height), fs: getComputedStyle(h).fontSize }; });
  await page.screenshot({ path: OUT + 'auth-linked/auth-linked-long-name-reduced.png' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  R.errs = [...new Set(errs)];
  return R;
}
