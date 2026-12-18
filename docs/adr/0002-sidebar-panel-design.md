# 0002 — 右侧栏面板改版：简洁列表、拖拽分组、右键菜单、自动调度协议

Status: Accepted (2026-12-18)

## Context

- 第一版面板是三个可折叠区块（分组 / 派活 / 头像工坊）+ 底部两个圆钮（齿轮=管理、插头=连接）。用户提出了明确的改版要求：
  - 面板要像参考稿那样简洁：顶部一个主 Bot 大头像卡片（带星标），下面是可折叠的分组（成员一行一个头像 + 名字），所有 Bot（包括未分组的）都要出现在面板里（m00833 / m01049）。
  - 不要派活表单：跟主 Bot 聊天就应该自动派活；分组靠直接拖动 Bot 头像完成（m00888）。
  - 去掉底部两个圆钮，改成右上角一个「＋」按钮，用来添加 Bot 和分组（m01242）。
  - 没有主 Bot 时不要显示「还没有主 Bot」占位和提示文案（m01114）。
  - 分组要能折叠（m01133）。
  - 右键 Bot 要有完整菜单（置顶、移至分组、标为未读、静音通知、重命名、编辑、复制一份、设为主 Bot、复制为 Markdown、复制会话 ID、从侧栏隐藏、删除）（m01054）。
  - 右键分组菜单：重命名分组、新建 Bot（m01166）。
  - 新建/编辑 Bot 对话框仿 Orca 原生「新 Bot」：大头像预览、形象网格、颜色圆点、随机/上传照片/头像库、名字、模型、Agent 预设（m01062）。
  - 主 Bot 是全局唯一的（所有分组共用一个主 Bot），不是每个分组各自的主 Bot（m01635）；右键主 Bot 时「设为主 Bot」要变成「取消主 Bot」（m01820）。
  - 对话框先选本机 Agent（pi / codex 等），再读取该 Agent 的模型列表来选（m01575）；南瓜头像保留并修正换色问题，去掉与 pebble 几乎一样的 blob（m02369 / m02395）。
- Orca RPC 实测（`local-cli` 身份）：
  - `bots.update`、`bots.delete`、`bots.avatar.upload`、`bots.chats.open` 无 owner 限制，可调用；
  - `bots.create` 被拒：`A bot can’t create a bot. Propose one with orca bot create --offer…`；
  - `bots.createOffer` 可用（只要传某个 Bot 的 chat session id），卡片会落在该 Bot 的聊天里，用户在 Orca 里点 Create bot 才真正创建；
  - 没有模型列表 / Agent 预设的轻量 RPC；`preflight.agentModels` 需要 worktree + structured audience，外部调用不可用。
  - 但 `preflight.installedAgents`（本机已安装 Agent 列表）、`bots.agentChoices`（Agent 列表 + 默认 Agent）、`agentSession.modelCatalog`（任意 Agent 的模型目录，含 efforts/defaultEffort，支持 `waitForListing`）在 `local-cli` 身份下可直接调用（structured session 校验对 `clientKind === undefined` 的外部调用放行）。
  - 头像引擎的 `pumpkin` 形状由引擎固定为橙色（pinnedColor，换色无效）；且 `resolveAvatar` 的哈希不会命中它。最终做法：保留南瓜，`paintAvatar()` 把 SVG 中的 `#FF6700` 替换为所选颜色；重复的 `blob` 与 `pebble` 外形几乎一样，从可选形状中移除 `blob`（旧偏好的 `blob` 归一化为 `pebble`）。
  - 提取出的引擎切片缺少完整运行时驱动所需的闭包全局量（`la / Ja / ra / na / aa / ea ...`，最终仍有 26 个未声明标识符），因此不 vendored `mount.mjs` / `createAvatar`，只用静态 `renderAvatarSvg` + 面板自绘 CSS/SVG 动画。
- 插件面板是右侧栏里的独立 HTML frame，`navigator.clipboard` 可能被沙箱拦截，需要 textarea 回退。

## Decision

- 面板只保留一个首页视图：顶栏（状态 + ＋ 按钮）、全局主 Bot 卡片（点击打开其 Home 对话）、置顶区、分组列表（可折叠、可拖拽、右键菜单）、未分组区、可选的已隐藏区。删除管理页、连接页和底部圆钮。
- 主 Bot 全局唯一：`state.mainBotId`（worker 归一化时把旧版分组里的 `mainBotId` 迁移到全局并从成员列表/备注中剔除）；主 Bot 不属于任何分组，右键主 Bot 显示「取消主 Bot」，取消后变成未分组。
- 所有右键操作在面板内自绘菜单（`.ctx-menu`）：
  - Bot 菜单调用 `helm.bots.update`（重命名 / 静音 / 编辑）或 `helm.bots.delete`（二次确认）；置顶 / 未读 / 隐藏是面板状态（`pinnedBotIds` / `unreadBotIds` / `hiddenBotIds`），随 `helm.state.save` 持久化；复制 Markdown 走 `helm.copyMarkdown`，复制会话 ID 从 `bots.chats` 取 Home 会话 id。
  - 分组菜单：重命名（改插件状态）、新建 Bot（打开对话框并预选目标分组）。
