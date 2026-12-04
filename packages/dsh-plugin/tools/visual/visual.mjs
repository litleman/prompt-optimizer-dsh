// 视觉验证：把 dist/client.js 放进迷你宿主里真渲染，套上宿主的主题变量，截图各配色/密度/语言。
// 跑法：node tools/visual/visual.mjs [GUI_URL]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..', '..');
const distDir = path.join(pluginDir, 'dist');
const outDir = path.join(here, 'out');
const guiUrl = process.argv[2] || 'http://127.0.0.1:57194';
const TOKENS = [
  'dsw-alias-bg-base', 'dsw-alias-bg-layer-1', 'dsw-alias-bg-layer-2',
  'dsw-alias-border-l1', 'dsw-alias-border-l2', 'dsw-alias-border-l3',
  'dsw-alias-label-primary', 'dsw-alias-label-secondary', 'dsw-alias-label-tertiary',
  'dsw-alias-interactive-bg-hover',
];
const mode = (process.argv[3] || 'dark').toLowerCase();
const DARK = {
  'dsw-alias-bg-base': '#17181a', 'dsw-alias-bg-layer-1': '#1e2023', 'dsw-alias-bg-layer-2': '#25272b',
  'dsw-alias-border-l1': '#2c2f34', 'dsw-alias-border-l2': '#383c42', 'dsw-alias-border-l3': '#4a4f56',
  'dsw-alias-label-primary': '#e9eaec', 'dsw-alias-label-secondary': '#b9bcc2', 'dsw-alias-label-tertiary': '#8b9097',
  'dsw-alias-interactive-bg-hover': '#2a2d31',
};
const LIGHT = {
  'dsw-alias-bg-base': '#ffffff', 'dsw-alias-bg-layer-1': '#f7f8f9', 'dsw-alias-bg-layer-2': '#ffffff',
  'dsw-alias-border-l1': '#e7e9ec', 'dsw-alias-border-l2': '#d5d8dd', 'dsw-alias-border-l3': '#b9bdc4',
  'dsw-alias-label-primary': '#1f2328', 'dsw-alias-label-secondary': '#57606a', 'dsw-alias-label-tertiary': '#6e7781',
  'dsw-alias-interactive-bg-hover': '#f0f1f2',
};
const fallback = mode === 'light' ? LIGHT : DARK;
const tag = mode === 'light' ? 'light-' : '';

const browser = await chromium.launch({ channel: 'msedge' });
const probe = await browser.newPage();
let tokens = {};
try {
  await probe.goto(guiUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await probe.waitForTimeout(1800);
  tokens = await probe.evaluate((names) => {
    const out = {};
    [document.documentElement, document.body].forEach((el) => {
      const style = getComputedStyle(el);
      names.forEach((name) => {
        const value = style.getPropertyValue('--' + name).trim();
        if (value && !out[name]) out[name] = value;
      });
    });
    return out;
  }, TOKENS);
  console.log('tokens from host:', JSON.stringify(tokens));
} catch (error) {
  console.log('host token probe failed:', error.message);
}
await probe.close();
const css = Object.keys(fallback)
  .map((key) => '--' + key + ':' + ((mode === 'light' ? '' : tokens[key]) || fallback[key]) + ';')
  .join('');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/dist/client.js') {
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    res.end(await readFile(path.join(distDir, 'client.js')));
    return;
  }
  if (url.pathname === '/' || url.pathname === '/harness.html') {
    const html = (await readFile(path.join(here, 'harness.html'), 'utf8')).replace('/*TOKENS*/', css);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  res.writeHead(404).end('not found');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

const templates = await (await fetch(guiUrl + '/api/prompt-optimizer-dsh/templates')).json();
const config = await (await fetch(guiUrl + '/api/prompt-optimizer-dsh/config')).json();
console.log('fixtures: templates', (templates.templates || []).length, 'build', templates.build);

const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
await page.route('**/api/prompt-optimizer-dsh/**', async (route) => {
  const url = route.request().url();
  if (url.includes('/templates')) return route.fulfill({ json: templates });
  if (url.includes('/templates') === false && url.includes('/config')) return route.fulfill({ json: config });
  return route.fulfill({ json: { ok: false, error: 'fixture missing' } });
});
await page.goto(origin + '/harness.html', { waitUntil: 'load', timeout: 20000 });
await page.waitForSelector('.pod-card', { timeout: 15000 });
await page.waitForTimeout(300);

await page.addStyleTag({ content: 'button{display:block;text-align:center;justify-content:center;align-items:center;background:transparent;border:0;width:100%} .pod-card button,.pod-card{text-align:center} div{text-align:center} section>div{display:block}' });
await page.waitForTimeout(300);
async function shot(name) {
  await page.waitForTimeout(240);
  const file = path.join(outDir, tag + name + '.png');
  await page.screenshot({ path: file });
  console.log('shot', file);
}

await shot('01-default-zh-slate-cozy');
await page.click('.pod-tools .pod-field:nth-child(2) .pod-seg-btn:nth-child(1)');
await shot('02-zh-slate-compact');
await page.click('.pod-tools .pod-field:nth-child(2) .pod-seg-btn:nth-child(2)');
await page.click('.pod-swatches .pod-swatch:nth-child(2)');
await shot('03-zh-brand-cozy');
await page.click('.pod-tools .pod-field:nth-child(3) .pod-seg-btn:nth-child(2)');
await shot('04-en-brand-cozy');
await page.click('.pod-tools .pod-field:nth-child(3) .pod-seg-btn:nth-child(1)');
await page.click('.pod-swatches .pod-swatch:nth-child(3)');
await shot('05-zh-warm-cozy');
await page.click('.pod-tools .pod-field:nth-child(2) .pod-seg-btn:nth-child(3)');
await shot('06-zh-warm-relaxed');
const stats = await page.evaluate(() => {
  const body = document.querySelector('.pod-body');
  const grid = document.querySelector('.pod-grid');
  return {
    scrollH: body.scrollHeight,
    clientH: body.clientHeight,
    cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
    theme: document.querySelector('.pod-root').getAttribute('data-pod-theme'),
    sections: document.querySelectorAll('.pod-section').length,
    cards: document.querySelectorAll('.pod-card').length,
  };
});
console.log('layout', JSON.stringify(stats));
await browser.close();
server.close();
