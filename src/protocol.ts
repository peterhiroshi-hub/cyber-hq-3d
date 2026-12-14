import type { BlueprintId, ScultaBlueprintMeta } from './sculta-blueprints.ts'
import type {
  ScultaAggregateInvariants,
  ScultaExportFormat,
  ScultaLintReport,
  ScultaPartContact,
  ScultaPartInvariants,
  ScultaSyncStatus,
  ScultaUnit,
  ScultaView
} from './sculta-engine.ts'
import type { ScultaFeaturesResult } from 'sculta-3d'

export type HostId = 'local' | string
export type ThemeDoctrine = 'hybrid' | 'gundam' | 'eva'

export type SquadNamedColor =
  | 'cyan'
  | 'sky'
  | 'cobalt'
  | 'indigo'
  | 'violet'
  | 'magenta'
  | 'rose'
  | 'crimson'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'emerald'

export type SquadColor = SquadNamedColor | `#${string}`

export interface GpuMetrics {
  name: string
  utilPct: number
  vramUsedMiB: number
  vramTotalMiB: number
  tempC: number
  powerW: number
}

export interface HostMetrics {
  cpuPct: number
  ramPct: number
  ramUsedGb: number
  ramTotalGb: number
  diskPct: number
  diskFreeGb: number
  load1: number
  cores?: number
  osName?: string
  gpu?: GpuMetrics | null
}

export type RexIntegrationMode = 'auto' | 'on' | 'off'
export type RexOscState = 'idle' | 'working' | 'done' | 'blocked' | 'error'
export type RexOscKind = 'permission' | 'question' | 'auth'

export interface RexProgramStatusRecord {
  id?: string | null
  blockId: string
  blockLabel?: string | null
  sessionId: string
  sessionLabel?: string | null
  state: RexOscState
  kind?: RexOscKind | null
  progress?: number | null
  app?: string | null
  title?: string | null
  msg?: string | null
  cwd?: string | null
  updatedAt?: string | null
}

export interface RexBlockInfo {
  blockId: string
  sessionId: string
  sessionLabel?: string | null
  label: string
  cwd?: string | null
  processName?: string | null
  oscState?: RexOscState | null
  oscKind?: RexOscKind | null
  oscProgress?: number | null
  oscTitle?: string | null
  oscMsg?: string | null
  oscApp?: string | null
  restoreTrusted?: boolean | null
  tailLines?: string[]
  rawBytes?: number | null
  tailBytes?: number | null
  matchedWorkerId?: string | null
  matchedBotName?: string | null
  matchedBranch?: string | null
}

export interface HostRexTelemetry {
  available: boolean
  version?: string | null
  sessionCount: number
  blockCount: number
  latencyMs?: number | null
  restoreTrustedCount: number
  restoreTotalCount: number
  restorePct?: number | null
  oscCounts: {
    working: number
    blocked: number
    done: number
    error: number
  }
  sessions?: Array<{ sessionId: string; label?: string | null }>
  blocks?: RexBlockInfo[]
  records?: RexProgramStatusRecord[]
}

export interface RsiEvalMetrics {
  available: boolean
  generatedAt?: string | null
  botCount?: number
  controllability?: number | null
  efficiency?: number | null
  tokenEconomy?: number | null
  composite?: number | null
  hardGateViolations?: number
  depthLe2Pct?: number | null
}

export interface RexFleetOverview {
  mode: RexIntegrationMode
  rexAvailable: boolean
  enabledHosts: number
  totalHosts: number
  totalSessions: number
  totalBlocks: number
  avgLatencyMs: number | null
  maxLatencyMs: number | null
  restoreTrustedCount: number
  restoreTotalCount: number
  restorePct: number | null
  oscCounts: {
    working: number
    blocked: number
    done: number
    error: number
  }
  tokenSavingsPct: number | null
  hosts: Array<{
    hostId: HostId
    label: string
    available: boolean
    version?: string | null
    sessionCount: number
    blockCount: number
    latencyMs: number | null
    restorePct: number | null
    oscBlocked: number
    oscWorking: number
    oscError: number
  }>
  rsiEval?: RsiEvalMetrics | null
}

export interface HostNodeInfo {
  id: HostId
  label: string
  role: string
  endpoint: string
  online: boolean
  isControlPlane: boolean
  activeWorkers: number
  totalWorkspaces: number
  specs: string
  metrics: HostMetrics | null
  rex?: HostRexTelemetry | null
}

