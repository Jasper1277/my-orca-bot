import { COLORS, SHAPES, STATES, renderAvatarSvg, resolveAvatar } from './src/vendor/grok-avatar/index.mjs'

const $ = (id) => document.getElementById(id)
const DRAG_MIME = 'text/plain'
// blob 与 pebble 外形几乎一样，只保留 pebble；南瓜（pumpkin）保留（换色用 paintAvatar 覆盖引擎自带的固定橙色）
const UI_SHAPES = SHAPES.filter((shape) => shape !== 'blob')
const COLOR_HEX = Object.fromEntries(COLORS.map((color) => [color.id, color.value]))

function cleanShape(shape) {
  if (!shape) return ''
  return shape === 'blob' ? 'pebble' : shape
}

// Grok 引擎把南瓜的颜色固定为橙色（pinnedColor），这里按所选颜色重绘南瓜的 fill。
function paintAvatar(options) {
  const svg = renderAvatarSvg(options)
  const base = resolveAvatar(options.agentId)
  const shape = options.shape || base.shape
  if (shape !== 'pumpkin') return svg
  const hex = COLOR_HEX[options.color || base.color] || COLOR_HEX.orange || '#FF6700'
  return svg.replace(/#FF6700/gi, hex)
}

const app = {
  snapshot: null,
  mainBotId: '',
  groups: [],
  avatarPrefs: {},
  pinnedBotIds: [],
  hiddenBotIds: [],
  unreadBotIds: [],
  agents: [],
  defaultAgent: null,
  selectedGroupId: loadLocal('helm.selectedGroup', null),
  collapsed: new Set(loadLocal('helm.collapsed', [])),
  live: {},
  drag: null,
  statusBusy: false,
  showHidden: false,
  menu: null,
}

/* ---------- 小工具 ---------- */

function loadLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

function saveLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

function h(tag, props = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value == null) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key === 'html') node.innerHTML = value
    else if (key === 'value') node.value = value
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value)
    else node.setAttribute(key, value)
  }
  const list = Array.isArray(children) ? children : [children]
  for (const child of list) {
    if (child == null || child === false) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

let toastTimer = null
function toast(message, kind = 'info') {
  const el = $('toast')
  el.textContent = message
  el.className = `toast show ${kind}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(
    () => {
      el.className = 'toast'
    },
    kind === 'error' ? 5200 : 3400
  )
}

// Orca validates plugin.request input as strict JSON (z.json()): an own property whose value is
// `undefined` fails with "input: Invalid input". Strip those (and other non-JSON values) first.
function jsonSafe(value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return undefined
  if (value === null || typeof value !== 'object') {
    return typeof value === 'number' && !Number.isFinite(value) ? null : value
  }
  if (Array.isArray(value)) return value.map((entry) => (jsonSafe(entry) === undefined ? null : jsonSafe(entry)))
  const out = {}
  for (const [key, entry] of Object.entries(value)) {
    const clean = jsonSafe(entry)
    if (clean !== undefined) out[key] = clean
  }
  return out
}

async function request(name, input = {}) {
  try {
    return await window.orca.plugin.request(name, jsonSafe(input))
  } catch (error) {
    return { ok: false, error: error?.message || String(error) }
  }
}

/* ---------- 图标 ---------- */

const ICON_PATHS = {
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  circle: '<circle cx="12" cy="12" r="7"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  star: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6M9 16h4"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/>',
  eye: '<path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8-10-8-10-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.5 13.5 0 0 0 2 12s3 8 10 8a9.74 9.74 0 0 0 5.39-1.61M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M2 2l20 20"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  chevronRight: '<path d="M9 18l6-6-6-6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
}

function icon(name, size = 16) {
  const path = ICON_PATHS[name] || ''
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
}

/* ---------- 数据辅助 ---------- */

function bots() {
  return app.snapshot?.bots || []
}

function botById(id) {
  return bots().find((bot) => bot.id === id) || null
}

function mainBotIds() {
  return app.mainBotId ? new Set([app.mainBotId]) : new Set()
}

function selectedGroup() {
  if (app.groups.length === 0) return null
  const found = app.groups.find((group) => group.id === app.selectedGroupId)
  if (found) return found
  app.selectedGroupId = app.groups[0].id
  return app.groups[0]
}

function ensureSelection() {
  if (app.groups.length === 0) {
    app.selectedGroupId = null
    saveLocal('helm.selectedGroup', null)
    return
  }
  if (!app.groups.some((group) => group.id === app.selectedGroupId)) {
    app.selectedGroupId = app.groups[0].id
    saveLocal('helm.selectedGroup', app.selectedGroupId)
  }
}

function memberGroupOf(botId) {
  return app.groups.find((group) => group.memberIds.includes(botId)) || null
}

function isMuted(bot) {
  const n = bot?.notifications
  if (!n) return false
  return n.needsPermission === false && n.taskComplete === false && n.couldNotFinish === false
}

/* ---------- 头像 ---------- */

function avatarSvg(bot, size) {
  const prefs = app.avatarPrefs[bot.id] || {}
  const options = { agentId: bot.id, state: 'idle', size }
  const shape = cleanShape(prefs.shape)
  if (shape) options.shape = shape
  if (prefs.color) options.color = prefs.color
  return paintAvatar(options)
}

function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function avatarImg(bot, size) {
  const img = h('img', { class: 'avatar-img', alt: bot.name, width: size, height: size, draggable: 'false' })
  img.src = svgDataUrl(avatarSvg(bot, size))
  return img
}

const liveAvatars = new Map()
let avatarUid = 0
const SVG_NS = 'http://www.w3.org/2000/svg'

function disposeAvatars() {
  for (const controller of liveAvatars.values()) {
    try {
      controller.destroy()
    } catch {}
  }
  liveAvatars.clear()
}

function avatarStateFor(botId) {
  const live = app.live[botId]
  if (!live?.busy) return 'idle'
  const name = live.live
  return typeof name === 'string' && name !== 'idle' && STATES.includes(name) ? name : 'working'
}

/**
 * Grok Bot 风格动态头像：用 Grok 引擎渲染矢量小人，再用 CSS/SVG 动画叠加
 * 呼吸浮动、自动眨眼、看向指针、点击点头回弹等动态效果。
 */
function mountAvatar(host, options = {}) {
  const lookId = String(options.lookId || 'orca')
  const base = resolveAvatar(lookId)
  let shape = cleanShape(options.shape) || cleanShape(base.shape) || 'pebble'
  let color = options.color || base.color || 'blue'
  let state = STATES.includes(options.state) ? options.state : 'idle'
  const size = options.size || 144
  const followPointer = Boolean(options.followPointer)
  const pokeOnClick = options.pokeOnClick !== false
  let root = null
  let gaze = null
  let pokeTimer = null

  function paint() {
    const svg = paintAvatar({
      agentId: `shape:${shape}`,
      shape,
      color,
      state: 'idle',
      size,
      id: `av${++avatarUid}`,
    })
    host.innerHTML = svg
    root = host.firstElementChild
    if (!root) return
    root.classList.add('av-svg', `av-state-${state}`)
    root.style.setProperty('--av-blink', `${(1.8 + Math.random() * 3.4).toFixed(2)}s`)
    root.style.setProperty('--av-blink-delay', `${(Math.random() * 2.4).toFixed(2)}s`)
    try {
      const defs = root.querySelector('defs')
      const movable = [...root.children].filter((el) => el !== defs)
      if (movable.length) {
        gaze = document.createElementNS(SVG_NS, 'g')
        gaze.setAttribute('class', 'av-gaze')
        root.insertBefore(gaze, movable[0])
        movable.forEach((el) => gaze.append(el))
      }
    } catch {
      gaze = null
    }
  }

  function onPointerMove(event) {
    if (!gaze) return
    const rect = host.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dx = Math.max(-1, Math.min(1, (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)))
    const dy = Math.max(-1, Math.min(1, (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)))
    gaze.style.transform = `translate(${(dx * 5).toFixed(1)}px, ${(dy * 3.5).toFixed(1)}px)`
  }

  function onPointerLeave() {
    if (gaze) gaze.style.transform = ''
  }

  function onPoke() {
    if (!root) return
    host.classList.remove('av-poking')
    void host.offsetWidth
    host.classList.add('av-poking')
    clearTimeout(pokeTimer)
    pokeTimer = setTimeout(() => host.classList.remove('av-poking'), 700)
  }

  const controller = {
    get look() {
      return { shape, color }
    },
    get state() {
      return state
    },
    setState(next) {
      if (!STATES.includes(next) || next === state) return
      state = next
      if (!root) return
      for (const cls of [...root.classList]) {
        if (cls.startsWith('av-state-')) root.classList.remove(cls)
      }
      root.classList.add(`av-state-${state}`)
    },
    poke() {
      onPoke()
    },
    destroy() {
      clearTimeout(pokeTimer)
      if (followPointer) {
        host.removeEventListener('pointermove', onPointerMove)
        host.removeEventListener('pointerleave', onPointerLeave)
      }
      if (pokeOnClick) host.removeEventListener('click', onPoke)
      host.classList.remove('av-poking')
    },
  }

  host.classList.add('avatar-live')
  if (followPointer) {
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerleave', onPointerLeave)
  }
  if (pokeOnClick) host.addEventListener('click', onPoke)
  paint()
  return controller
}

function liveAvatar(host, bot, extra = {}) {
  const prefs = app.avatarPrefs[bot.id] || {}
  host.dataset.botId = bot.id
  try {
    const controller = mountAvatar(host, {
      lookId: bot.id,
      shape: prefs.shape,
      color: prefs.color,
      state: avatarStateFor(bot.id),
      size: extra.size || 144,
      followPointer: Boolean(extra.followPointer),
      pokeOnClick: extra.pokeOnClick !== false,
    })
    liveAvatars.set(host, controller)
    return controller
  } catch {
    host.replaceChildren(avatarImg(bot, extra.fallbackSize || 72))
    return null
  }
}

function updateAvatarStates() {
  for (const [host, controller] of liveAvatars) {
    const id = host.dataset.botId
    if (!id) continue
    const state = avatarStateFor(id)
    if (controller.state !== state) controller.setState(state)
  }
}

function drawStar(ctx, cx, cy, outer, inner) {
  ctx.save()
  ctx.beginPath()
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    const x = cx + radius * Math.cos(angle)
    const y = cy + radius * Math.sin(angle)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fillStyle = '#f5b301'
  ctx.fill()
  ctx.lineWidth = Math.max(4, Math.round(outer * 0.14))
  ctx.strokeStyle = '#ffffff'
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function loadImageDataUrl(url) {
  const img = new Image()
  img.src = url
  return new Promise((resolve, reject) => {
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('头像渲染失败'))
  })
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function drawPng(img, withStar) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 canvas')
  ctx.drawImage(img, 0, 0, 512, 512)
  if (withStar) drawStar(ctx, 512 - 82, 82, 60, 27)
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('PNG 编码失败'))), 'image/png')
  })
  return blobToBase64(blob)
}

async function renderAvatarPng(agentId, shape, color, withStar) {
  const svg = paintAvatar({ agentId, shape: cleanShape(shape) || undefined, color, state: 'idle', size: 512 })
  const img = await loadImageDataUrl(svgDataUrl(svg))
  return drawPng(img, withStar)
}

async function restyleCustomPng(dataUrl, withStar) {
  const img = await loadImageDataUrl(dataUrl)
  return drawPng(img, withStar)
}

async function fileToAvatarPng(file) {
  if (!file.type || !file.type.startsWith('image/')) throw new Error('请选择图片文件。')
  if (file.size > 12 * 1024 * 1024) throw new Error('图片太大了（最多 12 MB）。')
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
  const img = await loadImageDataUrl(dataUrl)
  const w = img.naturalWidth || img.width
  const hgt = img.naturalHeight || img.height
  const side = Math.min(w, hgt)
  if (!side) throw new Error('图片无法解析。')
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 canvas')
  ctx.drawImage(img, (w - side) / 2, (hgt - side) / 2, side, side, 0, 0, 512, 512)
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('PNG 编码失败'))), 'image/png')
  })
  const base64 = await blobToBase64(blob)
  return { base64, dataUrl: `data:image/png;base64,${base64}` }
}

/* ---------- 状态 / 保存 ---------- */

function applyState(state) {
  if (!state) return
  if (typeof state.mainBotId === 'string') app.mainBotId = state.mainBotId
  if (Array.isArray(state.groups)) app.groups = state.groups
  if (state.avatarPrefs && typeof state.avatarPrefs === 'object') app.avatarPrefs = state.avatarPrefs
  if (Array.isArray(state.pinnedBotIds)) app.pinnedBotIds = state.pinnedBotIds
  if (Array.isArray(state.hiddenBotIds)) app.hiddenBotIds = state.hiddenBotIds
  if (Array.isArray(state.unreadBotIds)) app.unreadBotIds = state.unreadBotIds
}

function applySync(sync) {
  const list = bots()
  for (const item of sync.synced || []) {
    const bot = list.find((entry) => entry.id === item.botId)
    if (bot && item.ok) bot.protocolInstalled = true
  }
  for (const item of sync.removed || []) {
    const bot = list.find((entry) => entry.id === item.botId)
    if (bot && item.ok) bot.protocolInstalled = false
  }
}

function handleSync(sync) {
  if (!sync) return
  if (sync.ok === false) {
    toast(sync.error || '协议同步失败', 'error')
    return
  }
  applySync(sync)
  const failed = [...(sync.synced || []), ...(sync.removed || [])].filter((item) => !item.ok)
  if (failed.length > 0) toast(`协议写入失败：${failed[0].name}（${failed[0].error || '未知错误'}）`, 'error')
}

let saveSeq = 0
let saveChain = Promise.resolve(true)

function persist() {
  const seq = ++saveSeq
  const payload = {
    mainBotId: app.mainBotId,
    groups: app.groups,
    avatarPrefs: app.avatarPrefs,
    pinnedBotIds: app.pinnedBotIds,
    hiddenBotIds: app.hiddenBotIds,
    unreadBotIds: app.unreadBotIds,
  }
  const run = async () => {
    const result = await request('helm.state.save', payload)
    if (seq !== saveSeq) return result?.ok === true
    if (!result?.ok) {
      toast(result?.error || '保存失败', 'error')
      render()
      return false
    }
    applyState(result.state)
    handleSync(result.sync)
    ensureSelection()
    render()
    return true
  }
  saveChain = saveChain.then(run, run)
  return saveChain
}

async function refresh() {
  const snapshot = await request('helm.snapshot', {})
  app.snapshot = snapshot
  if (snapshot?.state) applyState(snapshot.state)
  const agentsRes = await request('helm.agents.list', {})
  if (agentsRes?.ok) {
    app.agents = Array.isArray(agentsRes.agents) ? agentsRes.agents : []
    app.defaultAgent = agentsRes.defaultAgent || null
  }
  ensureSelection()
  render()
  pollStatus()
  applyPendingLooks()
}

/* ---------- 分组 / Bot 操作 ---------- */

function updateGroup(id, mutate) {
  const now = Date.now()
  app.groups = app.groups.map((group) =>
    group.id === id
      ? mutate({
          ...group,
          memberIds: [...group.memberIds],
          notes: { ...group.notes },
          updatedAt: now,
        })
      : group
  )
  return persist()
}

function addMember(groupId, botId) {
  const group = app.groups.find((entry) => entry.id === groupId)
  if (!group) return
  if (app.mainBotId === botId) {
    toast('它是主 Bot，不属于分组；先取消主 Bot 再移入分组', 'info')
    return
  }
  if (group.memberIds.includes(botId)) return
  updateGroup(groupId, (draft) => ({ ...draft, memberIds: [...draft.memberIds, botId] }))
}

function removeMember(groupId, botId) {
  updateGroup(groupId, (draft) => {
    const notes = { ...draft.notes }
    delete notes[botId]
    return { ...draft, memberIds: draft.memberIds.filter((id) => id !== botId), notes }
  })
}

function setMainBot(botId) {
  if (!botId || app.mainBotId === botId) return
  const bot = botById(botId)
  const now = Date.now()
  app.mainBotId = botId
  app.groups = app.groups.map((group) => {
    if (!group.memberIds.includes(botId)) return group
    const notes = { ...group.notes }
    delete notes[botId]
    return { ...group, memberIds: group.memberIds.filter((id) => id !== botId), notes, updatedAt: now }
  })
  persist()
  toast(`已把「${bot?.name || '这个 Bot'}」设为所有分组的主 Bot`, 'ok')
}

function clearMainBot() {
  if (!app.mainBotId) return
  const bot = botById(app.mainBotId)
  app.mainBotId = ''
  persist()
  toast(bot ? `已取消「${bot.name}」的主 Bot` : '已取消主 Bot', 'ok')
}

function moveMember(fromGroupId, toGroupId, botId) {
  if (fromGroupId === toGroupId) return
  const target = app.groups.find((group) => group.id === toGroupId)
  if (!target) return
  if (app.mainBotId === botId) return
  const now = Date.now()
  app.groups = app.groups.map((group) => {
    if (group.id === fromGroupId) {
      const notes = { ...group.notes }
      delete notes[botId]
      return { ...group, memberIds: group.memberIds.filter((id) => id !== botId), notes, updatedAt: now }
    }
    if (group.id === toGroupId) {
      return {
        ...group,
        memberIds: group.memberIds.includes(botId) ? group.memberIds : [...group.memberIds, botId],
        updatedAt: now,
      }
    }
    return group
  })
  persist()
}

function dropBotIntoGroup(payload, groupId) {
  if (!payload?.botId) return
  const group = app.groups.find((entry) => entry.id === groupId)
  if (!group) return
  if (app.mainBotId === payload.botId) {
    toast('它是主 Bot，不属于分组；先取消主 Bot 再移入分组', 'info')
    return
  }
  if (group.memberIds.includes(payload.botId)) return
  if (payload.fromGroupId && payload.fromGroupId !== groupId) moveMember(payload.fromGroupId, groupId, payload.botId)
  else addMember(groupId, payload.botId)
}

function removeBotFromGroups(botId) {
  const now = Date.now()
  app.groups = app.groups.map((group) => {
    const notes = { ...group.notes }
    delete notes[botId]
    if (group.memberIds.includes(botId)) {
      return { ...group, memberIds: group.memberIds.filter((id) => id !== botId), notes, updatedAt: now }
    }
    return group
  })
  persist()
}

function moveBotToGroup(botId, groupId) {
  const target = app.groups.find((group) => group.id === groupId)
  if (!target) return
  if (app.mainBotId === botId) {
    toast('它是主 Bot，不属于分组；先取消主 Bot 再移入分组', 'info')
    return
  }
  const touchesOther = app.groups.some((group) => group.id !== groupId && group.memberIds.includes(botId))
  if (target.memberIds.includes(botId) && !touchesOther) return
  const now = Date.now()
  app.groups = app.groups.map((group) => {
    if (group.id === groupId) {
      return {
        ...group,
        memberIds: group.memberIds.includes(botId) ? group.memberIds : [...group.memberIds, botId],
        updatedAt: now,
      }
    }
    if (group.memberIds.includes(botId)) {
      const notes = { ...group.notes }
      delete notes[botId]
      return { ...group, memberIds: group.memberIds.filter((id) => id !== botId), notes, updatedAt: now }
    }
    return group
  })
  persist()
}

function toggleMainBotForBot(bot) {
  if (app.mainBotId === bot.id) {
    clearMainBot()
    return
  }
  setMainBot(bot.id)
}

function toggleList(key, botId) {
  const list = app[key]
  app[key] = list.includes(botId) ? list.filter((id) => id !== botId) : [...list, botId]
  persist()
}

function markRead(botId) {
  if (!app.unreadBotIds.includes(botId)) return
  app.unreadBotIds = app.unreadBotIds.filter((id) => id !== botId)
  persist()
}

/* ---------- 拖拽 ---------- */

function setDrag(event, payload) {
  app.drag = payload
  try {
    event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload))
    event.dataTransfer.effectAllowed = 'move'
  } catch {}
}

function readDrag(event) {
  if (app.drag) return app.drag
  try {
    const raw = event.dataTransfer?.getData(DRAG_MIME)
    if (raw) return JSON.parse(raw)
  } catch {}
  return null
}

function dropZone(node, handlers) {
  node.addEventListener('dragover', (event) => {
    if (!app.drag) return
    if (handlers.accepts && !handlers.accepts(app.drag)) return
    event.preventDefault()
    try {
      event.dataTransfer.dropEffect = 'move'
    } catch {}
    node.classList.add('drag-over')
  })
  node.addEventListener('dragleave', (event) => {
    if (node.contains(event.relatedTarget)) return
    node.classList.remove('drag-over')
  })
  node.addEventListener('drop', (event) => {
    event.preventDefault()
    event.stopPropagation()
    node.classList.remove('drag-over')
    const payload = readDrag(event)
    app.drag = null
    if (payload) handlers.onDrop(payload, event)
  })
}

/* ---------- 打开聊天 ---------- */

async function openChat(botId) {
  const result = await request('helm.openChat', { botId })
  if (!result?.ok) toast(result?.error || '打开聊天失败', 'error')
}

/* ---------- 渲染首页 ---------- */

function botRow(bot, opts = {}) {
  const { fromGroupId = null, dim = false } = opts
  const row = h('button', {
    class: 'member-row' + (dim ? ' dim' : ''),
    type: 'button',
    draggable: 'true',
    title: `和 ${bot.name} 聊天（右键更多）`,
    dataset: { botId: bot.id },
  })
  const avatar = h('span', { class: 'member-avatar' })
  const avatarHost = h('span', { class: 'avatar-img avatar-live' })
  avatar.append(avatarHost)
  row.append(avatar)
  liveAvatar(avatarHost, bot)
  row.append(h('span', { class: 'member-name', text: bot.name }))
  if (bot.paused) row.append(h('span', { class: 'row-tag', text: '已暂停' }))
  const dots = h('span', { class: 'row-dots' })
  if (app.unreadBotIds.includes(bot.id)) dots.append(h('span', { class: 'unread-dot', title: '未读' }))
  dots.append(h('span', { class: 'activity-dot', dataset: { botId: bot.id } }))
  row.append(dots)
  row.addEventListener('click', () => {
    markRead(bot.id)
    openChat(bot.id)
  })
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    event.stopPropagation()
    openBotMenu(bot, event.clientX, event.clientY)
  })
  row.addEventListener('dragstart', (event) => {
    setDrag(event, { botId: bot.id, ...(fromGroupId ? { fromGroupId } : {}) })
    row.classList.add('dragging')
  })
  row.addEventListener('dragend', () => {
    app.drag = null
    row.classList.remove('dragging')
  })
  return row
}

function groupEl(group) {
  const collapsed = app.collapsed.has(group.id)
  const selected = group.id === app.selectedGroupId
  const wrap = h('div', {
    class: 'group' + (collapsed ? ' collapsed' : '') + (selected ? ' selected' : ''),
    dataset: { groupId: group.id },
  })
  const members = (group.memberIds || []).map(botById)
  const visibleCount = members.filter((bot) => bot && (!app.hiddenBotIds.includes(bot.id) || app.showHidden)).length

  const head = h('button', { class: 'group-head', type: 'button', title: '点击折叠/展开 · 右键更多' })
  head.append(h('span', { class: 'chevron' + (collapsed ? ' collapsed' : ''), html: icon('chevronDown', 14) }))
  head.append(h('span', { class: 'group-name', text: group.name }))
  head.append(h('span', { class: 'group-count', text: String(visibleCount) }))
  head.addEventListener('click', () => {
    app.selectedGroupId = group.id
    saveLocal('helm.selectedGroup', group.id)
    if (app.collapsed.has(group.id)) app.collapsed.delete(group.id)
    else app.collapsed.add(group.id)
    saveLocal('helm.collapsed', [...app.collapsed])
    render()
  })
  head.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    event.stopPropagation()
    app.selectedGroupId = group.id
    saveLocal('helm.selectedGroup', group.id)
    render()
    openGroupMenu(group, event.clientX, event.clientY)
  })
  dropZone(head, { onDrop: (payload) => dropBotIntoGroup(payload, group.id) })
  wrap.append(head)

  if (!collapsed) {
    const membersHost = h('div', { class: 'group-members' })
    dropZone(membersHost, { onDrop: (payload) => dropBotIntoGroup(payload, group.id) })
    for (const bot of members) {
      if (!bot) continue
      if (app.hiddenBotIds.includes(bot.id) && !app.showHidden) continue
      membersHost.append(botRow(bot, { fromGroupId: group.id }))
    }
    wrap.append(membersHost)
  }
  return wrap
}

function sectionEl(title, count, botsList) {
  const section = h('div', { class: 'group ungrouped' })
  const head = h('div', { class: 'group-head static', title: '把 Bot 拖到这里可以移出分组' })
  head.append(h('span', { class: 'group-name', text: title }))
  head.append(h('span', { class: 'group-count', text: String(count) }))
  dropZone(head, { onDrop: (payload) => removeBotFromGroups(payload.botId) })
  section.append(head)
  const host = h('div', { class: 'group-members' })
  for (const bot of botsList) {
    host.append(botRow(bot, { fromGroupId: memberGroupOf(bot.id)?.id || null, dim: title === '已隐藏' }))
  }
  section.append(host)
  return section
}

function renderHome() {
  const snap = app.snapshot
  const statusEl = $('status-line')
  if (!snap) {
    statusEl.textContent = '正在连接 Orca…'
    statusEl.classList.remove('error')
  } else if (snap.ok) {
    statusEl.textContent = `已连接 Orca · ${bots().length} 个 Bot · ${app.groups.length} 个分组`
    statusEl.classList.remove('error')
  } else {
    statusEl.textContent = `未连接：${snap.error || '未知错误'}`
    statusEl.classList.add('error')
  }

  const group = selectedGroup()
  const mainBot = app.mainBotId ? botById(app.mainBotId) : null
  const mainZone = $('main-zone')
  const card = $('main-card')
  if (mainBot) {
    mainZone.hidden = false
    const avatarHost = $('main-avatar')
    avatarHost.replaceChildren()
    const mainLive = h('span', { class: 'avatar-img avatar-live' })
    avatarHost.append(mainLive)
    liveAvatar(mainLive, mainBot, { size: 220, followPointer: true, pokeOnClick: true, fallbackSize: 208 })
    $('main-star').hidden = false
    $('main-name').textContent = mainBot.name
    card.dataset.botId = mainBot.id
    card.title = `和主 Bot「${mainBot.name}」聊天（右键更多）`
  } else {
    mainZone.hidden = true
    delete card.dataset.botId
  }

  const pinnedHost = $('pinned-list')
  pinnedHost.replaceChildren()
  const isVisible = (bot) => !app.hiddenBotIds.includes(bot.id) || app.showHidden
  for (const bot of app.pinnedBotIds.map(botById)) {
    if (!bot || !isVisible(bot)) continue
    pinnedHost.append(botRow(bot, { fromGroupId: memberGroupOf(bot.id)?.id || null }))
  }

  const host = $('groups-list')
  host.replaceChildren()
  const assigned = new Set()
  if (app.mainBotId) assigned.add(app.mainBotId)
  for (const entry of app.groups) {
    for (const id of entry.memberIds || []) assigned.add(id)
    host.append(groupEl(entry))
  }
  const ungrouped = bots().filter((bot) => !assigned.has(bot.id) && !app.hiddenBotIds.includes(bot.id))
  if (ungrouped.length > 0) host.append(sectionEl('未分组', ungrouped.length, ungrouped))
  if (app.showHidden) {
    const hidden = bots().filter((bot) => app.hiddenBotIds.includes(bot.id))
    if (hidden.length > 0) host.append(sectionEl('已隐藏', hidden.length, hidden))
  }
  updateActivityDots()
}

function render() {
  disposeAvatars()
  renderHome()
}

/* ---------- 右键菜单 ---------- */

function closeMenu() {
  app.menu = null
  const root = $('menu-root')
  if (root) root.replaceChildren()
}

function buildMenu(items, isSub = false) {
  const menu = h('div', { class: 'ctx-menu' + (isSub ? ' sub' : ''), role: 'menu' })
  const root = $('menu-root')
  for (const item of items) {
    if (!item) continue
    if (item.sep) {
      menu.append(h('div', { class: 'ctx-sep' }))
      continue
    }
    const btn = h('button', { class: 'ctx-item' + (item.danger ? ' danger' : ''), type: 'button', role: 'menuitem' })
    if (item.disabled) btn.disabled = true
    if (item.icon) btn.append(h('span', { class: 'ctx-icon', html: item.icon }))
    btn.append(h('span', { class: 'ctx-label', text: item.label }))
    if (item.check) btn.append(h('span', { class: 'ctx-check', html: icon('check', 14) }))
    if (item.submenu) {
      btn.append(h('span', { class: 'ctx-arrow', html: icon('chevronRight', 14) }))
      let subEl = null
      let closeTimer = null
      const closeSub = () => {
        if (subEl) {
          subEl.remove()
          subEl = null
        }
      }
      const openSub = () => {
        clearTimeout(closeTimer)
        if (subEl) return
        for (const stale of root.querySelectorAll('.ctx-menu.sub')) stale.remove()
        subEl = buildMenu(item.submenu, true)
        subEl.style.visibility = 'hidden'
        root.append(subEl)
        const btnRect = btn.getBoundingClientRect()
        const subRect = subEl.getBoundingClientRect()
        const mainRect = menu.getBoundingClientRect()
        let left = mainRect.right + 2
        if (left + subRect.width > window.innerWidth - 4) left = Math.max(4, mainRect.left - subRect.width - 2)
        let top = btnRect.top - 4
        top = Math.min(top, window.innerHeight - subRect.height - 4)
        top = Math.max(4, top)
        subEl.style.left = `${left}px`
        subEl.style.top = `${top}px`
        subEl.style.visibility = ''
        subEl.addEventListener('mouseenter', () => clearTimeout(closeTimer))
        subEl.addEventListener('mouseleave', () => {
          closeTimer = setTimeout(closeSub, 160)
        })
      }
      btn.addEventListener('mouseenter', () => {
        clearTimeout(closeTimer)
        openSub()
      })
      btn.addEventListener('mouseleave', () => {
        closeTimer = setTimeout(closeSub, 160)
      })
      btn.addEventListener('click', (event) => {
        event.stopPropagation()
        openSub()
      })
      btn.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowRight' || event.key === 'Enter') {
          event.preventDefault()
          openSub()
        }
      })
    } else {
      btn.addEventListener('click', (event) => {
        event.stopPropagation()
        closeMenu()
        item.action?.()
      })
    }
    menu.append(btn)
  }
  return menu
}

function openContextMenu(items, x, y) {
  closeMenu()
  const root = $('menu-root')
  const menu = buildMenu(items)
  menu.style.visibility = 'hidden'
  root.append(menu)
  const rect = menu.getBoundingClientRect()
  const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4))
  const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4))
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`
  menu.style.visibility = ''
  app.menu = { menu, items }
}

function openBotMenu(bot, x, y) {
  const pinned = app.pinnedBotIds.includes(bot.id)
  const unread = app.unreadBotIds.includes(bot.id)
  const hidden = app.hiddenBotIds.includes(bot.id)
  const muted = isMuted(bot)

  const isMain = app.mainBotId === bot.id
  const moveItems = app.groups.map((group) => ({
    label: group.name,
    check: group.memberIds.includes(bot.id),
    disabled: isMain,
    action: () => moveBotToGroup(bot.id, group.id),
  }))
  const inAnyGroup = app.groups.some((group) => group.memberIds.includes(bot.id))
  moveItems.unshift({
    label: '未分组',
    check: !inAnyGroup && !isMain,
    disabled: !inAnyGroup || isMain,
    action: () => removeBotFromGroups(bot.id),
  })
  moveItems.push({ sep: true })
  moveItems.push({ label: '新建分组…', icon: icon('plus'), action: () => openGroupDialog({ withBotId: bot.id }) })

  const items = [
    {
      label: pinned ? '取消置顶' : '置顶',
      icon: icon('pin'),
      action: () => toggleList('pinnedBotIds', bot.id),
    },
    { label: '移至分组', icon: icon('folder'), submenu: moveItems },
    {
      label: unread ? '标为已读' : '标为未读',
      icon: icon('circle'),
      action: () => toggleList('unreadBotIds', bot.id),
    },
    {
      label: muted ? '取消静音' : '静音通知',
      icon: icon('bell'),
      action: () => toggleMute(bot),
    },
    { sep: true },
    { label: '重命名 Bot', icon: icon('pencil'), action: () => openRenameBotDialog(bot) },
    { label: '编辑 Bot', icon: icon('sliders'), action: () => openBotDialog({ mode: 'edit', bot }) },
    {
      label: '复制一份',
      icon: icon('copy'),
      action: () => {
        const pref = app.avatarPrefs[bot.id] || {}
        openBotDialog({
          mode: 'new',
          clone: true,
          preset: {
            name: `${bot.name} 副本`.slice(0, 64),
            shape: pref.shape,
            color: pref.color,
            agent: bot.agent || undefined,
            model: bot.model || undefined,
            effort: bot.effort || undefined,
            note: '',
          },
        })
      },
    },
    {
      label: isMain ? '取消主 Bot' : '设为主 Bot',
      icon: icon('star'),
      action: () => toggleMainBotForBot(bot),
    },
    { sep: true },
    { label: '把对话复制为 Markdown', icon: icon('clipboard'), action: () => copyMarkdown(bot) },
    { label: '复制对话 ID', icon: icon('hash'), action: () => copyChatId(bot) },
    { sep: true },
    hidden
      ? { label: '从侧栏显示', icon: icon('eye'), action: () => toggleList('hiddenBotIds', bot.id) }
      : { label: '从侧栏隐藏', icon: icon('eyeOff'), action: () => toggleList('hiddenBotIds', bot.id) },
    { label: '删除', icon: icon('trash'), danger: true, action: () => confirmDeleteBot(bot) },
  ]
  openContextMenu(items, x, y)
}

function openGroupMenu(group, x, y) {
  const items = [
    { label: '重命名分组', icon: icon('pencil'), action: () => openGroupDialog({ group }) },
    { label: '新建 Bot', icon: icon('plus'), action: () => openBotDialog({ mode: 'new', targetGroupId: group.id }) },
    { sep: true },
    { label: '删除分组', icon: icon('trash'), danger: true, action: () => confirmDeleteGroup(group) },
  ]
  openContextMenu(items, x, y)
}

function confirmDeleteGroup(group) {
  const count = Array.isArray(group.memberIds) ? group.memberIds.length : 0
  mountModal({
    title: '删除分组「' + group.name + '」？',
    small: true,
    build(body) {
      body.append(
        h('p', {
          class: 'modal-text',
          text: count > 0
            ? '分组里的 ' + count + ' 个 Bot 会回到「未分组」，Bot 本身、主 Bot 和职责备注的其它分组归属不受影响。'
            : '这个分组里还没有 Bot。',
        })
      )
    },
    actions: [
      { label: '取消', onClick: (ui) => ui.close() },
      {
        label: '删除',
        class: 'danger solid',
        onClick: (ui) => {
          app.groups = app.groups.filter((entry) => entry.id !== group.id)
          ui.close()
          ensureSelection()
          persist()
          render()
          toast('已删除分组「' + group.name + '」', 'ok')
        },
      },
    ],
  })
}

function openAddMenu(x, y) {
  const items = [
    { label: '新建 Bot', icon: icon('plus'), action: () => openBotDialog({ mode: 'new' }) },
    { label: '新建分组', icon: icon('users'), action: () => openGroupDialog() },
  ]
  if (app.hiddenBotIds.length > 0) {
    items.push({ sep: true })
    items.push({
      label: app.showHidden ? `收起已隐藏的 Bot（${app.hiddenBotIds.length}）` : `显示已隐藏的 Bot（${app.hiddenBotIds.length}）`,
      icon: icon('eye'),
      check: app.showHidden,
      action: () => {
        app.showHidden = !app.showHidden
        render()
      },
    })
  }
  openContextMenu(items, x, y)
}

/* ---------- Bot 操作 ---------- */

async function toggleMute(bot) {
  const muted = isMuted(bot)
  const notifications = muted
    ? { needsPermission: true, taskComplete: true, couldNotFinish: true }
    : { needsPermission: false, taskComplete: false, couldNotFinish: false }
  const res = await request('helm.bots.update', { botId: bot.id, updates: { notifications } })
  if (!res?.ok) {
    toast(res?.error || '操作失败', 'error')
    return
  }
  toast(muted ? `已取消静音「${bot.name}」` : `已静音「${bot.name}」`, 'ok')
  await refresh()
}

async function copyText(value) {
  const text = String(value ?? '')
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-1000px'
    ta.style.opacity = '0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

async function copyMarkdown(bot) {
  const res = await request('helm.copyMarkdown', { botId: bot.id })
  if (!res?.ok) {
    toast(res?.error || '读取对话失败', 'error')
    return
  }
  const ok = await copyText(res.markdown)
  toast(ok ? '已把对话复制为 Markdown' : '复制失败，请再试一次', ok ? 'ok' : 'error')
}

async function copyChatId(bot) {
  const chats = Array.isArray(bot.chats) ? bot.chats : []
  const chat = chats.find((entry) => entry.home) || chats[0]
  if (!chat) {
    toast('这个 Bot 还没有聊天记录', 'error')
    return
  }
  const ok = await copyText(chat.id)
  toast(ok ? '已复制对话 ID' : '复制失败，请再试一次', ok ? 'ok' : 'error')
}

/* ---------- 弹窗框架 ---------- */

const modalStack = []

function mountModal(options) {
  const root = $('dialog-root')
  const backdrop = h('div', { class: 'modal-backdrop' })
  const modal = h('div', { class: 'modal' + (options.small ? ' small' : ''), role: 'dialog', 'aria-modal': 'true' })
  if (options.title) modal.append(h('h2', { class: 'modal-title', text: options.title }))
  const body = h('div', { class: 'modal-body' })
  modal.append(body)
  const errEl = h('div', { class: 'dialog-error', hidden: '' })
  const infoEl = h('div', { class: 'dialog-info', hidden: '' })
  modal.append(errEl, infoEl)
  const foot = h('div', { class: 'dialog-actions' })
  modal.append(foot)
  backdrop.append(modal)
  root.append(backdrop)

  let busy = false
  const entry = { busy: () => busy, close: () => close() }
  const close = () => {
    const index = modalStack.indexOf(entry)
    if (index >= 0) modalStack.splice(index, 1)
    try {
      options.onClose?.()
    } catch {}
    backdrop.remove()
  }
  const helper = {
    body,
    foot,
    close,
    setError(message) {
      errEl.textContent = message || ''
      errEl.hidden = !message
    },
    setInfo(message) {
      infoEl.textContent = message || ''
      infoEl.hidden = !message
    },
    setBusy(value) {
      busy = !!value
      modal.classList.toggle('is-busy', busy)
      for (const button of foot.querySelectorAll('button')) button.disabled = busy
    },
  }
  modalStack.push(entry)
  if (options.build) options.build(body, helper)
  for (const action of options.actions || []) {
    const button = h('button', {
      class: 'btn small' + (action.primary ? ' primary' : '') + (action.class ? ` ${action.class}` : ''),
      type: 'button',
      text: action.label,
    })
    button.addEventListener('click', () => {
      if (!busy) action.onClick?.(helper, button)
    })
    foot.append(button)
  }
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop && !busy) close()
  })
  return helper
}

