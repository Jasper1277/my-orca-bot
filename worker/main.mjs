// My Orca Bot — trusted-worker.
//
// The plugin talks to the running Orca desktop app through its local runtime socket
// (newline-delimited JSON-RPC, see orca-runtime.json).  The external caller identity is
// `local-cli`, which Orca treats as the owner for `orchestration.send` (bot requests) and
// allows `bots.avatar.upload`, while native bot groups/items are owner-UI-only and stay
// read-only here.
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const ORCHESTRATION_CONTRACT_VERSION = 1
const STATE_KEY = 'helm.state.v1'
const PENDING_AVATAR_PREFIX = 'helm.avatar.pending.'
const PROTOCOL_BEGIN = '<!-- my-orca-bot:main-bot:begin -->'
const PROTOCOL_END = '<!-- my-orca-bot:main-bot:end -->'
const AGENT_LABELS = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  grok: 'Grok',
  opencode: 'OpenCode',
  omp: 'OMP',
  pi: 'Pi',
  cursor: 'Cursor',
  hermes: 'Hermes',
  copilot: 'Copilot',
  opencode2: 'OpenCode 2',
  kimi: 'Kimi',
  goose: 'Goose',
  'mimo-code': 'MiMo Code',
  'qwen-code': 'Qwen Code',
  devin: 'Devin',
  dsh: 'DSH',
  'qoder-cn': 'Qoder CN',
  gemini: 'Gemini',
  droid: 'Droid',
  cline: 'Cline',
  codebuddy: 'CodeBuddy',
}
// 主 Bot 协议正文由 protocolBlockForBot() 按当前分组动态生成（含分组名单与成员职责）。

// ---------------------------------------------------------------------------
// Orca runtime metadata + RPC client
// ---------------------------------------------------------------------------

function runtimeMetadataCandidates() {
  const list = []
  if (process.env.ORCA_USER_DATA_PATH) list.push(path.join(process.env.ORCA_USER_DATA_PATH, 'orca-runtime.json'))
  if (process.platform === 'win32') {
    if (process.env.APPDATA) list.push(path.join(process.env.APPDATA, 'orca', 'orca-runtime.json'))
    if (process.env.LOCALAPPDATA) list.push(path.join(process.env.LOCALAPPDATA, 'orca', 'orca-runtime.json'))
  } else if (process.platform === 'darwin') {
    list.push(path.join(os.homedir(), 'Library', 'Application Support', 'orca', 'orca-runtime.json'))
  } else {
    const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
    list.push(path.join(config, 'orca', 'orca-runtime.json'))
  }
  list.push(path.join(os.homedir(), '.orca', 'orca-runtime.json'))
  return [...new Set(list)]
}

async function readRuntimeMetadata() {
  const errors = []
  for (const file of runtimeMetadataCandidates()) {
    try {
      const raw = await readFile(file, 'utf8')
      const meta = JSON.parse(raw)
      if (meta && meta.authToken && Array.isArray(meta.transports)) return { ...meta, metadataFile: file }
    } catch (error) {
      if (error && error.code !== 'ENOENT') errors.push(`${file}: ${error.message}`)
    }
  }
  const suffix = errors.length ? ` (${errors.join('; ')})` : ''
  throw new Error(`找不到 Orca 运行时元数据 orca-runtime.json；请确认 Orca 桌面端正在运行${suffix}`)
}

function pickTransport(meta) {
  const transports = Array.isArray(meta.transports) ? meta.transports : []
  const pipe = transports.find((t) => t && t.kind === 'named-pipe' && t.endpoint)
  if (pipe) return { kind: 'pipe', endpoint: pipe.endpoint }
  const socket = transports.find((t) => t && (t.kind === 'unix-socket' || t.kind === 'unix') && t.endpoint)
  if (socket) return { kind: 'pipe', endpoint: socket.endpoint }
  const ws = transports.find((t) => t && t.kind === 'websocket')
  if (ws && typeof WebSocket === 'function') {
    const url = ws.url || `ws://127.0.0.1:${ws.port}${ws.path || ''}`
    return { kind: 'ws', endpoint: url }
  }
  throw new Error('Orca 运行时没有可用的本地传输端点')
}

