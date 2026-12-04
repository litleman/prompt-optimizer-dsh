// 路由层自测：用假 ctx 跑 dist/index.js 的真实 handler，不碰真模型、不写真实 profile。
// 跑法：node test/routes.mjs
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const tmpProfile = await mkdtemp(path.join(os.tmpdir(), 'po-dsh-test-'));
process.env.DSH_PROFILE_DIR = tmpProfile;

const mod = await import('../dist/index.js');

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

const routes = [];
const seen = [];
let streamImpl = null;
let modelSelection = { provider: 'p', model: 'm' };

const ctx = {
  get: (name) => {
    if (name === 'agentDefaultModel') return { currentSelection: () => modelSelection };
    return null;
  },
  effect: (fn) => fn(),
  webServer: { register: (r) => { routes.push(r); return () => {}; } },
  llm: {
    stream: (req) => {
      seen.push(req);
      return streamImpl(req);
    },
  },
};

mod.apply(ctx);

const handler = routes[0]?.handler;
ok('注册了路由', typeof handler === 'function');
ok('prefix 正确', routes[0]?.path === '/api/prompt-optimizer-dsh', routes[0]?.path);

async function call(method, sub, body) {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
  const req = {
    url: '/api/prompt-optimizer-dsh' + sub,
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
  let data = null;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* 非 JSON */ }
  return { status: res.statusCode, data };
}

const fenced = async function* () {
  yield { type: 'text-delta', text: '```text\n第一段\n第二段\n```' };
};

// --- 模板 ---
let r = await call('GET', '/templates');
ok('templates 200', r.status === 200, String(r.status));
ok('模板数 136', r.data?.templates?.length === 136, String(r.data?.templates?.length));
ok('默认模板 user-prompt-basic', String(r.data?.defaultTemplateId || '').startsWith('user-prompt-basic'));
ok('模板按语言分身份', (r.data?.templates || []).some((t) => t.language === 'zh' && t.id.endsWith('::zh')) && (r.data?.templates || []).some((t) => t.language === 'en' && t.id.endsWith('::en')));
ok('模板带用途类型', (r.data?.templates || []).every((t) => typeof t.type === 'string'));
ok('模板带 id/name', (r.data?.templates?.[0]?.id || '') !== '' && (r.data?.templates?.[0]?.name || '') !== '');
const anyId = r.data.templates[0].id;
ok('暴露模型来源', ['fast', 'config', 'agent-default'].includes(r.data?.model?.source), JSON.stringify(r.data?.model));

r = await call('GET', '/template?id=user-prompt-basic');
ok('单模板 200', r.status === 200);
ok('单模板是 messages 数组', Array.isArray(r.data?.template?.messages) && r.data.template.messages.length > 0, JSON.stringify(Object.keys(r.data || {})));

r = await call('GET', '/template?id=不存在的模板');
ok('未知模板 404', r.status === 404, String(r.status));

// --- 改模板 / 复位 ---
const custom = [{ role: 'system', content: '自定义指令：{{originalPrompt}}' }];
r = await call('POST', '/template', { id: 'user-prompt-basic', messages: custom });
ok('保存模板 200', r.status === 200, JSON.stringify(r.data));
r = await call('GET', '/template?id=user-prompt-basic');
ok('保存后生效', r.data?.template?.messages?.[0]?.content === '自定义指令：{{originalPrompt}}', JSON.stringify(r.data?.template?.messages?.[0]));
r = await call('POST', '/template/reset', { id: 'user-prompt-basic' });
ok('复位 200', r.status === 200);
r = await call('GET', '/template?id=user-prompt-basic');
ok('复位后恢复内置', r.data?.template?.messages?.[0]?.content !== '自定义指令：{{originalPrompt}}');

