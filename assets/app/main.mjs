import { Scene3D } from './scene3d.mjs'
import { CommandDrawer, esc, cssEsc, renderSquadDockCard, bindSquadDock, isSquadBlocked } from './drawer.mjs'

const orca = window.orca
const urlParams = new URLSearchParams(window.location.search || '')
const wallToken = window.__HQ3D_TOKEN__ || urlParams.get('token') || ''

if (urlParams.has('token')) {
  urlParams.delete('token')
  const cleanQs = urlParams.toString()
  const cleanUrl = window.location.pathname + (cleanQs ? `?${cleanQs}` : '') + (window.location.hash || '')
  try {
    window.history.replaceState(null, '', cleanUrl)
  } catch {
    // ignore history API errors in restricted contexts
  }
}

const ROUTE_MAP = {
  'hq3d.refresh': '/api/refresh',
  'hq3d.getModelBundle': '/api/models-bundle',
  'hq3d.getModelChunk': '/api/models-chunk',
  'hq3d.getBlueprintSource': '/api/sculta/source',
  'hq3d.compileSculta': '/api/sculta/compile',
  'hq3d.exportSculta': '/api/sculta/export',
  'hq3d.studioAction': '/api/sculta/studio',
  'hq3d.studioSpec': '/api/sculta/spec',
  'hq3d.getBotDetail': '/api/bot-detail',
  'hq3d.updateBotSoul': '/api/bot/soul',
  'hq3d.sendBotMessage': '/api/bot/send',
  'hq3d.proposeBot': '/api/bot/propose',
  'hq3d.openBotChat': '/api/open-bot-chat',
  'hq3d.openSession': '/api/open-session',
  'hq3d.openNeedsYou': '/api/open-needs-you',
  'hq3d.manageItem': '/api/item',
  'hq3d.inspectWorker': '/api/worker/inspect',
  'hq3d.stopWorker': '/api/worker/stop',
  'hq3d.manageSquad': '/api/squad',
  'hq3d.setThemeMode': '/api/theme',
  'hq3d.rexAction': '/api/rex',
  'hq3d.wikiQuery': '/api/wiki/query',
  'hq3d.wikiAction': '/api/wiki/action',
  'hq3d.memoryQuery': '/api/memory/query',
  'hq3d.memoryAction': '/api/memory/action',
  'hq3d.skillsQuery': '/api/skills/query',
  'hq3d.skillsAction': '/api/skills/action',
  'hq3d.mcpQuery': '/api/mcp/query',
  'hq3d.mcpAction': '/api/mcp/action',
  'hq3d.saveVideo': '/api/save-video',
  'hq3d.openFullscreenWall': '/api/open-wall'
}

async function readApiResponse(r) {
  if (!r.ok) {
    const txt = await r.text().catch(() => '')
    let msg = `HTTP ${r.status}`
    if (txt) {
      try {
        const parsed = JSON.parse(txt)
        msg = parsed?.error || parsed?.detail || msg
      } catch {
        msg = txt.slice(0, 160)
      }
    }
    throw new Error(msg)
  }
  return r.json()
}