export type BotRole = 'copilot' | 'leader' | 'product' | 'delivery' | 'qa' | 'release' | 'other'

export interface BotNodeInfo {
  id: string
  dirName: string
  name: string
  shortName: string
  squadId: string
  squadName: string
  role: BotRole
  botHost: HostId
  primaryHost: HostId
  targetHosts: HostId[]
  agent: string
  state: 'working' | 'unread' | 'idle' | 'paused'
  chatsCount: number
  workspaceId: string | null
  workspacePath: string | null
  activeDispatchCount: number
  activeSessionTitle: string | null
  activeToolName: string | null
  lastActivityAt: number | null
  needsYouCount: number
  needsYouSummary: string | null
  progressPct: number | null
  blueprintId: BlueprintId
  customModelKey?: string | null
}

export interface WorkerNodeInfo {
  id: string
  title: string
  host: HostId
  bot: string | null
  parentBotWorkspaceId: string | null
  squadId: string
  agent: string
  state: 'working' | 'permission' | 'succeeded' | 'failed' | 'stopped' | 'idle'
  branch: string | null
  workspaceId: string | null
  workspacePath: string
  sessionId: string | null
  terminalId: string | null
  dispatchId: string | null
  sessionTitle: string | null
  activeToolName: string | null
  lastActivityAt: number | null
  progressPct: number | null
  stalled: boolean
  rexBlockId?: string | null
  rexSessionId?: string | null
  rexOscState?: RexOscState | null
}

export interface NeedsYouItem {
  id: string
  kind: 'item' | 'permission'
  number: number | null
  bot: string
  botId?: string | null
  host: HostId
  title: string
  question: string | null
  replyCount: number
  chatId: string | null
  chatTitle: string | null
  workspaceId: string | null
  workspacePath: string | null
  terminalId: string | null
  updatedAt: number | null
  rexSessionId?: string | null
  rexBlockId?: string | null
  rexOscKind?: RexOscKind | null
}

export type SquadCategory =
  | 'command'
  | 'group'
  | 'creative'
  | 'prefix'
  | 'operations'
  | 'custom'

export interface TeamSquadConfig {
  id: string
  name: string
  color: SquadColor
  colorHex: string
  blueprintId: BlueprintId
  overrideBlueprint?: boolean
  customModelKey?: string | null
  botIds: string[]
  groupDir?: string | null
  purpose?: string | null
  memberCount?: number
  category?: SquadCategory
  leaderBotId?: string | null
  workingCount?: number
  needsYouCount?: number
  manualBotIds?: string[]
  excludedBotIds?: string[]
}

export interface SnapshotRefreshNotice {
  refreshRequired: true
  generatedAt: number
  themeMode: ThemeDoctrine
  summary: Hq3dSnapshot['summary']
}

export interface HqOpsFeedEntry {
  id: string
  ts: number
  severity: 'info' | 'ok' | 'warn' | 'crit'
  category: 'job' | 'bot' | 'needs_you' | 'host' | 'system' | 'knowledge'
  message: string
  host?: HostId | null
  bot?: string | null
  workerId?: string | null
}

export interface KnowledgeOrbitSummary {
  wiki: {
    available: boolean
    hubId: string
    spaceCount: number
    pageCount: number
    reason?: string | null
  }
  memory: {
    botCount: number
    totalLines: number
    overBudgetBots: number
    noteFilesCount: number
  }
  skills: {
    installedCount: number
    globalCount: number
    perBotCount: number
  }
  mcp: {
    globalCount: number
    perBotCount: number
    connectedCount: number
  }
}

export interface Hq3dSnapshot {
  generatedAt: number
  controlHostId: HostId
  controlHostLabel: string
  themeMode: ThemeDoctrine
  hosts: HostNodeInfo[]
  bots: BotNodeInfo[]
  squads: TeamSquadConfig[]
  workers: WorkerNodeInfo[]
  needsYou: NeedsYouItem[]
  opsFeed: HqOpsFeedEntry[]
  rex: RexFleetOverview | null
  rsiEval: RsiEvalMetrics | null
  knowledgeOrbit: KnowledgeOrbitSummary
  blueprints: readonly ScultaBlueprintMeta[]
  studioPresets?: readonly ScultaStudioPresetMeta[]
  customModels: Array<{ key: string; name: string; updatedAt: number }>
  config: {
    wallUrl: string | null
    llmWikiHubId: string
    pollIntervalSec: number
    rexMode: RexIntegrationMode
  }
  summary: {
    totalBots: number
    workingBots: number
    onlineHosts: number
    totalHosts: number
    activeWorkers: number
    needsYouCount: number
    defcon: 1 | 2 | 3 | 4 | 5
  }
}

