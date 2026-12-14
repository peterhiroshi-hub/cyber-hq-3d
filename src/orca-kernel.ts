import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import type {
  BotChatPreview,
  BotConnectorSummary,
  BotDetailInfo,
  BotItemSummary,
  BotNodeInfo,
  BotRole,
  KnowledgeOrbitSummary,
  ManageItemInput,
  ManageSquadInput,
  McpActionInput,
  McpQueryInput,
  McpServerEntry,
  MemoryActionInput,
  MemoryBotEntry,
  MemoryQueryInput,
  RexActionInput,
  SkillItem,
  SkillsActionInput,
  SkillsQueryInput,
  SquadColor,
  SquadNamedColor,
  TeamSquadConfig,
  WikiActionInput,
  WikiHubSnapshot,
  WikiPageContent,
  WikiQueryInput,
  WikiTreeNode,
  WorkerNodeInfo
} from './protocol.ts'
import type { BlueprintId } from './sculta-blueprints.ts'
import { isValidBlueprintId } from './sculta-blueprints.ts'
import {
  containsUnredactedSecret,
  isSafeWorkingDir,
  isValidBotDir,
  isValidBotName,
  isValidEntityId,
  isValidRexId,
  isValidSkillName,
  isValidSshTarget,
  posixSingleQuote,
  redactEnvMap,
  redactSecrets,
  resolvePathInJail,
  resolveWritePathInJail,
  sanitizeSingleLineInput
} from './security.ts'
import { execFileAsync, resolveBin, unwrapOrcaCliEnvelope } from './telemetry.ts'

export const SQUAD_COLOR_HEX: Record<SquadNamedColor, string> = {
  cyan: '#00f0ff',
  sky: '#38bdf8',
  cobalt: '#3b82f6',
  indigo: '#6366f1',
  violet: '#a77bff',
  magenta: '#ff2a85',
  rose: '#fb7185',
  crimson: '#ef4444',
  orange: '#ff7b00',
  amber: '#ffb800',
  lime: '#a3ff12',
  emerald: '#00ff9d'
}

export const SQUAD_COLOR_ORDER = Object.keys(SQUAD_COLOR_HEX) as SquadNamedColor[]

export const ALLOWED_HOST_PROBES: Record<
  'health-probe' | 'gpu-vram' | 'disk-df' | 'git-status',
  { label: string; cmd: readonly string[] }
> = {
  'health-probe': { label: 'probe-health', cmd: ['uptime'] },
  'gpu-vram': { label: 'probe-gpu', cmd: ['nvidia-smi'] },
  'disk-df': { label: 'probe-disk', cmd: ['df', '-h'] },
  'git-status': { label: 'probe-git', cmd: ['git', 'status', '-sb'] }
}

export function isValidSquadColor(color: unknown): color is SquadColor {
  if (typeof color !== 'string') return false
  const c = color.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return true
  return Object.prototype.hasOwnProperty.call(SQUAD_COLOR_HEX, c.toLowerCase())
}

export function resolveSquadHex(color?: SquadColor | string | null): string {
  if (!color) return '#00f0ff'
  const c = String(color).trim()
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase()
  return (SQUAD_COLOR_HEX as Record<string, string>)[c.toLowerCase()] || '#00f0ff'
}

function matchBotRoleText(text: string): BotRole {
  const s = text.toLowerCase()
  if (/copilot|chief|commander|hq|orchestrator/.test(s)) return 'copilot'
  if (/lead|leader|architect|captain/.test(s)) return 'leader'
  if (/qa|test|verify|audit|review/.test(s)) return 'qa'
  if (/release|deploy|ship|ops/.test(s)) return 'release'
  if (/product|prd|design|growth|\bpm\b/.test(s)) return 'product'
  if (/dev|deliver|build|forge|eng|code/.test(s)) return 'delivery'
  return 'other'
}

export function inferBotRole(name: string, purpose = ''): BotRole {
  const fromName = matchBotRoleText(name)
  if (fromName !== 'other') return fromName
  return matchBotRoleText(purpose)
}

export function defaultBlueprintForRole(role: BotRole, themeMode: 'hybrid' | 'gundam' | 'eva' = 'hybrid'): BlueprintId {
  if (themeMode === 'eva') {
    if (role === 'qa' || role === 'release') return 'eva-unit-00'
    if (role === 'product') return 'orbital-support'
    return 'eva-unit-01'
  }
  if (themeMode === 'gundam') {
    if (role === 'copilot' || role === 'leader') return 'gundam-command'
    if (role === 'product' || role === 'release') return 'orbital-support'
    return 'gundam-assault'
  }
  switch (role) {
    case 'copilot':
      return 'gundam-command'
    case 'leader':
      return 'eva-unit-01'
    case 'delivery':
      return 'gundam-assault'
    case 'qa':
      return 'eva-unit-00'
    case 'product':
    case 'release':
      return 'orbital-support'
    default:
      return 'gundam-command'
  }
}

export interface LocalBotRecord {
  dirName: string
  botId: string
  name: string
  agent: string
  purpose: string
  isGroup: boolean
  members: string[]
  memoryLines: number
  hasSoul: boolean
  skillCount: number
}

export type ExecCommandFn = (file: string, args: readonly string[], timeoutMs?: number) => Promise<{ stdout: string; stderr: string }>

export interface KernelEnvConfig {
  botsDir?: string
  globalSkillsDirs?: string[]
  mcpConfigPaths?: string[]
  execFn?: ExecCommandFn
  orcaBin?: string | null
  rexBin?: string | null
  wikiBin?: string | null
}

const MEMORY_SOFT_CAP = 20

export class OrcaKernelService {
  readonly botsDir: string
  private readonly globalSkillsDirs: string[]
  private readonly mcpConfigPaths: string[]
  private readonly execFn: ExecCommandFn
  private orcaBinOverride?: string | null
  private rexBinOverride?: string | null
  private wikiBinOverride?: string | null

  constructor(cfg: KernelEnvConfig = {}) {
    const home = os.homedir()
    this.botsDir = cfg.botsDir || path.join(home, '.orca', 'bots')
    this.globalSkillsDirs = cfg.globalSkillsDirs || [
      path.join(home, '.agents', 'skills'),
      path.join(home, '.gemini', 'config', 'skills'),
      path.join(home, '.orca', 'skills'),
      path.join(home, '.config', 'orca', 'skills'),
      path.join(home, '.codex', 'skills'),
      path.join(home, '.claude', 'skills')
    ]
    this.mcpConfigPaths = cfg.mcpConfigPaths || [
      path.join(home, '.claude.json'),
      path.join(home, '.claude', 'settings.json'),
      path.join(home, '.codex', 'config.toml')
    ]
    this.execFn =
      cfg.execFn ||
      (async (file, args, timeoutMs = 6000) => execFileAsync(file, args, { timeout: timeoutMs }))
    this.orcaBinOverride = cfg.orcaBin
    this.rexBinOverride = cfg.rexBin
    this.wikiBinOverride = cfg.wikiBin
  }

  private async getOrcaBin(): Promise<string | null> {
    if (this.orcaBinOverride !== undefined) return this.orcaBinOverride
    this.orcaBinOverride = await resolveBin('orca')
    return this.orcaBinOverride
  }

  private async getRexBin(): Promise<string | null> {
    if (this.rexBinOverride !== undefined) return this.rexBinOverride
    this.rexBinOverride = await resolveBin('rex')
    return this.rexBinOverride
  }

  private async getWikiBin(): Promise<string | null> {
    if (this.wikiBinOverride !== undefined) return this.wikiBinOverride
    this.wikiBinOverride = await resolveBin('llm-wiki')
    return this.wikiBinOverride
  }

  async runOrcaJson(args: string[], timeoutMs = 5000): Promise<unknown | null> {
    const bin = await this.getOrcaBin()
    if (!bin) return null
    try {
      const { stdout } = await this.execFn(bin, args, timeoutMs)
      const trimmed = stdout.trim()
      return trimmed ? unwrapOrcaCliEnvelope(JSON.parse(trimmed) as unknown) : null
    } catch {
      return null
    }
  }

  async runOrcaText(args: string[], timeoutMs = 6000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    const bin = await this.getOrcaBin()
    if (!bin) return { ok: false, stdout: '', stderr: 'orca CLI not found' }
    try {
      const { stdout, stderr } = await this.execFn(bin, args, timeoutMs)
      return { ok: true, stdout, stderr: redactSecrets(stderr) }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { ok: false, stdout: '', stderr: redactSecrets(msg) }
    }
  }