function field(label, node) {
  const wrap = h('div', { class: 'field' })
  wrap.append(h('div', { class: 'cap', text: label }), node)
  return wrap
}

function picButton(iconName, label, onClick) {
  const button = h('button', { class: 'pic-btn', type: 'button' })
  button.append(h('span', { class: 'ctx-icon', html: icon(iconName, 14) }), label)
  button.addEventListener('click', onClick)
  return button
}

/* ---------- 分组弹窗 ---------- */

function openGroupDialog({ group = null, withBotId = null } = {}) {
  const editing = !!group
  let inputRef = null
  const helper = mountModal({
    title: editing ? '重命名分组' : '新建分组',
    small: true,
    build(body, ui) {
      inputRef = h('input', { type: 'text', maxlength: '80', placeholder: '分组名称', value: editing ? group.name : '' })
      inputRef.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          helper.foot.querySelector('.btn.primary')?.click()
        }
      })
      body.append(field('分组名称', inputRef))
    },
    actions: [
      { label: '取消', onClick: (ui) => ui.close() },
      {
        label: editing ? '保存' : '创建',
        primary: true,
        onClick: (ui) => {
          const name = (inputRef?.value || '').trim()
          if (!name) {
            ui.setError('请输入分组名称。')
            inputRef?.focus()
            return
          }
          const now = Date.now()
          if (editing) {
            if (name === group.name) {
              ui.close()
              return
            }
            app.groups = app.groups.map((entry) => (entry.id === group.id ? { ...entry, name, updatedAt: now } : entry))
            ui.close()
            persist()
            toast(`已重命名为「${name}」`, 'ok')
            return
          }
          if (withBotId) {
            app.groups = app.groups.map((entry) => {
              if (!entry.memberIds.includes(withBotId)) return entry
              const notes = { ...entry.notes }
              delete notes[withBotId]
              return { ...entry, memberIds: entry.memberIds.filter((id) => id !== withBotId), notes, updatedAt: now }
            })
          }
          const created = {
            id: crypto.randomUUID(),
            name,
            memberIds: withBotId ? [withBotId] : [],
            notes: {},
            createdAt: now,
            updatedAt: now,
          }
          app.groups = [...app.groups, created]
          app.selectedGroupId = created.id
          saveLocal('helm.selectedGroup', created.id)
          app.collapsed.delete(created.id)
          saveLocal('helm.collapsed', [...app.collapsed])
          ui.close()
          persist()
          toast(`已新建分组「${name}」`, 'ok')
        },
      },
    ],
  })
  setTimeout(() => {
    inputRef?.focus()
    inputRef?.select()
  }, 30)
  return helper
}

