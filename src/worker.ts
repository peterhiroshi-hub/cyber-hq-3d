import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import type {
  BotDetailInfo,
  BotNodeInfo,
  HostId,
  HostNodeInfo,
  Hq3dSnapshot,
  HqOpsFeedEntry,
  ManageItemInput,
  ManageSquadInput,
  McpActionInput,
  McpQueryInput,
  MemoryActionInput,
  MemoryQueryInput,
  NeedsYouItem,
  RexActionInput,
  RexIntegrationMode,
  ScultaStudioActionInput,
  SkillsActionInput,
  SkillsQueryInput,
  TeamSquadConfig,
  ThemeDoctrine,
  WikiActionInput,
  WikiQueryInput,
  WorkerNodeInfo
} from './protocol.ts'
import {
  SCULTA_BLUEPRINTS,
  SCULTA_STUDIO_PRESETS,
  isValidBlueprintId,
  renderBlueprintScript,
  renderShowcasePresetScript,
  type BlueprintId
} from './sculta-blueprints.ts'
import { ScultaKernel, normalizeScultaUnit, type ScultaExportFormat, type ScultaUnit } from './sculta-engine.ts'
import {
  OrcaKernelService,
  defaultBlueprintForRole,
  enrichSquads,
  inferBotRole,
  resolveSquadHex,
  type LocalBotRecord
} from './orca-kernel.ts'
import {
  constantTimeTokenEqual,
  isTrustedLoopbackMutation,
  isValidBotName,
  isValidEntityId,
  redactSecrets,
  resolvePathInJail,
  resolveWritePathInJail,
  sanitizeSingleLineInput
} from './security.ts'
import {
  attributeWorkerToBot,
  buildRexFleetOverview,
  collectHostRexTelemetry,
  collectLocalMetrics,
  collectRemoteMetrics,
  collectRsiEvalMetrics,
  createDefaultCliRunner,
  diffOpsFeed,
  discoverHostDescriptors,
  discoverRexHosts,
  execFileAsync,
  extractWorktreeAgentActivity,
  fetchHubRelaySnapshot,
  isBotTurnActiveState,
  isWorkerStalled,
  mapConcurrentBounded,
  normalizeWorkerState,
  parseHubRelays,
  parseKeyValueMap,
  parseTimestampMs,
  resolveBin,
  sanitizeActiveTitle,
  type CliRunner,
  type RawBot,
  type RawBotClient,
  type RawBotDispatch,
  type RawEnv,
  type RawHostEntry,
  type RawNeedsYouItem,
  type RawWorker,
  type RawWorktreePs,
  type TelemetrySettings
} from './telemetry.ts'

const STORAGE_SQUADS_KEY = 'hq3d.squads.v1'
const STORAGE_DISBANDED_SQUADS_KEY = 'hq3d.disbandedSquads.v1'
const STORAGE_THEME_KEY = 'hq3d.themeMode.v1'
const STORAGE_MODELS_KEY = 'hq3d.customModels.v1'
const STORAGE_BOT_MODELS_KEY = 'hq3d.botModels.v1'
const STORAGE_WALL_TOKEN_KEY = 'hq3d.wallToken.v1'

const DEFAULT_WIKI_HUB_ID = ''
const DEFAULT_WALL_PORT = 19779
const MAX_CUSTOM_MODELS = 32
const MAX_SSE_CLIENTS = 32
const PANEL_PUSH_LIMIT = 200 * 1024
const MODEL_BUNDLE_LIMIT = 192 * 1024
const MODEL_CHUNK_SIZE = 128 * 1024
const MAX_CACHED_MODEL_CHUNKS = 64

export function fitsPanelBudget(payload: unknown): boolean {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8') < PANEL_PUSH_LIMIT
}

function serializeDurableSquads(squads: TeamSquadConfig[]): string {
  return JSON.stringify(
    squads.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      colorHex: s.colorHex,
      blueprintId: s.blueprintId,
      overrideBlueprint: Boolean(s.overrideBlueprint),
      customModelKey: s.customModelKey ?? null,
      botIds: s.botIds,
      groupDir: s.groupDir ?? null,
      purpose: s.purpose ?? null,
      category: s.category ?? null,
      manualBotIds: s.manualBotIds ?? [],
      excludedBotIds: s.excludedBotIds ?? []
    }))
  )
}

function stripPrivateSquadFields(squads: TeamSquadConfig[]): TeamSquadConfig[] {
  return squads.map(({ manualBotIds: _m, excludedBotIds: _e, ...sq }) => sq)
}

function sanitizeSquadsForStorage(squads: TeamSquadConfig[]): TeamSquadConfig[] {
  return squads.map(({ workingCount: _w, needsYouCount: _n, leaderBotId: _l, memberCount: _c, ...sq }) => sq)
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return ''
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim())
      } catch {
        return part.slice(eq + 1).trim()
      }
    }
  }
  return ''
}

interface StoredCustomModel {
  key: string
  name: string
  code: string
  unit?: ScultaUnit
  strict?: boolean
  updatedAt: number
}

function isGenericBotTitle(raw: string | null | undefined, botName: string, dirName: string): boolean {
  const s = (raw || '').trim().toLowerCase()
  if (!s) return true
  return s === botName.toLowerCase() || s === dirName.toLowerCase()
}

export function matchesNeedsYouForBot(
  ny: { botId?: string | null; bot: string },
  bot: { id: string; name: string },
  validBotIds: Set<string>,
  botNameCounts: Map<string, number>
): boolean {
  if (ny.botId && validBotIds.has(ny.botId)) {
    return ny.botId === bot.id
  }
  return botNameCounts.get(bot.name) === 1 ? ny.bot === bot.name : false
}

export function buildPanelPushSnapshot(snap: Hq3dSnapshot): Record<string, unknown> {
  const trimHosts = (dropTailLines = false): HostNodeInfo[] =>
    (snap.hosts || []).map((h) => {
      if (!h.rex?.blocks?.length) return h
      return {
        ...h,
        rex: {
          ...h.rex,
          blocks: h.rex.blocks.map((blk) => ({
            ...blk,
            tailLines: dropTailLines
              ? undefined
              : Array.isArray(blk.tailLines)
                ? blk.tailLines.slice(-4).map((l) => String(l).slice(0, 240))
                : undefined
          }))
        }
      }
    })

  const trimWorkers = (maxInactive: number): WorkerNodeInfo[] => {
    const important: WorkerNodeInfo[] = []
    const rest: WorkerNodeInfo[] = []
    for (const w of snap.workers || []) {
      if (w.state === 'working' || w.state === 'permission' || w.state === 'failed' || w.stalled) {
        important.push(w)
      } else {
        rest.push(w)
      }
    }
    return [...important, ...rest.slice(0, maxInactive)]
  }

  const slimPass1: Record<string, unknown> = {
    ...snap,
    hosts: trimHosts(false),
    workers: trimWorkers(20),
    opsFeed: (snap.opsFeed || []).slice(0, 25),
    blueprints: [],
    studioPresets: []
  }
  if (fitsPanelBudget(slimPass1)) {
    return slimPass1
  }

  const slimPass2: Record<string, unknown> = {
    ...snap,
    hosts: trimHosts(true),
    workers: trimWorkers(8),
    opsFeed: (snap.opsFeed || []).slice(0, 10),
    blueprints: [],
    studioPresets: []
  }
  if (fitsPanelBudget(slimPass2)) {
    return slimPass2
  }

  return {
    refreshRequired: true,
    generatedAt: snap.generatedAt,
    themeMode: snap.themeMode,
    summary: snap.summary
  }
}

function isCwdPrefix(cwd: string | null | undefined, base: string | null | undefined): boolean {
  if (!cwd || !base) return false
  const cleanBase = base.length > 1 && base.endsWith('/') ? base.slice(0, -1) : base
  return cwd === cleanBase || cwd.startsWith(`${cleanBase}/`)
}

function resolvePluginRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(here, '..')
}

function computeDefcon(
  onlineHosts: number,
  totalHosts: number,
  needsYouCount: number,
  failedOrStalled: number
): 1 | 2 | 3 | 4 | 5 {
  if (totalHosts > 0 && onlineHosts === 0) return 1
  if (failedOrStalled > 0) return 2
  if (needsYouCount >= 3) return 2
  if (needsYouCount > 0) return 3
  if (onlineHosts < totalHosts) return 4
  return 5
}

