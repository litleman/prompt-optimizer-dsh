// Host half: template catalog + optimize endpoint for the DSH integration.
// The heavy lifting (262 templates) comes from @prompt-optimizer/core, bundled at build time.
import { appendFileSync, promises as fs, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import yaml from 'js-yaml';

// 模板是纯数据，直接取 core 的模板目录（避免把整个 core 运行时打进插件包）。
import { ALL_TEMPLATES } from '../../core/src/services/template/default-templates/index.ts';

// 这个 cordis 版本不认 { required, optional } 对象形态的依赖声明（会被当成两个叫
// "required"/"optional" 的服务，插件永久 pending），所以只声明确定存在的 webServer，
// 模型服务在 apply 里用 ctx.inject 开一个子作用域去等，等不到就降级报 503。
export const inject = ['webServer'];
export const name = 'prompt-optimizer-dsh';

const services = {};

function captureServices(ctx) {
  if (!ctx) return;
  for (const serviceName of ['llm', 'agentDefaultModel']) {
    try {
      if (typeof ctx.inject === 'function') {
        ctx.inject([serviceName], (scope) => {
          try {
            const service = scope ? scope[serviceName] : null;
            if (service) {
              services[serviceName] = service;
              console.log('[prompt-optimizer-dsh] captured service ' + serviceName);
            }
          } catch (_) {
            /* 子作用域里也取不到就保持空，请求时降级 */
          }
        });
      }
    } catch (_) {
      /* 老版本没有 ctx.inject：靠请求时的 get 兜底 */
    }
  }
}

function readLlm(ctx) {
  if (services.llm) return services.llm;
  const attempts = [
    () => (ctx ? ctx.llm : null),
    () => (ctx && typeof ctx.get === 'function' ? ctx.get('llm') : null),
    () => (ctx && typeof ctx.get === 'function' ? ctx.get('languageModel') : null),
    () => (ctx && typeof ctx.get === 'function' ? ctx.get('model') : null),
  ];
  for (const attempt of attempts) {
    try {
      const service = attempt();
      if (service && typeof service.stream === 'function') {
        services.llm = service;
        return service;
      }
    } catch (_) {
      /* 没声明的服务取不到（cordis 会抛），继续试下一个 */
    }
  }
  return null;
}

// 插件加载顺序不保证模型服务已就绪，所以给第一个请求留一个短暂的等待窗口。
const LLM_WAIT_MS = Number(process.env.PO_LLM_WAIT_MS || 8000) || 0;

async function resolveLlm(ctx, timeoutMs = LLM_WAIT_MS) {
  const started = Date.now();
  for (;;) {
    const found = readLlm(ctx);
    if (found) return found;
    if (Date.now() - started >= timeoutMs) return null;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

const ROUTE = '/api/prompt-optimizer-dsh';
const SESSION_ID = 'prompt-optimizer-dsh-' + Math.random().toString(36).slice(2, 10);
const DEFAULT_TEMPLATE_ID = 'user-prompt-basic';
const BUILD_ID = '__BUILD_ID__';
const MAX_TEMPLATE_LENGTH = 40000;

/**
 * 当前 profile 目录。三种宿主/启动方式都要能落对地方：
 * ① 宿主给了 DSH_PROFILE_DIR（desktop 桌面端就是这样）；
 * ② 只给了 DSH_HOME + 可选 DSH_PROFILE_NAME（web/headless 常见）；
 * ③ 都没有：退回用户主目录下的 .dsh/profiles/<name>（跨平台，不写死 USERPROFILE）。
 */
function profileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR;
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const name = process.env.DSH_PROFILE_NAME || 'desktop';
  return path.join(home, 'profiles', name);
}

const configPath = () => path.join(profileDir(), 'prompt-optimizer-dsh.json');
const CLIENT_LOG = path.join(profileDir(), 'prompt-optimizer-dsh.log');

/**
 * 从 profile 的 cordis.patch.yml 里取 llm-pi-ai 的 providers → models 列表。
 * 用 js-yaml 真解析（支持块状/flow/锚点/tab/引号键），并按插件 id 定位，
 * 不碰任何 async 服务方法（2026-12-04 就因为同步包装里调 llm.listModels() 把宿主打崩过一次）。
 * 返回 { list, error }：解析失败必须显式带原因，不能静默空列表。
 */
const LLM_PLUGIN_ID = 'llm-pi-ai';

function patchEntries(docs) {
  const out = [];
  const push = (value) => {
    if (!value) return;
    if (Array.isArray(value)) return value.forEach(push);
    if (typeof value === 'object') out.push(value);
  };
  (Array.isArray(docs) ? docs : [docs]).forEach(push);
  return out;
}

/** 把 patch 里的一个 entry 展开成 [{id, config}]（兼容 `- insert: [...]` 的写法）。 */
function entryLayers(entry, depth = 0) {
  if (!entry || typeof entry !== 'object' || depth > 4) return [];
  const own = { id: String(entry.id || entry.name || ''), config: entry.config || {} };
  const nested = Array.isArray(entry.insert) ? entry.insert.flatMap((one) => entryLayers(one, depth + 1)) : [];
  return [own].concat(nested);
}

function providersOf(entry) {
  const providers = entry && entry.config && entry.config.providers;
  return providers && typeof providers === 'object' ? providers : null;
}

function collectModels(providers) {
  const list = [];
  const seen = new Set();
  Object.keys(providers || {}).forEach((provider) => {
    const cfg = providers[provider];
    if (!cfg || typeof cfg !== 'object') return;
    // models 可以是字符串数组、对象数组，或带 id/name 的映射。
    const models = Array.isArray(cfg.models) ? cfg.models : cfg.models && typeof cfg.models === 'object' ? Object.values(cfg.models) : [];
    models.forEach((model) => {
      const id = typeof model === 'string' ? model : model && typeof model === 'object' ? String(model.id || '') : '';
      if (!id) return;
      const key = provider + '/' + id;
      if (seen.has(key)) return;
      seen.add(key);
      const label = model && typeof model === 'object' ? String(model.name || model.displayName || id) : id;
      list.push({ provider, model: id, label });
    });
  });
  list.sort((a, b) => (a.provider === b.provider ? a.model.localeCompare(b.model) : a.provider.localeCompare(b.provider)));
  return list;
}

function parseProviders(text) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  if (!source.trim()) return { list: [], error: 'cordis.patch.yml 是空的' };
  let docs = [];
  try {
    docs = [];
    yaml.loadAll(source, (doc) => docs.push(doc));
  } catch (error) {
    return { list: [], error: 'cordis.patch.yml 解析失败：' + String((error && error.message) || error) };
  }
  const layers = patchEntries(docs).flatMap((entry) => entryLayers(entry));
  const owners = layers.filter((entry) => providersOf(entry));
  if (!owners.length) return { list: [], error: 'cordis.patch.yml 里没有 llm 的 providers 配置' };
  const mine = owners.filter((entry) => entry.id === LLM_PLUGIN_ID);
  const picked = mine.length ? mine : owners;
  const list = picked.reduce((acc, entry) => acc.concat(collectModels(providersOf(entry))), []);
  if (!mine.length) {
    return { list, error: '没找到 ' + LLM_PLUGIN_ID + ' 插件，模型清单来自其它插件（' + picked.map((one) => one.id).join(', ') + '）' };
  }
  return { list, error: '' };
}

let modelCache = { key: '', at: 0, list: [], error: '' };

/** 当前可用模型：{ list, error, file }，带 2 秒缓存（mtime+size+inode 一起判新）。 */
function availableModels() {
  const file = path.join(profileDir(), 'cordis.patch.yml');
  let stat = null;
  try {
    stat = statSync(file);
  } catch {
    return { list: [], error: '找不到 ' + file + '（当前 profile 没有这份配置，模型清单为空）', file };
  }
  const key = String(stat.mtimeMs) + ':' + String(stat.size) + ':' + String(stat.ino || '');
  if (modelCache.key === key && Date.now() - modelCache.at < 2000) return { list: modelCache.list, error: modelCache.error, file };
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return { list: [], error: '读不了 ' + file + '：' + String((error && error.message) || error), file };
  }
  const parsed = parseProviders(text);
  modelCache = { key, at: Date.now(), list: parsed.list, error: parsed.error };
  return { list: parsed.list, error: parsed.error, file };
}