/* ---------- 重命名 Bot 弹窗 ---------- */

function openRenameBotDialog(bot) {
  let inputRef = null
  let saveFn = null
  mountModal({
    title: '重命名 Bot',
    small: true,
    build(body, ui) {
      inputRef = h('input', { type: 'text', class: 'name-input', maxlength: '64', placeholder: 'Bot 名称', value: bot.name })
      inputRef.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          saveFn?.()
        }
      })
      body.append(field('Bot 名称', inputRef))
      saveFn = async (helper, button) => {
        const name = (inputRef.value || '').trim()
        if (!name) {
          ui.setError('请输入 Bot 名称。')
          inputRef.focus()
          return
        }
        if ([...name].length > 64) {
          ui.setError('名称最多 64 个字符。')
          return
        }
        if (name === bot.name) {
          ui.close()
          return
        }
        ui.setError('')
        ui.setBusy(true)
        const res = await request('helm.bots.update', { botId: bot.id, updates: { name } })
        if (!res?.ok) {
          ui.setBusy(false)
          ui.setError(res?.error || '重命名失败')
          return
        }
        ui.close()
        toast(`已重命名为「${name}」`, 'ok')
        await refresh()
      }
    },
    actions: [
      { label: '取消', onClick: (ui) => ui.close() },
      { label: '保存', primary: true, onClick: (ui, button) => saveFn?.(ui, button) },
    ],
  })
  setTimeout(() => {
    inputRef?.focus()
    inputRef?.select()
  }, 30)
}

