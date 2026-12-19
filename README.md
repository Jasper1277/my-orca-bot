# My Orca Bot

Orca Bots 的右侧栏插件：**Bot 分组**、**主 Bot 调度**、**Grok Bot 风格头像**。本地文件夹安装的 key 是 `local.bot-helm`，从 GitHub 安装的 key 是 `jasper1277.bot-helm`。

> 这是非官方社区插件，与 Orca / Stably 无关；目前已退出 Orca 社区目录（仓库未带 `orca-plugin` topic），请从本仓库或本地文件夹手动安装。

面板由 `panel.html` + `panel.css` + `panel.js`（普通 ES 模块，无构建步骤）组成；数据与 Orca 调用由 `worker/main.mjs`（`trusted-worker`）负责：worker 通过本机 `orca-runtime.json` 里的命名管道连到正在运行的 Orca 桌面端，以 owner 身份调用 `bots.update` / `bots.delete` / `bots.createOffer` / `bots.avatar.upload` 等 RPC。

## 安装

需要 Orca 桌面版（`engines.orca >= 1.4.246`，且已在设置里打开插件/Plugins）。

**从 GitHub 安装**（推荐）：

```bash
orca plugin install Jasper1277/my-orca-bot
```

Orca 会拉取仓库并校验，显示插件申请的权限（`trusted-worker`：本机完整 Node 进程；能力：`storage:own`、`notifications:show`）和指纹，按提示确认：

```bash
orca plugin install Jasper1277/my-orca-bot --approve ap1-xxxxxxxx
```

也可以用版本 tag 固定安装：`orca plugin install Jasper1277/my-orca-bot@v0.1.1`。

**从本地文件夹安装**（开发或私下分享）：

```bash
orca plugin install <插件文件夹路径>
```

装好后在右侧栏点 **My Orca Bot** 图标打开面板；命令行为 `orca plugin open <插件 key> --panel helm`（本地文件夹安装的 key 是 `local.bot-helm`，可用 `orca plugin list` 查看）。

更新 / 卸载 / 重新批准：

```bash
orca plugin update <插件 key>
orca plugin uninstall <插件 key>
```

> 说明：插件以 `trusted-worker` 运行在本机，会读取 `%APPDATA%\\orca\\orca-runtime.json` 并连接本机 Orca 的命名管道；只信任你自己或你信任的来源的插件。分级数据保存在插件自己的 storage 里，不上传。

## 界面

- **顶栏**：左侧是连接状态（`已连接 Orca · N 个 Bot · M 个分组`，点击可刷新），右上角是 **＋** 按钮，用来新建 Bot 或新建分组。
- **主 Bot 卡片**：全局主 Bot 的大头像（带金色星标），所有分组共用同一个主 Bot；点击直接打开和它的 Home 对话。没有主 Bot 时隐藏。
- **置顶区**：右键 Bot →「置顶」后的 Bot 排在最上面。
- **分组**：可折叠（状态记在本地 `localStorage` 的 `helm.collapsed`）；点击分组头切换选中/折叠；分组里每个成员一行（头像 + 名字 + 未读/活跃小圆点）。成员为空的分组只显示标题。
- **未分组**：所有还没被分到任何分组的 Bot 都会列在「未分组」区，不会从面板里消失。
- **已隐藏**：右键 Bot →「从侧栏隐藏」后收进「已隐藏」区，可在 ＋ 菜单里展开/收起或右键恢复显示。

## 分组

- 分组存在插件自己的 storage（`helm.state.v1`）：全局主 Bot（`mainBotId`）、分组名、成员 Bot、每个成员的「职责/擅长」备注。
- **拖拽**：把 Bot 拖到分组头或成员区即可加入/移动；拖到「未分组」区标题可以移除；拖到主 Bot 卡片区域设为全局主 Bot；把 Bot 拖到顶栏的 ＋ 按钮上也可以新建分组。
- 主 Bot 是全局的（所有分组共用），不属于任何分组、也不会出现在成员列表里；设为主 Bot 时会自动从原分组移除。
- Orca 原生群（`bots.groups.*`）和任务条目（`bots.items.*`）的写接口只对桌面 UI / bot 会话开放，外部 `local-cli` 调用会被拒绝，所以插件不读写原生群，也不做原生群展示。