  async autoDetectWikiHubId(): Promise<string> {
    let nonRsiHub = ''
    let rsiHub = ''
    try {
      const entries = (await fs.readdir(this.botsDir)).sort()
      for (const dirName of entries) {
        if (!isValidBotDir(dirName)) continue
        try {
          const mp = await resolvePathInJail(this.botsDir, dirName, 'MEMORY.md')
          const content = await fs.readFile(mp, 'utf8')
          for (const line of content.split(/\r?\n/)) {
            const uuidMatch = line.match(/\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i)
            if (!uuidMatch || !uuidMatch[1] || !isValidEntityId(uuidMatch[1])) continue
            const candidate = uuidMatch[1]
            const isRsi = /\brsi\b/i.test(line)
            const hasWiki = /llm[\s-]*wiki/i.test(line) || (/\bwiki\b/i.test(line) && /\bhub\b/i.test(line))
            if (hasWiki && !isRsi) {
              return candidate
            }
            if (/\bhub\b/i.test(line)) {
              if (!isRsi && !nonRsiHub) nonRsiHub = candidate
              else if (isRsi && !rsiHub) rsiHub = candidate
            }
          }
        } catch {
          // skip unreadable MEMORY.md
        }
      }
    } catch {
      // botsDir may not exist
    }
    return nonRsiHub || rsiHub
  }

  async resolveWikiHubId(configuredHubId?: string): Promise<string> {
    const direct = String(configuredHubId || '').trim()
    if (direct && isValidEntityId(direct)) return direct
    const envHub = String(process.env.LLM_WIKI_HUB_ID || '').trim()
    if (envHub && isValidEntityId(envHub)) return envHub
    return this.autoDetectWikiHubId()
  }

  async discoverLocalBotsAndGroups(): Promise<{ bots: LocalBotRecord[]; groups: LocalBotRecord[] }> {
    const bots: LocalBotRecord[] = []
    const groups: LocalBotRecord[] = []
    let entries: string[] = []
    try {
      entries = await fs.readdir(this.botsDir)
    } catch {
      return { bots, groups }
    }

    for (const dirName of entries) {
      if (!isValidBotDir(dirName)) continue
      try {
        const dirPath = await resolvePathInJail(this.botsDir, dirName)
        const st = await fs.stat(dirPath)
        if (!st.isDirectory()) continue

        let botJson: Record<string, unknown> = {}
        try {
          const raw = await fs.readFile(path.join(dirPath, 'bot.json'), 'utf8')
          botJson = JSON.parse(raw) as Record<string, unknown>
        } catch {
          // Allow bot directories without bot.json if SOUL.md exists
        }

        let hasSoul = false
        try {
          await fs.access(path.join(dirPath, 'SOUL.md'))
          hasSoul = true
        } catch {
          // ignore
        }

        let memoryLines = 0
        try {
          const mem = await fs.readFile(path.join(dirPath, 'MEMORY.md'), 'utf8')
          memoryLines = mem ? mem.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 0
        } catch {
          // ignore
        }

        let skillCount = 0
        try {
          const skDirs = await fs.readdir(path.join(dirPath, 'skills'))
          skillCount = skDirs.filter((s) => !s.startsWith('.')).length
        } catch {
          // ignore
        }

        const isGroup = dirName.startsWith('group-') || botJson.kind === 'group'
        const name = String(botJson.name || botJson.displayName || dirName)
        const botId = String(botJson.id || botJson.botId || dirName)
        const agent = String(botJson.agent || botJson.defaultAgent || 'codex')
        const purpose = String(botJson.purpose || botJson.description || '')
        const members =
          isGroup && Array.isArray(botJson.members)
            ? botJson.members.map((m) => String(m)).filter(Boolean)
            : []

        const rec: LocalBotRecord = {
          dirName,
          botId,
          name,
          agent,
          purpose,
          isGroup,
          members,
          memoryLines,
          hasSoul,
          skillCount
        }
        if (isGroup) groups.push(rec)
        else if (hasSoul || Object.keys(botJson).length > 0) bots.push(rec)
      } catch {
        // Skip invalid or escaping directories
      }
    }
    return { bots, groups }
  }

  deriveInitialSquads(
    bots: BotNodeInfo[],
    groups: LocalBotRecord[],
    existingSquads: TeamSquadConfig[] = [],
    themeMode: 'hybrid' | 'gundam' | 'eva' = 'hybrid'
  ): TeamSquadConfig[] {
    if (existingSquads.length > 0) {
      const validBotIds = new Set(bots.map((b) => b.id))
      const assigned = new Set<string>()
      const cleaned = existingSquads.map((sq, idx) => {
        const filteredIds = sq.botIds.filter((id) => {
          if (!validBotIds.has(id) || assigned.has(id)) return false
          assigned.add(id)
          return true
        })
        const colorName = sq.color || SQUAD_COLOR_ORDER[idx % SQUAD_COLOR_ORDER.length]
        return {
          ...sq,
          color: colorName,
          colorHex: resolveSquadHex(colorName),
          blueprintId: isValidBlueprintId(sq.blueprintId) ? sq.blueprintId : 'gundam-command',
          botIds: filteredIds
        }
      })
      const unassigned = bots.filter((b) => !assigned.has(b.id))
      if (unassigned.length > 0) {
        let defaultSquad = cleaned.find((s) => s.id === 'squad-command') || cleaned[0]
        if (!defaultSquad) {
          defaultSquad = {
            id: 'squad-command',
            name: 'Command Wing',
            color: 'cyan',
            colorHex: SQUAD_COLOR_HEX.cyan,
            blueprintId: defaultBlueprintForRole('copilot', themeMode),
            overrideBlueprint: false,
            botIds: []
          }
          cleaned.push(defaultSquad)
        }
        for (const b of unassigned) defaultSquad.botIds.push(b.id)
      }
      return cleaned
    }

    const assigned = new Set<string>()
    const groupSeeds: Array<{
      id: string
      name: string
      blueprintId: BlueprintId
      botIds: string[]
      groupDir: string
      purpose: string | null
      memberCount: number
    }> = []

    const capitalizeFirst = (word: string) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : '')

    for (const g of groups) {
      const groupToken = g.dirName
        .replace(/^group-/i, '')
        .replace(/-(?:xp-)?team$|-squad$/i, '')
        .toLowerCase()

      const matchedBots: BotNodeInfo[] = []
      for (const m of g.members) {
        const hit = bots.find((b) => b.name === m || b.id === m || b.dirName === m)
        if (hit && !assigned.has(hit.id)) {
          matchedBots.push(hit)
          assigned.add(hit.id)
        }
      }

      if (groupToken.length >= 2) {
        for (const b of bots) {
          if (assigned.has(b.id)) continue
          const firstWord = (b.name.trim().split(/[\s-]+/)[0] || '').toLowerCase()
          if (firstWord && (firstWord === groupToken || firstWord.startsWith(groupToken))) {
            matchedBots.push(b)
            assigned.add(b.id)
          }
        }
      }

      // Skip empty 0-member placeholder/test group folders during auto-seeding
      if (matchedBots.length === 0) continue

      const hasFriendlyName =
        Boolean(g.name) &&
        g.name !== g.dirName &&
        !/^group-/i.test(g.name) &&
        !/-team$/i.test(g.name)

      let displayName = g.name
      if (!hasFriendlyName) {
        const rawFirstWords = matchedBots
          .map((b) => b.name.trim().split(/[\s-]+/)[0] || '')
          .filter(Boolean)
        const lowerFirstWords = new Set(rawFirstWords.map((w) => w.toLowerCase()))
        const tokenLabel =
          lowerFirstWords.size === 1 && rawFirstWords[0]
            ? capitalizeFirst(rawFirstWords[0])
            : capitalizeFirst(groupToken)
        displayName = `${tokenLabel} Squad`
      }

      groupSeeds.push({
        id: `sq-${g.dirName}`,
        name: displayName,
        blueprintId: defaultBlueprintForRole(inferBotRole(displayName, g.purpose), themeMode),
        botIds: matchedBots.map((b) => b.id),
        groupDir: g.dirName,
        purpose: g.purpose || null,
        memberCount: matchedBots.length
      })
    }

    // Cluster remaining bots by role (copilot -> Command Wing) and multi-bot prefix (space or hyphen)
    const remaining = bots.filter((b) => !assigned.has(b.id))
    const commandBots: BotNodeInfo[] = []
    const byPrefix = new Map<string, BotNodeInfo[]>()

    for (const b of remaining) {
      if (b.role === 'copilot') {
        commandBots.push(b)
        continue
      }
      const rawFirst = b.name.trim().split(/[\s-]+/)[0] || ''
      const key = rawFirst.toLowerCase()
      if (!key) {
        commandBots.push(b)
        continue
      }
      const list = byPrefix.get(key) || []
      list.push(b)
      byPrefix.set(key, list)
    }

    const prefixSeeds: Array<{
      id: string
      name: string
      blueprintId: BlueprintId
      botIds: string[]
    }> = []

