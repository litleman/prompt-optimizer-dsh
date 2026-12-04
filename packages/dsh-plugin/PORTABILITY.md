# 可移植性清单（换宿主 / 换机器 / 换 profile）

这份文件回答一个问题：**这个插件在别人机器上、在 web/headless 宿主里、在子路径部署下，还会不会静默坏掉。**
每条都对应 `test/portability.mjs` 里的断言；没断言的明确标注「未验证」。

## 已处理

| 面 | 原来的问题 | 现在的做法 |
|---|---|---|
| profile 路径 | 只认 `DSH_PROFILE_DIR`，否则硬写 `<USERPROFILE>\.dsh\profiles\desktop` | 依次 `DSH_PROFILE_DIR` → `DSH_HOME/profiles/<DSH_PROFILE_NAME\|desktop>` → `os.homedir()/.dsh/profiles/<name>`，跨平台 |
| 配置文件编码 | 带 BOM 的 JSON 会解析失败，然后被吞成空配置 | 读之前剥 BOM；解析失败时报 `configError`，坏文件改名 `.corrupt-<时间戳>` 留证据，不再每天静默丢设置 |
| 配置并发写 | 两个 POST 同时进来会互相覆盖 | `writeConfig` 串行化（promise 链），仍走 `.tmp` + rename |
| 模型清单来源 | 手写缩进状态机，只认块状 YAML；`providers` 写在别的插件下会串源 | `js-yaml` 真解析 + 只取 `id: llm-pi-ai` 条目；7 种 YAML 写法、tab 缩进、缺失文件、`- insert:` 嵌套全部有断言 |
| 不思考通道 | provider 写死 `opencode-go-nothink`，别的机器没这条路由就整条失败 | 先从解析出的模型清单里找，再找任何带 `nothink` 的 provider，都没有就退回会话模型（不传 `off` 档位） |
| 子路径部署 | 客户端 `fetch('/api/...')` 写死根路径，web profile 挂 `/dsh/` 时 404 | 用 `document.baseURI` 解析成绝对地址 |
| 请求体 | 无上限，超大 body 会一直堆内存 | 2MB 上限，超出返回 413 |
| 诊断日志 | 只 append，长期跑会无限变大 | 超过 2MB 滚到 `.log.1`；写之前确保 profile 目录存在 |
| 模型流 | 无超时，宿主某些版本卡住就是整页转圈 | 120s 上限（`PO_STREAM_TIMEOUT_MS` 可调），超时按失败回报 |
| 内置模板为空 | core 换导出形态时页面显示「模板 0 套」，没人知道为什么 | `/templates` 返回 `error`，页面直接显示「内置模板为空：core 的 ALL_TEMPLATES 结构可能变了」 |
| 宿主服务缺失 | `llm`/`agentDefaultModel`/`webServer` 没就绪时行为不一 | `inject=['webServer']`；`llm` 轮询 8s 后 503 且文案说清；`agentDefaultModel` 缺失时退回 fast/选中模型 |

## 已知限制（有意的，不是漏）

1. **模板 id 与覆盖的绑定**：覆盖按 `模板id::语言` 存。core 哪天改 id，旧覆盖会变成孤儿（页面上不显示、但仍在 json 里）。目前只做了「按裸 id 的旧格式兼容」，没有自动迁移；要迁移得先加一份 id 映射表。
2. **构建期依赖 monorepo 结构**：`src/host.js` 直接 `import '../../core/src/.../index.ts'`，靠 esbuild 打包时把模板打进 bundle。**运行期不依赖 core**（dist 自带模板），但单独把这个包拿出去 build 会失败。
3. **web / headless 宿主实机未验证**：本机只有 desktop profile 可跑；`/log` 落盘、子路径部署、`webServer` 挂载行为都只在假 ctx 与本地 http 验证台里验证过。
4. **DSH 版本矩阵未验证**：只用当前 NEXT 版本测过；`webServer.register`、`llm.stream` 的字段名若有变化，需按报错再适配。

## 跑法

```powershell
node test\portability.mjs   # 50 项：YAML 形态 / profile 路径 / BOM 与坏配置 / nothink 退化 / 请求体上限
node test\routes.mjs        # 48 项：路由与配置语义
node test\page.mjs          # 32 项：页面状态与交互
node tools\visual\shot-models.mjs   # 离线渲染一张带下拉框的截图
```