function rpcOnce(transport, frame, id, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false
    let socket = null
    let timer = null
    const finish = (error, value) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      try {
        if (typeof socket?.close === 'function') socket.close()
        else if (typeof socket?.destroy === 'function') socket.destroy()
      } catch {}
      if (error) reject(error)
      else resolve(value)
    }
    timer = setTimeout(() => finish(new Error(`Orca RPC 超时: ${frame.method}`)), timeoutMs)
    const handleLine = (line) => {
      let message
      try {
        message = JSON.parse(line)
      } catch {
        return
      }
      if (!message || message.id !== id) return
      if (message.ok) {
        finish(null, message.result)
      } else {
        const error = new Error(message.error?.message || 'Orca RPC 调用失败')
        error.code = message.error?.code
        finish(error)
      }
    }
    const payload = JSON.stringify(frame) + '\n'

    if (transport.kind === 'ws') {
      socket = new WebSocket(transport.endpoint)
      socket.addEventListener('open', () => socket.send(payload))
      socket.addEventListener('message', (event) => {
        const text = typeof event.data === 'string' ? event.data : String(event.data)
        for (const line of text.split('\n')) if (line.trim()) handleLine(line)
      })
      socket.addEventListener('error', () => finish(new Error('无法连接 Orca 运行时 WebSocket')))
      socket.addEventListener('close', () => finish(new Error('Orca 运行时连接已关闭')))
      return
    }

    socket = net.createConnection(transport.endpoint)
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(payload))
    socket.on('data', (chunk) => {
      buffer += chunk
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        handleLine(line)
      }
    })
    socket.on('error', (error) => finish(new Error(`无法连接 Orca 运行时: ${error.message}`)))
    socket.on('close', () => {
      if (!done) finish(new Error('Orca 运行时连接已关闭'))
    })
  })
}

