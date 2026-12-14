import { ForgePreview3D } from './scene3d.mjs'

const SQUAD_COLORS = [
  ['cyan', '#00f0ff'],
  ['sky', '#38bdf8'],
  ['cobalt', '#3b82f6'],
  ['indigo', '#6366f1'],
  ['violet', '#a77bff'],
  ['magenta', '#ff2a85'],
  ['rose', '#fb7185'],
  ['crimson', '#ef4444'],
  ['orange', '#ff7b00'],
  ['amber', '#ffb800'],
  ['lime', '#a3ff12'],
  ['emerald', '#00ff9d']
]

const STARTER_FORGE_SCRIPT = `def leg_geo(xs) = loft([(0.00, [(xs*0.24-0.14,-0.21),(xs*0.24+0.14,-0.21),(xs*0.24+0.13,0.16),(xs*0.24-0.13,0.16)]), (0.14, [(xs*0.24-0.12,-0.14),(xs*0.24+0.12,-0.14),(xs*0.24+0.12,0.13),(xs*0.24-0.12,0.13)]), (0.48, [(xs*0.24-0.13,-0.15),(xs*0.24+0.13,-0.15),(xs*0.24+0.13,0.13),(xs*0.24-0.13,0.13)]), (0.78, [(xs*0.24-0.15,-0.15),(xs*0.24+0.15,-0.15),(xs*0.24+0.15,0.15),(xs*0.24-0.15,0.15)])])

leg_l = leg_geo(-1) | add(box(0.18, 0.09, 0.20, at=(-0.24, -0.15, 0.48))) | bevel(sharp, 0.012, segs=2) | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)
leg_r = leg_geo(1) | add(box(0.18, 0.09, 0.20, at=(0.24, -0.15, 0.48))) | bevel(sharp, 0.012, segs=2) | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)

pelvis = loft([(0.78, [(-0.34,-0.16),(0.34,-0.16),(0.34,0.16),(-0.34,0.16)]), (1.02, [(-0.28,-0.14),(0.28,-0.14),(0.28,0.14),(-0.28,0.14)])])
  | add(box(0.22, 0.10, 0.20, at=(-0.20, -0.15, 0.90)))
  | add(box(0.22, 0.10, 0.20, at=(0.20, -0.15, 0.90)))
  | add(box(0.14, 0.12, 0.22, at=(0.0, -0.16, 0.90)))
  | bevel(sharp, 0.014, segs=2)
  | mat("gunmetal_frame", color=(0.20, 0.24, 0.31), metallic=0.84, roughness=0.28)

torso = loft([(1.02, [(-0.28,-0.16),(0.28,-0.16),(0.28,0.16),(-0.28,0.16)]), (1.48, [(-0.40,-0.22),(0.40,-0.22),(0.40,0.22),(-0.40,0.22)])])
  | add(box(0.84, 0.32, 0.22, at=(0.0, 0.0, 1.37)))
  | add(box(0.46, 0.12, 0.32, at=(0.0, 0.18, 1.30)))
  | cut(box(0.24, 0.09, 0.14, at=(0.0, -0.205, 1.28)))
  | bevel(sharp, 0.014, segs=2)
  | mat("squad_accent", color=(0.00, 0.94, 1.00), metallic=0.62, roughness=0.24)

psycho_core = box(0.20, 0.055, 0.11, at=(0.0, -0.1875, 1.28))
  | bevel(sharp, 0.008, segs=2)
  | mat("psycho_visor", color=(0.00, 0.94, 1.00), metallic=0.20, roughness=0.10, emissive=(0.00, 0.89, 0.95), emissive_strength=2.2)

collar = box(0.44, 0.24, 0.07, z0=1.48)
  | bevel(sharp, 0.008, segs=2)
  | mat("gold_vfin", color=(0.96, 0.78, 0.22), metallic=0.90, roughness=0.18)

_pauldron = box(0.32, 0.34, 0.28) | bevel(sharp, 0.016, segs=2) | mat("squad_accent", color=(0.00, 0.94, 1.00), metallic=0.62, roughness=0.24)
pauldrons = inst(_pauldron, at=[(-0.58, 0.0, 1.40), (0.58, 0.0, 1.40)], group="rx00/shoulders")

_arm = box(0.19, 0.21, 0.50) | bevel(sharp, 0.012, segs=2) | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)
arms = inst(_arm, at=[(-0.58, 0.0, 1.01), (0.58, 0.0, 1.01)], group="rx00/arms")

shield = extrude2d([(-0.18,-0.44),(0.18,-0.44),(0.22,0.44),(-0.22,0.44)], -0.045, 0.045)
  | rot(0, 90, 0)
  | move(-0.72, -0.02, 1.02)
  | bevel(sharp, 0.012, segs=2)
  | mat("squad_accent", color=(0.00, 0.94, 1.00), metallic=0.62, roughness=0.24)

backpack = box(0.46, 0.24, 0.34, at=(0.0, 0.36, 1.30))
  | bevel(sharp, 0.015, segs=2)
  | mat("gunmetal_frame", color=(0.20, 0.24, 0.31), metallic=0.84, roughness=0.28)

wing_l = extrude2d([(-0.96,0.32),(-0.23,0.26),(-0.23,0.44),(-1.06,0.58)], 1.24, 1.44)
  | bevel(sharp, 0.01, segs=2)
  | mat("fin_funnels", color=(0.00, 0.94, 1.00), metallic=0.66, roughness=0.22, emissive=(0.00, 0.89, 0.95), emissive_strength=0.45)

wing_r = extrude2d([(0.23,0.26),(0.96,0.32),(1.06,0.58),(0.23,0.44)], 1.24, 1.44)
  | bevel(sharp, 0.01, segs=2)
  | mat("fin_funnels", color=(0.00, 0.94, 1.00), metallic=0.66, roughness=0.22, emissive=(0.00, 0.89, 0.95), emissive_strength=0.45)

_vernier = revolve([(0.02, 0.0), (0.09, 0.02), (0.06, 0.16), (0.02, 0.16)], segs=18) | smooth(35) | mat("gold_vfin", color=(0.94, 0.76, 0.24), metallic=0.90, roughness=0.20)
verniers = inst(_vernier, at=[(-0.14, 0.36, 0.97), (0.14, 0.36, 0.97)], group="rx00/thrusters")

neck = cyl(0.09, 0.06, segs=16, z0=1.55) | mat("gunmetal_frame", color=(0.20, 0.24, 0.31), metallic=0.84, roughness=0.28)

helmet = loft([(1.61, [(-0.16,-0.16),(0.16,-0.16),(0.16,0.16),(-0.16,0.16)]), (1.92, [(-0.14,-0.14),(0.14,-0.14),(0.14,0.14),(-0.14,0.14)])])
  | add(box(0.09, 0.24, 0.07, at=(0.0, 0.0, 1.94)))
  | cut(box(0.22, 0.09, 0.09, at=(0.0, -0.14, 1.76)))
  | bevel(sharp, 0.012, segs=2)
  | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)

visor = box(0.20, 0.035, 0.07, at=(0.0, -0.125, 1.76))
  | mat("psycho_visor", color=(0.00, 0.94, 1.00), metallic=0.20, roughness=0.10, emissive=(0.00, 0.89, 0.95), emissive_strength=2.3)

vfin = extrude2d([(0,0),(0.54,0.25),(0.50,0.33),(0,0.10),(-0.50,0.33),(-0.54,0.25)], 0.0, 0.04)
  | rot(90, 0, 0)
  | move(0, -0.165, 1.84)
  | bevel(sharp, 0.004)
  | mat("gold_vfin", color=(0.96, 0.78, 0.22), metallic=0.90, roughness=0.18)`

function encodeUtf8Base64(str) {
  const bytes = new TextEncoder().encode(String(str ?? ''))
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(bin)
}

function cssEsc(val) {
  if (typeof globalThis.CSS !== 'undefined' && typeof globalThis.CSS.escape === 'function') {
    return globalThis.CSS.escape(String(val ?? ''))
  }
  return String(val ?? '').replace(/[^A-Za-z0-9_-]/g, (c) => `\\${c}`)
}