/* ---------- 删除 Bot 确认 ---------- */

function confirmDeleteBot(bot) {
  mountModal({
    title: `删除 Bot「${bot.name}」？`,
    small: true,
    build(body) {
      body.append(
        h('p', {
          class: 'modal-text',
          text: '这会从 Orca 中删除该 Bot，连同它的主页文件夹（SOUL.md、记忆等）和聊天记录，无法恢复。它也会同时从所有分组中移除。',
        })
      )
    },
    actions: [
      { label: '取消', onClick: (ui) => ui.close() },
      {
        label: '删除',
        class: 'danger solid',
        onClick: async (ui) => {
          ui.setBusy(true)
          const res = await request('helm.bots.delete', { botId: bot.id })
          if (!res?.ok) {
            ui.setBusy(false)
            ui.setError(res?.error || '删除失败')
            return
          }
          applyState(res.state)
          handleSync(res.sync)
          ensureSelection()
          ui.close()
          toast(`已删除「${bot.name}」`, 'ok')
          await refresh()
        },
      },
    ],
  })
}

/* ---------- Bot 弹窗（新建 / 编辑 / 复制一份） ---------- */

async function requestWithTimeout(name, input, timeoutMs) {
  if (window.orca?.plugin?.request) {
    try {
      const output = await window.orca.plugin.request(name, jsonSafe(input), { timeoutMs })
      return output && typeof output === 'object' ? output : { ok: false, error: '没有返回数据' }
    } catch (error) {
      return { ok: false, error: error?.message || String(error) }
    }
  }
  return await request(name, input)
}

