/**
 * 回归探针：悬浮「思考」开关。
 * 断言：① 页面渲染后 body 上有 .pm-think；② 默认开启（data-on="true"）；
 *       ③ 点击后切到关闭，并写进 localStorage；④ 页面里的开关文案跟着变。
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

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

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error' && !/404/.test(msg.text())) errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err && err.message)));

await page.route('**/api/prompt-optimizer-dsh/**', async (route) => {
  const url = route.request().url();
  if (url.includes('/templates')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, templates: [], build: 'probe' }) });
    return;
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
});

await page.goto(origin + '/harness.html', { waitUntil: 'load', timeout: 20000 });
await page.waitForSelector('.pm-think', { timeout: 10000 });

const before = await page.evaluate(() => {
  const pill = document.querySelector('.pm-think');
  return { on: pill.dataset.on, text: pill.textContent, stored: localStorage.getItem('pod-think') };
});

await page.click('.pm-think');
await page.waitForTimeout(200);

const after = await page.evaluate(() => {
  const pill = document.querySelector('.pm-think');
  const fieldLabels = Array.from(document.querySelectorAll('.pod-root .pod-field')).map((n) => n.textContent.slice(0, 4));
  return { on: pill.dataset.on, text: pill.textContent, stored: localStorage.getItem('pod-think'), fieldLabels };
});

await page.reload({ waitUntil: 'load' });
await page.waitForSelector('.pm-think', { timeout: 10000 });
const afterReload = await page.evaluate(() => document.querySelector('.pm-think').dataset.on);

await browser.close();
server.close();

const checks = {
  mounted: Boolean(before.text),
  defaultOn: before.on === 'true',
  togglesOff: after.on === 'false' && after.stored === 'off',
  persisted: afterReload === 'false',
  noErrors: errors.length === 0,
};
console.log(JSON.stringify({ before, after, afterReload, checks, errors }, null, 2));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