/** 用户上一次手动选择的优化模型（未选择时返回 null，绝不拿默认模型兜底）。 */
function selectedModel(config) {
  const saved = config && config.optimizeModel;
  if (!saved || !saved.provider || !saved.model) return null;
  return { provider: String(saved.provider), model: String(saved.model) };
}


// 配置读取失败的真正原因（区分"没这份文件"和"文件坏了"），由 /config 与 /templates 带给 UI。
let configProblem = '';

async function readConfig() {
  configProblem = '';
  const file = configPath();
  let raw = '';
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      configProblem = '读不了配置文件 ' + file + '：' + String((error && error.message) || error);
    }
    return {};
  }
  try {
    return JSON.parse(String(raw).replace(/^\uFEFF/, ''));
  } catch (error) {
    configProblem = '配置文件不是合法 JSON（' + file + '）：' + String((error && error.message) || error);
    // 坏文件留证据：改名成 .corrupt-<时间戳>，下一轮从空配置重新开始，不再每天静默丢掉设置。
    try {
      await fs.rename(file, file + '.corrupt-' + Date.now());
    } catch {
      /* 改名失败就维持原样 */
    }
    return {};
  }
}

// 串行化写入：两个 POST 同时进来时，后一个必须在前一个 rename 之后再读改写，否则会互相覆盖。
let writeChain = Promise.resolve();