export interface BotChatPreview {
  id: string
  title: string
  lastActivityAt: number | null
  lastAsked: string | null
  lastSaid: string | null
  home?: boolean
}

export interface BotItemSummary {
  number: number
  title: string
  status: string
  doneMeans?: string | null
  updatedAt?: string | null
}

export interface BotConnectorSummary {
  service: string
  tool: string
  account: string | null
  signedIn: boolean
}

export interface SkillItem {
  name: string
  source: 'orca-installed' | 'agents-global' | 'gemini-global' | 'bot-local'
  botDir?: string | null
  botName?: string | null
  provider: string
  description: string
  filePath: string
  content?: string
}

export interface McpServerEntry {
  name: string
  scope: 'orca-global' | 'claude-config' | 'codex-config' | 'bot-own'
  botName?: string | null
  transport: 'http' | 'stdio' | 'unknown'
  target: string
  connected?: boolean | null
  envKeys: string[]
  envRedacted: Record<string, string>
}

export interface BotDetailInfo {
  ok: boolean
  bot: BotNodeInfo | null
  soulMd: string
  soulPath: string | null
  memoryMd: string
  memoryLines: number
  memorySoftCap: number
  memoryFiles: Array<{ name: string; path: string; preview: string }>
  chats: BotChatPreview[]
  items: BotItemSummary[]
  connectors: BotConnectorSummary[]
  skills: SkillItem[]
  mcpTools: McpServerEntry[]
  workers: WorkerNodeInfo[]
  error?: string
}

export interface WikiTreeNode {
  id: string
  title: string
  kind?: string
  url?: string
  children?: WikiTreeNode[]
}

export interface WikiHubSnapshot {
  available: boolean
  hubId: string
  nodes: WikiTreeNode[]
  reason?: string | null
}

export interface WikiPageContent {
  available: boolean
  pageId: string
  title: string
  markdown: string
  reason?: string | null
}

export interface MemoryBotEntry {
  botId: string
  botDir: string
  botName: string
  memoryMd: string
  lineCount: number
  softCap: number
  overBudget: boolean
  dailyNotes: Array<{ name: string; content: string; mtimeMs: number }>
}

export interface ScultaStudioPresetMeta {
  id: string
  name: string
  category: 'fleet' | 'showcase'
  unit: ScultaUnit
  description: string
  blueprintId?: BlueprintId
}

export interface ScultaCompileResult {
  ok: boolean
  glbBase64?: string
  invariants?: ScultaAggregateInvariants
  parts?: Record<string, ScultaPartInvariants>
  diagnostics?: {
    warnings: string[]
    lintClean: boolean
    lintFindings: Array<{ severity: string; code: string; part: string; message: string }>
    contacts?: ScultaPartContact[]
    diff: string
  }
  durationMs?: number
  sha256?: string
  cached?: boolean
  error?: string
}

export interface ScultaExportResult {
  ok: boolean
  format: ScultaExportFormat
  mimeType?: string
  filename?: string
  dataBase64?: string
  invariants?: ScultaAggregateInvariants
  durationMs?: number
  error?: string
}

export type ScultaStudioActionInput =
  | {
      action: 'eval'
      studioId?: string
      code: string
      strict?: boolean
      replace?: boolean
      unit?: ScultaUnit
      part?: string
      includePng?: boolean
      includeSvg?: boolean
      view?: ScultaView
      size?: number
    }
  | {
      action: 'renderPng'
      studioId?: string
      code?: string
      strict?: boolean
      replace?: boolean
      unit?: ScultaUnit
      view?: ScultaView
      size?: number
    }
  | {
      action: 'renderSvg'
      studioId?: string
      code?: string
      strict?: boolean
      replace?: boolean
      unit?: ScultaUnit
    }
  | {
      action: 'features'
      studioId?: string
      part?: string
    }
  | {
      action: 'tx'
      studioId?: string
      txAction: 'checkpoint' | 'rollback' | 'undo' | 'reset'
      tag?: string
      part?: string
      includePng?: boolean
      includeSvg?: boolean
      view?: ScultaView
      size?: number
    }