async function rpc(method, params = {}, options = {}) {
  const meta = await readRuntimeMetadata()
  const transport = pickTransport(meta)
  const id = `helm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const frame = {
    id,
    authToken: meta.authToken,
    method,
    params,
    orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
  }
  return rpcOnce(transport, frame, id, options.timeoutMs ?? 20000)
}

// ---------------------------------------------------------------------------
// Plugin state (plugin storage, JSON)
// ---------------------------------------------------------------------------

function emptyState() {
  return { mainBotId: '', groups: [], avatarPrefs: {}, pinnedBotIds: [], hiddenBotIds: [], unreadBotIds: [] }
}

function botIdList(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))].slice(0, 500)
}

function normalizeState(raw) {
  const state = emptyState()
  if (!raw || typeof raw !== 'object') return state
  let mainBotId = typeof raw.mainBotId === 'string' ? raw.mainBotId.trim() : ''
  if (Array.isArray(raw.groups)) {
    for (const group of raw.groups) {
      if (!group || typeof group !== 'object') continue
      const name = String(group.name ?? '').trim().slice(0, 80)
      if (!name) continue
      // 兼容旧数据：主 Bot 曾经是每个分组各自的字段，现在迁移为全局唯一主 Bot。
      if (!mainBotId && typeof group.mainBotId === 'string' && group.mainBotId) mainBotId = group.mainBotId
      const memberIds = Array.isArray(group.memberIds)
        ? [...new Set(group.memberIds.filter((id) => typeof id === 'string' && id))]
        : []
      const notes = {}
      if (group.notes && typeof group.notes === 'object') {
        for (const [botId, note] of Object.entries(group.notes)) {
          if (memberIds.includes(botId)) notes[botId] = String(note ?? '').slice(0, 500)
        }
      }
      state.groups.push({
        id: typeof group.id === 'string' && group.id ? group.id : randomUUID(),
        name,
        memberIds,
        notes,
        createdAt: Number(group.createdAt) || Date.now(),
        updatedAt: Number(group.updatedAt) || Date.now(),
      })
    }
  }
  state.mainBotId = mainBotId
  for (const group of state.groups) {
    if (!state.mainBotId) break
    delete group.notes[state.mainBotId]
    group.memberIds = group.memberIds.filter((id) => id !== state.mainBotId)
  }
  state.groups = state.groups.slice(0, 64)
  if (raw.avatarPrefs && typeof raw.avatarPrefs === 'object') {
    for (const [botId, pref] of Object.entries(raw.avatarPrefs)) {
      if (!pref || typeof pref !== 'object') continue
      const entry = {}
      if (typeof pref.shape === 'string' && pref.shape) entry.shape = pref.shape.slice(0, 40)
      if (typeof pref.color === 'string' && pref.color) entry.color = pref.color.slice(0, 40)
      if (Object.keys(entry).length) state.avatarPrefs[botId] = entry
    }
  }
  state.pinnedBotIds = botIdList(raw.pinnedBotIds)
  state.hiddenBotIds = botIdList(raw.hiddenBotIds)
  state.unreadBotIds = botIdList(raw.unreadBotIds)
  return state
}

async function loadState(orca) {
  try {
    return normalizeState(await orca.storage.get(STATE_KEY))
  } catch (error) {
    orca.log(`loadState failed: ${error.message}`)
    return emptyState()
  }
}

async function saveState(orca, state) {
  await orca.storage.set(STATE_KEY, normalizeState(state))
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function text(value, max = 4000) {
  return String(value ?? '').trim().slice(0, max)
}

function namesOf(list) {
  if (!Array.isArray(list)) return []
  return list
    .map((entry) => (typeof entry === 'string' ? entry : entry?.name || entry?.id || entry?.label || ''))
    .map((name) => String(name).trim())
    .filter(Boolean)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripProtocolBlock(source) {
  const pattern = new RegExp(`\\n*${escapeRegExp(PROTOCOL_BEGIN)}[\\s\\S]*?${escapeRegExp(PROTOCOL_END)}\\n*`, 'g')
  return source.replace(pattern, '\n')
}

function botHomeDir(bot) {
  return path.join(os.homedir(), '.orca', 'bots', String(bot.folder || ''))
}

async function protocolInstalled(bot) {
  if (!bot?.folder) return false
  try {
    const raw = await readFile(path.join(botHomeDir(bot), 'CLAUDE.md'), 'utf8')
    return raw.includes(PROTOCOL_BEGIN)
  } catch {
    return false
  }
}

async function botCapabilities(bot) {
  const [toolsResult, skillsResult] = await Promise.allSettled([
    rpc('bots.tools.list', { botId: bot.id }),
    rpc('bots.skillProjects.scan', { botId: bot.id, repoIds: [] }),
  ])
  const tools = toolsResult.status === 'fulfilled' ? toolsResult.value || {} : {}
  const ownTools = namesOf(tools.own)
  const inheritedTools = namesOf(tools.inherited)
  const skills = skillsResult.status === 'fulfilled'
    ? [...namesOf(skillsResult.value?.own?.skills), ...namesOf(skillsResult.value?.own?.agentOnly)]
    : []
  return {
    tools: {
      own: ownTools,
      inherited: inheritedTools,
      hostMcpServers: !!tools.hostMcpServers,
    },
    skills: [...new Set(skills)],
  }
}

function capabilityLine(bot) {
  const parts = []
  const tools = bot.tools || {}
  const toolNames = [...new Set([...(tools.own || []), ...(tools.inherited || [])])]
  parts.push(`工具：${toolNames.length ? toolNames.join('、') : '无'}${tools.hostMcpServers ? '（含主机 MCP）' : ''}`)
  parts.push(`技能：${(bot.skills || []).length ? bot.skills.join('、') : '无'}`)
  return parts.join('；')
}

function protocolBlockForBot(botId, state, bots, capsById) {
  if (!botId || state.mainBotId !== botId) return null
  const groups = state.groups
  const botById = new Map(bots.map((bot) => [bot.id, bot]))
  const lines = [
    '## 主 Bot 调度协议（My Orca Bot）',
    '',
    '你是所有分组的主 Bot（调度者）。用户会在聊天里直接给你派任务；收到任务后按下面的分组名单自行拆分并派给成员：',
    '',
    '- 需要拆分时，用 `orca bot item add --title "<子任务>" --description "<要求与验收标准>" --for bot:<成员名>` 把子任务派给成员；Orca 会通过 request mail 自动唤醒成员。',
    '- 只派给下面列出的成员；派发前可先 `orca bot item list` 查看已有条目，避免重复派发。',
    '- 派完后用 1-2 句向用户说明分工；成员完成后用 `orca bot item list` 查看进度并汇总回复。',
    '- 不需要拆分的小任务直接自己完成。',
  ]
  for (const group of groups) {
    lines.push('')
    const members = group.memberIds.map((id) => botById.get(id)).filter(Boolean)
    lines.push(`### 分组「${group.name}」（成员 ${members.length}）`)
    if (members.length === 0) {
      lines.push('- （暂无成员，任务由你自己完成）')
      continue
    }
    for (const member of members) {
      const note = text(group.notes[member.id], 500)
      const caps = capsById.get(member.id)
      const parts = [`- ${member.name}（bot:${member.name}）`]
      if (note) parts.push(`职责/擅长：${note}`)
      if (caps) parts.push(capabilityLine({ ...member, tools: caps.tools, skills: caps.skills }))
      else parts.push(`模型：${member.launch?.model || member.agent || '未知'}`)
      lines.push(parts.join('；'))
    }
  }
  return lines.join('\n')
}

