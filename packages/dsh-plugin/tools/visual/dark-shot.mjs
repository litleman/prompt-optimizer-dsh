/**
 * 单独截一张「深色外观」的首页图：先写 localStorage，再渲染。
 * 用法：node tools/visual/dark-shot.mjs <guiUrl> [out.png]
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const gui = process.argv[2] || 'http://127.0.0.1:57776';
const out = process.argv[3] || join(here, 'out', 'dark-01-home.png');

const files = {
  '/harness.html': [join(here, 'harness.html'), 'text/html; charset=utf-8'],
  '/dist/client.js': [join(root, 'dist', 'client.js'), 'text/javascript; charset=utf-8'],
};

const server = createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  const hit = files[path];
  if (!hit) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': hit[1] });
  res.end(readFileSync(hit[0]));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const templates = await fetch(gui + '/api/prompt-optimizer-dsh/templates').then((one) => one.json());
const config = await fetch(gui + '/api/prompt-optimizer-dsh/config').then((one) => one.json());

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
await page.addInitScript(() => {
  localStorage.setItem('pod-appearance', 'dark');
});
await page.route('**/api/prompt-optimizer-dsh/**', async (route) => {
  const url = route.request().url();
  if (url.includes('/config')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(config) });
    return;
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(templates) });
});
await page.goto(origin + '/harness.html', { waitUntil: 'load', timeout: 20000 });
await page.waitForSelector('.pod-root .pod-card', { timeout: 15000 });
await page.waitForTimeout(400);
const layout = await page.evaluate(() => {
  const rootEl = document.querySelector('.pod-root');
  return {
    theme: rootEl.dataset.podTheme,
    cards: document.querySelectorAll('.pod-card').length,
    cols: getComputedStyle(document.querySelector('.pod-grid')).gridTemplateColumns.split(' ').length,
    text: getComputedStyle(document.querySelector('.pod-card')).color,
    surface: getComputedStyle(rootEl).backgroundColor,
  };
});
await page.screenshot({ path: out, fullPage: false });
writeFileSync(out + '.json', JSON.stringify({ layout }, null, 2), 'utf8');
await browser.close();
server.close();
console.log('shot ' + out);
console.log(JSON.stringify(layout));
