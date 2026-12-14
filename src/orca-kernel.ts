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
  isValidEntityId,
  isValidRexId,
  isValidSkillName,
  isValidSshTarget,
  posixSingleQuote,
  redactEnvMap,
  redactSecrets,
  resolvePathInJail,
  sanitizeSingleLineInput
} from './security.ts'
import { execFileAsync, resolveBin } from './telemetry.ts'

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

export function resolveSquadHex(color?: SquadColor | string | null): string {
  if (!color) return '#00f0ff'
  const c = String(color).trim()
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase()
  return (SQUAD_COLOR_HEX as Record<string, string>)[c.toLowerCase()] || '#00f0ff'
}

export function inferBotRole(name: string, purpose = ''): BotRole {
  const s = `${name} ${purpose}`.toLowerCase()
  if (/copilot|chief|commander|hq|orchestrator/.test(s)) return 'copilot'
  if (/lead|leader|architect|captain/.test(s)) return 'leader'
  if (/qa|test|verify|audit|review/.test(s)) return 'qa'
  if (/release|deploy|ship|ops/.test(s)) return 'release'
  if (/product|prd|design|growth|pm/.test(s)) return 'product'
  if (/dev|deliver|build|forge|eng|code/.test(s)) return 'delivery'
  return 'other'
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
    case 'leader':
      return 'gundam-command'
    case 'delivery':
      return 'gundam-assault'
    case 'qa':
      return 'eva-unit-00'
    case 'product':
    case 'release':
      return 'orbital-support'
    default:
      return 'eva-unit-01'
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
      path.join(home, '.gemini', 'config', 'skills')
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
      return trimmed ? (JSON.parse(trimmed) as unknown) : null
    } catch {
      return null
    }
  }

  async runOrcaText(args: string[], timeoutMs = 6000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    const bin = await this.getOrcaBin()
    if (!bin) return { ok: false, stdout: '', stderr: 'orca CLI not found' }
    try {
      const { stdout, stderr } = await this.execFn(bin, args, timeoutMs)
      return { ok: true, stdout, stderr }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { ok: false, stdout: '', stderr: msg }
    }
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

        const isGroup = dirName.startsWith('group-') || botJson.kind === 'group' || Array.isArray(botJson.members)
        const name = String(botJson.name || botJson.displayName || dirName)
        const botId = String(botJson.id || botJson.botId || dirName)
        const agent = String(botJson.agent || botJson.defaultAgent || 'codex')
        const purpose = String(botJson.purpose || botJson.description || '')
        const members = Array.isArray(botJson.members)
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
            botIds: []
          }
          cleaned.push(defaultSquad)
        }
        for (const b of unassigned) defaultSquad.botIds.push(b.id)
      }
      return cleaned
    }

    const squads: TeamSquadConfig[] = []
    const assigned = new Set<string>()

    groups.forEach((g, idx) => {
      const color = SQUAD_COLOR_ORDER[idx % SQUAD_COLOR_ORDER.length]
      const matchedBotIds: string[] = []
      for (const m of g.members) {
        const hit = bots.find((b) => b.name === m || b.id === m || b.dirName === m)
        if (hit && !assigned.has(hit.id)) {
          matchedBotIds.push(hit.id)
          assigned.add(hit.id)
        }
      }
      squads.push({
        id: `sq-${g.dirName}`,
        name: g.name,
        color,
        colorHex: SQUAD_COLOR_HEX[color],
        blueprintId: defaultBlueprintForRole(inferBotRole(g.name, g.purpose), themeMode),
        botIds: matchedBotIds,
        groupDir: g.dirName,
        purpose: g.purpose || null,
        memberCount: g.members.length
      })
    })

    // Cluster remaining bots by prefix before '-' or default wing
    const remaining = bots.filter((b) => !assigned.has(b.id))
    const byPrefix = new Map<string, BotNodeInfo[]>()
    for (const b of remaining) {
      const dash = b.name.indexOf('-')
      const prefix = dash > 1 ? b.name.slice(0, dash) : 'command'
      const list = byPrefix.get(prefix) || []
      list.push(b)
      byPrefix.set(prefix, list)
    }

    for (const [prefix, list] of byPrefix.entries()) {
      const idx = squads.length
      const color = SQUAD_COLOR_ORDER[idx % SQUAD_COLOR_ORDER.length]
      const title = prefix === 'command' ? 'Command Wing' : `${prefix.toUpperCase()} Squadron`
      squads.push({
        id: `sq-${prefix.toLowerCase().replace(/[^a-z0-9_-]/g, '')}`,
        name: title,
        color,
        colorHex: SQUAD_COLOR_HEX[color],
        blueprintId: defaultBlueprintForRole(list[0]?.role || 'delivery', themeMode),
        botIds: list.map((b) => b.id)
      })
    }

    if (squads.length === 0) {
      squads.push({
        id: 'squad-command',
        name: 'Command Wing',
        color: 'cyan',
        colorHex: SQUAD_COLOR_HEX.cyan,
        blueprintId: defaultBlueprintForRole('copilot', themeMode),
        botIds: []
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
        blueprintId: sq.blueprintId,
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
      isValidEntityId(bot.name) ? this.runOrcaJson(['bot', 'chats', '--bot', bot.name, '--json']) : null,
      isValidEntityId(bot.name) ? this.runOrcaJson(['bot', 'item', 'list', '--bot', bot.name, '--json']) : null,
      isValidEntityId(bot.name) ? this.runOrcaJson(['bot', 'connectors', '--bot', bot.name, '--json']) : null,
      isValidEntityId(bot.name) ? this.runOrcaJson(['bot', 'tools', '--bot', bot.name, '--json']) : null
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
          title: String(it.title || 'Item'),
          status: String(it.status || 'open'),
          doneMeans: typeof it.doneMeans === 'string' ? it.doneMeans : null,
          updatedAt: typeof it.updatedAt === 'string' ? it.updatedAt : null
        }))
      : []

    const connectors: BotConnectorSummary[] = Array.isArray((connRaw as { connectors?: unknown })?.connectors)
      ? ((connRaw as { connectors: Array<Record<string, unknown>> }).connectors).map((c) => ({
          service: String(c.service || ''),
          tool: String(c.tool || ''),
          account: typeof c.account === 'string' ? c.account : null,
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
      const targetPath = await resolvePathInJail(this.botsDir, botDir, 'SOUL.md')
      let backupPath: string | undefined
      try {
        const existing = await fs.readFile(targetPath, 'utf8')
        backupPath = await resolvePathInJail(this.botsDir, botDir, `SOUL.md.bak`)
        await fs.writeFile(backupPath, existing, 'utf8')
      } catch {
        // No previous SOUL.md to back up
      }
      const tmpPath = await resolvePathInJail(this.botsDir, botDir, `.SOUL.md.tmp.${Date.now()}`)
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
      if (!isValidEntityId(botName)) {
        receipts.push({ bot: botName, ok: false, detail: 'Invalid bot name' })
        continue
      }
      const res = await this.runOrcaText([
        'orchestration',
        'send',
        '--to',
        `bot:${botName}`,
        '--type',
        kind,
        '--subject',
        subject,
        '--body',
        body
      ])
      receipts.push({
        bot: botName,
        ok: res.ok,
        detail: res.ok ? res.stdout.trim() || 'Sent' : res.stderr || 'Failed'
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
    if (!name || !isValidEntityId(name)) {
      return { ok: false, detail: 'Invalid bot name (use alphanumeric, -, _, .)' }
    }
    if (!purpose) {
      return { ok: false, detail: 'Purpose is required' }
    }
    const args = ['bot', 'create', '--offer', '--name', name, '--purpose', purpose]
    if (params.agent && isValidEntityId(params.agent)) {
      args.push('--agent', params.agent.trim())
    }
    if (params.template && isValidEntityId(params.template)) {
      args.push('--template', params.template.trim())
    }
    const res = await this.runOrcaText(args)
    return {
      ok: res.ok,
      detail: res.ok ? res.stdout.trim() || `Proposed bot ${name}` : res.stderr || 'Failed to propose bot'
    }
  }

  async openBotChat(botName: string, chatId?: string): Promise<{ opened: boolean; detail: string }> {
    if (!isValidEntityId(botName)) return { opened: false, detail: 'Invalid bot name' }
    const args = ['bot', 'chats', 'open', '--bot', botName]
    if (chatId && isValidEntityId(chatId)) args.push('--chat', chatId)
    const res = await this.runOrcaText(args)
    return { opened: res.ok, detail: res.ok ? 'Opened Bot chat in Orca' : res.stderr || 'Failed to open chat' }
  }

  async manageItem(input: ManageItemInput): Promise<{ ok: boolean; detail: string }> {
    const args = ['bot', 'item']
    const botArgs = input.botName && isValidEntityId(input.botName) ? ['--bot', input.botName.trim()] : []
    switch (input.action) {
      case 'add': {
        const title = sanitizeSingleLineInput(input.title, 180)
        if (!title) return { ok: false, detail: 'Item title required' }
        args.push('add', ...botArgs, '--title', title)
        if (input.description) args.push('--description', sanitizeSingleLineInput(input.description, 1000))
        if (input.doneMeans) args.push('--done-means', sanitizeSingleLineInput(input.doneMeans, 300))
        break
      }
      case 'comment': {
        if (!Number.isInteger(input.number) || input.number <= 0) return { ok: false, detail: 'Invalid item number' }
        const comment = sanitizeSingleLineInput(input.comment, 1000)
        if (!comment) return { ok: false, detail: 'Comment required' }
        args.push('comment', ...botArgs, '--item', String(input.number), '--body', comment)
        break
      }
      case 'set': {
        if (!Number.isInteger(input.number) || input.number <= 0) return { ok: false, detail: 'Invalid item number' }
        args.push('set', ...botArgs, '--item', String(input.number))
        if (input.status && isValidEntityId(input.status)) args.push('--status', input.status.trim())
        if (input.title) args.push('--title', sanitizeSingleLineInput(input.title, 180))
        if (input.doneMeans) args.push('--done-means', sanitizeSingleLineInput(input.doneMeans, 300))
        break
      }
      case 'done': {
        if (!Number.isInteger(input.number) || input.number <= 0) return { ok: false, detail: 'Invalid item number' }
        args.push('done', ...botArgs, '--item', String(input.number))
        if (input.note) args.push('--note', sanitizeSingleLineInput(input.note, 500))
        break
      }
      default:
        return { ok: false, detail: 'Unknown item action' }
    }
    const res = await this.runOrcaText(args)
    return { ok: res.ok, detail: res.ok ? res.stdout.trim() || 'Item updated' : res.stderr || 'Item action failed' }
  }

  async inspectWorker(dispatchId?: string): Promise<{ ok: boolean; raw: unknown; detail: string }> {
    if (!dispatchId || !isValidEntityId(dispatchId)) {
      return { ok: false, raw: null, detail: 'Invalid dispatchId' }
    }
    const raw = await this.runOrcaJson(['orchestration', 'worker-show', '--dispatch-id', dispatchId, '--json'])
    if (!raw) return { ok: false, raw: null, detail: 'Worker inspection unavailable' }
    return { ok: true, raw, detail: 'Inspected worker' }
  }

  async stopWorker(dispatchId: string, confirm: boolean): Promise<{ ok: boolean; detail: string }> {
    if (!confirm) {
      return { ok: false, detail: 'Explicit confirmation required before stopping worker' }
    }
    if (!isValidEntityId(dispatchId)) {
      return { ok: false, detail: 'Invalid dispatchId' }
    }
    const res = await this.runOrcaText(['orchestration', 'worker-stop', '--dispatch-id', dispatchId])
    return { ok: res.ok, detail: res.ok ? res.stdout.trim() || 'Worker stopped' : res.stderr || 'Failed to stop worker' }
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
        const color = input.color || SQUAD_COLOR_ORDER[next.length % SQUAD_COLOR_ORDER.length]
        const blueprintId = input.blueprintId && isValidBlueprintId(input.blueprintId)
          ? input.blueprintId
          : defaultBlueprintForRole('delivery', themeMode)
        const botIds = Array.isArray(input.botIds) ? input.botIds.filter((b) => isValidEntityId(b)) : []
        for (const sq of next) {
          sq.botIds = sq.botIds.filter((idVal) => !botIds.includes(idVal))
        }
        next.push({
          id,
          name,
          color,
          colorHex: resolveSquadHex(color),
          blueprintId,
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
        sq.customModelKey = input.customModelKey || null
        return { ok: true, squads: next, detail: `Assigned ${input.blueprintId} to ${sq.name}` }
      }
      case 'assignBot': {
        const sq = next.find((s) => s.id === input.squadId)
        if (!sq || !isValidEntityId(input.botId)) return { ok: false, squads, detail: 'Invalid Squad or Bot' }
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
    const sshTarget = host !== 'local' ? sshTargets[host] || '' : ''
    const runRex = async (args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> => {
      if (!rexBin) return { ok: false, stdout: '', stderr: 'Rex CLI not found' }
      if (host === 'local') {
        try {
          const { stdout, stderr } = await this.execFn(rexBin, ['--autostart=false', '--timeout', '3s', ...args], 4000)
          return { ok: true, stdout, stderr }
        } catch (err: unknown) {
          return { ok: false, stdout: '', stderr: err instanceof Error ? err.message : String(err) }
        }
      }
      if (isValidRexId(host) && !sshTarget) {
        try {
          const { stdout, stderr } = await this.execFn(rexBin, ['--autostart=false', '--timeout', '3s', '-S', host, ...args], 4000)
          return { ok: true, stdout, stderr }
        } catch {
          // fallback to SSH if configured
        }
      }
      if (sshTarget && isValidSshTarget(sshTarget)) {
        const remote = ['rex', '--autostart=false', '--timeout', '3s', ...args].map(posixSingleQuote).join(' ')
        try {
          const { stdout, stderr } = await this.execFn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=3', sshTarget, remote], 5000)
          return { ok: true, stdout, stderr }
        } catch (err: unknown) {
          return { ok: false, stdout: '', stderr: err instanceof Error ? err.message : String(err) }
        }
      }
      return { ok: false, stdout: '', stderr: `No Rex transport for host ${host}` }
    }

    switch (input.action) {
      case 'launchTerm': {
        const args = ['session', 'new', '--json']
        if (input.sessionLabel) args.push('--label', sanitizeSingleLineInput(input.sessionLabel, 48))
        if (input.cwd && isSafeWorkingDir(input.cwd)) args.push('--cwd', input.cwd.trim())
        const res = await runRex(args)
        return { ok: res.ok, detail: res.ok ? 'Launched Rex terminal session' : res.stderr, data: res.stdout }
      }
      case 'openSession': {
        if (input.blockId && !isValidRexId(input.blockId)) return { ok: false, detail: 'Invalid blockId' }
        if (input.sessionId && !isValidRexId(input.sessionId)) return { ok: false, detail: 'Invalid sessionId' }
        const args = ['attach']
        if (input.sessionId) args.push(input.sessionId)
        const res = await runRex(args)
        return { ok: res.ok, detail: res.ok ? 'Attached Rex session' : res.stderr }
      }
      case 'commanderIntent': {
        if (input.targetType === 'bot' || (input.targetType === 'auto' && input.botName)) {
          const botName = input.botName || ''
          const intent = sanitizeSingleLineInput(input.intent, 500)
          if (!botName || !intent) return { ok: false, detail: 'Bot name and intent required' }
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
        const res = await runRex(['run', '--label', spec.label, '--', ...spec.cmd])
        return { ok: res.ok, detail: res.ok ? redactSecrets(res.stdout).slice(0, 600) : res.stderr }
      }
      case 'sendDecision': {
        if (!isValidRexId(input.blockId)) return { ok: false, detail: 'Invalid Rex blockId' }
        const text =
          input.decision === 'approve' ? 'y\n' : input.decision === 'deny' ? 'n\n' : `${sanitizeSingleLineInput(input.text, 200)}\n`
        const res = await runRex(['send', input.blockId, text])
        return { ok: res.ok, detail: res.ok ? `Sent ${input.decision} to ${input.blockId}` : res.stderr }
      }
    }
  }

  // ---- Knowledge Orbit: LLM Wiki ----
  async queryWiki(input: WikiQueryInput, defaultHubId: string): Promise<unknown> {
    const wikiBin = await this.getWikiBin()
    if (!wikiBin) {
      return { available: false, hubId: defaultHubId, nodes: [], reason: 'llm-wiki CLI not installed' }
    }
    try {
      if (input.action === 'tree') {
        const hubId = isValidEntityId(input.hubId) ? input.hubId : defaultHubId
        const { stdout } = await this.execFn(wikiBin, ['tree', hubId, '--json'], 6000)
        const parsed = JSON.parse(stdout) as { children?: WikiTreeNode[]; nodes?: WikiTreeNode[] }
        const nodes = parsed.nodes || parsed.children || (Array.isArray(parsed) ? (parsed as WikiTreeNode[]) : [])
        return { available: true, hubId, nodes } satisfies WikiHubSnapshot
      }
      if (input.action === 'read') {
        if (!isValidEntityId(input.pageId)) {
          return { available: false, pageId: '', title: '', markdown: '', reason: 'Invalid pageId' } satisfies WikiPageContent
        }
        const { stdout } = await this.execFn(wikiBin, ['read', input.pageId], 6000)
        const lines = stdout.split(/\r?\n/)
        const titleLine = lines.find((l) => l.startsWith('# '))
        return {
          available: true,
          pageId: input.pageId,
          title: titleLine ? titleLine.slice(2).trim() : input.pageId,
          markdown: redactSecrets(stdout)
        } satisfies WikiPageContent
      }
      if (input.action === 'search') {
        const q = sanitizeSingleLineInput(input.query, 120)
        if (!q) return { available: true, results: [] }
        const { stdout } = await this.execFn(wikiBin, ['search', q, '--json'], 6000)
        const parsed = JSON.parse(stdout) as { results?: Array<{ id: string; title: string; snippet?: string }> }
        const results = (Array.isArray(parsed) ? parsed : parsed.results || []).map((r) => ({
          id: String(r.id || ''),
          title: String(r.title || ''),
          snippet: r.snippet ? redactSecrets(String(r.snippet)) : undefined
        }))
        return { available: true, results }
      }
    } catch (err: unknown) {
      return {
        available: false,
        hubId: defaultHubId,
        nodes: [],
        reason: redactSecrets(err instanceof Error ? err.message : String(err))
      }
    }
    return { available: false, hubId: defaultHubId, nodes: [], reason: 'Unsupported query' }
  }

  async actWiki(input: WikiActionInput): Promise<{ ok: boolean; output: string; error?: string }> {
    const wikiBin = await this.getWikiBin()
    if (!wikiBin) return { ok: false, output: '', error: 'llm-wiki CLI not installed' }
    if (!isValidEntityId(input.spaceId)) return { ok: false, output: '', error: 'Invalid spaceId' }
    try {
      if (input.action === 'lint') {
        const { stdout } = await this.execFn(wikiBin, ['lint', input.spaceId], 8000)
        return { ok: true, output: redactSecrets(stdout) }
      }
      if (input.action === 'log') {
        const entry = sanitizeSingleLineInput(input.entry, 400)
        if (!entry) return { ok: false, output: '', error: 'Log entry required' }
        if (containsUnredactedSecret(entry)) return { ok: false, output: '', error: 'Secret rejected' }
        const { stdout } = await this.execFn(wikiBin, ['log', input.spaceId, entry], 6000)
        return { ok: true, output: stdout.trim() || 'Log appended' }
      }
      if (input.action === 'upsert') {
        const title = sanitizeSingleLineInput(input.title, 160)
        if (!title || !input.markdown.trim()) return { ok: false, output: '', error: 'Title and markdown required' }
        if (containsUnredactedSecret(input.markdown)) return { ok: false, output: '', error: 'Secret rejected' }
        const { stdout } = await this.execFn(
          wikiBin,
          ['upsert', input.spaceId, '--title', title, '--content', input.markdown],
          8000
        )
        return { ok: true, output: stdout.trim() || 'Wiki page upserted' }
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
        const mp = await resolvePathInJail(this.botsDir, input.botDir, 'MEMORY.md')
        let existing = ''
        try {
          existing = await fs.readFile(mp, 'utf8')
        } catch {
          // new MEMORY.md
        }
        const dateStr = new Date().toISOString().slice(0, 10)
        const line = fact.startsWith('-') ? fact : `- ${dateStr}: ${fact}`
        const updated = existing ? `${existing.replace(/\s+$/, '')}\n${line}\n` : `# Memory\n\n${line}\n`
        const tmpPath = await resolvePathInJail(this.botsDir, input.botDir, `.MEMORY.md.tmp.${Date.now()}`)
        await fs.writeFile(tmpPath, updated, 'utf8')
        await fs.rename(tmpPath, mp)
        return { ok: true, detail: `Appended dated fact to ${input.botDir}/MEMORY.md` }
      } catch (err: unknown) {
        return { ok: false, detail: err instanceof Error ? err.message : String(err) }
      }
    }

    // forget: run `orca bot memory forget --fact` when targeting active bot, and/or path-jailed exact line removal with .bak
    try {
      const mp = await resolvePathInJail(this.botsDir, input.botDir, 'MEMORY.md')
      const existing = await fs.readFile(mp, 'utf8')
      const lines = existing.split(/\r?\n/)
      const filtered = lines.filter((l) => l.trim() !== fact && !l.includes(fact))
      if (filtered.length === lines.length) {
        const cliRes = await this.runOrcaText(['bot', 'memory', 'forget', '--fact', fact])
        return {
          ok: cliRes.ok,
          detail: cliRes.ok ? 'Removed fact via orca bot memory forget' : 'Fact not found in MEMORY.md'
        }
      }
      const bakPath = await resolvePathInJail(this.botsDir, input.botDir, 'MEMORY.md.bak')
      await fs.writeFile(bakPath, existing, 'utf8')
      const tmpPath = await resolvePathInJail(this.botsDir, input.botDir, `.MEMORY.md.tmp.${Date.now()}`)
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
      await resolvePathInJail(this.botsDir, input.botDir)
      const skillDir = path.join(this.botsDir, input.botDir, 'skills', input.skillName)
      await fs.mkdir(skillDir, { recursive: true })
      const target = await resolvePathInJail(this.botsDir, input.botDir, 'skills', input.skillName, 'SKILL.md')
      const tmp = await resolvePathInJail(this.botsDir, input.botDir, 'skills', input.skillName, `.SKILL.md.tmp.${Date.now()}`)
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

    if (botName && isValidEntityId(botName)) {
      const botRaw = await this.runOrcaJson(['bot', 'tools', '--bot', botName, '--json'])
      out.push(...parseBotToolsPayload(botRaw, botName))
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
    const botArgs = input.botName && isValidEntityId(input.botName) ? ['--bot', input.botName.trim()] : []
    switch (input.action) {
      case 'add': {
        const target = sanitizeSingleLineInput(input.target, 300)
        if (!target) return { ok: false, detail: 'Target URL or command required' }
        if (containsUnredactedSecret(target)) return { ok: false, detail: 'Rejected: secret in MCP target' }
        const flag = /^https?:\/\//i.test(target) ? '--url' : '--command'
        const res = await this.runOrcaText(['bot', 'tools', 'add', ...botArgs, '--name', name, flag, target])
        return { ok: res.ok, detail: res.ok ? `Added MCP ${name}` : res.stderr || 'Failed to add MCP' }
      }
      case 'rm': {
        const res = await this.runOrcaText(['bot', 'tools', 'rm', ...botArgs, '--name', name])
        return { ok: res.ok, detail: res.ok ? `Removed MCP ${name}` : res.stderr || 'Failed to remove MCP' }
      }
      case 'connect': {
        const res = await this.runOrcaText(['bot', 'tools', 'connect', ...botArgs, '--name', name])
        return { ok: res.ok, detail: res.ok ? `Connected MCP ${name}` : res.stderr || 'Failed to connect MCP' }
      }
    }
  }

  async buildKnowledgeOrbitSummary(hubId: string, wikiAvailableOverride?: boolean): Promise<KnowledgeOrbitSummary> {
    const [memories, skills, mcpServers] = await Promise.all([
      this.listMemories(),
      this.listSkills(),
      this.listMcpServers()
    ])
    const wikiBin = await this.getWikiBin()
    const totalLines = memories.reduce((acc, m) => acc + m.lineCount, 0)
    const overBudgetBots = memories.filter((m) => m.overBudget).length
    const noteFilesCount = memories.reduce((acc, m) => acc + m.dailyNotes.length, 0)

    return {
      wiki: {
        available: wikiAvailableOverride ?? Boolean(wikiBin),
        hubId,
        spaceCount: wikiBin ? 1 : 0,
        pageCount: 0,
        reason: wikiBin ? null : 'llm-wiki CLI not found'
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