function openLibraryDialog(dlg, onPick) {
  const sel = { shape: dlg.shape, color: dlg.color }
  return mountModal({
    title: '头像库',
    build(body) {
      const colorRow = h('div', { class: 'color-row' })
      const colorButtons = new Map()
      const grid = h('div', { class: 'gallery-grid' })
      const items = new Map()
      for (const color of COLORS) {
        const button = h('button', { class: 'color-dot', type: 'button', title: color.label, dataset: { color: color.id } })
        button.style.background = color.value
        button.addEventListener('click', () => {
          sel.color = color.id
          refresh()
        })
        colorButtons.set(color.id, button)
        colorRow.append(button)
      }
      for (const shape of UI_SHAPES) {
        const button = h('button', { class: 'gallery-item', type: 'button', title: shape, dataset: { shape } })
        const img = h('img', { alt: shape, draggable: 'false' })
        button.append(img, h('span', { class: 'gallery-label', text: shape }))
        button.addEventListener('click', () => {
          onPick({ shape, color: sel.color })
          closeTopModal()
        })
        items.set(shape, { button, img })
        grid.append(button)
      }
      body.append(colorRow, grid)
      function refresh() {
        for (const [id, button] of colorButtons) button.classList.toggle('selected', id === sel.color)
        for (const [shape, { button, img }] of items) {
          img.src = svgDataUrl(paintAvatar({ agentId: `shape:${shape}`, shape, color: sel.color, state: 'idle', size: 104 }))
          button.classList.toggle('selected', shape === sel.shape)
        }
      }
      refresh()
    },
    actions: [{ label: '关闭', onClick: (ui) => ui.close() }],
  })
}