export interface ScultaStudioResult {
  ok: boolean
  studioId: string
  unit?: ScultaUnit
  glbBase64?: string
  pngBase64?: string
  svg?: string
  invariants?: ScultaAggregateInvariants
  parts?: Record<string, ScultaPartInvariants>
  lint?: ScultaLintReport
  sync?: ScultaSyncStatus
  features?: ScultaFeaturesResult | null
  txMessage?: string
  durationMs?: number
  error?: string
}

export interface ScultaSpecResult {
  ok: boolean
  topic: string
  spec: string
  error?: string
}

export type ManageSquadInput =
  | { action: 'create'; name: string; color?: SquadColor; blueprintId?: BlueprintId; botIds?: string[] }
  | { action: 'rename'; squadId: string; name: string }
  | { action: 'setColor'; squadId: string; color: SquadColor }
  | { action: 'setBlueprint'; squadId: string; blueprintId: BlueprintId; customModelKey?: string | null }
  | { action: 'assignBot'; squadId: string; botId: string }
  | { action: 'ejectBot'; squadId: string; botId: string }
  | { action: 'disband'; squadId: string }

export type ManageItemInput =
  | { action: 'add'; botName?: string; title: string; description?: string; doneMeans?: string }
  | { action: 'comment'; botName?: string; number: number; comment: string }
  | { action: 'set'; botName?: string; number: number; status?: string; title?: string; doneMeans?: string }
  | { action: 'done'; botName?: string; number: number; note?: string }

export type RexActionInput =
  | { action: 'launchTerm'; host?: HostId; cwd?: string; sessionLabel?: string }
  | { action: 'openSession'; host?: HostId; sessionId?: string; blockId?: string }
  | { action: 'commanderIntent'; targetType: 'auto' | 'bot' | 'host'; botName?: string; host?: HostId; intent: string; probePreset?: 'health-probe' | 'gpu-vram' | 'disk-df' | 'git-status' }
  | { action: 'sendDecision'; host?: HostId; blockId: string; decision: 'approve' | 'deny' | 'custom'; text?: string }

export type WikiQueryInput =
  | { action: 'tree'; hubId?: string }
  | { action: 'read'; pageId: string }
  | { action: 'search'; query: string }

export type WikiActionInput =
  | { action: 'lint'; spaceId: string }
  | { action: 'log'; spaceId: string; entry: string }
  | { action: 'upsert'; spaceId: string; title: string; markdown: string }

export type MemoryQueryInput =
  | { action: 'list' }
  | { action: 'search'; query: string }

export type MemoryActionInput =
  | { action: 'append'; botDir: string; fact: string }
  | { action: 'forget'; botDir: string; fact: string }

export type SkillsQueryInput =
  | { action: 'list'; botDir?: string }
  | { action: 'read'; filePath: string }

export type SkillsActionInput =
  | { action: 'createBotSkill'; botDir: string; skillName: string; markdown: string }

export type McpQueryInput =
  | { action: 'list'; botName?: string }

export type McpActionInput =
  | { action: 'add'; botName?: string; name: string; target: string }
  | { action: 'rm'; botName?: string; name: string }
  | { action: 'connect'; botName?: string; name: string }