    for (const [key, list] of byPrefix.entries()) {
      if (list.length < 2) {
        commandBots.push(...list)
        continue
      }
      const rawToken = list[0].name.trim().split(/[\s-]+/)[0] || key
      const title = `${capitalizeFirst(rawToken)} Squad`
      prefixSeeds.push({
        id: `sq-${key.replace(/[^a-z0-9_-]/g, '')}`,
        name: title,
        blueprintId: defaultBlueprintForRole(list[0]?.role || 'delivery', themeMode),
        botIds: list.map((b) => b.id)
      })
    }

    const squads: TeamSquadConfig[] = []
    const hasCommandWing = commandBots.length > 0 || (groupSeeds.length === 0 && prefixSeeds.length === 0)
    if (hasCommandWing) {
      squads.push({
        id: 'squad-command',
        name: 'Command Wing',
        color: 'cyan',
        colorHex: SQUAD_COLOR_HEX.cyan,
        blueprintId: defaultBlueprintForRole('copilot', themeMode),
        overrideBlueprint: false,
        botIds: commandBots.map((b) => b.id)
      })
    }

    const colorOffset = hasCommandWing ? 1 : 0
    for (const seed of [...groupSeeds, ...prefixSeeds]) {
      const idx = squads.length === 0 ? 0 : squads.length - (hasCommandWing ? 1 : 0) + colorOffset
      const color = SQUAD_COLOR_ORDER[idx % SQUAD_COLOR_ORDER.length]
      squads.push({
        ...seed,
        color,
        colorHex: SQUAD_COLOR_HEX[color],
        overrideBlueprint: false
      })
    }