function closeTopModal() {
  const top = modalStack[modalStack.length - 1]
  if (top && !top.busy()) top.close()
}

function openBotDialog(config = {}) {
  const mode = config.mode || 'new'
  const bot = config.bot || null
  const targetGroupId = config.targetGroupId || ''
  const preset = config.preset || {}
  const id = bot ? bot.id : preset.id || crypto.randomUUID()
  const resolved = resolveAvatar(id)
  const pref = bot ? app.avatarPrefs[bot.id] || {} : {}
  const noteGroup = bot
    ? app.groups.find((group) => group.memberIds.includes(bot.id))
    : targetGroupId
      ? app.groups.find((group) => group.id === targetGroupId)
      : null
  const dlg = {
    mode,
    bot,
    targetGroupId,
    id,
    shape: cleanShape(preset.shape) || cleanShape(pref.shape) || cleanShape(resolved.shape) || 'pebble',
    color: preset.color || pref.color || resolved.color,
    custom: preset.custom || null,
    name: (preset.name ?? (bot ? bot.name : '')).slice(0, 64),
    agent: preset.agent ?? (bot ? bot.agent || '' : app.defaultAgent || app.agents[0]?.id || ''),
    model: preset.model ?? (bot ? bot.model || '' : ''),
    effort: preset.effort ?? (bot ? bot.effort || '' : ''),
    models: [],
    note: preset.note ?? (noteGroup && bot ? noteGroup.notes?.[bot.id] || '' : ''),
    noteGroupId: noteGroup?.id || '',
    noteGroupName: noteGroup?.name || '',
  }
  const title = mode === 'edit' ? '编辑 Bot' : config.clone ? '复制一份' : '新建 Bot'
  let submitBtn = null
  let nameRef = null
  let previewCtl = null

  const helper = mountModal({
    title,
    build(body, ui) {
      const withStar = mode === 'edit' && bot && mainBotIds().has(bot.id)

      const preview = h('div', { class: 'dialog-preview' })
      const avatarWrap = h('div', { class: 'dialog-avatar' })
      const previewLive = h('span', { class: 'avatar-live dialog-live', title: '点一下试试' })
      previewLive.addEventListener('click', () => {
        try {
          previewCtl?.poke?.()
        } catch {}
      })
      const previewImg = h('img', { alt: '头像预览', draggable: 'false' })
      previewImg.hidden = true
      avatarWrap.append(previewLive, previewImg)
      if (withStar) avatarWrap.append(h('span', { class: 'star-badge', text: '★' }))
      preview.append(avatarWrap)
      body.append(preview)

      const look = h('div', { class: 'field' })
      look.append(h('div', { class: 'cap', text: '形象' }))
      const grid = h('div', { class: 'shape-grid' })
      const shapeButtons = new Map()
      for (const shape of UI_SHAPES) {
        const button = h('button', { class: 'shape-btn', type: 'button', title: shape, dataset: { shape } })
        const img = h('img', { alt: shape, draggable: 'false' })
        button.append(img)
        button.addEventListener('click', () => {
          dlg.shape = shape
          dlg.custom = null
          refreshShapeGrid()
          refreshColorRow()
          updatePreview()
        })
        shapeButtons.set(shape, { button, img })
        grid.append(button)
      }
      look.append(grid)
      const colorRow = h('div', { class: 'color-row' })
      const colorButtons = new Map()
      for (const color of COLORS) {
        const button = h('button', { class: 'color-dot', type: 'button', title: color.label, dataset: { color: color.id } })
        button.style.background = color.value
        button.addEventListener('click', () => {
          dlg.color = color.id
          dlg.custom = null
          refreshColorRow()
          refreshShapeGrid()
          updatePreview()
        })
        colorButtons.set(color.id, button)
        colorRow.append(button)
      }
      look.append(colorRow)

      const fileInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' })
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0]
        fileInput.value = ''
        if (!file) return
        try {
          dlg.custom = await fileToAvatarPng(file)
          refreshShapeGrid()
          refreshColorRow()
          updatePreview()
          ui.setError('')
        } catch (error) {
          ui.setError(error?.message || String(error))
        }
      })
      const picActions = h('div', { class: 'pic-actions' })
      picActions.append(
        picButton('dice', '随机', () => {
          dlg.shape = UI_SHAPES[Math.floor(Math.random() * UI_SHAPES.length)] || dlg.shape
          dlg.color = COLORS[Math.floor(Math.random() * COLORS.length)]?.id || dlg.color
          dlg.custom = null
          refreshShapeGrid()
          refreshColorRow()
          updatePreview()
        }),
        picButton('image', '上传照片', () => fileInput.click()),
        picButton('grid', '头像库', () =>
          openLibraryDialog(dlg, (pick) => {
            dlg.shape = pick.shape
            dlg.color = pick.color
            dlg.custom = null
            refreshShapeGrid()
            refreshColorRow()
            updatePreview()
          })
        ),
        fileInput
      )
      look.append(picActions)
      body.append(look)

      nameRef = h('input', {
        type: 'text',
        class: 'name-input',
        maxlength: '64',
        placeholder: '给 Bot 起个名字',
        value: dlg.name,
      })
      nameRef.addEventListener('input', () => {
        dlg.name = nameRef.value
      })
      nameRef.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          submit()
        }
      })
      body.append(field('名字', nameRef))

      const agentSelect = h('select', {})
      if (app.agents.length === 0) agentSelect.append(h('option', { value: '', text: '（未检测到本机 Agent）' }))
      for (const item of app.agents) agentSelect.append(h('option', { value: item.id, text: item.label || item.id }))
      if (dlg.agent && !app.agents.some((item) => item.id === dlg.agent)) {
        agentSelect.append(h('option', { value: dlg.agent, text: dlg.agent }))
      } else if (!dlg.agent && app.agents.length > 0) {
        dlg.agent = app.agents[0].id
      }
      agentSelect.value = dlg.agent || ''
      agentSelect.addEventListener('change', () => {
        dlg.agent = agentSelect.value
        dlg.model = ''
        dlg.effort = ''
        loadModels('')
      })
      body.append(field('Agent', agentSelect))

      const modelSelect = h('select', {})
      modelSelect.addEventListener('change', () => {
        dlg.model = modelSelect.value
        dlg.effort = ''
        refreshEffort()
      })
      body.append(field('模型', modelSelect))

      const effortSelect = h('select', {})
      effortSelect.addEventListener('change', () => {
        dlg.effort = effortSelect.value
      })
      const effortField = field('思考强度', effortSelect)
      effortField.style.display = 'none'
      body.append(effortField)

      function refreshEffort() {
        const model = (dlg.models || []).find((item) => item.id === dlg.model)
        const efforts = model?.efforts || []
        if (efforts.length === 0) {
          effortField.style.display = 'none'
          effortSelect.replaceChildren()
          dlg.effort = ''
          return
        }
        effortField.style.display = ''
        effortSelect.replaceChildren()
        effortSelect.append(h('option', { value: '', text: `默认${model.defaultEffort ? `（${model.defaultEffort}）` : ''}` }))
        for (const item of efforts) effortSelect.append(h('option', { value: item.value, text: item.label || item.value }))
        if (dlg.effort && !efforts.some((item) => item.value === dlg.effort)) dlg.effort = ''
        effortSelect.value = dlg.effort || ''
      }

      async function loadModels(preferred) {
        const agent = dlg.agent
        if (!agent) {
          modelSelect.disabled = true
          modelSelect.replaceChildren(h('option', { value: '', text: '（请先选择 Agent）' }))
          dlg.models = []
          dlg.model = ''
          refreshEffort()
          return
        }
        modelSelect.disabled = true
        modelSelect.replaceChildren(h('option', { value: '', text: '正在读取模型…' }))
        effortField.style.display = 'none'
        const res = await requestWithTimeout('helm.agents.models', { agent }, 45000)
        if (agent !== dlg.agent) return
        const models = Array.isArray(res?.models) ? res.models : []
        dlg.models = models
        modelSelect.disabled = false
        modelSelect.replaceChildren()
        if (!res?.ok || models.length === 0) {
          const fallback = preferred || dlg.bot?.model || ''
          if (fallback) {
            modelSelect.append(h('option', { value: fallback, text: fallback }))
            dlg.model = fallback
          } else {
            modelSelect.append(h('option', { value: '', text: res?.ok ? '（没有可用模型）' : `读取失败：${res?.error || '未知错误'}` }))
            dlg.model = ''
          }
          modelSelect.value = dlg.model
          refreshEffort()
          return
        }
        for (const item of models) {
          modelSelect.append(h('option', { value: item.id, text: `${item.label || item.id}${item.isDefault ? ' · 默认' : ''}` }))
        }
        let next = preferred && models.some((item) => item.id === preferred) ? preferred : ''
        if (!next) next = (models.find((item) => item.isDefault) || models[0]).id
        dlg.model = next
        modelSelect.value = next
        refreshEffort()
      }
      loadModels(dlg.model)

      if (dlg.noteGroupId) {
        const noteInput = h('input', {
          type: 'text',
          maxlength: '500',
          placeholder: mode === 'new' ? '它会做什么（可选，会写进新建卡片）' : '这个 Bot 在分组里负责什么（可选）',
          value: dlg.note,
        })
        noteInput.addEventListener('input', () => {
          dlg.note = noteInput.value
        })
        body.append(
          field(mode === 'new' ? '职责/擅长' : `职责/擅长（分组「${dlg.noteGroupName}」）`, noteInput)
        )
      }

      if (mode === 'new') {
        body.append(
          h('div', {
            class: 'dialog-info',
            text: 'Orca 的 Bot 只能由你在聊天里确认创建：点「创建」后，卡片会发到主 Bot 的聊天；你在里面点 Create bot 后，这里会自动给它套用所选形象。',
          })
        )
      }

      function updatePreview() {
        if (previewCtl) {
          try {
            previewCtl.destroy()
          } catch {}
          previewCtl = null
        }
        previewLive.replaceChildren()
        if (dlg.custom) {
          previewLive.hidden = true
          previewImg.src = dlg.custom.dataUrl
          previewImg.hidden = false
          return
        }
        previewImg.hidden = true
        previewLive.hidden = false
        try {
          previewCtl = mountAvatar(previewLive, {
            lookId: dlg.id,
            shape: dlg.shape,
            color: dlg.color,
            state: 'idle',
            size: 224,
            followPointer: true,
            pokeOnClick: false,
          })
        } catch {
          previewLive.hidden = true
          previewImg.hidden = false
          previewImg.src = svgDataUrl(
            paintAvatar({ agentId: dlg.id, shape: dlg.shape, color: dlg.color, state: 'idle', size: 224 })
          )
        }
      }
      function refreshShapeGrid() {
        for (const [shape, { button, img }] of shapeButtons) {
          img.src = svgDataUrl(paintAvatar({ agentId: `shape:${shape}`, shape, color: dlg.color, state: 'idle', size: 72 }))
          button.classList.toggle('selected', !dlg.custom && shape === dlg.shape)
        }
      }
      function refreshColorRow() {
        for (const [color, button] of colorButtons) button.classList.toggle('selected', color === dlg.color)
      }
      refreshShapeGrid()
      refreshColorRow()
      updatePreview()

      async function submit() {
        const name = dlg.name.trim()
        if (!name) {
          ui.setError('请输入 Bot 名称。')
          nameRef.focus()
          return
        }
        if ([...name].length > 64) {
          ui.setError('名称最多 64 个字符。')
          nameRef.focus()
          return
        }
        ui.setError('')
        ui.setBusy(true)
        const original = submitBtn?.textContent || ''
        if (submitBtn) submitBtn.textContent = mode === 'edit' ? '保存中…' : '发送中…'
        try {
          const ok = mode === 'edit' ? await submitEditDialog(dlg, ui) : await submitNewDialog(dlg, ui)
          if (ok) return
        } catch (error) {
          ui.setError(error?.message || String(error))
        }
        ui.setBusy(false)
        if (submitBtn) submitBtn.textContent = original
      }
      ui._submit = submit
    },
    actions: [
      { label: '取消', onClick: (ui) => ui.close() },
      { label: mode === 'edit' ? '保存' : '创建', primary: true, onClick: (ui) => ui._submit?.() },
    ],
    onClose: () => {
      if (previewCtl) {
        try {
          previewCtl.destroy()
        } catch {}
        previewCtl = null
      }
    },
  })
  submitBtn = helper.foot.querySelector('.btn.primary')
  setTimeout(() => {
    nameRef?.focus()
  }, 30)
  return helper
}

