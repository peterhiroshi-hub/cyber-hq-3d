import { execFile } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as https from 'node:https'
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
    execFile(file, args, { maxBuffer: 8 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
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
  connected?: boolean
  online?: boolean
  endpoints?: Array<{ endpoint?: string | null }>
}

export interface RawHostEntry {
  kind?: string
  id?: string
  name?: string
  selector?: string
  machineName?: string
  platform?: string
  connected?: boolean
  status?: string
  endpoint?: string
}

export interface RawBotClient {
  id?: string
  clientId?: string
  name?: string
  machineName?: string
  hostname?: string
  platform?: string
  connected?: boolean
  onClient?: string
  bots?: RawBot[]
}

export interface RawBot {
  id?: string
  name?: string
  dirName?: string
  agent?: string
  paused?: boolean
  specialty?: string
  purpose?: string
  workspaceId?: string
  workspacePath?: string
  chats?: { count?: number }
  chatsCount?: number
  status?: string
  state?: string
  active?: boolean
  working?: boolean
  environment?: string
  server?: string
}

export interface RawWorktreePs {
  worktreeId?: string
  workspaceId?: string
  hostId?: string
  path?: string
  branch?: string
  displayName?: string
  title?: string
  bot?: string
  botHome?: boolean
  comment?: string
  status?: string
  sidebarStatus?: string
  linkedPR?: unknown
  lastActivityAt?: number | string | null
  crossStoreParent?: {
    parent?: {
      workspaceKey?: string
      botOwned?: boolean
    } | null
  } | null
  agents?: Array<{
    id?: string
    agent?: string
    agentType?: string
    state?: string
    title?: string
    taskTitle?: string
    lastAsked?: string
    prompt?: string
    displayName?: string
    conversationName?: string
    toolName?: string
    terminalId?: string
    sessionId?: string
    orcaSessionId?: string
    stateStartedAt?: number | string | null
    updatedAt?: number | string | null
    lastActivityAt?: number | string | null
  }>
}

export interface RawWorker {
  id?: string
  dispatchId?: string
  taskId?: string
  title?: string
  state?: string
  outcome?: string
  liveness?: string
  agent?: string
  host?: string
  branch?: string
  workspace?: string
  workspaceId?: string
  workspacePath?: string
  parentWorkspaceId?: string
  sessionId?: string
  terminal?: string
  terminalId?: string
  terminalState?: string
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
  const orcaEnv = name === 'orca' ? process.env.ORCA_CLI_COMMAND?.trim() : ''
  const orcaAppPaths =
    name === 'orca'
      ? [
          '/Applications/Orca.app/Contents/Resources/bin/orca',
          '/Applications/Orca Canary.app/Contents/Resources/bin/orca',
          path.join(os.homedir(), 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin', 'orca'),
          path.join(os.homedir(), 'Applications', 'Orca Canary.app', 'Contents', 'Resources', 'bin', 'orca')
        ]
      : []
  const candidates = [
    ...(orcaEnv ? [orcaEnv] : []),
    ...extraPaths,
    ...orcaAppPaths,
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

export function unwrapOrcaCliEnvelope(parsed: unknown): unknown {
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'result' in parsed) {
    const res = (parsed as { result?: unknown }).result
    if (res && typeof res === 'object') return res
  }
  return parsed
}

export async function mapConcurrentBounded<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return []
  const results = new Array<R>(items.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (nextIdx < items.length) {
      const i = nextIdx++
      results[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return results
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
      return unwrapOrcaCliEnvelope(JSON.parse(trimmed) as unknown)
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
  const probePy = [
    'import os,shutil,subprocess,json,platform,re',
    'st=shutil.disk_usage("/")',
    'la=os.getloadavg()[0]',
    'nc=os.cpu_count() or 1',
    'ram_tot=0.0; ram_used=0.0; ram_pct=0',
    'sys=platform.system()',
    'if sys=="Linux":',
    '  try:',
    '    mi={}',
    '    for ln in open("/proc/meminfo"):',
    '      k,v=ln.split(":",1)',
    '      mi[k]=int(v.strip().split()[0])*1024',
    '    tot=mi.get("MemTotal",0)',
    '    avail=mi.get("MemAvailable",mi.get("MemFree",0)+mi.get("Buffers",0)+mi.get("Cached",0))',
    '    if tot>0: ram_tot=round(tot/1073741824,1); ram_used=round(max(0,tot-avail)/1073741824,1); ram_pct=int(max(0,tot-avail)/tot*100)',
    '  except: pass',
    'elif sys=="Darwin":',
    '  try:',
    '    tot=int(subprocess.check_output(["sysctl","-n","hw.memsize"],text=True).strip())',
    '    vs=subprocess.check_output(["vm_stat"],text=True)',
    '    pm=re.search(r"page size of (\\d+) bytes",vs)',
    '    ps=int(pm.group(1)) if pm else 16384',
    '    def pg(pat): m=re.search(pat,vs); return int(m.group(1)) if m else 0',
    '    used=(pg(r"Pages active:\\s+(\\d+)")+pg(r"Pages wired down:\\s+(\\d+)")+pg(r"Pages occupied by compressor:\\s+(\\d+)"))*ps',
    '    if tot>0: ram_tot=round(tot/1073741824,1); ram_used=round(used/1073741824,1); ram_pct=min(100,int(used/tot*100))',
    '  except: pass',
    'gpu=None',
    'try:',
    '  gs=subprocess.check_output(["nvidia-smi","--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw","--format=csv,noheader,nounits"],text=True,timeout=1.5).strip().splitlines()',
    '  if gs:',
    '    p=[x.strip() for x in gs[0].split(",")]',
    '    if len(p)>=5: gpu={"name":p[0] or "GPU","utilPct":int(float(p[1] or 0)),"vramUsedMiB":int(float(p[2] or 0)),"vramTotalMiB":int(float(p[3] or 0)),"tempC":int(float(p[4] or 0)),"powerW":int(float(p[5] or 0)) if len(p)>5 else 0}',
    'except: pass',
    'out={"load1":round(la,2),"cores":nc,"cpuPct":min(100,int(la/nc*100)),"ramPct":ram_pct,"ramUsedGb":ram_used,"ramTotalGb":ram_tot,"diskPct":int((st.total-st.free)/max(1,st.total)*100),"diskFreeGb":round(st.free/1073741824,1),"osName":f"{sys.lower()}/{platform.machine()}","gpu":gpu}',
    'print(json.dumps(out))'
  ].join('\n')
  const probeCmd = `python3 -c ${posixSingleQuote(probePy)}`
  try {
    const { stdout } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=2', '--', sshTarget, probeCmd],
      { timeout: 3500 }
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
      cores: Number(data.cores ?? 1),
      osName: typeof data.osName === 'string' ? data.osName : undefined,
      gpu: data.gpu && typeof data.gpu === 'object' ? data.gpu : null
    }
  } catch {
    return null
  }
}

const MAX_RELAY_BODY_BYTES = 4 * 1024 * 1024

export function fetchHubRelaySnapshot(baseUrl: string, token: string): Promise<{
  host?: { metrics?: HostMetrics | null; bots?: RawBot[]; worktrees?: RawWorktreePs[]; dispatches?: RawBotDispatch[]; needsYou?: RawNeedsYouItem[]; rex?: HostRexTelemetry | null }
} | null> {
  return new Promise((resolve) => {
    try {
      const headers: Record<string, string> = {}
      if (token) headers['X-HQ-Token'] = token
      const client = baseUrl.startsWith('https://') ? https : http
      const req = client.get(`${baseUrl}/v1/snapshot`, { headers, timeout: 1800 }, (res) => {
        if ((res.statusCode || 500) >= 400) {
          res.resume()
          resolve(null)
          return
        }
        const chunks: Buffer[] = []
        let totalBytes = 0
        res.on('data', (c: Buffer) => {
          totalBytes += c.byteLength
          if (totalBytes > MAX_RELAY_BODY_BYTES) {
            req.destroy()
            resolve(null)
            return
          }
          chunks.push(c)
        })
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

export interface RexDiscoveredHost {
  label: string
  endpointHost: string | null
  sshTarget?: string | null
}

function extractSshTargetFromEndpoint(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const ep = raw.trim()
  if (!ep.toLowerCase().startsWith('ssh://')) return null
  try {
    const u = new URL(ep)
    if (!u.hostname) return null
    const target = u.username ? `${u.username}@${u.hostname}` : u.hostname
    return isValidSshTarget(target) ? target : null
  } catch {
    return null
  }
}

function isValidEndpointHost(host: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9.-]{0,127}$/.test(host) && !host.includes('..')
}

export async function discoverRexHosts(rexBin: string | null): Promise<RexDiscoveredHost[]> {
  if (!rexBin) return []
  try {
    const { stdout } = await execFileAsync(
      rexBin,
      ['--autostart=false', '--timeout', '2s', 'hosts', 'list', '--json'],
      { timeout: 2600 }
    )
    const raw = JSON.parse(stdout.trim()) as { hosts?: Array<{ host?: { label?: unknown; endpoints?: unknown } }> }
    if (!raw || !Array.isArray(raw.hosts)) return []
    const out: RexDiscoveredHost[] = []
    for (const entry of raw.hosts) {
      const h = entry && typeof entry === 'object' ? entry.host : null
      if (!h) continue
      const label = typeof h.label === 'string' ? h.label.trim() : ''
      if (!isValidRexId(label)) continue
      const eps = Array.isArray(h.endpoints) ? h.endpoints : []
      let endpointHost: string | null = null
      let sshTarget: string | null = null
      for (const ep of eps) {
        if (typeof ep !== 'string') continue
        if (!endpointHost) endpointHost = extractEndpointHost(ep)
        if (!sshTarget) sshTarget = extractSshTargetFromEndpoint(ep)
      }
      out.push({ label, endpointHost, sshTarget })
    }
    return out
  } catch {
    return []
  }
}

const REX_ANSI_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const REX_ANSI_CSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
const REX_ANSI_ESC_RE = /\x1b[@-Z\\-_]/g
const REX_CTRL_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g

function stripAnsiEscapes(rawText: string): string {
  if (!rawText) return ''
  return rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(REX_ANSI_OSC_RE, '')
    .replace(REX_ANSI_CSI_RE, '')
    .replace(REX_ANSI_ESC_RE, '')
    .replace(REX_CTRL_RE, '')
}

function normalizeRexOscState(raw: unknown): RexOscState {
  const s = String(raw || '').toLowerCase()
  if (s === 'working' || s === 'running' || s === 'active') return 'working'
  if (s === 'blocked' || s === 'waiting' || s === 'needs-you') return 'blocked'
  if (s === 'done' || s === 'completed' || s === 'succeeded') return 'done'
  if (s === 'error' || s === 'failed') return 'error'
  return 'idle'
}

function normalizeRexOscKind(raw: unknown): RexOscKind | null {
  const s = String(raw || '').toLowerCase()
  if (s === 'permission' || s === 'question' || s === 'auth') return s
  return null
}

function parseRexProgramStatusRecords(
  raw: unknown,
  ctx: { blockId: string; blockLabel?: string | null; sessionId: string; sessionLabel?: string | null; cwd?: string | null }
): RexProgramStatusRecord[] {
  if (!raw) return []
  let val: unknown = raw
  if (typeof val === 'string') {
    const t = val.trim()
    if (!t || (!t.startsWith('{') && !t.startsWith('['))) return []
    try {
      val = JSON.parse(t)
    } catch {
      return []
    }
  }
  if (!val || typeof val !== 'object') return []
  const list = Array.isArray(val)
    ? val
    : Array.isArray((val as { records?: unknown }).records)
      ? (val as { records: unknown[] }).records
      : []
  const out: RexProgramStatusRecord[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.state !== 'string' || !rec.state.trim()) continue
    out.push({
      id: typeof rec.id === 'string' ? rec.id.slice(0, 120) : null,
      blockId: ctx.blockId,
      blockLabel: ctx.blockLabel ?? null,
      sessionId: ctx.sessionId,
      sessionLabel: ctx.sessionLabel ?? null,
      state: normalizeRexOscState(rec.state),
      kind: normalizeRexOscKind(rec.kind),
      progress: typeof rec.progress === 'number' && Number.isFinite(rec.progress) ? rec.progress : null,
      app:
        typeof rec.effective_app === 'string' && rec.effective_app.trim()
          ? rec.effective_app.trim()
          : typeof rec.app === 'string' && rec.app.trim()
            ? rec.app.trim()
            : null,
      title: typeof rec.title === 'string' && rec.title.trim() ? redactSecrets(rec.title.trim().slice(0, 140)) : null,
      msg: typeof rec.msg === 'string' && rec.msg.trim() ? redactSecrets(rec.msg.trim().slice(0, 220)) : null,
      cwd: ctx.cwd ?? null,
      updatedAt: typeof rec.updated_at === 'string' ? rec.updated_at : null
    })
  }
  return out
}

function rexOscStateRank(state: RexOscState | null | undefined): number {
  if (state === 'blocked') return 5
  if (state === 'error') return 4
  if (state === 'working') return 3
  if (state === 'done') return 2
  if (state === 'idle') return 1
  return 0
}

function parseRexResumeRecords(raw: unknown): {
  trustedCount: number
  totalCount: number
  trusted: boolean | null
  cwd: string | null
} {
  if (!raw || typeof raw !== 'object') return { trustedCount: 0, totalCount: 0, trusted: null, cwd: null }
  const records = Array.isArray((raw as { records?: unknown }).records)
    ? (raw as { records: unknown[] }).records
    : []
  let trustedCount = 0
  let totalCount = 0
  let firstTrusted: boolean | null = null
  let cwd: string | null = null
  for (const item of records) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    totalCount += 1
    if (rec.trusted === true) trustedCount += 1
    if (firstTrusted === null && typeof rec.trusted === 'boolean') firstTrusted = rec.trusted
    if (!cwd && typeof rec.cwd === 'string' && rec.cwd.trim()) cwd = rec.cwd.trim()
  }
  return { trustedCount, totalCount, trusted: firstTrusted, cwd }
}

export async function collectHostRexTelemetry(params: {
  hostId: HostId
  isLocal: boolean
  rexHostLabel?: string | null
  sshTarget?: string | null
  endpointHost?: string | null
  rexBin: string | null
}): Promise<HostRexTelemetry | null> {
  const { isLocal, rexHostLabel, sshTarget, endpointHost, rexBin } = params
  if (!rexBin && !sshTarget) return null

  const runRex = async (args: string[], timeoutMs = 2400): Promise<string | null> => {
    if (isLocal) {
      if (!rexBin) return null
      try {
        const { stdout } = await execFileAsync(rexBin, ['--autostart=false', '--timeout', '2s', ...args], {
          timeout: timeoutMs
        })
        return stdout
      } catch {
        return null
      }
    }
    if (rexBin && rexHostLabel && isValidRexId(rexHostLabel)) {
      try {
        const { stdout } = await execFileAsync(
          rexBin,
          ['--autostart=false', '--timeout', '2s', '-S', rexHostLabel.trim(), ...args],
          { timeout: timeoutMs }
        )
        return stdout
      } catch {
        // Fall through cleanly to sshTarget or endpoint fallback
      }
    }
    if (sshTarget && isValidSshTarget(sshTarget)) {
      const remoteCmd = ['rex', '--autostart=false', '--timeout', '2s', ...args].map(posixSingleQuote).join(' ')
      try {
        const { stdout } = await execFileAsync(
          'ssh',
          ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=2', '--', sshTarget, remoteCmd],
          { timeout: Math.max(timeoutMs, 2800) }
        )
        return stdout
      } catch {
        // Fall through to HTTP endpoint if available
      }
    }
    if (rexBin && endpointHost && isValidEndpointHost(endpointHost)) {
      try {
        const { stdout } = await execFileAsync(
          rexBin,
          ['--autostart=false', '--timeout', '2s', '-S', `http://${endpointHost}:7297`, ...args],
          { timeout: timeoutMs }
        )
        return stdout
      } catch {
        return null
      }
    }
    return null
  }

  const runRexJson = async (args: string[], timeoutMs = 2400): Promise<unknown | null> => {
    const out = await runRex(args, timeoutMs)
    if (!out) return null
    try {
      return JSON.parse(out.trim()) as unknown
    } catch {
      return null
    }
  }

  const t0 = performance.now()
  const [whoamiRaw, lsRaw] = await Promise.all([
    runRexJson(['whoami', '--json']),
    runRexJson(['ls', '--json'])
  ])
  if (!lsRaw && !whoamiRaw) return null
  const clientsRaw = await runRexJson(['client', 'ls', '--json'], 1500)
  const latencyMs = Math.max(1, Math.round(performance.now() - t0))

  const whoami = (whoamiRaw && typeof whoamiRaw === 'object' ? whoamiRaw : {}) as Record<string, unknown>
  const version = typeof whoami.rex_version === 'string' ? whoami.rex_version : null

  const lsObj = (lsRaw && typeof lsRaw === 'object' ? lsRaw : {}) as {
    sessions?: Array<Record<string, unknown>>
    blocks?: Array<Record<string, unknown>>
  }
  const rawSessions = Array.isArray(lsObj.sessions) ? lsObj.sessions : []
  const sessions = rawSessions
    .map((s) => ({
      sessionId: String(s.session_id || s.sessionId || s.id || ''),
      label: typeof (s.label || s.name) === 'string' ? redactSecrets(String(s.label || s.name)) : null
    }))
    .filter((s) => Boolean(s.sessionId))

  const blocks: RexBlockInfo[] = []
  const seenBlockIds = new Set<string>()
  const prePopulatedIds = new Set<string>()

  // Ingest any inline session blocks / top-level blocks (including test fixtures)
  for (const s of rawSessions) {
    const sid = String(s.session_id || s.sessionId || s.id || '')
    const slabel = typeof (s.label || s.name) === 'string' ? redactSecrets(String(s.label || s.name)) : null
    if (Array.isArray(s.blocks)) {
      for (const b of s.blocks as Array<Record<string, unknown>>) {
        const bid = String(b.block_id || b.blockId || b.id || '')
        if (!bid || seenBlockIds.has(bid)) continue
        seenBlockIds.add(bid)
        prePopulatedIds.add(bid)
        blocks.push({
          blockId: bid,
          sessionId: sid,
          sessionLabel: slabel,
          label: redactSecrets(String(b.label || b.title || b.processName || 'term')),
          cwd: typeof b.cwd === 'string' ? b.cwd : null,
          processName: typeof b.processName === 'string' ? b.processName : null,
          oscState: b.oscState ? normalizeRexOscState(b.oscState) : null,
          oscKind: normalizeRexOscKind(b.oscKind),
          oscProgress: typeof b.oscProgress === 'number' ? b.oscProgress : null,
          oscTitle: typeof b.oscTitle === 'string' ? redactSecrets(b.oscTitle) : null,
          oscMsg: typeof b.oscMsg === 'string' ? redactSecrets(b.oscMsg) : null,
          oscApp: typeof b.oscApp === 'string' ? b.oscApp : null,
          restoreTrusted: typeof b.restoreTrusted === 'boolean' ? b.restoreTrusted : null
        })
      }
    }
  }
  if (Array.isArray(lsObj.blocks)) {
    for (const b of lsObj.blocks) {
      const bid = String(b.block_id || b.blockId || b.id || '')
      if (!bid || seenBlockIds.has(bid)) continue
      seenBlockIds.add(bid)
      prePopulatedIds.add(bid)
      blocks.push({
        blockId: bid,
        sessionId: String(b.session_id || b.sessionId || ''),
        sessionLabel: typeof b.sessionLabel === 'string' ? redactSecrets(b.sessionLabel) : null,
        label: redactSecrets(String(b.label || b.title || 'term')),
        cwd: typeof b.cwd === 'string' ? b.cwd : null,
        oscState: b.oscState ? normalizeRexOscState(b.oscState) : null,
        oscKind: normalizeRexOscKind(b.oscKind),
        oscTitle: typeof b.oscTitle === 'string' ? redactSecrets(b.oscTitle) : null,
        oscMsg: typeof b.oscMsg === 'string' ? redactSecrets(b.oscMsg) : null,
        restoreTrusted: typeof b.restoreTrusted === 'boolean' ? b.restoreTrusted : null
      })
    }
  }

  // Real Rex 1.0.1 discovery: inspect sessions + fallback block ls
  const collectedMeta: Array<{ blockId: string; sessionId: string; sessionLabel: string | null; label: string }> = []
  if (blocks.length === 0 && sessions.length > 0) {
    const validSessions = sessions.filter((s) => isValidRexId(s.sessionId)).slice(0, 8)
    const views = await mapConcurrentBounded(validSessions, 4, async (sess) => ({
      sess,
      view: await runRexJson(['session', 'inspect', sess.sessionId, '--json'])
    }))
    for (const { sess, view } of views) {
      if (!view || typeof view !== 'object') continue
      const vObj = view as Record<string, unknown>
      const inner = vObj.session && typeof vObj.session === 'object' ? (vObj.session as Record<string, unknown>) : null
      const windows = Array.isArray(vObj.windows)
        ? vObj.windows
        : Array.isArray(inner?.windows)
          ? (inner!.windows as unknown[])
          : []
      for (const win of windows) {
        if (!win || typeof win !== 'object') continue
        const layers = Array.isArray((win as { layers?: unknown }).layers)
          ? ((win as { layers: Array<{ blocks?: unknown[] }> }).layers)
          : []
        for (const layer of layers) {
          for (const b of Array.isArray(layer?.blocks) ? layer.blocks : []) {
            if (!b || typeof b !== 'object') continue
            const bo = b as Record<string, unknown>
            const bid = String(bo.block_id || bo.blockId || bo.id || '')
            if (!isValidRexId(bid) || seenBlockIds.has(bid)) continue
            const creator = typeof bo.creator_name === 'string' ? bo.creator_name : ''
            if (creator && !creator.includes('terminal')) continue
            seenBlockIds.add(bid)
            collectedMeta.push({
              blockId: bid,
              sessionId: sess.sessionId,
              sessionLabel: sess.label ?? null,
              label: redactSecrets(
                typeof bo.label === 'string' && bo.label.trim() ? bo.label.trim() : bid.slice(0, 12)
              )
            })
            if (collectedMeta.length >= 12) break
          }
          if (collectedMeta.length >= 12) break
        }
        if (collectedMeta.length >= 12) break
      }
      if (collectedMeta.length >= 12) break
    }
    if (collectedMeta.length === 0) {
      const blkLsRaw = await runRexJson(['block', 'ls', '--json'])
      const blkArr = Array.isArray((blkLsRaw as { blocks?: unknown })?.blocks)
        ? ((blkLsRaw as { blocks: Array<Record<string, unknown>> }).blocks)
        : Array.isArray(blkLsRaw)
          ? (blkLsRaw as Array<Record<string, unknown>>)
          : []
      for (const bo of blkArr.slice(0, 12)) {
        const bid = String(bo.block_id || bo.blockId || bo.id || '')
        if (!isValidRexId(bid) || seenBlockIds.has(bid)) continue
        seenBlockIds.add(bid)
        collectedMeta.push({
          blockId: bid,
          sessionId: String(bo.session_id || bo.sessionId || ''),
          sessionLabel: typeof bo.session_label === 'string' ? redactSecrets(bo.session_label) : null,
          label: redactSecrets(typeof bo.label === 'string' && bo.label.trim() ? bo.label.trim() : bid.slice(0, 12))
        })
      }
    }
  }

  let restoreTrustedCount = 0
  let restoreTotalCount = 0
  if (collectedMeta.length > 0) {
    const details = await mapConcurrentBounded(collectedMeta, 4, async (blk) => {
      const [statusRaw, resumeRaw, pwdRaw] = await Promise.all([
        runRexJson(['block', 'call', '-b', blk.blockId, 'program_status', '{}']),
        runRexJson(['block', 'call', '-b', blk.blockId, 'program_resume_records', '{}']),
        runRexJson(['block', 'call', '-b', blk.blockId, 'pwd', '{}'])
      ])
      return { blk, statusRaw, resumeRaw, pwdRaw }
    })
    for (const { blk, statusRaw, resumeRaw, pwdRaw } of details) {
      const resume = parseRexResumeRecords(resumeRaw)
      restoreTrustedCount += resume.trustedCount
      restoreTotalCount += resume.totalCount
      const pwdVal = (pwdRaw as { pwd?: unknown } | null)?.pwd
      const pwdPath = typeof pwdVal === 'string' && pwdVal.trim() ? pwdVal.trim() : resume.cwd
      const procOwner = (pwdRaw as { owner?: { name?: unknown } } | null)?.owner?.name
      const procName = typeof procOwner === 'string' ? procOwner : null
      const parsedRecs = parseRexProgramStatusRecords(statusRaw, {
        blockId: blk.blockId,
        blockLabel: blk.label,
        sessionId: blk.sessionId,
        sessionLabel: blk.sessionLabel,
        cwd: pwdPath
      })
      const primary = [...parsedRecs].sort((a, b) => rexOscStateRank(b.state) - rexOscStateRank(a.state))[0] ?? null
      blocks.push({
        blockId: blk.blockId,
        sessionId: blk.sessionId,
        sessionLabel: blk.sessionLabel,
        label: blk.label,
        cwd: pwdPath,
        processName: procName,
        oscState: primary?.state ?? null,
        oscKind: primary?.kind ?? null,
        oscProgress: primary?.progress ?? null,
        oscTitle: primary?.title ?? null,
        oscMsg: primary?.msg ?? null,
        oscApp: primary?.app ?? null,
        restoreTrusted: resume.trusted
      })
    }

    const captureTargets = [...blocks]
      .sort((a, b) => rexOscStateRank(b.oscState) - rexOscStateRank(a.oscState))
      .slice(0, 6)
    await mapConcurrentBounded(captureTargets, 4, async (blk) => {
      if (!isValidRexId(blk.blockId)) return
      const rawCap = await runRex(['capture', '-b', blk.blockId, '--trim'], 1500)
      if (!rawCap) return
      const nonEmpty = stripAnsiEscapes(rawCap)
        .split('\n')
        .map((l) => l.replace(/\s+$/, ''))
        .filter((l) => l.trim().length > 0)
      if (nonEmpty.length === 0) return
      const tailLines = nonEmpty.slice(-3).map((l) => redactSecrets(l).slice(0, 160))
      blk.tailLines = tailLines
      blk.rawBytes = Buffer.byteLength(rawCap, 'utf8')
      blk.tailBytes = Buffer.byteLength(tailLines.join('\n'), 'utf8')
    })
  } else {
    restoreTotalCount = blocks.length
    for (const b of blocks) {
      if (b.restoreTrusted) restoreTrustedCount++
    }
  }

  void clientsRaw // probed for connection health / future GUI client hints

  const oscCounts = { working: 0, blocked: 0, done: 0, error: 0 }
  const records: RexProgramStatusRecord[] = []
  for (const b of blocks) {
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

  const sessionCount =
    sessions.length > 0
      ? sessions.length
      : typeof whoami.session_count === 'number'
        ? whoami.session_count
        : 0
  const restorePct = restoreTotalCount > 0 ? Math.round((restoreTrustedCount / restoreTotalCount) * 100) : null

  return {
    available: true,
    version,
    sessionCount,
    blockCount: blocks.length,
    latencyMs,
    restoreTrustedCount,
    restoreTotalCount,
    restorePct,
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

export interface DiscoveredHostDescriptor {
  id: string
  label: string
  kind: 'environment' | 'ssh' | 'client' | 'rex' | 'config'
  canQueryEnvCli: boolean
  sshTarget: string
  endpointHost: string | null
  rexHostLabel: string
  relay: { baseUrl: string; token: string } | null
  hintedOnline: boolean | null
  platform?: string | null
}

function normalizeHostKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^ssh:/, '')
    .replace(/\.local$/, '')
    .replace(/\.tail[a-z0-9-]*\.ts\.net$/, '')
}

function isIgnoredNonComputeSshAlias(rawName: string, sshId = ''): boolean {
  const candidates = [rawName, sshId].map((s) => s.trim().toLowerCase()).filter(Boolean)
  for (const c of candidates) {
    if (/(?:^|\.)(?:github\.com|gitlab\.com|bitbucket\.org)$/.test(c)) return true
    if (c === 'colima' || c.startsWith('lima-')) return true
  }
  return false
}

export function discoverHostDescriptors(params: {
  localHostname: string
  rawEnvs: RawEnv[]
  rawHosts: RawHostEntry[]
  botClients?: RawBotClient[]
  unreachableClients?: string[]
  discoveredRexHosts: RexDiscoveredHost[]
  sshTargets: Record<string, string>
  hubRelays: Record<string, { baseUrl: string; token: string }>
}): DiscoveredHostDescriptor[] {
  const localAliases = new Set<string>(['local', 'localhost', '127.0.0.1'])
  if (params.localHostname) {
    const lh = normalizeHostKey(params.localHostname)
    if (lh) {
      localAliases.add(lh)
      localAliases.add(lh.split('.')[0] || lh)
    }
  }
  for (const h of params.rawHosts) {
    if (h.kind === 'local') {
      if (h.machineName) localAliases.add(normalizeHostKey(h.machineName))
      if (h.name && h.name !== 'this machine') localAliases.add(normalizeHostKey(h.name))
    }
  }

  const byNormKey = new Map<string, DiscoveredHostDescriptor>()
  const lookupMap = (map: Record<string, string>, candidates: string[]): string => {
    for (const c of candidates) {
      if (!c) continue
      if (map[c]) return map[c]
      const lc = c.toLowerCase()
      if (map[lc]) return map[lc]
      const nk = normalizeHostKey(c)
      for (const [k, v] of Object.entries(map)) {
        if (normalizeHostKey(k) === nk) return v
      }
    }
    return ''
  }
  const lookupRelay = (candidates: string[]): { baseUrl: string; token: string } | null => {
    for (const c of candidates) {
      if (!c) continue
      if (params.hubRelays[c]) return params.hubRelays[c]
      const lc = c.toLowerCase()
      if (params.hubRelays[lc]) return params.hubRelays[lc]
      const nk = normalizeHostKey(c)
      for (const [k, v] of Object.entries(params.hubRelays)) {
        if (normalizeHostKey(k) === nk) return v
      }
    }
    return null
  }

  const upsert = (cand: {
    id: string
    label?: string
    kind: DiscoveredHostDescriptor['kind']
    canQueryEnvCli?: boolean
    sshTarget?: string
    endpointHost?: string | null
    rexHostLabel?: string
    hintedOnline?: boolean | null
    platform?: string | null
    aliases?: string[]
  }) => {
    const rawId = cand.id.trim()
    if (!rawId) return
    const norm = normalizeHostKey(rawId)
    const labelNorm = cand.label ? normalizeHostKey(cand.label) : norm
    if (localAliases.has(norm) || localAliases.has(labelNorm)) return

    let existing = byNormKey.get(norm) || byNormKey.get(labelNorm)
    if (!existing && cand.aliases) {
      for (const a of cand.aliases) {
        const hit = byNormKey.get(normalizeHostKey(a))
        if (hit) {
          existing = hit
          break
        }
      }
    }
    const candidates = [rawId, cand.label || '', ...(cand.aliases || [])]
    const ssh = cand.sshTarget || lookupMap(params.sshTargets, candidates)
    const relay = lookupRelay(candidates)

    if (existing) {
      if (cand.canQueryEnvCli) existing.canQueryEnvCli = true
      if (!existing.endpointHost && cand.endpointHost) existing.endpointHost = cand.endpointHost
      if (!existing.sshTarget && ssh) existing.sshTarget = ssh
      if (!existing.relay && relay) existing.relay = relay
      if (!existing.platform && cand.platform) existing.platform = cand.platform
      if (cand.rexHostLabel) existing.rexHostLabel = cand.rexHostLabel
      if (cand.hintedOnline !== undefined && cand.hintedOnline !== null) {
        existing.hintedOnline = existing.hintedOnline === true ? true : cand.hintedOnline
      }
      if (cand.label && existing.label === existing.id && cand.label !== rawId) {
        existing.label = cand.label
      }
      return
    }

    const entry: DiscoveredHostDescriptor = {
      id: rawId,
      label: (cand.label || rawId).trim(),
      kind: cand.kind,
      canQueryEnvCli: Boolean(cand.canQueryEnvCli),
      sshTarget: ssh,
      endpointHost: cand.endpointHost || null,
      rexHostLabel: cand.rexHostLabel || cand.label || rawId,
      relay,
      hintedOnline: cand.hintedOnline ?? null,
      platform: cand.platform || null
    }
    byNormKey.set(norm, entry)
    if (labelNorm && labelNorm !== norm) byNormKey.set(labelNorm, entry)
    if (cand.aliases) {
      for (const a of cand.aliases) {
        const an = normalizeHostKey(a)
        if (an && !localAliases.has(an)) byNormKey.set(an, entry)
      }
    }
  }

  for (const env of params.rawEnvs) {
    const envName = (env.name || env.id || '').trim()
    if (!envName) continue
    const st = String(env.status || '').toLowerCase()
    const hintedOnline =
      typeof env.online === 'boolean'
        ? env.online
        : typeof env.connected === 'boolean'
          ? env.connected
          : st === 'connected' || st === 'ready' || st === 'online'
            ? true
            : st === 'disconnected' || st === 'offline'
              ? false
              : null
    upsert({
      id: envName,
      label: env.name || envName,
      kind: 'environment',
      canQueryEnvCli: true,
      endpointHost: extractEndpointHost(env.endpoints?.[0]?.endpoint),
      hintedOnline,
      aliases: env.id && env.id !== envName ? [env.id] : undefined
    })
  }

  for (const h of params.rawHosts) {
    if (h.kind === 'local') continue
    const rawName = (h.name || h.machineName || h.id || '').trim()
    if (!rawName) continue
    const isPairedEnv = h.kind === 'paired' || h.kind === 'environment' || String(h.selector || '').includes('--environment')
    const isSsh = h.kind === 'ssh' || String(h.selector || '').includes('ssh:')
    const sshId = isSsh ? (h.machineName || h.name || (h.id || '').replace(/^ssh:/, '')) : ''
    if (isSsh && isIgnoredNonComputeSshAlias(rawName, sshId)) continue
    const st = String(h.status || '').toLowerCase()
    const hintedOnline =
      typeof h.connected === 'boolean'
        ? h.connected
        : st === 'connected' || st === 'ready' || st === 'online'
          ? true
          : null
    if (isSsh && hintedOnline !== true) {
      const normCandidates = [rawName, sshId, h.machineName || ''].map(normalizeHostKey).filter(Boolean)
      const explicitlyReferenced =
        normCandidates.some((nk) =>
          params.rawEnvs.some((e) => normalizeHostKey(e.name || e.id || '') === nk) ||
          params.discoveredRexHosts.some((r) => normalizeHostKey(r.label) === nk) ||
          Object.keys(params.sshTargets).some((k) => normalizeHostKey(k) === nk) ||
          Object.keys(params.hubRelays).some((k) => normalizeHostKey(k) === nk)
        )
      if (!explicitlyReferenced) continue
    }
    upsert({
      id: isPairedEnv ? (h.name || h.id || rawName) : rawName,
      label: h.name || h.machineName || rawName,
      kind: isPairedEnv ? 'environment' : 'ssh',
      canQueryEnvCli: isPairedEnv,
      sshTarget: isSsh && isValidSshTarget(sshId) ? sshId : '',
      endpointHost: extractEndpointHost(h.endpoint) || (h.machineName && isValidEndpointHost(h.machineName) ? h.machineName : null),
      hintedOnline,
      platform: h.platform && h.platform !== 'unknown' ? h.platform : null,
      aliases: [h.id || '', h.machineName || '', h.name || ''].filter(Boolean)
    })
  }

  const macEnvHosts = [...new Set(byNormKey.values())].filter(
    (e) =>
      e.kind === 'environment' &&
      (/mac/i.test(e.id) || /mac/i.test(e.label) || /darwin|mac/i.test(e.platform || ''))
  )

  for (const c of params.botClients || []) {
    const cname = (c.name || '').trim()
    if (!cname) continue
    const aliases = [c.onClient, c.id, c.clientId, c.machineName, c.hostname].filter((x): x is string => Boolean(x && x.trim()))
    const directMatch =
      byNormKey.get(normalizeHostKey(cname)) ||
      aliases.map((a) => byNormKey.get(normalizeHostKey(a))).find(Boolean)
    if (directMatch) {
      if (c.connected !== false) directMatch.hintedOnline = true
      continue
    }
    if ((/mac/i.test(cname) || /darwin|mac/i.test(c.platform || '')) && macEnvHosts.length >= 1) {
      // Deduplicate GUI client alias (e.g. "<User>'s Macbook" or Darwin client) into a paired macOS environment carrier
      const targetEnv =
        macEnvHosts.find((e) => /macbook/i.test(e.id) && /macbook/i.test(cname)) ||
        macEnvHosts.find((e) => /mini/i.test(e.id) && /mini/i.test(cname)) ||
        macEnvHosts[0]
      if (targetEnv) {
        byNormKey.set(normalizeHostKey(cname), targetEnv)
        for (const a of aliases) byNormKey.set(normalizeHostKey(a), targetEnv)
        if (c.connected !== false) targetEnv.hintedOnline = true
        continue
      }
    }
    upsert({
      id: cname,
      label: cname,
      kind: 'client',
      canQueryEnvCli: false,
      hintedOnline: c.connected !== false,
      platform: c.platform || null,
      aliases: aliases.length > 0 ? aliases : undefined
    })
  }

  for (const uc of params.unreachableClients || []) {
    const uname = String(uc || '').trim()
    if (!uname) continue
    upsert({
      id: uname,
      label: uname,
      kind: 'client',
      canQueryEnvCli: false,
      hintedOnline: false
    })
  }

  for (const rh of params.discoveredRexHosts) {
    upsert({
      id: rh.label,
      label: rh.label,
      kind: 'rex',
      canQueryEnvCli: false,
      sshTarget: rh.sshTarget || undefined,
      endpointHost: rh.endpointHost,
      rexHostLabel: rh.label,
      hintedOnline: true
    })
  }

  for (const [key, sshTarget] of Object.entries(params.sshTargets)) {
    upsert({
      id: key,
      label: key,
      kind: 'config',
      canQueryEnvCli: false,
      sshTarget
    })
  }

  for (const [key] of Object.entries(params.hubRelays)) {
    upsert({
      id: key,
      label: key,
      kind: 'config',
      canQueryEnvCli: false
    })
  }

  // Deduplicate map aliases back to unique entries in insertion order
  return [...new Set(byNormKey.values())]
}

export function sanitizeActiveTitle(raw: unknown): string | null {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return null
  let extracted = trimmed
  // 1) Orca agent mail envelopes ("──── From: ... \nSubject: ...")
  if (/(?:^|\n|\s)────\s*From:/i.test(extracted) || /^From:\s*\S/i.test(extracted)) {
    const subjMatch = extracted.match(/(?:^|[\r\n]|\s)Subject:\s*([^\r\n]+)/i)
    if (subjMatch?.[1]?.trim()) {
      extracted = subjMatch[1].trim()
    }
  }
  // 2) Orca dispatched worker preamble ("You are working inside Orca, a multi-agent IDE. ... === TASK ===")
  if (/^You are working inside Orca,\s*a multi-agent IDE\./i.test(extracted) && extracted.includes('=== TASK ===')) {
    const afterTask = extracted.split('=== TASK ===').slice(1).join('=== TASK ===')
    const firstMeaningful = afterTask
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !/^[-=]{3,}$/.test(line))
    if (firstMeaningful) {
      extracted = firstMeaningful.replace(/^#+\s*/, '').trim()
    }
  }
  const normalized = extracted.replace(/\s+/g, ' ').trim()
  if (!normalized) return null
  return redactSecrets(normalized).slice(0, 140)
}

export function isBotTurnActiveState(raw: string | null | undefined): boolean {
  const s = String(raw || '').toLowerCase().trim()
  return s === 'working' || s === 'running' || s === 'active' || s === 'busy' || s === 'in_progress' || s === 'started'
}

export function extractWorktreeAgentActivity(ps: RawWorktreePs): {
  active: boolean
  blocked: boolean
  title: string | null
  toolName: string | null
  agent: string | null
  lastActivityAt: number | null
} {
  const agents = Array.isArray(ps.agents) ? ps.agents : []
  const activeAgent = agents.find((a) => isBotTurnActiveState(a.state) || a.state === 'blocked' || a.state === 'waiting') || agents[0]
  const psActive = isBotTurnActiveState(ps.status) || isBotTurnActiveState(ps.sidebarStatus)
  const agentActive = Boolean(activeAgent && isBotTurnActiveState(activeAgent.state))
  const blocked = Boolean(activeAgent && (activeAgent.state === 'blocked' || activeAgent.state === 'waiting'))
  const title =
    activeAgent?.taskTitle ||
    activeAgent?.title ||
    activeAgent?.lastAsked ||
    activeAgent?.prompt ||
    activeAgent?.conversationName ||
    ps.comment ||
    activeAgent?.displayName ||
    ps.displayName ||
    ps.title ||
    null
  const lastActivityAt = parseTimestampMs(
    activeAgent?.updatedAt ?? activeAgent?.stateStartedAt ?? activeAgent?.lastActivityAt ?? ps.lastActivityAt
  )
  return {
    active: psActive || agentActive,
    blocked,
    title: title ? sanitizeActiveTitle(title) : null,
    toolName: activeAgent?.toolName || null,
    agent: activeAgent?.agentType || activeAgent?.agent || null,
    lastActivityAt
  }
}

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

  let totalRawBytes = 0
  let totalTailBytes = 0
  let capturedCount = 0
  for (const h of availableHosts) {
    for (const b of h.rex?.blocks || []) {
      if (typeof b.rawBytes === 'number' && b.rawBytes > 0 && typeof b.tailBytes === 'number') {
        totalRawBytes += b.rawBytes
        totalTailBytes += b.tailBytes
        capturedCount += 1
      }
    }
  }

  const avgLatencyMs = latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null
  const maxLatencyMs = latencies.length > 0 ? Math.max(...latencies) : null
  const restorePct = restoreTotalCount > 0 ? Math.round((restoreTrustedCount / restoreTotalCount) * 100) : null
  const tokenSavingsPct =
    capturedCount > 0 && totalRawBytes > 0
      ? Math.max(0, Math.min(99, Math.round((1 - totalTailBytes / totalRawBytes) * 100)))
      : null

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