declare module 'orca' {
  interface PluginRequests {
    'hq3d.getSnapshot': { output: Hq3dSnapshot }
    'hq3d.refresh': { output: Hq3dSnapshot }
    'hq3d.getModelGlb': {
      input: { blueprintId?: string; customModelKey?: string; colorHex?: string; includeDiagnostics?: boolean }
      output: ScultaCompileResult & { chunkRequired?: boolean; totalBytes?: number; chunkSize?: number }
    }
    'hq3d.getModelBundle': {
      input: {
        specs: Array<{ blueprintId?: string; customModelKey?: string; colorHex?: string }>
        maxBytes?: number
      }
      output: {
        ok: boolean
        models: Record<string, ScultaCompileResult & { chunkRequired?: boolean; totalBytes?: number; chunkSize?: number }>
        truncated?: boolean
      }
    }
    'hq3d.getModelChunk': {
      input: { sha256: string; offset: number; length?: number }
      output: { ok: boolean; sha256?: string; offset?: number; totalBytes?: number; dataBase64?: string; eof?: boolean; error?: string }
    }
    'hq3d.getBlueprintSource': { input: { blueprintId?: string; customModelKey?: string; colorHex?: string; presetId?: string }; output: { ok: boolean; code?: string; name?: string; unit?: ScultaUnit; error?: string } }
    'hq3d.compileSculta': { input: { code: string; strict?: boolean; unit?: ScultaUnit; assignTarget?: { kind: 'bot' | 'squad'; id: string }; modelName?: string }; output: ScultaCompileResult & { modelKey?: string } }
    'hq3d.exportSculta': { input: { code: string; format: ScultaExportFormat; strict?: boolean; unit?: ScultaUnit; view?: string; size?: number }; output: ScultaExportResult }
    'hq3d.studioAction': { input: ScultaStudioActionInput; output: ScultaStudioResult }
    'hq3d.studioSpec': { input: { topic?: string }; output: ScultaSpecResult }
    'hq3d.getBotDetail': { input: { botId: string; botName?: string }; output: BotDetailInfo }
    'hq3d.updateBotSoul': { input: { botDir: string; content: string }; output: { ok: boolean; backupPath?: string; error?: string } }
    'hq3d.sendBotMessage': { input: { targetKind: 'bot' | 'squad'; targetId: string; type: 'handoff' | 'question'; subject: string; body: string }; output: { ok: boolean; receipts: Array<{ bot: string; ok: boolean; detail: string }> } }
    'hq3d.proposeBot': { input: { name: string; purpose: string; agent?: string; template?: string }; output: { ok: boolean; detail: string } }
    'hq3d.openBotChat': { input: { botName: string; chatId?: string }; output: { opened: boolean; detail: string } }
    'hq3d.openSession': { input: { workspaceId?: string; terminalId?: string }; output: { opened: boolean; detail: string } }
    'hq3d.openNeedsYou': { input: { botName?: string; chatId?: string; workspaceId?: string; terminalId?: string }; output: { opened: boolean; detail: string } }
    'hq3d.manageItem': { input: ManageItemInput; output: { ok: boolean; detail: string } }
    'hq3d.inspectWorker': { input: { dispatchId?: string; workerId?: string }; output: { ok: boolean; raw: unknown; detail: string } }
    'hq3d.stopWorker': { input: { dispatchId: string; confirm: boolean }; output: { ok: boolean; detail: string } }
    'hq3d.manageSquad': { input: ManageSquadInput; output: { ok: boolean; squads: TeamSquadConfig[]; detail: string } }
    'hq3d.setThemeMode': { input: { themeMode: ThemeDoctrine }; output: { ok: boolean; themeMode: ThemeDoctrine } }
    'hq3d.rexAction': { input: RexActionInput; output: { ok: boolean; detail: string; data?: unknown } }
    'hq3d.wikiQuery': { input: WikiQueryInput; output: WikiHubSnapshot | WikiPageContent | { available: boolean; results: Array<{ id: string; title: string; snippet?: string }>; reason?: string | null } }
    'hq3d.wikiAction': { input: WikiActionInput; output: { ok: boolean; output: string; error?: string } }
    'hq3d.memoryQuery': { input: MemoryQueryInput; output: { bots: MemoryBotEntry[]; matches?: Array<{ botName: string; botDir: string; file: string; line: string }> } }
    'hq3d.memoryAction': { input: MemoryActionInput; output: { ok: boolean; detail: string } }
    'hq3d.skillsQuery': { input: SkillsQueryInput; output: { skills?: SkillItem[]; content?: string; error?: string } }
    'hq3d.skillsAction': { input: SkillsActionInput; output: { ok: boolean; path?: string; error?: string } }
    'hq3d.mcpQuery': { input: McpQueryInput; output: { servers: McpServerEntry[] } }
    'hq3d.mcpAction': { input: McpActionInput; output: { ok: boolean; detail: string } }
    'hq3d.saveVideo': { input: { base64: string; mimeType?: string; filename?: string }; output: { saved: boolean; path: string | null; bytes: number; error?: string } }
    'hq3d.openFullscreenWall': { output: { opened: boolean; url: string | null; error?: string } }
  }

  interface PluginPanelEvents {
    'hq3d.snapshot': Hq3dSnapshot | SnapshotRefreshNotice
  }
}