- 拖拽分组：Bot 行 `draggable`，分组头/成员区/未分组标题/主 Bot 卡片/＋ 按钮都是放置区；拖拽数据走 `text/plain` JSON。
- 调度协议改为**自动同步**：删除 `helm.dispatch` 与「写入协议」按钮；`helm.state.save` 后调用 `syncProtocols`，为主 Bot 写入/刷新 `CLAUDE.md` 协议块，为非主 Bot 移除协议块，返回同步结果供面板 toast 报错。
- 新建 Bot 用 `helm.bots.createOffer`（主 Bot 的 Home 会话作为 caller），保存 `helm.pendingLooks`（localStorage，按小写名字索引）；`applyPendingLooks` 在刷新时发现同名且无头像偏好的新 Bot，就自动生成 PNG 上传头像、写入分组备注并加入分组。
- 新建/编辑对话框的 Agent 与模型：`helm.agents.list` 合并 `preflight.installedAgents` 与 `bots.agentChoices` 返回本机可用 Agent；切换 Agent 时调用 `helm.agents.models`（内部调用 `agentSession.modelCatalog { agent, waitForListing: true }`）读取该 Agent 的模型列表，模型附带 `efforts` 时显示思考强度选择；`helm.bots.update` 允许更新 `agent`，`helm.bots.createOffer` 透传 `agent`。
- 编辑 Bot：`helm.bots.update` 更新名字 / agent / launch（模型 + effort）/ 通知静音，随后重新生成 512×512 PNG（主 Bot 叠星标）并 `helm.avatar.apply`。
- 删除 Bot：`helm.bots.delete`，同时清理分组、头像偏好与列表状态；若删的是主 Bot 则清空 `mainBotId`。
- 头像对话框复用 Grok 引擎的形状（`SHAPES` 剔除 `blob` 后剩 25 种，含 `pumpkin`）和 11 种颜色（`COLORS`），形状网格里用 `renderAvatarSvg` 生成迷你预览；上传照片在面板内中心裁剪为 512×512 PNG；头像库是同一套形状网格的弹窗。
- 折叠状态存 `localStorage`（`helm.collapsed`），选中分组存 `helm.selectedGroup`。
- 动态头像：vendored 引擎只做静态 `renderAvatarSvg`，面板 `mountAvatar()` 生成单帧 SVG 并加 `.av-svg` / `.av-gaze` / `.av-state-*` 类；CSS 动画做呼吸浮动（`avIdle`）、眨眼（`avBlink` 缩放 mask 眼睛）、按状态切换（歪头、工作、开心、低落、睡觉等）、点击回弹（`.av-poking`），`pointermove` 平移 `.av-gaze` 跟随指针；主 Bot 卡片 + 成员行 36px + 对话框预览 224px（点击 `poke()`）。`render()` 前 `disposeAvatars()`，对话框 `onClose` 销毁预览头像；`helm.status` 的 `tree.live` / `runningTotal` 映射到 `avatarStateFor` → `setState` 切换状态类。
- 南瓜换色：`paintAvatar(options)` 在 `renderAvatarSvg` 之后，若实际形状是 `pumpkin`，把引擎固定的 `#FF6700` 替换为所选颜色（`COLORS` 的 value）；所有预览、动态头像、PNG 上传统一走它。
- 形状选择：`UI_SHAPES = SHAPES` 去掉 `blob`（与 pebble 重复），`cleanShape` 将旧 `blob` 归一化为 `pebble`。

## Consequences

- 插件不再提供派活表单和派活记录；主 Bot 的调度能力完全依赖 `CLAUDE.md` 协议块，非主 Bot 的 `CLAUDE.md` 若含旧协议块会被自动移除（原文其他内容不动）。
- 插件无法直接创建 Bot，新建/复制依赖用户去 Orca 里点 Create bot；若用户在 Orca 里改了 Bot 名字，`pendingLooks` 匹配会失效（可忽略，不影响已有 Bot）。
- 插件无法直接创建原生群或修改 Bot 的 `notifications` 之外的原生侧栏行为；置顶、未读、隐藏、分组只是插件面板内的视图状态，不会改变 Orca 原生侧栏。
- 模型列表依赖本机各 Agent CLI 的探测结果，读取可能耗时数秒（面板请求超时设为 45s），失败时保留 Bot 原有模型。
- `bots.update` / `bots.delete` / `bots.createOffer` 的可用性依赖当前 Orca 版本（1.4.312）的调用者校验；升级 Orca 后需回归验证。
- 所有菜单、对话框和拖拽状态都在面板 HTML frame 内实现，受 64KiB 请求输入 / 1MiB 结果上限约束；头像 PNG 仍走 `orca.storage` 中转。
- 动态效果仅存在于插件面板内；Orca 原生侧栏 / 聊天里的头像仍是静态 512×512 PNG，插件平台没有修改原生渲染的扩展点（除非修改 Orca 本体安装文件）。
