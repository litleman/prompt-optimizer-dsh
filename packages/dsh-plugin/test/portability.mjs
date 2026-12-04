// 可移植性测试：同一份插件在「不同宿主形态的 cordis.patch.yml / profile 状态」下都要给出确定结果。
// 跑法：node test/portability.mjs
//
// 覆盖矩阵（对应审查报告第一节）：
//   YAML 形态：块状 / inline 数组 / flow 映射 / 引号键 / 锚点复用 / `- insert:` 嵌套 / 字符串模型 / BOM+CRLF
//   非 YAML 形态：缩进用 tab（非法 YAML，必须报解析失败而不是空列表）
//   宿主状态：llm-pi-ai 缺失、providers 写在别的插件下、cordis.patch.yml 不存在、模型被移除（stale）
//   运行期：选中模型必须进入 /optimize 的请求；任何情况下 unhandledRejection 都为 0
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const rejections = [];
process.on('unhandledRejection', (error) => rejections.push(String(error)));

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

async function boot(yml, { profile = true } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'po-port-'));
  if (profile && yml !== null) await writeFile(path.join(dir, 'cordis.patch.yml'), yml, 'utf8');
  process.env.DSH_PROFILE_DIR = dir;
  const mod = await import('../dist/index.js?case=' + encodeURIComponent(Math.random()));
  const routes = [];
  const seen = [];
  let streamImpl = async function* () { yield { type: 'text-delta', text: 'OK' }; };
  const ctx = {
    get: (name) => (name === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'sess', model: 'sess-1' }) } : null),
    effect: (fn) => fn(),
    webServer: { register: (r) => { routes.push(r); return () => {}; } },
    llm: { stream: (req) => { seen.push(req); return streamImpl(req); } },
  };
  mod.apply(ctx);
  const handler = routes[0].handler;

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
      setHeader() {},
      end(b) { if (b !== undefined && b !== null) chunks.push(Buffer.isBuffer(b) ? b : Buffer.from(String(b), 'utf8')); },
    };
    await handler(req, res);
    let data = null;
    try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* 非 JSON */ }
    return { status: res.statusCode, data };
  }

  return {
    dir,
    call,
    seen,
    setStream: (fn) => { streamImpl = fn; },
    models: async () => (await call('GET', '/models')).data || {},
  };
}

const ids = (data) => (data.options || []).map((o) => o.provider + '/' + o.model);

/** 直接拿一条已注册的路由调一次（不经过 boot 的 ctx，用于换环境的用例）。 */
async function invokeRoute(route, sub, method = 'GET', body) {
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
    setHeader() {},
    end(b) {
      if (b !== undefined && b !== null) chunks.push(Buffer.isBuffer(b) ? b : Buffer.from(String(b), 'utf8'));
    },
  };
  await route.handler(req, res);
  let data = null;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    /* 非 JSON */
  }
  return { status: res.statusCode, data };
}

// --- 1. 合法 YAML 的各种写法都要解析出同一份清单 ---
const VARIANTS = [
  ['块状', `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
            name: Alpha One
      beta:
        models:
          - id: m-2
`],
  ['inline 数组', `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models: [{ id: m-1, name: Alpha One }]
      beta:
        models: [{ id: m-2 }]
`],
  ['flow 映射 + 引号键', `- id: llm-pi-ai
  config:
    providers:
      "alpha":
        models:
          - "id": m-1
            "name": Alpha One
      "beta":
        models:
          - "id": m-2
`],
  ['锚点复用', `- id: llm-pi-ai
  config:
    providers:
      alpha: &base
        models:
          - id: m-1
            name: Alpha One
      beta:
        <<: *base
        models:
          - id: m-2
`],
  ['模型写成字符串', `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - m-1
      beta:
        models:
          - m-2
`],
  ['- insert: 嵌套', `- insert:
  - id: llm-pi-ai
    config:
      providers:
        alpha:
          models:
            - id: m-1
              name: Alpha One
        beta:
          models:
            - id: m-2
`],
  ['BOM + CRLF', '\uFEFF- id: llm-pi-ai\r\n  config:\r\n    providers:\r\n      alpha:\r\n        models:\r\n          - id: m-1\r\n            name: Alpha One\r\n      beta:\r\n        models:\r\n          - id: m-2\r\n'],
];