## 主 Bot 调度（无派活界面）

- 没有单独的派活表单。**主 Bot 的调度协议会自动写入它的 home 目录 `CLAUDE.md`**（`~/.orca/bots/<folder>/CLAUDE.md`，用 `<!-- my-orca-bot:main-bot:begin/end -->` 标记包裹，可随时移除并恢复原文件）。
- 每次在面板里保存分组 / 切换主 Bot，worker 会刷新主 Bot 的协议块：内容包含所有分组、成员名单、职责备注，以及只读能力汇总（`model`、`effort`、`bots.tools.list`、`bots.skillProjects.scan`）。
- 直接打开主 Bot 的 Home 对话聊任务即可：主 Bot 按协议把任务拆开，用原生 `orca bot item add --title … --description … --for bot:<成员名>` 把子任务派给成员（Orca 通过 request mail 唤醒成员），完成后汇总。
- 主 Bot 被取消主 Bot 身份或删除后，协议块会自动从它的 `CLAUDE.md` 中移除。

## 右键菜单

- **Bot**：置顶、移至分组 ▸（未分组 / 各分组 / 新建分组…）、标为未读、静音通知（`bots.update` 把 `notifications` 三项全关/全开）、重命名 Bot、编辑 Bot、复制一份、设为主 Bot / 取消主 Bot（主 Bot 上显示「取消主 Bot」）、把对话复制为 Markdown、复制对话 ID、从侧栏隐藏、删除（二次确认，调用 `bots.delete`，可同时清理分组引用）。
- **分组**：重命名分组、新建 Bot。
- **＋ 按钮**：新建 Bot、新建分组；有隐藏 Bot 时额外出现「显示/收起已隐藏的 Bot」。

## 新建 / 编辑 Bot

- 对话框仿 Orca 原生「新 Bot」：大头像预览（主 Bot 带星标）、形象（25 种形状网格 + 11 种颜色圆点 + 随机 / 上传照片 / 头像库；去掉与 pebble 几乎一样的 blob，保留南瓜 pumpkin 且可自由换色）、名字（≤64 字）、**Agent**（本机已安装的 Agent：pi / codex / cursor / hermes / copilot / dsh 等，来自 `preflight.installedAgents` + `bots.agentChoices`）、**模型**（选中 Agent 后通过 `agentSession.modelCatalog` 读取该 Agent 的模型列表）、**思考强度**（所选模型支持的 effort 档位），以及成员 Bot 的「职责/擅长」。
- **编辑**：`bots.update` 改名字 / Agent / 模型 / 思考强度 / 通知静音，并重新生成 512×512 PNG 上传头像。
- **新建**：Orca 不允许插件直接 `bots.create`（会返回 `A bot can’t create a bot. Propose one with orca bot create --offer…`），所以「创建」调用的是 `bots.createOffer`，把一张新建卡片发到主 Bot 的聊天里；用户在 Orca 里点 **Create bot** 后，插件检测到同名新 Bot 会自动套用所选形象、把备注写入对应分组，并把它加入分组。
- **复制一份**：打开预填好名字和形象的新建对话框（同样走 `createOffer`）。

## 头像