async function submitEditDialog(dlg, ui) {
  const launch = { ...(dlg.model ? { model: dlg.model } : {}) }
  if (dlg.effort) launch.options = { effort: dlg.effort }
  const updates = { name: dlg.name.trim(), launch: Object.keys(launch).length ? launch : null }
  if (dlg.agent && dlg.agent !== (dlg.bot.agent || '')) updates.agent = dlg.agent
  const updateRes = await request('helm.bots.update', { botId: dlg.bot.id, updates })
  if (!updateRes?.ok) {
    ui.setError(updateRes?.error || '保存失败')
    return false
  }
  const withStar = mainBotIds().has(dlg.bot.id)
  try {
    let png
    if (dlg.custom?.base64) {
      png = withStar ? await restyleCustomPng(dlg.custom.dataUrl, true) : dlg.custom.base64
    } else {
      png = await renderAvatarPng(dlg.id, dlg.shape, dlg.color, withStar)
    }
    await window.orca.storage.set(`helm.avatar.pending.${dlg.bot.id}`, png)
    const applyRes = await request('helm.avatar.apply', { botId: dlg.bot.id })
    if (!applyRes?.ok) throw new Error(applyRes?.error || '头像上传失败')
  } catch (error) {
    ui.setError(`Bot 信息已保存，但头像更新失败：${error?.message || error}`)
    await refresh()
    return false
  }
  app.avatarPrefs = { ...app.avatarPrefs, [dlg.bot.id]: { shape: dlg.shape, color: dlg.color } }
  if (dlg.noteGroupId) {
    app.groups = app.groups.map((group) => {
      if (group.id !== dlg.noteGroupId) return group
      const notes = { ...group.notes }
      const note = dlg.note.trim().slice(0, 500)
      if (note) notes[dlg.bot.id] = note
      else delete notes[dlg.bot.id]
      return { ...group, notes, updatedAt: Date.now() }
    })
  }
  ui.close()
  await persist()
  toast(`已保存「${dlg.name.trim()}」`, 'ok')
  await refresh()
  return true
}

