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
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err && err.message)));

await page.goto(origin + '/harness.html?menuprobe=1', { waitUntil: 'load', timeout: 20000 });
await page.waitForFunction('window.__MENU_PROBE', null, { timeout: 10000 });
const probe = await page.evaluate('window.__MENU_PROBE');

await browser.close();
server.close();

console.log(JSON.stringify({ probe, errors }, null, 2));
process.exit(probe && probe.textarea && probe.textarea.hasMenu && probe.ce && probe.ce.hasMenu ? 0 : 1);