function readJsonBody(req: http.IncomingMessage, maxBytes = 8 * 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      total += buf.byteLength
      if (total > maxBytes) {
        req.destroy()
        reject(new Error('Payload too large'))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (total === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve((parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>)
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

const MIME_MAP: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
}

export interface RuntimeDeps {
  pluginRoot?: string
  sculta?: ScultaKernel
  kernel?: OrcaKernelService
  cli?: CliRunner
  rexBin?: string | null
}

export class CyberHq3dRuntime {
  readonly pluginRoot: string
  readonly sculta: ScultaKernel
  readonly kernel: OrcaKernelService
  readonly cli: CliRunner
  private readonly orca: OrcaWorkerApi | null
  private readonly rexBinOverride?: string | null

  latestSnapshot: Hq3dSnapshot | null = null
  private opsFeed: HqOpsFeedEntry[] = []
  private prevHosts: HostNodeInfo[] = []
  private prevWorkers: WorkerNodeInfo[] = []
  private prevNeedsYou: NeedsYouItem[] = []

  private squads: TeamSquadConfig[] = []
  private latestGroups: LocalBotRecord[] = []
  private latestPurposeByBot = new Map<string, string>()
  private disbandedSquadIds = new Set<string>()
  private modelGlbChunksBySha = new Map<string, Uint8Array>()
  private themeMode: ThemeDoctrine = 'hybrid'
  private hasPersistedTheme = false
  private customModels = new Map<string, StoredCustomModel>()
  private botModelOverrides = new Map<string, { blueprintId?: BlueprintId; customModelKey?: string | null }>()

  wallToken = ''
  wallPort = DEFAULT_WALL_PORT
  wallUrl: string | null = null
  private wallServer: http.Server | null = null
  private sseClients = new Set<http.ServerResponse>()
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false
  private refreshInFlight: Promise<Hq3dSnapshot> | null = null

  constructor(orca: OrcaWorkerApi | null, deps: RuntimeDeps = {}) {
    this.orca = orca
    this.pluginRoot = deps.pluginRoot || resolvePluginRoot()
    this.sculta = deps.sculta || new ScultaKernel(this.pluginRoot)
    this.kernel = deps.kernel || new OrcaKernelService()
    this.cli = deps.cli || createDefaultCliRunner()
    this.rexBinOverride = deps.rexBin
  }

  async loadPersistedState(): Promise<void> {
    if (!this.orca?.storage) {
      this.wallToken = this.wallToken || crypto.randomBytes(24).toString('hex')
      return
    }
    const [rawSquads, rawDisbanded, rawTheme, rawModels, rawBotModels, rawToken] = await Promise.all([
      this.orca.storage.get<TeamSquadConfig[]>(STORAGE_SQUADS_KEY).catch(() => undefined),
      this.orca.storage.get<string[]>(STORAGE_DISBANDED_SQUADS_KEY).catch(() => undefined),
      this.orca.storage.get<ThemeDoctrine>(STORAGE_THEME_KEY).catch(() => undefined),
      this.orca.storage.get<StoredCustomModel[]>(STORAGE_MODELS_KEY).catch(() => undefined),
      this.orca.storage.get<Record<string, { blueprintId?: BlueprintId; customModelKey?: string | null }>>(STORAGE_BOT_MODELS_KEY).catch(() => undefined),
      this.orca.storage.get<string>(STORAGE_WALL_TOKEN_KEY).catch(() => undefined)
    ])
    if (Array.isArray(rawSquads)) this.squads = rawSquads
    if (Array.isArray(rawDisbanded)) {
      this.disbandedSquadIds = new Set(rawDisbanded.filter((id): id is string => typeof id === 'string' && id.length > 0))
    }
    if (rawTheme === 'hybrid' || rawTheme === 'gundam' || rawTheme === 'eva') {
      this.themeMode = rawTheme
      this.hasPersistedTheme = true
    }
    if (Array.isArray(rawModels)) {
      for (const m of rawModels) {
        if (m && m.key && m.code) this.customModels.set(m.key, m)
      }
    }
    if (rawBotModels && typeof rawBotModels === 'object') {
      for (const [k, v] of Object.entries(rawBotModels)) {
        if (v) this.botModelOverrides.set(k, v)
      }
    }
    if (typeof rawToken === 'string' && rawToken.length >= 16) {
      this.wallToken = rawToken
    } else {
      this.wallToken = crypto.randomBytes(24).toString('hex')
      await this.orca.storage.set(STORAGE_WALL_TOKEN_KEY, this.wallToken).catch(() => undefined)
    }
  }

  private async saveSquads(next: TeamSquadConfig[]): Promise<void> {
    const clean = sanitizeSquadsForStorage(next)
    this.squads = clean
    await this.orca?.storage?.set(STORAGE_SQUADS_KEY, clean).catch(() => undefined)
  }

  private async saveDisbandedSquads(): Promise<void> {
    await this.orca?.storage?.set(STORAGE_DISBANDED_SQUADS_KEY, [...this.disbandedSquadIds]).catch(() => undefined)
  }

  private async saveCustomModels(): Promise<void> {
    await this.orca?.storage?.set(STORAGE_MODELS_KEY, [...this.customModels.values()]).catch(() => undefined)
  }

  private async saveBotOverrides(): Promise<void> {
    const obj: Record<string, { blueprintId?: BlueprintId; customModelKey?: string | null }> = {}
    for (const [k, v] of this.botModelOverrides.entries()) obj[k] = v
    await this.orca?.storage?.set(STORAGE_BOT_MODELS_KEY, obj).catch(() => undefined)
  }

  async readSettings(): Promise<TelemetrySettings> {
    const getSetting = async <T>(key: string, fallback: T): Promise<T> => {
      try {
        const val = await this.orca?.settings?.get<T>(key)
        return val === undefined || val === null ? fallback : val
      } catch {
        return fallback
      }
    }
    const [controlEnvironment, sshRaw, relaysRaw, pollRaw, rexRaw, wikiHub, themeRaw, wallPortRaw] =
      await Promise.all([
        getSetting('controlEnvironment', ''),
        getSetting('sshTargets', ''),
        getSetting('hubRelays', ''),
        getSetting('pollIntervalSec', 5),
        getSetting('rexIntegration', 'auto'),
        getSetting('llmWikiHubId', DEFAULT_WIKI_HUB_ID),
        getSetting('defaultThemeMode', 'hybrid'),
        getSetting('wallPort', DEFAULT_WALL_PORT)
      ])

    const rexMode: RexIntegrationMode = rexRaw === 'on' || rexRaw === 'off' ? rexRaw : 'auto'
    const defaultThemeMode: ThemeDoctrine =
      themeRaw === 'gundam' || themeRaw === 'eva' ? themeRaw : 'hybrid'
    const pollIntervalSec = Math.max(3, Math.min(120, Number(pollRaw) || 5))
    const wallPort = Math.max(1024, Math.min(65535, Number(wallPortRaw) || DEFAULT_WALL_PORT))

    const rawCtrlEnv = String(controlEnvironment || '').trim()
    if (rawCtrlEnv && !isValidEntityId(rawCtrlEnv)) {
      throw new Error('Invalid controlEnvironment setting')
    }

    if (!this.hasPersistedTheme) {
      this.themeMode = defaultThemeMode
    }

    return {
      controlEnvironment: rawCtrlEnv,
      sshTargets: parseKeyValueMap(sshRaw),
      hubRelays: parseHubRelays(relaysRaw),
      pollIntervalSec,
      rexIntegration: rexMode,
      llmWikiHubId: String(wikiHub || DEFAULT_WIKI_HUB_ID).trim(),
      defaultThemeMode,
      wallPort
    }
  }

  async refreshSnapshot(): Promise<Hq3dSnapshot> {
    if (this.refreshInFlight) return this.refreshInFlight
    this.refreshInFlight = this.collectSnapshotImpl().finally(() => {
      this.refreshInFlight = null
    })
    return this.refreshInFlight
  }

  private async collectSnapshotImpl(): Promise<Hq3dSnapshot> {
    const cfg = await this.readSettings()
    const [envsRes, hostListRes, localBotsRes, localBotsFs, localPsRes, localWorkersRes, localMetrics, rexBin, rsiEval, hostAgentsRes] =
      await Promise.all([
        this.cli(['environment', 'list', '--json']),
        this.cli(['host', 'list', '--json']),
        cfg.controlEnvironment && isValidEntityId(cfg.controlEnvironment)
          ? this.cli(['bot', 'list', '--environment', cfg.controlEnvironment, '--json'])
          : this.cli(['bot', 'list', '--json']),
        this.kernel.discoverLocalBotsAndGroups(),
        this.cli(['worktree', 'ps', '--since', '7d', '--json'], 6000),
        this.cli(['orchestration', 'worker-list', '--include-remote', '--json'], 5000),
        collectLocalMetrics(),
        cfg.rexIntegration === 'off'
          ? Promise.resolve(null)
          : this.rexBinOverride !== undefined
            ? Promise.resolve(this.rexBinOverride)
            : resolveBin('rex'),
        collectRsiEvalMetrics(),
        this.orca?.host?.call<{ agents?: Array<Record<string, unknown>> }>('agents.list').catch(() => null)
      ])

    const rawEnvs: RawEnv[] = Array.isArray((envsRes as { environments?: unknown })?.environments)
      ? ((envsRes as { environments: RawEnv[] }).environments)
      : []
    const rawHostEntries: RawHostEntry[] = Array.isArray((hostListRes as { hosts?: unknown })?.hosts)
      ? ((hostListRes as { hosts: RawHostEntry[] }).hosts)
      : []

    let controlHostId: HostId = cfg.controlEnvironment || 'local'
    const botListObj = (localBotsRes && typeof localBotsRes === 'object' ? localBotsRes : {}) as {
      bots?: RawBot[]
      clients?: RawBotClient[]
      unreachable?: string[]
    }
    let cliBots: RawBot[] = Array.isArray(botListObj.bots) ? [...botListObj.bots] : []
    const botClients: RawBotClient[] = Array.isArray(botListObj.clients) ? botListObj.clients : []
    const unreachableClients: string[] = Array.isArray(botListObj.unreachable)
      ? botListObj.unreachable.map((u) => String(u)).filter(Boolean)
      : []

    for (const cl of botClients) {
      if (!Array.isArray(cl.bots)) continue
      for (const cb of cl.bots) {
        cliBots.push({ ...cb, server: cb.server || cl.name || undefined })
      }
    }

    if (!cfg.controlEnvironment && cliBots.length === 0 && rawEnvs.length > 0) {
      const envProbes = await Promise.all(
        rawEnvs.map(async (env) => {
          const envName = (env.name || env.id || '').trim()
          if (!envName || !isValidEntityId(envName)) return { envName: '', bots: [] as RawBot[] }
          const r = await this.cli(['bot', 'list', '--environment', envName, '--json'])
          const bots = Array.isArray((r as { bots?: unknown })?.bots) ? ((r as { bots: RawBot[] }).bots) : []
          return { envName, bots }
        })
      )
      const hit = envProbes.find((p) => p.bots.length > 0)
      if (hit) {
        controlHostId = hit.envName
        cliBots = hit.bots
      }
    }

    // Merge filesystem bots + Orca CLI bots
    const mergedBotsMap = new Map<string, { fs?: (typeof localBotsFs.bots)[number]; cli?: RawBot }>()
    for (const fb of localBotsFs.bots) {
      mergedBotsMap.set(fb.name, { fs: fb })
    }
    for (const cb of cliBots) {
      const name = cb.name || cb.id || ''
      if (!name) continue
      const existing = mergedBotsMap.get(name) || {}
      existing.cli = cb
      mergedBotsMap.set(name, existing)
    }

    const dispatchesById = new Map<string, RawBotDispatch>()
    const dispatchesByWorkspace = new Map<string, RawBotDispatch>()
    const activeDispatchesByBot = new Map<string, RawBotDispatch[]>()
    const ingestDispatch = (d: RawBotDispatch) => {
      if (!d?.bot) return
      if (d.dispatchId) dispatchesById.set(d.dispatchId, d)
      if (d.workspace) dispatchesByWorkspace.set(d.workspace, d)
      if (isBotTurnActiveState(d.state)) {
        const list = activeDispatchesByBot.get(d.bot) || []
        list.push(d)
        activeDispatchesByBot.set(d.bot, list)
      }
    }

    const rawNeedsYouEntries: Array<{ raw: RawNeedsYouItem; host: HostId; fallbackBot?: string }> = []

    // Poll ALL local bot dispatches & needs-you queues with bounded concurrency (deterministic flatten)
    const localBotNames = [...mergedBotsMap.keys()].filter((n) => isValidBotName(n))
    const botPollResults = await mapConcurrentBounded(localBotNames, 6, async (botName) => {
      const [workRes, nyRes] = await Promise.all([
        this.cli(['bot', 'work', 'list', '--bot', botName, '--json'], 2500),
        this.cli(['bot', 'item', 'list', '--bot', botName, '--status', 'needs-you', '--json'], 2500)
      ])
      const dispatches: RawBotDispatch[] = []
      const workItems = Array.isArray((workRes as { items?: unknown })?.items)
        ? ((workRes as { items: Array<Record<string, unknown>> }).items)
        : []
      for (const it of workItems.slice(0, 20)) {
        dispatches.push({
          bot: botName,
          dispatchId: typeof it.dispatchId === 'string' ? it.dispatchId : null,
          workspace: typeof it.workspace === 'string' ? it.workspace : null,
          server: typeof it.server === 'string' ? it.server : null,
          title: typeof it.title === 'string' ? it.title : null,
          state: typeof it.state === 'string' ? it.state : null,
          startedAt: typeof it.startedAt === 'number' ? it.startedAt : null
        })
      }
      const nyEntries: Array<{ raw: RawNeedsYouItem; host: HostId; fallbackBot?: string }> = []
      const nyItems = Array.isArray((nyRes as { items?: unknown })?.items)
        ? ((nyRes as { items: RawNeedsYouItem[] }).items)
        : []
      for (const ny of nyItems) {
        nyEntries.push({ raw: ny, host: controlHostId, fallbackBot: botName })
      }
      return { dispatches, nyEntries }
    })
    for (const res of botPollResults) {
      for (const d of res.dispatches) ingestDispatch(d)
      for (const ny of res.nyEntries) rawNeedsYouEntries.push(ny)
    }

    // Build Host nodes (local + paired environments + SSH targets + connected clients + Rex hosts)
    const hosts: HostNodeInfo[] = []
    const [discoveredRexHosts, localRex] =
      cfg.rexIntegration === 'off'
        ? [[], null]
        : await Promise.all([
            discoverRexHosts(rexBin),
            collectHostRexTelemetry({ hostId: 'local', isLocal: true, rexBin })
          ])
    const rexHostByLabel = new Map(discoveredRexHosts.map((h) => [h.label.toLowerCase(), h]))
    const localPs: RawWorktreePs[] = Array.isArray((localPsRes as { worktrees?: unknown })?.worktrees)
      ? ((localPsRes as { worktrees: RawWorktreePs[] }).worktrees)
      : []
    const localWorkersRaw: RawWorker[] = Array.isArray((localWorkersRes as { workers?: unknown })?.workers)
      ? ((localWorkersRes as { workers: RawWorker[] }).workers)
      : []

    hosts.push({
      id: 'local',
      label: os.hostname() || 'local',
      role: controlHostId === 'local' ? 'Control Plane + Compute' : 'Local Workstation',
      endpoint: '127.0.0.1',
      online: true,
      isControlPlane: controlHostId === 'local',
      activeWorkers: 0,
      totalWorkspaces: localPs.length,
      specs: `${localMetrics.cores || os.cpus().length} cores · ${localMetrics.ramTotalGb} GiB RAM${localMetrics.gpu ? ` · ${localMetrics.gpu.name}` : ''}`,
      metrics: localMetrics,
      rex: localRex
    })

    const remoteRawWorkers: Array<{ hostId: HostId; workers: RawWorker[]; ps: RawWorktreePs[] }> = [
      { hostId: 'local', workers: localWorkersRaw, ps: localPs }
    ]

    const hostDescriptors = discoverHostDescriptors({
      localHostname: os.hostname() || '',
      rawEnvs,
      rawHosts: rawHostEntries,
      botClients,
      unreachableClients,
      discoveredRexHosts,
      sshTargets: cfg.sshTargets,
      hubRelays: cfg.hubRelays
    })

    const remoteHostResults = await mapConcurrentBounded(hostDescriptors, 6, async (desc) => {
      const matchedRex = rexHostByLabel.get(desc.rexHostLabel.toLowerCase()) || rexHostByLabel.get(desc.id.toLowerCase()) || null
      const canQueryEnv = desc.canQueryEnvCli && isValidEntityId(desc.id)
      const [wRes, psRes, relaySnap, sshMetrics, remoteRex] = await Promise.all([
        canQueryEnv
          ? this.cli(['orchestration', 'worker-list', '--environment', desc.id, '--json'])
          : Promise.resolve(null),
        canQueryEnv
          ? this.cli(['worktree', 'ps', '--environment', desc.id, '--since', '7d', '--json'], 6000)
          : Promise.resolve(null),
        desc.relay ? fetchHubRelaySnapshot(desc.relay.baseUrl, desc.relay.token) : Promise.resolve(null),
        desc.sshTarget ? collectRemoteMetrics(desc.sshTarget) : Promise.resolve(null),
        cfg.rexIntegration === 'off'
          ? Promise.resolve(null)
          : collectHostRexTelemetry({
              hostId: desc.id,
              isLocal: false,
              rexHostLabel: matchedRex?.label || desc.rexHostLabel,
              sshTarget: desc.sshTarget || null,
              endpointHost: matchedRex?.endpointHost || desc.endpointHost,
              rexBin
            })
      ])
      const relayDispatches = relaySnap?.host?.dispatches || []
      const relayNy = (relaySnap?.host?.needsYou || []).map((ny) => ({ raw: ny, host: desc.id }))
      const workers = Array.isArray((wRes as { workers?: unknown })?.workers)
        ? ((wRes as { workers: RawWorker[] }).workers)
        : []
      const ps = Array.isArray((psRes as { worktrees?: unknown })?.worktrees)
        ? ((psRes as { worktrees: RawWorktreePs[] }).worktrees)
        : relaySnap?.host?.worktrees || []
      const metrics = relaySnap?.host?.metrics ?? sshMetrics
      const online =
        desc.hintedOnline === false && wRes === null && psRes === null && relaySnap === null && metrics === null && !remoteRex?.available
          ? false
          : Boolean(
              wRes !== null ||
                psRes !== null ||
                relaySnap !== null ||
                metrics !== null ||
                remoteRex?.available ||
                desc.hintedOnline === true
            )
      const roleLabel =
        controlHostId === desc.id
          ? 'Control Plane + Compute'
          : desc.kind === 'ssh'
            ? 'SSH Compute Host'
            : desc.kind === 'client'
              ? 'Paired Orca Client'
              : 'Paired Compute Host'
      const hostNode: HostNodeInfo = {
        id: desc.id,
        label: desc.label,
        role: roleLabel,
        endpoint: desc.endpointHost || desc.sshTarget || desc.id,
        online,
        isControlPlane: controlHostId === desc.id,
        activeWorkers: 0,
        totalWorkspaces: ps.length,
        specs: metrics
          ? `${metrics.cores || '?'} cores · ${metrics.ramTotalGb || '?'} GiB RAM${metrics.gpu ? ` · ${metrics.gpu.name}` : ''}`
          : desc.platform
            ? `${desc.platform} · ${online ? 'Connected' : 'Offline'}`
            : online
              ? roleLabel
              : 'Offline',
        metrics,
        rex: relaySnap?.host?.rex ?? remoteRex
      }
      return {
        host: hostNode,
        workers,
        ps,
        hostId: desc.id,
        relayDispatches,
        relayNy
      }
    })

    for (const res of remoteHostResults) {
      for (const d of res.relayDispatches) ingestDispatch(d)
      for (const ny of res.relayNy) rawNeedsYouEntries.push(ny)
      hosts.push(res.host)
      remoteRawWorkers.push({ hostId: res.hostId, workers: res.workers, ps: res.ps })
    }

    // Build initial Bot nodes
    const clusteringPurpose = new Map<string, string>()
    let bots: BotNodeInfo[] = [...mergedBotsMap.entries()].map(([name, rec]) => {
      const id = rec.cli?.id || rec.fs?.botId || name
      const dirName = rec.fs?.dirName || rec.cli?.dirName || name
      const purpose = rec.cli?.purpose || rec.fs?.purpose || ''
      clusteringPurpose.set(id, purpose)
      const role = inferBotRole(name, purpose)
      const override = this.botModelOverrides.get(id) || this.botModelOverrides.get(name)
      const blueprintId = override?.blueprintId && isValidBlueprintId(override.blueprintId)
        ? override.blueprintId
        : defaultBlueprintForRole(role, this.themeMode)
      const cliWorking =
        isBotTurnActiveState(rec.cli?.status) ||
        isBotTurnActiveState(rec.cli?.state) ||
        rec.cli?.working === true ||
        rec.cli?.active === true
      const state: BotNodeInfo['state'] = rec.cli?.paused || rec.cli?.status === 'paused'
        ? 'paused'
        : cliWorking
          ? 'working'
          : rec.cli?.status === 'unread'
            ? 'unread'
            : 'idle'
      return {
        id,
        dirName,
        name,
        shortName: name.slice(0, 14),
        squadId: 'squad-command',
        squadName: 'Command Wing',
        role,
        botHost: rec.cli?.server || controlHostId,
        primaryHost: rec.cli?.server || controlHostId,
        targetHosts: [],
        agent: rec.cli?.agent || rec.fs?.agent || 'codex',
        state,
        chatsCount: Number(rec.cli?.chats?.count ?? rec.cli?.chatsCount ?? 0),
        workspaceId: rec.cli?.workspaceId || null,
        workspacePath: rec.cli?.workspacePath || null,
        activeDispatchCount: 0,
        activeSessionTitle: null,
        activeToolName: null,
        lastActivityAt: null,
        needsYouCount: 0,
        needsYouSummary: null,
        progressPct: null,
        blueprintId,
        customModelKey: override?.customModelKey ?? null
      }
    })

    // Seed / synchronize Squads from groups + persisted layout
    this.latestGroups = localBotsFs.groups
    this.latestPurposeByBot = clusteringPurpose
    const prevDurable = serializeDurableSquads(this.squads)
    const derivedSquads = this.kernel.deriveInitialSquads(
      bots,
      localBotsFs.groups,
      this.squads,
      this.themeMode,
      clusteringPurpose,
      this.disbandedSquadIds
    )
    if (derivedSquads.length > 0 && (this.squads.length === 0 || serializeDurableSquads(derivedSquads) !== prevDurable)) {
      await this.saveSquads(derivedSquads)
    } else {
      this.squads = derivedSquads
    }
    bots = this.kernel.applySquadsToBots(bots, this.squads)

    // Re-apply per-bot explicit blueprint override if set
    bots = bots.map((b) => {
      const ov = this.botModelOverrides.get(b.id) || this.botModelOverrides.get(b.name)
      if (!ov) return b
      return {
        ...b,
        blueprintId: ov.blueprintId && isValidBlueprintId(ov.blueprintId) ? ov.blueprintId : b.blueprintId,
        customModelKey: ov.customModelKey !== undefined ? ov.customModelKey : b.customModelKey
      }
    })

    const botsByName = new Map(bots.map((b) => [b.name, { id: b.id, workspacePath: b.workspacePath, workspaceId: b.workspaceId }]))
    const rexBlocksBySessionOrPath: Array<{ hostId: HostId; block: NonNullable<HostNodeInfo['rex']>['blocks'] extends Array<infer U> | undefined ? U : never }> = []
    for (const h of hosts) {
      for (const blk of h.rex?.blocks || []) {
        rexBlocksBySessionOrPath.push({ hostId: h.id, block: blk })
      }
    }

    // Build Workers with strict attribution
    const workers: WorkerNodeInfo[] = []
    const allWorktrees: RawWorktreePs[] = []
    const seenWorkerKeys = new Set<string>()
    const now = Date.now()
    for (const bundle of remoteRawWorkers) {
      const psByWs = new Map<string, RawWorktreePs>()
      for (const p of bundle.ps) {
        allWorktrees.push(p)
        if (p.worktreeId) psByWs.set(p.worktreeId, p)
        if (p.workspaceId) psByWs.set(p.workspaceId, p)
        if (p.path) psByWs.set(p.path, p)
      }
      for (const rw of bundle.workers) {
        const attr = attributeWorkerToBot({
          rawWorker: rw,
          dispatchesById,
          dispatchesByWorkspace,
          botsByName
        })
        const botNode = attr.botName ? bots.find((b) => b.name === attr.botName) : undefined
        const wsKey = rw.workspaceId || rw.workspace || rw.workspacePath || ''
        const ps = wsKey ? psByWs.get(wsKey) : undefined
        const psAct = ps ? extractWorktreeAgentActivity(ps) : null
        const agentRow = ps?.agents?.[0]
        const state = normalizeWorkerState(rw.state || agentRow?.state, rw.liveness)
        const lastActivityAt = parseTimestampMs(
          rw.lastActivityAt ?? agentRow?.updatedAt ?? agentRow?.stateStartedAt ?? agentRow?.lastActivityAt ?? ps?.lastActivityAt
        )
        const id = rw.id || rw.dispatchId || `${bundle.hostId}:${wsKey || workers.length}`
        const wsPath = rw.workspacePath || rw.workspace || ps?.path || ''
        if (rw.workspaceId) seenWorkerKeys.add(`${bundle.hostId}:${rw.workspaceId}`)
        if (ps?.worktreeId) seenWorkerKeys.add(`${bundle.hostId}:${ps.worktreeId}`)
        if (wsPath) seenWorkerKeys.add(`${bundle.hostId}:${wsPath}`)
        const matchedRexBlk = rexBlocksBySessionOrPath.find(
          (r) =>
            (rw.sessionId && r.block.sessionId === rw.sessionId) ||
            isCwdPrefix(r.block.cwd, wsPath)
        )?.block
        const rawTitle = rw.title || ps?.displayName || ps?.title || rw.branch || 'Worker'
        const rawSessionTitle = psAct?.title || agentRow?.taskTitle || agentRow?.title || ps?.comment || null
        workers.push({
          id,
          title: redactSecrets(rawTitle),
          host: bundle.hostId,
          bot: attr.botName,
          parentBotWorkspaceId: attr.parentBotWorkspaceId,
          squadId: botNode?.squadId || 'squad-command',
          agent: rw.agent || psAct?.agent || agentRow?.agent || 'codex',
          state,
          branch: rw.branch || ps?.branch || null,
          workspaceId: rw.workspaceId || ps?.worktreeId || null,
          workspacePath: wsPath,
          sessionId: rw.sessionId || agentRow?.orcaSessionId || agentRow?.sessionId || null,
          terminalId: rw.terminalId || rw.terminal || agentRow?.terminalId || null,
          dispatchId: rw.dispatchId || null,
          sessionTitle: rawSessionTitle ? redactSecrets(rawSessionTitle) : null,
          activeToolName: psAct?.toolName || agentRow?.toolName || null,
          lastActivityAt,
          progressPct: typeof matchedRexBlk?.oscProgress === 'number' ? matchedRexBlk.oscProgress : null,
          stalled: isWorkerStalled(state, lastActivityAt, now),
          rexBlockId: matchedRexBlk?.blockId ?? null,
          rexSessionId: matchedRexBlk?.sessionId ?? null,
          rexOscState: matchedRexBlk?.oscState ?? null
        })
      }

      // Synthesize active Worker Drop Pods from active non-botHome worktree ps rows omitted by worker-list
      for (const ps of bundle.ps) {
        if (ps.botHome) continue
        const wsId = ps.worktreeId || ps.workspaceId || ''
        const wsPath = ps.path || ''
        if ((wsId && seenWorkerKeys.has(`${bundle.hostId}:${wsId}`)) || (wsPath && seenWorkerKeys.has(`${bundle.hostId}:${wsPath}`))) {
          continue
        }
        const psAct = extractWorktreeAgentActivity(ps)
        const psStatus = String(ps.status || '').toLowerCase()
        if (!psAct.active && !psAct.blocked && psStatus !== 'working' && psStatus !== 'permission' && psStatus !== 'blocked') {
          continue
        }
        const synthRaw: RawWorker = {
          workspaceId: wsId || undefined,
          workspacePath: wsPath || undefined,
          workspace: wsPath || wsId || undefined,
          bot: ps.bot || undefined,
          parentWorkspaceId: ps.crossStoreParent?.parent?.workspaceKey || undefined
        }
        const attr = attributeWorkerToBot({
          rawWorker: synthRaw,
          dispatchesById,
          dispatchesByWorkspace,
          botsByName
        })
        const botNode = attr.botName ? bots.find((b) => b.name === attr.botName) : undefined
        const agentRow = ps.agents?.[0]
        const state: WorkerNodeInfo['state'] = psAct.blocked ? 'permission' : 'working'
        const matchedRexBlk = rexBlocksBySessionOrPath.find(
          (r) =>
            (agentRow?.sessionId && r.block.sessionId === agentRow.sessionId) ||
            isCwdPrefix(r.block.cwd, wsPath)
        )?.block
        if (wsId) seenWorkerKeys.add(`${bundle.hostId}:${wsId}`)
        if (wsPath) seenWorkerKeys.add(`${bundle.hostId}:${wsPath}`)
        const rawTitle = ps.displayName || ps.title || ps.branch || wsId || 'Active Worktree'
        const rawSessionTitle = psAct.title || agentRow?.taskTitle || agentRow?.title || ps.comment || null
        workers.push({
          id: `${bundle.hostId}:wt:${wsId || wsPath || workers.length}`,
          title: redactSecrets(rawTitle),
          host: bundle.hostId,
          bot: attr.botName,
          parentBotWorkspaceId: attr.parentBotWorkspaceId,
          squadId: botNode?.squadId || 'squad-command',
          agent: psAct.agent || agentRow?.agent || 'codex',
          state,
          branch: ps.branch || null,
          workspaceId: wsId || null,
          workspacePath: wsPath,
          sessionId: agentRow?.orcaSessionId || agentRow?.sessionId || null,
          terminalId: agentRow?.terminalId || null,
          dispatchId: null,
          sessionTitle: rawSessionTitle ? redactSecrets(rawSessionTitle) : null,
          activeToolName: psAct.toolName || agentRow?.toolName || null,
          lastActivityAt: psAct.lastActivityAt ?? parseTimestampMs(ps.lastActivityAt),
          progressPct: typeof matchedRexBlk?.oscProgress === 'number' ? matchedRexBlk.oscProgress : null,
          stalled: isWorkerStalled(state, psAct.lastActivityAt ?? parseTimestampMs(ps.lastActivityAt), now),
          rexBlockId: matchedRexBlk?.blockId ?? null,
          rexSessionId: matchedRexBlk?.sessionId ?? null,
          rexOscState: matchedRexBlk?.oscState ?? null
        })
      }
    }

    // Needs You normalization
    const needsYou: NeedsYouItem[] = []
    const seenNy = new Set<string>()
    for (const entry of rawNeedsYouEntries) {
      const r = entry.raw
      const botName = r.owner?.name || r.bot || entry.fallbackBot || 'bot'
      const id = String(r.id || r.uid || `${botName}:${r.number || needsYou.length}`)
      if (seenNy.has(id)) continue
      seenNy.add(id)
      const q =
        typeof r.question === 'string'
          ? redactSecrets(r.question)
          : r.question
            ? redactSecrets(String(r.question.text || r.question.gist || ''))
            : null
      needsYou.push({
        id,
        kind: 'item',
        number: typeof r.number === 'number' ? r.number : null,
        bot: botName,
        botId: r.owner?.botId || r.botId || null,
        host: entry.host,
        title: redactSecrets(String(r.title || 'Pending decision')),
        question: q,
        replyCount: Number(r.replyCount || 0),
        chatId: r.chatId || null,
        chatTitle: r.chatTitle || null,
        workspaceId: r.workspaceId || null,
        workspacePath: r.workspacePath || null,
        terminalId: r.terminalId || null,
        updatedAt: parseTimestampMs(r.updatedAt)
      })
    }

    const hostAgentsList = Array.isArray((hostAgentsRes as { agents?: unknown })?.agents)
      ? ((hostAgentsRes as { agents: Array<Record<string, unknown>> }).agents)
      : []

    // Update host & bot live counts (including Home Chat / worktree ps / dispatch / Rex / host agent activity)
    for (const h of hosts) {
      h.activeWorkers = workers.filter((w) => w.host === h.id && (w.state === 'working' || w.state === 'permission')).length
    }
    const validBotIds = new Set(bots.map((b) => b.id))
    const botNameCounts = new Map<string, number>()
    for (const b of bots) {
      botNameCounts.set(b.name, (botNameCounts.get(b.name) || 0) + 1)
    }
    for (const b of bots) {
      const ownWorkers = workers.filter((w) => w.bot === b.name)
      const activeW = ownWorkers.filter((w) => w.state === 'working' || w.state === 'permission')
      const activeDispatches = activeDispatchesByBot.get(b.name) || []
      const botDirSuffix = `/.orca/bots/${b.dirName}`
      const matchedPs = allWorktrees.filter(
        (p) =>
          p.bot === b.name ||
          p.bot === b.dirName ||
          p.bot === b.id ||
          (b.workspaceId &&
            (p.worktreeId === b.workspaceId ||
              p.workspaceId === b.workspaceId ||
              p.crossStoreParent?.parent?.workspaceKey === b.workspaceId)) ||
          (b.workspacePath && p.path === b.workspacePath) ||
          (p.botHome && (p.displayName === b.name || p.title === b.name)) ||
          (p.path && (p.path.endsWith(botDirSuffix) || p.path.includes(`${botDirSuffix}/`)))
      )
      const psActs = matchedPs.map((p) => extractWorktreeAgentActivity(p))
      const activePsInfo = psActs.find((a) => a.active) || psActs.find((a) => a.blocked)
      const botLower = b.name.toLowerCase()
      const matchedRexWorking = rexBlocksBySessionOrPath.find(
        (r) => {
          if (r.block.oscState !== 'working') return false
          if (r.block.matchedBotName === b.name) return true
          if (isCwdPrefix(r.block.cwd, b.workspacePath)) return true
          if (r.block.cwd && (r.block.cwd.endsWith(botDirSuffix) || r.block.cwd.includes(`${botDirSuffix}/`))) return true
          const lbl = r.block.sessionLabel ? r.block.sessionLabel.trim().toLowerCase() : ''
          return lbl === botLower || lbl === `bot:${botLower}`
        }
      )?.block
      const hostAgentActive = hostAgentsList.find((ha) => {
        const title = String(ha.title || '')
        const st = String(ha.state || '')
        return isBotTurnActiveState(st) && title.toLowerCase() === botLower
      })

      b.activeDispatchCount = Math.max(activeW.length, activeDispatches.length)
      if (activeW.length > 0 || activeDispatches.length > 0 || activePsInfo?.active || matchedRexWorking || hostAgentActive) {
        b.state = 'working'
      }
      b.targetHosts = [...new Set(ownWorkers.map((w) => w.host))]
      const rawSessionTitle =
        activeW[0]?.sessionTitle ||
        activeW[0]?.title ||
        activeDispatches[0]?.title ||
        activeDispatches[0]?.comment ||
        (activePsInfo?.title && !isGenericBotTitle(activePsInfo.title, b.name, b.dirName) ? activePsInfo.title : null) ||
        matchedRexWorking?.oscTitle ||
        (hostAgentActive && typeof (hostAgentActive.task as { title?: unknown } | undefined)?.title === 'string'
          ? String((hostAgentActive.task as { title: string }).title)
          : typeof hostAgentActive?.lastAsked === 'string'
            ? String(hostAgentActive.lastAsked)
            : null) ||
        activePsInfo?.title ||
        null
      b.activeSessionTitle = rawSessionTitle ? sanitizeActiveTitle(rawSessionTitle) : null
      b.activeToolName = activeW[0]?.activeToolName || activePsInfo?.toolName || null
      b.lastActivityAt =
        activeW[0]?.lastActivityAt ||
        activePsInfo?.lastActivityAt ||
        parseTimestampMs(activeDispatches[0]?.startedAt) ||
        null
      b.progressPct =
        activeW[0]?.progressPct ??
        (typeof matchedRexWorking?.oscProgress === 'number' ? matchedRexWorking.oscProgress : null)

      const ownNy = needsYou.filter((ny) => matchesNeedsYouForBot(ny, b, validBotIds, botNameCounts))
      b.needsYouCount = ownNy.length
      b.needsYouSummary = ownNy[0]?.title || null
    }

    // Populate descriptive mission titles from recent chats for active working bots that only had generic bot names
    const botsNeedingChatTitle = bots.filter(
      (b) => b.state === 'working' && isValidBotName(b.name) && isGenericBotTitle(b.activeSessionTitle, b.name, b.dirName)
    )
    if (botsNeedingChatTitle.length > 0) {
      await mapConcurrentBounded(botsNeedingChatTitle.slice(0, 8), 4, async (b) => {
        const res = await this.cli(['bot', 'chats', '--bot', b.name, '--json'], 2000)
        const chats = Array.isArray((res as { chats?: unknown })?.chats)
          ? ((res as { chats: Array<Record<string, unknown>> }).chats)
          : Array.isArray(res)
            ? (res as Array<Record<string, unknown>>)
            : []
        const workingChat =
          chats.find((c) => isBotTurnActiveState(String(c.status || c.state || '')) || c.working === true) || chats[0]
        if (!workingChat) return
        const cand =
          (typeof workingChat.lastAsked === 'string' && workingChat.lastAsked.trim()) ||
          (typeof workingChat.title === 'string' && !isGenericBotTitle(workingChat.title, b.name, b.dirName) && workingChat.title.trim()) ||
          (typeof workingChat.topic === 'string' && workingChat.topic.trim()) ||
          ''
        if (cand) {
          const cleanTitle = sanitizeActiveTitle(cand)
          if (cleanTitle) b.activeSessionTitle = cleanTitle
        }
      })
    }

    this.opsFeed = diffOpsFeed({
      prevHosts: this.prevHosts,
      nextHosts: hosts,
      prevWorkers: this.prevWorkers,
      nextWorkers: workers,
      prevNeedsYou: this.prevNeedsYou,
      nextNeedsYou: needsYou,
      existingFeed: this.opsFeed,
      now
    })
    this.prevHosts = hosts
    this.prevWorkers = workers
    this.prevNeedsYou = needsYou

    const knowledgeOrbit = await this.kernel.buildKnowledgeOrbitSummary(cfg.llmWikiHubId)
    const rex = buildRexFleetOverview(cfg.rexIntegration, hosts, rsiEval)

    const onlineHosts = hosts.filter((h) => h.online).length
    const activeWorkers = workers.filter((w) => w.state === 'working' || w.state === 'permission').length
    const workingBots = bots.filter((b) => b.state === 'working').length
    const failedOrStalled = workers.filter((w) => w.state === 'failed' || w.stalled).length

    const enrichedSquads = enrichSquads(this.squads, bots)
    this.squads = enrichedSquads
    const publishedSquads = stripPrivateSquadFields(enrichedSquads)

    const snap: Hq3dSnapshot = {
      generatedAt: now,
      controlHostId,
      controlHostLabel: hosts.find((h) => h.id === controlHostId)?.label || controlHostId,
      themeMode: this.themeMode,
      hosts,
      bots,
      squads: publishedSquads,
      workers,
      needsYou,
      opsFeed: this.opsFeed,
      rex,
      rsiEval,
      knowledgeOrbit,
      blueprints: SCULTA_BLUEPRINTS,
      studioPresets: SCULTA_STUDIO_PRESETS,
      customModels: [...this.customModels.values()].map((m) => ({
        key: m.key,
        name: m.name,
        updatedAt: m.updatedAt
      })),
      config: {
        wallUrl: this.wallUrl,
        llmWikiHubId: cfg.llmWikiHubId || knowledgeOrbit.wiki.hubId,
        pollIntervalSec: cfg.pollIntervalSec,
        rexMode: cfg.rexIntegration
      },
      summary: {
        totalBots: bots.length,
        workingBots,
        onlineHosts,
        totalHosts: hosts.length,
        activeWorkers,
        needsYouCount: needsYou.length,
        defcon: computeDefcon(onlineHosts, hosts.length, needsYou.length, failedOrStalled)
      }
    }

    this.latestSnapshot = snap
    this.broadcastSnapshot(snap)
    return snap
  }

  private broadcastSnapshot(snap: Hq3dSnapshot): void {
    this.orca?.panels?.post('hq3d.snapshot', buildPanelPushSnapshot(snap) as never)
    const data = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`
    for (const res of this.sseClients) {
      if (res.destroyed || res.writableEnded) {
        this.sseClients.delete(res)
        continue
      }
      try {
        res.write(data)
      } catch {
        this.sseClients.delete(res)
      }
    }
  }

  async getModelGlbBytes(input: {
    blueprintId?: string
    customModelKey?: string
    colorHex?: string
  }): Promise<{
    glb: Uint8Array
    invariants: Awaited<ReturnType<ScultaKernel['compileScriptToGlb']>>['invariants']
    diagnostics: Awaited<ReturnType<ScultaKernel['compileScriptToGlb']>>['diagnostics']
    durationMs: number
    sha256: string
    cached: boolean
  }> {
    if (input.customModelKey && this.customModels.has(input.customModelKey)) {
      const m = this.customModels.get(input.customModelKey)!
      const compiled = await this.sculta.compileScriptToGlb(m.code, {
        strict: m.strict !== false,
        unit: m.unit || 'm',
        name: m.key
      })
      return {
        glb: compiled.glb,
        invariants: compiled.invariants,
        diagnostics: compiled.diagnostics,
        durationMs: compiled.durationMs,
        sha256: compiled.sha256,
        cached: compiled.cached
      }
    }
    const bpId: BlueprintId = input.blueprintId && isValidBlueprintId(input.blueprintId)
      ? input.blueprintId
      : 'gundam-command'
    const code = renderBlueprintScript(bpId, input.colorHex)
    const compiled = await this.sculta.compileScriptToGlb(code, { strict: true, name: bpId })
    return {
      glb: compiled.glb,
      invariants: compiled.invariants,
      diagnostics: compiled.diagnostics,
      durationMs: compiled.durationMs,
      sha256: compiled.sha256,
      cached: compiled.cached
    }
  }

  private cacheModelChunk(sha256: string, glb: Uint8Array): void {
    if (!sha256) return
    if (this.modelGlbChunksBySha.has(sha256)) {
      this.modelGlbChunksBySha.delete(sha256)
    }
    this.modelGlbChunksBySha.set(sha256, glb)
    while (this.modelGlbChunksBySha.size > MAX_CACHED_MODEL_CHUNKS) {
      const oldest = this.modelGlbChunksBySha.keys().next().value
      if (!oldest) break
      this.modelGlbChunksBySha.delete(oldest)
    }
  }

  async handleRpc(method: string, payload: unknown): Promise<unknown> {
    const body = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>
    switch (method) {
      case 'hq3d.getSnapshot':
        return this.latestSnapshot ?? (await this.refreshSnapshot())
      case 'hq3d.refresh':
        return await this.refreshSnapshot()
      case 'hq3d.getModelGlb': {
        const res = await this.getModelGlbBytes({
          blueprintId: typeof body.blueprintId === 'string' ? body.blueprintId : undefined,
          customModelKey: typeof body.customModelKey === 'string' ? body.customModelKey : undefined,
          colorHex: typeof body.colorHex === 'string' ? body.colorHex : undefined
        })
        this.cacheModelChunk(res.sha256, res.glb)
        const includeDiagnostics = body.includeDiagnostics === true
        const diagFields = includeDiagnostics
          ? { invariants: res.invariants, diagnostics: res.diagnostics, durationMs: res.durationMs }
          : {}
        const fullResponse = {
          ok: true,
          glbBase64: Buffer.from(res.glb).toString('base64'),
          sha256: res.sha256,
          cached: res.cached,
          ...diagFields
        }
        if (Buffer.byteLength(JSON.stringify(fullResponse), 'utf8') >= MODEL_BUNDLE_LIMIT) {
          return {
            ok: true,
            chunkRequired: true,
            sha256: res.sha256,
            totalBytes: res.glb.byteLength,
            chunkSize: MODEL_CHUNK_SIZE,
            cached: res.cached,
            ...diagFields
          }
        }
        return fullResponse
      }
      case 'hq3d.getModelBundle': {
        const specs = Array.isArray(body.specs) ? body.specs.slice(0, 32) : []
        const rawMax = Number(body.maxBytes)
        const maxBytes = Number.isFinite(rawMax) && rawMax > 0
          ? Math.min(MODEL_BUNDLE_LIMIT, Math.trunc(rawMax))
          : MODEL_BUNDLE_LIMIT
        const models: Record<
          string,
          {
            ok: boolean
            glbBase64?: string
            sha256?: string
            cached?: boolean
            chunkRequired?: boolean
            totalBytes?: number
            chunkSize?: number
            error?: string
          }
        > = {}
        let truncated = false
        for (const rawSpec of specs) {
          const s = (rawSpec && typeof rawSpec === 'object' ? rawSpec : {}) as {
            blueprintId?: unknown
            customModelKey?: unknown
            colorHex?: unknown
          }
          const customModelKey = typeof s.customModelKey === 'string' && s.customModelKey.trim() ? s.customModelKey.trim() : undefined
          const blueprintId = typeof s.blueprintId === 'string' && s.blueprintId.trim() ? s.blueprintId.trim() : undefined
          const colorHex = typeof s.colorHex === 'string' && s.colorHex.trim() ? s.colorHex.trim() : undefined
          const cacheKey = customModelKey
            ? `custom:${customModelKey}`
            : `bp:${blueprintId || 'gundam-command'}:${colorHex || ''}`
          if (Object.hasOwn(models, cacheKey)) continue
          try {
            const res = await this.getModelGlbBytes({ blueprintId, customModelKey, colorHex })
            this.cacheModelChunk(res.sha256, res.glb)
            const glbBase64 = Buffer.from(res.glb).toString('base64')
            const entry = {
              ok: true,
              glbBase64,
              sha256: res.sha256,
              cached: res.cached
            }
            const candidate = {
              ok: true,
              models: {
                ...models,
                [cacheKey]: entry
              },
              truncated: true
            }
            if (Buffer.byteLength(JSON.stringify(candidate), 'utf8') >= maxBytes) {
              if (Object.keys(models).length === 0) {
                models[cacheKey] = {
                  ok: true,
                  chunkRequired: true,
                  sha256: res.sha256,
                  totalBytes: res.glb.byteLength,
                  chunkSize: MODEL_CHUNK_SIZE,
                  cached: res.cached
                }
                continue
              }
              truncated = true
              break
            }
            models[cacheKey] = entry
          } catch (err: unknown) {
            models[cacheKey] = {
              ok: false,
              error: err instanceof Error ? err.message : String(err)
            }
          }
        }
        return { ok: true, models, truncated }
      }
      case 'hq3d.getModelChunk': {
        const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim() : ''
        if (!/^[a-f0-9]{16,128}$/i.test(sha256)) {
          return { ok: false, error: 'Invalid sha256' }
        }
        const buf = this.modelGlbChunksBySha.get(sha256)
        if (!buf) {
          return { ok: false, error: 'Model chunk not found or expired' }
        }
        const rawOffset = Number(body.offset)
        const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.min(buf.byteLength, Math.trunc(rawOffset)) : 0
        const rawLen = Number(body.length)
        const length = Number.isFinite(rawLen) && rawLen > 0
          ? Math.min(MODEL_CHUNK_SIZE, Math.trunc(rawLen))
          : MODEL_CHUNK_SIZE
        const slice = buf.subarray(offset, Math.min(buf.byteLength, offset + length))
        return {
          ok: true,
          sha256,
          offset,
          totalBytes: buf.byteLength,
          dataBase64: Buffer.from(slice).toString('base64'),
          eof: offset + slice.byteLength >= buf.byteLength
        }
      }
      case 'hq3d.getBlueprintSource': {
        const customKey = typeof body.customModelKey === 'string' ? body.customModelKey : ''
        if (customKey && this.customModels.has(customKey)) {
          const m = this.customModels.get(customKey)!
          return { ok: true, code: m.code, name: m.name, unit: m.unit || 'm' }
        }
        const presetId = typeof body.presetId === 'string' ? body.presetId.trim() : ''
        if (presetId) {
          const showcaseCode = renderShowcasePresetScript(presetId)
          if (showcaseCode) {
            const presetMeta = SCULTA_STUDIO_PRESETS.find((p) => p.id === presetId)
            return { ok: true, code: showcaseCode, name: presetMeta?.name || presetId, unit: presetMeta?.unit || 'mm' }
          }
        }
        const rawBp = typeof body.blueprintId === 'string' ? body.blueprintId : presetId
        const bpId: BlueprintId = isValidBlueprintId(rawBp) ? rawBp : 'gundam-command'
        const colorHex = typeof body.colorHex === 'string' ? body.colorHex : undefined
        return { ok: true, code: renderBlueprintScript(bpId, colorHex), name: bpId, unit: 'm' }
      }
      case 'hq3d.compileSculta': {
        const code = typeof body.code === 'string' ? body.code : ''
        const strict = body.strict !== false
        const unit = body.unit ? normalizeScultaUnit(String(body.unit)) : undefined
        const assignTarget = body.assignTarget as { kind?: unknown; id?: unknown } | undefined
        if (assignTarget !== undefined && assignTarget !== null) {
          const tKind = assignTarget.kind
          const tId = typeof assignTarget.id === 'string' ? assignTarget.id.trim() : ''
          const validSquad = tKind === 'squad' && this.squads.some((s) => s.id === tId)
          const validBot =
            tKind === 'bot' &&
            (this.latestSnapshot?.bots || []).some((b) => b.id === tId || b.name === tId)
          if (!validSquad && !validBot) {
            return { ok: false, error: 'Invalid assignTarget' }
          }
        }
        try {
          const compiled = await this.sculta.compileScriptToGlb(code, { strict, unit, name: 'forge-custom' })
          let modelKey: string | undefined
          if (assignTarget?.kind && typeof assignTarget?.id === 'string' && assignTarget.id.trim()) {
            const targetId = assignTarget.id.trim()
            modelKey = `custom-${Date.now().toString(36)}`
            if (this.customModels.has(modelKey)) this.customModels.delete(modelKey)
            this.customModels.set(modelKey, {
              key: modelKey,
              name: sanitizeSingleLineInput(body.modelName, 48) || modelKey,
              code,
              unit: unit || 'm',
              strict,
              updatedAt: Date.now()
            })
            while (this.customModels.size > MAX_CUSTOM_MODELS) {
              const oldest = this.customModels.keys().next().value
              if (!oldest) break
              this.customModels.delete(oldest)
            }
            await this.saveCustomModels()
            if (assignTarget.kind === 'squad') {
              const sq = this.squads.find((s) => s.id === targetId)
              if (sq) {
                sq.customModelKey = modelKey
                await this.saveSquads(this.squads)
              }
            } else if (assignTarget.kind === 'bot') {
              const cur = this.botModelOverrides.get(targetId) || {}
              this.botModelOverrides.set(targetId, { ...cur, customModelKey: modelKey })
              await this.saveBotOverrides()
            }
            await this.refreshSnapshot()
          }
          return {
            ok: true,
            glbBase64: Buffer.from(compiled.glb).toString('base64'),
            invariants: compiled.invariants,
            parts: compiled.parts,
            diagnostics: compiled.diagnostics,
            durationMs: compiled.durationMs,
            sha256: compiled.sha256,
            cached: compiled.cached,
            modelKey
          }
        } catch (err: unknown) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) }
        }
      }
      case 'hq3d.exportSculta': {
        const code = typeof body.code === 'string' ? body.code : ''
        const format = (typeof body.format === 'string' ? body.format : 'glb') as ScultaExportFormat
        const unit = body.unit ? normalizeScultaUnit(String(body.unit)) : undefined
        try {
          const out = await this.sculta.exportCustomModel(code, format, {
            strict: body.strict !== false,
            unit,
            size: typeof body.size === 'number' ? body.size : 768,
            view: typeof body.view === 'string' ? body.view : 'quad'
          })
          return {
            ok: true,
            format,
            mimeType: out.mimeType,
            filename: `cyber-hq-3d-mecha.${out.ext}`,
            dataBase64: Buffer.from(out.bytes).toString('base64'),
            invariants: out.invariants,
            durationMs: out.durationMs
          }
        } catch (err: unknown) {
          return { ok: false, format, error: err instanceof Error ? err.message : String(err) }
        }
      }
      case 'hq3d.studioAction': {
        return await this.sculta.runStudioAction(body as unknown as ScultaStudioActionInput)
      }
      case 'hq3d.studioSpec': {
        const topic = typeof body.topic === 'string' ? body.topic : 'core'
        return await this.sculta.getSpec(topic)
      }
      case 'hq3d.getBotDetail': {
        const snap = this.latestSnapshot ?? (await this.refreshSnapshot())
        const bot = snap.bots.find((b) => b.id === body.botId || b.name === body.botName || b.name === body.botId) || null
        return await this.kernel.getBotDetail(bot, snap.workers)
      }
      case 'hq3d.updateBotSoul': {
        return await this.kernel.updateBotSoul(String(body.botDir || ''), String(body.content || ''))
      }
      case 'hq3d.sendBotMessage': {
        const snap = this.latestSnapshot ?? (await this.refreshSnapshot())
        const targetKind = body.targetKind === 'squad' ? 'squad' : 'bot'
        const targetId = String(body.targetId || '')
        let botNames: string[] = []
        if (targetKind === 'squad') {
          const sq = snap.squads.find((s) => s.id === targetId || s.name === targetId)
          if (sq) {
            botNames = snap.bots.filter((b) => sq.botIds.includes(b.id)).map((b) => b.name)
          }
        } else if (targetId) {
          botNames = [targetId]
        }
        return await this.kernel.sendBotMessage({
          botNames,
          type: body.type === 'question' ? 'question' : 'handoff',
          subject: String(body.subject || ''),
          body: String(body.body || '')
        })
      }
      case 'hq3d.proposeBot': {
        return await this.kernel.proposeNewBot({
          name: String(body.name || ''),
          purpose: String(body.purpose || ''),
          agent: typeof body.agent === 'string' ? body.agent : undefined,
          template: typeof body.template === 'string' ? body.template : undefined
        })
      }
      case 'hq3d.openBotChat': {
        return await this.kernel.openBotChat(String(body.botName || ''), typeof body.chatId === 'string' ? body.chatId : undefined)
      }
      case 'hq3d.openSession': {
        const wsId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
        const termId = typeof body.terminalId === 'string' ? body.terminalId : ''
        if (wsId && this.orca?.host) {
          await this.orca.host.call('workspace.open', { workspaceId: wsId }).catch(() => null)
        }
        if (termId && this.orca?.host) {
          await this.orca.host.call('terminal.focus', { terminalId: termId }).catch(() => null)
        }
        return { opened: Boolean(wsId || termId), detail: wsId ? `Focused workspace ${wsId}` : 'No target workspace' }
      }
      case 'hq3d.openNeedsYou': {
        const botName = typeof body.botName === 'string' ? body.botName.trim() : ''
        if (botName) {
          return await this.kernel.openBotChat(botName, typeof body.chatId === 'string' ? body.chatId : undefined)
        }
        const wsId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
        const termId = typeof body.terminalId === 'string' ? body.terminalId.trim() : ''
        if (wsId && this.orca?.host) {
          await this.orca.host.call('workspace.open', { workspaceId: wsId }).catch(() => null)
        }
        if (termId && this.orca?.host) {
          await this.orca.host.call('terminal.focus', { terminalId: termId }).catch(() => null)
        }
        if (wsId || termId) {
          return { opened: true, detail: wsId ? `Opened workspace ${wsId}` : `Focused terminal ${termId}` }
        }
        return { opened: false, detail: 'No bot, workspace, or terminal specified' }
      }
      case 'hq3d.manageItem': {
        return await this.kernel.manageItem(body as unknown as ManageItemInput)
      }
      case 'hq3d.inspectWorker': {
        return await this.kernel.inspectWorker(typeof body.dispatchId === 'string' ? body.dispatchId : undefined)
      }
      case 'hq3d.stopWorker': {
        if (body.confirm !== true) {
          return { ok: false, detail: 'Explicit confirm=true required before stopping worker' }
        }
        const res = await this.kernel.stopWorker(String(body.dispatchId || ''), true)
        if (res.ok) await this.refreshSnapshot()
        return res
      }
      case 'hq3d.manageSquad': {
        const input = body as unknown as ManageSquadInput
        const res = this.kernel.applySquadMutation(this.squads, input, this.themeMode, {
          bots: this.latestSnapshot?.bots,
          groups: this.latestGroups,
          purposeByBot: this.latestPurposeByBot
        })
        if (res.ok) {
          if (input.action === 'disband' && input.squadId) {
            this.disbandedSquadIds.add(input.squadId)
            await this.saveDisbandedSquads()
          }
          await this.saveSquads(res.squads)
          await this.refreshSnapshot()
          return {
            ...res,
            squads: this.latestSnapshot?.squads || stripPrivateSquadFields(res.squads)
          }
        }
        return {
          ...res,
          squads: stripPrivateSquadFields(res.squads)
        }
      }
      case 'hq3d.setThemeMode': {
        const nextMode: ThemeDoctrine =
          body.themeMode === 'gundam' || body.themeMode === 'eva' ? body.themeMode : 'hybrid'
        this.themeMode = nextMode
        this.hasPersistedTheme = true
        await this.orca?.storage?.set(STORAGE_THEME_KEY, nextMode).catch(() => undefined)
        await this.refreshSnapshot()
        return { ok: true, themeMode: nextMode }
      }
      case 'hq3d.rexAction': {
        const cfg = await this.readSettings()
        return await this.kernel.handleRexAction(body as unknown as RexActionInput, cfg.sshTargets)
      }
      case 'hq3d.wikiQuery': {
        const cfg = await this.readSettings()
        return await this.kernel.queryWiki(body as unknown as WikiQueryInput, cfg.llmWikiHubId)
      }
      case 'hq3d.wikiAction': {
        return await this.kernel.actWiki(body as unknown as WikiActionInput)
      }
      case 'hq3d.memoryQuery': {
        return await this.kernel.queryMemory(body as unknown as MemoryQueryInput)
      }
      case 'hq3d.memoryAction': {
        const res = await this.kernel.actMemory(body as unknown as MemoryActionInput)
        if (res.ok) await this.refreshSnapshot()
        return res
      }
      case 'hq3d.skillsQuery': {
        const q = body as unknown as SkillsQueryInput
        if (q.action === 'read') return await this.kernel.readSkillFile(String(q.filePath || ''))
        return { skills: await this.kernel.listSkills(q.botDir) }
      }
      case 'hq3d.skillsAction': {
        const res = await this.kernel.actSkill(body as unknown as SkillsActionInput)
        if (res.ok) await this.refreshSnapshot()
        return res
      }
      case 'hq3d.mcpQuery': {
        const q = body as unknown as McpQueryInput
        return { servers: await this.kernel.listMcpServers(q.botName) }
      }
      case 'hq3d.mcpAction': {
        const res = await this.kernel.actMcp(body as unknown as McpActionInput)
        if (res.ok) await this.refreshSnapshot()
        return res
      }
      case 'hq3d.saveVideo': {
        const b64 = typeof body.base64 === 'string' ? body.base64 : ''
        if (!b64) return { saved: false, path: null, bytes: 0, error: 'Empty video payload' }
        const outDir = path.join(os.homedir(), 'Downloads')
        await fs.mkdir(outDir, { recursive: true })
        const rawSafe = sanitizeSingleLineInput(body.filename, 80)
          .replace(/[^A-Za-z0-9._-]/g, '_')
          .replace(/^\.+/, '')
        const safeName = rawSafe || `cyber-hq-3d-${Date.now()}.webm`
        const ext = path.extname(safeName).toLowerCase()
        if (ext !== '.webm' && ext !== '.mp4') {
          return { saved: false, path: null, bytes: 0, error: 'Unsupported video extension (only .webm and .mp4 allowed)' }
        }
        try {
          const outPath = await resolveWritePathInJail(outDir, safeName)
          const buf = Buffer.from(b64, 'base64')
          await fs.writeFile(outPath, buf)
          return { saved: true, path: outPath, bytes: buf.byteLength }
        } catch (err: unknown) {
          return {
            saved: false,
            path: null,
            bytes: 0,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      }
      case 'hq3d.openFullscreenWall': {
        if (!this.wallUrl) {
          return { opened: false, url: null, error: 'Wall server not running' }
        }
        if (os.platform() === 'darwin') {
          await execFileAsync('open', [this.wallUrl], { timeout: 2500 }).catch(() => null)
        } else if (os.platform() === 'linux') {
          await execFileAsync('xdg-open', [this.wallUrl], { timeout: 2500 }).catch(() => null)
        }
        return { opened: true, url: this.wallUrl }
      }
      default:
        throw new Error(`Unknown RPC method: ${method}`)
    }
  }

  async startWallServer(preferredPort?: number): Promise<string> {
    if (this.wallUrl && this.wallServer) return this.wallUrl
    if (!this.wallToken) {
      this.wallToken = crypto.randomBytes(24).toString('hex')
    }
    const targetPort = preferredPort ?? this.wallPort
    const assetsRoot = path.join(this.pluginRoot, 'assets')
    const panelPath = path.join(this.pluginRoot, 'panel.html')

    const srv = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res, srv, assetsRoot, panelPath).catch((err) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }))
        }
      })
    })

    const bindPort = (p: number) =>
      new Promise<void>((resolve, reject) => {
        const onErr = (err?: Error & { code?: string }) => {
          srv.removeAllListeners('listening')
          reject(err || new Error('listen failed'))
        }
        srv.once('error', onErr)
        srv.listen(p, '127.0.0.1', () => {
          srv.removeListener('error', onErr)
          resolve()
        })
      })

    try {
      await bindPort(targetPort)
    } catch {
      await bindPort(0)
    }
    const addr = srv.address()
    const boundPort = typeof addr === 'object' && addr ? addr.port : targetPort
    this.wallServer = srv
    this.wallPort = boundPort
    this.wallUrl = `http://127.0.0.1:${boundPort}/?wall=1&token=${encodeURIComponent(this.wallToken)}`
    return this.wallUrl
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    srv: http.Server,
    assetsRoot: string,
    panelPath: string
  ): Promise<void> {
    const reqUrl = req.url || '/'
    const qIdx = reqUrl.indexOf('?')
    const pathname = qIdx >= 0 ? reqUrl.slice(0, qIdx) : reqUrl
    const queryStr = qIdx >= 0 ? reqUrl.slice(qIdx + 1) : ''
    const params = new URLSearchParams(queryStr)

    if (pathname === '/favicon.ico' && req.method === 'GET') {
      res.writeHead(204)
      res.end()
      return
    }

    // Public offline plugin assets (path-jailed inside assets/)
    if (pathname.startsWith('/assets/') && req.method === 'GET') {
      if (pathname === '/assets/vendor/sculta/sculta.wasm') {
        const wasmBytes = await this.sculta.getWasmBytes()
        res.writeHead(200, { 'Content-Type': 'application/wasm', 'Cache-Control': 'public, max-age=3600' })
        res.end(wasmBytes)
        return
      }
      const rel = pathname.slice('/assets/'.length).split('/').filter(Boolean)
      try {
        const target = await resolvePathInJail(assetsRoot, ...rel)
        const ext = path.extname(target).toLowerCase()
        const mime = MIME_MAP[ext]
        if (!mime) {
          res.writeHead(403, { 'Content-Type': 'text/plain' })
          res.end('Forbidden asset type')
          return
        }
        const bytes = await fs.readFile(target)
        res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' })
        res.end(bytes)
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('Asset not found')
      }
      return
    }

    // Token check for HTML & all /api/* routes (query param, header, or SameSite=Strict session cookie)
    const rawHdrTok = req.headers['x-hq-token']
    const hdrTok = Array.isArray(rawHdrTok) ? rawHdrTok[0] : rawHdrTok
    const cookieTok = parseCookieValue(req.headers.cookie, 'hq3d_session')
    const suppliedTok = params.get('token') || hdrTok || cookieTok || ''
    if (!constantTimeTokenEqual(suppliedTok, this.wallToken)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' })
      res.end('Forbidden')
      return
    }

    if (pathname === '/' && req.method === 'GET') {
      let html = await fs.readFile(panelPath, 'utf8')
      html = html.replace(/(?:\.\.\/|\.\/)assets\//g, '/assets/')
      const inject = `<script>window.__HQ3D_TOKEN__ = ${JSON.stringify(this.wallToken)};</script>`
      html = html.replace('</head>', `${inject}\n</head>`)
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'",
        'Set-Cookie': `hq3d_session=${encodeURIComponent(this.wallToken)}; HttpOnly; SameSite=Strict; Path=/`
      })
      res.end(html)
      return
    }

    if (pathname === '/api/snapshot' && req.method === 'GET') {
      const snap = await this.handleRpc('hq3d.getSnapshot', {})
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(snap))
      return
    }

    if (pathname === '/api/stream' && req.method === 'GET') {
      if (this.sseClients.size >= MAX_SSE_CLIENTS) {
        res.writeHead(429, { 'Content-Type': 'text/plain' })
        res.end('Too many SSE clients')
        return
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      })
      this.sseClients.add(res)
      if (this.latestSnapshot) {
        try {
          res.write(`event: snapshot\ndata: ${JSON.stringify(this.latestSnapshot)}\n\n`)
        } catch {
          this.sseClients.delete(res)
          return
        }
      }
      const hb = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          clearInterval(hb)
          this.sseClients.delete(res)
          return
        }
        try {
          res.write(': heartbeat\n\n')
        } catch {
          clearInterval(hb)
          this.sseClients.delete(res)
        }
      }, 15000)
      req.on('close', () => {
        clearInterval(hb)
        this.sseClients.delete(res)
      })
      return
    }

    const modelMatch = pathname.match(/^\/api\/models\/([A-Za-z0-9._-]+)\.glb$/)
    if (modelMatch && req.method === 'GET') {
      const modelId = modelMatch[1]
      const colorHex = params.get('color') || undefined
      if (modelId.startsWith('custom-')) {
        if (!this.customModels.has(modelId)) {
          res.writeHead(404, { 'Content-Type': 'text/plain' })
          res.end('Model not found')
          return
        }
      } else if (!isValidBlueprintId(modelId)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('Blueprint not found')
        return
      }
      const out = await this.getModelGlbBytes(
        modelId.startsWith('custom-')
          ? { customModelKey: modelId, colorHex }
          : { blueprintId: modelId, colorHex }
      )
      res.writeHead(200, {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'no-store',
        'X-Sculta-SHA256': out.sha256
      })
      res.end(out.glb)
      return
    }

    // All POST /api/* mutations require strict loopback + CSRF + constant-time X-HQ-Token
    if (req.method === 'POST' && pathname.startsWith('/api/')) {
      const addr = srv.address()
      const boundPort = (typeof addr === 'object' && addr ? addr.port : 0) || this.wallPort
      if (!isTrustedLoopbackMutation(req, this.wallToken, boundPort)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' })
        res.end('Forbidden')
        return
      }
      const maxBytes = pathname === '/api/save-video' ? 64 * 1024 * 1024 : 8 * 1024 * 1024
      const body = await readJsonBody(req, maxBytes)
      const postRouteToRpc: Record<string, string> = {
        '/api/refresh': 'hq3d.refresh',
        '/api/models-bundle': 'hq3d.getModelBundle',
        '/api/models-chunk': 'hq3d.getModelChunk',
        '/api/sculta/source': 'hq3d.getBlueprintSource',
        '/api/sculta/compile': 'hq3d.compileSculta',
        '/api/sculta/export': 'hq3d.exportSculta',
        '/api/sculta/studio': 'hq3d.studioAction',
        '/api/sculta/spec': 'hq3d.studioSpec',
        '/api/bot-detail': 'hq3d.getBotDetail',
        '/api/bot/soul': 'hq3d.updateBotSoul',
        '/api/bot/send': 'hq3d.sendBotMessage',
        '/api/bot/propose': 'hq3d.proposeBot',
        '/api/open-bot-chat': 'hq3d.openBotChat',
        '/api/open-session': 'hq3d.openSession',
        '/api/open-needs-you': 'hq3d.openNeedsYou',
        '/api/item': 'hq3d.manageItem',
        '/api/worker/inspect': 'hq3d.inspectWorker',
        '/api/worker/stop': 'hq3d.stopWorker',
        '/api/squad': 'hq3d.manageSquad',
        '/api/theme': 'hq3d.setThemeMode',
        '/api/rex': 'hq3d.rexAction',
        '/api/wiki/query': 'hq3d.wikiQuery',
        '/api/wiki/action': 'hq3d.wikiAction',
        '/api/memory/query': 'hq3d.memoryQuery',
        '/api/memory/action': 'hq3d.memoryAction',
        '/api/skills/query': 'hq3d.skillsQuery',
        '/api/skills/action': 'hq3d.skillsAction',
        '/api/mcp/query': 'hq3d.mcpQuery',
        '/api/mcp/action': 'hq3d.mcpAction',
        '/api/save-video': 'hq3d.saveVideo',
        '/api/open-wall': 'hq3d.openFullscreenWall'
      }
      const rpcMethod = postRouteToRpc[pathname]
      if (!rpcMethod) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end('{"error":"not_found"}')
        return
      }
      const result = await this.handleRpc(rpcMethod, body)
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(result))
      return
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not found')
  }

  async start(): Promise<void> {
    await this.loadPersistedState()
    const cfg = await this.readSettings()
    await this.startWallServer(cfg.wallPort)
    // Pre-warm Sculta WASM engine & primary blueprints concurrently with initial fleet telemetry sweep
    const warmSculta = this.sculta
      .getEngine()
      .then(() =>
        Promise.all([
          this.getModelGlbBytes({ blueprintId: 'nerv-magi-core', colorHex: '#ff6b00' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'host-carrier', colorHex: '#22d3ee' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'host-carrier', colorHex: '#ef4444' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'host-carrier', colorHex: '#38bdf8' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'host-carrier', colorHex: '#475569' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'worker-pod', colorHex: '#00ff9d' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'gundam-command', colorHex: '#00f0ff' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'eva-unit-01', colorHex: '#a77bff' }).catch(() => null),
          this.getModelGlbBytes({ blueprintId: 'squad-beacon', colorHex: '#00f0ff' }).catch(() => null)
        ])
      )
      .catch(() => null)
    await Promise.all([warmSculta, this.refreshSnapshot()])
    this.pollTimer = setInterval(() => {
      if (!this.disposed) void this.refreshSnapshot().catch(() => undefined)
    }, cfg.pollIntervalSec * 1000)
  }

  async dispose(): Promise<void> {
    this.disposed = true
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    for (const res of this.sseClients) {
      try {
        res.end()
      } catch {
        // ignore
      }
    }
    this.sseClients.clear()
    this.sculta.dispose()
    if (this.wallServer) {
      await new Promise<void>((resolve) => this.wallServer!.close(() => resolve()))
      this.wallServer = null
    }
  }
}