for (const [label, yml] of VARIANTS) {
  const app = await boot(yml);
  const data = await app.models();
  ok('YAML『' + label + '』解析出 alpha/m-1 与 beta/m-2', ids(data).join(',') === 'alpha/m-1,beta/m-2', JSON.stringify(ids(data)) + ' err=' + data.error);
  ok('YAML『' + label + '』无解析错误', !data.error, data.error);
  ok('YAML『' + label + '』给出配置来源路径', typeof data.source === 'string' && data.source.endsWith('cordis.patch.yml'), String(data.source));
}

// --- 2. 非法 / 缺失的配置必须显式报错，而不是静默空列表 ---
{
  const app = await boot('- id: llm-pi-ai\n  config:\n    providers:\n\talpha:\n\t  models:\n\t    - id: m-1\n');
  const data = await app.models();
  ok('tab 缩进：列表为空', ids(data).length === 0, JSON.stringify(ids(data)));
  ok('tab 缩进：明确报「解析失败」', /解析失败/.test(data.error || ''), String(data.error));
}

{
  const app = await boot(null, { profile: false });
  const data = await app.models();
  ok('yml 不存在：列表为空', ids(data).length === 0);
  ok('yml 不存在：明确说找不到文件', /找不到/.test(data.error || ''), String(data.error));
  const saved = await app.call('POST', '/config', { optimizeModel: { provider: 'a', model: 'b' } });
  ok('yml 不存在：保存模型返回 400 且带原因', saved.status === 400 && /模型不可用/.test(saved.data.error || ''), String(saved.status) + ' ' + String(saved.data.error));
}

{
  const app = await boot(`- id: llm-other
  config:
    providers:
      gamma:
        models:
          - id: m-9
`);
  const data = await app.models();
  ok('只有别的插件声明 providers：明确提示没找到 llm-pi-ai', /没找到 llm-pi-ai/.test(data.error || ''), String(data.error));
  ok('只有别的插件：不假装配好了 llm-pi-ai', ids(data).join(',') === 'gamma/m-9', JSON.stringify(ids(data)));
}

{
  const app = await boot(`- id: llm-other
  config:
    providers:
      gamma:
        models:
          - id: m-9
- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
`);
  const data = await app.models();
  ok('两个插件都声明 providers：只取 llm-pi-ai 的', ids(data).join(',') === 'alpha/m-1', JSON.stringify(ids(data)));
  ok('两个插件都声明：无错误', !data.error, data.error);
}

// --- 3. 选中即被真正调用；模型消失后回 stale ---
{
  const yml = `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
      beta:
        models:
          - id: m-2
`;
  const app = await boot(yml);
  const saved = await app.call('POST', '/config', { optimizeModel: { provider: 'beta', model: 'm-2' } });
  ok('保存选择 200', saved.status === 200 && saved.data.optimizeModel.model === 'm-2', JSON.stringify(saved.data));

  const opt = await app.call('POST', '/optimize', { text: '把这段话改得更具体' });
  ok('/optimize 200', opt.status === 200, JSON.stringify(opt.data));
  ok('请求真的用了所选模型', app.seen.at(-1).provider === 'beta' && app.seen.at(-1).model === 'm-2', JSON.stringify({ p: app.seen.at(-1).provider, m: app.seen.at(-1).model }));
  ok('响应回报所选模型', opt.data.provider === 'beta' && opt.data.model === 'm-2', JSON.stringify({ p: opt.data.provider, m: opt.data.model }));

  await writeFile(path.join(app.dir, 'cordis.patch.yml'), yml.replace('      beta:\n        models:\n          - id: m-2\n', ''), 'utf8');
  const gone = await app.models();
  ok('模型被移除：selected 清空', gone.selected === null, JSON.stringify(gone.selected));
  ok('模型被移除：stale 指出被移除项', gone.stale && gone.stale.model === 'm-2', JSON.stringify(gone.stale));
}

// --- 4. 运行期失败要留下可读痕迹，且不产生未处理 rejection ---
{
  const yml = `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
`;
  const app = await boot(yml);
  await app.call('POST', '/config', { optimizeModel: { provider: 'alpha', model: 'm-1' } });
  app.setStream(async function* () {
    throw new Error('upstream 挂了');
  });
  const opt = await app.call('POST', '/optimize', { text: '改一下这段' });
  ok('模型报错时返回 502 且带原因', opt.status === 502 && /模型返回错误/.test(opt.data.error || ''), String(opt.status) + ' ' + String(opt.data.error));
  const after = await app.models();
  ok('失败的选择被记为 invalid', (after.invalid || []).includes('alpha/m-1'), JSON.stringify(after.invalid));
}