async function syncProtocols(orca, state) {
  let listResult
  try {
    listResult = await rpc('bots.list', {})
  } catch (error) {
    return { ok: false, error: `连不上 Orca 运行时：${error.message}`, synced: [], removed: [] }
  }
  const bots = Array.isArray(listResult?.bots) ? listResult.bots : []
  const mainIds = state.mainBotId ? new Set([state.mainBotId]) : new Set()
  const capsById = new Map()
  await Promise.all(
    state.groups.flatMap((group) => group.memberIds).map(async (memberId) => {
      if (capsById.has(memberId)) return
      const member = bots.find((bot) => bot.id === memberId)
      if (!member) return
      const caps = await botCapabilities(member).catch(() => null)
      if (caps) capsById.set(memberId, caps)
    })
  )
  const synced = []
  const removed = []
  for (const bot of bots) {
    if (!bot.folder) continue
    const file = path.join(botHomeDir(bot), 'CLAUDE.md')
    const isMain = mainIds.has(bot.id)
    let current = ''
    let exists = true
    try {
      current = await readFile(file, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') {
        exists = false
      } else {
        if (isMain) synced.push({ botId: bot.id, name: bot.name, ok: false, error: `读取失败：${error.message}` })
        continue
      }
    }
    if (!isMain) {
      if (!current.includes(PROTOCOL_BEGIN)) continue
      const stripped = stripProtocolBlock(current).replace(/\n{3,}/g, '\n\n').trimEnd()
      const next = stripped ? `${stripped}\n` : ''
      try {
        await writeFile(file, next, 'utf8')
        removed.push({ botId: bot.id, name: bot.name, ok: true })
      } catch (error) {
        removed.push({ botId: bot.id, name: bot.name, ok: false, error: error.message })
      }
      continue
    }
    const blockText = protocolBlockForBot(bot.id, state, bots, capsById)
    if (!blockText) continue
    const stripped = stripProtocolBlock(current).replace(/\n{3,}/g, '\n\n').trimEnd()
    const block = `${PROTOCOL_BEGIN}\n${blockText}\n${PROTOCOL_END}\n`
    const next = stripped ? `${stripped}\n\n${block}` : block
    if (exists && next === current) {
      synced.push({ botId: bot.id, name: bot.name, ok: true, unchanged: true })
      continue
    }
    try {
      await writeFile(file, next, 'utf8')
      synced.push({ botId: bot.id, name: bot.name, ok: true, unchanged: false })
    } catch (error) {
      synced.push({ botId: bot.id, name: bot.name, ok: false, error: error.message })
    }
  }
  return { ok: true, error: null, synced, removed }
}