let activeRuntime: CyberHq3dRuntime | null = null

const RPC_METHODS = [
  'hq3d.getSnapshot',
  'hq3d.refresh',
  'hq3d.getModelGlb',
  'hq3d.getModelBundle',
  'hq3d.getModelChunk',
  'hq3d.getBlueprintSource',
  'hq3d.compileSculta',
  'hq3d.exportSculta',
  'hq3d.studioAction',
  'hq3d.studioSpec',
  'hq3d.getBotDetail',
  'hq3d.updateBotSoul',
  'hq3d.sendBotMessage',
  'hq3d.proposeBot',
  'hq3d.openBotChat',
  'hq3d.openSession',
  'hq3d.openNeedsYou',
  'hq3d.manageItem',
  'hq3d.inspectWorker',
  'hq3d.stopWorker',
  'hq3d.manageSquad',
  'hq3d.setThemeMode',
  'hq3d.rexAction',
  'hq3d.wikiQuery',
  'hq3d.wikiAction',
  'hq3d.memoryQuery',
  'hq3d.memoryAction',
  'hq3d.skillsQuery',
  'hq3d.skillsAction',
  'hq3d.mcpQuery',
  'hq3d.mcpAction',
  'hq3d.saveVideo',
  'hq3d.openFullscreenWall'
] as const

export default function activate(orca: OrcaWorkerApi): void {
  const runtime = new CyberHq3dRuntime(orca)
  activeRuntime = runtime

  for (const m of RPC_METHODS) {
    orca.panels.handle(m, (payload) => runtime.handleRpc(m, payload) as never)
  }

  orca.commands.register('cyber-hq-3d.refresh', async () => {
    await runtime.refreshSnapshot()
  })
  orca.commands.register('cyber-hq-3d.openWall', async () => {
    await runtime.handleRpc('hq3d.openFullscreenWall', {})
  })

  orca.events.on('agent.status.changed', () => {
    void runtime.refreshSnapshot().catch(() => undefined)
  })
  orca.events.on('workspace.created', () => {
    void runtime.refreshSnapshot().catch(() => undefined)
  })
  orca.events.on('workspace.removed', () => {
    void runtime.refreshSnapshot().catch(() => undefined)
  })
  orca.settings?.onChange?.(() => {
    void runtime.refreshSnapshot().catch(() => undefined)
  })

  void runtime.start().catch((err) => {
    orca.log?.error?.('Cyber HQ 3D failed to start:', err)
  })
}

export function deactivate(): void {
  if (activeRuntime) {
    void activeRuntime.dispose()
    activeRuntime = null
  }
}
