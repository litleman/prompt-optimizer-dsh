/**
 * 回归探针：自诊断面板。
 * 断言：① 悬浮条上有 ⚠ 与 ⋯；② 点 ⋯ 打开面板且写明「页面已渲染：是」；
 *       ③ 捕获到 window 报错后 ⚠ 出现计数；④ 面板里能看到那条报错。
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
await page.waitForSelector('.pod-root', { timeout: 10000 });

const mounted = await page.evaluate(() => ({
  badge: Boolean(document.querySelector('.pm-think-badge')),
  more: Boolean(document.querySelector('.pm-think-more')),
  badgeEmpty: document.querySelector('.pm-think-badge').dataset.empty,
}));

await page.click('.pm-think-more');
await page.waitForSelector('.pm-diag', { timeout: 5000 });
const opened = await page.evaluate(() => document.querySelector('.pm-diag-body').textContent);

await page.evaluate(() => {
  setTimeout(() => {
    throw new Error('probe boom');
  }, 0);
});
await page.waitForTimeout(300);

const afterError = await page.evaluate(() => ({
  badge: document.querySelector('.pm-think-badge').dataset.empty,
  text: document.querySelector('.pm-diag-body').textContent,
}));

await browser.close();
server.close();

const checks = {
  hasBadge: mounted.badge && mounted.more,
  badgeHiddenWhenClean: mounted.badgeEmpty === 'true',
  pageRendered: /页面已渲染：是/.test(opened),
  badgeShowsCount: afterError.badge === 'false',
  capturesError: /probe boom/.test(afterError.text),
  noErrors: errors.filter((one) => !/probe boom/.test(one)).length === 0,
};
console.log(JSON.stringify({ mounted, opened, afterError, checks, errors }, null, 2));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