async function buildSnapshot(orca) {
  const state = await loadState(orca)
  const snapshot = {
    ok: true,
    error: null,
    state,
    bots: [],
    botsEnabled: true,
    nativeGroups: [],
    fetchedAt: Date.now(),
  }
  try {
    const [listResult, rosterResult, groupsResult] = await Promise.all([
      rpc('bots.list', {}),
      rpc('bots.roster', {}).catch(() => ({ bots: [] })),
      rpc('bots.groups.list', {}).catch(() => ({ groups: [] })),
    ])
    snapshot.botsEnabled = listResult?.botsEnabled !== false
    const roster = Array.isArray(rosterResult?.bots) ? rosterResult.bots : []
    const rosterById = new Map(roster.map((entry) => [entry.id, entry]))
    snapshot.nativeGroups = Array.isArray(groupsResult?.groups)
      ? groupsResult.groups.map((group) => ({
          id: group.id,
          name: group.name,
          memberCount: Array.isArray(group.members) ? group.members.length : 0,
          replyMode: group.replyMode?.kind || null,
        }))
      : []
    const rawBots = Array.isArray(listResult?.bots) ? listResult.bots : []
    snapshot.bots = rawBots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      agent: bot.agent || null,
      folder: bot.folder || null,
      avatar: bot.avatar ?? null,
      avatarColor: bot.avatarColor ?? null,
      avatarOutfit: bot.avatarOutfit ?? null,
      paused: !!bot.paused,
      model: bot.launch?.model ?? null,
      effort: bot.launch?.options?.effort ?? null,
      notifications: bot.notifications ?? null,
      specialty: rosterById.get(bot.id)?.specialty ?? '',
      chatSessionId: bot.chatSessionId ?? null,
      createdAt: bot.createdAt ?? null,
      tools: null,
      skills: null,
      chats: null,
      tree: null,
      protocolInstalled: false,
    }))
    await Promise.all(
      snapshot.bots.map(async (bot) => {
        const [caps, chatsResult, installed] = await Promise.all([
          botCapabilities(bot).catch(() => null),
          rpc('bots.chats', { botId: bot.id }).catch(() => null),
          protocolInstalled(bot),
        ])
        if (caps) {
          bot.tools = caps.tools
          bot.skills = caps.skills
        }
        bot.protocolInstalled = installed
        const chatList = Array.isArray(chatsResult?.chats) ? chatsResult.chats : []
        bot.chats = chatList.map((chat) => ({
          id: chat.id,
          title: chat.title ?? null,
          home: !!chat.home,
          closed: !!chat.closed,
          lastActivityAt: chat.lastActivityAt ?? null,
          lastAsked: chat.lastAsked ?? null,
          lastSaid: chat.lastSaid ?? null,
        }))
        const home = bot.chats.find((chat) => chat.home) || bot.chats[0]
        if (home) {
          try {
            const tree = await rpc('bots.chatTree', { botId: bot.id, chatId: home.id })
            const entries = Array.isArray(tree?.chats) ? tree.chats : []
            const entry = entries.find((item) => item.chatId === home.id) || entries[0]
            if (entry) {
              bot.tree = {
                live: entry.live ?? null,
                runningTotal: Number(entry.runningTotal) || 0,
                finishedTotal: Number(entry.finishedTotal) || 0,
                failedTotal: Number(entry.failedTotal) || 0,
                preview: entry.preview ?? null,
              }
            }
          } catch {}
        }
      })
    )
  } catch (error) {
    snapshot.ok = false
    snapshot.error = error?.message || String(error)
  }
  return snapshot
}

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

