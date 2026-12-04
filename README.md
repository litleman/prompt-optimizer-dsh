# prompt-optimizer-dsh

把 [linshenkx/prompt-optimizer](https://github.com/linshenkx/prompt-optimizer) 的模板引擎搬进 **DeepSeek Harness（DSH）**：
在会话输入框里选中一句话，右键「提示词优化」，改写结果原位替换并可一键撤销；左侧栏另有一个模板库页面，管 136 套内置模板与你的覆盖版本。

![模板库页面](docs/screenshots/home-zh.png)

![优化模型下拉框](docs/screenshots/model-select.png)

## 这是什么 / 不是什么

- **是**：一个 DSH 插件（宿主侧 `webServer` 路由 + 客户端 `slots` 页面），复用上游的 core 包与全部模板，重写了交互与界面。
- **不是**：上游那种「网页 / 桌面 Electron / 浏览器扩展」四端应用。本仓库已删掉 `web` / `ui` / `desktop` / `extension` / `mcp-server` 五个包，只留能跑插件所需的部分。
- **不包含**：任何提示词优化算法的新发明。模板、`TemplateProcessor`、变量抽取逻辑都来自上游 `packages/core`，改的是「怎么用」。

## 上游与许可

| 项 | 值 |
|---|---|
| 上游仓库 | https://github.com/linshenkx/prompt-optimizer |
| 基线版本 | `v2.18.0`（2026-12-02 发布） |
| 上游许可 | AGPL-3.0-only |
| 本仓库许可 | **AGPL-3.0-only**（衍生作品，`LICENSE` 原样保留） |

AGPL 的传染性很明确：分发本仓库（或基于它对外提供服务）时，必须同样以 AGPL-3.0 提供源码。若要商用闭源，请先去上游取得授权，而不是在本仓库上绕。

保留的上游代码：`packages/core`（模板、类型、`LLMService` 等）、根级 `pnpm-lock.yaml` / `.npmrc` / `.gitattributes`。
新增的代码：`packages/dsh-plugin`（本仓库的改进点几乎都在这里）、`docs/dev/` 下的设计与审查记录。

## 我们改了什么

### 1. 从「独立应用」变成「DSH 插件」

| 能力 | 上游 | 本仓库 |
|---|---|---|
| 入口 | 网页 / 桌面端 / 浏览器扩展 | DSH 左栏「提示词优化」+ 会话输入框右键 |
| 改写落点 | 复制到剪贴板 | 原位替换编辑器内容（`execCommand('insertText')`，失败退回 DOM），顶部提示条可撤销 |
| 模型 | 自己在设置页填 API Key | 跟随 DSH 当前会话模型；也可在页头下拉框固定一个 |
| 模板 | 独立管理页 | 同页管理，中/英切换、按用途分块、可编辑覆盖、可一键恢复默认 |
| 部署 | 独立服务 / 安装包 | 装进 `profiles/<profile>/created-plugins/`，重启 DSH 即用 |

### 2. 「思考开关」，以及一条可选的免思考通道

页头与右下角悬浮条各有一个「思考 开/关」，默认**开**（跟随会话模型）。关掉后优先走 `opencode-go-nothink` 这类声明了 `reasoningEfforts: { off: ... }` 的 provider：
同一段改写，实测首 token 4.27s → 1.50s、总时长 4.4s → 2.1s、思考文本 413 字 → 0 字。

该 provider 需要在 `cordis.patch.yml` 里自己声明（见「配置」一节）。**没有声明也不会坏**：插件会退回会话模型，只是慢一点。

### 3. 「优化模型」下拉框（语义明确，不偷偷兜底）

- 初始「未选择」＝跟随会话模型；选中后立刻写入 `prompt-optimizer-dsh.json`，重开回填。
- 缓存里的模型从配置里消失 → 下拉框回到「未选择」并提示「上次选择的 X 已不可用」，**不会**自动换成别的模型。
- 选中模型调用失败过一次 → 页面上标「调用失败过」，换一个或重试。

### 4. 换机器、换宿主不静默坏掉

写这一版时踩过的坑都固化成了断言，清单见 [packages/dsh-plugin/PORTABILITY.md](packages/dsh-plugin/PORTABILITY.md)：

- profile 路径三级回退：`DSH_PROFILE_DIR` → `DSH_HOME/profiles/<DSH_PROFILE_NAME>` → `os.homedir()/.dsh/profiles/<name>`；
- 配置读：剥 BOM；坏 JSON 报 `configError` 并把坏文件改名 `.corrupt-<时间戳>` 留证（不再每天静默丢设置）；
- 配置写：promise 链串行化 + `.tmp` 原子替换，两个请求同时保存不会互相覆盖；
- 模型清单：`js-yaml` 真解析 `cordis.patch.yml`，只认 `id: llm-pi-ai`，7 种 YAML 写法都有断言；
- 宿主可能挂在子路径（如 `/dsh/`）：客户端请求按 `document.baseURI` 解析，不再写死 `/api`；
- 请求体 2MB 上限（413）、诊断日志 2MB 滚动、模型流 120s 超时（`PO_STREAM_TIMEOUT_MS` 可调）。

### 5. 不再把宿主带崩

早期版本有个 `/inspect` 调试路由，把 async 的 `llm.listModels()` 塞进同步 `try/catch`，未处理的 rejection 被 DSH 的 fail-loud 逻辑当成 fatal 直接 `exit(1)`。
现在：调试路由全部移除；插件里调用任何 async 服务方法都必须 `await` 在 `try/catch` 内；`/optimize` 的空输出会把 `finish.reason.failure` 原样回报，而不是吞成「模型没有返回内容」。

### 6. 界面重做

中/英切换；三套配色（slate / brand / warm，只作用于强调色，正文仍走宿主 token 保证对比度）；三档密度（紧凑 / 适中 / 宽松）；
独立外观（浅色 / 深色 / 跟随宿主）；模板按 `metadata.templateType` 分块，一行三卡；正文对比度全部 ≥ 4.5:1（`label-tertiary` 4.28 的用法已废弃）。

## 目录结构

```
packages/
  core/                    上游模板引擎（保留，未改逻辑）
    src/services/template/ 136 套模板默认实现（中英成对）
  dsh-plugin/              本仓库的主体
    src/host.js            宿主：/api/prompt-optimizer-dsh 路由、模板读写、调模型、配置、诊断日志
    src/client.js          客户端：左栏页 + 右键菜单 + 提示条 + 悬浮开关 + 自诊断面板
    src/_css_v6.js 等       页面样式/界面片段（由 tools/splice-*.mjs 拼进 client.js）
    test/                  routes 48 项 / page 32 项 / portability 50 项
    tools/visual/          离线渲染台与回归探针（msedge + 假 ctx）
    PORTABILITY.md         跨宿主行为清单与已知限制
docs/
  screenshots/             README 用图
  dev/                     设计、审查、风险方案等开发记录
```

## 快速开始

前置：Node ≥ 20、pnpm 10、DSH NEXT（需要 `webServer`、`llm`、`agentDefaultModel` 三个服务；本仓库只在当前版本上验证过）。

```bash
pnpm install
pnpm build          # 先构建 core，再构建插件（插件会把 core 的模板打进 bundle）
pnpm test           # routes 48 + page 32 + portability 50
```

### 装进 DSH（两种方式，任选）

设 `PROFILE=<你的 profile 目录>`，例如 `D:\DeepSeekHarness\database\profiles\desktop`。

**A. 目录联接 + 插件自带 patch（最省事）**

```powershell
$dst = "$PROFILE\created-plugins\prompt-optimizer"
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Copy-Item packages\dsh-plugin\dist, packages\dsh-plugin\cordis.patch.yml, packages\dsh-plugin\package.json, packages\dsh-plugin\README.md -Destination $dst -Recurse -Force

New-Item -ItemType Directory -Force -Path "$PROFILE\node_modules\@dsh-local" | Out-Null
New-Item -ItemType Junction -Path "$PROFILE\node_modules\@dsh-local\view-prompt-optimizer" -Target $dst
```

插件自带的 `cordis.patch.yml` 会声明 `- insert: - id: "@dsh-local/view-prompt-optimizer:prompt-optimizer"`；若你的 DSH 不会自动应用 created-plugins 的 patch，就在 profile 的 `cordis.patch.yml` 末尾手动追加同样的 insert 块。

**B. 写进 profile 依赖（会在「插件管理」里出现）**

在 `$PROFILE\package.json` 里加：

```json
"dependencies": { "@dsh-local/view-prompt-optimizer": "link:D:/path/to/prompt-optimizer-dsh/packages/dsh-plugin" }
```

注意：接下来跑 `pnpm install` 会重建该 profile 的 `node_modules`，**其它用联接装的自定义插件会被打断**，装完要检查一遍。

装好后**重启 DSH**（宿主侧模块在进程内存里，只刷新页面不够）；客户端 bundle 更新则 `Ctrl+Shift+R` 即可。

### 卸载

删掉 `created-plugins\prompt-optimizer`、`node_modules\@dsh-local\view-prompt-optimizer` 联接，以及 profile patch 里对应的 insert 块，重启 DSH。

## 配置

### 1. `cordis.patch.yml`：模型清单（插件只读）

插件从 profile 的 `cordis.patch.yml` 里读 `id: llm-pi-ai` 条目的 `config.providers` 作为「优化模型」下拉框的选项。想少思考、要速度，可以加一个免思考路由（示例，按你自己的网关改）：

```yaml
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      opencode-go-nothink:
        displayName: OpenCode (no thinking)
        baseURL: https://opencode.ai/inference/go/v1
        apiKeyEnv: OPENCODE_GO_API_KEY
        api: openai-completions
        models:
          - id: deepseek-v4.1-flash
        reasoningEfforts:
          off: null
          low: low
        compat:
          thinkingFormat: deepseek
```

`reasoningEfforts: false` 只是「不暴露档位」，上游仍会思考；要让请求真的不带思考，必须给一个 `off` 档位。

### 2. `prompt-optimizer-dsh.json`：插件自己的设置（插件写）

```jsonc
{
  "defaultTemplateId": "user-prompt-basic::zh",   // 右键默认模板（id::语言）
  "optimizeModel": { "provider": "opencode-go", "model": "deepseek-v4.1-flash" }, // 可选，未选择就不写
  "overrides": { "user-prompt-basic::zh": { "messages": [{ "role": "system", "content": "…" }] } }
}
```

删掉 `optimizeModel` 等价于回到「跟随会话模型」。文件坏了插件会把它改名成 `.corrupt-<时间戳>` 再按空配置继续，不会静默吞掉。

## 测试

```bash
pnpm test                       # 三个后端/契约套件
node packages/dsh-plugin/tools/visual/visual.mjs http://127.0.0.1:<DSH 端口>   # 离线渲染 6 张截图
node packages/dsh-plugin/tools/visual/menu-probe.mjs      # 右键菜单（textarea + contenteditable）
node packages/dsh-plugin/tools/visual/replace-probe.mjs   # 原位替换 + 撤销
node packages/dsh-plugin/tools/visual/think-probe.mjs     # 思考开关与记忆
```

渲染台用 playwright 的 **msedge channel**（不需要单独装 Chromium），把 `/api/**` 换成 fixtures 后用迷你 React 渲染 `dist/client.js`——
它验证的是「页面在什么数据下长什么样」，不能替代真宿主验证。

## 已知限制

1. **只验证过 desktop profile**。web / headless 宿主、DSH 版本矩阵均未实机验证（`PORTABILITY.md` 里列为未验证项）。
2. **构建期依赖 monorepo 结构**：`src/host.js` 直接 import `packages/core/src/...`，靠 esbuild 打包时把模板塞进 bundle。运行期不依赖 core，但单独把这个包拷出去 build 会失败。
3. **模板 id 变更没有自动迁移**：覆盖按 `id::语言` 存，上游改 id 时旧覆盖会变成孤儿（文件里还在，但页面不显示）。
4. **不改 prompt 的事实**：模板写得好不好，插件不负责；它只是把上游那 136 套模板接到你手边。

## 致谢

- 上游 [linshenkx/prompt-optimizer](https://github.com/linshenkx/prompt-optimizer)：模板体系、`TemplateProcessor`、变量抽取与全部默认模板都由它提供。
- 界面重做参考了 [pbakaus/impeccable](https://github.com/pbakaus/impeccable) 的 craft-floor 清单（对比度、字阶、交互态、动效克制）。
