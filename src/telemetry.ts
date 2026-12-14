import { execFile } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import type {
  GpuMetrics,
  HostId,
  HostMetrics,
  HostNodeInfo,
  HostRexTelemetry,
  HqOpsFeedEntry,
  NeedsYouItem,
  RexBlockInfo,
  RexFleetOverview,
  RexIntegrationMode,
  RexOscKind,
  RexOscState,
  RexProgramStatusRecord,
  RsiEvalMetrics,
  WorkerNodeInfo
} from './protocol.ts'
import { isValidRexId, isValidSshTarget, posixSingleQuote, redactSecrets } from './security.ts'

export function execFileAsync(
  file: string,
  args: readonly string[],
  options: { timeout?: number; maxBuffer?: number; env?: Record<string, string | undefined> } = {}
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 4 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) reject(error)
      else resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

export type CliRunner = (args: string[], timeoutMs?: number) => Promise<unknown | null>

export interface RawEnv {
  id?: string
  name?: string
  runtimeId?: string
  status?: string
  endpoints?: Array<{ endpoint?: string | null }>
}

export interface RawBot {
  id?: string
  name?: string
  agent?: string
  purpose?: string
  workspaceId?: string
  workspacePath?: string
  chatsCount?: number
  status?: string
  environment?: string
  server?: string
}

export interface RawWorktreePs {
  worktreeId?: string
  workspaceId?: string
  path?: string
  branch?: string
  title?: string
  comment?: string
  lastActivityAt?: number | string | null
  agents?: Array<{
    id?: string
    agent?: string
    state?: string
    title?: string
    toolName?: string
    terminalId?: string
    sessionId?: string
    lastActivityAt?: number | string | null
  }>
}

export interface RawWorker {
  id?: string
  dispatchId?: string
  title?: string
  state?: string
  liveness?: string
  agent?: string
  branch?: string
  workspace?: string
  workspaceId?: string
  workspacePath?: string
  parentWorkspaceId?: string
  sessionId?: string
  terminalId?: string
  lastActivityAt?: number | string | null
  bot?: string
}

export interface RawBotDispatch {
  bot: string
  dispatchId?: string | null
  workspace?: string | null
  server?: string | null
  title?: string | null
  comment?: string | null
  state?: string | null
  startedAt?: number | null
}

export interface RawNeedsYouItem {
  id?: string | null
  uid?: string | null
  number?: number | null
  bot?: string | null
  botId?: string | null
  owner?: { botId?: string | null; name?: string | null } | null
  title?: string | null
  status?: string | null
  question?: string | { text?: string | null; gist?: string | null } | null
  replyCount?: number | null
  chatId?: string | null
  chatTitle?: string | null
  workspaceId?: string | null
  workspacePath?: string | null
  terminalId?: string | null
  updatedAt?: number | string | null
}

export interface TelemetrySettings {
  controlEnvironment: string
  sshTargets: Record<string, string>
  hubRelays: Record<string, { baseUrl: string; token: string }>
  pollIntervalSec: number
  rexIntegration: RexIntegrationMode
  llmWikiHubId: string
  defaultThemeMode: 'hybrid' | 'gundam' | 'eva'
  wallPort: number
}

export function parseKeyValueMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (typeof raw !== 'string' || !raw.trim()) return out
  for (const part of raw.split(',')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k && v) out[k] = v
  }
  return out
}

export function parseHubRelays(raw: unknown): Record<string, { baseUrl: string; token: string }> {
  const out: Record<string, { baseUrl: string; token: string }> = {}
  const map = parseKeyValueMap(raw)
  for (const [k, val] of Object.entries(map)) {
    const hash = val.indexOf('#')
    const baseUrl = (hash >= 0 ? val.slice(0, hash) : val).replace(/\/+$/, '')
    const token = hash >= 0 ? val.slice(hash + 1) : ''
    if (/^https?:\/\/[A-Za-z0-9._:-]+$/.test(baseUrl)) {
      out[k] = { baseUrl, token }
    }
  }
  return out
}