// 中文版覆盖不能污染同 id 的英文版（两版 id 相同，靠 ::语言 区分）
await call('POST', '/template', { id: 'user-prompt-basic::zh', messages: custom });
r = await call('GET', '/template?id=user-prompt-basic::en');
ok('英文版未被中文覆盖污染', r.data?.template?.messages?.[0]?.content !== '自定义指令：{{originalPrompt}}', JSON.stringify(r.data?.template?.messages?.[0]?.content));
r = await call('GET', '/template?id=user-prompt-basic::zh');
ok('中文版按 ::zh 保存生效', r.data?.template?.messages?.[0]?.content === '自定义指令：{{originalPrompt}}');
await call('POST', '/template/reset', { id: 'user-prompt-basic::zh' });

// --- 配置 ---
r = await call('POST', '/config', { defaultTemplateId: anyId });
ok('改默认 200', r.status === 200, JSON.stringify(r.data));
r = await call('GET', '/config');
ok('默认已切换', r.data?.defaultTemplateId === anyId, JSON.stringify(r.data));

r = await call('POST', '/config', { defaultTemplateId: '用户自己编的' });
ok('拒绝未知默认模板', r.status === 400, String(r.status));

// --- 优化模型下拉框：未选择 → 保存 → 失效 → 清空 ---
{
  const yml = [
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      alpha:',
    '        models:',
    '          - id: m-1',
    '            name: Alpha One',
    '          - id: m-2',
    '      beta:',
    '        models:',
    '          - id: m-3',
    '      opencode-go-nothink:',
    '        models:',
    '          - id: deepseek-v4.1-flash',
    '- id: llm-other',
    '  config:',
  ].join('\n');
  const ymlPath = path.join(tmpProfile, 'cordis.patch.yml');
  await writeFile(ymlPath, yml, 'utf8');

  r = await call('GET', '/models');
  ok('模型列表来自 providers 配置', r.status === 200 && r.data.options.length === 4, JSON.stringify(r.data.options));
  ok('初始状态未选择', r.data.selected === null && r.data.stale === null, JSON.stringify(r.data));

  r = await call('POST', '/config', { optimizeModel: { provider: 'alpha', model: 'm-1' } });
  ok('保存选择 200', r.status === 200, JSON.stringify(r.data));
  const savedCfg = JSON.parse(await readFile(path.join(tmpProfile, 'prompt-optimizer-dsh.json'), 'utf8'));
  ok('写进现有配置文件', savedCfg.optimizeModel?.provider === 'alpha' && savedCfg.optimizeModel?.model === 'm-1', JSON.stringify(savedCfg.optimizeModel));

  r = await call('GET', '/models');
  ok('重新打开回填最近一次选择', r.data.selected?.model === 'm-1', JSON.stringify(r.data.selected));

  r = await call('POST', '/config', { optimizeModel: { provider: 'alpha', model: '不存在' } });
  ok('拒绝不可用模型', r.status === 400, String(r.status));
  r = await call('POST', '/config', {});
  ok('空配置 400', r.status === 400, String(r.status));

  streamImpl = async function* () { yield { type: 'text-delta', text: 'ok' }; };
  r = await call('POST', '/optimize', { text: '改一下' });
  ok('优化走用户选择的模型', r.status === 200 && seen.at(-1).provider === 'alpha' && seen.at(-1).model === 'm-1', JSON.stringify({ provider: seen.at(-1).provider, model: seen.at(-1).model }));

  // 缓存里的模型从配置里消失：不自动替换成默认，只返回 stale 让用户重选。
  await writeFile(ymlPath, yml.replace('          - id: m-1\n            name: Alpha One\n', '') + '\n# shrink\n', 'utf8');
  r = await call('GET', '/models');
  ok('失效时保持未选择并给出提示', r.data.selected === null && r.data.stale?.model === 'm-1', JSON.stringify(r.data));

  r = await call('POST', '/config', { optimizeModel: null });
  const clearedCfg = JSON.parse(await readFile(path.join(tmpProfile, 'prompt-optimizer-dsh.json'), 'utf8'));
  ok('可以显式清回未选择', r.status === 200 && !('optimizeModel' in clearedCfg), JSON.stringify(clearedCfg));
}

