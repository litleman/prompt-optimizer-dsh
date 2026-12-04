# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

主用户：本人（DSH 重度使用者，每天在会话输入框里写任务指令、系统提示词、few-shot 模板）。
第二用户：同一团队里会用 DSH 的同事（需要看懂分组含义与当前默认值，不能靠口头解释）。

使用场景：写提示词时不必切换应用、不必记模板名 —— 在输入框里选中一段文字，右键，用当前会话模型就地改写。

成功标准：改完的那段字比原来更具体、约束更完整，且不需要离开 DSH、不需要自己配 API key。

## Product Purpose

把 prompt-optimizer（linshenkx/prompt-optimizer，AGPL-3.0）的模板体系接进 DSH：右侧提供 136 套上游模板（68 中文 + 68 英文，覆盖用户提示词、系统提示词、迭代、图像、视频、上下文、评估、变量等用途），左侧让用户选定"右键菜单默认用哪一套"，并允许单套模板的本地覆盖。

## Positioning

市面上同类工具要么是独立网页（离开编辑器、要自己贴回）、要么要单独配 key。本插件是"在编辑器里、用当前会话模型、结果直接替换选中文本"的入口：不切应用、不配 key、可撤销。

## Operating Context

- 宿主：DSH 桌面/Web 客户端，插件通过 `sidebar.panellist` + `main` 槽位挂在左栏。
- 交互：会话输入框（textarea / contenteditable）内选中文本 → 右键 → 「提示词优化」。
- 模型：宿主 `ctx.llm.stream`，默认跟随会话模型（例：`opencode-go / deepseek-v4.1-flash`）。
- 模板源：上游 v2.18.0 的 `default-templates`，构建时打包进宿主 bundle。
- 本机 `github.com` 解析异常，升级只能走 `gh-proxy.com` 镜像。

## Capabilities and Constraints

- 已实现：模板列表（按用途分块）、默认模板设定、单套模板编辑与恢复出厂、右键快速优化 + 撤销提示条。
- 约束：模板 id 在中英两版之间重复，身份必须用 `id::语言`；覆盖与默认值按该 key 存。
- 界面语言中/英可切，默认中文；选择记在 `localStorage`。
- 配色与信息密度可切（三个配色、三档密度），默认"跟随主题 + 低饱和强调色"与"适中"。

## Brand Commitments

视觉跟随 DSH 宿主的别名 token（`--dsw-alias-*`），不自立品牌、不引入外链字体或图标库；图标一律自绘 SVG。

## Evidence on Hand

- 上游仓库：`github.com/linshenkx/prompt-optimizer`（v2.18.0，43k+ star）。
- 模板快照：`D:\Apps\prompt-optimizer-dsh\_upstream\src\prompt-optimizer-2.18.0\`。
- 本机验证：`packages/dsh-plugin/test/{routes,page,llm-resolve}.mjs`。

## Product Principles

1. 就地替换，不打断写提示词的思路（一次右键、一条可撤销的提示条）。
2. 默认值可解释：当前模型、当前默认模板、模板总数随时可见。
3. 团队可读：分组带一句用途说明，中英双语，不靠口口相传。
4. 只用宿主已有能力拼装（槽位、路由、模型流），不新增服务、不外链资源。

## Accessibility & Inclusion

- 卡片可 Tab 聚焦、Enter/Space 选定，焦点环可见。
- 正文对比度 ≥4.5:1，大字号 ≥3:1。
- 尊重 `prefers-reduced-motion`。