export default function activate(orca) {
  orca.log(`My Orca Bot worker started (api ${orca.api.major}.${orca.api.minor})`)

  orca.panels.handle('helm.snapshot', async () => {
    return await buildSnapshot(orca)
  })

  orca.panels.handle('helm.state.save', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const current = await loadState(orca)
    const next = normalizeState({
      mainBotId: payload.mainBotId ?? current.mainBotId,
      groups: payload.groups ?? current.groups,
      avatarPrefs: payload.avatarPrefs ?? current.avatarPrefs,
      pinnedBotIds: payload.pinnedBotIds ?? current.pinnedBotIds,
      hiddenBotIds: payload.hiddenBotIds ?? current.hiddenBotIds,
      unreadBotIds: payload.unreadBotIds ?? current.unreadBotIds,
    })
    await saveState(orca, next)
    const sync = await syncProtocols(orca, next)
    return { ok: true, state: next, sync }
  })

  orca.panels.handle('helm.avatarPrefs.save', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const current = await loadState(orca)
    const next = normalizeState({
      ...current,
      avatarPrefs: payload.avatarPrefs ?? {},
    })
    await saveState(orca, next)
    return { ok: true, state: next }
  })

  orca.panels.handle('helm.bots.update', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const botId = text(payload.botId, 200)
    if (!botId) return { ok: false, error: '缺少 botId。' }
    const raw = payload.updates && typeof payload.updates === 'object' ? payload.updates : {}
    const updates = {}
    if (typeof raw.name === 'string') {
      const name = raw.name.trim().slice(0, 64)
      if (!name) return { ok: false, error: 'Bot 名称不能为空。' }
      updates.name = name
    }
    if (typeof raw.agent === 'string' && raw.agent.trim()) updates.agent = raw.agent.trim().slice(0, 64)
    if (raw.launch && typeof raw.launch === 'object') {
      const launch = {}
      if (typeof raw.launch.model === 'string' && raw.launch.model.trim()) launch.model = raw.launch.model.trim().slice(0, 512)
      if (raw.launch.options && typeof raw.launch.options === 'object') {
        const options = {}
        for (const [key, value] of Object.entries(raw.launch.options).slice(0, 32)) {
          if (typeof value === 'string' && value && key.length <= 64) options[key] = value.slice(0, 128)
        }
        if (Object.keys(options).length) launch.options = options
      }
      updates.launch = Object.keys(launch).length ? launch : null
    }
    if (raw.notifications && typeof raw.notifications === 'object') {
      updates.notifications = {
        needsPermission: !!raw.notifications.needsPermission,
        taskComplete: !!raw.notifications.taskComplete,
        couldNotFinish: !!raw.notifications.couldNotFinish,
      }
    }
    if (raw.paused === true || raw.paused === false) updates.paused = raw.paused
    if (typeof raw.avatar === 'string') updates.avatar = raw.avatar
    if (raw.avatarColor === null || typeof raw.avatarColor === 'string') updates.avatarColor = raw.avatarColor
    if (raw.avatarOutfit === null || typeof raw.avatarOutfit === 'string') updates.avatarOutfit = raw.avatarOutfit
    if (Number.isInteger(raw.sidebarOrder) && raw.sidebarOrder >= 0) updates.sidebarOrder = raw.sidebarOrder
    if (Object.keys(updates).length === 0) return { ok: false, error: '没有可更新的字段。' }
    try {
      const result = await rpc('bots.update', { botId, updates })
      return { ok: true, bot: result?.bot ?? null }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), code: error?.code || null }
    }
  })

  orca.panels.handle('helm.bots.delete', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const botId = text(payload.botId, 200)
    if (!botId) return { ok: false, error: '缺少 botId。' }
    try {
      await rpc('bots.delete', { botId, deleteFolder: payload.deleteFolder !== false })
    } catch (error) {
      return { ok: false, error: error?.message || String(error), code: error?.code || null }
    }
    const current = await loadState(orca)
    const groups = current.groups.map((group) => {
      const notes = { ...group.notes }
      delete notes[botId]
      return {
        ...group,
        memberIds: group.memberIds.filter((id) => id !== botId),
        notes,
      }
    })
    const avatarPrefs = { ...current.avatarPrefs }
    delete avatarPrefs[botId]
    const next = normalizeState({
      mainBotId: current.mainBotId === botId ? '' : current.mainBotId,
      groups,
      avatarPrefs,
      pinnedBotIds: current.pinnedBotIds.filter((id) => id !== botId),
      hiddenBotIds: current.hiddenBotIds.filter((id) => id !== botId),
      unreadBotIds: current.unreadBotIds.filter((id) => id !== botId),
    })
    await saveState(orca, next)
    const sync = await syncProtocols(orca, next)
    return { ok: true, state: next, sync }
  })

  orca.panels.handle('helm.bots.createOffer', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const name = text(payload.name, 64)
    if (!name) return { ok: false, error: '请输入 Bot 名称。' }
    const purpose = text(payload.purpose, 240) || `My Orca Bot 创建的 Bot：${name}`
    try {
      const current = await loadState(orca)
      const listResult = await rpc('bots.list', {})
      const bots = Array.isArray(listResult?.bots) ? listResult.bots : []
      if (bots.length === 0) {
        return { ok: false, error: 'Orca 里还没有任何 Bot，无法寄出创建卡片。请先在 Orca 原生侧栏新建一个 Bot。' }
      }
      // Prefer the main bot's chat as the offer destination, else the first bot with a chat session.
      let host = current.mainBotId ? bots.find((bot) => bot.id === current.mainBotId && bot.chatSessionId) : null
      if (!host) host = bots.find((bot) => bot.chatSessionId)
      if (!host) return { ok: false, error: '找不到可用于寄出创建卡片的 Bot 聊天。' }
      const params = { callerSessionId: host.chatSessionId, name, purpose, agent: text(payload.agent, 64) || 'pi' }
      if (typeof payload.model === 'string' && payload.model.trim()) {
        const launch = { model: payload.model.trim().slice(0, 512) }
        if (typeof payload.effort === 'string' && payload.effort.trim()) launch.options = { effort: payload.effort.trim().slice(0, 64) }
        params.launch = launch
      }
      const result = await rpc('bots.createOffer', params)
      return {
        ok: true,
        offered: result?.offered !== false,
        message: result?.message || '',
        hostName: host.name,
        hostSessionId: host.chatSessionId,
      }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), code: error?.code || null }
    }
  })

  orca.panels.handle('helm.copyMarkdown', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const botId = text(payload.botId, 200)
    if (!botId) return { ok: false, error: '缺少 botId。' }
    try {
      const listResult = await rpc('bots.list', {})
      const bot = (Array.isArray(listResult?.bots) ? listResult.bots : []).find((entry) => entry.id === botId)
      if (!bot) return { ok: false, error: '找不到这个 Bot（可能已被删除）。' }
      const chatsResult = await rpc('bots.chats', { botId })
      const chats = Array.isArray(chatsResult?.chats) ? chatsResult.chats : []
      const home = chats.find((chat) => chat.home) || chats[0] || null
      const lines = [
        `# ${bot.name}`,
        '',
        `- Bot ID：${bot.id}`,
        `- Agent：${bot.agent || '未知'}`,
        `- 模型：${bot.launch?.model || '默认'}${bot.launch?.options?.effort ? `（思考强度 ${bot.launch.options.effort}）` : ''}`,
        `- Home Chat ID：${home?.id || '—'}`,
        '',
        '## 对话摘要',
        '',
        `- 最近提问：${home?.lastAsked || '—'}`,
        `- 最近回复：${home?.lastSaid || '—'}`,
        '',
        '## 聊天列表',
        '',
      ]
      if (chats.length === 0) lines.push('- （暂无聊天）')
      for (const chat of chats) {
        lines.push(`- ${chat.title || '未命名'}${chat.home ? '（Home）' : ''} · ${chat.id}`)
      }
      return { ok: true, markdown: lines.join('\n') }
    } catch (error) {
      return { ok: false, error: error?.message || String(error) }
    }
  })

  orca.panels.handle('helm.openChat', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const botId = text(payload.botId, 200)
    if (!botId) return { ok: false, error: '缺少 botId。' }
    try {
      const listResult = await rpc('bots.list', {})
      const bot = (Array.isArray(listResult?.bots) ? listResult.bots : []).find((entry) => entry.id === botId)
      if (!bot) return { ok: false, error: '找不到这个 Bot（可能已被删除）。' }
      const chatsResult = await rpc('bots.chats', { botId })
      const chats = Array.isArray(chatsResult?.chats) ? chatsResult.chats : []
      const home = chats.find((chat) => chat.home) || chats[0]
      if (!home) return { ok: false, error: `「${bot.name}」还没有聊天。` }
      const result = await rpc('bots.chats.open', { botId, chatId: home.id, focus: true })
      return { ok: true, bot: bot.name, chatId: home.id, sessionId: result?.sessionId || null }
    } catch (error) {
      return { ok: false, error: error?.message || String(error) }
    }
  })

  orca.panels.handle('helm.status', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const botIds = Array.isArray(payload.botIds) ? payload.botIds.filter((id) => typeof id === 'string') : []
    const result = {}
    await Promise.all(
      botIds.map(async (botId) => {
        try {
          const chatsResult = await rpc('bots.chats', { botId })
          const chats = (Array.isArray(chatsResult?.chats) ? chatsResult.chats : []).map((chat) => ({
            id: chat.id,
            title: chat.title ?? null,
            home: !!chat.home,
            lastActivityAt: chat.lastActivityAt ?? null,
            lastAsked: chat.lastAsked ?? null,
            lastSaid: chat.lastSaid ?? null,
          }))
          const home = chats.find((chat) => chat.home) || chats[0]
          let tree = null
          if (home) {
            try {
              const treeResult = await rpc('bots.chatTree', { botId, chatId: home.id })
              const entries = Array.isArray(treeResult?.chats) ? treeResult.chats : []
              const entry = entries.find((item) => item.chatId === home.id) || entries[0]
              if (entry) {
                tree = {
                  live: entry.live ?? null,
                  runningTotal: Number(entry.runningTotal) || 0,
                  finishedTotal: Number(entry.finishedTotal) || 0,
                  failedTotal: Number(entry.failedTotal) || 0,
                  preview: entry.preview ?? null,
                }
              }
            } catch {}
          }
          result[botId] = { ok: true, chats, tree }
        } catch (error) {
          result[botId] = { ok: false, error: error?.message || String(error), chats: [], tree: null }
        }
      })
    )
    return { ok: true, bots: result, fetchedAt: Date.now() }
  })

  orca.panels.handle('helm.avatar.apply', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const botId = text(payload.botId, 200)
    if (!botId) return { ok: false, error: '缺少 botId。' }
    const pending = await orca.storage.get(PENDING_AVATAR_PREFIX + botId)
    const png = typeof pending === 'string' ? pending : pending && typeof pending.png === 'string' ? pending.png : null
    if (!png) return { ok: false, error: '没有待应用的头像数据，请在面板里重新点击「应用头像」。' }
    if (png.length > 2_800_000) return { ok: false, error: '头像 PNG 太大，超过 Orca 的 2MB 限制。' }
    try {
      const result = await rpc('bots.avatar.upload', { botId, png })
      await orca.storage.delete(PENDING_AVATAR_PREFIX + botId)
      const bot = result?.bot
      return {
        ok: true,
        bot: bot ? { id: bot.id, name: bot.name, avatar: bot.avatar ?? null } : null,
      }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), code: error?.code || null }
    }
  })

  orca.panels.handle('helm.protocol.sync', async () => {
    const state = await loadState(orca)
    return await syncProtocols(orca, state)
  })

  orca.panels.handle('helm.agents.list', async () => {
    try {
      const [installed, choices] = await Promise.all([
        rpc('preflight.installedAgents', {}).catch(() => null),
        rpc('bots.agentChoices', {}).catch(() => null),
      ])
      const installedIds = Array.isArray(installed?.agents) ? installed.agents : []
      const choiceIds = Array.isArray(choices?.agents) ? choices.agents : []
      const disabled = new Set(Array.isArray(installed?.settings?.disabledTuiAgents) ? installed.settings.disabledTuiAgents : [])
      const ids = (installedIds.length ? installedIds : choiceIds).filter((id) => typeof id === 'string' && id && !disabled.has(id))
      const agents = [...new Set(ids)].map((id) => ({ id, label: AGENT_LABELS[id] || id }))
      const defaultAgent = choices?.defaultAgent || installed?.settings?.defaultTuiAgent || agents[0]?.id || 'pi'
      return { ok: true, agents, defaultAgent }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), agents: [], defaultAgent: null }
    }
  })

  orca.panels.handle('helm.agents.models', async (input) => {
    const payload = input && typeof input === 'object' ? input : {}
    const agent = text(payload.agent, 64)
    if (!agent) return { ok: false, error: '缺少 agent。', models: [] }
    try {
      const result = await rpc('agentSession.modelCatalog', { agent, waitForListing: true }, { timeoutMs: 45000 })
      const models = (Array.isArray(result?.models) ? result.models : []).map((model) => ({
        id: model.id,
        label: model.label || model.id,
        description: model.description || '',
        isDefault: !!model.isDefault,
        efforts: Array.isArray(model.efforts)
          ? model.efforts.map((effort) => ({ value: effort.value, label: effort.label || effort.value }))
          : [],
        defaultEffort: model.defaultEffort || null,
      }))
      return { ok: true, origin: result?.origin || null, models }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), models: [] }
    }
  })

  orca.panels.handle('helm.runtime.info', async () => {
    try {
      const meta = await readRuntimeMetadata()
      return {
        ok: true,
        runtimeId: meta.runtimeId,
        pid: meta.pid,
        metadataFile: meta.metadataFile,
        transports: (meta.transports || []).map((entry) => entry.kind),
      }
    } catch (error) {
      return { ok: false, error: error?.message || String(error) }
    }
  })
}

export function deactivate() {}