// --- 5. profile 路径：DSH_PROFILE_DIR 缺失时要能从 DSH_HOME + DSH_PROFILE_NAME 推出来 ---
{
  const home = await mkdtemp(path.join(os.tmpdir(), 'po-home-'));
  const dir = path.join(home, 'profiles', 'web');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'cordis.patch.yml'), `- id: llm-pi-ai
  config:
    providers:
      web-model:
        models:
          - id: w-1
`, 'utf8');
  delete process.env.DSH_PROFILE_DIR;
  process.env.DSH_HOME = home;
  process.env.DSH_PROFILE_NAME = 'web';
  const mod = await import('../dist/index.js?case=home-' + encodeURIComponent(Math.random()));
  const routes = [];
  mod.apply({
    get: () => null,
    effect: (fn) => fn(),
    webServer: { register: (r) => { routes.push(r); return () => {}; } },
  });
  const res = await invokeRoute(routes[0], '/models');
  const idsHome = (res.data.options || []).map((one) => one.provider + '/' + one.model);
  ok('只有 DSH_HOME 时，按 DSH_PROFILE_NAME 找到 profiles/web', idsHome.join(',') === 'web-model/w-1', JSON.stringify(idsHome) + ' err=' + res.data.error);
  ok('只有 DSH_HOME 时，报出真实文件路径', String(res.data.source).includes(path.join('profiles', 'web', 'cordis.patch.yml')), String(res.data.source));
}

// --- 6. 配置文件是 BOM / 坏 JSON 时的行为 ---
{
  const app = await boot(`- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
`);
  const cfg = path.join(app.dir, 'prompt-optimizer-dsh.json');
  await writeFile(cfg, '\uFEFF' + JSON.stringify({ defaultTemplateId: 'user-prompt-professional::zh' }), 'utf8');
  const withBom = await app.call('GET', '/config');
  ok('配置带 BOM 也能读：defaultTemplateId 生效', withBom.data && withBom.data.defaultTemplateId === 'user-prompt-professional::zh', JSON.stringify(withBom.data));
  ok('配置带 BOM：不报 configError', !withBom.data.configError, String(withBom.data.configError));

  await writeFile(cfg, '{ 这不是 JSON', 'utf8');
  const broken = await app.call('GET', '/config');
  ok('配置是坏 JSON：明确报 configError', /不是合法 JSON/.test((broken.data && broken.data.configError) || ''), String(broken.data && broken.data.configError));
  const files = await readdir(app.dir);
  ok('坏配置被改名留证（.corrupt-*）', files.some((name) => name.startsWith('prompt-optimizer-dsh.json.corrupt-')), JSON.stringify(files));
  const after = await app.call('GET', '/config');
  ok('改名后不再每天报同一个错', !(after.data && after.data.configError), String(after.data && after.data.configError));
}

// --- 7. 「不思考」通道在没配 nothink 的机器上要退化成会话模型，而不是整条失败 ---
{
  const app = await boot(`- id: llm-pi-ai
  config:
    providers:
      plain:
        models:
          - id: p-1
`);
  const opt = await app.call('POST', '/optimize', { text: '把这段改具体点', thinking: false });
  ok('没有 nothink 通道时，thinking:false 仍能成功', opt.status === 200, JSON.stringify(opt.data));
  ok('退化到会话模型（不硬编码 opencode-go-nothink）', app.seen.at(-1).provider === 'sess' && app.seen.at(-1).model === 'sess-1', JSON.stringify(app.seen.at(-1)));
  ok('退化时不再传 off 档位', !app.seen.at(-1).reasoningEffort, String(app.seen.at(-1).reasoningEffort));
}

// --- 8. 请求体过大要回 413，而不是把宿主拖死 ---
{
  const app = await boot('- id: llm-pi-ai\n  config: { providers: { alpha: { models: [m-1] } } }\n');
  const big = await app.call('POST', '/log', { blob: 'x'.repeat(2 * 1024 * 1024 + 10) });
  ok('超大请求体返回 413', big.status === 413, String(big.status) + ' ' + String(big.data && big.data.error));
}

ok('全程没有 unhandledRejection', rejections.length === 0, rejections.join(' | '));

console.log(fails.length ? '\nFAILED:\n' + fails.map((f) => ' - ' + f).join('\n') : `\npassed ${pass}, failed 0`);
process.exitCode = fails.length ? 1 : 0;
