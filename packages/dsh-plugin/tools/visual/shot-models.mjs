// 离线截图：验证「优化模型」下拉框在页面里的样子（不依赖运行中的 DSH）。
// 跑法：node tools/visual/shot-models.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../dist');
const out = path.resolve(here, 'out');

const TEMPLATES = [
  { id: 'user-prompt-basic::zh', baseId: 'user-prompt-basic', name: '基础优化', type: 'userOptimize', language: 'zh', isDefault: true, builtin: true, description: '把口语需求整理成结构清晰的任务指令' },
  { id: 'user-prompt-professional::zh', baseId: 'user-prompt-professional', name: '专业优化', type: 'userOptimize', language: 'zh', isDefault: false, builtin: true, description: '补齐角色、约束与输出格式' },
  { id: 'iterate-general::zh', baseId: 'iterate-general', name: '通用迭代', type: 'iterate', language: 'zh', isDefault: false, builtin: true, description: '在已有提示词上做定向迭代' },
  { id: 'evaluation-general::zh', baseId: 'evaluation-general', name: '通用评测', type: 'evaluation', language: 'zh', isDefault: false, builtin: true, description: '给提示词打分的评测模板' },
];

const MODELS = {
  ok: true,
  options: [
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', label: 'deepseek-v4.1-flash · opencode-go' },
    { provider: 'opencode-go-nothink', model: 'deepseek-v4.1-flash', label: 'deepseek-v4.1-flash · opencode-go-nothink' },
  ],
  selected: null,
  stale: null,
  session: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', source: 'agent-default' },
};

const CONFIG = { ok: true, defaultTemplateId: 'user-prompt-basic::zh', optimizeModel: null };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/harness.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(await readFile(path.join(here, 'harness.html'), 'utf8'));
    return;
  }
  if (url.pathname === '/dist/client.js') {
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    res.end(await readFile(path.join(dist, 'client.js'), 'utf8'));
    return;
  }
  res.writeHead(404).end('nope');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push('[console] ' + m.text()); });
await page.route('**/api/prompt-optimizer-dsh/**', async (route) => {
  const u = route.request().url();
  if (u.includes('/models')) return route.fulfill({ json: MODELS });
  if (u.includes('/templates')) {
    return route.fulfill({ json: { ok: true, build: 'shot-model', defaultTemplateId: CONFIG.defaultTemplateId, model: MODELS.session, templates: TEMPLATES, overrides: [] } });
  }
  if (u.includes('/config')) {
    if (route.request().method() === 'POST') {
      const body = JSON.parse(route.request().postData() || '{}');
      return route.fulfill({ json: { ok: true, defaultTemplateId: CONFIG.defaultTemplateId, optimizeModel: body.optimizeModel || null } });
    }
    return route.fulfill({ json: CONFIG });
  }
  return route.fulfill({ json: { ok: true } });
});

await page.goto(`http://127.0.0.1:${port}/harness.html`, { waitUntil: 'load', timeout: 20000 });
await page.waitForSelector('#pod-model-select', { timeout: 15000 });
const info = await page.evaluate(() => {
  const select = document.querySelector('#pod-model-select');
  return {
    value: select.value,
    options: Array.from(select.options).map((o) => o.textContent),
    disabled: select.disabled,
    cards: document.querySelectorAll('.pod-card').length,
  };
});
await page.screenshot({ path: path.join(out, 'model-select.png') });

// 选中第二项，确认回填与「会话模型」提示并存
await page.selectOption('#pod-model-select', 'opencode-go-nothink/deepseek-v4.1-flash');
await page.waitForTimeout(300);
const after = await page.evaluate(() => document.querySelector('#pod-model-select').value);
await page.screenshot({ path: path.join(out, 'model-select-picked.png') });

console.log(JSON.stringify({ info, after, errors }, null, 2));
await browser.close();
server.close();