async function submitNewDialog(dlg, ui) {
  const name = dlg.name.trim()
  const res = await request('helm.bots.createOffer', {
    name,
    purpose: dlg.note.trim() || `由 My Orca Bot 创建的 Bot：${name}`,
    agent: dlg.agent || undefined,
    model: dlg.model || undefined,
    effort: dlg.effort || undefined,
  })
  if (!res?.ok) {
    ui.setError(res?.error || '发送新建卡片失败')
    return false
  }
  if (!res?.offered) {
    ui.setError(res?.message || 'Orca 没有接受这个新建卡片。')
    return false
  }
  const pending = loadLocal('helm.pendingLooks', {}) || {}
  pending[name.toLowerCase()] = {
    shape: dlg.shape,
    color: dlg.color,
    custom: dlg.custom ? { dataUrl: dlg.custom.dataUrl, base64: dlg.custom.base64 } : null,
    note: dlg.note.trim().slice(0, 500),
    groupId: dlg.targetGroupId || null,
    createdAt: Date.now(),
  }
  saveLocal('helm.pendingLooks', pending)
  ui.close()
  toast(`已把「${name}」的新建卡片发到「${res.hostName}」的聊天：去点 Create bot，创建后这里会自动套用形象。`, 'ok')
  await refresh()
  return true
}

/* ---------- 新建 Bot 后的自动套用 ---------- */

let applyingLooks = false

async function applyPendingLooks() {
  if (applyingLooks) return
  const pending = loadLocal('helm.pendingLooks', {}) || {}
  const entries = Object.entries(pending)
  if (entries.length === 0) return
  const fresh = bots().filter((bot) => !app.avatarPrefs[bot.id] && pending[String(bot.name || '').trim().toLowerCase()])
  if (fresh.length === 0) return
  applyingLooks = true
  let appliedAny = false
  try {
    for (const bot of fresh) {
      const key = String(bot.name || '').trim().toLowerCase()
      const look = pending[key]
      if (!look) continue
      delete pending[key]
      saveLocal('helm.pendingLooks', pending)
      try {
        const withStar = mainBotIds().has(bot.id)
        let png
        if (look.custom?.base64) {
          png = withStar ? await restyleCustomPng(look.custom.dataUrl, true) : look.custom.base64
        } else {
          png = await renderAvatarPng(bot.id, look.shape, look.color, withStar)
        }
        await window.orca.storage.set(`helm.avatar.pending.${bot.id}`, png)
        const up = await request('helm.avatar.apply', { botId: bot.id })
        if (!up?.ok) throw new Error(up?.error || '头像上传失败')
        app.avatarPrefs = { ...app.avatarPrefs, [bot.id]: { shape: look.shape, color: look.color } }
        if (look.groupId && app.groups.some((group) => group.id === look.groupId)) {
          app.groups = app.groups.map((group) => {
            if (group.id !== look.groupId) return group
            if (group.memberIds.includes(bot.id)) return group
            const notes = { ...group.notes }
            if (look.note) notes[bot.id] = look.note
            return { ...group, memberIds: [...group.memberIds, bot.id], notes, updatedAt: Date.now() }
          })
        }
        await persist()
        toast(`已为新 Bot「${bot.name}」套用形象${look.groupId ? '并加入分组' : ''}`, 'ok')
        appliedAny = true
      } catch (error) {
        toast(`新 Bot「${bot.name}」套用形象失败：${error?.message || error}`, 'error')
      }
    }
  } finally {
    applyingLooks = false
  }
  if (appliedAny) await refresh()
}

/* ---------- 状态轮询 ---------- */

async function pollStatus() {
  if (app.statusBusy || !app.snapshot?.ok) return
  const ids = [...new Set(bots().map((bot) => bot.id).filter(Boolean))]
  if (ids.length === 0) return
  app.statusBusy = true
  try {
    const result = await request('helm.status', { botIds: ids })
    if (result?.ok && result.bots) {
      app.live = {}
      for (const [id, entry] of Object.entries(result.bots)) {
        const tree = entry?.tree
        const busy = !!tree && (tree.runningTotal > 0 || (tree.live && tree.live !== 'idle'))
        app.live[id] = { busy, live: tree?.live || 'idle' }
      }
      updateActivityDots()
      updateAvatarStates()
    }
  } finally {
    app.statusBusy = false
  }
}

function updateActivityDots() {
  for (const dot of document.querySelectorAll('.activity-dot')) {
    const id = dot.dataset.botId
    const busy = !!app.live[id]?.busy
    dot.classList.toggle('busy', busy)
    dot.title = busy ? '正在处理…' : ''
  }
}

/* ---------- 启动 ---------- */

function wire() {
  $('status-line').addEventListener('click', async () => {
    await refresh()
    toast('已刷新', 'ok')
  })
  $('add-btn').addEventListener('click', (event) => {
    event.stopPropagation()
    closeMenu()
    const rect = $('add-btn').getBoundingClientRect()
    openAddMenu(rect.left, rect.bottom + 6)
  })
  dropZone($('add-btn'), {
    onDrop: (payload) => {
      const bot = botById(payload.botId)
      if (!bot) return
      openGroupDialog({ withBotId: bot.id })
    },
  })
  $('main-card').addEventListener('click', () => {
    const id = $('main-card').dataset.botId
    if (!id) return
    markRead(id)
    openChat(id)
  })
  $('main-card').addEventListener('contextmenu', (event) => {
    const id = $('main-card').dataset.botId
    const bot = id ? botById(id) : null
    if (!bot) return
    event.preventDefault()
    event.stopPropagation()
    openBotMenu(bot, event.clientX, event.clientY)
  })
  dropZone($('main-zone'), {
    onDrop: (payload) => {
      if (app.mainBotId === payload.botId) return
      setMainBot(payload.botId)
    },
  })
  document.addEventListener('pointerdown', (event) => {
    if (!app.menu) return
    if (event.target && event.target.closest && event.target.closest('.ctx-menu')) return
    closeMenu()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    if (app.menu) {
      closeMenu()
      return
    }
    closeTopModal()
  })
  window.addEventListener('resize', () => closeMenu())
  document.addEventListener('scroll', () => closeMenu(), true)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh()
  })
  setInterval(pollStatus, 15000)
}

wire()
refresh()