async function apiRequest(method, payload = {}) {
  if (orca && orca.plugin && typeof orca.plugin.request === 'function') {
    const res = await orca.plugin.request(method, payload)
    if (res && typeof res === 'object' && 'output' in res && Object.keys(res).length === 1) {
      return res.output
    }
    return res
  }
  if (!wallToken) {
    throw new Error('Orca bridge and wall token unavailable')
  }
  if (method === 'hq3d.getSnapshot') {
    const r = await fetch('/api/snapshot', {
      headers: { 'X-HQ-Token': wallToken },
      cache: 'no-store'
    })
    return readApiResponse(r)
  }
  if (method === 'hq3d.getModelGlb') {
    const id = payload.customModelKey || payload.blueprintId || 'gundam-command'
    const q = new URLSearchParams()
    if (payload.colorHex) q.set('color', payload.colorHex)
    const qs = q.toString()
    const r = await fetch(`/api/models/${encodeURIComponent(id)}.glb${qs ? `?${qs}` : ''}`, {
      headers: { 'X-HQ-Token': wallToken },
      cache: 'no-store'
    })
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}` }
    const buf = await r.arrayBuffer()
    const bytes = new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
    }
    return { ok: true, glbBase64: btoa(bin) }
  }
  const ep = ROUTE_MAP[method]
  if (!ep) throw new Error(`Unsupported wall RPC: ${method}`)
  const r = await fetch(ep, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-HQ-Token': wallToken },
    body: JSON.stringify(payload || {})
  })
  return readApiResponse(r)
}

const toastEl = document.getElementById('toast')
let toastTimer = null
function showToast(msg) {
  toastEl.textContent = String(msg || '')
  toastEl.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600)
}

async function runUiAction(fn) {
  try {
    await fn()
  } catch (err) {
    showToast(`Action error: ${err?.message || err}`)
  }
}

let latestSnap = null
let activeView = 'theater'
let themeSeq = 0
let themeLock = null // { seq, mode, until }
let snapshotPullInFlight = false
let lastPulledGeneratedAt = 0
const armedHudRex = new Set()
const hudExpandedSquads = new Set()
const hudInlineEditors = new Map()
const hudBroadcastDrafts = new Map()
const hudBroadcastReceipts = new Map()
const hudPendingSquads = new Set()
let hudDockBound = false

const canvas = document.getElementById('scene-canvas')
const labelsEl = document.getElementById('scene-labels')
const drawerEl = document.getElementById('command-drawer')
const drawerBody = document.getElementById('drawer-body')
const drawerTabs = document.getElementById('drawer-quick-tabs')
const fleetViewBody = document.getElementById('fleet-view-body')
const rexViewBody = document.getElementById('rex-view-body')
const studioViewBody = document.getElementById('studio-view-body')
const hoverPillEl = document.getElementById('hover-pill')

function setActiveView(view) {
  if (!['theater', 'fleet', 'rex', 'studio'].includes(view)) return
  activeView = view
  for (const tab of document.querySelectorAll('#view-nav [data-view]')) {
    tab.classList.toggle('active', tab.dataset.view === view)
  }
  for (const pane of document.querySelectorAll('.view-pane')) {
    pane.classList.toggle('active', pane.id === `view-${view}`)
  }
  document.getElementById('btn-toggle-drawer').style.display = view === 'theater' ? '' : 'none'
  drawer.setActiveView(view)
  scene.setActive(view === 'theater')
  if (view === 'theater') {
    setTimeout(() => {
      scene.handleResize()
      updateSquadRailTop()
    }, 60)
  }
}

function updateSquadRailTop() {
  const rail = document.getElementById('squad-rail')
  const hud = document.getElementById('live-ops-hud')
  const stage = canvas?.parentElement
  if (!rail || !hud || !stage) return
  const sRect = stage.getBoundingClientRect()
  const hRect = hud.getBoundingClientRect()
  const topPx = Math.max(44, Math.round(hRect.bottom - sRect.top + 6))
  rail.style.setProperty('--rail-top', `${topPx}px`)
}

function setLiveOpsCollapsed(collapsed) {
  const hud = document.getElementById('live-ops-hud')
  const toggle = document.getElementById('live-ops-toggle')
  const caret = document.getElementById('live-ops-caret')
  if (!hud) return
  hud.classList.toggle('collapsed', collapsed)
  if (toggle) toggle.setAttribute('aria-expanded', String(!collapsed))
  if (caret) caret.textContent = collapsed ? '+' : '−'
  updateSquadRailTop()
}

function setDrawerCollapsed(collapsed) {
  drawerEl.classList.toggle('collapsed', collapsed)
  document.getElementById('btn-toggle-drawer').classList.toggle('active', !collapsed)
  if (!collapsed && window.innerWidth <= 780) {
    setLiveOpsCollapsed(true)
  }
  setTimeout(() => {
    scene.handleResize()
    updateSquadRailTop()
  }, 180)
}

// In narrow Orca sidebars (<= 780px), start with Inspector & Live Ops HUD collapsed so 3D Theater breathes
if (window.innerWidth <= 780) {
  setDrawerCollapsed(true)
  setLiveOpsCollapsed(true)
}

function renderSquadRail(unresolvedHeaders = []) {
  const rail = document.getElementById('squad-rail')
  if (!rail) return
  const hud = document.getElementById('live-ops-hud')
  const compactLiveOpsExpanded = window.innerWidth <= 780 && Boolean(hud && !hud.classList.contains('collapsed'))
  if (!Array.isArray(unresolvedHeaders) || unresolvedHeaders.length === 0 || compactLiveOpsExpanded) {
    rail.hidden = true
    rail.innerHTML = ''
    return
  }
  updateSquadRailTop()
  rail.hidden = false
  rail.innerHTML = unresolvedHeaders.map((u) => {
    const color = /^#[0-9a-f]{6}$/i.test(u.colorHex || '') ? u.colorHex : '#00e5ff'
    return `
      <button type="button" data-rail-squad="${esc(u.squadId)}" style="--squad:${color}">
        <span class="squad-name">${esc(u.squadName)}</span>
        <span class="squad-count">${u.workingCount}/${u.totalCount}</span>
        ${u.needsYouCount ? `<span class="badge warn">!${u.needsYouCount}</span>` : ''}
      </button>
    `
  }).join('')
}

let squadSyncQueued = false
function syncSquadControls() {
  if (squadSyncQueued) return
  squadSyncQueued = true
  queueMicrotask(() => {
    squadSyncQueued = false
    if (latestSnap) renderLiveOpsHud(latestSnap)
    drawer.renderActiveSurface()
  })
}

const drawer = new CommandDrawer(drawerBody, drawerTabs, apiRequest, showToast, () => refreshNow(), {
  onOpenView: (v) => setActiveView(v),
  onOpenIntent: () => openIntentModal(),
  onInspectEntity: (pick) => {
    if (!pick) return
    if (activeView !== 'theater') {
      setActiveView('theater')
    }
    const label = `${String(pick.kind || 'NODE').toUpperCase()} · ${pick.botName || pick.label || pick.id}`
    document.getElementById('selected-label').textContent = label
    if (drawerEl.classList.contains('collapsed')) {
      setDrawerCollapsed(false)
    }
    drawer.selectEntity(pick)
  },
  onFocusSquad: (id) => {
    setActiveView('theater')
    requestAnimationFrame(() => {
      scene.handleResize()
      scene.focusSquad(id)
    })
  },
  onFoldSquad: (id) => {
    scene.toggleSquad(id)
    syncSquadControls()
  },
  onFoldIdle: () => {
    scene.foldIdleSquads()
    syncSquadControls()
  },
  onExpandAll: () => {
    scene.expandAllSquads()
    syncSquadControls()
  },
  isSquadCollapsed: (id) => scene.collapsedSquads.has(id)
})
drawer.bindViewContainers({
  fleetEl: fleetViewBody,
  rexEl: rexViewBody,
  studioEl: studioViewBody
})

const scene = new Scene3D(canvas, labelsEl, apiRequest, {
  onSelect: (pick) => {
    const label = `${String(pick.kind || 'NODE').toUpperCase()} · ${pick.botName || pick.label || pick.id}`
    document.getElementById('selected-label').textContent = label
    if (drawerEl.classList.contains('collapsed')) {
      setDrawerCollapsed(false)
    }
    drawer.selectEntity(pick)
  },
  onHover: (pick) => {
    if (!pick) {
      hoverPillEl.style.display = 'none'
      return
    }
    hoverPillEl.style.display = 'block'
    hoverPillEl.textContent = `${String(pick.kind || 'NODE').toUpperCase()} · ${pick.botName || pick.label || pick.id}`
  },
  onWebGlError: () => {
    document.getElementById('webgl-fallback').classList.add('visible')
  },
  onWebGlRestored: () => {
    document.getElementById('webgl-fallback').classList.remove('visible')
  },
  onUnresolvedSquadHeaders: (list) => {
    renderSquadRail(list)
  },
  onSquadFoldChange: () => {
    syncSquadControls()
  }
})

function applyThemeVisuals(mode) {
  document.body.className = `theme-${mode || 'hybrid'}`
  for (const b of document.querySelectorAll('#theme-buttons [data-theme]')) {
    b.classList.toggle('active', b.dataset.theme === mode)
  }
}

function applySnapshot(rawSnap) {
  if (!rawSnap) return
  if (rawSnap.refreshRequired === true) {
    const genAt = Number(rawSnap.generatedAt || 0)
    if (snapshotPullInFlight || (genAt > 0 && genAt <= lastPulledGeneratedAt)) return
    snapshotPullInFlight = true
    void apiRequest('hq3d.getSnapshot', {})
      .then((full) => {
        if (full && full.refreshRequired !== true) {
          lastPulledGeneratedAt = Math.max(lastPulledGeneratedAt, genAt, Number(full.generatedAt || 0))
          applySnapshot(full)
        }
      })
      .catch(() => undefined)
      .finally(() => {
        snapshotPullInFlight = false
      })
    return
  }
  const snapGenAt = Number(rawSnap.generatedAt || 0)
  if (snapGenAt > lastPulledGeneratedAt) {
    lastPulledGeneratedAt = snapGenAt
  }
  const blueprints =
    Array.isArray(rawSnap.blueprints) && rawSnap.blueprints.length > 0
      ? rawSnap.blueprints
      : latestSnap?.blueprints || []
  const studioPresets =
    Array.isArray(rawSnap.studioPresets) && rawSnap.studioPresets.length > 0
      ? rawSnap.studioPresets
      : latestSnap?.studioPresets || []
  const snap = { ...rawSnap, blueprints, studioPresets }

  // Guard against transient stale-poll flicker during rapid doctrine switching
  if (themeLock) {
    if (Date.now() < themeLock.until) {
      snap.themeMode = themeLock.mode
    } else {
      themeLock = null
    }
  }

  latestSnap = snap
  applyThemeVisuals(snap.themeMode || 'hybrid')

  const s = snap.summary || {}
  const defconEl = document.getElementById('defcon-badge')
  defconEl.textContent = `DEFCON ${s.defcon ?? 5}`
  defconEl.className = `defcon-badge d${s.defcon ?? 5}`

  document.getElementById('kpi-working').textContent = `${s.workingBots ?? 0}/${s.totalBots ?? 0} Working`
  document.getElementById('kpi-hosts').textContent = `${s.onlineHosts ?? 0}/${s.totalHosts ?? 0} Hosts`
  document.getElementById('kpi-ny').textContent = `${s.needsYouCount ?? 0} Need Me`

  const blockedRexCount = snap.rex?.oscCounts?.blocked ?? 0
  const rexBtn = document.getElementById('attn-rexblocked')
  if (blockedRexCount > 0) {
    rexBtn.style.display = ''
    document.getElementById('kpi-rex-blocked').textContent = `${blockedRexCount} Rex Wait`
  } else {
    rexBtn.style.display = 'none'
  }

  scene.updateSnapshot(snap)
  drawer.setSnapshot(snap)
  renderLiveOpsHud(snap)
  syncIntentModalTargets(snap)
}

function ensureHudDockBound(body) {
  if (hudDockBound || !body) return
  hudDockBound = true
  bindSquadDock(body, {
    disclose: ({ id }) => {
      if (hudExpandedSquads.has(id)) hudExpandedSquads.delete(id)
      else hudExpandedSquads.add(id)
      if (latestSnap) renderLiveOpsHud(latestSnap, true)
    },
    focus: ({ id }) => {
      setActiveView('theater')
      requestAnimationFrame(() => {
        scene.handleResize()
        scene.focusSquad(id)
      })
    },
    fold: ({ id }) => {
      scene.toggleSquad(id)
      syncSquadControls()
    },
    host: ({ button }) => {
      const hostId = button.dataset.hostId
      const h = (latestSnap?.hosts || []).find((x) => x.id === hostId)
      if (h) {
        if (drawerEl.classList.contains('collapsed')) setDrawerCollapsed(false)
        drawer.selectEntity({ kind: 'host', id: h.id, label: h.label })
      }
    },
    inspect: ({ button }) => {
      const botId = button.dataset.botId
      const b = (latestSnap?.bots || []).find((x) => x.id === botId)
      if (b) {
        if (drawerEl.classList.contains('collapsed')) setDrawerCollapsed(false)
        drawer.selectEntity({ kind: 'bot', id: b.id, botName: b.name, squadId: b.squadId })
      }
    },
    broadcast: ({ id }) => {
      hudExpandedSquads.add(id)
      hudInlineEditors.set(id, hudInlineEditors.get(id) === 'broadcast' ? null : 'broadcast')
      if (latestSnap) renderLiveOpsHud(latestSnap, true)
    },
    assign: ({ id }) => {
      hudExpandedSquads.add(id)
      hudInlineEditors.set(id, hudInlineEditors.get(id) === 'assign' ? null : 'assign')
      if (latestSnap) renderLiveOpsHud(latestSnap, true)
    },
    'close-inline': ({ id }) => {
      hudInlineEditors.delete(id)
      if (latestSnap) renderLiveOpsHud(latestSnap, true)
    },
    draft: ({ id, value }) => {
      hudBroadcastDrafts.set(id, value)
    },
    'send-broadcast': ({ id }) => runUiAction(async () => {
      const text = String(hudBroadcastDrafts.get(id) || '').trim()
      if (!text) {
        showToast('Enter a non-empty Squad broadcast message')
        return
      }
      hudPendingSquads.add(id)
      if (latestSnap) renderLiveOpsHud(latestSnap, true)
      try {
        const res = await apiRequest('hq3d.sendBotMessage', {
          targetKind: 'squad',
          targetId: id,
          type: 'handoff',
          subject: 'Squad Mission',
          body: text
        })
        const receipts = Array.isArray(res?.receipts) ? res.receipts : []
        hudBroadcastReceipts.set(id, receipts)
        const allOk = Boolean(res?.ok) && receipts.length > 0 && receipts.every((r) => r.ok)
        if (allOk) {
          hudBroadcastDrafts.delete(id)
          showToast('Squad broadcast sent')
        } else {
          const okCount = receipts.filter((r) => r.ok).length
          showToast(receipts.length > 0
            ? `Partial Squad broadcast (${okCount}/${receipts.length}) — draft preserved`
            : (res?.detail || 'Squad broadcast failed — draft preserved'))
        }
      } finally {
        hudPendingSquads.delete(id)
        if (latestSnap) renderLiveOpsHud(latestSnap, true)
      }
    }),
    'confirm-assign': ({ id, card }) => runUiAction(async () => {
      const selEl = card.querySelector(`[data-squad-assign-select="${cssEsc(id)}"]`)
      const botId = selEl?.value || ''
      if (!botId) {
        showToast('Select a Bot to assign')
        return
      }
      hudPendingSquads.add(id)
      if (latestSnap) renderLiveOpsHud(latestSnap, true)
      try {
        const res = await apiRequest('hq3d.manageSquad', {
          action: 'assignBot',
          squadId: id,
          botId
        })
        if (res?.ok) {
          hudInlineEditors.delete(id)
          showToast(res.detail || 'Assigned Bot')
          refreshNow()
        } else {
          showToast(res?.detail || 'Assignment rejected')
        }
      } finally {
        hudPendingSquads.delete(id)
        if (latestSnap) renderLiveOpsHud(latestSnap, true)
      }
    })
  })
}

function renderLiveOpsHud(snap, force = false) {
  const body = document.getElementById('live-ops-body')
  if (!body || !snap) return
  ensureHudDockBound(body)

  if (!force) {
    const ae = document.activeElement
    const editingHud = Boolean(ae && body.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT'))
    const hasOpenComposer = [...hudInlineEditors.values()].some(Boolean)
    if (editingHud || hasOpenComposer) return
  }

  const bots = snap.bots || []
  const botsById = new Map(bots.map((b) => [b.id, b]))
  const squads = snap.squads || []
  const hosts = snap.hosts || []
  const needsYou = snap.needsYou || []
  const blockedRex = []
  for (const h of hosts) {
    for (const b of h.rex?.blocks || []) {
      if (b.oscState === 'blocked') blockedRex.push({ host: h.id, block: b })
    }
  }

  const attentionSquads = squads.filter((sq) => (sq.needsYouCount || 0) > 0 || isSquadBlocked(sq, snap))
  const alertsHtml = [
    ...needsYou.slice(0, 3).map((ny) => `
      <div class="hud-row" style="border-left:2px solid var(--warn)">
        <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>${esc(ny.bot)}</strong>: ${esc(ny.title)}</span>
        <button class="btn warn sm" data-hud-ny="${esc(ny.bot)}" data-hud-chat="${esc(ny.chatId || '')}">Resolve</button>
      </div>
    `),
    ...blockedRex.slice(0, 3).map(({ host, block }) => {
      const armed = armedHudRex.has(block.blockId)
      return `
        <div class="hud-row" style="border-left:2px solid var(--crit)">
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(host)}: ${esc(block.oscTitle || block.label)}</span>
          ${!armed
            ? `<button class="btn warn sm" data-hud-arm="${esc(block.blockId)}">Arm</button>`
            : `<button class="btn ok sm" data-hud-dec="approve" data-hud-h="${esc(host)}" data-hud-b="${esc(block.blockId)}">y</button>
               <button class="btn crit sm" data-hud-dec="deny" data-hud-h="${esc(host)}" data-hud-b="${esc(block.blockId)}">n</button>`}
        </div>
      `
    })
  ].join('')

  const orderedSquads = [...squads].sort((a, b) => {
    const aAttn = Number((a.needsYouCount || 0) > 0 || isSquadBlocked(a, snap))
    const bAttn = Number((b.needsYouCount || 0) > 0 || isSquadBlocked(b, snap))
    const aWork = a.workingCount ?? 0
    const bWork = b.workingCount ?? 0
    return bAttn - aAttn || bWork - aWork
  })

  const squadCardsHtml = orderedSquads.map((sq) => {
    const members = (sq.botIds || []).map((id) => botsById.get(id)).filter(Boolean)
    if (members.length === 0 && sq.category !== 'custom') return ''
    return renderSquadDockCard(sq, members, hosts, {
      surface: 'hud',
      expanded: hudExpandedSquads.has(sq.id),
      folded: scene.collapsedSquads.has(sq.id),
      blocked: isSquadBlocked(sq, snap),
      inlineMode: hudInlineEditors.get(sq.id) || null,
      draft: hudBroadcastDrafts.get(sq.id) || '',
      receipts: hudBroadcastReceipts.get(sq.id) || [],
      allBots: bots,
      pending: hudPendingSquads.has(sq.id)
    })
  }).join('')

  const hostsHtml = hosts.slice(0, 4).map((h) => {
    const m = h.metrics
    const cpu = Math.min(100, Math.round(m?.cpuPct ?? 0))
    const gpu = m?.gpu ? Math.min(100, Math.round(m.gpu.utilPct)) : null
    const vram = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : null
    return `
      <div class="metric-line" style="cursor:pointer" data-hud-host="${esc(h.id)}">
        <div class="metric-label">
          <span>${esc(h.label)}</span>
          <span>CPU ${cpu}%${gpu != null ? ` · GPU ${gpu}% · VRAM ${vram}%` : ''}</span>
        </div>
        <div class="meter ${cpu >= 85 ? 'over' : ''}"><span style="width:${cpu}%"></span></div>
      </div>
    `
  }).join('')

  body.innerHTML = `
    <div class="row">
      <button type="button" class="btn sm" id="hud-fold-idle">Fold Idle</button>
      <button type="button" class="btn sm" id="hud-expand-all">Expand All</button>
      <button type="button" class="btn sm ok" id="hud-btn-mission">+ Mission</button>
    </div>
    ${(alertsHtml || attentionSquads.length > 0) ? `
      <div class="hud-sub-title">NEEDS ATTENTION (${needsYou.length + blockedRex.length})</div>
      ${alertsHtml}
    ` : ''}
    <div class="hud-sub-title">ACTIVE SQUADS (${orderedSquads.length})</div>
    <div class="squad-dock" style="grid-template-columns:minmax(0,1fr);gap:6px">
      ${squadCardsHtml || '<div class="hud-row"><span>No squads discovered</span></div>'}
    </div>
    <div class="hud-sub-title">HOST PULSE (${hosts.filter((h) => h.online).length}/${hosts.length})</div>
    ${hostsHtml}
  `

  body.querySelector('#hud-fold-idle')?.addEventListener('click', () => {
    scene.foldIdleSquads()
    syncSquadControls()
  })
  body.querySelector('#hud-expand-all')?.addEventListener('click', () => {
    scene.expandAllSquads()
    syncSquadControls()
  })
  body.querySelector('#hud-btn-mission')?.addEventListener('click', () => openIntentModal())
  for (const el of body.querySelectorAll('[data-hud-ny]')) {
    el.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.openNeedsYou', { botName: el.dataset.hudNy, chatId: el.dataset.hudChat })
      showToast(res?.detail || 'Opened')
    }))
  }
  for (const el of body.querySelectorAll('[data-hud-arm]')) {
    el.addEventListener('click', () => {
      armedHudRex.add(el.dataset.hudArm)
      renderLiveOpsHud(latestSnap, true)
    })
  }
  for (const el of body.querySelectorAll('[data-hud-dec]')) {
    el.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.rexAction', {
        action: 'sendDecision',
        host: el.dataset.hudH,
        blockId: el.dataset.hudB,
        decision: el.dataset.hudDec
      })
      armedHudRex.delete(el.dataset.hudB)
      showToast(res?.detail || 'Decision sent')
      refreshNow()
    }))
  }
  for (const el of body.querySelectorAll('[data-hud-host]')) {
    el.addEventListener('click', () => {
      const h = hosts.find((x) => x.id === el.dataset.hudHost)
      if (h) {
        if (drawerEl.classList.contains('collapsed')) setDrawerCollapsed(false)
        drawer.selectEntity({ kind: 'host', id: h.id, label: h.label })
      }
    })
  }
}

function syncIntentModalTargets(snap) {
  const sel = document.getElementById('intent-target-id')
  if (!sel || document.activeElement === sel) return
  const mode = document.getElementById('intent-target-type').value
  const prevVal = sel.value
  if (mode === 'host') {
    sel.innerHTML = (snap.hosts || []).map((h) => `<option value="${esc(h.id)}">@${esc(h.label)}</option>`).join('')
  } else {
    sel.innerHTML = (snap.bots || []).map((b) => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join('')
  }
  if (prevVal && [...sel.options].some((o) => o.value === prevVal)) {
    sel.value = prevVal
  }
}

function openIntentModal() {
  if (latestSnap) syncIntentModalTargets(latestSnap)
  document.getElementById('intent-modal').classList.add('open')
}

async function refreshNow() {
  try {
    const snap = await apiRequest('hq3d.refresh', {})
    applySnapshot(snap)
  } catch (err) {
    showToast(`Refresh failed: ${err?.message || err}`)
  }
}

function switchThemeDoctrine(next) {
  if (!next) return
  const seq = ++themeSeq
  themeLock = { seq, mode: next, until: Date.now() + 4500 }
  if (latestSnap) latestSnap.themeMode = next
  applyThemeVisuals(next)
  scene.applyDoctrine(next)
  runUiAction(async () => {
    await apiRequest('hq3d.setThemeMode', { themeMode: next })
    if (seq === themeSeq) {
      themeLock = null
    }
  })
}

// Wire View Navigation
for (const tab of document.querySelectorAll('#view-nav [data-view]')) {
  tab.addEventListener('click', () => setActiveView(tab.dataset.view))
}

// Wire Attention Summary Chips
document.getElementById('attn-working').addEventListener('click', () => setActiveView('fleet'))
document.getElementById('attn-hosts').addEventListener('click', () => setActiveView('fleet'))
document.getElementById('attn-rexblocked').addEventListener('click', () => setActiveView('rex'))
document.getElementById('attn-needme').addEventListener('click', () => {
  const firstNy = latestSnap?.needsYou?.[0]
  if (!firstNy) {
    setActiveView('fleet')
    return
  }
  runUiAction(async () => {
    const res = await apiRequest('hq3d.openNeedsYou', {
      botName: firstNy.bot,
      chatId: firstNy.chatId || '',
      workspaceId: firstNy.workspaceId || '',
      terminalId: firstNy.terminalId || ''
    })
    showToast(res?.detail || `Opened ${firstNy.bot}`)
  })
})

// Wire Live Ops HUD Collapse (mutual auto-collapse vs Inspector on <= 780px)
document.getElementById('live-ops-toggle').addEventListener('click', () => {
  const hud = document.getElementById('live-ops-hud')
  const willExpand = hud.classList.contains('collapsed')
  setLiveOpsCollapsed(!willExpand)
  if (willExpand && window.innerWidth <= 780 && !drawerEl.classList.contains('collapsed')) {
    setDrawerCollapsed(true)
  }
})

window.addEventListener('resize', () => {
  if (window.innerWidth <= 780 && !drawerEl.classList.contains('collapsed')) {
    setLiveOpsCollapsed(true)
  }
  updateSquadRailTop()
})

// Wire Global Squad Fold Controls & Compact Squad Rail
document.getElementById('btn-fold-idle')?.addEventListener('click', () => {
  scene.foldIdleSquads()
  syncSquadControls()
})
document.getElementById('btn-expand-all')?.addEventListener('click', () => {
  scene.expandAllSquads()
  syncSquadControls()
})
document.getElementById('squad-rail')?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-rail-squad]')
  if (!btn) return
  const id = btn.dataset.railSquad
  if (!id) return
  const sq = latestSnap?.squads?.find((s) => s.id === id)
  scene.focusSquad(id)
  drawer.selectEntity({ kind: 'squad', id, label: sq?.name || id, squadId: id })
})

// Wire HUD Controls
for (const btn of document.querySelectorAll('#theme-buttons [data-theme]')) {
  btn.addEventListener('click', () => switchThemeDoctrine(btn.dataset.theme))
}
for (const btn of document.querySelectorAll('#cam-buttons [data-cam]')) {
  btn.addEventListener('click', () => {
    const active = scene.setCameraPreset(btn.dataset.cam)
    if (btn.dataset.cam === 'tour') btn.classList.toggle('active', Boolean(active))
  })
}
document.getElementById('btn-focus').addEventListener('click', () => scene.focusSelected())
document.getElementById('btn-cad-edges').addEventListener('click', (e) => {
  const next = !scene.showCadEdges
  scene.setShowCadEdges(next)
  e.currentTarget.classList.toggle('active', next)
})
document.getElementById('btn-refresh').addEventListener('click', () => refreshNow())
document.getElementById('btn-toggle-drawer').addEventListener('click', () => {
  setDrawerCollapsed(!drawerEl.classList.contains('collapsed'))
})
document.getElementById('btn-wall').addEventListener('click', () => runUiAction(async () => {
  const out = await apiRequest('hq3d.openFullscreenWall', {})
  showToast(out?.opened ? `Wall opened: ${out.url}` : out?.error || 'Failed to open wall')
}))

// Intent Modal [K]
const intentModal = document.getElementById('intent-modal')
document.getElementById('btn-intent').addEventListener('click', openIntentModal)
document.getElementById('close-intent').addEventListener('click', () => intentModal.classList.remove('open'))
document.getElementById('intent-target-type').addEventListener('change', () => {
  if (latestSnap) syncIntentModalTargets(latestSnap)
})
document.getElementById('send-intent').addEventListener('click', () => runUiAction(async () => {
  const targetType = document.getElementById('intent-target-type').value
  const targetId = document.getElementById('intent-target-id').value
  const probePreset = document.getElementById('intent-probe-preset').value
  const intent = document.getElementById('intent-text').value
  const res = await apiRequest('hq3d.rexAction', {
    action: 'commanderIntent',
    targetType,
    botName: targetType === 'host' ? undefined : targetId,
    host: targetType === 'host' ? targetId : undefined,
    probePreset,
    intent
  })
  const outEl = document.getElementById('intent-output')
  outEl.style.display = 'block'
  outEl.textContent = res?.detail || 'Done'
  showToast(res?.ok ? 'Intent dispatched' : res?.detail || 'Dispatch failed')
}))

// Help Modal [?]
const helpModal = document.getElementById('help-modal')
document.getElementById('btn-help').addEventListener('click', () => helpModal.classList.add('open'))
document.getElementById('close-help').addEventListener('click', () => helpModal.classList.remove('open'))

// 1080p Video Recording
let mediaRec = null
const recBtn = document.getElementById('btn-rec')
recBtn.addEventListener('click', () => runUiAction(async () => {
  if (mediaRec && mediaRec.state === 'recording') {
    mediaRec.stop()
    recBtn.textContent = 'REC'
    recBtn.classList.remove('crit')
    return
  }
  if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    showToast('MediaRecorder unavailable in this runtime')
    return
  }
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
  const chosenMime = candidates.find((m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)) || ''
  const stream = canvas.captureStream(30)
  const chunks = []
  mediaRec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream)
  const finalMime = mediaRec.mimeType || chosenMime || 'video/webm'
  const ext = finalMime.includes('mp4') ? 'mp4' : 'webm'
  mediaRec.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data) }
  mediaRec.onstop = async () => {
    try {
      const blob = new Blob(chunks, { type: finalMime })
      const buf = new Uint8Array(await blob.arrayBuffer())
      let bin = ''
      for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192))
      const saved = await apiRequest('hq3d.saveVideo', {
        base64: btoa(bin),
        mimeType: finalMime,
        filename: `cyber-hq-3d-${Date.now()}.${ext}`
      })
      showToast(saved?.saved ? `Saved recording: ${saved.path}` : saved?.error || 'Save failed')
    } catch (err) {
      showToast(`Recording save failed: ${err?.message || err}`)
    }
  }
  mediaRec.start()
  recBtn.textContent = 'STOP'
  recBtn.classList.add('crit')
  showToast('Recording 3D Theater...')
}))

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (e.key === 'Escape') {
      intentModal.classList.remove('open')
      helpModal.classList.remove('open')
    }
    return
  }
  if (e.key === '1') scene.setCameraPreset('overview')
  else if (e.key === '2') scene.setCameraPreset('hangar')
  else if (e.key === '3') scene.setCameraPreset('hosts')
  else if (e.key === '4') scene.setCameraPreset('orbit')
  else if (e.key === '5') scene.setCameraPreset('tour')
  else if (e.key.toLowerCase() === 'f') scene.focusSelected()
  else if (e.key.toLowerCase() === 'r') refreshNow()
  else if (e.key.toLowerCase() === 'm') setActiveView('studio')
  else if (e.key.toLowerCase() === 'w') setActiveView('rex')
  else if (e.key.toLowerCase() === 'k') {
    e.preventDefault()
    openIntentModal()
  } else if (e.key === '?') {
    helpModal.classList.add('open')
  } else if (e.key.toLowerCase() === 't') {
    const order = ['hybrid', 'gundam', 'eva']
    const cur = latestSnap?.themeMode || 'hybrid'
    const next = order[(order.indexOf(cur) + 1) % order.length]
    switchThemeDoctrine(next)
  } else if (e.key === 'Escape') {
    intentModal.classList.remove('open')
    helpModal.classList.remove('open')
  }
})

let activeEventSource = null
window.addEventListener('pagehide', () => {
  try {
    scene?.dispose?.()
  } catch {
    // ignore
  }
  try {
    drawer?.studioState?.preview?.dispose?.()
    if (drawer?.studioState) drawer.studioState.preview = null
  } catch {
    // ignore
  }
  try {
    activeEventSource?.close?.()
    activeEventSource = null
  } catch {
    // ignore
  }
})

function collectBundleSpecsFromSnap(snap) {
  const specs = [
    { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00' },
    { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff' },
    { blueprintId: 'wiki-spire', colorHex: '#38bdf8' },
    { blueprintId: 'memory-cube', colorHex: '#a77bff' },
    { blueprintId: 'skill-cartridge', colorHex: '#10b981' },
    { blueprintId: 'mcp-pylon', colorHex: '#f59e0b' }
  ]
  const squads = snap?.squads || []
  const squadById = new Map(squads.map((s) => [s.id, s]))
  for (const s of squads) {
    specs.push({
      blueprintId: 'squad-beacon',
      colorHex: s.colorHex || '#00f0ff'
    })
  }
  for (const b of snap?.bots || []) {
    const sq = squadById.get(b.squadId)
    specs.push({
      blueprintId: b.blueprintId,
      customModelKey: b.customModelKey || sq?.customModelKey || undefined,
      colorHex: sq?.colorHex || '#00f0ff'
    })
  }
  for (const h of snap?.hosts || []) {
    specs.push({
      blueprintId: 'host-carrier',
      colorHex: h.online ? '#22d3ee' : '#ef4444'
    })
  }
  for (const w of snap?.workers || []) {
    const colorHex =
      w.state === 'working'
        ? '#00ff9d'
        : w.state === 'permission'
          ? '#ffb800'
          : w.state === 'failed'
            ? '#ff2a5f'
            : w.state === 'succeeded'
              ? '#38bdf8'
              : '#64748b'
    specs.push({ blueprintId: 'worker-pod', colorHex })
  }
  return specs
}

// Boot live subscription with parallel Frame-1 GLB bundle prefetch
;(async () => {
  const corePrefetch = scene.preloadModelBundle([
    { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00' },
    { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff' },
    { blueprintId: 'host-carrier', colorHex: '#22d3ee' },
    { blueprintId: 'host-carrier', colorHex: '#ef4444' },
    { blueprintId: 'host-carrier', colorHex: '#38bdf8' },
    { blueprintId: 'host-carrier', colorHex: '#475569' },
    { blueprintId: 'worker-pod', colorHex: '#00ff9d' },
    { blueprintId: 'squad-beacon', colorHex: '#00f0ff' }
  ]).catch(() => undefined)

  try {
    const [snap] = await Promise.all([apiRequest('hq3d.getSnapshot', {}), corePrefetch])
    if (snap) {
      await scene.preloadModelBundle(collectBundleSpecsFromSnap(snap)).catch(() => undefined)
      applySnapshot(snap)
    }
  } catch (err) {
    showToast(`Boot snapshot error: ${err?.message || err}`)
  }

  if (orca && orca.plugin && typeof orca.plugin.on === 'function') {
    orca.plugin.on('hq3d.snapshot', (next) => applySnapshot(next))
  } else if (wallToken) {
    activeEventSource = new EventSource('/api/stream')
    activeEventSource.addEventListener('snapshot', (ev) => {
      try {
        applySnapshot(JSON.parse(ev.data))
      } catch {
        // ignore malformed frame
      }
    })
  }
})()
