import { Scene3D } from './scene3d.mjs'
import { CommandDrawer, esc } from './drawer.mjs'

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
  'hq3d.getBlueprintSource': '/api/sculta/source',
  'hq3d.compileSculta': '/api/sculta/compile',
  'hq3d.exportSculta': '/api/sculta/export',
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
    return orca.plugin.request(method, payload)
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
const armedRexDecisions = new Set()

const canvas = document.getElementById('scene-canvas')
const labelsEl = document.getElementById('scene-labels')
const drawerBody = document.getElementById('drawer-body')
const drawerTabs = document.getElementById('drawer-tabs')

const drawer = new CommandDrawer(drawerBody, drawerTabs, apiRequest, showToast, () => refreshNow())

const scene = new Scene3D(canvas, labelsEl, apiRequest, {
  onSelect: (pick) => {
    document.getElementById('selected-label').textContent = `${String(pick.kind || 'NODE').toUpperCase()} · ${pick.botName || pick.id}`
    drawer.selectEntity(pick)
  },
  onWebGlError: () => {
    document.getElementById('webgl-fallback').classList.add('visible')
  },
  onWebGlRestored: () => {
    document.getElementById('webgl-fallback').classList.remove('visible')
  }
})

function applySnapshot(snap) {
  if (!snap) return
  latestSnap = snap
  document.body.className = `theme-${snap.themeMode || 'hybrid'}`
  for (const b of document.querySelectorAll('#theme-buttons [data-theme]')) {
    b.classList.toggle('active', b.dataset.theme === snap.themeMode)
  }

  const s = snap.summary || {}
  const defconEl = document.getElementById('defcon-badge')
  defconEl.textContent = `DEFCON ${s.defcon ?? 5}`
  defconEl.className = `defcon-badge d${s.defcon ?? 5}`

  document.getElementById('kpi-bots').textContent = `${s.workingBots ?? 0}/${s.totalBots ?? 0}`
  document.getElementById('kpi-hosts').textContent = `${s.onlineHosts ?? 0}/${s.totalHosts ?? 0}`
  document.getElementById('kpi-pods').textContent = `${s.activeWorkers ?? 0}`
  document.getElementById('kpi-ny').textContent = `${s.needsYouCount ?? 0}`
  document.getElementById('kpi-rex').textContent = snap.rex?.rexAvailable ? `${snap.rex.totalSessions}S/${snap.rex.totalBlocks}B` : 'OFF'
  const ko = snap.knowledgeOrbit
  const orbitTotal = (ko?.memory?.botCount ?? 0) + (ko?.skills?.installedCount ?? 0) + (ko?.skills?.globalCount ?? 0) + (ko?.mcp?.globalCount ?? 0)
  document.getElementById('kpi-orbit').textContent = `${orbitTotal}`

  scene.updateSnapshot(snap)
  drawer.setSnapshot(snap)
  renderBottomStrip(snap)
  syncIntentModalTargets(snap)
  if (document.getElementById('rex-modal').classList.contains('open')) {
    renderRexModal(snap)
  }
}