function writeConfig(next) {
  const run = async () => {
    const file = configPath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
    await fs.rename(tmp, file);
  };
  writeChain = writeChain.then(run, run);
  return writeChain;
}

// core 导出的 ALL_TEMPLATES 是按变量名索引的对象，这里统一成数组（只取有 id 的模板）。
const builtinTemplates = () => {
  const raw = ALL_TEMPLATES;
  const list = Array.isArray(raw) ? raw : Object.values(raw || {});
  return list.filter((tpl) => tpl && typeof tpl === 'object' && tpl.id);
};

const langOf = (tpl) => String((tpl && tpl.metadata && tpl.metadata.language) || 'zh');
const baseIdOf = (tpl) => String((tpl && tpl.id) || '');

// 中英两版模板的 id 是重复的（general-optimize 与它的英文版同 id），所以对外身份用 id::语言。
// 覆盖与默认值都按这个 key 存，否则改中文版会把同 id 的英文版一起改掉。
const keyOf = (tpl) => baseIdOf(tpl) + '::' + langOf(tpl);

function findBuiltin(key) {
  const list = builtinTemplates();
  const want = String(key || '');
  const exact = list.find((tpl) => keyOf(tpl) === want);
  if (exact) return exact;
  const bare = want.split('::')[0];
  return (
    list.find((tpl) => baseIdOf(tpl) === bare && langOf(tpl) === 'zh') ||
    list.find((tpl) => baseIdOf(tpl) === bare) ||
    null
  );
}

/**
 * core 里模板的 content 有三种形态：数组（[{role,content}]）、对象（{system,user} 或 {template}）、字符串。
 * 全部归一成 [{role,content}]；不处理对象形态的话，变量抽取类模板会整条不可用。
 */