    return squads
  }

  applySquadsToBots(bots: BotNodeInfo[], squads: TeamSquadConfig[]): BotNodeInfo[] {
    const squadByBot = new Map<string, TeamSquadConfig>()
    for (const sq of squads) {
      for (const bid of sq.botIds) {
        squadByBot.set(bid, sq)
      }
    }
    return bots.map((b) => {
      const sq = squadByBot.get(b.id)
      if (!sq) return b
      return {
        ...b,
        squadId: sq.id,
        squadName: sq.name,
        blueprintId: sq.overrideBlueprint === true ? sq.blueprintId : b.blueprintId,
        customModelKey: sq.customModelKey || b.customModelKey || null
      }
    })
  }

  async getBotDetail(bot: BotNodeInfo | null, allWorkers: WorkerNodeInfo[]): Promise<BotDetailInfo> {
    if (!bot) {
      return {
        ok: false,
        bot: null,
        soulMd: '',
        soulPath: null,
        memoryMd: '',
        memoryLines: 0,
        memorySoftCap: MEMORY_SOFT_CAP,
        memoryFiles: [],
        chats: [],
        items: [],
        connectors: [],
        skills: [],
        mcpTools: [],
        workers: [],
        error: 'Bot not found'
      }
    }

    let soulMd = ''
    let soulPath: string | null = null
    let memoryMd = ''
    let memoryLines = 0
    const memoryFiles: Array<{ name: string; path: string; preview: string }> = []
    const localSkills: SkillItem[] = []

    if (isValidBotDir(bot.dirName)) {
      try {
        const sp = await resolvePathInJail(this.botsDir, bot.dirName, 'SOUL.md')
        soulMd = redactSecrets(await fs.readFile(sp, 'utf8'))
        soulPath = sp
      } catch {
        // missing SOUL.md
      }
      try {
        const mp = await resolvePathInJail(this.botsDir, bot.dirName, 'MEMORY.md')
        memoryMd = redactSecrets(await fs.readFile(mp, 'utf8'))
        memoryLines = memoryMd ? memoryMd.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 0
      } catch {
        // missing MEMORY.md
      }
      try {
        const memDir = await resolvePathInJail(this.botsDir, bot.dirName, 'memory')
        const files = await fs.readdir(memDir)
        for (const f of files.sort().reverse().slice(0, 12)) {
          if (!f.endsWith('.md')) continue
          const fp = await resolvePathInJail(this.botsDir, bot.dirName, 'memory', f)
          const raw = await fs.readFile(fp, 'utf8')
          memoryFiles.push({
            name: f,
            path: fp,
            preview: redactSecrets(raw).slice(0, 2000)
          })
        }
      } catch {
        // no memory/*.md
      }
      try {
        const skRoot = await resolvePathInJail(this.botsDir, bot.dirName, 'skills')
        const skDirs = await fs.readdir(skRoot)
        for (const s of skDirs) {
          if (!isValidSkillName(s)) continue
          try {
            const skPath = await resolvePathInJail(this.botsDir, bot.dirName, 'skills', s, 'SKILL.md')
            const content = redactSecrets(await fs.readFile(skPath, 'utf8'))
            localSkills.push({
              name: s,
              source: 'bot-local',
              botDir: bot.dirName,
              botName: bot.name,
              provider: 'bot',
              description: extractSkillDescription(content),
              filePath: skPath,
              content
            })
          } catch {
            // skip
          }
        }
      } catch {
        // no skills/
      }
    }

    const [chatsRaw, itemsRaw, connRaw, toolsRaw] = await Promise.all([
      isValidBotName(bot.name) ? this.runOrcaJson(['bot', 'chats', '--bot', bot.name.trim(), '--json']) : null,
      isValidBotName(bot.name) ? this.runOrcaJson(['bot', 'item', 'list', '--bot', bot.name.trim(), '--json']) : null,
      isValidBotName(bot.name) ? this.runOrcaJson(['bot', 'connectors', '--bot', bot.name.trim(), '--json']) : null,
      isValidBotName(bot.name) ? this.runOrcaJson(['bot', 'tools', '--bot', bot.name.trim(), '--json']) : null
    ])

    const chats: BotChatPreview[] = Array.isArray((chatsRaw as { chats?: unknown })?.chats)
      ? ((chatsRaw as { chats: Array<Record<string, unknown>> }).chats).map((c) => ({
          id: String(c.id || ''),
          title: String(c.title || 'Chat'),
          lastActivityAt: typeof c.lastActivityAt === 'number' ? c.lastActivityAt : null,
          lastAsked: typeof c.lastAsked === 'string' ? redactSecrets(c.lastAsked) : null,
          lastSaid: typeof c.lastSaid === 'string' ? redactSecrets(c.lastSaid) : null,
          home: Boolean(c.home)
        }))
      : []

    const items: BotItemSummary[] = Array.isArray((itemsRaw as { items?: unknown })?.items)
      ? ((itemsRaw as { items: Array<Record<string, unknown>> }).items).map((it) => ({
          number: Number(it.number || 0),
          title: redactSecrets(String(it.title || 'Item')),
          status: String(it.status || 'open'),
          doneMeans: typeof it.doneMeans === 'string' ? redactSecrets(it.doneMeans) : null,
          updatedAt: typeof it.updatedAt === 'string' ? it.updatedAt : null
        }))
      : []

    const connectors: BotConnectorSummary[] = Array.isArray((connRaw as { connectors?: unknown })?.connectors)
      ? ((connRaw as { connectors: Array<Record<string, unknown>> }).connectors).map((c) => ({
          service: redactSecrets(String(c.service || '')),
          tool: redactSecrets(String(c.tool || '')),
          account: typeof c.account === 'string' ? redactSecrets(c.account) : null,
          signedIn: Boolean(c.signedIn)
        }))
      : []

    const mcpTools = parseBotToolsPayload(toolsRaw, bot.name)
    const workers = allWorkers.filter((w) => w.bot === bot.name)

    return {
      ok: true,
      bot,
      soulMd,
      soulPath,
      memoryMd,
      memoryLines,
      memorySoftCap: MEMORY_SOFT_CAP,
      memoryFiles,
      chats,
      items,
      connectors,
      skills: localSkills,
      mcpTools,
      workers
    }
  }

  async updateBotSoul(botDir: string, content: string): Promise<{ ok: boolean; backupPath?: string; error?: string }> {
    if (!isValidBotDir(botDir)) {
      return { ok: false, error: 'Invalid bot directory identifier' }
    }
    if (typeof content !== 'string' || !content.trim()) {
      return { ok: false, error: 'SOUL.md content cannot be empty' }
    }
    if (containsUnredactedSecret(content)) {
      return { ok: false, error: 'Rejected: content contains an unredacted secret or token pattern' }
    }
    try {
      const targetPath = await resolveWritePathInJail(this.botsDir, botDir, 'SOUL.md')
      let backupPath: string | undefined
      try {
        const existing = await fs.readFile(targetPath, 'utf8')
        backupPath = await resolveWritePathInJail(this.botsDir, botDir, 'SOUL.md.bak')
        const bakTmp = await resolveWritePathInJail(
          this.botsDir,
          botDir,
          `.SOUL.md.bak.tmp.${crypto.randomBytes(6).toString('hex')}`
        )
        await fs.writeFile(bakTmp, existing, 'utf8')
        await fs.rename(bakTmp, backupPath)
      } catch (bakErr: unknown) {
        if ((bakErr as { message?: string })?.message?.includes('symlink')) {
          throw bakErr
        }
        // No previous SOUL.md to back up
      }
      const tmpPath = await resolveWritePathInJail(
        this.botsDir,
        botDir,
        `.SOUL.md.tmp.${crypto.randomBytes(6).toString('hex')}`
      )
      await fs.writeFile(tmpPath, content, 'utf8')
      await fs.rename(tmpPath, targetPath)
      return { ok: true, backupPath }
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  async sendBotMessage(params: {
    botNames: string[]
    type: 'handoff' | 'question'
    subject: string
    body: string
  }): Promise<{ ok: boolean; receipts: Array<{ bot: string; ok: boolean; detail: string }> }> {
    const subject = sanitizeSingleLineInput(params.subject, 160)
    const body = redactSecrets(String(params.body || '').trim()).slice(0, 4000)
    if (!subject || !body) {
      return { ok: false, receipts: [{ bot: '', ok: false, detail: 'Subject and body are required' }] }
    }
    if (containsUnredactedSecret(params.body || '')) {
      return { ok: false, receipts: [{ bot: '', ok: false, detail: 'Message rejected: contains unredacted secret' }] }
    }
    const kind = params.type === 'question' ? 'question' : 'handoff'
    const receipts: Array<{ bot: string; ok: boolean; detail: string }> = []
    for (const botName of params.botNames) {
      if (!isValidBotName(botName)) {
        receipts.push({ bot: botName, ok: false, detail: 'Invalid bot name' })
        continue
      }
      const cleanBot = botName.trim()
      const res = await this.runOrcaText([
        'orchestration',
        'send',
        '--to',
        `bot:${cleanBot}`,
        '--type',
        kind,
        `--subject=${subject}`,
        `--body=${body}`
      ])
      receipts.push({
        bot: cleanBot,
        ok: res.ok,
        detail: res.ok ? redactSecrets(res.stdout.trim()) || 'Sent' : redactSecrets(res.stderr) || 'Failed'
      })
    }
    return { ok: receipts.some((r) => r.ok), receipts }
  }

  async proposeNewBot(params: {
    name: string
    purpose: string
    agent?: string
    template?: string
  }): Promise<{ ok: boolean; detail: string }> {
    const name = sanitizeSingleLineInput(params.name, 64)
    const purpose = sanitizeSingleLineInput(params.purpose, 240)
    if (!name || !isValidBotName(name)) {
      return { ok: false, detail: 'Invalid bot name' }
    }
    if (!purpose) {
      return { ok: false, detail: 'Purpose is required' }
    }
    if (params.agent !== undefined && params.agent !== '' && !isValidEntityId(params.agent)) {
      return { ok: false, detail: 'Invalid agent identifier' }
    }
    if (params.template !== undefined && params.template !== '' && !isValidEntityId(params.template)) {
      return { ok: false, detail: 'Invalid template identifier' }
    }
    const args = ['bot', 'create', '--offer', `--name=${name}`, `--purpose=${purpose}`]
    if (params.agent && params.agent.trim()) {
      args.push(`--agent=${params.agent.trim()}`)
    }
    if (params.template && params.template.trim()) {
      args.push(`--template=${params.template.trim()}`)
    }
    const res = await this.runOrcaText(args)
    return {
      ok: res.ok,
      detail: res.ok ? redactSecrets(res.stdout.trim()) || `Proposed bot ${name}` : redactSecrets(res.stderr) || 'Failed to propose bot'
    }
  }

  async openBotChat(botName: string, chatId?: string): Promise<{ opened: boolean; detail: string }> {
    if (!isValidBotName(botName)) return { opened: false, detail: 'Invalid bot name' }
    if (chatId !== undefined && chatId !== '' && !isValidEntityId(chatId)) {
      return { opened: false, detail: 'Invalid chatId' }
    }
    const args = ['bot', 'chats', 'open', '--bot', botName.trim(), '--focus']
    if (chatId && chatId.trim()) args.push('--chat', chatId.trim())
    const res = await this.runOrcaText(args)
    return { opened: res.ok, detail: res.ok ? 'Opened Bot chat in Orca' : redactSecrets(res.stderr) || 'Failed to open chat' }
  }

  async manageItem(input: ManageItemInput): Promise<{ ok: boolean; detail: string }> {
    if (input.botName !== undefined && input.botName !== '' && !isValidBotName(input.botName)) {
      return { ok: false, detail: 'Invalid botName' }
    }
    const args = ['bot', 'item']
    const botName = input.botName?.trim() || ''
    switch (input.action) {
      case 'add': {
        const title = sanitizeSingleLineInput(input.title, 180)
        if (!title) return { ok: false, detail: 'Item title required' }
        args.push('add', `--title=${title}`)
        if (botName) args.push('--for', `bot:${botName}`)
        if (input.description) args.push(`--description=${sanitizeSingleLineInput(input.description, 1000)}`)
        if (input.doneMeans) args.push(`--done-means=${sanitizeSingleLineInput(input.doneMeans, 300)}`)
        break
      }
      case 'comment': {
        if (!Number.isInteger(input.number) || input.number <= 0) return { ok: false, detail: 'Invalid item number' }
        const comment = sanitizeSingleLineInput(input.comment, 1000)
        if (!comment) return { ok: false, detail: 'Comment required' }
        args.push('comment', '--id', String(input.number), `--text=${comment}`)
        break
      }
      case 'set': {
        if (!Number.isInteger(input.number) || input.number <= 0) return { ok: false, detail: 'Invalid item number' }
        if (input.status !== undefined && input.status !== '' && !isValidEntityId(input.status)) {
          return { ok: false, detail: 'Invalid status' }
        }
        args.push('set', '--id', String(input.number))
        if (input.status && input.status.trim()) args.push('--status', input.status.trim())
        if (input.title) args.push(`--title=${sanitizeSingleLineInput(input.title, 180)}`)
        if (input.doneMeans) args.push(`--done-means=${sanitizeSingleLineInput(input.doneMeans, 300)}`)
        break
      }
      case 'done': {
        if (!Number.isInteger(input.number) || input.number <= 0) return { ok: false, detail: 'Invalid item number' }
        args.push('done', '--id', String(input.number))
        if (input.note) args.push(`--note=${sanitizeSingleLineInput(input.note, 500)}`)
        break
      }
      default:
        return { ok: false, detail: 'Unknown item action' }
    }
    const res = await this.runOrcaText(args)
    return {
      ok: res.ok,
      detail: res.ok ? redactSecrets(res.stdout.trim()) || 'Item updated' : redactSecrets(res.stderr) || 'Item action failed'
    }
  }

  async inspectWorker(dispatchId?: string): Promise<{ ok: boolean; raw: unknown; detail: string }> {
    if (!dispatchId || !isValidEntityId(dispatchId)) {
      return { ok: false, raw: null, detail: 'Invalid dispatchId' }
    }
    const raw = await this.runOrcaJson(['orchestration', 'worker-show', '--dispatch', dispatchId.trim(), '--json'])
    if (!raw) return { ok: false, raw: null, detail: 'Worker inspection unavailable' }
    return { ok: true, raw, detail: 'Inspected worker' }
  }

  async stopWorker(dispatchId: string, confirm: boolean): Promise<{ ok: boolean; detail: string }> {
    if (confirm !== true) {
      return { ok: false, detail: 'Explicit confirmation required before stopping worker' }
    }
    if (!isValidEntityId(dispatchId)) {
      return { ok: false, detail: 'Invalid dispatchId' }
    }
    const res = await this.runOrcaText(['orchestration', 'worker-stop', '--dispatch', dispatchId.trim()])
    return {
      ok: res.ok,
      detail: res.ok ? redactSecrets(res.stdout.trim()) || 'Worker stopped' : redactSecrets(res.stderr) || 'Failed to stop worker'
    }
  }

  applySquadMutation(squads: TeamSquadConfig[], input: ManageSquadInput, themeMode: 'hybrid' | 'gundam' | 'eva'): {
    ok: boolean
    squads: TeamSquadConfig[]
    detail: string
  } {
    const next = squads.map((s) => ({ ...s, botIds: [...s.botIds] }))
    switch (input.action) {
      case 'create': {
        const name = sanitizeSingleLineInput(input.name, 48)
        if (!name) return { ok: false, squads, detail: 'Squad name required' }
        const id = `sq-${Date.now().toString(36)}`
        if (input.color !== undefined && !isValidSquadColor(input.color)) {
          return { ok: false, squads, detail: 'Invalid Squad color' }
        }
        const color = input.color || SQUAD_COLOR_ORDER[next.length % SQUAD_COLOR_ORDER.length]
        const blueprintId = input.blueprintId && isValidBlueprintId(input.blueprintId)
          ? input.blueprintId
          : defaultBlueprintForRole('delivery', themeMode)
        const botIds = Array.isArray(input.botIds)
          ? input.botIds.filter((b) => isValidEntityId(b) || isValidBotName(b))
          : []
        for (const sq of next) {
          sq.botIds = sq.botIds.filter((idVal) => !botIds.includes(idVal))
        }
        next.push({
          id,
          name,
          color,
          colorHex: resolveSquadHex(color),
          blueprintId,
          overrideBlueprint: false,
          botIds
        })
        return { ok: true, squads: next, detail: `Created Squad ${name}` }
      }
      case 'rename': {
        const sq = next.find((s) => s.id === input.squadId)
        const name = sanitizeSingleLineInput(input.name, 48)
        if (!sq || !name) return { ok: false, squads, detail: 'Squad or name invalid' }
        sq.name = name
        return { ok: true, squads: next, detail: `Renamed Squad to ${name}` }
      }
      case 'setColor': {
        const sq = next.find((s) => s.id === input.squadId)
        if (!sq) return { ok: false, squads, detail: 'Squad not found' }
        if (!isValidSquadColor(input.color)) return { ok: false, squads, detail: 'Invalid Squad color' }
        sq.color = input.color
        sq.colorHex = resolveSquadHex(input.color)
        return { ok: true, squads: next, detail: `Updated Squad color to ${sq.colorHex}` }
      }
      case 'setBlueprint': {
        const sq = next.find((s) => s.id === input.squadId)
        if (!sq || !isValidBlueprintId(input.blueprintId)) {
          return { ok: false, squads, detail: 'Invalid Squad or blueprint' }
        }
        sq.blueprintId = input.blueprintId
        sq.overrideBlueprint = true
        sq.customModelKey = input.customModelKey || null
        return { ok: true, squads: next, detail: `Assigned ${input.blueprintId} to ${sq.name}` }
      }
      case 'assignBot': {
        const sq = next.find((s) => s.id === input.squadId)
        if (!sq || (!isValidEntityId(input.botId) && !isValidBotName(input.botId))) {
          return { ok: false, squads, detail: 'Invalid Squad or Bot' }
        }
        for (const s of next) s.botIds = s.botIds.filter((b) => b !== input.botId)
        sq.botIds.push(input.botId)
        return { ok: true, squads: next, detail: `Assigned ${input.botId} to ${sq.name}` }
      }
      case 'ejectBot': {
        const sq = next.find((s) => s.id === input.squadId)
        if (!sq) return { ok: false, squads, detail: 'Squad not found' }
        sq.botIds = sq.botIds.filter((b) => b !== input.botId)
        return { ok: true, squads: next, detail: `Ejected ${input.botId} from ${sq.name}` }
      }
      case 'disband': {
        if (next.length <= 1) return { ok: false, squads, detail: 'Cannot disband the last Squad' }
        const idx = next.findIndex((s) => s.id === input.squadId)
        if (idx < 0) return { ok: false, squads, detail: 'Squad not found' }
        const removed = next.splice(idx, 1)[0]
        next[0].botIds.push(...removed.botIds)
        return { ok: true, squads: next, detail: `Disbanded ${removed.name}` }
      }
    }
  }

  async handleRexAction(
    input: RexActionInput,
    sshTargets: Record<string, string>
  ): Promise<{ ok: boolean; detail: string; data?: unknown }> {
    const rexBin = await this.getRexBin()
    if (!rexBin && input.action !== 'commanderIntent') {
      return { ok: false, detail: 'Rex CLI not found on host' }
    }
    const host = input.host && input.host !== 'local' ? input.host : 'local'
    const sshTarget = host !== 'local' ? sshTargets[host] || sshTargets[host.toLowerCase()] || '' : ''
    const runRex = async (args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> => {
      if (!rexBin && !sshTarget) return { ok: false, stdout: '', stderr: 'Rex CLI not found' }
      if (host === 'local') {
        if (!rexBin) return { ok: false, stdout: '', stderr: 'Rex CLI not found' }
        try {
          const { stdout, stderr } = await this.execFn(rexBin, ['--autostart=false', '--timeout', '3s', ...args], 4000)
          return { ok: true, stdout, stderr: redactSecrets(stderr) }
        } catch (err: unknown) {
          return { ok: false, stdout: '', stderr: redactSecrets(err instanceof Error ? err.message : String(err)) }
        }
      }
      if (rexBin && isValidRexId(host)) {
        try {
          const { stdout, stderr } = await this.execFn(rexBin, ['--autostart=false', '--timeout', '3s', '-S', host, ...args], 4000)
          return { ok: true, stdout, stderr: redactSecrets(stderr) }
        } catch {
          // fallback to SSH if configured
        }
      }
      if (sshTarget && isValidSshTarget(sshTarget)) {
        const remote = ['rex', '--autostart=false', '--timeout', '3s', ...args].map(posixSingleQuote).join(' ')
        try {
          const { stdout, stderr } = await this.execFn(
            'ssh',
            ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=3', '--', sshTarget, remote],
            5000
          )
          return { ok: true, stdout, stderr: redactSecrets(stderr) }
        } catch (err: unknown) {
          return { ok: false, stdout: '', stderr: redactSecrets(err instanceof Error ? err.message : String(err)) }
        }
      }
      return { ok: false, stdout: '', stderr: `No Rex transport for host ${host}` }
    }

    switch (input.action) {
      case 'launchTerm': {
        const args = ['session', 'new', '--json']
        if (input.cwd !== undefined && input.cwd !== '') {
          if (!isSafeWorkingDir(input.cwd)) {
            return { ok: false, detail: 'Invalid working directory' }
          }
          args.push('--cwd', input.cwd.trim())
        }
        if (input.sessionLabel !== undefined && input.sessionLabel !== '') {
          const cleanLabel = sanitizeSingleLineInput(input.sessionLabel, 48)
          if (!cleanLabel || cleanLabel.startsWith('-') || !isValidRexId(cleanLabel)) {
            return { ok: false, detail: 'Invalid sessionLabel' }
          }
          args.push(cleanLabel)
        }
        const res = await runRex(args)
        return { ok: res.ok, detail: res.ok ? 'Launched Rex terminal session' : res.stderr, data: res.stdout }
      }
      case 'openSession': {
        if (input.blockId !== undefined && input.blockId !== '' && !isValidRexId(input.blockId)) {
          return { ok: false, detail: 'Invalid blockId' }
        }
        if (input.sessionId !== undefined && input.sessionId !== '' && !isValidRexId(input.sessionId)) {
          return { ok: false, detail: 'Invalid sessionId' }
        }
        if (!input.sessionId && !input.blockId) {
          return { ok: false, detail: 'sessionId or blockId required' }
        }
        const clientsRes = await runRex(['client', 'ls', '--json'])
        if (clientsRes.ok) {
          try {
            const parsed = JSON.parse(clientsRes.stdout.trim()) as {
              clients?: Array<{ client_id?: string; info?: { kind?: string }; connection_state?: string }>
            }
            const gui = (parsed.clients || []).find(
              (c) => c?.info?.kind === 'app' && c.connection_state !== 'lost' && isValidRexId(c.client_id)
            )
            if (gui?.client_id && input.sessionId) {
              const selRes = await runRex(['-C', gui.client_id.trim(), 'do', 'session.select', `session_id=${input.sessionId.trim()}`])
              if (selRes.ok) {
                if (os.platform() === 'darwin') {
                  await this.execFn('open', ['-b', 'com.superlogical.rex'], 2500).catch(() => null)
                }
                return { ok: true, detail: `Selected Rex session ${input.sessionId.trim()}` }
              }
            }
          } catch {
            // fallback to focus
          }
        }
        if (input.blockId) {
          const res = await runRex(['block', 'focus', input.blockId.trim()])
          return { ok: res.ok, detail: res.ok ? `Focused Rex block ${input.blockId.trim()}` : res.stderr }
        }
        return { ok: false, detail: 'No active Rex GUI client to attach session' }
      }
      case 'commanderIntent': {
        if (input.targetType === 'bot' || (input.targetType === 'auto' && input.botName)) {
          const botName = input.botName || ''
          const intent = sanitizeSingleLineInput(input.intent, 500)
          if (!botName || !isValidBotName(botName) || !intent) {
            return { ok: false, detail: 'Valid bot name and intent required' }
          }
          const sent = await this.sendBotMessage({
            botNames: [botName],
            type: 'handoff',
            subject: 'Commander Intent',
            body: intent
          })
          return { ok: sent.ok, detail: sent.receipts[0]?.detail || 'Dispatched' }
        }
        const preset = input.probePreset || 'health-probe'
        const spec = ALLOWED_HOST_PROBES[preset]
        if (!spec) return { ok: false, detail: 'Invalid probe preset' }
        const res = await runRex(['run', `--window=${spec.label}`, '--', ...spec.cmd])
        return { ok: res.ok, detail: res.ok ? redactSecrets(res.stdout).slice(0, 600) : res.stderr }
      }
      case 'sendDecision': {
        if (!isValidRexId(input.blockId)) return { ok: false, detail: 'Invalid Rex blockId' }
        let text: string
        if (input.decision === 'approve') {
          text = 'y\n'
        } else if (input.decision === 'deny') {
          text = 'n\n'
        } else if (input.decision === 'custom') {
          const clean = sanitizeSingleLineInput(input.text, 200)
          if (!clean) return { ok: false, detail: 'Custom decision text required' }
          if (containsUnredactedSecret(clean)) return { ok: false, detail: 'Rejected: decision contains secret' }
          text = `${clean}\n`
        } else {
          return { ok: false, detail: 'Invalid decision' }
        }
        const res = await runRex(['send', '-b', input.blockId.trim(), '--', text])
        return { ok: res.ok, detail: res.ok ? `Sent ${input.decision} to ${input.blockId}` : res.stderr }
      }
    }
  }

  // ---- Knowledge Orbit: LLM Wiki ----
  async queryWiki(input: WikiQueryInput, defaultHubId: string): Promise<unknown> {
    const resolvedDefault = await this.resolveWikiHubId(defaultHubId)
    const wikiBin = await this.getWikiBin()
    if (!wikiBin) {
      return { available: false, hubId: resolvedDefault, nodes: [], reason: 'llm-wiki CLI not installed' }
    }
    try {
      if (input.action === 'tree') {
        const rawHub = input.hubId !== undefined && input.hubId !== '' ? input.hubId.trim() : resolvedDefault
        if (!rawHub) {
          return {
            available: false,
            hubId: '',
            nodes: [],
            reason: 'Configure llmWikiHubId in plugin settings or enter a Hub UUID'
          } satisfies WikiHubSnapshot
        }
        if (!isValidEntityId(rawHub)) {
          return { available: false, hubId: '', nodes: [], reason: 'Invalid Hub UUID' } satisfies WikiHubSnapshot
        }
        const { stdout } = await this.execFn(wikiBin, ['tree', '--json', '--', rawHub], 6000)
        const parsed = JSON.parse(stdout) as {
          ok?: boolean
          error?: string
          reason?: string
          children?: WikiTreeNode[]
          nodes?: WikiTreeNode[]
          tree?: WikiTreeNode[]
        }
        if (parsed && !Array.isArray(parsed) && (parsed.ok === false || parsed.error)) {
          return {
            available: false,
            hubId: rawHub,
            nodes: [],
            reason: redactSecrets(String(parsed.error || parsed.reason || 'llm-wiki tree unavailable'))
          } satisfies WikiHubSnapshot
        }
        const nodes = parsed.nodes || parsed.children || parsed.tree || (Array.isArray(parsed) ? (parsed as WikiTreeNode[]) : [])
        return { available: true, hubId: rawHub, nodes } satisfies WikiHubSnapshot
      }
      if (input.action === 'read') {
        if (!isValidEntityId(input.pageId)) {
          return { available: false, pageId: '', title: '', markdown: '', reason: 'Invalid pageId' } satisfies WikiPageContent
        }
        const { stdout } = await this.execFn(wikiBin, ['read', '--', input.pageId.trim()], 6000)
        const lines = stdout.split(/\r?\n/)
        const titleLine = lines.find((l) => l.startsWith('# '))
        return {
          available: true,
          pageId: input.pageId,
          title: redactSecrets(titleLine ? titleLine.slice(2).trim() : input.pageId),
          markdown: redactSecrets(stdout)
        } satisfies WikiPageContent
      }
      if (input.action === 'search') {
        const q = sanitizeSingleLineInput(input.query, 120)
        if (!q) return { available: true, results: [] }
        const { stdout } = await this.execFn(wikiBin, ['search', '--json', '--', q], 6000)
        const parsed = JSON.parse(stdout) as { results?: Array<{ id: string; title: string; snippet?: string }> }
        const results = (Array.isArray(parsed) ? parsed : parsed.results || []).map((r) => ({
          id: String(r.id || ''),
          title: redactSecrets(String(r.title || '')),
          snippet: r.snippet ? redactSecrets(String(r.snippet)) : undefined
        }))
        return { available: true, results }
      }
    } catch (err: unknown) {
      const errObj = err as { message?: string; stderr?: string }
      const msg = errObj?.message || String(err)
      const stderr = typeof errObj?.stderr === 'string' && errObj.stderr.trim() && !msg.includes(errObj.stderr.trim())
        ? `${msg}: ${errObj.stderr.trim()}`
        : msg
      const hubForErr = input.action === 'tree' && input.hubId ? input.hubId.trim() : resolvedDefault
      return {
        available: false,
        hubId: hubForErr,
        nodes: [],
        reason: redactSecrets(stderr)
      }
    }
    return { available: false, hubId: resolvedDefault, nodes: [], reason: 'Unsupported query' }
  }

  async actWiki(input: WikiActionInput): Promise<{ ok: boolean; output: string; error?: string }> {
    const wikiBin = await this.getWikiBin()
    if (!wikiBin) return { ok: false, output: '', error: 'llm-wiki CLI not installed' }
    if (!isValidEntityId(input.spaceId)) return { ok: false, output: '', error: 'Invalid spaceId' }
    try {
      if (input.action === 'lint') {
        const { stdout } = await this.execFn(wikiBin, ['lint', '--json', '--', input.spaceId.trim()], 8000)
        return { ok: true, output: redactSecrets(stdout) }
      }
      if (input.action === 'log') {
        const entry = sanitizeSingleLineInput(input.entry, 400)
        if (!entry) return { ok: false, output: '', error: 'Log entry required' }
        if (containsUnredactedSecret(entry)) return { ok: false, output: '', error: 'Secret rejected' }
        const { stdout } = await this.execFn(
          wikiBin,
          ['log', '--op', 'ingest', `--title=${entry}`, '--', input.spaceId.trim()],
          6000
        )
        return { ok: true, output: redactSecrets(stdout.trim()) || 'Log appended' }
      }
      if (input.action === 'upsert') {
        const title = sanitizeSingleLineInput(input.title, 160)
        if (!title || !input.markdown.trim()) return { ok: false, output: '', error: 'Title and markdown required' }
        if (containsUnredactedSecret(input.markdown)) return { ok: false, output: '', error: 'Secret rejected' }
        const tmpFile = path.join(os.tmpdir(), `hq3d-wiki-${crypto.randomUUID()}.md`)
        await fs.writeFile(tmpFile, input.markdown, 'utf8')
        try {
          const { stdout } = await this.execFn(
            wikiBin,
            ['upsert', `--parent=${input.spaceId.trim()}`, `--title=${title}`, `--file=${tmpFile}`],
            8000
          )
          return { ok: true, output: redactSecrets(stdout.trim()) || 'Wiki page upserted' }
        } finally {
          await fs.unlink(tmpFile).catch(() => undefined)
        }
      }
    } catch (err: unknown) {
      return { ok: false, output: '', error: redactSecrets(err instanceof Error ? err.message : String(err)) }
    }
    return { ok: false, output: '', error: 'Unsupported action' }
  }

  // ---- Knowledge Orbit: Memory Vault ----
  async listMemories(): Promise<MemoryBotEntry[]> {
    const { bots } = await this.discoverLocalBotsAndGroups()
    const entries: MemoryBotEntry[] = []
    for (const b of bots) {
      if (!isValidBotDir(b.dirName)) continue
      let memoryMd = ''
      try {
        const mp = await resolvePathInJail(this.botsDir, b.dirName, 'MEMORY.md')
        memoryMd = redactSecrets(await fs.readFile(mp, 'utf8'))
      } catch {
        // empty MEMORY.md
      }
      const lineCount = memoryMd ? memoryMd.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 0
      const dailyNotes: Array<{ name: string; content: string; mtimeMs: number }> = []
      try {
        const memDir = await resolvePathInJail(this.botsDir, b.dirName, 'memory')
        const files = await fs.readdir(memDir)
        for (const f of files.sort().reverse().slice(0, 8)) {
          if (!f.endsWith('.md')) continue
          const fp = await resolvePathInJail(this.botsDir, b.dirName, 'memory', f)
          const st = await fs.stat(fp)
          const raw = await fs.readFile(fp, 'utf8')
          dailyNotes.push({ name: f, content: redactSecrets(raw).slice(0, 3000), mtimeMs: st.mtimeMs })
        }
      } catch {
        // ignore
      }
      entries.push({
        botId: b.botId,
        botDir: b.dirName,
        botName: b.name,
        memoryMd,
        lineCount,
        softCap: MEMORY_SOFT_CAP,
        overBudget: lineCount > MEMORY_SOFT_CAP,
        dailyNotes
      })
    }
    return entries
  }

  async queryMemory(input: MemoryQueryInput): Promise<{
    bots: MemoryBotEntry[]
    matches?: Array<{ botName: string; botDir: string; file: string; line: string }>
  }> {
    const bots = await this.listMemories()
    if (input.action === 'list') return { bots }
    const q = sanitizeSingleLineInput(input.query, 120).toLowerCase()
    if (!q) return { bots, matches: [] }
    const matches: Array<{ botName: string; botDir: string; file: string; line: string }> = []
    for (const b of bots) {
      for (const line of b.memoryMd.split(/\r?\n/)) {
        if (line.toLowerCase().includes(q)) {
          matches.push({ botName: b.botName, botDir: b.botDir, file: 'MEMORY.md', line })
        }
      }
      for (const n of b.dailyNotes) {
        for (const line of n.content.split(/\r?\n/)) {
          if (line.toLowerCase().includes(q)) {
            matches.push({ botName: b.botName, botDir: b.botDir, file: `memory/${n.name}`, line })
          }
        }
      }
    }
    return { bots, matches: matches.slice(0, 100) }
  }

  async actMemory(input: MemoryActionInput): Promise<{ ok: boolean; detail: string }> {
    if (!isValidBotDir(input.botDir)) {
      return { ok: false, detail: 'Invalid botDir' }
    }
    const fact = sanitizeSingleLineInput(input.fact, 320)
    if (!fact) return { ok: false, detail: 'Fact cannot be empty' }
    if (containsUnredactedSecret(fact)) {
      return { ok: false, detail: 'Rejected: fact contains an unredacted secret' }
    }

    if (input.action === 'append') {
      try {
        const mp = await resolveWritePathInJail(this.botsDir, input.botDir, 'MEMORY.md')
        let existing = ''
        try {
          existing = await fs.readFile(mp, 'utf8')
        } catch {
          // new MEMORY.md
        }
        const dateStr = new Date().toISOString().slice(0, 10)
        const line = fact.startsWith('-') ? fact : `- ${dateStr}: ${fact}`
        const updated = existing ? `${existing.replace(/\s+$/, '')}\n${line}\n` : `# Memory\n\n${line}\n`
        const tmpPath = await resolveWritePathInJail(
          this.botsDir,
          input.botDir,
          `.MEMORY.md.tmp.${crypto.randomBytes(6).toString('hex')}`
        )
        await fs.writeFile(tmpPath, updated, 'utf8')
        await fs.rename(tmpPath, mp)
        return { ok: true, detail: `Appended dated fact to ${input.botDir}/MEMORY.md` }
      } catch (err: unknown) {
        return { ok: false, detail: err instanceof Error ? err.message : String(err) }
      }
    }

    // forget: exact normalized line removal with atomic .bak, or `orca bot memory forget --fact=... --bot=...`
    try {
      const mp = await resolveWritePathInJail(this.botsDir, input.botDir, 'MEMORY.md')
      const existing = await fs.readFile(mp, 'utf8')
      const lines = existing.split(/\r?\n/)
      const normBullet = (s: string) => s.trim().replace(/^-+\s*/, '').trim()
      const targetNorm = normBullet(fact)
      const filtered = lines.filter((l) => {
        const lt = l.trim()
        if (!lt) return true
        if (lt === fact.trim()) return false
        const stripped = normBullet(lt)
        if (stripped === targetNorm) return false
        const withoutDate = stripped.replace(/^\d{4}-\d{2}-\d{2}:\s*/, '').trim()
        if (withoutDate === targetNorm) return false
        return true
      })
      if (filtered.length === lines.length) {
        let botName = input.botDir
        try {
          const bjPath = await resolvePathInJail(this.botsDir, input.botDir, 'bot.json')
          const bj = JSON.parse(await fs.readFile(bjPath, 'utf8')) as { name?: string }
          if (bj?.name && isValidBotName(bj.name)) botName = bj.name
        } catch {
          // fallback to botDir
        }
        const forgetArgs = ['bot', 'memory', 'forget', `--fact=${fact}`]
        if (isValidBotName(botName)) forgetArgs.push('--bot', botName.trim())
        const cliRes = await this.runOrcaText(forgetArgs)
        return {
          ok: cliRes.ok,
          detail: cliRes.ok ? 'Removed fact via orca bot memory forget' : 'Fact not found in MEMORY.md'
        }
      }
      const bakPath = await resolveWritePathInJail(this.botsDir, input.botDir, 'MEMORY.md.bak')
      const bakTmp = await resolveWritePathInJail(
        this.botsDir,
        input.botDir,
        `.MEMORY.md.bak.tmp.${crypto.randomBytes(6).toString('hex')}`
      )
      await fs.writeFile(bakTmp, existing, 'utf8')
      await fs.rename(bakTmp, bakPath)
      const tmpPath = await resolveWritePathInJail(
        this.botsDir,
        input.botDir,
        `.MEMORY.md.tmp.${crypto.randomBytes(6).toString('hex')}`
      )
      await fs.writeFile(tmpPath, `${filtered.join('\n').replace(/\s+$/, '')}\n`, 'utf8')
      await fs.rename(tmpPath, mp)
      return { ok: true, detail: `Forgot fact from ${input.botDir}/MEMORY.md (backup saved)` }
    } catch (err: unknown) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err) }
    }
  }

  // ---- Knowledge Orbit: Skills Armory ----
  async listSkills(filterBotDir?: string): Promise<SkillItem[]> {
    const items: SkillItem[] = []
    const installedRaw = await this.runOrcaJson(['skills', 'installed', '--json'])
    const installedList = Array.isArray((installedRaw as { skills?: unknown })?.skills)
      ? ((installedRaw as { skills: Array<Record<string, unknown>> }).skills)
      : Array.isArray(installedRaw)
        ? (installedRaw as Array<Record<string, unknown>>)
        : []
    for (const s of installedList) {
      const name = String(s.name || s.selector || '')
      if (!name) continue
      items.push({
        name,
        source: 'orca-installed',
        provider: String(s.provider || 'orca'),
        description: String(s.description || 'Installed Orca skill'),
        filePath: String(s.path || '')
      })
    }

    for (const dir of this.globalSkillsDirs) {
      const source: SkillItem['source'] = dir.includes('.gemini') ? 'gemini-global' : 'agents-global'
      try {
        const entries = await fs.readdir(dir)
        for (const entry of entries) {
          if (!isValidSkillName(entry)) continue
          try {
            const fp = await resolvePathInJail(dir, entry, 'SKILL.md')
            const content = redactSecrets(await fs.readFile(fp, 'utf8'))
            items.push({
              name: entry,
              source,
              provider: source === 'gemini-global' ? 'antigravity' : 'agents',
              description: extractSkillDescription(content),
              filePath: fp
            })
          } catch {
            // skip missing SKILL.md
          }
        }
      } catch {
        // dir doesn't exist
      }
    }

    const { bots } = await this.discoverLocalBotsAndGroups()
    for (const b of bots) {
      if (filterBotDir && b.dirName !== filterBotDir) continue
      if (!isValidBotDir(b.dirName)) continue
      try {
        const skRoot = await resolvePathInJail(this.botsDir, b.dirName, 'skills')
        const skDirs = await fs.readdir(skRoot)
        for (const s of skDirs) {
          if (!isValidSkillName(s)) continue
          try {
            const fp = await resolvePathInJail(this.botsDir, b.dirName, 'skills', s, 'SKILL.md')
            const content = redactSecrets(await fs.readFile(fp, 'utf8'))
            items.push({
              name: s,
              source: 'bot-local',
              botDir: b.dirName,
              botName: b.name,
              provider: 'bot-custom',
              description: extractSkillDescription(content),
              filePath: fp
            })
          } catch {
            // skip
          }
        }
      } catch {
        // no skills folder
      }
    }
    return items
  }

  async readSkillFile(filePath: string): Promise<{ content?: string; error?: string }> {
    const allowedRoots = [this.botsDir, ...this.globalSkillsDirs]
    for (const root of allowedRoots) {
      try {
        const realRoot = await fs.realpath(root)
        const realFile = await fs.realpath(filePath)
        if (realFile.startsWith(realRoot + path.sep) && path.basename(realFile) === 'SKILL.md') {
          const content = redactSecrets(await fs.readFile(realFile, 'utf8'))
          return { content }
        }
      } catch {
        // try next root
      }
    }
    return { error: 'Skill file path is outside allowed skill jails' }
  }

  async actSkill(input: SkillsActionInput): Promise<{ ok: boolean; path?: string; error?: string }> {
    if (!isValidBotDir(input.botDir)) return { ok: false, error: 'Invalid botDir' }
    if (!isValidSkillName(input.skillName)) return { ok: false, error: 'Skill name must be kebab-case [a-z0-9-]' }
    if (!input.markdown.trim()) return { ok: false, error: 'Skill markdown required' }
    if (containsUnredactedSecret(input.markdown)) {
      return { ok: false, error: 'Rejected: skill markdown contains unredacted secret' }
    }
    try {
      await resolveWritePathInJail(this.botsDir, input.botDir)
      await resolveWritePathInJail(this.botsDir, input.botDir, 'skills')
      const jailedSkillDir = await resolveWritePathInJail(this.botsDir, input.botDir, 'skills', input.skillName)
      await fs.mkdir(jailedSkillDir, { recursive: true })
      const target = await resolveWritePathInJail(this.botsDir, input.botDir, 'skills', input.skillName, 'SKILL.md')
      const tmp = await resolveWritePathInJail(
        this.botsDir,
        input.botDir,
        'skills',
        input.skillName,
        `.SKILL.md.tmp.${crypto.randomBytes(6).toString('hex')}`
      )
      await fs.writeFile(tmp, input.markdown, 'utf8')
      await fs.rename(tmp, target)
      return { ok: true, path: target }
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  // ---- Knowledge Orbit: MCP Reactor Grid ----
  async listMcpServers(botName?: string): Promise<McpServerEntry[]> {
    const out: McpServerEntry[] = []
    const globalRaw = await this.runOrcaJson(['mcp', 'list', '--json'])
    const globalServers = Array.isArray((globalRaw as { servers?: unknown })?.servers)
      ? ((globalRaw as { servers: Array<Record<string, unknown>> }).servers)
      : Array.isArray(globalRaw)
        ? (globalRaw as Array<Record<string, unknown>>)
        : []
    for (const s of globalServers) {
      const envRedacted = redactEnvMap(s.env as Record<string, unknown> | undefined)
      out.push({
        name: String(s.name || 'mcp'),
        scope: 'orca-global',
        transport: s.url ? 'http' : 'stdio',
        target: redactSecrets(String(s.url || s.command || '')),
        connected: typeof s.connected === 'boolean' ? s.connected : null,
        envKeys: Object.keys(envRedacted),
        envRedacted
      })
    }

    if (botName && isValidBotName(botName)) {
      const cleanBot = botName.trim()
      const botRaw = await this.runOrcaJson(['bot', 'tools', '--bot', cleanBot, '--json'])
      out.push(...parseBotToolsPayload(botRaw, cleanBot))
    }

    // Sanitized local client MCP files (all env values and headers strictly redacted)
    for (const cfgPath of this.mcpConfigPaths) {
      try {
        const raw = await fs.readFile(cfgPath, 'utf8')
        if (cfgPath.endsWith('.json')) {
          const parsed = JSON.parse(raw) as { mcpServers?: Record<string, Record<string, unknown>> }
          if (parsed.mcpServers && typeof parsed.mcpServers === 'object') {
            for (const [name, srv] of Object.entries(parsed.mcpServers)) {
              const envRedacted = redactEnvMap(srv.env as Record<string, unknown> | undefined)
              const headersRedacted = redactEnvMap(srv.headers as Record<string, unknown> | undefined)
              out.push({
                name,
                scope: 'claude-config',
                transport: srv.url ? 'http' : 'stdio',
                target: redactSecrets(String(srv.url || srv.command || '')),
                connected: null,
                envKeys: [...Object.keys(envRedacted), ...Object.keys(headersRedacted)],
                envRedacted: { ...envRedacted, ...headersRedacted }
              })
            }
          }
        } else if (cfgPath.endsWith('.toml')) {
          const sectionRe = /^\[mcp_servers\.([A-Za-z0-9._-]+)\]/gm
          let m: RegExpExecArray | null
          while ((m = sectionRe.exec(raw)) !== null) {
            out.push({
              name: m[1],
              scope: 'codex-config',
              transport: 'stdio',
              target: 'codex-toml',
              connected: null,
              envKeys: [],
              envRedacted: {}
            })
          }
        }
      } catch {
        // file not present
      }
    }

    return out
  }

  async actMcp(input: McpActionInput): Promise<{ ok: boolean; detail: string }> {
    const name = sanitizeSingleLineInput(input.name, 64)
    if (!name || !isValidEntityId(name)) return { ok: false, detail: 'Invalid MCP tool name' }
    if (input.botName !== undefined && input.botName !== '' && !isValidBotName(input.botName)) {
      return { ok: false, detail: 'Invalid botName' }
    }
    const botArgs = input.botName && input.botName.trim() ? ['--bot', input.botName.trim()] : []
    switch (input.action) {
      case 'add': {
        const target = sanitizeSingleLineInput(input.target, 300)
        if (!target) return { ok: false, detail: 'Target URL or command required' }
        if (containsUnredactedSecret(target)) return { ok: false, detail: 'Rejected: secret in MCP target' }
        const res = await this.runOrcaText(['bot', 'tools', 'add', ...botArgs, `--name=${name}`, '--', target])
        return {
          ok: res.ok,
          detail: res.ok ? `Added MCP ${name}` : redactSecrets(res.stderr) || 'Failed to add MCP'
        }
      }
      case 'rm': {
        const res = await this.runOrcaText(['bot', 'tools', 'rm', ...botArgs, '--', name])
        return {
          ok: res.ok,
          detail: res.ok ? `Removed MCP ${name}` : redactSecrets(res.stderr) || 'Failed to remove MCP'
        }
      }
      case 'connect': {
        const res = await this.runOrcaText(['bot', 'tools', 'connect', ...botArgs, '--', name])
        return {
          ok: res.ok,
          detail: res.ok ? `Connected MCP ${name}` : redactSecrets(res.stderr) || 'Failed to connect MCP'
        }
      }
    }
  }

  async buildKnowledgeOrbitSummary(hubId: string, wikiAvailableOverride?: boolean): Promise<KnowledgeOrbitSummary> {
    const [memories, skills, mcpServers, resolvedHubId] = await Promise.all([
      this.listMemories(),
      this.listSkills(),
      this.listMcpServers(),
      this.resolveWikiHubId(hubId)
    ])
    const wikiBin = await this.getWikiBin()
    const totalLines = memories.reduce((acc, m) => acc + m.lineCount, 0)
    const overBudgetBots = memories.filter((m) => m.overBudget).length
    const noteFilesCount = memories.reduce((acc, m) => acc + m.dailyNotes.length, 0)

    const wikiAvailable = wikiAvailableOverride ?? Boolean(wikiBin && resolvedHubId)
    const wikiReason = !wikiBin
      ? 'llm-wiki CLI not found'
      : !resolvedHubId
        ? 'Configure llmWikiHubId in plugin settings or enter a Hub UUID'
        : null

    return {
      wiki: {
        available: wikiAvailable,
        hubId: resolvedHubId,
        spaceCount: wikiAvailable ? 1 : 0,
        pageCount: 0,
        reason: wikiReason
      },
      memory: {
        botCount: memories.length,
        totalLines,
        overBudgetBots,
        noteFilesCount
      },
      skills: {
        installedCount: skills.filter((s) => s.source === 'orca-installed').length,
        globalCount: skills.filter((s) => s.source === 'agents-global' || s.source === 'gemini-global').length,
        perBotCount: skills.filter((s) => s.source === 'bot-local').length
      },
      mcp: {
        globalCount: mcpServers.filter((m) => m.scope !== 'bot-own').length,
        perBotCount: mcpServers.filter((m) => m.scope === 'bot-own').length,
        connectedCount: mcpServers.filter((m) => m.connected === true).length
      }
    }
  }
}

function extractSkillDescription(markdown: string): string {
  const fm = markdown.match(/^---\s*\n[\s\S]*?\bdescription:\s*(.+)\n[\s\S]*?---/)
  if (fm && fm[1]) return fm[1].trim().replace(/^["']|["']$/g, '').slice(0, 160)
  const firstText = markdown
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#') && l !== '---')
  return (firstText || 'Skill specification').slice(0, 160)
}

function parseBotToolsPayload(raw: unknown, botName: string): McpServerEntry[] {
  const list = Array.isArray((raw as { tools?: unknown })?.tools)
    ? ((raw as { tools: Array<Record<string, unknown>> }).tools)
    : Array.isArray((raw as { servers?: unknown })?.servers)
      ? ((raw as { servers: Array<Record<string, unknown>> }).servers)
      : Array.isArray(raw)
        ? (raw as Array<Record<string, unknown>>)
        : []
  return list.map((t) => {
    const envRedacted = redactEnvMap(t.env as Record<string, unknown> | undefined)
    return {
      name: String(t.name || 'tool'),
      scope: 'bot-own',
      botName,
      transport: t.url ? 'http' : 'stdio',
      target: redactSecrets(String(t.url || t.command || '')),
      connected: typeof t.connected === 'boolean' ? t.connected : null,
      envKeys: Object.keys(envRedacted),
      envRedacted
    }
  })
}