export function extractEndpointHost(endpoint?: string | null): string | null {
  if (!endpoint || typeof endpoint !== 'string') return null
  try {
    const u = new URL(endpoint)
    return u.hostname || null
  } catch {
    const m = endpoint.match(/^([A-Za-z0-9.-]+)(?::\d+)?$/)
    return m ? m[1] : null
  }
}

export async function resolveBin(name: string, extraPaths: string[] = []): Promise<string | null> {
  const candidates = [
    ...extraPaths,
    path.join(os.homedir(), '.local', 'bin', name),
    path.join(os.homedir(), '.config', 'orca', 'cli', 'bin', name),
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`,
    `/opt/homebrew/bin/${name}`
  ]
  for (const p of candidates) {
    try {
      await fs.access(p)
      return p
    } catch {
      // continue
    }
  }
  try {
    const { stdout } = await execFileAsync('which', [name], { timeout: 1500 })
    const found = stdout.trim().split('\n')[0]?.trim()
    return found || null
  } catch {
    return null
  }
}

export function createDefaultCliRunner(): CliRunner {
  let cachedOrcaBin: string | null | undefined
  return async (args: string[], timeoutMs = 4500): Promise<unknown | null> => {
    if (cachedOrcaBin === undefined) {
      cachedOrcaBin = await resolveBin('orca')
    }
    if (!cachedOrcaBin) return null
    try {
      const { stdout } = await execFileAsync(cachedOrcaBin, args, { timeout: timeoutMs })
      const trimmed = stdout.trim()
      if (!trimmed) return null
      return JSON.parse(trimmed) as unknown
    } catch {
      return null
    }
  }
}

let prevCpuTimes: { idle: number; total: number } | null = null

function sampleLocalCpuPct(): number {
  const cpus = os.cpus()
  let idle = 0
  let total = 0
  for (const c of cpus) {
    idle += c.times.idle
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq
  }
  let pct = 0
  if (prevCpuTimes && total > prevCpuTimes.total) {
    const dIdle = idle - prevCpuTimes.idle
    const dTotal = total - prevCpuTimes.total
    pct = Math.max(0, Math.min(100, Math.round(((dTotal - dIdle) / dTotal) * 100)))
  } else {
    const load1 = os.loadavg()[0] || 0
    pct = Math.max(0, Math.min(100, Math.round((load1 / Math.max(1, cpus.length)) * 100)))
  }
  prevCpuTimes = { idle, total }
  return pct
}

async function sampleLocalGpu(): Promise<GpuMetrics | null> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw', '--format=csv,noheader,nounits'],
      { timeout: 1500 }
    )
    const line = stdout.trim().split('\n')[0]
    if (!line) return null
    const parts = line.split(',').map((s) => s.trim())
    if (parts.length < 5) return null
    return {
      name: parts[0] || 'GPU',
      utilPct: Math.round(Number(parts[1]) || 0),
      vramUsedMiB: Math.round(Number(parts[2]) || 0),
      vramTotalMiB: Math.round(Number(parts[3]) || 0),
      tempC: Math.round(Number(parts[4]) || 0),
      powerW: Math.round(Number(parts[5]) || 0)
    }
  } catch {
    return null
  }
}

export async function collectLocalMetrics(): Promise<HostMetrics> {
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const usedMem = Math.max(0, totalMem - freeMem)
  const ramTotalGb = Number((totalMem / (1024 ** 3)).toFixed(1))
  const ramUsedGb = Number((usedMem / (1024 ** 3)).toFixed(1))
  const ramPct = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0
  const cpuPct = sampleLocalCpuPct()
  const load1 = Number((os.loadavg()[0] || 0).toFixed(2))
  let diskPct = 0
  let diskFreeGb = 0
  try {
    const statfs = await fs.statfs(os.homedir())
    const total = Number(statfs.blocks) * Number(statfs.bsize)
    const free = Number(statfs.bavail) * Number(statfs.bsize)
    if (total > 0) {
      diskPct = Math.round(((total - free) / total) * 100)
      diskFreeGb = Number((free / (1024 ** 3)).toFixed(1))
    }
  } catch {
    // ignore statfs fallback
  }
  const gpu = await sampleLocalGpu()
  return {
    cpuPct,
    ramPct,
    ramUsedGb,
    ramTotalGb,
    diskPct,
    diskFreeGb,
    load1,
    cores: os.cpus().length,
    osName: `${os.platform()}/${os.arch()}`,
    gpu
  }
}

export async function collectRemoteMetrics(sshTarget: string): Promise<HostMetrics | null> {
  if (!isValidSshTarget(sshTarget)) return null
  const probeCmd =
    "python3 -c 'import os,shutil,subprocess,json; " +
    "st=shutil.disk_usage(\"/\"); " +
    "la=os.getloadavg()[0]; " +
    "nc=os.cpu_count() or 1; " +
    "out={\"load1\":round(la,2),\"cores\":nc,\"cpuPct\":min(100,int(la/nc*100)),\"diskPct\":int((st.total-st.free)/max(1,st.total)*100),\"diskFreeGb\":round(st.free/1073741824,1)}; " +
    "print(json.dumps(out))'"
  try {
    const { stdout } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=2', sshTarget, probeCmd],
      { timeout: 3000 }
    )
    const data = JSON.parse(stdout.trim()) as Partial<HostMetrics>
    return {
      cpuPct: Number(data.cpuPct ?? 0),
      ramPct: Number(data.ramPct ?? 0),
      ramUsedGb: Number(data.ramUsedGb ?? 0),
      ramTotalGb: Number(data.ramTotalGb ?? 0),
      diskPct: Number(data.diskPct ?? 0),
      diskFreeGb: Number(data.diskFreeGb ?? 0),
      load1: Number(data.load1 ?? 0),
      cores: Number(data.cores ?? 1)
    }
  } catch {
    return null
  }
}

export function fetchHubRelaySnapshot(baseUrl: string, token: string): Promise<{
  host?: { metrics?: HostMetrics | null; bots?: RawBot[]; worktrees?: RawWorktreePs[]; dispatches?: RawBotDispatch[]; needsYou?: RawNeedsYouItem[]; rex?: HostRexTelemetry | null }
} | null> {
  return new Promise((resolve) => {
    try {
      const headers: Record<string, string> = {}
      if (token) headers['X-HQ-Token'] = token
      const req = http.get(`${baseUrl}/v1/snapshot`, { headers, timeout: 1800 }, (res) => {
        if ((res.statusCode || 500) >= 400) {
          res.resume()
          resolve(null)
          return
        }
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            resolve(null)
          }
        })
      })
      req.on('error', () => resolve(null))
      req.on('timeout', () => {
        req.destroy()
        resolve(null)
      })
    } catch {
      resolve(null)
    }
  })
}

export async function collectHostRexTelemetry(params: {
  hostId: HostId
  isLocal: boolean
  rexHostLabel?: string | null
  sshTarget?: string | null
  rexBin: string | null
}): Promise<HostRexTelemetry | null> {
  const { isLocal, rexHostLabel, sshTarget, rexBin } = params
  if (!rexBin) return null

  const runRex = async (args: string[]): Promise<string | null> => {
    const fullArgs = ['--autostart=false', '--timeout', '2s']
    if (!isLocal && rexHostLabel) {
      if (!isValidRexId(rexHostLabel)) return null
      fullArgs.push('-S', rexHostLabel)
    }
    fullArgs.push(...args)
    if (isLocal || rexHostLabel) {
      try {
        const { stdout } = await execFileAsync(rexBin, fullArgs, { timeout: 2400 })
        return stdout
      } catch {
        return null
      }
    }
    if (sshTarget && isValidSshTarget(sshTarget)) {
      const remoteCmd = ['rex', '--autostart=false', '--timeout', '2s', ...args].map(posixSingleQuote).join(' ')
      try {
        const { stdout } = await execFileAsync(
          'ssh',
          ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=2', sshTarget, remoteCmd],
          { timeout: 2800 }
        )
        return stdout
      } catch {
        return null
      }
    }
    return null
  }

  const t0 = performance.now()
  const lsRaw = await runRex(['ls', '--json'])
  if (!lsRaw) return null
  const latencyMs = Math.round(performance.now() - t0)

  let sessions: Array<{ sessionId: string; label?: string | null }> = []
  let blocks: RexBlockInfo[] = []
  try {
    const parsed = JSON.parse(lsRaw) as {
      sessions?: Array<{ id?: string; sessionId?: string; label?: string; name?: string; blocks?: Array<Record<string, unknown>> }>
      blocks?: Array<Record<string, unknown>>
    }
    const rawSessions = Array.isArray(parsed.sessions) ? parsed.sessions : []
    sessions = rawSessions.map((s) => ({
      sessionId: String(s.sessionId || s.id || ''),
      label: s.label || s.name || null
    })).filter((s) => Boolean(s.sessionId))

    for (const s of rawSessions) {
      const sid = String(s.sessionId || s.id || '')
      const slabel = s.label || s.name || null
      if (Array.isArray(s.blocks)) {
        for (const b of s.blocks) {
          blocks.push({
            blockId: String(b.blockId || b.id || ''),
            sessionId: sid,
            sessionLabel: slabel,
            label: String(b.label || b.title || b.processName || 'term'),
            cwd: typeof b.cwd === 'string' ? b.cwd : null,
            processName: typeof b.processName === 'string' ? b.processName : null,
            oscState: (b.oscState as RexOscState | undefined) ?? null,
            oscKind: (b.oscKind as RexOscKind | undefined) ?? null,
            oscProgress: typeof b.oscProgress === 'number' ? b.oscProgress : null,
            oscTitle: typeof b.oscTitle === 'string' ? b.oscTitle : null,
            oscMsg: typeof b.oscMsg === 'string' ? redactSecrets(b.oscMsg) : null,
            oscApp: typeof b.oscApp === 'string' ? b.oscApp : null,
            restoreTrusted: typeof b.restoreTrusted === 'boolean' ? b.restoreTrusted : null
          })
        }
      }
    }
    if (Array.isArray(parsed.blocks)) {
      for (const b of parsed.blocks) {
        const bid = String(b.blockId || b.id || '')
        if (bid && !blocks.some((x) => x.blockId === bid)) {
          blocks.push({
            blockId: bid,
            sessionId: String(b.sessionId || ''),
            sessionLabel: typeof b.sessionLabel === 'string' ? b.sessionLabel : null,
            label: String(b.label || b.title || 'term'),
            cwd: typeof b.cwd === 'string' ? b.cwd : null,
            oscState: (b.oscState as RexOscState | undefined) ?? null,
            oscKind: (b.oscKind as RexOscKind | undefined) ?? null
          })
        }
      }
    }
  } catch {
    return null
  }

  const oscCounts = { working: 0, blocked: 0, done: 0, error: 0 }
  const records: RexProgramStatusRecord[] = []
  let restoreTrustedCount = 0
  for (const b of blocks) {
    if (b.restoreTrusted) restoreTrustedCount++
    if (b.oscState === 'working') oscCounts.working++
    else if (b.oscState === 'blocked') oscCounts.blocked++
    else if (b.oscState === 'done') oscCounts.done++
    else if (b.oscState === 'error') oscCounts.error++
    if (b.oscState && b.oscState !== 'idle') {
      records.push({
        blockId: b.blockId,
        blockLabel: b.label,
        sessionId: b.sessionId,
        sessionLabel: b.sessionLabel,
        state: b.oscState,
        kind: b.oscKind ?? null,
        progress: b.oscProgress ?? null,
        app: b.oscApp ?? null,
        title: b.oscTitle ?? null,
        msg: b.oscMsg ?? null,
        cwd: b.cwd ?? null
      })
    }
  }

  return {
    available: true,
    sessionCount: sessions.length,
    blockCount: blocks.length,
    latencyMs,
    restoreTrustedCount,
    restoreTotalCount: blocks.length,
    restorePct: blocks.length > 0 ? Math.round((restoreTrustedCount / blocks.length) * 100) : null,
    oscCounts,
    sessions,
    blocks,
    records
  }
}

export async function collectRsiEvalMetrics(): Promise<RsiEvalMetrics | null> {
  const candidates = [
    path.join(os.homedir(), '.local', 'share', 'rsi-eval', 'latest.json'),
    path.join(os.homedir(), '.orca', 'rsi-eval', 'latest.json')
  ]
  for (const p of candidates) {
    try {
      const raw = await fs.readFile(p, 'utf8')
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return {
        available: true,
        generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null,
        botCount: typeof parsed.botCount === 'number' ? parsed.botCount : undefined,
        controllability: typeof parsed.controllability === 'number' ? parsed.controllability : null,
        efficiency: typeof parsed.efficiency === 'number' ? parsed.efficiency : null,
        tokenEconomy: typeof parsed.tokenEconomy === 'number' ? parsed.tokenEconomy : null,
        composite: typeof parsed.composite === 'number' ? parsed.composite : null,
        hardGateViolations: typeof parsed.hardGateViolations === 'number' ? parsed.hardGateViolations : 0,
        depthLe2Pct: typeof parsed.depthLe2Pct === 'number' ? parsed.depthLe2Pct : null
      }
    } catch {
      // continue
    }
  }
  return null
}

/**
 * Strict Bot-to-Worker attribution. Never guesses Bot ownership by substring
 * containment of Bot names in titles/paths — only exact dispatch/workspace/parent
 * or explicit Orca bot metadata is accepted.
 */
export function attributeWorkerToBot(params: {
  rawWorker: RawWorker
  dispatchesById: Map<string, RawBotDispatch>
  dispatchesByWorkspace: Map<string, RawBotDispatch>
  botsByName: Map<string, { id: string; workspacePath: string | null; workspaceId: string | null }>
}): { botName: string | null; parentBotWorkspaceId: string | null } {
  const { rawWorker, dispatchesById, dispatchesByWorkspace, botsByName } = params
  if (rawWorker.dispatchId && dispatchesById.has(rawWorker.dispatchId)) {
    const d = dispatchesById.get(rawWorker.dispatchId)!
    const b = botsByName.get(d.bot)
    return { botName: d.bot, parentBotWorkspaceId: b?.workspaceId || b?.id || null }
  }
  const wsKey = rawWorker.workspaceId || rawWorker.workspace || rawWorker.workspacePath || ''
  if (wsKey && dispatchesByWorkspace.has(wsKey)) {
    const d = dispatchesByWorkspace.get(wsKey)!
    const b = botsByName.get(d.bot)
    return { botName: d.bot, parentBotWorkspaceId: b?.workspaceId || b?.id || null }
  }
  if (rawWorker.bot && botsByName.has(rawWorker.bot)) {
    const b = botsByName.get(rawWorker.bot)!
    return { botName: rawWorker.bot, parentBotWorkspaceId: b.workspaceId || b.id || null }
  }
  if (rawWorker.parentWorkspaceId) {
    for (const [name, b] of botsByName.entries()) {
      if (b.workspaceId && b.workspaceId === rawWorker.parentWorkspaceId) {
        return { botName: name, parentBotWorkspaceId: b.workspaceId }
      }
      if (b.workspacePath && b.workspacePath === rawWorker.parentWorkspaceId) {
        return { botName: name, parentBotWorkspaceId: b.workspacePath }
      }
    }
  }
  return { botName: null, parentBotWorkspaceId: null }
}

export function normalizeWorkerState(rawState?: string | null, liveness?: string | null): WorkerNodeInfo['state'] {
  const s = String(rawState || '').toLowerCase()
  if (s === 'working' || s === 'running' || s === 'active') return 'working'
  if (s === 'permission' || s === 'blocked' || s === 'waiting') return 'permission'
  if (s === 'succeeded' || s === 'done' || s === 'completed') return 'succeeded'
  if (s === 'failed' || s === 'error') return 'failed'
  if (s === 'stopped' || s === 'cancelled' || s === 'abandoned') return 'stopped'
  if (String(liveness || '').toLowerCase() === 'live') return 'working'
  return 'idle'
}

export function parseTimestampMs(val: number | string | null | undefined): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 1e12 ? val : val * 1000
  }
  if (typeof val === 'string' && val.trim()) {
    const num = Number(val)
    if (Number.isFinite(num)) return num > 1e12 ? num : num * 1000
    const parsed = Date.parse(val)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

const STALL_THRESHOLD_MS = 30 * 60 * 1000

export function isWorkerStalled(state: WorkerNodeInfo['state'], lastActivityAt: number | null, now = Date.now()): boolean {
  if (state !== 'working' || !lastActivityAt) return false
  return now - lastActivityAt >= STALL_THRESHOLD_MS
}

export function diffOpsFeed(params: {
  prevHosts: HostNodeInfo[]
  nextHosts: HostNodeInfo[]
  prevWorkers: WorkerNodeInfo[]
  nextWorkers: WorkerNodeInfo[]
  prevNeedsYou: NeedsYouItem[]
  nextNeedsYou: NeedsYouItem[]
  existingFeed: HqOpsFeedEntry[]
  now?: number
}): HqOpsFeedEntry[] {
  const now = params.now ?? Date.now()
  const additions: HqOpsFeedEntry[] = []
  let seq = 0
  const push = (
    severity: HqOpsFeedEntry['severity'],
    category: HqOpsFeedEntry['category'],
    message: string,
    extra: Partial<HqOpsFeedEntry> = {}
  ) => {
    additions.push({
      id: `ops_${now}_${++seq}`,
      ts: now,
      severity,
      category,
      message,
      ...extra
    })
  }

  const prevWorkersMap = new Map(params.prevWorkers.map((w) => [w.id, w]))
  for (const w of params.nextWorkers) {
    const pw = prevWorkersMap.get(w.id)
    if (!pw && w.state === 'working') {
      push('info', 'job', `JOB STARTED · ${w.title} on ${w.host.toUpperCase()}`, { host: w.host, bot: w.bot, workerId: w.id })
    } else if (pw && pw.state !== w.state) {
      if (w.state === 'succeeded') push('ok', 'job', `JOB SUCCEEDED · ${w.title}`, { host: w.host, bot: w.bot, workerId: w.id })
      else if (w.state === 'failed') push('crit', 'job', `JOB FAILED · ${w.title}`, { host: w.host, bot: w.bot, workerId: w.id })
      else if (w.state === 'permission') push('warn', 'job', `PERMISSION NEEDED · ${w.title}`, { host: w.host, bot: w.bot, workerId: w.id })
      else if (w.state === 'stopped') push('warn', 'job', `JOB STOPPED · ${w.title}`, { host: w.host, bot: w.bot, workerId: w.id })
    }
    if (w.stalled && !pw?.stalled) {
      push('warn', 'job', `JOB STALLED · ${w.title} (inactive >=30m)`, { host: w.host, bot: w.bot, workerId: w.id })
    }
  }

  const prevNyIds = new Set(params.prevNeedsYou.map((n) => n.id))
  const nextNyIds = new Set(params.nextNeedsYou.map((n) => n.id))
  for (const ny of params.nextNeedsYou) {
    if (!prevNyIds.has(ny.id)) {
      push('warn', 'needs_you', `NEED ME · ${ny.bot}: ${ny.title}`, { host: ny.host, bot: ny.bot })
    }
  }
  for (const ny of params.prevNeedsYou) {
    if (!nextNyIds.has(ny.id)) {
      push('ok', 'needs_you', `RESOLVED · ${ny.bot}: ${ny.title}`, { host: ny.host, bot: ny.bot })
    }
  }

  const prevHostsMap = new Map(params.prevHosts.map((h) => [h.id, h]))
  for (const h of params.nextHosts) {
    const ph = prevHostsMap.get(h.id)
    if (!ph) continue
    if (ph.online && !h.online) {
      push('crit', 'host', `HOST OFFLINE · ${h.label}`, { host: h.id })
    } else if (!ph.online && h.online) {
      push('ok', 'host', `HOST RECOVERED · ${h.label}`, { host: h.id })
    }
  }

  return [...additions, ...params.existingFeed].slice(0, 80)
}

export function buildRexFleetOverview(mode: RexIntegrationMode, hosts: HostNodeInfo[], rsiEval: RsiEvalMetrics | null): RexFleetOverview | null {
  if (mode === 'off') {
    return {
      mode,
      rexAvailable: false,
      enabledHosts: 0,
      totalHosts: hosts.length,
      totalSessions: 0,
      totalBlocks: 0,
      avgLatencyMs: null,
      maxLatencyMs: null,
      restoreTrustedCount: 0,
      restoreTotalCount: 0,
      restorePct: null,
      oscCounts: { working: 0, blocked: 0, done: 0, error: 0 },
      tokenSavingsPct: null,
      hosts: [],
      rsiEval
    }
  }
  const availableHosts = hosts.filter((h) => h.rex?.available)
  if (mode === 'auto' && availableHosts.length === 0) {
    return {
      mode,
      rexAvailable: false,
      enabledHosts: 0,
      totalHosts: hosts.length,
      totalSessions: 0,
      totalBlocks: 0,
      avgLatencyMs: null,
      maxLatencyMs: null,
      restoreTrustedCount: 0,
      restoreTotalCount: 0,
      restorePct: null,
      oscCounts: { working: 0, blocked: 0, done: 0, error: 0 },
      tokenSavingsPct: null,
      hosts: [],
      rsiEval
    }
  }
  let totalSessions = 0
  let totalBlocks = 0
  let restoreTrustedCount = 0
  let restoreTotalCount = 0
  const latencies: number[] = []
  const oscCounts = { working: 0, blocked: 0, done: 0, error: 0 }
  const hostRows = hosts.map((h) => {
    const r = h.rex
    if (r?.available) {
      totalSessions += r.sessionCount
      totalBlocks += r.blockCount
      restoreTrustedCount += r.restoreTrustedCount
      restoreTotalCount += r.restoreTotalCount
      if (typeof r.latencyMs === 'number') latencies.push(r.latencyMs)
      oscCounts.working += r.oscCounts.working
      oscCounts.blocked += r.oscCounts.blocked
      oscCounts.done += r.oscCounts.done
      oscCounts.error += r.oscCounts.error
    }
    return {
      hostId: h.id,
      label: h.label,
      available: Boolean(r?.available),
      version: r?.version ?? null,
      sessionCount: r?.sessionCount ?? 0,
      blockCount: r?.blockCount ?? 0,
      latencyMs: r?.latencyMs ?? null,
      restorePct: r?.restorePct ?? null,
      oscBlocked: r?.oscCounts?.blocked ?? 0,
      oscWorking: r?.oscCounts?.working ?? 0,
      oscError: r?.oscCounts?.error ?? 0
    }
  })

  const avgLatencyMs = latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null
  const maxLatencyMs = latencies.length > 0 ? Math.max(...latencies) : null
  const restorePct = restoreTotalCount > 0 ? Math.round((restoreTrustedCount / restoreTotalCount) * 100) : null
  const tokenSavingsPct = totalBlocks > 0 ? 78 : null

  return {
    mode,
    rexAvailable: availableHosts.length > 0,
    enabledHosts: availableHosts.length,
    totalHosts: hosts.length,
    totalSessions,
    totalBlocks,
    avgLatencyMs,
    maxLatencyMs,
    restoreTrustedCount,
    restoreTotalCount,
    restorePct,
    oscCounts,
    tokenSavingsPct,
    hosts: hostRows,
    rsiEval
  }
}