- 内置 vendored 的 [RongleCat/grok-bot-avatar-engine](https://github.com/RongleCat/grok-bot-avatar-engine)（MIT，`src/vendor/grok-avatar/`）：`resolveAvatar(bot.id)` 用 UTF-16 哈希出形状 × 11 种颜色；形状列表去掉了与 pebble 几乎一样的 `blob`，面板里共 25 种可选形状；`pumpkin` 保留，引擎固定给它的橙色由面板的 `paintAvatar()` 按所选颜色替换。
- **动态头像**：面板内的头像用引擎的静态 `renderAvatarSvg` 生成单帧矢量小人，再由面板自绘 CSS/SVG 动画（`mountAvatar`）：呼吸浮动、自动眨眼（mask 眼睛缩放）、眼睛跟随指针、点击回弹，主 Bot 卡片 + 每个成员行（36px）+ 新建/编辑对话框的实时预览；只有静态渲染，不依赖引擎的运行时驱动。
- 活动状态同步：`helm.status` 轮询得到的 `tree.live` / `runningTotal` 会映射成状态 class（空闲 → `idle`，忙碌 → `working`，或 `tree.live` 对应的状态名），产生思考歪头 / 工作蹦跳 / 开心跳 / 低落 / 睡觉等 CSS 动画；`prefers-reduced-motion` 时自动停用动画。
- 面板重渲染前会 `disposeAvatars()` 清理旧头像（解绑指针/点击监听），对话框关闭时也销毁预览头像。
- 每个 Bot 可按 `bot.id` 自动生成，也可在对话框里覆盖形状/颜色（偏好存 storage `avatarPrefs`）。
- 保存时在面板内用 `<canvas>` 把 SVG 栅格化为 512×512 PNG（主 Bot 额外叠加金色星标），base64 暂存到 `orca.storage`（`helm.avatar.pending.<botId>`），worker 调用 `bots.avatar.upload` 上传。Orca 要求方形 PNG、512–2000px、≤2MB。
- 动态效果只存在于本插件的右侧栏面板里；Orca 原生侧栏 / 原生聊天里的头像是上传的 512×512 静态 PNG，插件平台没有修改原生渲染的扩展点。
- 引擎 0.78.1 已移除旧版「主 Bot 橙色星标」，所以星标由本插件绘制。

## 开发与安装

```sh
orca plugin validate .
orca plugin check .
orca plugin dev load .        # 需要按提示 --approve <fingerprint>
orca plugin dev reload .
orca plugin open local.bot-helm --panel helm
orca plugin shot local.bot-helm --panel helm --width 420 --out shot.png
orca plugin logs
```

正式安装：`orca plugin install .`（本地文件夹的 publisher 为 `local`，key 为 `local.bot-helm`）。

## 文件

- `orca-plugin.json` — manifest（`execution: "trusted-worker"`，panel `helm` → `panel.html`，capabilities：`storage:own`、`notifications:show`）。
- `panel.html` / `panel.css` / `panel.js` — 右侧栏面板：主 Bot 卡片、分组列表、右键菜单、新建/编辑对话框、头像工坊。
- `worker/main.mjs` — 运行时 RPC 客户端 + 状态归一化 + `orca.panels.handle` 处理器：
  `helm.snapshot`、`helm.state.save`、`helm.avatarPrefs.save`、`helm.openChat`、`helm.status`、`helm.avatar.apply`、`helm.protocol.sync`、`helm.runtime.info`、`helm.agents.list`、`helm.agents.models`、`helm.bots.update`、`helm.bots.delete`、`helm.bots.createOffer`、`helm.copyMarkdown`。
- `src/vendor/grok-avatar/` — vendored 头像引擎（`engine.mjs`、`render.mjs`、`data/extracted/src/avatar-engine.js`）。
- `GLOSSARY.md`、`docs/adr/0001-plugin-architecture.md`、`docs/adr/0002-sidebar-panel-design.md` — 术语与架构决策。

## 限制

- 插件面板只能出现在 Orca 右侧栏；没有左侧栏/Bots 区扩展点。
- 插件不能创建/删除/编辑原生群与任务条目，也不能直接创建 Bot（只能发 `createOffer` 卡片）。
- 需要 Orca 桌面端正在运行且 `orca-runtime.json` 可读；连不上时面板顶部会显示错误。
- 插件 storage 单值 ≤256KB、总量 ≤5MB；插件文件夹安装时上限 2000 个条目 / 50MB。
