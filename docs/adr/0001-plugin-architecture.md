# 0001 — 插件架构：trusted-worker + 本地 runtime RPC，分组由插件自存

Status: Accepted (2026-12-18)

## Context

- 目标：给 Orca Bots 加分组、主 Bot 调度、Grok Bot 风格头像（m00001）。
- Orca 插件平台（host API 1.10）有 17 个 contribution point，但没有 Bots / 左侧栏 / 头像渲染扩展点；面板只能出现在右侧栏。
- 插件 `trusted-worker` 进程通过 `orca-runtime.json` 的本地命名管道连接 Orca runtime，身份为 `local-cli`（owner 语义，但不是 desktop UI）。实测：
  - `bots.groups.*`（除 list）、`bots.items.owner.*`、`bots.items.add` 被 owner/bot 会话校验拒绝；
  - `orchestration.send`（帧带 `orchestrationContractVersion: 1`）可作为 owner 给 `bot:<name>` 发 `handoff` / `question` 并唤醒对方；
  - `bots.avatar.upload` 无调用者限制；`bots.list` / `bots.roster` / `bots.chats` / `bots.chatTree` 可读；`automation.*` 可写。
- Orca 原生已有 bot→bot 派活通道：`orca bot item add --for bot:<name>`（request mail + 唤醒）与 `orca orchestration send --to bot:<name>`。
- 头像：Orca 要求方形 PNG、512–2000px、≤2MB，不读 SVG；运行环境没有 SVG 光栅化依赖。Grok Bot 头像引擎（MIT，纯 ESM、无 DOM 渲染）可按 agent id 哈希生成 26 形状 × 11 颜色 SVG，但 0.78.1 已移除主 Bot 星标。
- 插件限制：`plugin.request` 输入 64KiB、结果 1MiB、worker post 256KiB；storage 单值 256KiB；html 面板 CSP 允许 inline 与 `data:`/`blob:`，无网络、无 eval。

## Decision

- 单个 `html` 面板（右侧栏，三个可折叠区块）+ `trusted-worker` 主进程（`worker/main.mjs`），通过 runtime 命名管道调用 RPC。
- 分组、成员「职责/擅长」备注、头像覆盖、派发记录保存在插件 storage（`helm.state.v1`）；Orca 原生群只读展示（`bots.groups.list`）。
- 派活：面板 → worker `helm.dispatch` → `orchestration.send`（owner `handoff`）给主 Bot，消息内嵌成员名单（含只读能力汇总：agent/model/effort、`bots.tools.list`、`bots.skillProjects.scan`、roster specialty）与调度协议；主 Bot 用原生 `orca bot item add --for bot:<成员>` 派子任务并汇总。
- 调度协议可选写入主 Bot home 的 `CLAUDE.md`（`<!-- my-orca-bot:main-bot:begin/end -->` 标记，移除时恢复原文）。成员配置一律不写。
- 头像：vendored Grok 引擎（`engine.mjs`、`render.mjs`、`avatar-engine.js`）在面板内渲染 SVG，形状/颜色覆盖存 `avatarPrefs`；应用时面板 canvas 栅格化为 512×512 PNG（主 Bot 叠金色星标），base64 经 `orca.storage`（`helm.avatar.pending.<botId>`）交给 worker 调 `bots.avatar.upload`。

## Consequences

- 原生侧栏不会出现分组文件夹；插件分组与原生群、任务条目不同步，用户通过插件面板管理分组与派活。
- 依赖 Orca 桌面端运行与 `orca-runtime.json` 可读；`local-cli` 的 owner 语义、`orchestrationContractVersion: 1` 帧字段、512 PNG 规则都是与 Orca 版本（当前 1.4.312）相关的约定，升级 Orca 后需回归验证。
- PNG 走 storage 中转而非 `plugin.request` 输入，是因为 64KiB 输入上限；512 PNG base64 实测约 28KB，单值 256KiB 上限内余量充足。
- 主 Bot 星标由插件绘制（上游引擎已移除该特性）。
