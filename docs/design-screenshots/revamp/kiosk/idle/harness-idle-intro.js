// The suit mascot's introduction on the kiosk idle screen (brief 16 V4, user 2026-09-22:
// "I am Bryle Pactoress, yessir!"). Run with browser_run_code_unsafe { filename }; needs
// `next dev -p 3112 -H 127.0.0.1` in client/kiosk_web. Idle shows after 30 s on /start.
//
// Checks: (1) with the suit mascot forced, the idle screen shows his line as large text and
// NO <video> (Buer's video must never play under him); (2) with sound ON the voice file is
// requested, with sound OFF (the shipped default) it is not; (3) after the intro the silent
// pages follow; (4) with Buer (?mascot=default) the video is there and the intro is not.
async (page) => {
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/docs/design-screenshots/revamp/kiosk/idle';
  const BASE = 'http://127.0.0.1:3112';
  const LINE = 'I am Bryle Pactoress, yessir!';
  await page.setViewportSize({ width: 1080, height: 1920 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  const audioRequests = [];
  page.on('request', (r) => { if (r.url().includes('/brand/audio/')) audioRequests.push(r.url().split('/brand/audio/')[1]); });

  const setSound = (muted) => page.evaluate((m) => localStorage.setItem('kiosk.sound', JSON.stringify({ muted: m, volume: 0.6 })), muted);
  const out = {};

  // ---- suit mascot, sound ON ---------------------------------------------------------
  await page.goto(BASE + '/start?mascot=male', { waitUntil: 'load', timeout: 90000 });
  await setSound(false);
  await page.reload({ waitUntil: 'load' });
  const introLine = page.getByText(LINE, { exact: true });
  await introLine.waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/ours-intro-suit-1080.png` });
  out.intro = await page.evaluate(() => {
    const p = [...document.querySelectorAll('p')].find((e) => e.textContent.includes('Bryle'));
    const b = p.getBoundingClientRect();
    const imgs = [...document.querySelectorAll('img[src*="mascot"]')].map((i) => { const r = i.getBoundingClientRect(); return { src: i.getAttribute('src'), box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] }; });
    const hint = [...document.querySelectorAll('p')].find((e) => /touch|tap/i.test(e.textContent));
    const h = hint && hint.getBoundingClientRect();
    return {
      videos: document.querySelectorAll('video').length,
      text: p.textContent, textBox: [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)],
      fontFamily: getComputedStyle(p).fontFamily.slice(0, 40), fontSize: getComputedStyle(p).fontSize,
      mascots: imgs, hintBox: h ? [Math.round(h.left), Math.round(h.top), Math.round(h.right), Math.round(h.bottom)] : null,
      scrollW: document.documentElement.scrollWidth,
    };
  });
  out.audioRequestedWithSoundOn = [...audioRequests];
  // after the intro: the silent pages (a fact page has the small mascot and no intro line)
  await introLine.waitFor({ state: 'detached', timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/ours-after-intro-suit-1080.png` });
  out.afterIntro = await page.evaluate(() => ({ videos: document.querySelectorAll('video').length, introGone: !document.body.innerText.includes('Bryle') }));

  // ---- suit mascot, sound OFF (the shipped default): the line is on screen, nothing is fetched
  audioRequests.length = 0;
  await page.goto(BASE + '/start?mascot=male', { waitUntil: 'load' });
  await setSound(true);
  await page.reload({ waitUntil: 'load' });
  await page.getByText(LINE, { exact: true }).waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForTimeout(1500);
  out.audioRequestedWithSoundOff = [...audioRequests];
  out.textVisibleWhenMuted = true;

  // ---- Buer: her video, no intro -----------------------------------------------------
  await page.goto(BASE + '/start?mascot=default', { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelectorAll('video').length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/ours-video-buer-1080.png` });
  out.buer = await page.evaluate(() => ({ videos: document.querySelectorAll('video').length, introText: document.body.innerText.includes('Bryle') }));

  // ---- Buer never asks for the male voice files
  out.buerAudioRequests = audioRequests.filter((a) => a.includes('male'));
  out.consoleErrors = [...new Set(errors)];
  return out;
}