function renderBottomStrip(snap) {
  const feedEl = document.getElementById('ops-feed-list')
  const alertsEl = document.getElementById('alert-desk-list')

  feedEl.innerHTML = (snap.opsFeed || []).slice(0, 14).map((e) => `
    <div class="feed-row">
      <span class="badge ${e.severity === 'crit' ? 'crit' : e.severity === 'warn' ? 'warn' : e.severity === 'ok' ? 'ok' : ''}">${esc(e.category.toUpperCase())}</span>
      <span style="flex:1">${esc(e.message)}</span>
      <span class="badge">${new Date(e.ts).toLocaleTimeString()}</span>
    </div>
  `).join('') || '<span class="badge">No fleet transitions yet</span>'

  const blockedRex = []
  for (const h of snap.hosts || []) {
    for (const b of h.rex?.blocks || []) {
      if (b.oscState === 'blocked') blockedRex.push({ host: h.id, block: b })
    }
  }

  const nyHtml = (snap.needsYou || []).map((ny) => `
    <div class="feed-row">
      <span class="badge warn">NEED ME</span>
      <span style="flex:1"><strong>${esc(ny.bot)}</strong>: ${esc(ny.title)}</span>
      <button class="btn ok" data-open-ny="${esc(ny.bot)}" data-ny-chat="${esc(ny.chatId || '')}" data-ny-ws="${esc(ny.workspaceId || '')}" data-ny-term="${esc(ny.terminalId || '')}">OPEN</button>
    </div>
  `).join('')

  const rexHtml = blockedRex.map(({ host, block }) => {
    const armed = armedRexDecisions.has(block.blockId)
    return `
      <div class="feed-row">
        <span class="badge crit">REX WAIT</span>
        <span style="flex:1">${esc(host)}: ${esc(block.oscTitle || block.label)}</span>
        ${!armed
          ? `<button class="btn warn" data-arm-rex="${esc(block.blockId)}">ARM</button>`
          : `<div class="row">
               <button class="btn ok" data-rex-dec="approve" data-rex-host="${esc(host)}" data-rex-blk="${esc(block.blockId)}">APPROVE</button>
               <button class="btn crit" data-rex-dec="deny" data-rex-host="${esc(host)}" data-rex-blk="${esc(block.blockId)}">DENY</button>
             </div>`
        }
      </div>
    `
  }).join('')

  alertsEl.innerHTML = (nyHtml + rexHtml) || '<span class="badge ok">All clear · 0 Needs You · 0 Blocked Rex terminals</span>'

  for (const el of alertsEl.querySelectorAll('[data-open-ny]')) {
    el.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.openNeedsYou', {
        botName: el.dataset.openNy,
        chatId: el.dataset.nyChat,
        workspaceId: el.dataset.nyWs,
        terminalId: el.dataset.nyTerm
      })
      showToast(res?.detail || 'Opened')
    }))
  }
  for (const el of alertsEl.querySelectorAll('[data-arm-rex]')) {
    el.addEventListener('click', () => {
      armedRexDecisions.add(el.dataset.armRex)
      renderBottomStrip(latestSnap)
    })
  }
  for (const el of alertsEl.querySelectorAll('[data-rex-dec]')) {
    el.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.rexAction', {
        action: 'sendDecision',
        host: el.dataset.rexHost,
        blockId: el.dataset.rexBlk,
        decision: el.dataset.rexDec
      })
      armedRexDecisions.delete(el.dataset.rexBlk)
      showToast(res?.detail || 'Decision sent')
      refreshNow()
    }))
  }
}

function syncIntentModalTargets(snap) {
  const sel = document.getElementById('intent-target-id')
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

function renderRexModal(snap) {
  const body = document.getElementById('rex-modal-body')
  const rex = snap.rex
  if (!rex?.rexAvailable) {
    body.innerHTML = `<div class="card"><span class="badge warn">No live Rex server detected. Mode: ${esc(rex?.mode || 'auto')}</span>
      <button class="btn ok" id="btn-launch-local-rex">+ LAUNCH LOCAL REX SESSION</button></div>`
    body.querySelector('#btn-launch-local-rex')?.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.rexAction', { action: 'launchTerm', host: 'local' })
      showToast(res?.detail || 'Launched')
      refreshNow()
    }))
    return
  }
  const savingsLabel = rex.tokenSavingsPct != null ? `~${rex.tokenSavingsPct}%` : 'N/A'
  body.innerHTML = `
    <div class="row">
      <span class="badge ok">SESSIONS: ${rex.totalSessions}</span>
      <span class="badge">BLOCKS: ${rex.totalBlocks}</span>
      <span class="badge">RESTORE TRUST: ${rex.restorePct ?? 0}%</span>
      <span class="badge ok">TOKEN SAVINGS: ${savingsLabel}</span>
    </div>
    ${(snap.hosts || []).filter((h) => h.rex?.available).map((h) => `
      <div class="card">
        <div class="card-title">
          <span>${esc(h.label)} (${h.rex.sessionCount}S / ${h.rex.blockCount}B)</span>
          <button class="btn ok" data-rex-new="${esc(h.id)}">+ REX TERM</button>
        </div>
        ${(h.rex.blocks || []).slice(0, 8).map((b) => `
          <div class="feed-row">
            <span>${esc(b.label)} · ${esc(b.oscState || 'idle')}</span>
            <button class="btn" data-rex-open="${esc(b.sessionId)}" data-rex-blk="${esc(b.blockId)}" data-rex-h="${esc(h.id)}">ATTACH</button>
          </div>
        `).join('')}
      </div>
    `).join('')}
  `
  for (const el of body.querySelectorAll('[data-rex-new]')) {
    el.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.rexAction', { action: 'launchTerm', host: el.dataset.rexNew })
      showToast(res?.detail || 'Launched')
      refreshNow()
    }))
  }
  for (const el of body.querySelectorAll('[data-rex-open]')) {
    el.addEventListener('click', () => runUiAction(async () => {
      const res = await apiRequest('hq3d.rexAction', {
        action: 'openSession',
        host: el.dataset.rexH,
        sessionId: el.dataset.rexOpen,
        blockId: el.dataset.rexBlk
      })
      showToast(res?.detail || 'Attached')
    }))
  }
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
  if (latestSnap) latestSnap.themeMode = next
  document.body.className = `theme-${next}`
  for (const b of document.querySelectorAll('#theme-buttons [data-theme]')) {
    b.classList.toggle('active', b.dataset.theme === next)
  }
  scene.applyDoctrine(next)
  runUiAction(async () => {
    await apiRequest('hq3d.setThemeMode', { themeMode: next })
    refreshNow()
  })
}

