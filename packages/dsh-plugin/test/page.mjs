// 页面结构自测：用迷你 React shim 真的渲染 SettingsPage，验证「默认中文 / 可切英文 / 按用途分块」。
// 跑法：node test/page.mjs
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const tmpProfile = await mkdtemp(path.join(os.tmpdir(), 'po-dsh-page-'));
process.env.DSH_PROFILE_DIR = tmpProfile;

let pass = 0;
const fails = [];
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log('  ok  ', name);
  } else {
    fails.push(name + (extra ? ' — ' + extra : ''));
    console.log('  FAIL', name, extra);
  }
}

// --- 迷你 React ---
let hooks = [];
let cursor = 0;
let effects = [];
let dirty = false;

const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) };
  },
  useState(initial) {
    const index = cursor;
    cursor += 1;
    if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
    const set = (value) => {
      hooks[index] = typeof value === 'function' ? value(hooks[index]) : value;
      dirty = true;
    };
    return [hooks[index], set];
  },
  useEffect(fn) {
    effects.push(fn);
  },
};

// --- 宿主 handler + fetch 桩 ---
const mod = await import('../dist/index.js');
const routes = [];
const store = {};
const fakeWindow = {
  __ModuleLoader__: { load: (m) => { fakeWindow.__mod = m; } },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  },
};
globalThis.window = fakeWindow;

const ctx = {
  get: (name) => (name === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'p', model: 'm' }) } : null),
  effect: (fn) => fn(),
  webServer: { register: (r) => { routes.push(r); return () => {}; } },
  llm: { stream: async function* () { yield { type: 'text-delta', text: 'x' }; } },
};
mod.apply(ctx);
const handler = routes[0]?.handler;

globalThis.fetch = async (url, options) => {
  const method = (options && options.method) || 'GET';
  const body = options && options.body ? options.body : undefined;
  const payload = body === undefined ? null : Buffer.from(String(body), 'utf8');
  const req = {
    url,
    method,
    async *[Symbol.asyncIterator]() {
      if (payload) yield payload;
    },
  };
  const chunks = [];
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { if (b !== undefined && b !== null) chunks.push(Buffer.isBuffer(b) ? b : Buffer.from(String(b), 'utf8')); },
  };
  await handler(req, res);
  const text = Buffer.concat(chunks).toString('utf8');
  const status = res.statusCode;
  return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(text) };
};

// --- 载入 client bundle，拿到 SettingsPage ---
let Page = null;
const clientMod = {
  name: 'x',
  inject: [],
  apply(c) {
    const slots = {
      inject: (_name, fn) => fn(),
      register: (spec, comp) => {
        if (spec && spec.name === 'main') Page = comp;
      },
    };
    c.slots = slots;
    c.layout = {};
  },
};
fakeWindow.__ModuleLoader__.load = (m) => {
  globalThis.__clientFactory = m.factory;
};
await import('../dist/client.js');
const factory = globalThis.__clientFactory;
const loaded = factory((name) => (name === 'react' ? React : {}));
loaded.apply({ slots: { inject: (_n, fn) => fn(), register: (spec, comp) => { if (spec && spec.name === 'main') Page = comp; } }, layout: {} });

ok('拿到 SettingsPage', typeof Page === 'function');

async function render() {
  let tree = null;
  for (let i = 0; i < 8; i += 1) {
    cursor = 0;
    effects = [];
    dirty = false;
    tree = Page();
    const run = effects.slice();
    effects = [];
    run.forEach((fn) => fn());
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!dirty) return tree;
  }
  return tree;
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  (node.children || []).forEach((child) => walk(child, visit));
}

function collect(tree, predicate) {
  const out = [];
  walk(tree, (node) => {
    if (node && node.props && predicate(node)) out.push(node);
  });
  return out;
}

const textOf = (node) => {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return (node.children || []).map(textOf).join('');
};

const CJK = /[\u4e00-\u9fa5]/;

// 「优化模型」下拉框的选项来源：profile 里的 providers 配置。
await writeFile(
  path.join(tmpProfile, 'cordis.patch.yml'),
  [
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      alpha:',
    '        models:',
    '          - id: m-1',
    '            name: Alpha One',
    '      beta:',
    '        models:',
    '          - id: m-2',
  ].join('\n'),
  'utf8',
);

// --- 默认中文 ---
let tree = await render();
let sections = collect(tree, (n) => n.props.className === 'pod-section');
let cards = collect(tree, (n) => typeof n.props.className === 'string' && /^pod-card( |$)/.test(n.props.className));
const zhTitles = sections.map((s) => textOf(s.children[0]));
ok('分成多块', sections.length >= 10, String(sections.length));
ok('默认中文模板 68 套', cards.length === 68, String(cards.length));
ok('块标题是中文', zhTitles.every((t) => CJK.test(t)), zhTitles.slice(0, 3).join(' / '));
ok('大长条卡片带描述和按钮', cards.every((c) => (c.children || []).length >= 2));
const grids = collect(tree, (n) => n.props.className === 'pod-grid');
ok('卡片在栅格容器里', grids.length === sections.length, grids.length + '/' + sections.length);