// --- 优化 ---
streamImpl = fenced;
r = await call('POST', '/optimize', { text: '帮我写周报', templateId: 'user-prompt-basic' });
ok('优化 200', r.status === 200, JSON.stringify(r.data));
ok('去掉 ``` 围栏', r.data?.text === '第一段\n第二段', JSON.stringify(r.data?.text));
ok('回填模板名', r.data?.templateName === '基础优化', r.data?.templateName);
const sent = seen.at(-1);
ok('messages 为 system+user', sent?.messages?.length === 2 && sent.messages[0].role === 'system');
const flat = sent.messages.map((m) => m.content.map((c) => c.text).join('')).join('\n');
ok('原文进入提示词', flat.includes('帮我写周报'));
ok('originalPrompt 未被 mustache 残留', !flat.includes('{{'), flat.slice(0, 80));
ok('带 provider/model', Boolean(sent.provider) && Boolean(sent.model), JSON.stringify({ provider: sent.provider, model: sent.model }));

// 思考开关：thinking 缺省=开（跟随会话模型），thinking:false 才走不思考通道。
ok('缺省 thinking 走会话模型（思考开）', sent.provider === 'p' && sent.model === 'm' && !sent.reasoningEffort, JSON.stringify({ provider: sent.provider, reasoningEffort: sent.reasoningEffort }));
r = await call('POST', '/optimize', { text: '帮我写周报', templateId: 'user-prompt-basic', thinking: false });
ok('thinking:false 走 nothink 通道', r.status === 200 && seen.at(-1).provider === 'opencode-go-nothink' && seen.at(-1).reasoningEffort === 'off', JSON.stringify({ provider: seen.at(-1).provider, effort: seen.at(-1).reasoningEffort }));

r = await call('POST', '/optimize', { text: '   ' });
ok('空文本 400', r.status === 400, String(r.status));

r = await call('POST', '/optimize', { text: 'a', templateId: 'nope' });
ok('未知模板 404', r.status === 404, String(r.status));

// 默认走不思考的 fast 通道：即使会话没有会话级模型选择，也能拿到 provider/model。
modelSelection = null;
r = await call('POST', '/optimize', { text: 'a' });
ok('无会话模型时仍走 fast 通道', r.status === 200, String(r.status));
modelSelection = { provider: 'p', model: 'm' };

streamImpl = async function* () { throw new Error('upstream 挂了'); };
r = await call('POST', '/optimize', { text: 'a' });
ok('模型报错带原因', (r.status === 500 || r.status === 502) && /upstream 挂了/.test(r.data?.error || ''), JSON.stringify(r.data));

streamImpl = async function* () { yield { type: 'text-delta', text: '   ' }; };
r = await call('POST', '/optimize', { text: 'a' });
ok('模型空返回报错', r.status === 502 || r.status === 500, String(r.status));

// --- 杂项 ---
r = await call('GET', '/不存在');
ok('未知路由 404', r.status === 404, String(r.status));
r = await call('DELETE', '/templates');
ok('不支持的方法 405', r.status === 405, String(r.status));

// --- 每一套模板都必须能取到消息体（用户要求"完全继承原项目模板"）---
{
  const all = await call('GET', '/templates');
  const broken = [];
  for (const item of all.data.templates) {
    const one = await call('GET', '/template?id=' + encodeURIComponent(item.id));
    if (one.status !== 200 || !Array.isArray(one.data?.template?.messages) || !one.data.template.messages.length) {
      broken.push(item.id + '(' + one.status + ')');
    }
  }
  ok('136 套模板全部可解析', broken.length === 0, broken.join(', '));
}

await rm(tmpProfile, { recursive: true, force: true });

console.log('');
console.log(`passed ${pass}, failed ${fails.length}`);
if (fails.length) {
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