const STUDIO_SNIPPETS = [
  ['Beveled Box', 'part = box(1.0, 0.8, 0.4, z0=0) | bevel(top_rim, 0.04, segs=2) | mat("alloy", color=(0.2, 0.7, 0.95), metallic=0.82, roughness=0.24)'],
  ['Loft Hull', 'hull = loft([(0.0, [(-0.3,-0.2),(0.3,-0.2),(0.3,0.2),(-0.3,0.2)]), (0.8, [(-0.45,-0.28),(0.45,-0.28),(0.45,0.28),(-0.45,0.28)])]) | bevel(sharp, 0.02, segs=2)'],
  ['Revolve Bell', 'bell = revolve([(0.02, 0.0), (0.28, 0.05), (0.16, 0.45), (0.02, 0.45)], segs=28) | smooth(35)'],
  ['Radial Inst', '_fin = box(0.06, 0.25, 0.4) | bevel(sharp, 0.008)\nfins = inst(_fin, at=[(cos(i*90)*0.4, sin(i*90)*0.4, 0.2) for i in range(4)], group="assy/fins")'],
  ['Shelled Case', 'case = box(120, 80, 30, z0=0) | bevel(vertical, 5, segs=3) | shell(2.5, open_top=true)']
]

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function downloadBase64File(b64, filename, mimeType) {
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  const blob = new Blob([arr], { type: mimeType || 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function renderWikiTreeNodes(nodes, depth = 0) {
  if (!Array.isArray(nodes) || nodes.length === 0) return ''
  return nodes
    .map((n) => {
      const pad = depth * 12
      const kids = Array.isArray(n.children) && n.children.length > 0 ? renderWikiTreeNodes(n.children, depth + 1) : ''
      return `
        <div class="feed-row" style="padding-left:${pad + 6}px">
          <span>${depth > 0 ? '└ ' : ''}${esc(n.title || n.id)}${n.kind ? ` <span class="badge">${esc(n.kind)}</span>` : ''}</span>
          <button class="btn sm" data-wiki-read="${esc(n.id)}">Read</button>
        </div>
        ${kids}
      `
    })
    .join('')
}

function meterBarHtml(label, pct, detail = '') {
  const val = Math.max(0, Math.min(100, Math.round(pct || 0)))
  const cls = val >= 88 ? 'over' : val >= 70 ? 'warn' : ''
  return `
    <div class="metric-line">
      <div class="metric-label"><span>${esc(label)}</span><span>${esc(detail || `${val}%`)}</span></div>
      <div class="meter ${cls}"><span style="width:${val}%"></span></div>
    </div>
  `
}

export function isSquadBlocked(sq, snap) {
  if (!sq || !snap) return false
  const ids = new Set(sq.botIds || [])
  const names = new Set((snap.bots || []).filter((b) => ids.has(b.id)).map((b) => b.name))
  const workers = (snap.workers || []).filter((w) => w.bot && names.has(w.bot))
  const workerIds = new Set(workers.map((w) => w.id))
  if (workers.some((w) => w.state === 'permission' || w.rexOscState === 'blocked')) return true
  return (snap.hosts || []).some((h) =>
    (h.rex?.blocks || []).some(
      (blk) =>
        blk.oscState === 'blocked' &&
        (names.has(blk.matchedBotName) || workerIds.has(blk.matchedWorkerId))
    )
  )
}

export function renderSquadDockCard(sq, members, hosts, options = {}) {
  const {
    expanded = true,
    folded = false,
    surface = 'fleet',
    blocked = false,
    inlineMode = null,
    draft = '',
    receipts = [],
    allBots = [],
    pending = false,
    selected = false
  } = options

  const color = /^#[0-9a-f]{6}$/i.test(sq.colorHex || '') ? sq.colorHex : '#00e5ff'
  const working = sq.workingCount ?? members.filter((b) => b.state === 'working').length
  const need = sq.needsYouCount ?? members.reduce((sum, b) => sum + (b.needsYouCount || 0), 0)
  const leader = members.find((b) => b.id === sq.leaderBotId) || members[0]

  const hostIds = new Set(
    members
      .flatMap((b) => (b.targetHosts?.length ? b.targetHosts : [b.primaryHost]))
      .filter(Boolean)
  )
  const hostLabels = (hosts || []).filter((h) => hostIds.has(h.id))

  const sorted = [...members].sort((a, b) => Number(b.id === leader?.id) - Number(a.id === leader?.id))
  const bodyId = `dock-${surface}-${encodeURIComponent(sq.id)}`
  const crest = Array.from(String(sq.name || 'S').trim())[0] || 'S'

  const assignableBots = (allBots || []).filter(
    (b) => !(sq.botIds || []).includes(b.id) && (sq.id !== 'squad-command' || b.role === 'copilot')
  )

  let inlineHtml = ''
  if (inlineMode === 'broadcast') {
    inlineHtml = `
      <div class="card" style="padding:8px;gap:6px">
        <div class="row" style="justify-content:space-between">
          <span class="badge">Recipients: ${members.length}</span>
          <button type="button" class="btn sm" data-squad-action="close-inline">Close</button>
        </div>
        <textarea
          class="textarea"
          style="min-height:66px"
          data-squad-draft="${esc(sq.id)}"
          data-dirty-key="dock-bcast-${esc(surface)}-${esc(sq.id)}"
          placeholder="Mission instruction for ${esc(sq.name)} (${members.length} units)..."
        >${esc(draft)}</textarea>
        <div class="row">
          <button type="button" class="btn ok sm" data-squad-action="send-broadcast" ${pending || !members.length ? 'disabled' : ''}>
            ${pending ? 'Sending...' : 'Send Broadcast'}
          </button>
        </div>
        ${receipts.length > 0 ? `
          <div style="display:flex;flex-direction:column;gap:3px">
            ${receipts.map((r) => `
              <div class="feed-row">
                <span class="badge ${r.ok ? 'ok' : 'crit'}">${r.ok ? 'SENT' : 'FAIL'}</span>
                <span style="flex:1">${esc(r.bot)}: ${esc(r.detail)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `
  } else if (inlineMode === 'assign') {
    inlineHtml = `
      <div class="card" style="padding:8px;gap:6px">
        <div class="row" style="justify-content:space-between">
          <span class="badge">${sq.id === 'squad-command' ? 'Copilots Only' : 'Select Bot to Assign'}</span>
          <button type="button" class="btn sm" data-squad-action="close-inline">Close</button>
        </div>
        <div class="row">
          <select class="select" data-squad-assign-select="${esc(sq.id)}" style="flex:1">
            <option value="">Choose Bot...</option>
            ${assignableBots.map((b) => `<option value="${esc(b.id)}">${esc(b.name)} (${esc(b.squadName || 'Unassigned')})</option>`).join('')}
          </select>
          <button type="button" class="btn ok sm" data-squad-action="confirm-assign" ${pending || !assignableBots.length ? 'disabled' : ''}>Assign</button>
        </div>
        ${assignableBots.length === 0 ? '<span class="badge">No eligible Bots outside this Squad</span>' : ''}
      </div>
    `
  }

  return `
    <article
      class="squad-dock-card${selected ? ' is-selected' : ''}"
      data-squad="${esc(sq.id)}"
      data-surface="${esc(surface)}"
      style="--squad:${color}"
    >
      <button
        type="button"
        class="squad-dock-header"
        data-squad-action="disclose"
        aria-expanded="${expanded}"
        aria-controls="${esc(bodyId)}"
      >
        <span class="squad-crest" aria-hidden="true">${esc(crest.toUpperCase())}</span>
        <strong class="squad-name">${esc(sq.name)}</strong>
        <span class="squad-count">${working}/${members.length}</span>
        ${need ? `<span class="badge warn">!${need}</span>` : ''}
        ${blocked ? '<span class="badge crit">BLOCK</span>' : ''}
        <span aria-hidden="true">${expanded ? '&#8722;' : '+'}</span>
      </button>

      <div class="squad-dock-content" id="${esc(bodyId)}" ${expanded ? '' : 'hidden'}>
        <div class="squad-commander">
          <span>Commander</span>
          <strong>${esc(leader?.name || 'Unassigned')}</strong>
        </div>

        ${hostLabels.length > 0 ? `
          <div class="squad-hosts">
            ${hostLabels.map((h) => `
              <button
                type="button"
                class="squad-host-chip"
                data-squad-action="host"
                data-host-id="${esc(h.id)}"
              >${esc(h.label)}</button>
            `).join('')}
          </div>
        ` : ''}

        <div class="squad-members">
          ${sorted.map((b) => `
            <button
              type="button"
              class="squad-member"
              data-squad-action="inspect"
              data-bot-id="${esc(b.id)}"
              data-state="${esc(b.state)}"
              data-alert="${b.needsYouCount > 0}"
              data-leader="${b.id === leader?.id}"
              title="${esc(b.activeSessionTitle ? `${b.name}: ${b.activeSessionTitle}` : b.name)}"
              aria-label="${esc(`${b.name}, ${b.state}, ${b.needsYouCount || 0} pending`)}"
            >
              <span class="member-signal"></span>
              <span class="member-name">${esc(b.name)}</span>
              ${b.id === leader?.id ? '<span class="leader-mark">&#9733;</span>' : ''}
            </button>
          `).join('') || '<span class="badge">No members assigned</span>'}
        </div>

        <div class="squad-actions">
          <button type="button" class="btn" data-squad-action="focus" ${members.length ? '' : 'disabled'}>Focus 3D</button>
          <button type="button" class="btn" data-squad-action="fold" ${members.length ? '' : 'disabled'}>${folded ? 'Expand 3D' : 'Fold 3D'}</button>
          <button type="button" class="btn" data-squad-action="broadcast" ${members.length ? '' : 'disabled'}>Broadcast to Squad</button>
          <button type="button" class="btn" data-squad-action="assign">+ Assign Bot</button>
        </div>

        <div class="squad-inline-editor">${inlineHtml}</div>
      </div>
    </article>
  `
}

export function bindSquadDock(root, handlers) {
  if (!root) return () => {}
  const onClick = (event) => {
    const button = event.target.closest('[data-squad-action]')
    if (!button || !root.contains(button)) return
    const card = button.closest('[data-squad]')
    const id = card?.dataset.squad
    if (!id || button.disabled) return
    const surface = card?.dataset.surface || 'fleet'
    const handler = handlers[button.dataset.squadAction]
    if (handler) {
      handler({ id, surface, button, card, event })
    }
  }
  const onInput = (event) => {
    const textarea = event.target.closest('[data-squad-draft]')
    if (!textarea || !root.contains(textarea)) return
    const id = textarea.dataset.squadDraft
    if (id && handlers.draft) {
      handlers.draft({ id, value: textarea.value, el: textarea })
    }
  }
  root.addEventListener('click', onClick)
  root.addEventListener('input', onInput)
  return () => {
    root.removeEventListener('click', onClick)
    root.removeEventListener('input', onInput)
  }
}

export class CommandDrawer {
  constructor(bodyEl, tabsEl, apiRequest, toastFn, onRefresh, callbacks = {}) {
    this.bodyEl = bodyEl
    this.tabsEl = tabsEl
    this.apiRequest = apiRequest
    this.toast = toastFn
    this.onRefresh = onRefresh
    this.onOpenView = callbacks.onOpenView || (() => {})
    this.onOpenIntent = callbacks.onOpenIntent || (() => {})
    this.onInspectEntity = callbacks.onInspectEntity || ((pick) => this.selectEntity(pick))
    this.onFocusSquad = callbacks.onFocusSquad || (() => {})
    this.onFoldSquad = callbacks.onFoldSquad || (() => {})
    this.onFoldIdle = callbacks.onFoldIdle || (() => {})
    this.onExpandAll = callbacks.onExpandAll || (() => {})
    this.isSquadCollapsed = callbacks.isSquadCollapsed || (() => false)

    this.activeView = 'theater'
    this.activeTab = 'inspect'
    this.fleetSubTab = 'overview'
    this.snap = null
    this.selection = { kind: 'core', id: 'magi-core' }
    this.botDetail = null
    this.botDetailReqSeq = 0
    this.botDetailLoadingId = ''
    this.botDetailFailedId = ''
    this.inspectedWorker = null
    this.wikiState = { tree: null, page: null, search: null, lintOut: '' }
    this.memoryState = { bots: [], matches: null, query: '' }
    this.skillsState = { skills: [], filter: 'all', selectedContent: '', selectedName: '' }
    this.mcpState = { servers: [], botFilter: '' }
    this.studioState = {
      studioId: 'default',
      presetId: 'gundam-command',
      unit: 'm',
      strict: true,
      viewportMode: '3d',
      pngView: 'quad',
      cadEdges: true,
      wireframe: false,
      turntable: true,
      code: STARTER_FORGE_SCRIPT,
      result: null,
      compiling: false,
      openingPreset: false,
      initializedFromServer: false,
      preview: null,
      selectedPart: '',
      assignKind: 'bot',
      assignId: '',
      specTopic: 'core',
      specText: '',
      specOpen: false
    }
    this.armedStopDispatch = ''
    this.armedRexDecisions = new Set()
    this.renamingSquadId = ''
    this.dirtyFields = new Set()
    this.expandedDockCards = new Set()
    this.collapsedDockCards = new Set()
    this.broadcastDrafts = new Map()
    this.broadcastReceipts = new Map()
    this.inlineEditors = new Map()
    this.pendingSquadActions = new Set()

    this.fleetContainer = null
    this.rexContainer = null
    this.studioContainer = null

    this.tabsEl?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]')
      if (!btn) return
      this.setTab(btn.dataset.tab)
    })

    const trackDirty = (root) => {
      root?.addEventListener('input', (e) => {
        const el = e.target
        if (!el) return
        if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return
        if (el.tagName === 'INPUT' && el.type === 'color') return
        const key = el.id || el.dataset?.dirtyKey
        if (key) this.dirtyFields.add(key)
      })
    }
    trackDirty(this.bodyEl)
    this._unbindBodyDock = this.bindDockRoot(this.bodyEl)
  }

  bindDockRoot(root) {
    return bindSquadDock(root, {
      disclose: ({ id, surface }) => {
        const key = `${surface}:${id}`
        const currentlyExpanded = this.isDockCardExpanded(surface, id)
        if (currentlyExpanded) {
          this.expandedDockCards.delete(key)
          this.collapsedDockCards.add(key)
        } else {
          this.collapsedDockCards.delete(key)
          this.expandedDockCards.add(key)
        }
        this.renderActiveSurface()
      },
      focus: ({ id }) => {
        this.onFocusSquad(id)
      },
      fold: ({ id }) => {
        this.onFoldSquad(id)
        this.renderActiveSurface()
      },
      host: ({ button }) => {
        const hostId = button.dataset.hostId
        const h = (this.snap?.hosts || []).find((x) => x.id === hostId)
        if (h) this.onInspectEntity({ kind: 'host', id: h.id, label: h.label })
      },
      inspect: ({ button }) => {
        const botId = button.dataset.botId
        const b = (this.snap?.bots || []).find((x) => x.id === botId)
        if (b) this.onInspectEntity({ kind: 'bot', id: b.id, botName: b.name, squadId: b.squadId })
      },
      broadcast: ({ id, surface }) => {
        const edKey = `${surface}:${id}`
        const next = this.inlineEditors.get(edKey) === 'broadcast' ? null : 'broadcast'
        this.inlineEditors.set(edKey, next)
        this.renderActiveSurface()
      },
      assign: ({ id, surface }) => {
        const edKey = `${surface}:${id}`
        const next = this.inlineEditors.get(edKey) === 'assign' ? null : 'assign'
        this.inlineEditors.set(edKey, next)
        this.renderActiveSurface()
      },
      'close-inline': ({ id, surface }) => {
        this.inlineEditors.delete(`${surface}:${id}`)
        this.renderActiveSurface()
      },
      draft: ({ id, value }) => {
        this.broadcastDrafts.set(id, value)
      },
      'send-broadcast': ({ id, surface }) => this.safeRun(async () => {
        const body = String(this.broadcastDrafts.get(id) || '').trim()
        if (!body) {
          this.toast('Enter a non-empty Squad broadcast message')
          return
        }
        this.pendingSquadActions.add(id)
        this.renderActiveSurface()
        try {
          const res = await this.apiRequest('hq3d.sendBotMessage', {
            targetKind: 'squad',
            targetId: id,
            type: 'handoff',
            subject: 'Squad Mission',
            body
          })
          const receipts = Array.isArray(res?.receipts) ? res.receipts : []
          this.broadcastReceipts.set(id, receipts)
          if (res?.ok) {
            this.broadcastDrafts.delete(id)
            this.dirtyFields.delete(`dock-bcast-${surface}-${id}`)
            this.toast('Squad broadcast sent')
          } else {
            this.toast('Partial or failed Squad broadcast — draft preserved')
          }
        } finally {
          this.pendingSquadActions.delete(id)
          this.renderActiveSurface()
        }
      }),
      'confirm-assign': ({ id, surface, card }) => this.safeRun(async () => {
        const selEl = card.querySelector(`[data-squad-assign-select="${cssEsc(id)}"]`)
        const botId = selEl?.value || ''
        if (!botId) {
          this.toast('Select a Bot to assign')
          return
        }
        this.pendingSquadActions.add(id)
        this.renderActiveSurface()
        try {
          const res = await this.apiRequest('hq3d.manageSquad', {
            action: 'assignBot',
            squadId: id,
            botId
          })
          if (res?.ok) {
            this.inlineEditors.delete(`${surface}:${id}`)
            this.toast(res.detail || 'Assigned Bot')
            this.onRefresh()
          } else {
            this.toast(res?.detail || 'Assignment rejected')
          }
        } finally {
          this.pendingSquadActions.delete(id)
          this.renderActiveSurface()
        }
      })
    })
  }

  isDockCardExpanded(surface, squadId) {
    const key = `${surface}:${squadId}`
    if (this.expandedDockCards.has(key)) return true
    if (this.collapsedDockCards.has(key)) return false
    if (surface === 'fleet' || surface === 'inspector') return true
    if (surface === 'manage') {
      const sq = (this.snap?.squads || []).find((s) => s.id === squadId)
      const isSelected =
        (this.selection?.kind === 'squad' && this.selection.id === squadId) ||
        (this.selection?.kind === 'bot' && this.selection.squadId === squadId)
      const hasAttention = Boolean(sq && ((sq.needsYouCount || 0) > 0 || isSquadBlocked(sq, this.snap)))
      return Boolean(isSelected || hasAttention)
    }
    return false
  }

  bindViewContainers({ fleetEl, rexEl, studioEl }) {
    this.fleetContainer = fleetEl
    this.rexContainer = rexEl
    this.studioContainer = studioEl
    if (fleetEl && !this._unbindFleetDock) {
      this._unbindFleetDock = this.bindDockRoot(fleetEl)
    }
    for (const el of [fleetEl, rexEl]) {
      el?.addEventListener('input', (e) => {
        const target = e.target
        if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) return
        if (target.type === 'color') return
        const key = target.id || target.dataset?.dirtyKey
        if (key) this.dirtyFields.add(key)
      })
    }
  }

  setActiveView(view) {
    this.activeView = view
    this.dirtyFields.clear()
    if (view !== 'studio' && this.studioState.preview) {
      this.studioState.preview.dispose()
      this.studioState.preview = null
    }
    if (view === 'fleet') {
      if (this.fleetSubTab === 'wiki' || this.fleetSubTab === 'memory' || this.fleetSubTab === 'skills' || this.fleetSubTab === 'mcp') {
        this.loadTabData(this.fleetSubTab)
      }
      this.renderFleetView()
    } else if (view === 'rex') {
      this.renderRexView()
    } else if (view === 'studio') {
      if (!this.studioState.openingPreset && !this.studioState.result && !this.studioState.compiling) {
        if (!this.studioState.initializedFromServer) {
          this.studioState.initializedFromServer = true
          const pid = this.studioState.presetId || 'gundam-command'
          void this.apiRequest('hq3d.getBlueprintSource', { presetId: pid, blueprintId: pid })
            .then((src) => {
              if (src?.ok && src.code && !this.studioState.result) {
                this.studioState.code = src.code
                this.studioState.unit = src.unit || 'm'
              }
            })
            .catch(() => undefined)
            .finally(() => {
              if (!this.studioState.result && !this.studioState.compiling) {
                void this.runStudioEval({ replace: true })
              }
            })
        } else {
          this.runStudioEval({ replace: true })
        }
      }
      if (!this.studioState.specText) {
        this.loadStudioSpec('core')
      }
      this.renderStudioView()
    } else {
      this.render()
    }
  }

  async safeRun(fn) {
    try {
      await fn()
    } catch (err) {
      this.toast(`Action failed: ${err?.message || err}`)
    }
  }

  setTab(tab) {
    this.activeTab = tab
    this.dirtyFields.clear()
    this.renamingSquadId = ''
    this.botDetailFailedId = ''
    for (const el of this.tabsEl?.querySelectorAll('[data-tab]') || []) {
      el.classList.toggle('active', el.dataset.tab === tab)
    }
    this.loadTabData(tab)
    this.render()
  }

  setSnapshot(nextSnap) {
    const blueprints =
      Array.isArray(nextSnap?.blueprints) && nextSnap.blueprints.length > 0
        ? nextSnap.blueprints
        : this.snap?.blueprints || []
    const studioPresets =
      Array.isArray(nextSnap?.studioPresets) && nextSnap.studioPresets.length > 0
        ? nextSnap.studioPresets
        : this.snap?.studioPresets || []
    const snap = { ...nextSnap, blueprints, studioPresets }
    this.snap = snap
    if (!this.selection?.id) {
      this.selection = { kind: 'core', id: 'magi-core' }
    }
    if (
      (this.activeTab === 'wiki' || (this.activeView === 'fleet' && this.fleetSubTab === 'wiki')) &&
      snap?.config?.llmWikiHubId &&
      (!this.wikiState.tree || (!this.wikiState.tree.available && this.wikiState.tree.hubId !== snap.config.llmWikiHubId))
    ) {
      this.loadTabData('wiki')
    }
    const ae = document.activeElement
    const isEditing = Boolean(
      ae &&
        (this.bodyEl?.contains(ae) || this.fleetContainer?.contains(ae) || this.rexContainer?.contains(ae)) &&
        (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')
    )
    if (isEditing || this.dirtyFields.size > 0 || Boolean(this.renamingSquadId) || [...this.inlineEditors.values()].some(Boolean)) {
      return
    }
    if (this.activeView === 'theater') this.render()
    else if (this.activeView === 'fleet') this.renderFleetView()
    else if (this.activeView === 'rex') this.renderRexView()
  }

  selectEntity(pick) {
    this.selection = pick || { kind: 'core', id: 'magi-core' }
    this.botDetailFailedId = ''
    this.inspectedWorker = null
    if (pick?.kind === 'knowledge' && pick.tab) {
      this.setTab(pick.tab)
      return
    }
    this.setTab('inspect')
  }

  async openInForge({ kind, id, blueprintId, customModelKey, colorHex, presetId }) {
    this.studioState.assignKind = kind || 'bot'
    this.studioState.assignId = id || ''
    if (blueprintId) this.studioState.presetId = blueprintId
    if (presetId) this.studioState.presetId = presetId
    this.studioState.selectedPart = ''
    this.studioState.txMessage = ''
    this.studioState.result = null
    this.studioState.openingPreset = true
    try {
      await this.safeRun(async () => {
        const src = await this.apiRequest('hq3d.getBlueprintSource', { blueprintId, customModelKey, colorHex, presetId })
        if (src?.ok && src.code) {
          this.studioState.code = src.code
          this.studioState.unit = src.unit || 'm'
          this.studioState.initializedFromServer = true
        }
      })
      this.onOpenView('studio')
      await this.runStudioEval({ replace: true })
    } finally {
      this.studioState.openingPreset = false
    }
  }

  async runStudioEval(extra = {}) {
    if (this.studioState.compiling) return
    this.studioState.compiling = true
    if (this.activeView === 'studio') this.renderStudioView()
    try {
      const out = await this.apiRequest('hq3d.studioAction', {
        action: 'eval',
        studioId: this.studioState.studioId,
        code: this.studioState.code,
        strict: this.studioState.strict,
        replace: Boolean(extra.replace),
        unit: this.studioState.unit,
        part: this.studioState.selectedPart || undefined,
        includePng: this.studioState.viewportMode === 'png' || extra.includePng,
        includeSvg: this.studioState.viewportMode === 'svg' || extra.includeSvg,
        view: this.studioState.pngView,
        size: 768
      })
      this.studioState.result = out
      if (out?.sync?.last_part && !this.studioState.selectedPart) {
        this.studioState.selectedPart = out.sync.last_part
      }
    } catch (err) {
      this.studioState.result = { ok: false, studioId: this.studioState.studioId, error: err?.message || String(err) }
    } finally {
      this.studioState.compiling = false
      if (this.activeView === 'studio') this.renderStudioView()
    }
  }

  async loadStudioSpec(topic) {
    this.studioState.specTopic = topic || 'core'
    try {
      const res = await this.apiRequest('hq3d.studioSpec', { topic: this.studioState.specTopic })
      this.studioState.specText = res?.ok ? res.spec : res?.error || 'Spec unavailable'
      if (this.activeView === 'studio') this.renderStudioView()
    } catch (err) {
      this.studioState.specText = err?.message || String(err)
    }
  }

  async loadTabData(tab) {
    try {
      if (tab === 'inspect' && this.selection?.kind === 'bot') {
        const botId = this.selection.id
        if (!botId || this.botDetailLoadingId === botId) return
        const reqSeq = ++this.botDetailReqSeq
        this.botDetailLoadingId = botId
        try {
          const res = await this.apiRequest('hq3d.getBotDetail', {
            botId: this.selection.id,
            botName: this.selection.botName
          })
          if (reqSeq !== this.botDetailReqSeq) return
          if (!res || res.ok === false) {
            this.botDetailFailedId = botId
            return
          }
          this.botDetailFailedId = ''
          this.botDetail = res
          if (this.activeView === 'theater') this.render()
        } catch (err) {
          this.botDetailFailedId = botId
          throw err
        } finally {
          if (this.botDetailLoadingId === botId) this.botDetailLoadingId = ''
        }
      } else if (tab === 'wiki') {
        const cfgHub = this.snap?.config?.llmWikiHubId || ''
        if (!this.wikiState.tree || !this.wikiState.tree.available || (cfgHub && this.wikiState.tree.hubId !== cfgHub)) {
          try {
            this.wikiState.tree = await this.apiRequest('hq3d.wikiQuery', { action: 'tree', hubId: cfgHub })
          } catch (err) {
            this.wikiState.tree = { available: false, hubId: cfgHub, nodes: [], reason: err?.message || String(err) }
          }
          this.renderActiveSurface()
        }
      } else if (tab === 'memory') {
        const res = await this.apiRequest('hq3d.memoryQuery', { action: 'list' })
        this.memoryState.bots = res?.bots || []
        this.renderActiveSurface()
      } else if (tab === 'skills') {
        const res = await this.apiRequest('hq3d.skillsQuery', { action: 'list' })
        this.skillsState.skills = res?.skills || []
        this.renderActiveSurface()
      } else if (tab === 'mcp') {
        const res = await this.apiRequest('hq3d.mcpQuery', { action: 'list', botName: this.mcpState.botFilter || undefined })
        this.mcpState.servers = res?.servers || []
        this.renderActiveSurface()
      }
    } catch (err) {
      this.toast(`Load error: ${err?.message || err}`)
    }
  }

  renderActiveSurface() {
    if (this.activeView === 'theater') this.render()
    else if (this.activeView === 'fleet') this.renderFleetView()
  }

  render() {
    if (!this.snap) {
      this.bodyEl.innerHTML = '<div class="card"><div class="card-title">BOOTING COMMAND MATRIX...</div></div>'
      return
    }
    switch (this.activeTab) {
      case 'inspect':
        this.renderInspect(this.bodyEl)
        break
      case 'bots':
        this.renderBotsTeams(this.bodyEl)
        break
      case 'wiki':
        this.renderWiki(this.bodyEl)
        break
      case 'memory':
        this.renderMemory(this.bodyEl)
        break
      case 'skills':
        this.renderSkills(this.bodyEl)
        break
      case 'mcp':
        this.renderMcp(this.bodyEl)
        break
    }
  }

  renderInspect(targetEl) {
    const sel = this.selection || { kind: 'core', id: 'magi-core' }

    if (sel.kind === 'worker') {
      const w = (this.snap.workers || []).find((x) => x.id === sel.id)
      if (!w) {
        targetEl.innerHTML = '<div class="card">Worker pod is no longer active.</div>'
        return
      }
      const inspOut = this.inspectedWorker && this.inspectedWorker.dispatchId === w.dispatchId ? this.inspectedWorker.raw : null
      targetEl.innerHTML = `
        <div class="card">
          <div class="card-title">
            <span>WORKER POD · ${esc(w.title)}</span>
            <span class="badge ${w.state === 'working' ? 'ok' : w.state === 'failed' ? 'crit' : 'warn'}">${esc(w.state.toUpperCase())}${w.stalled ? ' · STALLED' : ''}</span>
          </div>
          <div class="row">
            <span class="badge">HOST: ${esc(w.host)}</span>
            <span class="badge">AGENT: ${esc(w.agent)}</span>
            ${w.branch ? `<span class="badge">BRANCH: ${esc(w.branch)}</span>` : ''}
            ${w.bot ? `<span class="badge ok">BOT: ${esc(w.bot)}</span>` : '<span class="badge">UNATTRIBUTED</span>'}
          </div>
          ${w.workspacePath ? `<div class="badge">${esc(w.workspacePath)}</div>` : ''}
          ${w.dispatchId ? `<div class="badge">DISPATCH: ${esc(w.dispatchId)}</div>` : ''}
          <div class="row">
            ${w.workspaceId ? `<button class="btn" id="btn-worker-open-ws">Open Workspace</button>` : ''}
            ${w.dispatchId ? `<button class="btn ok" id="btn-worker-inspect">Inspect Worker</button>` : ''}
            ${w.dispatchId ? `<button class="btn crit" id="btn-worker-stop">${this.armedStopDispatch === w.dispatchId ? 'Confirm Stop' : 'Stop Worker'}</button>` : ''}
            ${w.bot ? `<button class="btn" id="btn-worker-goto-bot">Bot: ${esc(w.bot)}</button>` : ''}
          </div>
          ${inspOut ? `<pre class="pre-box">${esc(JSON.stringify(inspOut, null, 2))}</pre>` : ''}
        </div>
      `
      targetEl.querySelector('#btn-worker-open-ws')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openSession', { workspaceId: w.workspaceId, terminalId: w.terminalId })
        this.toast(res?.detail || 'Opened workspace')
      }))
      targetEl.querySelector('#btn-worker-inspect')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.inspectWorker', { dispatchId: w.dispatchId })
        if (res?.ok && res.raw) {
          this.inspectedWorker = { dispatchId: w.dispatchId, raw: res.raw }
          this.render()
        }
        this.toast(res?.ok ? 'Worker inspected' : res?.detail || 'Failed')
      }))
      targetEl.querySelector('#btn-worker-stop')?.addEventListener('click', () => this.safeRun(async () => {
        if (this.armedStopDispatch !== w.dispatchId) {
          this.armedStopDispatch = w.dispatchId
          this.render()
          return
        }
        this.armedStopDispatch = ''
        const res = await this.apiRequest('hq3d.stopWorker', { dispatchId: w.dispatchId, confirm: true })
        this.toast(res?.detail || 'Stop requested')
        this.onRefresh()
      }))
      targetEl.querySelector('#btn-worker-goto-bot')?.addEventListener('click', () => {
        const b = this.snap.bots.find((x) => x.name === w.bot)
        if (b) this.selectEntity({ kind: 'bot', id: b.id, botName: b.name })
      })
      return
    }

    if (sel.kind === 'bot') {
      const bot = this.snap.bots.find((b) => b.id === sel.id || b.name === sel.botName) || this.snap.bots[0]
      if (!bot) {
        targetEl.innerHTML = '<div class="card">No Bots discovered yet. Switch to Squads to propose one.</div>'
        return
      }
      const det = this.botDetail?.bot?.id === bot.id ? this.botDetail : null
      if (!det && this.botDetailLoadingId !== bot.id && this.botDetailFailedId !== bot.id) {
        this.loadTabData('inspect')
      }
      const squad = this.snap.squads.find((s) => s.id === bot.squadId)
      const workers = this.snap.workers.filter((w) => w.bot === bot.name)

      targetEl.innerHTML = `
        <div class="card">
          <div class="card-title">
            <span>MECHA UNIT · ${esc(bot.name)}</span>
            <span class="badge ${bot.state === 'working' ? 'ok' : ''}">${esc(bot.state.toUpperCase())}</span>
          </div>
          ${bot.activeSessionTitle ? `<div class="bot-task-summary">${esc(bot.activeSessionTitle)}</div>` : ''}
          <div class="row">
            <span class="badge">Squad: ${esc(squad?.name || bot.squadName)}</span>
            <span class="badge">Chassis: ${esc(bot.blueprintId)}</span>
            <span class="badge">Agent: ${esc(bot.agent)}</span>
          </div>
          <div class="row">
            <button class="btn ok" id="btn-open-bot-orca">Open in Orca</button>
            <button class="btn" id="btn-bot-rex-term">+ Rex Term</button>
            <button class="btn" id="btn-bot-to-forge">Edit in Studio</button>
          </div>
        </div>

        <div class="card">
          <div class="card-title"><span>DISPATCH HANDOFF / QUESTION</span></div>
          <div class="row">
            <select class="select" id="bot-msg-type" style="width:110px">
              <option value="handoff">Handoff</option>
              <option value="question">Question</option>
            </select>
            <input class="input" id="bot-msg-subject" placeholder="Subject..." style="flex:1" />
          </div>
          <textarea class="textarea" id="bot-msg-body" style="min-height:64px" placeholder="Mission details..."></textarea>
          <button class="btn ok" id="btn-send-bot-msg">Send via Orca Kernel</button>
        </div>

        <div class="card">
          <div class="card-title">
            <span>SOUL.MD (PATH-JAILED)</span>
            <button class="btn ok" id="btn-save-soul">Save SOUL.md</button>
          </div>
          <textarea class="textarea" id="bot-soul-editor">${esc(det?.soulMd || '')}</textarea>
        </div>

        <div class="card">
          <div class="card-title"><span>LIVE CHATS (${det?.chats?.length ?? 0})</span></div>
          ${(det?.chats || []).slice(0, 5).map((c) => `
            <div class="feed-row">
              <span>${esc(c.title)}</span>
              <button class="btn sm" data-open-chat="${esc(c.id)}">Open</button>
            </div>
          `).join('') || '<span class="badge">No recent chats</span>'}
        </div>

        <div class="card">
          <div class="card-title"><span>BOT ITEMS (${det?.items?.length ?? 0})</span></div>
          <div class="row">
            <input class="input" id="new-item-title" placeholder="New item title..." style="flex:1" />
            <button class="btn ok" id="btn-add-item">+ Item</button>
          </div>
          ${(det?.items || []).slice(0, 6).map((it) => `
            <div class="feed-row">
              <span>#${it.number} ${esc(it.title)} (${esc(it.status)})</span>
              <button class="btn ok sm" data-done-item="${it.number}">Done</button>
            </div>
          `).join('') || '<span class="badge">No open items</span>'}
        </div>

        <div class="card">
          <div class="card-title"><span>ATTRIBUTED WORKERS (${workers.length})</span></div>
          ${workers.slice(0, 8).map((w) => `
            <div class="feed-row">
              <span>${esc(w.title)} · ${esc(w.host)} · ${esc(w.state)}</span>
              <div class="row">
                ${w.workspaceId ? `<button class="btn sm" data-open-ws="${esc(w.workspaceId)}">Open</button>` : ''}
                ${w.dispatchId ? `<button class="btn sm" data-inspect-w="${esc(w.dispatchId)}">Show</button>` : ''}
                ${w.dispatchId ? `<button class="btn crit sm" data-stop-w="${esc(w.dispatchId)}">${this.armedStopDispatch === w.dispatchId ? 'Confirm' : 'Stop'}</button>` : ''}
              </div>
            </div>
          `).join('') || '<span class="badge">No active workers</span>'}
          ${this.inspectedWorker && workers.some((w) => w.dispatchId && w.dispatchId === this.inspectedWorker.dispatchId)
            ? `<pre class="pre-box">${esc(JSON.stringify(this.inspectedWorker.raw, null, 2))}</pre>`
            : ''}
        </div>

        <div class="card">
          <div class="card-title"><span>MEMORY · SKILLS · MCP · CONNECTORS</span></div>
          <div class="row">
            <span class="badge">Memory: ${det?.memoryLines ?? 0}/${det?.memorySoftCap ?? 20}L</span>
            <span class="badge">Notes: ${det?.memoryFiles?.length ?? 0}</span>
            <span class="badge">Skills: ${det?.skills?.length ?? 0}</span>
            <span class="badge">MCP: ${det?.mcpTools?.length ?? 0}</span>
          </div>
          <div class="row">
            <button class="btn sm" id="btn-bot-goto-mem">Manage Memory</button>
            <button class="btn sm" id="btn-bot-goto-skills">Skills</button>
            <button class="btn sm" id="btn-bot-goto-mcp">MCP</button>
          </div>
        </div>
      `
      targetEl.querySelector('#btn-open-bot-orca')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openBotChat', { botName: bot.name })
        this.toast(res?.detail || 'Requested Orca chat open')
      }))
      targetEl.querySelector('#btn-bot-rex-term')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: bot.botHost, sessionLabel: bot.shortName })
        this.toast(res?.detail || 'Rex term launched')
      }))
      targetEl.querySelector('#btn-bot-to-forge')?.addEventListener('click', () => {
        this.openInForge({
          kind: 'bot',
          id: bot.id,
          blueprintId: bot.blueprintId,
          customModelKey: bot.customModelKey,
          colorHex: squad?.colorHex
        })
      })
      targetEl.querySelector('#btn-bot-goto-mem')?.addEventListener('click', () => this.setTab('memory'))
      targetEl.querySelector('#btn-bot-goto-skills')?.addEventListener('click', () => this.setTab('skills'))
      targetEl.querySelector('#btn-bot-goto-mcp')?.addEventListener('click', () => this.setTab('mcp'))
      targetEl.querySelector('#btn-send-bot-msg')?.addEventListener('click', () => this.safeRun(async () => {
        const type = targetEl.querySelector('#bot-msg-type').value
        const subject = targetEl.querySelector('#bot-msg-subject').value
        const body = targetEl.querySelector('#bot-msg-body').value
        const res = await this.apiRequest('hq3d.sendBotMessage', { targetKind: 'bot', targetId: bot.name, type, subject, body })
        this.dirtyFields.delete('bot-msg-subject')
        this.dirtyFields.delete('bot-msg-body')
        this.toast(res?.ok ? `Dispatched to ${bot.name}` : res?.receipts?.[0]?.detail || 'Failed')
      }))
      targetEl.querySelector('#btn-save-soul')?.addEventListener('click', () => this.safeRun(async () => {
        const content = targetEl.querySelector('#bot-soul-editor').value
        const res = await this.apiRequest('hq3d.updateBotSoul', { botDir: bot.dirName, content })
        if (res?.ok) {
          this.dirtyFields.delete('bot-soul-editor')
          this.botDetailFailedId = ''
        }
        this.toast(res?.ok ? 'SOUL.md saved (backup created)' : res?.error || 'Save failed')
      }))
      targetEl.querySelector('#btn-add-item')?.addEventListener('click', () => this.safeRun(async () => {
        const title = targetEl.querySelector('#new-item-title').value
        const res = await this.apiRequest('hq3d.manageItem', { action: 'add', botName: bot.name, title })
        this.dirtyFields.delete('new-item-title')
        this.botDetailFailedId = ''
        this.toast(res?.detail || 'Item added')
        this.loadTabData('inspect')
      }))
      for (const el of targetEl.querySelectorAll('[data-open-chat]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.openBotChat', { botName: bot.name, chatId: el.dataset.openChat })
          this.toast(res?.detail || 'Opened chat')
        }))
      }
      for (const el of targetEl.querySelectorAll('[data-done-item]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.manageItem', { action: 'done', botName: bot.name, number: Number(el.dataset.doneItem) })
          this.botDetailFailedId = ''
          this.toast(res?.detail || 'Item closed')
          this.loadTabData('inspect')
        }))
      }
      for (const el of targetEl.querySelectorAll('[data-open-ws]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.openSession', { workspaceId: el.dataset.openWs })
          this.toast(res?.detail || 'Opened workspace')
        }))
      }
      for (const el of targetEl.querySelectorAll('[data-inspect-w]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.inspectWorker', { dispatchId: el.dataset.inspectW })
          if (res?.ok && res.raw) {
            this.inspectedWorker = { dispatchId: el.dataset.inspectW, raw: res.raw }
            this.render()
          }
          this.toast(res?.ok ? 'Worker inspected' : res?.detail || 'Failed')
        }))
      }
      for (const el of targetEl.querySelectorAll('[data-stop-w]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const id = el.dataset.stopW
          if (this.armedStopDispatch !== id) {
            this.armedStopDispatch = id
            this.render()
            return
          }
          this.armedStopDispatch = ''
          const res = await this.apiRequest('hq3d.stopWorker', { dispatchId: id, confirm: true })
          this.toast(res?.detail || 'Stop requested')
          this.onRefresh()
        }))
      }
      return
    }

    if (sel.kind === 'host') {
      const host = this.snap.hosts.find((h) => h.id === sel.id) || this.snap.hosts[0]
      if (!host) return
      const m = host.metrics
      const vramPct = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : 0
      const hostWorkers = this.snap.workers.filter((w) => w.host === host.id)
      targetEl.innerHTML = `
        <div class="card">
          <div class="card-title">
            <span>HOST CARRIER · ${esc(host.label)}</span>
            <span class="badge ${host.online ? 'ok' : 'crit'}">${host.online ? 'ONLINE' : 'OFFLINE'}</span>
          </div>
          <div class="badge">${esc(host.specs)}</div>
          ${meterBarHtml('CPU', m?.cpuPct ?? 0)}
          ${meterBarHtml('RAM', m?.ramPct ?? 0, m ? `${m.ramUsedGb}/${m.ramTotalGb} GiB` : 'N/A')}
          ${meterBarHtml('DISK', m?.diskPct ?? 0, m ? `${m.diskFreeGb} GiB free` : 'N/A')}
          ${m?.gpu ? meterBarHtml(`GPU (${m.gpu.name})`, m.gpu.utilPct, `${m.gpu.utilPct}% · VRAM ${vramPct}%`) : ''}
          <div class="row">
            <button class="btn ok" id="btn-host-rex">+ Launch Rex Term</button>
            <button class="btn" id="btn-host-rex-room">Open War Room</button>
          </div>
        </div>
        <div class="card">
          <div class="card-title"><span>HOST WORKER PODS (${hostWorkers.length})</span></div>
          ${hostWorkers.slice(0, 20).map((w) => `
            <div class="feed-row">
              <span style="cursor:pointer" data-pick-worker="${esc(w.id)}">${esc(w.title)} · ${esc(w.bot || 'unattributed')} · ${esc(w.state)}</span>
              <span class="badge ${w.state === 'working' ? 'ok' : w.state === 'failed' ? 'crit' : ''}">${esc(w.state)}</span>
            </div>
          `).join('') || '<span class="badge">No worker pods on host</span>'}
        </div>
      `
      targetEl.querySelector('#btn-host-rex')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: host.id })
        this.toast(res?.detail || 'Rex term launched')
      }))
      targetEl.querySelector('#btn-host-rex-room')?.addEventListener('click', () => this.onOpenView('rex'))
      for (const el of targetEl.querySelectorAll('[data-pick-worker]')) {
        el.addEventListener('click', () => {
          const w = this.snap.workers.find((x) => x.id === el.dataset.pickWorker)
          if (w) this.selectEntity({ kind: 'worker', id: w.id, botName: w.bot })
        })
      }
      return
    }

    if (sel.kind === 'squad') {
      const sq = this.snap.squads.find((s) => s.id === sel.id) || this.snap.squads[0]
      if (sq) {
        const sqBots = this.snap.bots.filter((b) => sq.botIds.includes(b.id))
        const hosts = this.snap.hosts || []
        const cardHtml = renderSquadDockCard(sq, sqBots, hosts, {
          surface: 'inspector',
          expanded: this.isDockCardExpanded('inspector', sq.id),
          folded: this.isSquadCollapsed(sq.id),
          blocked: isSquadBlocked(sq, this.snap),
          inlineMode: this.inlineEditors.get(`inspector:${sq.id}`) || null,
          draft: this.broadcastDrafts.get(sq.id) || '',
          receipts: this.broadcastReceipts.get(sq.id) || [],
          allBots: this.snap.bots || [],
          pending: this.pendingSquadActions.has(sq.id),
          selected: true
        })
        targetEl.innerHTML = `
          ${cardHtml}
          <div class="card">
            <div class="row">
              <button class="btn ok" id="btn-sq-manage">Manage in Squads</button>
              <button class="btn" id="btn-sq-studio">Open in Sculta Studio</button>
            </div>
          </div>
        `
        targetEl.querySelector('#btn-sq-manage')?.addEventListener('click', () => this.setTab('bots'))
        targetEl.querySelector('#btn-sq-studio')?.addEventListener('click', () =>
          this.openInForge({ kind: 'squad', id: sq.id, blueprintId: sq.blueprintId, customModelKey: sq.customModelKey, colorHex: sq.colorHex })
        )
        return
      }
    }

    // Core Selection: Executive Fleet Brief (Never Empty!)
    const s = this.snap.summary
    const activeBots = (this.snap.bots || []).filter((b) => b.state === 'working')
    const needsYou = this.snap.needsYou || []
    const hosts = this.snap.hosts || []
    const ko = this.snap.knowledgeOrbit

    targetEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>EXECUTIVE FLEET BRIEF · MAGI CORE</span>
          <span class="badge ${s.defcon <= 2 ? 'crit' : s.defcon === 3 ? 'warn' : 'ok'}">DEFCON ${s.defcon}</span>
        </div>
        <div class="row">
          <span class="badge ok">${s.workingBots}/${s.totalBots} Working</span>
          <span class="badge">${s.onlineHosts}/${s.totalHosts} Hosts</span>
          <span class="badge">${s.activeWorkers} Pods</span>
          <span class="badge ${s.needsYouCount ? 'warn' : ''}">${s.needsYouCount} Need Me</span>
        </div>
        <div class="row">
          <button class="btn ok" id="btn-brief-fleet">Fleet &amp; Ops</button>
          <button class="btn" id="btn-brief-squads">+ Squad / Bot</button>
          <button class="btn" id="btn-brief-rex">Rex War Room</button>
          <button class="btn" id="btn-brief-studio">Sculta Studio</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>ACTIVE MISSIONS (${activeBots.length})</span></div>
        ${activeBots.slice(0, 5).map((b) => `
          <div class="feed-row">
            <span style="cursor:pointer;flex:1" data-brief-bot="${esc(b.id)}"><strong>${esc(b.name)}</strong>${b.activeSessionTitle ? ` · ${esc(b.activeSessionTitle.slice(0, 42))}` : ''}</span>
            <button class="btn ok sm" data-brief-open="${esc(b.name)}">Open in Orca</button>
          </div>
        `).join('') || '<span class="badge">All Bots standing by · Click Command [K] to dispatch a mission</span>'}
      </div>

      <div class="card">
        <div class="card-title"><span>PENDING DECISIONS (${needsYou.length})</span></div>
        ${needsYou.slice(0, 5).map((ny) => `
          <div class="feed-row">
            <span style="flex:1"><strong>${esc(ny.bot)}</strong>: ${esc(ny.title)}</span>
            <button class="btn warn sm" data-brief-ny="${esc(ny.bot)}" data-ny-chat="${esc(ny.chatId || '')}">Resolve</button>
          </div>
        `).join('') || '<span class="badge ok">Zero pending approvals</span>'}
      </div>

      <div class="card">
        <div class="card-title"><span>HOST LOAD OVERVIEW</span></div>
        ${hosts.map((h) => `
          <div style="cursor:pointer" data-brief-host="${esc(h.id)}">
            ${meterBarHtml(`${h.label} (${h.online ? 'ONLINE' : 'OFFLINE'})`, h.metrics?.cpuPct ?? 0, `CPU ${h.metrics?.cpuPct ?? 0}% · RAM ${h.metrics?.ramPct ?? 0}%${h.metrics?.gpu ? ` · GPU ${h.metrics.gpu.utilPct}%` : ''}`)}
          </div>
        `).join('')}
      </div>

      <div class="card">
        <div class="card-title"><span>KNOWLEDGE ORBIT SHORTCUTS</span></div>
        <div class="row">
          <button class="btn sm" data-goto-tab="wiki">Wiki (${ko.wiki.available ? 'Online' : 'Offline'})</button>
          <button class="btn sm" data-goto-tab="memory">Memory (${ko.memory.totalLines}L)</button>
          <button class="btn sm" data-goto-tab="skills">Skills (${ko.skills.installedCount + ko.skills.globalCount + ko.skills.perBotCount})</button>
          <button class="btn sm" data-goto-tab="mcp">MCP (${ko.mcp.globalCount + ko.mcp.perBotCount})</button>
        </div>
      </div>
    `

    targetEl.querySelector('#btn-brief-fleet')?.addEventListener('click', () => this.onOpenView('fleet'))
    targetEl.querySelector('#btn-brief-squads')?.addEventListener('click', () => this.setTab('bots'))
    targetEl.querySelector('#btn-brief-rex')?.addEventListener('click', () => this.onOpenView('rex'))
    targetEl.querySelector('#btn-brief-studio')?.addEventListener('click', () => this.onOpenView('studio'))
    for (const el of targetEl.querySelectorAll('[data-goto-tab]')) {
      el.addEventListener('click', () => this.setTab(el.dataset.gotoTab))
    }
    for (const el of targetEl.querySelectorAll('[data-brief-bot]')) {
      el.addEventListener('click', () => {
        const b = this.snap.bots.find((x) => x.id === el.dataset.briefBot)
        if (b) this.selectEntity({ kind: 'bot', id: b.id, botName: b.name })
      })
    }
    for (const el of targetEl.querySelectorAll('[data-brief-open]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openBotChat', { botName: el.dataset.briefOpen })
        this.toast(res?.detail || 'Opened')
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-brief-ny]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openNeedsYou', { botName: el.dataset.briefNy, chatId: el.dataset.nyChat })
        this.toast(res?.detail || 'Opened')
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-brief-host]')) {
      el.addEventListener('click', () => this.selectEntity({ kind: 'host', id: el.dataset.briefHost }))
    }
  }

  renderFleetView() {
    const container = this.fleetContainer
    if (!container || !this.snap) return
    const sub = this.fleetSubTab
    const s = this.snap.summary
    const ko = this.snap.knowledgeOrbit

    const headerHtml = `
      <div class="card">
        <div class="card-title">
          <span>FLEET &amp; OPS COMMAND MATRIX</span>
          <div class="row">
            <button class="btn sm ${sub === 'overview' ? 'active' : ''}" data-fleet-sub="overview">Overview</button>
            <button class="btn sm ${sub === 'bots' ? 'active' : ''}" data-fleet-sub="bots">Manage Squads &amp; Bots</button>
            <button class="btn sm ${sub === 'wiki' ? 'active' : ''}" data-fleet-sub="wiki">Wiki (${ko.wiki.available ? 'On' : 'Off'})</button>
            <button class="btn sm ${sub === 'memory' ? 'active' : ''}" data-fleet-sub="memory">Memory (${ko.memory.totalLines}L)</button>
            <button class="btn sm ${sub === 'skills' ? 'active' : ''}" data-fleet-sub="skills">Skills</button>
            <button class="btn sm ${sub === 'mcp' ? 'active' : ''}" data-fleet-sub="mcp">MCP</button>
          </div>
        </div>
        <div class="row">
          <span class="badge ok">${s.workingBots}/${s.totalBots} Working Bots</span>
          <span class="badge">${s.onlineHosts}/${s.totalHosts} Hosts Online</span>
          <span class="badge">${s.activeWorkers} Active Workers</span>
          <span class="badge ${s.needsYouCount ? 'warn' : ''}">${s.needsYouCount} Need Me</span>
          <button class="btn sm" id="btn-fleet-fold-idle">Fold Idle</button>
          <button class="btn sm" id="btn-fleet-expand-all">Expand All</button>
          <button class="btn sm ok" id="btn-fleet-intent">+ Send Mission [K]</button>
        </div>
      </div>
      <div id="fleet-sub-content"></div>
    `
    container.innerHTML = headerHtml
    for (const el of container.querySelectorAll('[data-fleet-sub]')) {
      el.addEventListener('click', () => {
        this.fleetSubTab = el.dataset.fleetSub
        if (['wiki', 'memory', 'skills', 'mcp'].includes(this.fleetSubTab)) {
          this.loadTabData(this.fleetSubTab)
        }
        this.renderFleetView()
      })
    }
    container.querySelector('#btn-fleet-intent')?.addEventListener('click', () => this.onOpenIntent())
    container.querySelector('#btn-fleet-fold-idle')?.addEventListener('click', () => {
      this.onFoldIdle()
      this.renderFleetView()
    })
    container.querySelector('#btn-fleet-expand-all')?.addEventListener('click', () => {
      this.onExpandAll()
      this.renderFleetView()
    })

    const subEl = container.querySelector('#fleet-sub-content')
    if (sub === 'bots') return this.renderBotsTeams(subEl)
    if (sub === 'wiki') return this.renderWiki(subEl)
    if (sub === 'memory') return this.renderMemory(subEl)
    if (sub === 'skills') return this.renderSkills(subEl)
    if (sub === 'mcp') return this.renderMcp(subEl)

    // Overview Tactical Matrix
    const squads = this.snap.squads || []
    const bots = this.snap.bots || []
    const hosts = this.snap.hosts || []
    const workers = this.snap.workers || []
    const needsYou = this.snap.needsYou || []
    const feed = this.snap.opsFeed || []
    const botsById = new Map(bots.map((b) => [b.id, b]))

    subEl.innerHTML = `
      ${needsYou.length > 0 ? `
        <div class="card" style="margin-bottom:10px;border-color:rgba(255,184,0,0.45)">
          <div class="card-title"><span>ATTENTION DESK · NEED ME (${needsYou.length})</span></div>
          ${needsYou.map((ny) => `
            <div class="feed-row">
              <span class="badge warn">NEED ME</span>
              <span style="flex:1"><strong>${esc(ny.bot)}</strong>: ${esc(ny.title)}</span>
              <button class="btn ok sm" data-f-ny="${esc(ny.bot)}" data-f-chat="${esc(ny.chatId || '')}">Open &amp; Resolve</button>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="card" style="margin-bottom:10px">
        <div class="card-title">
          <span>SQUAD DOCK (${squads.length} Squads · ${bots.length} Units)</span>
          <button class="btn sm" id="btn-goto-manage-sq">Manage Squads</button>
        </div>
        <div class="squad-dock">
          ${squads.map((sq) => {
            const sqBots = (sq.botIds || []).map((id) => botsById.get(id)).filter(Boolean)
            if (sqBots.length === 0 && sq.category !== 'custom') return ''
            return renderSquadDockCard(sq, sqBots, hosts, {
              surface: 'fleet',
              expanded: this.isDockCardExpanded('fleet', sq.id),
              folded: this.isSquadCollapsed(sq.id),
              blocked: isSquadBlocked(sq, this.snap),
              inlineMode: this.inlineEditors.get(`fleet:${sq.id}`) || null,
              draft: this.broadcastDrafts.get(sq.id) || '',
              receipts: this.broadcastReceipts.get(sq.id) || [],
              allBots: bots,
              pending: this.pendingSquadActions.has(sq.id),
              selected: this.selection?.kind === 'squad' && this.selection.id === sq.id
            })
          }).join('')}
        </div>
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>HOST CARRIERS TELEMETRY (${hosts.length})</span></div>
        <div class="grid-3">
          ${hosts.map((h) => {
            const m = h.metrics
            const vramPct = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : 0
            return `
              <div class="card" style="padding:8px">
                <div class="card-title">
                  <span>${esc(h.label)}</span>
                  <span class="badge ${h.online ? 'ok' : 'crit'}">${h.online ? 'ONLINE' : 'OFFLINE'}</span>
                </div>
                <span class="badge">${esc(h.specs)}</span>
                ${meterBarHtml('CPU', m?.cpuPct ?? 0)}
                ${meterBarHtml('RAM', m?.ramPct ?? 0, m ? `${m.ramUsedGb}/${m.ramTotalGb} GiB` : 'N/A')}
                ${meterBarHtml('Disk', m?.diskPct ?? 0, m ? `${m.diskFreeGb} GiB free` : 'N/A')}
                ${m?.gpu ? meterBarHtml(`GPU (${m.gpu.name})`, m.gpu.utilPct, `${m.gpu.utilPct}% · VRAM ${vramPct}%`) : ''}
                <div class="row">
                  <span class="badge">Workers: ${h.activeWorkers}</span>
                  ${h.rex?.available ? `<span class="badge ok">Rex ${h.rex.sessionCount}S/${h.rex.blockCount}B</span>` : ''}
                  <button class="btn sm ok" data-f-host-rex="${esc(h.id)}">+ Rex Term</button>
                </div>
              </div>
            `
          }).join('')}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title"><span>LIVE &amp; RECENT WORKER PODS (${workers.length})</span></div>
          ${workers.slice(0, 12).map((w) => `
            <div class="feed-row">
              <span style="flex:1"><strong>${esc(w.title)}</strong> · ${esc(w.host)} · ${esc(w.bot || 'unattributed')}</span>
              <span class="badge ${w.state === 'working' ? 'ok' : w.state === 'failed' ? 'crit' : 'warn'}">${esc(w.state)}</span>
            </div>
          `).join('') || '<span class="badge">No active workers</span>'}
        </div>

        <div class="card">
          <div class="card-title"><span>OPS FEED (${feed.length})</span></div>
          ${feed.slice(0, 14).map((e) => `
            <div class="feed-row">
              <span class="badge ${e.severity === 'crit' ? 'crit' : e.severity === 'warn' ? 'warn' : e.severity === 'ok' ? 'ok' : ''}">${esc(e.category.toUpperCase())}</span>
              <span style="flex:1">${esc(e.message)}</span>
              <span class="badge">${new Date(e.ts).toLocaleTimeString()}</span>
            </div>
          `).join('') || '<span class="badge">No recent fleet transitions</span>'}
        </div>
      </div>
    `

    subEl.querySelector('#btn-goto-manage-sq')?.addEventListener('click', () => {
      this.fleetSubTab = 'bots'
      this.renderFleetView()
    })
    for (const el of subEl.querySelectorAll('[data-f-ny]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openNeedsYou', { botName: el.dataset.fNy, chatId: el.dataset.fChat })
        this.toast(res?.detail || 'Opened')
      }))
    }
    for (const el of subEl.querySelectorAll('[data-f-host-rex]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: el.dataset.fHostRex })
        this.toast(res?.detail || 'Rex term launched')
        this.onRefresh()
      }))
    }
    for (const el of subEl.querySelectorAll('[data-f-open-bot]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openBotChat', { botName: el.dataset.fOpenBot })
        this.toast(res?.detail || 'Opened Bot chat')
      }))
    }
    for (const el of subEl.querySelectorAll('[data-f-inspect-bot]')) {
      el.addEventListener('click', () => {
        const b = bots.find((x) => x.id === el.dataset.fInspectBot)
        if (b) {
          this.onInspectEntity({ kind: 'bot', id: b.id, botName: b.name })
          this.onOpenView('theater')
        }
      })
    }
  }

  renderRexView() {
    const container = this.rexContainer
    if (!container || !this.snap) return
    const rex = this.snap.rex
    const rsi = this.snap.rsiEval
    const hosts = this.snap.hosts || []

    const savingsLabel = rex?.tokenSavingsPct != null ? `~${rex.tokenSavingsPct}%` : 'N/A'
    container.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>REX WAR ROOM &amp; OSC 7501 COCKPIT</span>
          <div class="row">
            <span class="badge ${rex?.rexAvailable ? 'ok' : 'warn'}">${rex?.rexAvailable ? 'REX ONLINE' : 'NO LIVE REX'}</span>
            <button class="btn ok sm" id="btn-rex-launch-local">+ Local Rex Term</button>
          </div>
        </div>
        <div class="row">
          <span class="badge ok">Sessions: ${rex?.totalSessions ?? 0}</span>
          <span class="badge">Blocks: ${rex?.totalBlocks ?? 0}</span>
          <span class="badge">Restore Trust: ${rex?.restorePct ?? 0}%</span>
          <span class="badge">Avg Latency: ${rex?.avgLatencyMs != null ? `${rex.avgLatencyMs}ms` : 'N/A'}</span>
          <span class="badge ok">Token Savings: ${savingsLabel}</span>
          ${rsi?.available && rsi.composite != null ? `<span class="badge ok">RSI Eval: ${(rsi.composite * 100).toFixed(0)}%</span>` : ''}
        </div>
      </div>

      <div class="grid-2">
        ${hosts.map((h) => {
          const hr = h.rex
          const blocks = hr?.blocks || []
          return `
            <div class="card">
              <div class="card-title">
                <span>${esc(h.label)} ${hr?.version ? `(${esc(hr.version)})` : ''}</span>
                <div class="row">
                  <span class="badge ${hr?.available ? 'ok' : ''}">${hr?.available ? `${hr.sessionCount}S / ${hr.blockCount}B` : 'No Rex'}</span>
                  <button class="btn ok sm" data-rex-new="${esc(h.id)}">+ Term</button>
                </div>
              </div>
              ${blocks.map((b) => {
                const st = b.oscState || 'idle'
                const badgeCls = st === 'blocked' ? 'warn' : st === 'error' ? 'crit' : st === 'working' ? 'ok' : ''
                const armed = this.armedRexDecisions.has(b.blockId)
                return `
                  <div class="card" style="padding:7px;background:rgba(4,9,18,0.85)">
                    <div class="row" style="justify-content:space-between">
                      <span><strong>${esc(b.label)}</strong> ${b.oscApp ? `· ${esc(b.oscApp)}` : ''}</span>
                      <div class="row">
                        <span class="badge ${badgeCls}">${esc(st.toUpperCase())}</span>
                        <button class="btn sm" data-rex-open="${esc(b.sessionId)}" data-rex-blk="${esc(b.blockId)}" data-rex-h="${esc(h.id)}">Attach</button>
                      </div>
                    </div>
                    ${b.oscTitle || b.oscMsg ? `<div class="badge" style="white-space:normal">${esc(b.oscTitle || '')} ${esc(b.oscMsg || '')}</div>` : ''}
                    ${b.cwd ? `<div class="badge">${esc(b.cwd)}</div>` : ''}
                    ${Array.isArray(b.tailLines) && b.tailLines.length > 0 ? `<pre class="pre-box">${esc(b.tailLines.join('\n'))}</pre>` : ''}
                    ${st === 'blocked' ? `
                      <div class="row">
                        ${!armed
                          ? `<button class="btn warn sm" data-arm-rex="${esc(b.blockId)}">Arm Decision</button>`
                          : `<button class="btn ok sm" data-rex-dec="approve" data-rex-host="${esc(h.id)}" data-rex-blk="${esc(b.blockId)}">Approve [y]</button>
                             <button class="btn crit sm" data-rex-dec="deny" data-rex-host="${esc(h.id)}" data-rex-blk="${esc(b.blockId)}">Deny [n]</button>
                             <input class="input" data-rex-reply-txt="${esc(b.blockId)}" placeholder="Custom reply..." style="flex:1;min-width:100px" />
                             <button class="btn sm" data-rex-dec="custom" data-rex-host="${esc(h.id)}" data-rex-blk="${esc(b.blockId)}">Reply</button>`}
                      </div>
                    ` : ''}
                  </div>
                `
              }).join('') || '<span class="badge">No live terminal blocks on this host</span>'}
            </div>
          `
        }).join('')}
      </div>
    `

    container.querySelector('#btn-rex-launch-local')?.addEventListener('click', () => this.safeRun(async () => {
      const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: 'local' })
      this.toast(res?.detail || 'Launched')
      this.onRefresh()
    }))
    for (const el of container.querySelectorAll('[data-rex-new]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: el.dataset.rexNew })
        this.toast(res?.detail || 'Launched')
        this.onRefresh()
      }))
    }
    for (const el of container.querySelectorAll('[data-rex-open]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', {
          action: 'openSession',
          host: el.dataset.rexH,
          sessionId: el.dataset.rexOpen,
          blockId: el.dataset.rexBlk
        })
        this.toast(res?.detail || 'Attached')
      }))
    }
    for (const el of container.querySelectorAll('[data-arm-rex]')) {
      el.addEventListener('click', () => {
        this.armedRexDecisions.add(el.dataset.armRex)
        this.renderRexView()
      })
    }
    for (const el of container.querySelectorAll('[data-rex-dec]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const blk = el.dataset.rexBlk
        const dec = el.dataset.rexDec
        const text = dec === 'custom' ? container.querySelector(`[data-rex-reply-txt="${cssEsc(blk)}"]`)?.value || '' : undefined
        const res = await this.apiRequest('hq3d.rexAction', {
          action: 'sendDecision',
          host: el.dataset.rexHost,
          blockId: blk,
          decision: dec,
          text
        })
        this.armedRexDecisions.delete(blk)
        this.toast(res?.detail || 'Decision sent')
        this.onRefresh()
      }))
    }
  }

  renderStudioView() {
    const container = this.studioContainer
    if (!container || !this.snap) return
    const st = this.studioState
    if (st.viewportMode !== '3d' && st.preview) {
      st.preview.dispose()
      st.preview = null
    }
    const res = st.result
    const inv = res?.invariants
    const lint = res?.lint
    const sync = res?.sync
    const feat = res?.features?.features
    const partNames = Object.keys(res?.parts || {})
    const presets = this.snap.studioPresets || this.snap.blueprints || []
    const bots = this.snap.bots || []
    const squads = this.snap.squads || []

    container.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>SCULTA CAD STUDIO · PURE-RUST WASM WORKBENCH</span>
          <div class="row">
            ${st.compiling
              ? '<span class="badge warn">COMPILING...</span>'
              : inv
                ? `<span class="badge ${inv.watertight && inv.nonManifoldEdges === 0 && inv.boundaryEdges === 0 ? 'ok' : 'crit'}">WT=${inv.watertight ? 'ok' : 'err'} NM=${inv.nonManifoldEdges} B=${inv.boundaryEdges} g=${inv.genus}</span>`
                : ''}
            ${lint ? `<span class="badge ${lint.clean ? 'ok' : 'warn'}">${lint.clean ? 'LINT CLEAN' : `${lint.findings.length} LINT`}</span>` : ''}
            ${sync ? `<span class="badge ${sync.stale_render || sync.stale_export ? 'warn' : ''}">${esc(sync.text)}</span>` : ''}
          </div>
        </div>
        ${st.txMessage ? `<div class="badge ok">${esc(st.txMessage)}</div>` : ''}
        ${res && !res.ok ? `<div class="badge crit" style="white-space:normal">${esc(res.error)}</div>` : ''}
      </div>

      <div class="studio-grid">
        <!-- Left Column: 3-Mode Viewport + Craftsmanship Critic & Feature Inspector -->
        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="card">
            <div class="card-title">
              <div class="row">
                <button class="btn sm ${st.viewportMode === '3d' ? 'active' : ''}" data-vp-mode="3d">3D Studio PBR</button>
                <button class="btn sm ${st.viewportMode === 'png' ? 'active' : ''}" data-vp-mode="png">4-View Studio PNG</button>
                <button class="btn sm ${st.viewportMode === 'svg' ? 'active' : ''}" data-vp-mode="svg">SVG Blueprint</button>
              </div>
              <div class="row">
                ${st.viewportMode === '3d' ? `
                  <button class="btn sm ${st.cadEdges ? 'active' : ''}" id="btn-st-edges">CAD Edges</button>
                  <button class="btn sm ${st.wireframe ? 'active' : ''}" id="btn-st-wire">Wire</button>
                  <button class="btn sm ${st.turntable ? 'active' : ''}" id="btn-st-turn">Turntable</button>
                  <button class="btn sm" id="btn-st-cam-reset">Reset Cam</button>
                ` : ''}
                ${st.viewportMode === 'png' ? `
                  <select class="select" id="st-png-view" style="width:95px">
                    ${['quad', 'iso', 'front', 'right', 'top'].map((v) => `<option value="${v}" ${st.pngView === v ? 'selected' : ''}>${v.toUpperCase()}</option>`).join('')}
                  </select>
                ` : ''}
              </div>
            </div>

            <div class="studio-viewport-box">
              ${st.viewportMode === '3d'
                ? '<canvas id="studio-preview"></canvas>'
                : st.viewportMode === 'png'
                  ? (res?.pngBase64
                    ? `<img class="studio-img" src="data:image/png;base64,${res.pngBase64}" alt="Sculta 4-View Studio Render" />`
                    : '<span class="badge">Rendering Studio PNG...</span>')
                  : (res?.svg
                    ? `<img class="studio-img" src="data:image/svg+xml;base64,${encodeUtf8Base64(res.svg)}" alt="Sculta Dimensioned SVG Blueprint" />`
                    : '<span class="badge">Rendering Dimensioned SVG Blueprint...</span>')}
            </div>

            ${inv ? `
              <div class="row">
                <span class="badge">Parts: ${inv.partCount}</span>
                <span class="badge">V:${inv.verts} F:${inv.faces} T:${inv.tris}</span>
                <span class="badge">Vol: ${inv.volume} ${esc(st.unit)}³</span>
                <span class="badge">Size: ${inv.size.join(' × ')} ${esc(st.unit)}</span>
                <span class="badge ok">${res.durationMs ?? 0}ms</span>
              </div>
            ` : ''}
          </div>

          <div class="card">
            <div class="card-title">
              <span>CRAFTSMANSHIP CRITIC &amp; FEATURE INSPECTOR</span>
              ${partNames.length > 0 ? `
                <select class="select" id="st-part-select" style="width:140px">
                  ${partNames.map((pn) => `<option value="${esc(pn)}" ${(st.selectedPart || sync?.last_part) === pn ? 'selected' : ''}>${esc(pn)}</option>`).join('')}
                </select>
              ` : ''}
            </div>

            ${feat ? `
              <div class="row">
                <span class="badge">Sym: X:${feat.symmetry?.[0] ? 'Y' : 'N'} Y:${feat.symmetry?.[1] ? 'Y' : 'N'} Z:${feat.symmetry?.[2] ? 'Y' : 'N'}</span>
                <span class="badge">Planes: ${feat.planes?.length ?? 0}</span>
                <span class="badge">Bores/Bosses: ${feat.cylinders?.length ?? 0}</span>
                ${feat.wall_thickness ? `<span class="badge ok">Wall: min ${feat.wall_thickness.min.toFixed(3)} / med ${feat.wall_thickness.median.toFixed(3)}</span>` : ''}
              </div>
              ${(feat.cylinders || []).length > 0 ? `
                <div class="row">
                  ${feat.cylinders.slice(0, 6).map((c) => `<span class="badge">${esc(c.kind)} Ø${c.diameter.toFixed(2)} (${esc(c.axis_label)})</span>`).join('')}
                </div>
              ` : ''}
            ` : '<span class="badge">Compile a solid part to inspect geometric features</span>'}

            <div class="hud-sub-title">Assembly Contact Graph (${lint?.contacts?.length ?? 0})</div>
            <div class="row">
              ${(lint?.contacts || []).slice(0, 10).map((c) => {
                const cls = c.kind === 'FlushContact' ? 'ok' : c.kind === 'Intersecting' ? 'crit' : c.kind === 'NearGap' ? 'warn' : ''
                return `<span class="badge ${cls}">${esc(c.a)} ↔ ${esc(c.b)}: ${esc(c.kind)}</span>`
              }).join('') || '<span class="badge">Single solid part (0 contacts)</span>'}
            </div>

            <div class="hud-sub-title">Lint Findings (${lint?.findings?.length ?? 0})</div>
            ${(lint?.findings || []).map((f) => `
              <div class="feed-row">
                <span class="badge ${f.severity === 'warn' ? 'warn' : ''}">${esc(f.code)}</span>
                <span style="flex:1">${esc(f.part)}: ${esc(f.message)}</span>
              </div>
            `).join('') || '<span class="badge ok">Craftsmanship lint clean · 0 warnings</span>'}
          </div>
        </div>

        <!-- Right Column: Presets, Transaction Controls, Editor, Exports, Deploy & Spec -->
        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="card">
            <div class="card-title"><span>PRESET GALLERY &amp; TRANSACTIONAL ENGINE (TX)</span></div>
            <div class="row">
              <select class="select" id="st-preset-select" style="flex:1">
                ${presets.map((p) => `<option value="${esc(p.id)}" ${st.presetId === p.id ? 'selected' : ''}>[${p.category === 'showcase' ? 'SHOWCASE' : 'FLEET'}] ${esc(p.name)}</option>`).join('')}
              </select>
              <button class="btn" id="btn-st-load-preset">Load Preset</button>
              <select class="select" id="st-unit-select" style="width:74px" title="CAD Modeling Unit">
                ${['m', 'mm', 'cm', 'in'].map((u) => `<option value="${u}" ${st.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
              </select>
            </div>
            <div class="row">
              <button class="btn ok" id="btn-st-compile">Compile &amp; Lint</button>
              <button class="btn" id="btn-st-ckpt" title="Save CoW checkpoint">Checkpoint</button>
              <button class="btn" id="btn-st-undo" title="Undo last eval">Undo</button>
              <button class="btn warn" id="btn-st-rollback" title="Rollback to checkpoint">Rollback</button>
              <button class="btn crit" id="btn-st-reset" title="Reset WASM session">Reset</button>
              <button class="btn sm ${st.strict ? 'ok' : 'warn'}" id="btn-st-strict" title="Auto-rollback non-manifold geometry">Strict: ${st.strict ? 'ON' : 'OFF'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-title">
              <span>SCULTA-PIPE EDITOR</span>
              <button class="btn sm ${st.specOpen ? 'active' : ''}" id="btn-st-toggle-spec">Reference Spec</button>
            </div>
            <div class="row">
              ${STUDIO_SNIPPETS.map(([lbl], idx) => `<button class="btn sm" data-snippet-idx="${idx}">+ ${esc(lbl)}</button>`).join('')}
            </div>
            <textarea class="textarea" id="studio-code" style="min-height:210px">${esc(st.code)}</textarea>
            <div class="row">
              ${['glb', 'step', '3mf', 'stl', 'obj', 'png', 'svg'].map((fmt) => `<button class="btn sm" data-st-export="${fmt}">.${fmt.toUpperCase()}</button>`).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-title"><span>DEPLOY CUSTOM MODEL TO FLEET</span></div>
            <div class="row">
              <select class="select" id="st-assign-kind" style="width:92px">
                <option value="bot" ${st.assignKind === 'bot' ? 'selected' : ''}>Bot</option>
                <option value="squad" ${st.assignKind === 'squad' ? 'selected' : ''}>Squad</option>
              </select>
              <select class="select" id="st-assign-id" style="flex:1">
                ${st.assignKind === 'bot'
                  ? bots.map((b) => `<option value="${esc(b.id)}" ${st.assignId === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')
                  : squads.map((sq) => `<option value="${esc(sq.id)}" ${st.assignId === sq.id ? 'selected' : ''}>${esc(sq.name)}</option>`).join('')}
              </select>
              <button class="btn ok" id="btn-st-deploy">Deploy to 3D</button>
            </div>
          </div>

          ${st.specOpen ? `
            <div class="card">
              <div class="card-title">
                <span>SCULTA-PIPE LANGUAGE REFERENCE</span>
                <div class="row">
                  ${['core', 'deform', 'curves', 'uv', 'remesh', 'scene'].map((tp) => `
                    <button class="btn sm ${st.specTopic === tp ? 'active' : ''}" data-spec-topic="${tp}">${esc(tp)}</button>
                  `).join('')}
                </div>
              </div>
              <pre class="pre-box" style="max-height:240px">${esc(st.specText || 'Loading spec...')}</pre>
            </div>
          ` : ''}
        </div>
      </div>
    `

    const canvas = container.querySelector('#studio-preview')
    if (canvas && st.viewportMode === '3d') {
      if (st.preview) st.preview.dispose()
      st.preview = new ForgePreview3D(canvas, {
        cadEdges: st.cadEdges,
        wireframe: st.wireframe,
        turntable: st.turntable
      })
      if (res?.glbBase64) st.preview.setGlbBase64(res.glbBase64)
    }

    for (const el of container.querySelectorAll('[data-vp-mode]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        st.viewportMode = el.dataset.vpMode
        if (st.viewportMode === 'png' && !st.result?.pngBase64) {
          const r = await this.apiRequest('hq3d.studioAction', {
            action: 'renderPng',
            studioId: st.studioId,
            code: st.code,
            strict: st.strict,
            unit: st.unit,
            view: st.pngView,
            size: 768
          })
          if (r?.ok) st.result = { ...(st.result || {}), ...r }
          else this.toast(r?.error || 'PNG render failed')
        } else if (st.viewportMode === 'svg' && !st.result?.svg) {
          const r = await this.apiRequest('hq3d.studioAction', {
            action: 'renderSvg',
            studioId: st.studioId,
            code: st.code,
            strict: st.strict,
            unit: st.unit
          })
          if (r?.ok) st.result = { ...(st.result || {}), ...r }
          else this.toast(r?.error || 'SVG render failed')
        }
        this.renderStudioView()
      }))
    }

    container.querySelector('#st-png-view')?.addEventListener('change', (e) => this.safeRun(async () => {
      st.pngView = e.target.value
      const r = await this.apiRequest('hq3d.studioAction', {
        action: 'renderPng',
        studioId: st.studioId,
        code: st.code,
        strict: st.strict,
        unit: st.unit,
        view: st.pngView,
        size: 768
      })
      if (r?.ok) st.result = { ...(st.result || {}), ...r }
      this.renderStudioView()
    }))

    container.querySelector('#btn-st-edges')?.addEventListener('click', (e) => {
      st.cadEdges = !st.cadEdges
      st.preview?.setCadEdges(st.cadEdges)
      e.currentTarget.classList.toggle('active', st.cadEdges)
    })
    container.querySelector('#btn-st-wire')?.addEventListener('click', (e) => {
      st.wireframe = !st.wireframe
      st.preview?.setWireframe(st.wireframe)
      e.currentTarget.classList.toggle('active', st.wireframe)
    })
    container.querySelector('#btn-st-turn')?.addEventListener('click', (e) => {
      st.turntable = !st.turntable
      st.preview?.setTurntable(st.turntable)
      e.currentTarget.classList.toggle('active', st.turntable)
    })
    container.querySelector('#btn-st-cam-reset')?.addEventListener('click', () => {
      st.preview?.resetCamera()
    })

    container.querySelector('#st-part-select')?.addEventListener('change', (e) => this.safeRun(async () => {
      st.selectedPart = e.target.value
      const r = await this.apiRequest('hq3d.studioAction', {
        action: 'features',
        studioId: st.studioId,
        part: st.selectedPart
      })
      if (r?.ok) st.result = { ...(st.result || {}), features: r.features }
      this.renderStudioView()
    }))

    container.querySelector('#btn-st-load-preset')?.addEventListener('click', () => this.safeRun(async () => {
      const pid = container.querySelector('#st-preset-select')?.value || 'gundam-command'
      st.presetId = pid
      const src = await this.apiRequest('hq3d.getBlueprintSource', { presetId: pid, blueprintId: pid })
      if (src?.ok && src.code) {
        st.code = src.code
        st.unit = src.unit || 'm'
        st.selectedPart = ''
        st.txMessage = ''
        await this.runStudioEval({ replace: true, includePng: st.viewportMode === 'png', includeSvg: st.viewportMode === 'svg' })
      }
    }))

    container.querySelector('#st-unit-select')?.addEventListener('change', (e) => {
      st.unit = e.target.value
      if (st.result) {
        delete st.result.pngBase64
        delete st.result.svg
      }
    })
    container.querySelector('#studio-code')?.addEventListener('input', (e) => {
      st.code = e.target.value
      if (st.result) {
        delete st.result.pngBase64
        delete st.result.svg
      }
    })
    container.querySelector('#btn-st-compile')?.addEventListener('click', () => this.safeRun(async () => {
      st.code = container.querySelector('#studio-code')?.value || st.code
      st.txMessage = ''
      await this.runStudioEval({ includePng: st.viewportMode === 'png', includeSvg: st.viewportMode === 'svg' })
    }))

    for (const [label, txAction] of [['#btn-st-ckpt', 'checkpoint'], ['#btn-st-undo', 'undo'], ['#btn-st-rollback', 'rollback'], ['#btn-st-reset', 'reset']]) {
      container.querySelector(label)?.addEventListener('click', () => this.safeRun(async () => {
        const r = await this.apiRequest('hq3d.studioAction', {
          action: 'tx',
          studioId: st.studioId,
          txAction,
          part: st.selectedPart || undefined,
          includePng: st.viewportMode === 'png',
          includeSvg: st.viewportMode === 'svg',
          view: st.pngView,
          size: 768
        })
        if (r?.ok) {
          st.result = r
          st.txMessage = r.txMessage || `${txAction} complete`
        } else {
          st.txMessage = ''
          this.toast(r?.error || `${txAction} failed`)
        }
        this.renderStudioView()
      }))
    }

    container.querySelector('#btn-st-strict')?.addEventListener('click', (e) => {
      st.strict = !st.strict
      const btn = e.currentTarget
      btn.textContent = `Strict: ${st.strict ? 'ON' : 'OFF'}`
      btn.classList.toggle('ok', st.strict)
      btn.classList.toggle('warn', !st.strict)
    })

    for (const el of container.querySelectorAll('[data-snippet-idx]')) {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.snippetIdx)
        const snip = STUDIO_SNIPPETS[idx]?.[1]
        if (!snip) return
        st.code = `${st.code.trim()}\n\n${snip}`
        this.renderStudioView()
      })
    }

    for (const el of container.querySelectorAll('[data-st-export]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const format = el.dataset.stExport
        const code = container.querySelector('#studio-code')?.value || st.code
        const out = await this.apiRequest('hq3d.exportSculta', {
          code,
          format,
          strict: st.strict,
          unit: st.unit,
          view: st.pngView,
          size: 768
        })
        if (out?.ok && out.dataBase64) {
          downloadBase64File(out.dataBase64, out.filename, out.mimeType)
          this.toast(`Exported ${out.filename}`)
        } else {
          this.toast(out?.error || 'Export failed')
        }
      }))
    }

    container.querySelector('#st-assign-kind')?.addEventListener('change', (e) => {
      st.assignKind = e.target.value
      st.assignId = ''
      this.renderStudioView()
    })
    container.querySelector('#btn-st-deploy')?.addEventListener('click', () => this.safeRun(async () => {
      const kind = container.querySelector('#st-assign-kind').value
      const id = container.querySelector('#st-assign-id').value
      const code = container.querySelector('#studio-code')?.value || st.code
      st.code = code
      const out = await this.apiRequest('hq3d.compileSculta', {
        code,
        strict: st.strict,
        unit: st.unit,
        modelName: `studio-${Date.now().toString(36)}`,
        assignTarget: { kind, id }
      })
      if (out?.ok) {
        st.result = { ...(st.result || {}), ...out }
        this.toast(`Deployed custom model to ${kind}`)
        this.onRefresh()
      } else {
        this.toast(out?.error || 'Deploy failed')
      }
      this.renderStudioView()
    }))

    container.querySelector('#btn-st-toggle-spec')?.addEventListener('click', () => {
      st.specOpen = !st.specOpen
      if (st.specOpen && !st.specText) this.loadStudioSpec(st.specTopic)
      else this.renderStudioView()
    })
    for (const el of container.querySelectorAll('[data-spec-topic]')) {
      el.addEventListener('click', () => this.loadStudioSpec(el.dataset.specTopic))
    }
  }

  renderBotsTeams(targetEl) {
    const squads = this.snap.squads || []
    const bots = this.snap.bots || []
    const hosts = this.snap.hosts || []
    const botsById = new Map(bots.map((b) => [b.id, b]))
    const bps = this.snap.blueprints.filter((b) => b.category === 'mecha' || b.category === 'worker')

    targetEl.innerHTML = `
      <div class="card" style="margin-bottom:10px">
        <div class="card-title">
          <span>SQUADS COMMAND DOCK (${squads.length})</span>
          <div class="row">
            <button class="btn sm" id="btn-sq-fold-idle">Fold Idle</button>
            <button class="btn sm" id="btn-sq-expand-all">Expand All</button>
          </div>
        </div>
        <div class="squad-dock">
          ${squads.map((sq) => {
            const sqBots = (sq.botIds || []).map((id) => botsById.get(id)).filter(Boolean)
            const isSel =
              (this.selection?.kind === 'squad' && this.selection.id === sq.id) ||
              (this.selection?.kind === 'bot' && this.selection.squadId === sq.id)
            return renderSquadDockCard(sq, sqBots, hosts, {
              surface: 'manage',
              expanded: this.isDockCardExpanded('manage', sq.id),
              folded: this.isSquadCollapsed(sq.id),
              blocked: isSquadBlocked(sq, this.snap),
              inlineMode: this.inlineEditors.get(`manage:${sq.id}`) || null,
              draft: this.broadcastDrafts.get(sq.id) || '',
              receipts: this.broadcastReceipts.get(sq.id) || [],
              allBots: bots,
              pending: this.pendingSquadActions.has(sq.id),
              selected: isSel
            })
          }).join('')}
        </div>
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>CREATE SQUADRON</span></div>
        <div class="row">
          <input class="input" id="new-squad-name" placeholder="Squadron name..." style="flex:1" />
          <button class="btn ok" id="btn-create-squad">+ Create Squad</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>PROPOSE NEW BOT (ORCA KERNEL)</span></div>
        <div class="row">
          <input class="input" id="propose-bot-name" placeholder="bot-name" style="width:120px" />
          <input class="input" id="propose-bot-agent" placeholder="codex/claude" style="width:95px" value="codex" />
          <input class="input" id="propose-bot-purpose" placeholder="Purpose..." style="flex:1" />
        </div>
        <button class="btn ok" id="btn-propose-bot">+ Propose Bot (Offer)</button>
      </div>

      ${squads.map((sq) => {
        const assignable = bots.filter((b) => !sq.botIds.includes(b.id) && (sq.id !== 'squad-command' || b.role === 'copilot'))
        return `
        <div class="card" style="margin-bottom:10px" data-sq="${esc(sq.id)}">
          <div class="card-title">
            <span style="color:${esc(sq.colorHex)}">${esc(sq.name)} (${sq.botIds.length})</span>
            <div class="row">
              <button class="btn sm" data-sq-forge="${esc(sq.id)}">Studio</button>
              <button class="btn sm" data-sq-rename="${esc(sq.id)}">Rename</button>
              ${squads.length > 1 ? `<button class="btn crit sm" data-sq-disband="${esc(sq.id)}">Disband</button>` : ''}
            </div>
          </div>
          ${this.renamingSquadId === sq.id ? `
            <div class="row">
              <input class="input" id="inline-rename-sq" data-dirty-key="sq-rename-${esc(sq.id)}" value="${esc(sq.name)}" style="flex:1" />
              <button class="btn ok sm" data-sq-rename-save="${esc(sq.id)}">Save</button>
              <button class="btn sm" id="btn-sq-rename-cancel">Cancel</button>
            </div>
          ` : ''}
          <div class="swatch-grid">
            ${SQUAD_COLORS.map(([cname, hex]) => `
              <button class="swatch ${sq.color === cname ? 'active' : ''}" style="background:${hex}" title="${cname}" data-sq-col="${esc(sq.id)}" data-col="${cname}"></button>
            `).join('')}
            <input type="color" value="${esc(sq.colorHex)}" data-sq-hex="${esc(sq.id)}" title="Custom Hex" style="width:26px;height:20px;border:none;background:none;cursor:pointer" />
          </div>
          <div class="row">
            <select class="select" data-sq-bp="${esc(sq.id)}" style="flex:1">
              ${bps.map((bp) => `<option value="${esc(bp.id)}" ${sq.blueprintId === bp.id ? 'selected' : ''}>${esc(bp.name)}</option>`).join('')}
            </select>
            <select class="select" data-sq-addbot="${esc(sq.id)}" style="width:140px">
              <option value="">+ Assign Bot...</option>
              ${assignable.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <input class="input" data-sq-bcast-txt="${esc(sq.id)}" data-dirty-key="sq-broadcast-${esc(sq.id)}" placeholder="Squad broadcast mission..." style="flex:1" />
            <button class="btn ok sm" data-sq-bcast="${esc(sq.id)}">Broadcast</button>
          </div>
          <div>
            ${sq.botIds.map((bid) => {
              const b = bots.find((x) => x.id === bid)
              if (!b) return ''
              return `<div class="feed-row">
                <span style="cursor:pointer" data-pick-bot="${esc(b.id)}">${esc(b.name)}${b.id === sq.leaderBotId ? ' ★' : ''} · ${esc(b.state)}</span>
                <button class="btn sm" data-sq-eject="${esc(sq.id)}" data-bot="${esc(b.id)}">Eject</button>
              </div>`
            }).join('') || '<span class="badge">Empty squadron</span>'}
          </div>
        </div>
      `}).join('')}
    `

    targetEl.querySelector('#btn-sq-fold-idle')?.addEventListener('click', () => {
      this.onFoldIdle()
      this.renderActiveSurface()
    })
    targetEl.querySelector('#btn-sq-expand-all')?.addEventListener('click', () => {
      this.onExpandAll()
      this.renderActiveSurface()
    })

    targetEl.querySelector('#btn-create-squad')?.addEventListener('click', () => this.safeRun(async () => {
      const name = targetEl.querySelector('#new-squad-name').value
      const res = await this.apiRequest('hq3d.manageSquad', { action: 'create', name })
      this.dirtyFields.delete('new-squad-name')
      this.toast(res?.detail || 'Squad created')
      this.onRefresh()
    }))
    targetEl.querySelector('#btn-propose-bot')?.addEventListener('click', () => this.safeRun(async () => {
      const name = targetEl.querySelector('#propose-bot-name').value
      const agent = targetEl.querySelector('#propose-bot-agent').value
      const purpose = targetEl.querySelector('#propose-bot-purpose').value
      const res = await this.apiRequest('hq3d.proposeBot', { name, agent, purpose })
      this.dirtyFields.delete('propose-bot-name')
      this.dirtyFields.delete('propose-bot-agent')
      this.dirtyFields.delete('propose-bot-purpose')
      this.toast(res?.detail || 'Bot proposed')
    }))
    for (const el of targetEl.querySelectorAll('[data-sq-forge]')) {
      el.addEventListener('click', () => {
        const sq = squads.find((s) => s.id === el.dataset.sqForge)
        if (sq) this.openInForge({ kind: 'squad', id: sq.id, blueprintId: sq.blueprintId, customModelKey: sq.customModelKey, colorHex: sq.colorHex })
      })
    }
    for (const el of targetEl.querySelectorAll('[data-sq-col]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'setColor', squadId: el.dataset.sqCol, color: el.dataset.col })
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-hex]')) {
      el.addEventListener('change', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'setColor', squadId: el.dataset.sqHex, color: el.value })
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-bp]')) {
      el.addEventListener('change', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'setBlueprint', squadId: el.dataset.sqBp, blueprintId: el.value })
        el.blur()
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-addbot]')) {
      el.addEventListener('change', () => this.safeRun(async () => {
        if (!el.value) return
        await this.apiRequest('hq3d.manageSquad', { action: 'assignBot', squadId: el.dataset.sqAddbot, botId: el.value })
        el.blur()
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-eject]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'ejectBot', squadId: el.dataset.sqEject, botId: el.dataset.bot })
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-rename]')) {
      el.addEventListener('click', () => {
        this.renamingSquadId = el.dataset.sqRename
        this.renderActiveSurface()
      })
    }
    targetEl.querySelector('#btn-sq-rename-cancel')?.addEventListener('click', () => {
      const prev = this.renamingSquadId
      this.renamingSquadId = ''
      this.dirtyFields.delete('inline-rename-sq')
      if (prev) this.dirtyFields.delete(`sq-rename-${prev}`)
      this.renderActiveSurface()
    })
    for (const el of targetEl.querySelectorAll('[data-sq-rename-save]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const sid = el.dataset.sqRenameSave
        const nextName = targetEl.querySelector('#inline-rename-sq')?.value || ''
        if (!nextName.trim()) {
          this.toast('Squad name required')
          return
        }
        const res = await this.apiRequest('hq3d.manageSquad', { action: 'rename', squadId: sid, name: nextName.trim() })
        this.renamingSquadId = ''
        this.dirtyFields.delete('inline-rename-sq')
        if (sid) this.dirtyFields.delete(`sq-rename-${sid}`)
        this.toast(res?.detail || 'Squad renamed')
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-disband]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'disband', squadId: el.dataset.sqDisband })
        this.onRefresh()
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-sq-bcast]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const sid = el.dataset.sqBcast
        const body = targetEl.querySelector(`[data-sq-bcast-txt="${cssEsc(sid)}"]`)?.value || ''
        const res = await this.apiRequest('hq3d.sendBotMessage', {
          targetKind: 'squad',
          targetId: sid,
          type: 'handoff',
          subject: 'Squadron Mission Broadcast',
          body
        })
        if (res?.ok) this.dirtyFields.delete(`sq-broadcast-${sid}`)
        this.toast(res?.ok ? 'Squadron broadcast sent' : 'Broadcast failed')
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-pick-bot]')) {
      el.addEventListener('click', () => {
        const b = bots.find((x) => x.id === el.dataset.pickBot)
        if (b) {
          this.selectEntity({ kind: 'bot', id: b.id, botName: b.name })
          this.onOpenView('theater')
        }
      })
    }
  }

  renderWiki(targetEl) {
    const t = this.wikiState.tree
    const hubId = this.snap?.config?.llmWikiHubId || t?.hubId || ''
    targetEl.innerHTML = `
      <div class="card" style="margin-bottom:10px">
        <div class="card-title">
          <span>LLM WIKI ORBITAL ARCHIVE</span>
          <span class="badge ${t?.available ? 'ok' : 'warn'}">${t?.available ? 'CONNECTED' : 'UNAVAILABLE'}</span>
        </div>
        <div class="row">
          <input class="input" id="wiki-hub-id" value="${esc(hubId)}" placeholder="Notion Hub/Space UUID..." style="flex:1" />
          <button class="btn sm" id="btn-wiki-tree">Tree</button>
          <button class="btn warn sm" id="btn-wiki-lint">Lint</button>
        </div>
        <div class="row">
          <input class="input" id="wiki-search-q" placeholder="Search Notion LLM Wiki..." style="flex:1" />
          <button class="btn sm" id="btn-wiki-search">Search</button>
        </div>
        ${!t?.available && t?.reason ? `<span class="badge warn" style="white-space:normal">${esc(t.reason)}</span>` : ''}
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>PAGES &amp; SEARCH RESULTS</span></div>
        ${renderWikiTreeNodes(t?.nodes || [])}
        ${(this.wikiState.search?.results || []).map((r) => `
          <div class="feed-row">
            <span>[HIT] ${esc(r.title || r.id)}</span>
            <button class="btn sm" data-wiki-read="${esc(r.id)}">Read</button>
          </div>
        `).join('') || ''}
        ${!t?.nodes?.length && !this.wikiState.search?.results?.length ? '<span class="badge">No pages loaded</span>' : ''}
      </div>

      ${this.wikiState.page ? `
        <div class="card" style="margin-bottom:10px">
          <div class="card-title"><span>${esc(this.wikiState.page.title)}</span></div>
          <pre class="pre-box">${esc(this.wikiState.page.markdown || this.wikiState.page.reason || '')}</pre>
        </div>
      ` : ''}

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>APPEND WIKI LOG ENTRY</span></div>
        <div class="row">
          <input class="input" id="wiki-log-entry" placeholder="Log milestone to Space..." style="flex:1" />
          <button class="btn ok sm" id="btn-wiki-log">Log</button>
        </div>
        ${this.wikiState.lintOut ? `<pre class="pre-box">${esc(this.wikiState.lintOut)}</pre>` : ''}
      </div>

      <div class="card">
        <div class="card-title"><span>UPSERT WIKI PAGE</span></div>
        <input class="input" id="wiki-upsert-title" placeholder="Compiled page title..." />
        <textarea class="textarea" id="wiki-upsert-md" style="min-height:80px" placeholder="# Page Markdown..."></textarea>
        <button class="btn ok" id="btn-wiki-upsert">Upsert Page</button>
      </div>
    `
    targetEl.querySelector('#btn-wiki-tree')?.addEventListener('click', () => this.safeRun(async () => {
      const id = targetEl.querySelector('#wiki-hub-id').value
      this.dirtyFields.delete('wiki-hub-id')
      this.wikiState.tree = await this.apiRequest('hq3d.wikiQuery', { action: 'tree', hubId: id })
      this.renderActiveSurface()
    }))
    targetEl.querySelector('#btn-wiki-search')?.addEventListener('click', () => this.safeRun(async () => {
      const query = targetEl.querySelector('#wiki-search-q').value
      this.dirtyFields.delete('wiki-search-q')
      this.wikiState.search = await this.apiRequest('hq3d.wikiQuery', { action: 'search', query })
      this.renderActiveSurface()
    }))
    targetEl.querySelector('#btn-wiki-lint')?.addEventListener('click', () => this.safeRun(async () => {
      const spaceId = targetEl.querySelector('#wiki-hub-id').value
      const res = await this.apiRequest('hq3d.wikiAction', { action: 'lint', spaceId })
      this.wikiState.lintOut = res?.output || res?.error || 'Done'
      this.renderActiveSurface()
    }))
    targetEl.querySelector('#btn-wiki-log')?.addEventListener('click', () => this.safeRun(async () => {
      const spaceId = targetEl.querySelector('#wiki-hub-id').value
      const entry = targetEl.querySelector('#wiki-log-entry').value
      const res = await this.apiRequest('hq3d.wikiAction', { action: 'log', spaceId, entry })
      this.dirtyFields.delete('wiki-log-entry')
      this.toast(res?.ok ? 'Appended to Wiki Log' : res?.error || 'Failed')
    }))
    targetEl.querySelector('#btn-wiki-upsert')?.addEventListener('click', () => this.safeRun(async () => {
      const spaceId = targetEl.querySelector('#wiki-hub-id').value
      const title = targetEl.querySelector('#wiki-upsert-title').value
      const markdown = targetEl.querySelector('#wiki-upsert-md').value
      const res = await this.apiRequest('hq3d.wikiAction', { action: 'upsert', spaceId, title, markdown })
      if (res?.ok) {
        this.dirtyFields.delete('wiki-upsert-title')
        this.dirtyFields.delete('wiki-upsert-md')
      }
      this.toast(res?.ok ? 'Wiki page upserted' : res?.error || 'Failed')
    }))
    for (const el of targetEl.querySelectorAll('[data-wiki-read]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        this.wikiState.page = await this.apiRequest('hq3d.wikiQuery', { action: 'read', pageId: el.dataset.wikiRead })
        this.renderActiveSurface()
      }))
    }
  }

  renderMemory(targetEl) {
    const bots = this.memoryState.bots || []
    targetEl.innerHTML = `
      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>NEURAL MEMORY VAULT (20-LINE SOFT CAP)</span></div>
        <div class="row">
          <input class="input" id="mem-search-q" value="${esc(this.memoryState.query)}" placeholder="Cross-bot memory search..." style="flex:1" />
          <button class="btn sm" id="btn-mem-search">Search</button>
        </div>
        ${this.memoryState.matches ? `
          <div class="pre-box">${this.memoryState.matches.map((m) => `[${esc(m.botName)}/${esc(m.file)}] ${esc(m.line)}`).join('\n') || 'No matches'}</div>
        ` : ''}
      </div>

      ${bots.map((m) => {
        const pct = Math.min(100, Math.round((m.lineCount / (m.softCap || 20)) * 100))
        return `
          <div class="card" style="margin-bottom:10px">
            <div class="card-title">
              <span>${esc(m.botName)} (${m.lineCount}/${m.softCap} lines)</span>
              <span class="badge ${m.overBudget ? 'crit' : 'ok'}">${m.overBudget ? 'OVER BUDGET' : 'OK'}</span>
            </div>
            <div class="meter ${m.overBudget ? 'over' : ''}"><span style="width:${pct}%"></span></div>
            <div class="row">
              <input class="input" data-mem-add-txt="${esc(m.botDir)}" data-dirty-key="mem-add-${esc(m.botDir)}" placeholder="Append dated fact..." style="flex:1" />
              <button class="btn ok sm" data-mem-add="${esc(m.botDir)}">Append</button>
            </div>
            <pre class="pre-box">${esc(m.memoryMd || '(empty MEMORY.md)')}</pre>
            <div class="row">
              <input class="input" data-mem-forget-txt="${esc(m.botDir)}" data-dirty-key="mem-forget-${esc(m.botDir)}" placeholder="Exact fact text to forget..." style="flex:1" />
              <button class="btn warn sm" data-mem-forget="${esc(m.botDir)}">Forget</button>
            </div>
            ${(m.dailyNotes || []).length > 0 ? `
              <details>
                <summary class="badge" style="cursor:pointer">Daily Notes (${m.dailyNotes.length})</summary>
                ${m.dailyNotes.map((dn) => `
                  <div style="margin-top:6px">
                    <span class="badge">${esc(dn.name)}</span>
                    <pre class="pre-box">${esc(dn.content)}</pre>
                  </div>
                `).join('')}
              </details>
            ` : ''}
          </div>
        `
      }).join('') || '<div class="card"><span class="badge">No local Bot memories found</span></div>'}
    `
    targetEl.querySelector('#btn-mem-search')?.addEventListener('click', () => this.safeRun(async () => {
      const q = targetEl.querySelector('#mem-search-q').value
      this.memoryState.query = q
      this.dirtyFields.delete('mem-search-q')
      const res = await this.apiRequest('hq3d.memoryQuery', { action: 'search', query: q })
      this.memoryState.matches = res?.matches || []
      this.renderActiveSurface()
    }))
    for (const el of targetEl.querySelectorAll('[data-mem-add]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const dir = el.dataset.memAdd
        const fact = targetEl.querySelector(`[data-mem-add-txt="${cssEsc(dir)}"]`)?.value || ''
        const res = await this.apiRequest('hq3d.memoryAction', { action: 'append', botDir: dir, fact })
        this.dirtyFields.delete(`mem-add-${dir}`)
        this.toast(res?.detail || 'Memory updated')
        this.loadTabData('memory')
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-mem-forget]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const dir = el.dataset.memForget
        const fact = targetEl.querySelector(`[data-mem-forget-txt="${cssEsc(dir)}"]`)?.value || ''
        const res = await this.apiRequest('hq3d.memoryAction', { action: 'forget', botDir: dir, fact })
        this.dirtyFields.delete(`mem-forget-${dir}`)
        this.toast(res?.detail || 'Fact forgotten')
        this.loadTabData('memory')
      }))
    }
  }

  renderSkills(targetEl) {
    const f = this.skillsState.filter
    const list = (this.skillsState.skills || []).filter((s) => f === 'all' || s.source === f)
    const bots = this.snap.bots || []
    targetEl.innerHTML = `
      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>SKILLS ARMORY (${list.length})</span></div>
        <select class="select" id="skill-filter">
          <option value="all" ${f === 'all' ? 'selected' : ''}>All Sources</option>
          <option value="orca-installed" ${f === 'orca-installed' ? 'selected' : ''}>Orca Installed</option>
          <option value="agents-global" ${f === 'agents-global' ? 'selected' : ''}>Agents Global</option>
          <option value="gemini-global" ${f === 'gemini-global' ? 'selected' : ''}>Gemini Global</option>
          <option value="bot-local" ${f === 'bot-local' ? 'selected' : ''}>Bot Custom</option>
        </select>
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>CREATE PER-BOT CUSTOM SKILL</span></div>
        <div class="row">
          <select class="select" id="skill-bot-dir" style="width:140px">
            ${bots.map((b) => `<option value="${esc(b.dirName)}">${esc(b.name)}</option>`).join('')}
          </select>
          <input class="input" id="skill-kebab-name" placeholder="kebab-skill-name" style="flex:1" />
        </div>
        <textarea class="textarea" id="skill-md-body" style="min-height:70px" placeholder="---&#10;name: custom-skill&#10;description: ...&#10;---"></textarea>
        <button class="btn ok" id="btn-create-skill">Write Bot SKILL.md</button>
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>CATALOG</span></div>
        ${list.slice(0, 60).map((s) => `
          <div class="feed-row">
            <span><strong>${esc(s.name)}</strong> [${esc(s.source)}] ${s.botName ? `(${esc(s.botName)})` : ''}</span>
            ${s.filePath ? `<button class="btn sm" data-read-skill="${esc(s.filePath)}" data-skill-name="${esc(s.name)}">Read</button>` : ''}
          </div>
        `).join('') || '<span class="badge">No skills matching filter</span>'}
      </div>

      ${this.skillsState.selectedContent ? `
        <div class="card">
          <div class="card-title"><span>SKILL.MD · ${esc(this.skillsState.selectedName)}</span></div>
          <pre class="pre-box">${esc(this.skillsState.selectedContent)}</pre>
        </div>
      ` : ''}
    `
    targetEl.querySelector('#skill-filter')?.addEventListener('change', (e) => {
      this.skillsState.filter = e.target.value
      this.renderActiveSurface()
    })
    targetEl.querySelector('#btn-create-skill')?.addEventListener('click', () => this.safeRun(async () => {
      const botDir = targetEl.querySelector('#skill-bot-dir')?.value || ''
      const skillName = targetEl.querySelector('#skill-kebab-name')?.value || ''
      const markdown = targetEl.querySelector('#skill-md-body')?.value || ''
      const res = await this.apiRequest('hq3d.skillsAction', { action: 'createBotSkill', botDir, skillName, markdown })
      if (res?.ok) this.dirtyFields.clear()
      this.toast(res?.ok ? `Created skill ${skillName}` : res?.error || 'Failed')
      this.loadTabData('skills')
    }))
    for (const el of targetEl.querySelectorAll('[data-read-skill]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.skillsQuery', { action: 'read', filePath: el.dataset.readSkill })
        this.skillsState.selectedName = el.dataset.skillName
        this.skillsState.selectedContent = res?.content || res?.error || ''
        this.renderActiveSurface()
      }))
    }
  }

  renderMcp(targetEl) {
    const bots = this.snap.bots || []
    const servers = this.mcpState.servers || []
    targetEl.innerHTML = `
      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>MCP REACTOR GRID (${servers.length})</span></div>
        <div class="row">
          <select class="select" id="mcp-bot-filter" style="flex:1">
            <option value="">Global + Local Client Configs</option>
            ${bots.map((b) => `<option value="${esc(b.name)}" ${this.mcpState.botFilter === b.name ? 'selected' : ''}>Bot: ${esc(b.name)}</option>`).join('')}
          </select>
          <button class="btn sm" id="btn-mcp-reload">Load</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:10px">
        <div class="card-title"><span>ATTACH TOOL TO BOT</span></div>
        <div class="row">
          <select class="select" id="mcp-add-bot" style="width:120px">
            ${bots.map((b) => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join('')}
          </select>
          <input class="input" id="mcp-add-name" placeholder="tool-name" style="width:110px" />
          <input class="input" id="mcp-add-target" placeholder="https://... or command" style="flex:1" />
        </div>
        <button class="btn ok" id="btn-mcp-add">+ Add Bot Tool</button>
      </div>

      <div class="card">
        <div class="card-title"><span>SERVERS (SECRETS REDACTED)</span></div>
        ${servers.map((srv) => `
          <div class="feed-row">
            <span><strong>${esc(srv.name)}</strong> [${esc(srv.scope)}] ${esc(srv.target)} ${srv.envKeys?.length ? `(env: ${esc(srv.envKeys.join(','))}=***REDACTED***)` : ''}</span>
            ${srv.scope === 'bot-own' && srv.botName ? `
              <div class="row">
                <button class="btn sm" data-mcp-conn="${esc(srv.name)}" data-mcp-bot="${esc(srv.botName)}">Connect</button>
                <button class="btn crit sm" data-mcp-rm="${esc(srv.name)}" data-mcp-bot="${esc(srv.botName)}">Rm</button>
              </div>
            ` : ''}
          </div>
        `).join('') || '<span class="badge">No MCP servers found</span>'}
      </div>
    `
    targetEl.querySelector('#btn-mcp-reload')?.addEventListener('click', () => {
      this.mcpState.botFilter = targetEl.querySelector('#mcp-bot-filter')?.value || ''
      this.loadTabData('mcp')
    })
    targetEl.querySelector('#btn-mcp-add')?.addEventListener('click', () => this.safeRun(async () => {
      const botName = targetEl.querySelector('#mcp-add-bot')?.value || ''
      const name = targetEl.querySelector('#mcp-add-name')?.value || ''
      const target = targetEl.querySelector('#mcp-add-target')?.value || ''
      const res = await this.apiRequest('hq3d.mcpAction', { action: 'add', botName, name, target })
      if (res?.ok) this.dirtyFields.clear()
      this.toast(res?.detail || 'MCP updated')
      this.loadTabData('mcp')
    }))
    for (const el of targetEl.querySelectorAll('[data-mcp-conn]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.mcpAction', { action: 'connect', botName: el.dataset.mcpBot, name: el.dataset.mcpConn })
        this.toast(res?.detail || 'Connect invoked')
      }))
    }
    for (const el of targetEl.querySelectorAll('[data-mcp-rm]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.mcpAction', { action: 'rm', botName: el.dataset.mcpBot, name: el.dataset.mcpRm })
        this.toast(res?.detail || 'Removed')
        this.loadTabData('mcp')
      }))
    }
  }
}