// --- 页头三组控制：配色 / 密度 / 语言 ---
const tools = collect(tree, (n) => n.props.className === 'pod-tools');
ok('页头有工具区', tools.length === 1, String(tools.length));
const fields = collect(tree, (n) => n.props.className === 'pod-field');
ok('五组控制（配色/密度/外观/思考/语言）', fields.length === 5, String(fields.length));
const swatches = collect(tree, (n) => n.props.className === 'pod-swatch');
ok('三个配色可选', swatches.length === 3, String(swatches.length));
ok('默认配色 slate', tree.props['data-pod-palette'] === 'slate', String(tree.props['data-pod-palette']));
ok('默认密度 cozy', tree.props['data-pod-density'] === 'cozy', String(tree.props['data-pod-density']));
ok('根节点带主题判定', tree.props['data-pod-theme'] === 'light' || tree.props['data-pod-theme'] === 'dark', String(tree.props['data-pod-theme']));
const segs = collect(tree, (n) => n.props.className === 'pod-seg');
ok('语言与密度都是分段控件', segs.length >= 2, String(segs.length));
const defaultCards = cards.filter((c) => /is-default/.test(c.props.className));
ok('默认模板被标出（中文栏）', defaultCards.length === 1, String(defaultCards.length));

// --- 切英文 ---
const enButton = segs.flatMap((s) => s.children || []).find((b) => textOf(b).trim() === 'EN');
ok('有 EN 按钮', Boolean(enButton));
enButton.props.onClick();
tree = await render();
cards = collect(tree, (n) => typeof n.props.className === 'string' && /^pod-card( |$)/.test(n.props.className));
sections = collect(tree, (n) => n.props.className === 'pod-section');
const enTitles = sections.map((s) => textOf(s.children[0]));
ok('切英文后仍是 68 套', cards.length === 68, String(cards.length));
ok('切英文后标题是英文', enTitles.every((t) => !CJK.test(t)), enTitles.slice(0, 3).join(' / '));
ok('语言选择被记住', store['pod-lang'] === 'en', String(store['pod-lang']));
ok(
  '英文栏也标出同一套默认身份',
  collect(tree, (n) => typeof n.props.className === 'string' && /^pod-card is-default/.test(n.props.className)).length === 1,
);

// --- 切密度与配色（状态落 localStorage，根节点属性跟着变）---
const compactBtn = segs.flatMap((s) => s.children || []).find((b) => textOf(b).trim() === '紧凑');
ok('有密度按钮', Boolean(compactBtn));
compactBtn.props.onClick();
tree = await render();
ok('密度切到紧凑', tree.props['data-pod-density'] === 'compact', String(tree.props['data-pod-density']));
ok('密度选择被记住', store['pod-density'] === 'compact', String(store['pod-density']));
const brandSwatch = collect(tree, (n) => n.props.className === 'pod-swatch')[1];
brandSwatch.props.onClick();
tree = await render();
ok('配色切到靛蓝', tree.props['data-pod-palette'] === 'brand', String(tree.props['data-pod-palette']));
ok('配色选择被记住', store['pod-palette'] === 'brand', String(store['pod-palette']));

// --- 优化模型下拉框：初始未选择、选项来自配置、选择后即时保存 ---
{
  const selectOf = (t) => collect(t, (n) => n.props && n.props.id === 'pod-model-select')[0];
  const initialSelect = selectOf(tree);
  ok('状态行有优化模型下拉框', Boolean(initialSelect));
  const options = (initialSelect.children || []).flatMap((child) => (Array.isArray(child) ? child : [child]));
  ok('下拉框首项是「未选择」', ['未选择', 'Not selected'].indexOf(textOf(options[0])) >= 0, textOf(options[0]));
  ok('选项来自可用模型列表', options.length === 3, String(options.length));
  ok('初始状态不预选任何模型', initialSelect.props.value === '', String(initialSelect.props.value));

  initialSelect.props.onChange({ target: { value: 'alpha/m-1' } });
  tree = await render();
  const afterSelect = selectOf(tree);
  ok('选择后回填并显示', afterSelect.props.value === 'alpha/m-1', String(afterSelect.props.value));

  afterSelect.props.onChange({ target: { value: '' } });
  tree = await render();
  ok('可清回未选择', selectOf(tree).props.value === '', String(selectOf(tree).props.value));
}

// --- 一行最多三个：CSS 里不许出现 repeat(4/5/6) 的栅格 ---
let css = '';
const mod2 = await import('node:fs/promises');
const clientSource = await mod2.readFile(new URL('../dist/client.js', import.meta.url), 'utf8');
const gridRules = clientSource.match(/\.pod-grid\{[^}]*\}/g) || [];
css = gridRules.join('\n');
ok('栅格一行三列', /repeat\(3,/.test(css), css);
ok('栅格没有超过三列', !/repeat\(([4-9]|\d\d),/.test(css), css);

console.log(fails.length ? '\nFAILED:\n' + fails.map((f) => ' - ' + f).join('\n') : `\npassed ${pass}, failed 0`);
process.exitCode = fails.length ? 1 : 0;
