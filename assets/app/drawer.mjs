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

const STARTER_FORGE_SCRIPT = `frame = box(0.45, 0.30, 0.55, at=(0, 0, 0.90))
  | add(box(0.24, 0.20, 0.60, at=(-0.20, 0, 0.30)))
  | add(box(0.24, 0.20, 0.60, at=(0.20, 0, 0.30)))
  | bevel(sharp, 0.008)
  | mat("chassis", color=(0.18, 0.22, 0.30), metallic=0.80, roughness=0.28)

armor = box(0.68, 0.40, 0.36, at=(0, 0.02, 1.04))
  | add(box(0.28, 0.28, 0.26, at=(0, 0.02, 1.44)))
  | bevel(sharp, 0.008)
  | mat("armor", color=(0.00, 0.94, 1.00), metallic=0.58, roughness=0.22)

visor = box(0.22, 0.08, 0.08, at=(0, 0.16, 1.44))
  | mat("visor", color=(1.0, 0.72, 0.0), metallic=0.2, roughness=0.1, emissive=(1.0, 0.65, 0.0), emissive_strength=2.2)`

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
          <button class="btn" data-wiki-read="${esc(n.id)}">READ</button>
        </div>
        ${kids}
      `
    })
    .join('')
}

export class CommandDrawer {
  constructor(bodyEl, tabsEl, apiRequest, toastFn, onRefresh) {
    this.bodyEl = bodyEl
    this.tabsEl = tabsEl
    this.apiRequest = apiRequest
    this.toast = toastFn
    this.onRefresh = onRefresh

    this.activeTab = 'inspect'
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
    this.forgeState = {
      code: STARTER_FORGE_SCRIPT,
      compileResult: null,
      compiling: false,
      preview: null,
      assignKind: 'bot',
      assignId: ''
    }
    this.armedStopDispatch = ''
    this.renamingSquadId = ''
    this.dirtyFields = new Set()

    this.tabsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]')
      if (!btn) return
      this.setTab(btn.dataset.tab)
    })

    this.bodyEl.addEventListener('input', (e) => {
      const el = e.target
      if (!el) return
      if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return
      if (el.tagName === 'INPUT' && el.type === 'color') return
      const key = el.id || el.dataset?.dirtyKey
      if (key) this.dirtyFields.add(key)
    })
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
    for (const el of this.tabsEl.querySelectorAll('[data-tab]')) {
      el.classList.toggle('active', el.dataset.tab === tab)
    }
    if (this.forgeState.preview && tab !== 'forge') {
      this.forgeState.preview.dispose()
      this.forgeState.preview = null
    }
    this.loadTabData(tab)
    this.render()
  }

  setSnapshot(snap) {
    this.snap = snap
    if (!this.selection.id && snap?.bots?.length) {
      this.selection = { kind: 'bot', id: snap.bots[0].id, botName: snap.bots[0].name }
    }
    if (
      this.activeTab === 'wiki' &&
      snap?.config?.llmWikiHubId &&
      (!this.wikiState.tree || (!this.wikiState.tree.available && this.wikiState.tree.hubId !== snap.config.llmWikiHubId))
    ) {
      this.loadTabData('wiki')
    }
    const ae = document.activeElement
    const isEditing = Boolean(
      ae && this.bodyEl.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')
    )
    if (this.activeTab === 'forge' || isEditing || this.dirtyFields.size > 0 || Boolean(this.renamingSquadId)) {
      return
    }
    this.render()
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

  async openInForge({ kind, id, blueprintId, customModelKey, colorHex }) {
    this.forgeState.assignKind = kind
    this.forgeState.assignId = id
    this.forgeState.compileResult = null
    await this.safeRun(async () => {
      const src = await this.apiRequest('hq3d.getBlueprintSource', { blueprintId, customModelKey, colorHex })
      if (src?.ok && src.code) {
        this.forgeState.code = src.code
      }
    })
    this.setTab('forge')
  }

  async compileForgeCurrent() {
    if (this.forgeState.compiling) return
    this.forgeState.compiling = true
    try {
      const out = await this.apiRequest('hq3d.compileSculta', { code: this.forgeState.code, strict: true })
      this.forgeState.compileResult = out
    } catch (err) {
      this.forgeState.compileResult = { ok: false, error: err?.message || String(err) }
    } finally {
      this.forgeState.compiling = false
    }
    if (this.activeTab === 'forge') {
      this.render()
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
          this.render()
        } catch (err) {
          this.botDetailFailedId = botId
          throw err
        } finally {
          if (this.botDetailLoadingId === botId) {
            this.botDetailLoadingId = ''
          }
        }
      } else if (tab === 'wiki') {
        const cfgHub = this.snap?.config?.llmWikiHubId || ''
        if (!this.wikiState.tree || !this.wikiState.tree.available || (cfgHub && this.wikiState.tree.hubId !== cfgHub)) {
          try {
            this.wikiState.tree = await this.apiRequest('hq3d.wikiQuery', {
              action: 'tree',
              hubId: cfgHub
            })
          } catch (err) {
            this.wikiState.tree = {
              available: false,
              hubId: cfgHub,
              nodes: [],
              reason: err?.message || String(err)
            }
          }
          this.render()
        }
      } else if (tab === 'memory') {
        const res = await this.apiRequest('hq3d.memoryQuery', { action: 'list' })
        this.memoryState.bots = res?.bots || []
        this.render()
      } else if (tab === 'skills') {
        const res = await this.apiRequest('hq3d.skillsQuery', { action: 'list' })
        this.skillsState.skills = res?.skills || []
        this.render()
      } else if (tab === 'mcp') {
        const res = await this.apiRequest('hq3d.mcpQuery', {
          action: 'list',
          botName: this.mcpState.botFilter || undefined
        })
        this.mcpState.servers = res?.servers || []
        this.render()
      } else if (tab === 'forge' && !this.forgeState.compileResult && !this.forgeState.compiling) {
        await this.compileForgeCurrent()
      }
    } catch (err) {
      this.toast(`Load error: ${err?.message || err}`)
    }
  }

  render() {
    if (!this.snap) {
      this.bodyEl.innerHTML = '<div class="card"><div class="card-title">BOOTING COMMAND MATRIX...</div></div>'
      return
    }
    switch (this.activeTab) {
      case 'inspect':
        this.renderInspect()
        break
      case 'bots':
        this.renderBotsTeams()
        break
      case 'wiki':
        this.renderWiki()
        break
      case 'memory':
        this.renderMemory()
        break
      case 'skills':
        this.renderSkills()
        break
      case 'mcp':
        this.renderMcp()
        break
      case 'forge':
        this.renderForge()
        break
    }
  }

  renderInspect() {
    const sel = this.selection || { kind: 'core', id: 'magi-core' }

    if (sel.kind === 'worker') {
      const w = (this.snap.workers || []).find((x) => x.id === sel.id)
      if (!w) {
        this.bodyEl.innerHTML = '<div class="card">Worker pod is no longer active.</div>'
        return
      }
      const inspOut =
        this.inspectedWorker && this.inspectedWorker.dispatchId === w.dispatchId
          ? this.inspectedWorker.raw
          : null

      this.bodyEl.innerHTML = `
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
            ${w.workspaceId ? `<button class="btn" id="btn-worker-open-ws">OPEN WORKSPACE</button>` : ''}
            ${w.dispatchId ? `<button class="btn ok" id="btn-worker-inspect">INSPECT WORKER</button>` : ''}
            ${w.dispatchId ? `<button class="btn crit" id="btn-worker-stop">${this.armedStopDispatch === w.dispatchId ? 'CONFIRM STOP' : 'STOP WORKER'}</button>` : ''}
            ${w.bot ? `<button class="btn" id="btn-worker-goto-bot">BOT: ${esc(w.bot)}</button>` : ''}
          </div>
          ${inspOut ? `<pre class="pre-box">${esc(JSON.stringify(inspOut, null, 2))}</pre>` : ''}
        </div>
      `

      this.bodyEl.querySelector('#btn-worker-open-ws')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openSession', { workspaceId: w.workspaceId, terminalId: w.terminalId })
        this.toast(res?.detail || 'Opened workspace')
      }))
      this.bodyEl.querySelector('#btn-worker-inspect')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.inspectWorker', { dispatchId: w.dispatchId })
        if (res?.ok && res.raw) {
          this.inspectedWorker = { dispatchId: w.dispatchId, raw: res.raw }
          this.render()
        }
        this.toast(res?.ok ? 'Worker inspected' : res?.detail || 'Failed')
      }))
      this.bodyEl.querySelector('#btn-worker-stop')?.addEventListener('click', () => this.safeRun(async () => {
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
      this.bodyEl.querySelector('#btn-worker-goto-bot')?.addEventListener('click', () => {
        const b = this.snap.bots.find((x) => x.name === w.bot)
        if (b) this.selectEntity({ kind: 'bot', id: b.id, botName: b.name })
      })
      return
    }

    if (sel.kind === 'bot') {
      const bot = this.snap.bots.find((b) => b.id === sel.id || b.name === sel.botName) || this.snap.bots[0]
      if (!bot) {
        this.bodyEl.innerHTML = '<div class="card">No Bots discovered yet. Use BOTS & TEAMS to propose one.</div>'
        return
      }
      const det = this.botDetail?.bot?.id === bot.id ? this.botDetail : null
      if (!det && this.botDetailLoadingId !== bot.id && this.botDetailFailedId !== bot.id) {
        this.loadTabData('inspect')
      }
      const squad = this.snap.squads.find((s) => s.id === bot.squadId)
      const workers = this.snap.workers.filter((w) => w.bot === bot.name)

      this.bodyEl.innerHTML = `
        <div class="card">
          <div class="card-title">
            <span>MECHA UNIT · ${esc(bot.name)}</span>
            <span class="badge ${bot.state === 'working' ? 'ok' : ''}">${esc(bot.state.toUpperCase())}</span>
          </div>
          <div class="row">
            <span class="badge">SQUAD: ${esc(squad?.name || bot.squadName)}</span>
            <span class="badge">CHASSIS: ${esc(bot.blueprintId)}</span>
            <span class="badge">AGENT: ${esc(bot.agent)}</span>
          </div>
          <div class="row">
            <button class="btn ok" id="btn-open-bot-orca">OPEN IN ORCA</button>
            <button class="btn" id="btn-bot-rex-term">+ REX TERM</button>
            <button class="btn" id="btn-bot-to-forge">LOAD IN FORGE</button>
          </div>
        </div>

        <div class="card">
          <div class="card-title"><span>DISPATCH HANDOFF / QUESTION</span></div>
          <div class="row">
            <select class="select" id="bot-msg-type" style="width:110px">
              <option value="handoff">handoff</option>
              <option value="question">question</option>
            </select>
            <input class="input" id="bot-msg-subject" placeholder="Subject..." style="flex:1" />
          </div>
          <textarea class="textarea" id="bot-msg-body" style="min-height:64px" placeholder="Mission details..."></textarea>
          <button class="btn ok" id="btn-send-bot-msg">SEND VIA ORCA KERNEL</button>
        </div>

        <div class="card">
          <div class="card-title">
            <span>SOUL.MD (PATH-JAILED)</span>
            <button class="btn ok" id="btn-save-soul">SAVE SOUL.MD</button>
          </div>
          <textarea class="textarea" id="bot-soul-editor">${esc(det?.soulMd || '')}</textarea>
        </div>

        <div class="card">
          <div class="card-title"><span>LIVE CHATS (${det?.chats?.length ?? 0})</span></div>
          ${(det?.chats || []).slice(0, 5).map((c) => `
            <div class="feed-row">
              <span>${esc(c.title)}</span>
              <button class="btn" data-open-chat="${esc(c.id)}">OPEN</button>
            </div>
          `).join('') || '<span class="badge">No recent chats</span>'}
        </div>

        <div class="card">
          <div class="card-title"><span>BOT ITEMS (${det?.items?.length ?? 0})</span></div>
          <div class="row">
            <input class="input" id="new-item-title" placeholder="New item title..." style="flex:1" />
            <button class="btn ok" id="btn-add-item">+ ITEM</button>
          </div>
          ${(det?.items || []).slice(0, 6).map((it) => `
            <div class="feed-row">
              <span>#${it.number} ${esc(it.title)} (${esc(it.status)})</span>
              <button class="btn ok" data-done-item="${it.number}">DONE</button>
            </div>
          `).join('') || '<span class="badge">No open items</span>'}
        </div>

        <div class="card">
          <div class="card-title"><span>ATTRIBUTED WORKERS (${workers.length})</span></div>
          ${workers.map((w) => `
            <div class="feed-row">
              <span>${esc(w.title)} · ${esc(w.host)} · ${esc(w.state)}</span>
              <div class="row">
                ${w.workspaceId ? `<button class="btn" data-open-ws="${esc(w.workspaceId)}">OPEN</button>` : ''}
                ${w.dispatchId ? `<button class="btn" data-inspect-w="${esc(w.dispatchId)}">SHOW</button>` : ''}
                ${w.dispatchId ? `<button class="btn crit" data-stop-w="${esc(w.dispatchId)}">${this.armedStopDispatch === w.dispatchId ? 'CONFIRM STOP' : 'STOP'}</button>` : ''}
              </div>
            </div>
          `).join('') || '<span class="badge">No active workers</span>'}
          ${this.inspectedWorker && workers.some((w) => w.dispatchId === this.inspectedWorker.dispatchId)
            ? `<pre class="pre-box">${esc(JSON.stringify(this.inspectedWorker.raw, null, 2))}</pre>`
            : ''}
        </div>

        <div class="card">
          <div class="card-title"><span>CONNECTORS · SKILLS · MCP · MEMORY FILES</span></div>
          <div class="row">
            <span class="badge">MEMORY: ${det?.memoryLines ?? 0}/${det?.memorySoftCap ?? 20}L</span>
            <span class="badge">NOTES: ${det?.memoryFiles?.length ?? 0}</span>
            <span class="badge">SKILLS: ${det?.skills?.length ?? 0}</span>
            <span class="badge">MCP: ${det?.mcpTools?.length ?? 0}</span>
          </div>
          ${(det?.connectors || []).map((c) => `
            <div class="feed-row">
              <span>${esc(c.service)} (${esc(c.tool)}) ${c.account ? `· ${esc(c.account)}` : ''}</span>
              <span class="badge ${c.signedIn ? 'ok' : 'warn'}">${c.signedIn ? 'SIGNED IN' : 'OFFLINE'}</span>
            </div>
          `).join('')}
          ${(det?.skills || []).map((sk) => `
            <div class="feed-row"><span>[SKILL] ${esc(sk.name)}</span><span class="badge">${esc(sk.description.slice(0, 40))}</span></div>
          `).join('')}
          ${(det?.mcpTools || []).map((t) => `
            <div class="feed-row"><span>[MCP] ${esc(t.name)}</span><span class="badge">${esc(t.target)}</span></div>
          `).join('')}
          ${(det?.memoryFiles || []).slice(0, 4).map((mf) => `
            <div class="feed-row"><span>[NOTE] ${esc(mf.name)}</span><span class="badge">${mf.preview.split('\n').length}L</span></div>
          `).join('')}
        </div>
      `

      this.bodyEl.querySelector('#btn-open-bot-orca')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.openBotChat', { botName: bot.name })
        this.toast(res?.detail || 'Requested Orca chat open')
      }))
      this.bodyEl.querySelector('#btn-bot-rex-term')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: bot.botHost, sessionLabel: bot.shortName })
        this.toast(res?.detail || 'Rex term launched')
      }))
      this.bodyEl.querySelector('#btn-bot-to-forge')?.addEventListener('click', () => {
        this.openInForge({
          kind: 'bot',
          id: bot.id,
          blueprintId: bot.blueprintId,
          customModelKey: bot.customModelKey,
          colorHex: squad?.colorHex
        })
      })
      this.bodyEl.querySelector('#btn-send-bot-msg')?.addEventListener('click', () => this.safeRun(async () => {
        const type = this.bodyEl.querySelector('#bot-msg-type').value
        const subject = this.bodyEl.querySelector('#bot-msg-subject').value
        const body = this.bodyEl.querySelector('#bot-msg-body').value
        const res = await this.apiRequest('hq3d.sendBotMessage', { targetKind: 'bot', targetId: bot.name, type, subject, body })
        this.dirtyFields.delete('bot-msg-subject')
        this.dirtyFields.delete('bot-msg-body')
        this.toast(res?.ok ? `Dispatched to ${bot.name}` : res?.receipts?.[0]?.detail || 'Failed')
      }))
      this.bodyEl.querySelector('#btn-save-soul')?.addEventListener('click', () => this.safeRun(async () => {
        const content = this.bodyEl.querySelector('#bot-soul-editor').value
        const res = await this.apiRequest('hq3d.updateBotSoul', { botDir: bot.dirName, content })
        if (res?.ok) {
          this.dirtyFields.delete('bot-soul-editor')
          this.botDetailFailedId = ''
        }
        this.toast(res?.ok ? 'SOUL.md saved (backup created)' : res?.error || 'Save failed')
      }))
      this.bodyEl.querySelector('#btn-add-item')?.addEventListener('click', () => this.safeRun(async () => {
        const title = this.bodyEl.querySelector('#new-item-title').value
        const res = await this.apiRequest('hq3d.manageItem', { action: 'add', botName: bot.name, title })
        this.dirtyFields.delete('new-item-title')
        this.botDetailFailedId = ''
        this.toast(res?.detail || 'Item added')
        this.loadTabData('inspect')
      }))
      for (const el of this.bodyEl.querySelectorAll('[data-open-chat]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.openBotChat', { botName: bot.name, chatId: el.dataset.openChat })
          this.toast(res?.detail || 'Opened chat')
        }))
      }
      for (const el of this.bodyEl.querySelectorAll('[data-done-item]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.manageItem', { action: 'done', botName: bot.name, number: Number(el.dataset.doneItem) })
          this.botDetailFailedId = ''
          this.toast(res?.detail || 'Item closed')
          this.loadTabData('inspect')
        }))
      }
      for (const el of this.bodyEl.querySelectorAll('[data-open-ws]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const res = await this.apiRequest('hq3d.openSession', { workspaceId: el.dataset.openWs })
          this.toast(res?.detail || 'Opened workspace')
        }))
      }
      for (const el of this.bodyEl.querySelectorAll('[data-inspect-w]')) {
        el.addEventListener('click', () => this.safeRun(async () => {
          const id = el.dataset.inspectW
          const res = await this.apiRequest('hq3d.inspectWorker', { dispatchId: id })
          if (res?.ok && res.raw) {
            this.inspectedWorker = { dispatchId: id, raw: res.raw }
            this.render()
          }
          this.toast(res?.ok ? 'Worker inspected' : res?.detail || 'Failed')
        }))
      }
      for (const el of this.bodyEl.querySelectorAll('[data-stop-w]')) {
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
      this.bodyEl.innerHTML = `
        <div class="card">
          <div class="card-title">
            <span>HOST CARRIER · ${esc(host.label)}</span>
            <span class="badge ${host.online ? 'ok' : 'crit'}">${host.online ? 'ONLINE' : 'OFFLINE'}</span>
          </div>
          <div class="badge">${esc(host.specs)}</div>
          <div class="row">
            <span class="badge">CPU ${m?.cpuPct ?? 0}%</span>
            <span class="badge">RAM ${m?.ramPct ?? 0}%</span>
            <span class="badge">DISK ${m?.diskPct ?? 0}%</span>
            ${m?.gpu ? `<span class="badge ok">GPU ${m.gpu.utilPct}% · VRAM ${vramPct}%</span>` : ''}
          </div>
          <button class="btn ok" id="btn-host-rex">+ LAUNCH REX TERM ON ${esc(host.label)}</button>
        </div>
        <div class="card">
          <div class="card-title"><span>HOST WORKER PODS (${this.snap.workers.filter((w) => w.host === host.id).length})</span></div>
          ${this.snap.workers.filter((w) => w.host === host.id).map((w) => `
            <div class="feed-row">
              <span style="cursor:pointer" data-pick-worker="${esc(w.id)}">${esc(w.title)} · ${esc(w.bot || 'unattributed')} · ${esc(w.state)}</span>
            </div>
          `).join('') || '<span class="badge">No worker pods</span>'}
        </div>
      `
      this.bodyEl.querySelector('#btn-host-rex')?.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.rexAction', { action: 'launchTerm', host: host.id })
        this.toast(res?.detail || 'Rex term launched')
      }))
      for (const el of this.bodyEl.querySelectorAll('[data-pick-worker]')) {
        el.addEventListener('click', () => {
          const w = this.snap.workers.find((x) => x.id === el.dataset.pickWorker)
          if (w) this.selectEntity({ kind: 'worker', id: w.id, botName: w.bot })
        })
      }
      return
    }

    // Core inspection
    const s = this.snap.summary
    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>NERV MAGI CORE · CENTRAL DOGMA</span>
          <span class="badge ok">DEFCON ${s.defcon}</span>
        </div>
        <div class="row">
          <span class="badge">BOTS: ${s.workingBots}/${s.totalBots}</span>
          <span class="badge">HOSTS: ${s.onlineHosts}/${s.totalHosts}</span>
          <span class="badge">ACTIVE PODS: ${s.activeWorkers}</span>
          <span class="badge ${s.needsYouCount ? 'warn' : ''}">NEED ME: ${s.needsYouCount}</span>
        </div>
        <div class="row">
          <button class="btn" id="btn-go-bots">MANAGE BOTS &amp; SQUADS</button>
          <button class="btn" id="btn-go-forge">OPEN SCULTA FORGE</button>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><span>KNOWLEDGE ORBIT SUMMARY</span></div>
        <div class="row">
          <span class="badge">WIKI: ${this.snap.knowledgeOrbit.wiki.available ? 'ONLINE' : 'OFFLINE'}</span>
          <span class="badge">MEMORY: ${this.snap.knowledgeOrbit.memory.totalLines} lines</span>
          <span class="badge">SKILLS: ${this.snap.knowledgeOrbit.skills.installedCount + this.snap.knowledgeOrbit.skills.globalCount + this.snap.knowledgeOrbit.skills.perBotCount}</span>
          <span class="badge">MCP: ${this.snap.knowledgeOrbit.mcp.globalCount + this.snap.knowledgeOrbit.mcp.perBotCount}</span>
        </div>
      </div>
    `
    this.bodyEl.querySelector('#btn-go-bots')?.addEventListener('click', () => this.setTab('bots'))
    this.bodyEl.querySelector('#btn-go-forge')?.addEventListener('click', () => this.setTab('forge'))
  }

  renderBotsTeams() {
    const squads = this.snap.squads || []
    const bots = this.snap.bots || []
    const bps = this.snap.blueprints.filter((b) => b.category === 'mecha' || b.category === 'worker')

    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title"><span>CREATE SQUAD</span></div>
        <div class="row">
          <input class="input" id="new-squad-name" placeholder="Squadron name..." style="flex:1" />
          <button class="btn ok" id="btn-create-squad">+ SQUAD</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>PROPOSE NEW BOT (ORCA KERNEL)</span></div>
        <div class="row">
          <input class="input" id="propose-bot-name" placeholder="bot-name" style="width:120px" />
          <input class="input" id="propose-bot-agent" placeholder="codex/claude" style="width:95px" value="codex" />
          <input class="input" id="propose-bot-purpose" placeholder="Purpose..." style="flex:1" />
        </div>
        <button class="btn ok" id="btn-propose-bot">+ PROPOSE BOT (OFFER)</button>
      </div>

      ${squads.map((sq) => `
        <div class="card" data-sq="${esc(sq.id)}">
          <div class="card-title">
            <span style="color:${esc(sq.colorHex)}">${esc(sq.name)} (${sq.botIds.length})</span>
            <div class="row">
              <button class="btn" data-sq-forge="${esc(sq.id)}">FORGE</button>
              <button class="btn" data-sq-rename="${esc(sq.id)}">RENAME</button>
              ${squads.length > 1 ? `<button class="btn crit" data-sq-disband="${esc(sq.id)}">DISBAND</button>` : ''}
            </div>
          </div>
          ${this.renamingSquadId === sq.id ? `
            <div class="row">
              <input class="input" id="inline-rename-sq" data-dirty-key="sq-rename-${esc(sq.id)}" value="${esc(sq.name)}" style="flex:1" />
              <button class="btn ok" data-sq-rename-save="${esc(sq.id)}">SAVE</button>
              <button class="btn" id="btn-sq-rename-cancel">CANCEL</button>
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
              ${bots.filter((b) => !sq.botIds.includes(b.id)).map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <input class="input" data-sq-bcast-txt="${esc(sq.id)}" data-dirty-key="sq-broadcast-${esc(sq.id)}" placeholder="Squad broadcast mission..." style="flex:1" />
            <button class="btn ok" data-sq-bcast="${esc(sq.id)}">BROADCAST</button>
          </div>
          <div>
            ${sq.botIds.map((bid) => {
              const b = bots.find((x) => x.id === bid)
              if (!b) return ''
              return `<div class="feed-row">
                <span style="cursor:pointer" data-pick-bot="${esc(b.id)}">${esc(b.name)} · ${esc(b.state)}</span>
                <button class="btn" data-sq-eject="${esc(sq.id)}" data-bot="${esc(b.id)}">EJECT</button>
              </div>`
            }).join('') || '<span class="badge">Empty squadron</span>'}
          </div>
        </div>
      `).join('')}
    `

    this.bodyEl.querySelector('#btn-create-squad')?.addEventListener('click', () => this.safeRun(async () => {
      const name = this.bodyEl.querySelector('#new-squad-name').value
      const res = await this.apiRequest('hq3d.manageSquad', { action: 'create', name })
      this.dirtyFields.delete('new-squad-name')
      this.toast(res?.detail || 'Squad created')
      this.onRefresh()
    }))

    this.bodyEl.querySelector('#btn-propose-bot')?.addEventListener('click', () => this.safeRun(async () => {
      const name = this.bodyEl.querySelector('#propose-bot-name').value
      const agent = this.bodyEl.querySelector('#propose-bot-agent').value
      const purpose = this.bodyEl.querySelector('#propose-bot-purpose').value
      const res = await this.apiRequest('hq3d.proposeBot', { name, agent, purpose })
      this.dirtyFields.delete('propose-bot-name')
      this.dirtyFields.delete('propose-bot-agent')
      this.dirtyFields.delete('propose-bot-purpose')
      this.toast(res?.detail || 'Bot proposed')
    }))

    for (const el of this.bodyEl.querySelectorAll('[data-sq-forge]')) {
      el.addEventListener('click', () => {
        const sq = squads.find((s) => s.id === el.dataset.sqForge)
        if (sq) {
          this.openInForge({
            kind: 'squad',
            id: sq.id,
            blueprintId: sq.blueprintId,
            customModelKey: sq.customModelKey,
            colorHex: sq.colorHex
          })
        }
      })
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-col]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'setColor', squadId: el.dataset.sqCol, color: el.dataset.col })
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-hex]')) {
      el.addEventListener('change', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'setColor', squadId: el.dataset.sqHex, color: el.value })
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-bp]')) {
      el.addEventListener('change', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'setBlueprint', squadId: el.dataset.sqBp, blueprintId: el.value })
        el.blur()
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-addbot]')) {
      el.addEventListener('change', () => this.safeRun(async () => {
        if (!el.value) return
        await this.apiRequest('hq3d.manageSquad', { action: 'assignBot', squadId: el.dataset.sqAddbot, botId: el.value })
        el.blur()
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-eject]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'ejectBot', squadId: el.dataset.sqEject, botId: el.dataset.bot })
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-rename]')) {
      el.addEventListener('click', () => {
        this.renamingSquadId = el.dataset.sqRename
        this.render()
      })
    }
    this.bodyEl.querySelector('#btn-sq-rename-cancel')?.addEventListener('click', () => {
      const prevSquadId = this.renamingSquadId
      this.renamingSquadId = ''
      this.dirtyFields.delete('inline-rename-sq')
      if (prevSquadId) this.dirtyFields.delete(`sq-rename-${prevSquadId}`)
      this.render()
    })
    for (const el of this.bodyEl.querySelectorAll('[data-sq-rename-save]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const sid = el.dataset.sqRenameSave
        const nextName = this.bodyEl.querySelector('#inline-rename-sq')?.value || ''
        if (!nextName.trim()) {
          this.toast('Squad name required')
          return
        }
        const res = await this.apiRequest('hq3d.manageSquad', {
          action: 'rename',
          squadId: sid,
          name: nextName.trim()
        })
        this.renamingSquadId = ''
        this.dirtyFields.delete('inline-rename-sq')
        if (sid) this.dirtyFields.delete(`sq-rename-${sid}`)
        this.toast(res?.detail || 'Squad renamed')
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-disband]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        await this.apiRequest('hq3d.manageSquad', { action: 'disband', squadId: el.dataset.sqDisband })
        this.onRefresh()
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-sq-bcast]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const sid = el.dataset.sqBcast
        const body = this.bodyEl.querySelector(`[data-sq-bcast-txt="${sid}"]`)?.value || ''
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
    for (const el of this.bodyEl.querySelectorAll('[data-pick-bot]')) {
      el.addEventListener('click', () => {
        const b = bots.find((x) => x.id === el.dataset.pickBot)
        if (b) this.selectEntity({ kind: 'bot', id: b.id, botName: b.name })
      })
    }
  }

  renderWiki() {
    const t = this.wikiState.tree
    const hubId = this.snap?.config?.llmWikiHubId || t?.hubId || ''
    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>LLM WIKI ORBITAL ARCHIVE</span>
          <span class="badge ${t?.available ? 'ok' : 'warn'}">${t?.available ? 'CONNECTED' : 'UNAVAILABLE'}</span>
        </div>
        <div class="row">
          <input class="input" id="wiki-hub-id" value="${esc(hubId)}" placeholder="Notion Hub/Space UUID..." style="flex:1" />
          <button class="btn" id="btn-wiki-tree">TREE</button>
          <button class="btn warn" id="btn-wiki-lint">LINT</button>
        </div>
        <div class="row">
          <input class="input" id="wiki-search-q" placeholder="Search Notion LLM Wiki..." style="flex:1" />
          <button class="btn" id="btn-wiki-search">SEARCH</button>
        </div>
        ${!t?.available && t?.reason ? `<span class="badge warn">${esc(t.reason)}</span>` : ''}
      </div>

      <div class="card">
        <div class="card-title"><span>PAGES &amp; SEARCH RESULTS</span></div>
        ${renderWikiTreeNodes(t?.nodes || [])}
        ${(this.wikiState.search?.results || []).map((r) => `
          <div class="feed-row">
            <span>[HIT] ${esc(r.title || r.id)}</span>
            <button class="btn" data-wiki-read="${esc(r.id)}">READ</button>
          </div>
        `).join('') || ''}
        ${!t?.nodes?.length && !this.wikiState.search?.results?.length ? '<span class="badge">No pages loaded</span>' : ''}
      </div>

      ${this.wikiState.page ? `
        <div class="card">
          <div class="card-title"><span>${esc(this.wikiState.page.title)}</span></div>
          <pre class="pre-box">${esc(this.wikiState.page.markdown || this.wikiState.page.reason || '')}</pre>
        </div>
      ` : ''}

      <div class="card">
        <div class="card-title"><span>APPEND WIKI LOG ENTRY</span></div>
        <div class="row">
          <input class="input" id="wiki-log-entry" placeholder="Log milestone to Space..." style="flex:1" />
          <button class="btn ok" id="btn-wiki-log">LOG</button>
        </div>
        ${this.wikiState.lintOut ? `<pre class="pre-box">${esc(this.wikiState.lintOut)}</pre>` : ''}
      </div>

      <div class="card">
        <div class="card-title"><span>UPSERT WIKI PAGE</span></div>
        <input class="input" id="wiki-upsert-title" placeholder="Compiled page title..." />
        <textarea class="textarea" id="wiki-upsert-md" style="min-height:80px" placeholder="# Page Markdown..."></textarea>
        <button class="btn ok" id="btn-wiki-upsert">UPSERT PAGE</button>
      </div>
    `

    this.bodyEl.querySelector('#btn-wiki-tree')?.addEventListener('click', () => this.safeRun(async () => {
      const id = this.bodyEl.querySelector('#wiki-hub-id').value
      this.dirtyFields.delete('wiki-hub-id')
      this.wikiState.tree = await this.apiRequest('hq3d.wikiQuery', { action: 'tree', hubId: id })
      this.render()
    }))
    this.bodyEl.querySelector('#btn-wiki-search')?.addEventListener('click', () => this.safeRun(async () => {
      const query = this.bodyEl.querySelector('#wiki-search-q').value
      this.dirtyFields.delete('wiki-search-q')
      this.wikiState.search = await this.apiRequest('hq3d.wikiQuery', { action: 'search', query })
      this.render()
    }))
    this.bodyEl.querySelector('#btn-wiki-lint')?.addEventListener('click', () => this.safeRun(async () => {
      const spaceId = this.bodyEl.querySelector('#wiki-hub-id').value
      const res = await this.apiRequest('hq3d.wikiAction', { action: 'lint', spaceId })
      this.wikiState.lintOut = res?.output || res?.error || 'Done'
      this.render()
    }))
    this.bodyEl.querySelector('#btn-wiki-log')?.addEventListener('click', () => this.safeRun(async () => {
      const spaceId = this.bodyEl.querySelector('#wiki-hub-id').value
      const entry = this.bodyEl.querySelector('#wiki-log-entry').value
      const res = await this.apiRequest('hq3d.wikiAction', { action: 'log', spaceId, entry })
      this.dirtyFields.delete('wiki-log-entry')
      this.toast(res?.ok ? 'Appended to Wiki Log' : res?.error || 'Failed')
    }))
    this.bodyEl.querySelector('#btn-wiki-upsert')?.addEventListener('click', () => this.safeRun(async () => {
      const spaceId = this.bodyEl.querySelector('#wiki-hub-id').value
      const title = this.bodyEl.querySelector('#wiki-upsert-title').value
      const markdown = this.bodyEl.querySelector('#wiki-upsert-md').value
      const res = await this.apiRequest('hq3d.wikiAction', { action: 'upsert', spaceId, title, markdown })
      if (res?.ok) {
        this.dirtyFields.delete('wiki-upsert-title')
        this.dirtyFields.delete('wiki-upsert-md')
      }
      this.toast(res?.ok ? 'Wiki page upserted' : res?.error || 'Failed')
    }))
    for (const el of this.bodyEl.querySelectorAll('[data-wiki-read]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        this.wikiState.page = await this.apiRequest('hq3d.wikiQuery', { action: 'read', pageId: el.dataset.wikiRead })
        this.render()
      }))
    }
  }

  renderMemory() {
    const bots = this.memoryState.bots || []
    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title"><span>NEURAL MEMORY VAULT (20-LINE SOFT CAP)</span></div>
        <div class="row">
          <input class="input" id="mem-search-q" value="${esc(this.memoryState.query)}" placeholder="Cross-bot memory search..." style="flex:1" />
          <button class="btn" id="btn-mem-search">SEARCH</button>
        </div>
        ${this.memoryState.matches ? `
          <div class="pre-box">${this.memoryState.matches.map((m) => `[${esc(m.botName)}/${esc(m.file)}] ${esc(m.line)}`).join('\n') || 'No matches'}</div>
        ` : ''}
      </div>

      ${bots.map((m) => {
        const pct = Math.min(100, Math.round((m.lineCount / (m.softCap || 20)) * 100))
        return `
          <div class="card">
            <div class="card-title">
              <span>${esc(m.botName)} (${m.lineCount}/${m.softCap} lines)</span>
              <span class="badge ${m.overBudget ? 'crit' : 'ok'}">${m.overBudget ? 'OVER BUDGET' : 'OK'}</span>
            </div>
            <div class="meter ${m.overBudget ? 'over' : ''}"><span style="width:${pct}%"></span></div>
            <div class="row">
              <input class="input" data-mem-add-txt="${esc(m.botDir)}" data-dirty-key="mem-add-${esc(m.botDir)}" placeholder="Append dated fact..." style="flex:1" />
              <button class="btn ok" data-mem-add="${esc(m.botDir)}">APPEND</button>
            </div>
            <pre class="pre-box">${esc(m.memoryMd || '(empty MEMORY.md)')}</pre>
            <div class="row">
              <input class="input" data-mem-forget-txt="${esc(m.botDir)}" data-dirty-key="mem-forget-${esc(m.botDir)}" placeholder="Exact fact text to forget..." style="flex:1" />
              <button class="btn warn" data-mem-forget="${esc(m.botDir)}">FORGET</button>
            </div>
            ${(m.dailyNotes || []).length > 0 ? `
              <details>
                <summary class="badge" style="cursor:pointer">DAILY NOTES (${m.dailyNotes.length})</summary>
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

    this.bodyEl.querySelector('#btn-mem-search')?.addEventListener('click', () => this.safeRun(async () => {
      const q = this.bodyEl.querySelector('#mem-search-q').value
      this.memoryState.query = q
      this.dirtyFields.delete('mem-search-q')
      const res = await this.apiRequest('hq3d.memoryQuery', { action: 'search', query: q })
      this.memoryState.matches = res?.matches || []
      this.render()
    }))
    for (const el of this.bodyEl.querySelectorAll('[data-mem-add]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const dir = el.dataset.memAdd
        const fact = this.bodyEl.querySelector(`[data-mem-add-txt="${dir}"]`)?.value || ''
        const res = await this.apiRequest('hq3d.memoryAction', { action: 'append', botDir: dir, fact })
        this.dirtyFields.delete(`mem-add-${dir}`)
        this.toast(res?.detail || 'Memory updated')
        this.loadTabData('memory')
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-mem-forget]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const dir = el.dataset.memForget
        const fact = this.bodyEl.querySelector(`[data-mem-forget-txt="${dir}"]`)?.value || ''
        const res = await this.apiRequest('hq3d.memoryAction', { action: 'forget', botDir: dir, fact })
        this.dirtyFields.delete(`mem-forget-${dir}`)
        this.toast(res?.detail || 'Fact forgotten')
        this.loadTabData('memory')
      }))
    }
  }

  renderSkills() {
    const f = this.skillsState.filter
    const list = (this.skillsState.skills || []).filter((s) => f === 'all' || s.source === f)
    const bots = this.snap.bots || []

    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title"><span>SKILLS ARMORY (${list.length})</span></div>
        <div class="row">
          <select class="select" id="skill-filter">
            <option value="all" ${f === 'all' ? 'selected' : ''}>ALL SOURCES</option>
            <option value="orca-installed" ${f === 'orca-installed' ? 'selected' : ''}>ORCA INSTALLED</option>
            <option value="agents-global" ${f === 'agents-global' ? 'selected' : ''}>AGENTS GLOBAL</option>
            <option value="gemini-global" ${f === 'gemini-global' ? 'selected' : ''}>GEMINI GLOBAL</option>
            <option value="bot-local" ${f === 'bot-local' ? 'selected' : ''}>BOT CUSTOM</option>
          </select>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>CREATE PER-BOT CUSTOM SKILL</span></div>
        <div class="row">
          <select class="select" id="skill-bot-dir" style="width:140px">
            ${bots.map((b) => `<option value="${esc(b.dirName)}">${esc(b.name)}</option>`).join('')}
          </select>
          <input class="input" id="skill-kebab-name" placeholder="kebab-skill-name" style="flex:1" />
        </div>
        <textarea class="textarea" id="skill-md-body" style="min-height:70px" placeholder="---&#10;name: custom-skill&#10;description: ...&#10;---"></textarea>
        <button class="btn ok" id="btn-create-skill">WRITE BOT SKILL.MD</button>
      </div>

      <div class="card">
        <div class="card-title"><span>CATALOG</span></div>
        ${list.slice(0, 60).map((s) => `
          <div class="feed-row">
            <span><strong>${esc(s.name)}</strong> [${esc(s.source)}] ${s.botName ? `(${esc(s.botName)})` : ''}</span>
            ${s.filePath ? `<button class="btn" data-read-skill="${esc(s.filePath)}" data-skill-name="${esc(s.name)}">READ</button>` : ''}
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

    this.bodyEl.querySelector('#skill-filter')?.addEventListener('change', (e) => {
      this.skillsState.filter = e.target.value
      this.render()
    })
    this.bodyEl.querySelector('#btn-create-skill')?.addEventListener('click', () => this.safeRun(async () => {
      const botDir = this.bodyEl.querySelector('#skill-bot-dir')?.value || ''
      const skillName = this.bodyEl.querySelector('#skill-kebab-name')?.value || ''
      const markdown = this.bodyEl.querySelector('#skill-md-body')?.value || ''
      const res = await this.apiRequest('hq3d.skillsAction', { action: 'createBotSkill', botDir, skillName, markdown })
      if (res?.ok) this.dirtyFields.clear()
      this.toast(res?.ok ? `Created skill ${skillName}` : res?.error || 'Failed')
      this.loadTabData('skills')
    }))
    for (const el of this.bodyEl.querySelectorAll('[data-read-skill]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.skillsQuery', { action: 'read', filePath: el.dataset.readSkill })
        this.skillsState.selectedName = el.dataset.skillName
        this.skillsState.selectedContent = res?.content || res?.error || ''
        this.render()
      }))
    }
  }

  renderMcp() {
    const bots = this.snap.bots || []
    const servers = this.mcpState.servers || []
    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title"><span>MCP REACTOR GRID (${servers.length})</span></div>
        <div class="row">
          <select class="select" id="mcp-bot-filter" style="flex:1">
            <option value="">Global + Local Client Configs</option>
            ${bots.map((b) => `<option value="${esc(b.name)}" ${this.mcpState.botFilter === b.name ? 'selected' : ''}>Bot: ${esc(b.name)}</option>`).join('')}
          </select>
          <button class="btn" id="btn-mcp-reload">LOAD</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>ATTACH TOOL TO BOT</span></div>
        <div class="row">
          <select class="select" id="mcp-add-bot" style="width:120px">
            ${bots.map((b) => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join('')}
          </select>
          <input class="input" id="mcp-add-name" placeholder="tool-name" style="width:110px" />
          <input class="input" id="mcp-add-target" placeholder="https://... or command" style="flex:1" />
        </div>
        <button class="btn ok" id="btn-mcp-add">+ ADD BOT TOOL</button>
      </div>

      <div class="card">
        <div class="card-title"><span>SERVERS (SECRETS REDACTED)</span></div>
        ${servers.map((srv) => `
          <div class="feed-row">
            <span><strong>${esc(srv.name)}</strong> [${esc(srv.scope)}] ${esc(srv.target)} ${srv.envKeys?.length ? `(env: ${esc(srv.envKeys.join(','))}=***REDACTED***)` : ''}</span>
            ${srv.scope === 'bot-own' && srv.botName ? `
              <div class="row">
                <button class="btn" data-mcp-conn="${esc(srv.name)}" data-mcp-bot="${esc(srv.botName)}">CONNECT</button>
                <button class="btn crit" data-mcp-rm="${esc(srv.name)}" data-mcp-bot="${esc(srv.botName)}">RM</button>
              </div>
            ` : ''}
          </div>
        `).join('') || '<span class="badge">No MCP servers found</span>'}
      </div>
    `

    this.bodyEl.querySelector('#btn-mcp-reload')?.addEventListener('click', () => {
      this.mcpState.botFilter = this.bodyEl.querySelector('#mcp-bot-filter')?.value || ''
      this.loadTabData('mcp')
    })
    this.bodyEl.querySelector('#btn-mcp-add')?.addEventListener('click', () => this.safeRun(async () => {
      const botName = this.bodyEl.querySelector('#mcp-add-bot')?.value || ''
      const name = this.bodyEl.querySelector('#mcp-add-name')?.value || ''
      const target = this.bodyEl.querySelector('#mcp-add-target')?.value || ''
      const res = await this.apiRequest('hq3d.mcpAction', { action: 'add', botName, name, target })
      if (res?.ok) this.dirtyFields.clear()
      this.toast(res?.detail || 'MCP updated')
      this.loadTabData('mcp')
    }))
    for (const el of this.bodyEl.querySelectorAll('[data-mcp-conn]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.mcpAction', { action: 'connect', botName: el.dataset.mcpBot, name: el.dataset.mcpConn })
        this.toast(res?.detail || 'Connect invoked')
      }))
    }
    for (const el of this.bodyEl.querySelectorAll('[data-mcp-rm]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const res = await this.apiRequest('hq3d.mcpAction', { action: 'rm', botName: el.dataset.mcpBot, name: el.dataset.mcpRm })
        this.toast(res?.detail || 'Removed')
        this.loadTabData('mcp')
      }))
    }
  }

  renderForge() {
    const bots = this.snap.bots || []
    const squads = this.snap.squads || []
    const res = this.forgeState.compileResult
    const inv = res?.invariants

    this.bodyEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>SCULTA-PIPE 3D MECHA FORGE (WASM CAD)</span>
          ${this.forgeState.compiling
            ? '<span class="badge warn">COMPILING...</span>'
            : inv
              ? `<span class="badge ${inv.watertight && inv.nonManifoldEdges === 0 ? 'ok' : 'crit'}">WT=${inv.watertight ? 'ok' : 'err'} NM=${inv.nonManifoldEdges}</span>`
              : ''}
        </div>
        <canvas id="forge-preview"></canvas>
        ${inv ? `
          <div class="row">
            <span class="badge">V:${inv.verts}</span>
            <span class="badge">F:${inv.faces}</span>
            <span class="badge">TRIS:${inv.tris}</span>
            <span class="badge">VOL:${inv.volume}</span>
            <span class="badge ok">${res.durationMs}ms</span>
          </div>
        ` : ''}
        ${res && !res.ok ? `<span class="badge crit">${esc(res.error)}</span>` : ''}
      </div>

      <div class="card">
        <div class="card-title"><span>SCULTA-PIPE SCRIPT</span></div>
        <textarea class="textarea" id="forge-code" style="min-height:150px">${esc(this.forgeState.code)}</textarea>
        <div class="row">
          <button class="btn ok" id="btn-forge-compile">COMPILE WASM</button>
          <button class="btn" data-export-fmt="glb">.GLB</button>
          <button class="btn" data-export-fmt="stl">.STL</button>
          <button class="btn" data-export-fmt="step">.STEP</button>
          <button class="btn" data-export-fmt="png">.PNG</button>
          <button class="btn" data-export-fmt="svg">.SVG</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>DEPLOY CUSTOM MECHA TO FLEET</span></div>
        <div class="row">
          <select class="select" id="forge-assign-kind" style="width:90px">
            <option value="bot" ${this.forgeState.assignKind === 'bot' ? 'selected' : ''}>BOT</option>
            <option value="squad" ${this.forgeState.assignKind === 'squad' ? 'selected' : ''}>SQUAD</option>
          </select>
          <select class="select" id="forge-assign-id" style="flex:1">
            ${this.forgeState.assignKind === 'bot'
              ? bots.map((b) => `<option value="${esc(b.id)}" ${this.forgeState.assignId === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')
              : squads.map((s) => `<option value="${esc(s.id)}" ${this.forgeState.assignId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
          <button class="btn ok" id="btn-forge-deploy">DEPLOY</button>
        </div>
      </div>
    `

    const canvas = this.bodyEl.querySelector('#forge-preview')
    if (canvas) {
      if (this.forgeState.preview) this.forgeState.preview.dispose()
      this.forgeState.preview = new ForgePreview3D(canvas)
      if (res?.glbBase64) this.forgeState.preview.setGlbBase64(res.glbBase64)
    }

    this.bodyEl.querySelector('#forge-code')?.addEventListener('input', (e) => {
      this.forgeState.code = e.target.value
    })
    this.bodyEl.querySelector('#forge-assign-kind')?.addEventListener('change', (e) => {
      this.forgeState.assignKind = e.target.value
      this.forgeState.assignId = ''
      this.render()
    })
    this.bodyEl.querySelector('#btn-forge-compile')?.addEventListener('click', () => this.safeRun(async () => {
      this.forgeState.code = this.bodyEl.querySelector('#forge-code').value
      this.forgeState.compileResult = null
      await this.compileForgeCurrent()
    }))
    this.bodyEl.querySelector('#btn-forge-deploy')?.addEventListener('click', () => this.safeRun(async () => {
      const kind = this.bodyEl.querySelector('#forge-assign-kind').value
      const id = this.bodyEl.querySelector('#forge-assign-id').value
      const code = this.bodyEl.querySelector('#forge-code').value
      this.forgeState.code = code
      const out = await this.apiRequest('hq3d.compileSculta', {
        code,
        strict: true,
        modelName: `forge-${Date.now().toString(36)}`,
        assignTarget: { kind, id }
      })
      this.forgeState.compileResult = out
      this.toast(out?.ok ? `Deployed custom mesh to ${kind}` : out?.error || 'Deploy failed')
      this.render()
      this.onRefresh()
    }))
    for (const el of this.bodyEl.querySelectorAll('[data-export-fmt]')) {
      el.addEventListener('click', () => this.safeRun(async () => {
        const format = el.dataset.exportFmt
        const code = this.bodyEl.querySelector('#forge-code').value
        const out = await this.apiRequest('hq3d.exportSculta', { code, format, strict: true })
        if (out?.ok && out.dataBase64) {
          downloadBase64File(out.dataBase64, out.filename, out.mimeType)
          this.toast(`Exported ${out.filename}`)
        } else {
          this.toast(out?.error || 'Export failed')
        }
      }))
    }
  }
}