function messagesOf(builtin) {
  const content = builtin && builtin.content;
  if (Array.isArray(content)) {
    return content
      .map((m) => ({
        role: m && m.role === 'assistant' ? 'assistant' : m && m.role === 'system' ? 'system' : 'user',
        content: String((m && m.content) || ''),
      }))
      .filter((m) => m.content.trim());
  }
  if (typeof content === 'string') return content.trim() ? [{ role: 'user', content }] : [];
  if (content && typeof content === 'object') {
    const out = [];
    const push = (role, value) => {
      if (typeof value === 'string' && value.trim()) out.push({ role, content: value });
    };
    push('system', content.system);
    push('user', content.user);
    push('user', content.template);
    push('user', content.prompt);
    push('user', content.content);
    if (out.length) return out;
    for (const value of Object.values(content)) push('user', value);
    return out;
  }
  return [];
}

function resolveTemplate(key, config) {
  const overrides = (config && config.overrides) || {};
  const builtin = findBuiltin(key);
  if (!builtin) return null;
  const id = keyOf(builtin);
  const bare = baseIdOf(builtin);
  const language = langOf(builtin);
  // 旧配置按裸 id 存覆盖，只有中文版可以沿用（英文版拿中文覆盖就是错的）。
  const legacy = language === 'zh' ? overrides[bare] : null;
  const override = overrides[id] || legacy;
  if (override && Array.isArray(override.messages) && override.messages.length) {
    return {
      id,
      baseId: bare,
      language,
      name: override.name || builtin.name || bare,
      messages: override.messages,
      isBuiltin: true,
      hasOverride: true,
    };
  }
  const messages = messagesOf(builtin);
  if (!messages.length) return null;
  return {
    id,
    baseId: bare,
    language,
    name: builtin.name || bare,
    messages,
    isBuiltin: true,
    hasOverride: false,
  };
}

function defaultTemplateId(config) {
  const wanted = config && config.defaultTemplateId;
  const current = wanted ? resolveTemplate(wanted, config) : null;
  if (current) return current.id;
  const fallback = resolveTemplate(DEFAULT_TEMPLATE_ID, config);
  if (fallback) return fallback.id;
  const first = builtinTemplates().find((tpl) => tpl && tpl.id);
  return first ? keyOf(first) : DEFAULT_TEMPLATE_ID;
}

