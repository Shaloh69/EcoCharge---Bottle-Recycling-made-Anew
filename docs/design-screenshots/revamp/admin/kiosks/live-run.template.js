// TEMPLATE (no secrets) for a REAL-data run of an admin page: the mocks in each
// harness prove layout, only the real API proves the data (2026-09-22: the real
// fleet showed a server status of "online" for a kiosk last seen 22 hours before).
//
// The live API allows only the deployed origins (CORS), so a dev page cannot call
// it. This proxies ONLY the API host through Playwright, server-side, adding the
// CORS headers the deployed origins get natively. No server change.
//
// To use: copy this file to the git-IGNORED .playwright-mcp/ (the MCP only loads
// scripts from inside the repo), fill the three markers in the CODE below (the LIVE
// and PAGE_PATH lines), run it with browser_run_code_unsafe { filename }, then DELETE
// the filled copy. Fill each marker on its own code line only: a global replace also
// rewrites comments, and an earlier one printed the session token into the tool output.
// Screenshots land in .playwright-mcp/live/ (also git-ignored): copy into docs/ only
// pages with no personal data (no user emails or names).
//   the API marker    the current API tunnel URL (show_urls.ps1 on the host)
//   the token marker  a fresh login of the temporary admin (POST /api/auth/login with
//                     the creds in the user-profile temp-admin file); it lasts 4 hours
//   the page marker   the page under test, e.g. /dashboard/kiosks
async (page) => {
  const LIVE = { api: '__API_URL__', token: '__ADMIN_TOKEN__', user: { id: 9, name: 'UI redo (temporary)', email: 'ui-redo-tmp-20260922@ecocharge.test', is_admin: true } };
  const PAGE_PATH = '__PAGE_PATH__';
  const OUT = 'D:/Projects-Shem/Thesis/2026/EcoCharge/.playwright-mcp/live';
  const BASE = 'http://127.0.0.1:3111';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const errors = []; const seen = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^\s)]+/g, '<url>').slice(0, 130)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));

  await page.route(LIVE.api + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try {
      const resp = await route.fetch({ timeout: 70000 });
      const h = { ...resp.headers(), ...cors }; delete h['content-encoding']; delete h['content-length']; delete h['transfer-encoding'];
      seen.push(req.method() + ' ' + req.url().replace(LIVE.api, '').split('?')[0] + ' -> ' + resp.status());
      return route.fulfill({ status: resp.status(), headers: h, body: await resp.body() });
    } catch (e) { seen.push('FAIL ' + req.url().replace(LIVE.api, '').split('?')[0]); return route.abort('failed'); }
  });

  const seed = async (scheme) => {
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([s, tok, u]) => { localStorage.setItem('mantine-color-scheme-value', s); sessionStorage.setItem('admin_token', tok); sessionStorage.setItem('admin_user', JSON.stringify(u)); document.cookie = 'admin_authed=1; path=/'; }, [scheme, LIVE.token, LIVE.user]);
  };
  const guard = async (w) => { const g = await page.evaluate(() => ({ w: innerWidth, dpr: Math.round(devicePixelRatio * 100) / 100 })); if (g.w !== w || g.dpr !== 1) throw new Error('zoom guard ' + JSON.stringify(g)); };
  const out = {};

  for (const [scheme, w, h] of [['dark', 1440, 900], ['light', 390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await seed(scheme);
    await page.goto(BASE + PAGE_PATH + '?mascot=default', { waitUntil: 'load', timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(7000); // real round trips through a tunnel: give them time
    await guard(w);
    await page.screenshot({ path: `${OUT}/page-${scheme}-${w}.png` });
    out[`${scheme}-${w}`] = await page.evaluate(() => ({
      url: location.pathname,
      text: document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 400),
      liveBadge: document.querySelector('[aria-live]')?.textContent,
      strip: !!document.querySelector('[role=alert]'),
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
    }));
  }
  out.requests = [...new Set(seen)];
  out.consoleErrors = [...new Set(errors)];
  return out;
}