// Wire HUD controls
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
document.getElementById('btn-refresh').addEventListener('click', () => refreshNow())
document.getElementById('btn-forge').addEventListener('click', () => {
  document.getElementById('command-drawer').classList.remove('collapsed')
  drawer.setTab('forge')
})
document.getElementById('btn-toggle-drawer').addEventListener('click', () => {
  document.getElementById('command-drawer').classList.toggle('collapsed')
  setTimeout(() => scene.handleResize(), 200)
})
document.getElementById('btn-toggle-bottom').addEventListener('click', () => {
  document.getElementById('hud-bottom').classList.toggle('collapsed')
  setTimeout(() => scene.handleResize(), 150)
})
document.getElementById('btn-wall').addEventListener('click', () => runUiAction(async () => {
  const out = await apiRequest('hq3d.openFullscreenWall', {})
  showToast(out?.opened ? `Wall opened: ${out.url}` : out?.error || 'Failed to open wall')
}))

// Intent Modal [K]
const intentModal = document.getElementById('intent-modal')
document.getElementById('btn-intent').addEventListener('click', () => {
  if (latestSnap) syncIntentModalTargets(latestSnap)
  intentModal.classList.add('open')
})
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

// Rex Modal [W]
const rexModal = document.getElementById('rex-modal')
document.getElementById('btn-rex-modal').addEventListener('click', () => {
  if (latestSnap) renderRexModal(latestSnap)
  rexModal.classList.add('open')
})
document.getElementById('close-rex').addEventListener('click', () => rexModal.classList.remove('open'))

// 1080p Recording with MIME negotiation & safe error handling
let mediaRec = null
const recBtn = document.getElementById('btn-rec')
recBtn.addEventListener('click', () => runUiAction(async () => {
  if (mediaRec && mediaRec.state === 'recording') {
    mediaRec.stop()
    recBtn.textContent = 'REC 1080P'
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
  recBtn.textContent = 'STOP REC'
  recBtn.classList.add('crit')
  showToast('Recording 3D Command Theater...')
}))

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (e.key === 'Escape') {
      intentModal.classList.remove('open')
      rexModal.classList.remove('open')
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
  else if (e.key.toLowerCase() === 'm') {
    document.getElementById('command-drawer').classList.remove('collapsed')
    drawer.setTab('forge')
  } else if (e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (latestSnap) syncIntentModalTargets(latestSnap)
    intentModal.classList.add('open')
  } else if (e.key.toLowerCase() === 'w') {
    if (latestSnap) renderRexModal(latestSnap)
    rexModal.classList.add('open')
  } else if (e.key.toLowerCase() === 't') {
    const order = ['hybrid', 'gundam', 'eva']
    const cur = latestSnap?.themeMode || 'hybrid'
    const next = order[(order.indexOf(cur) + 1) % order.length]
    switchThemeDoctrine(next)
  } else if (e.key === 'Escape') {
    intentModal.classList.remove('open')
    rexModal.classList.remove('open')
  }
})

// Boot live subscription
;(async () => {
  try {
    const snap = await apiRequest('hq3d.getSnapshot', {})
    applySnapshot(snap)
  } catch (err) {
    showToast(`Boot snapshot error: ${err?.message || err}`)
  }

  if (orca && orca.plugin && typeof orca.plugin.on === 'function') {
    orca.plugin.on('hq3d.snapshot', (next) => applySnapshot(next))
  } else if (wallToken) {
    const es = new EventSource('/api/stream')
    es.addEventListener('snapshot', (ev) => {
      try {
        applySnapshot(JSON.parse(ev.data))
      } catch {
        // ignore malformed frame
      }
    })
  }
})()
