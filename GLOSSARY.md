# Glossary

**分组（Group）**:
插件 storage（`helm.state.v1`）里的一条归类记录：分组名、若干成员 Bot、每个成员的「职责/擅长」备注。只用于组织 Bot，不等同于 Orca 原生群。
_Avoid_: 群、房间、folder

**主 Bot（Main Bot）**:
全局唯一的调度者 Bot（`mainBotId`，所有分组共用，不属于任何分组）。它的 home `CLAUDE.md` 会自动写入调度协议；用户在它的 Home 对话里直接聊任务，主 Bot 按协议拆解并用 `orca bot item add --for bot:<成员名>` 把子任务派给成员、最后汇总。主 Bot 带金色星标头像，右键可「取消主 Bot」。
_Avoid_: leader、owner bot、coordinator

**成员（Member）**:
分组里的 Bot，接收主 Bot 派来的 request mail 子任务。

**调度协议（Scheduling protocol）**:
告诉主 Bot 如何拆解、派发、汇总的说明文本。由 worker 自动同步到主 Bot 的 home `CLAUDE.md`（用 `<!-- my-orca-bot:main-bot:begin/end -->` 标记，非主 Bot 会被移除并恢复原文件）。每次保存分组时刷新，包含所有分组、成员名单、职责备注和只读能力汇总。

**未分组（Ungrouped）**:
还没有被分到任何分组的 Bot，固定显示在面板分组列表下面，不会消失。

**已隐藏（Hidden）**:
被右键「从侧栏隐藏」收起的 Bot；记录在 `hiddenBotIds`，可在 ＋ 菜单里展开/收起或右键恢复。

**置顶（Pinned）**:
被右键「置顶」的 Bot；记录在 `pinnedBotIds`，排在主 Bot 卡片下方。

**新建卡片（New-bot offer）**:
Orca 不允许插件直接创建 Bot，所以新建/复制走 `bots.createOffer`，把一张提议卡片发到主 Bot 的聊天里；用户在 Orca 里点 **Create bot** 后，插件通过 `helm.pendingLooks` 自动为新 Bot 套用形象并加入分组。

**头像工坊（Avatar dialog）**:
新建/编辑 Bot 对话框里的头像区域：`grok-bot-avatar-engine` 按 `bot.id` 哈希出形状与颜色，可覆盖；可用 25 种形状 × 11 种颜色（剔除与 pebble 重复的 blob，南瓜保留并可换色）、随机、上传照片或头像库；保存时在面板内栅格化为 512×512 PNG，经 `bots.avatar.upload` 上传。主 Bot 额外叠加金色星标。

**动态头像（Animated avatar）** (`mountAvatar`):
面板内用 vendored 引擎的静态 `renderAvatarSvg` 生成单帧 SVG，再叠加面板自绘的 CSS/SVG 动画（`mountAvatar` / `liveAvatar`：呼吸浮动、自动眨眼、看指针、点击回弹），用于主 Bot 卡片、成员行、对话框预览。与上传用的静态 SVG/PNG 渲染共用同一套 `resolveAvatar` 形状颜色与 25 种形状（剔除 blob、保留可换色的南瓜）。活动状态由 `helm.status` 的 `tree.live` / `runningTotal` 映射并切换 `.av-state-*` class；`prefers-reduced-motion` 时停用动画。
_Avoid_: 动图、gif 头像

**头像覆盖（Avatar pref）**:
`avatarPrefs[botId] = { shape?, color? }`，覆盖按 ID 自动推导的形状/颜色，存在插件 storage 里，不上传。

**任务条目（Bot item）**:
Orca 的 `bots.items.*` 条目。插件不能直接读写；主 Bot 在自己的会话里用 `orca bot item add --for bot:<名字>` 创建并唤醒目标 Bot。

**原生群（Native group）**:
Orca 自带的 `bots.groups.*` 群聊。写操作被 owner 校验拒绝，插件既不读写也不展示。

**运行时 RPC（Orca runtime RPC）**:
Orca 桌面端在 `orca-runtime.json` 公布的本地命名管道（回退 WebSocket）上的换行分隔 JSON-RPC。插件 worker 以 `local-cli` 身份连接：`orchestration.send`、`bots.avatar.upload`、`bots.update`、`bots.delete`、`bots.createOffer`、`bots.chats.open`、`preflight.installedAgents`、`bots.agentChoices`、`agentSession.modelCatalog` 可用；`bots.create`、`bots.groups.*` 写、`bots.items.*` 被拒。