/** prompt-optimizer 模板用 Mustache：我们只支持它实际用到的两种占位形式。 */
function renderText(template, originalPrompt) {
  const json = JSON.stringify(String(originalPrompt == null ? '' : originalPrompt));
  return String(template == null ? '' : template)
    .replace(/\{\{#helpers\.toJson\}\}[\s\S]*?\{\{\/helpers\.toJson\}\}/g, () => json)
    .replace(/\{\{\{\s*originalPrompt\s*\}\}\}/g, () => String(originalPrompt == null ? '' : originalPrompt))
    .replace(/\{\{\s*originalPrompt\s*\}\}/g, () => String(originalPrompt == null ? '' : originalPrompt))
    .replace(/\{\{[#/^!][\s\S]*?\}\}/g, '')
    .replace(/\{\{\{[^}]+\}\}\}/g, '')
    .replace(/\{\{[^}]+\}\}/g, '');
}

function buildMessages(template, originalPrompt) {
  return template.messages
    .filter((m) => m && m.role && m.content)
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user',
      content: [{ type: 'text', text: renderText(m.content, originalPrompt) }],
    }));
}

function currentModel(ctx, config) {
  if (config && config.model && config.model.provider && config.model.model) {
    return { ...config.model, source: 'config' };
  }
  // 用户在「优化模型」下拉框里选过的，优先用它（缓存里的模型若已不可用，退回会话模型）。
  const chosen = selectedModel(config);
  if (chosen && availableModels().list.some((one) => one.provider === chosen.provider && one.model === chosen.model)) {
    return { ...chosen, source: 'selected' };
  }
  // 默认跟随会话模型（思考照旧）；只有调用方显式要「不思考」时才走 off 通道。
  return sessionModel(ctx) || fastSelection();
}

/**
 * 「不思考」通道。原实现把 provider 写死成 opencode-go-nothink，
 * 换台机器没这条路由就整功能挂掉，所以改成：先看本次解析出来的模型清单里有没有它，
 * 再退到任何名字带 nothink 的 provider；都没有就返回 null（调用方退回会话模型，只是慢一点）。
 */
const FAST_PROVIDER = 'opencode-go-nothink';
const FAST_MODEL_ID = 'deepseek-v4.1-flash';

function fastSelection() {
  const list = (availableModels() && availableModels().list) || [];
  const exact = list.find((one) => one.provider === FAST_PROVIDER && one.model === FAST_MODEL_ID);
  if (exact) return { provider: exact.provider, model: exact.model, reasoningEffort: 'off', source: 'fast' };
  const anyNoThink = list.find((one) => /nothink/i.test(one.provider));
  if (anyNoThink) return { provider: anyNoThink.provider, model: anyNoThink.model, reasoningEffort: 'off', source: 'fast' };
  return null;
}

// 用户选定的模型调用失败过（本进程内），下次开页面时提示「这个选择当前跑不通」。
// 只在内存里，不落盘：宿主重启后重新试一次是合理的。
const invalidSelections = new Set();
const selectionKey = (one) => String((one && one.provider) || '') + '/' + String((one && one.model) || '');

function sessionModel(ctx) {
  try {
    const service = services.agentDefaultModel || (typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : null) || ctx.agentDefaultModel;
    const selection = service && typeof service.currentSelection === 'function' ? service.currentSelection() : null;
    if (selection && selection.provider && selection.model) {
      return { provider: selection.provider, model: selection.model, source: 'agent-default' };
    }
  } catch {
    /* ignore */
  }
  return null;
}

const FENCE_RE = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```\s*$/;

// 流式请求没有超时保护时，某个宿主版本里卡住就是整页转圈；给一个上限，超时按失败报出去。
const STREAM_TIMEOUT_MS = Number(process.env.PO_STREAM_TIMEOUT_MS || 120000) || 120000;

function withTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ output: '', failure: '请求超时（' + ms + 'ms）', shape: ['timeout'] }), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function tidy(text) {
  let out = String(text || '').trim();
  const fenced = FENCE_RE.exec(out);
  if (fenced) out = fenced[1].trim();
  return out;
}

async function optimize(ctx, config, body) {
  const text = typeof body.text === 'string' ? body.text : '';
  if (!text.trim()) {
    const error = new Error('没有选中文本');
    error.statusCode = 400;
    throw error;
  }
  if (text.length > MAX_TEMPLATE_LENGTH) {
    const error = new Error('选中的文本太长（超过 ' + MAX_TEMPLATE_LENGTH + ' 字符）');
    error.statusCode = 400;
    throw error;
  }
  const templateId = body.templateId || defaultTemplateId(config);
  const template = resolveTemplate(templateId, config);
  if (!template) {
    const error = new Error('模板不存在：' + templateId);
    error.statusCode = 404;
    throw error;
  }
  const thinking = body.thinking === false ? false : true;
  // 要「不思考」时优先走 off 通道；这台机器没配那条路由就退回常规选择（可用性优先于速度）。
  const selection = thinking ? currentModel(ctx, config) : fastSelection() || currentModel(ctx, config);
  if (!selection) {
    const error = new Error('找不到可用的模型：会话模型与「不思考」通道都没有配置，请在页头选一个优化模型');
    error.statusCode = 409;
    throw error;
  }
  const llm = await resolveLlm(ctx);
  if (!llm || typeof llm.stream !== 'function') {
    const error = new Error('没拿到模型服务（llm）。插件本身已加载，但当前进程看不到 llm 服务，重启一次 DSH 再试');
    error.statusCode = 503;
    throw error;
  }

  let used = selection;
  let { output, failure, shape } = await withTimeout(runStream(llm, used, template, text), STREAM_TIMEOUT_MS);
  if (!output.trim() && used.source === 'fast' && /NO_ADAPTER|UNSUPPORTED_REASONING_EFFORT|unknown provider|no adapter|超时/i.test(failure)) {
    // 这台机器的 profile 没有声明 off 通道时，退回会话模型，功能不至于整条挂掉。
    const fallback = sessionModel(ctx);
    if (fallback && (fallback.provider !== used.provider || fallback.model !== used.model)) {
      used = fallback;
      ({ output, failure, shape } = await withTimeout(runStream(llm, used, template, text), STREAM_TIMEOUT_MS));
    }
  }
  const optimized = tidy(output);
  if (!optimized.trim()) {
    console.log('[prompt-optimizer-dsh] empty output shape=' + ((shape && shape.join(' | ')) || '(no chunks)') + ' promptLen=' + String(JSON.stringify(buildMessages(template, text)).length));
    if (used.source === 'selected') invalidSelections.add(selectionKey(used));
    const error = new Error(failure ? '模型返回错误：' + failure : '模型没有返回内容，换个模板或稍后重试');
    error.statusCode = 502;
    throw error;
  }
  if (used.source === 'selected') invalidSelections.delete(selectionKey(used));
  return {
    text: optimized,
    templateId: template.id,
    templateName: template.name,
    provider: used.provider,
    model: used.model,
    reasoning: used.reasoningEffort || 'default',
  };
}

async function runStream(llm, selection, template, text) {
  let output = '';
  let failure = '';
  const shape = [];
  const request = {
    provider: selection.provider,
    model: selection.model,
    messages: buildMessages(template, text),
    sessionId: SESSION_ID,
    purpose: 'prompt-optimizer',
  };
  if (selection.reasoningEffort) request.reasoningEffort = selection.reasoningEffort;
  try {
    for await (const chunk of llm.stream(request)) {
      if (!chunk) continue;
      if (shape.length < 12) shape.push(String(chunk.type) + ':' + Object.keys(chunk).join(','));
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') output += chunk.text;
      if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
        failure = String((chunk.reason.failure && chunk.reason.failure.message) || 'stream error');
        const code = chunk.reason.failure && chunk.reason.failure.code;
        if (code) failure = code + ': ' + failure;
      }
    }
  } catch (streamError) {
    failure = String(streamError && streamError.message ? streamError.message : streamError);
    console.log('[prompt-optimizer-dsh] stream error ' + failure + ' shape=' + shape.join(' | '));
  }
  return { output, failure, shape };
}

/** 客户端自诊断落盘：用户没有控制台，错误只能写进这个文件。 */
const CLIENT_LOG_MAX = 2 * 1024 * 1024;

function appendClientLog(body) {
  try {
    const line = JSON.stringify({
      at: new Date().toISOString(),
      level: String((body && body.level) || 'info').slice(0, 20),
      message: String((body && body.message) || '').slice(0, 900),
      extra: String((body && body.extra) || '').slice(0, 1500),
      href: String((body && body.href) || '').slice(0, 300),
      clientAt: String((body && body.at) || '').slice(0, 40),
    });
    // 日志不能无限长：超过 2MB 就把当前文件改名成 .1（只留一份历史），再开新的。
    try {
      if (statSync(CLIENT_LOG).size > CLIENT_LOG_MAX) {
        try {
          unlinkSync(CLIENT_LOG + '.1');
        } catch {
          /* 没有旧文件 */
        }
        renameSync(CLIENT_LOG, CLIENT_LOG + '.1');
      }
    } catch {
      /* 文件还不存在 */
    }
    // profile 目录理论上存在，但 headless/web 首次运行时不一定：写之前保证一下。
    fs.mkdir(path.dirname(CLIENT_LOG), { recursive: true }).catch(() => {});
    appendFileSync(CLIENT_LOG, line + '\n', 'utf8');
  } catch (error) {
    console.log('[prompt-optimizer-dsh] client log failed ' + String((error && error.message) || error));
  }
}

const MAX_BODY_BYTES = 1024 * 1024 * 2;

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('请求体太大（超过 ' + MAX_BODY_BYTES + ' 字节）');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

function send(response, status, payload) {
  const body = JSON.stringify(payload);
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.end(body);
}

async function handle(ctx, request, response) {
  const url = new URL(request.url || '/', 'http://127.0.0.1');
  const sub = url.pathname.slice(ROUTE.length) || '/';
  const method = (request.method || 'GET').toUpperCase();
  const config = await readConfig();

  try {
    if (method === 'GET' && (sub === '/' || sub === '/templates')) {
      const overrides = config.overrides || {};
      const list = builtinTemplates()
        .filter((tpl) => tpl && tpl.id)
        .map((tpl) => {
          const id = keyOf(tpl);
          return {
            id,
            baseId: baseIdOf(tpl),
            language: langOf(tpl),
            name: tpl.name || baseIdOf(tpl),
            description: (tpl.metadata && tpl.metadata.description) || '',
            type: (tpl.metadata && tpl.metadata.templateType) || '',
            hasOverride: Boolean((overrides || {})[id]),
          };
        });
      return send(response, 200, {
        ok: true,
        build: BUILD_ID,
        defaultTemplateId: defaultTemplateId(config),
        model: currentModel(ctx, config),
        templates: list,
        overrides: Object.keys(overrides),
        // core 哪天改了 ALL_TEMPLATES 的导出形态（比如变数组或改名），这里会空掉；
        // 与其让页面显示「模板 0 套」让人猜，不如直接说是内置模板取不到。
        error: list.length ? '' : '内置模板为空：core 的 ALL_TEMPLATES 结构可能变了',
      });
    }

    if (method === 'GET' && sub === '/template') {
      const id = url.searchParams.get('id') || '';
      const template = resolveTemplate(id, config);
      if (!template) return send(response, 404, { ok: false, error: '模板不存在：' + id });
      return send(response, 200, { ok: true, template });
    }

    if (method === 'POST' && sub === '/template') {
      const body = await readBody(request);
      const id = String(body.id || '');
      const messages = Array.isArray(body.messages) ? body.messages : null;
      if (!id || !messages || !messages.length) return send(response, 400, { ok: false, error: '缺少 id 或 messages' });
      const builtin = findBuiltin(id);
      if (!builtin) return send(response, 404, { ok: false, error: '模板不存在：' + id });
      const key = keyOf(builtin);
      const clean = messages.map((m) => ({
        role: m && m.role === 'assistant' ? 'assistant' : m && m.role === 'system' ? 'system' : 'user',
        content: String((m && m.content) || ''),
      }));
      config.overrides = Object.assign({}, config.overrides, { [key]: { messages: clean } });
      await writeConfig(config);
      return send(response, 200, { ok: true, id: key });
    }

    if (method === 'POST' && sub === '/template/reset') {
      const body = await readBody(request);
      const id = String(body.id || '');
      if (!id) return send(response, 400, { ok: false, error: '缺少 id' });
      const builtin = findBuiltin(id);
      const key = builtin ? keyOf(builtin) : id;
      const bare = key.split('::')[0];
      const overrides = config.overrides || {};
      if (overrides[key] || overrides[bare]) {
        delete overrides[key];
        if (builtin && langOf(builtin) === 'zh') delete overrides[bare];
        config.overrides = overrides;
        await writeConfig(config);
      }
      return send(response, 200, { ok: true, id: key });
    }

    // 「优化模型」的选项来源：读 profile 里 llm-pi-ai 的 providers 配置（纯文件解析，
    // 不碰任何 async 服务方法——2026-12-04 就因为同步包装里调 llm.listModels() 把宿主打崩过一次）。
    if (method === 'GET' && sub === '/models') {
      const available = availableModels();
      const saved = selectedModel(config);
      const hit = saved ? available.list.find((one) => one.provider === saved.provider && one.model === saved.model) : null;
      return send(response, 200, {
        ok: true,
        options: available.list,
        selected: hit ? { provider: hit.provider, model: hit.model } : null,
        stale: saved && !hit ? saved : null,
        // 解析/读取失败必须让 UI 能说出来，而不是给个空下拉框。
        error: available.error || '',
        configError: configProblem,
        source: available.file,
        invalid: Array.from(invalidSelections),
        session: sessionModel(ctx),
      });
    }

    if (method === 'GET' && sub === '/config') {
      return send(response, 200, {
        ok: true,
        defaultTemplateId: defaultTemplateId(config),
        optimizeModel: selectedModel(config),
        model: currentModel(ctx, config),
        configError: configProblem,
      });
    }

    if (method === 'POST' && sub === '/config') {
      const body = await readBody(request);
      const wantsTemplate = typeof body.defaultTemplateId === 'string' && body.defaultTemplateId.length > 0;
      const wantsModel = Object.prototype.hasOwnProperty.call(body, 'optimizeModel');
      if (!wantsTemplate && !wantsModel) {
        return send(response, 400, { ok: false, error: '没有要保存的配置项' });
      }
      if (wantsTemplate) {
        const template = resolveTemplate(body.defaultTemplateId, config);
        if (!template) return send(response, 400, { ok: false, error: '模板不存在：' + body.defaultTemplateId });
        config.defaultTemplateId = template.id;
      }
      if (wantsModel) {
        const next = body.optimizeModel;
        if (next === null || next === undefined) {
          // 用户主动回到「未选择」：只清这一项，其它配置不动。
          delete config.optimizeModel;
        } else {
          const provider = String(next.provider || '');
          const model = String(next.model || '');
          const available = availableModels();
          const hit = available.list.find((one) => one.provider === provider && one.model === model);
          if (!hit) {
            return send(response, 400, {
              ok: false,
              error: '模型不可用：' + provider + '/' + model + (available.error ? '（' + available.error + '）' : ''),
            });
          }
          // 只缓存最近一次选择，不存历史列表。
          config.optimizeModel = { provider: hit.provider, model: hit.model };
        }
      }
      await writeConfig(config);
      return send(response, 200, {
        ok: true,
        defaultTemplateId: defaultTemplateId(config),
        optimizeModel: selectedModel(config),
      });
    }

    if (method === 'POST' && sub === '/log') {
      const body = await readBody(request);
      appendClientLog(body);
      return send(response, 200, { ok: true });
    }

    if (method === 'POST' && sub === '/optimize') {
      const body = await readBody(request);
      const result = await optimize(ctx, config, body);
      return send(response, 200, Object.assign({ ok: true }, result));
    }

    const known =
      sub === '/' ||
      sub === '/templates' ||
      sub === '/template' ||
      sub === '/template/reset' ||
      sub === '/config' ||
      sub === '/optimize';
    if (known) return send(response, 405, { ok: false, error: 'method not allowed: ' + method });
    return send(response, 404, { ok: false, error: 'unknown route: ' + sub });
  } catch (error) {
    const status = error && error.statusCode ? error.statusCode : 500;
    return send(response, status, { ok: false, error: (error && error.message) || String(error) });
  }
}

export function apply(ctx) {
  captureServices(ctx);
  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : null) || ctx.webServer;
  if (!webServer || typeof webServer.register !== 'function') return;
  ctx.effect(() =>
    webServer.register({
      kind: 'prefix',
      path: ROUTE,
      handler: (request, response) => handle(ctx, request, response),
    }),
  );
  console.log('[prompt-optimizer-dsh] routes ready ' + ROUTE + ' build=' + BUILD_ID);
}

export default { name, inject, apply };
