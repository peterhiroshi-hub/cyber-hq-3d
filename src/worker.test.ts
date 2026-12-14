import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { describe, it } from 'node:test'
import { OrcaKernelService, defaultBlueprintForRole, enrichSquads, inferBotRole, isCreativeRole } from './orca-kernel.ts'
import type { BotNodeInfo, Hq3dSnapshot, TeamSquadConfig, WorkerNodeInfo } from './protocol.ts'
import { SCULTA_BLUEPRINTS, SCULTA_STUDIO_PRESETS, renderBlueprintScript, renderShowcasePresetScript } from './sculta-blueprints.ts'
import { ScultaKernel, assertValidGlb } from './sculta-engine.ts'
import {
  REDACTED,
  containsUnredactedSecret,
  isSafeWorkingDir,
  isTrustedLoopbackMutation,
  isValidBotDir,
  isValidBotName,
  isValidRexId,
  isValidSkillName,
  isValidSshTarget,
  posixSingleQuote,
  redactEnvMap,
  redactSecrets,
  resolvePathInJail
} from './security.ts'
import {
  attributeWorkerToBot,
  buildRexFleetOverview,
  diffOpsFeed,
  discoverHostDescriptors,
  discoverRexHosts,
  extractWorktreeAgentActivity,
  isWorkerStalled,
  resolveBin,
  sanitizeActiveTitle,
  unwrapOrcaCliEnvelope
} from './telemetry.ts'
import { CyberHq3dRuntime, buildPanelPushSnapshot, fitsPanelBudget, matchesNeedsYouForBot } from './worker.ts'

describe('1. Sculta-3D WASM CAD Engine & All 14 Parametric Blueprints', () => {
  const kernel = new ScultaKernel()

  it('compiles all 14 Sculta-Pipe blueprints strictly watertight with valid glTF headers and SHA-256 caching', async () => {
    assert.equal(SCULTA_BLUEPRINTS.length, 14)
    assert.equal(SCULTA_STUDIO_PRESETS.length, 17)
    kernel.clearCache()

    for (const bp of SCULTA_BLUEPRINTS) {
      const script = renderBlueprintScript(bp.id, bp.defaultAccentHex)
      const cold = await kernel.compileScriptToGlb(script, { strict: true, name: bp.id })
      assert.equal(cold.cached, false, `${bp.id} cold compile should not be cached`)
      assert.equal(cold.invariants.watertight, true, `${bp.id} must be watertight`)
      assert.equal(cold.invariants.nonManifoldEdges, 0, `${bp.id} must have 0 non-manifold edges`)
      assert.ok(cold.invariants.tris > 0, `${bp.id} must have positive triangles`)
      assert.ok(cold.invariants.verts > 0, `${bp.id} must have positive vertices`)
      assertValidGlb(cold.glb)

      const warm = await kernel.compileScriptToGlb(script, { strict: true, name: bp.id })
      assert.equal(warm.cached, true, `${bp.id} second compile must hit SHA-256 LRU cache`)
      assert.equal(warm.sha256, cold.sha256)
      assert.equal(warm.glb.byteLength, cold.glb.byteLength)
    }

    // Craftsmanship Gate: every built-in blueprint & showcase preset must pass strict eval + lint({ includeRawBox: true })
    const engine = await kernel.getEngine()
    for (const bp of SCULTA_BLUEPRINTS) {
      const sess = engine.createSession()
      try {
        const obs = sess.eval(renderBlueprintScript(bp.id, bp.defaultAccentHex), { strict: true })
        assert.equal(obs.ok, true, `${bp.id} strict eval must pass`)
        for (const [partName, inv] of Object.entries(obs.parts)) {
          assert.equal(inv.watertight, true, `${bp.id}:${partName} must be watertight`)
          assert.equal(inv.non_manifold_edges, 0, `${bp.id}:${partName} NM must be 0`)
          assert.equal(inv.boundary_edges, 0, `${bp.id}:${partName} B must be 0`)
        }
        const lint = sess.lint({ includeRawBox: true })
        assert.equal(lint.clean, true, `${bp.id} lint({ includeRawBox: true }) must be clean: ${JSON.stringify(lint.findings)}`)
        assert.equal(lint.findings.some((f) => f.code === 'PART_INTERSECTION' || f.code === 'FLOATING_SHELL' || f.code === 'RAW_BOX'), false)
      } finally {
        sess.free()
      }
    }
    for (const pr of SCULTA_STUDIO_PRESETS.filter((p) => p.category === 'showcase')) {
      const code = renderShowcasePresetScript(pr.id)
      assert.ok(code, `missing showcase script for ${pr.id}`)
      const sess = engine.createSession()
      try {
        const obs = sess.eval(code, { strict: true, unit: pr.unit })
        assert.equal(obs.ok, true, `${pr.id} strict eval must pass`)
        const lint = sess.lint({ includeRawBox: true })
        assert.equal(lint.clean, true, `${pr.id} lint({ includeRawBox: true }) must be clean: ${JSON.stringify(lint.findings)}`)
      } finally {
        sess.free()
      }
    }
  })

  it('exports custom Sculta-Pipe models to glb, stl, step, svg, and png and rejects invalid scripts', async () => {
    const validScript = 'body = box(1.2, 0.8, 0.6) | bevel(sharp, 0.04) | mat("alloy", color=(0.1, 0.8, 1.0), metallic=0.8)'

    const glbOut = await kernel.exportCustomModel(validScript, 'glb', { strict: true })
    assertValidGlb(glbOut.bytes)
    assert.equal(glbOut.mimeType, 'model/gltf-binary')

    const stlOut = await kernel.exportCustomModel(validScript, 'stl', { strict: true })
    assert.ok(stlOut.bytes.byteLength > 84)

    const stepOut = await kernel.exportCustomModel(validScript, 'step', { strict: true })
    const stepText = Buffer.from(stepOut.bytes).toString('utf8')
    assert.ok(stepText.includes('ISO-10303-21'))

    const svgOut = await kernel.exportCustomModel(validScript, 'svg', { strict: true })
    assert.ok(Buffer.from(svgOut.bytes).toString('utf8').includes('<svg'))

    const pngOut = await kernel.exportCustomModel(validScript, 'png', { strict: true, size: 256, view: 'iso' })
    assert.equal(pngOut.bytes[0], 0x89)
    assert.equal(pngOut.bytes[1], 0x50) // PNG magic

    // Non-manifold / syntax error must reject cleanly + 64 KiB export limit
    await assert.rejects(() => kernel.compileScriptToGlb('bad = nonexistent_prim(1,2,3)', { strict: true }))
    await assert.rejects(() => kernel.compileScriptToGlb('   ', { strict: true }))
    const oversized = 'body = box(1,1,1)\n' + '// '.padEnd(65 * 1024, 'a')
    await assert.rejects(() => kernel.exportCustomModel(oversized, 'glb', { strict: true }), /64 KiB/)
  })

  it('squad beacon has four exact flush contacts', async () => {
    const sculta = new ScultaKernel()
    const engine = await sculta.getEngine()
    const code = renderBlueprintScript('squad-beacon', '#00f0ff')
    const session = engine.createSession()
    try {
      const obs = session.eval(code, { strict: true })
      assert.equal(obs.ok, true)
      assert.equal(Object.keys(obs.parts).length, 5)
      for (const inv of Object.values(obs.parts)) {
        assert.equal(inv.watertight, true)
        assert.equal(inv.non_manifold_edges, 0)
        assert.equal(inv.boundary_edges, 0)
      }
      const lint = session.lint({ includeRawBox: true })
      assert.equal(lint.clean, true)
      assert.equal(lint.findings.length, 0)
      const contacts = lint.contacts || []
      assert.equal(contacts.length, 4)
      for (const contact of contacts) {
        assert.equal(contact.kind, 'FlushContact')
        assert.equal(contact.min_distance, 0)
      }
      const compiled = await sculta.compileScriptToGlb(code, { strict: true })
      assertValidGlb(compiled.glb)
      assert.equal(compiled.invariants.boundaryEdges, 0)
      assert.equal(compiled.diagnostics.lintClean, true)
    } finally {
      session.free()
      sculta.dispose()
    }
  })
})

describe('2. CLI Arg-Array Safety, Input Validators & Path Jails', () => {
  it('validates Rex IDs, SSH targets, working dirs, bot dirs, and skill names against injection', () => {
    assert.equal(isValidRexId('worker-1:blk_02'), true)
    assert.equal(isValidRexId('bad;rm -rf /'), false)
    assert.equal(isValidRexId('-flag-injection'), false)
    assert.equal(isValidRexId('../escape'), false)

    assert.equal(isValidSshTarget('operator@host-01.internal'), true)
    assert.equal(isValidSshTarget('-oProxyCommand=evil'), false)
    assert.equal(isValidSshTarget('user@host;id'), false)

    assert.equal(isSafeWorkingDir('/home/operator/repo'), true)
    assert.equal(isSafeWorkingDir('~/projects/demo'), true)
    assert.equal(isSafeWorkingDir('/tmp/a;whoami'), false)
    assert.equal(isSafeWorkingDir('/tmp/../etc/passwd'), false)

    assert.equal(isValidBotDir('alpha-bot'), true)
    assert.equal(isValidBotDir('..'), false)
    assert.equal(isValidBotDir('a/b'), false)

    assert.equal(isValidSkillName('my-custom-skill'), true)
    assert.equal(isValidSkillName('Bad_Skill'), false)

    assert.equal(posixSingleQuote("it's safe; $(id)"), "'it'\\''s safe; $(id)'")
  })

  it('enforces canonical realpath containment and rejects symlink escapes', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-jail-'))
    const botsDir = path.join(tmpRoot, 'bots')
    const outsideDir = path.join(tmpRoot, 'outside')
    await fs.mkdir(path.join(botsDir, 'unit-01', 'memory'), { recursive: true })
    await fs.mkdir(outsideDir, { recursive: true })
    await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'TOP_SECRET', 'utf8')
    await fs.writeFile(path.join(botsDir, 'unit-01', 'SOUL.md'), '# Unit 01', 'utf8')
    await fs.symlink(path.join(outsideDir, 'secret.txt'), path.join(botsDir, 'unit-01', 'escape.md'))
    await fs.symlink(path.join(outsideDir, 'nonexistent-target.txt'), path.join(botsDir, 'unit-01', 'dangling.md'))

    const okPath = await resolvePathInJail(botsDir, 'unit-01', 'SOUL.md')
    assert.ok(okPath.endsWith(path.join('unit-01', 'SOUL.md')))

    await assert.rejects(() => resolvePathInJail(botsDir, '..', 'outside', 'secret.txt'))
    await assert.rejects(() => resolvePathInJail(botsDir, 'unit-01', 'escape.md'))
    await assert.rejects(() => resolvePathInJail(botsDir, 'unit-01', 'dangling.md'), /Dangling or escaping symlink rejected/)

    await fs.rm(tmpRoot, { recursive: true, force: true })
  })

  it('rejects pre-jail symlinked skills/ and dangling .bak symlinks without creating outside files', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-prejail-'))
    const botsDir = path.join(tmpRoot, 'bots')
    const outsideDir = path.join(tmpRoot, 'outside')
    await fs.mkdir(path.join(botsDir, 'alpha-bot'), { recursive: true })
    await fs.mkdir(outsideDir, { recursive: true })
    await fs.writeFile(path.join(botsDir, 'alpha-bot', 'SOUL.md'), '# Alpha', 'utf8')
    await fs.symlink(outsideDir, path.join(botsDir, 'alpha-bot', 'skills'))
    await fs.symlink(path.join(outsideDir, 'pwned-bak.txt'), path.join(botsDir, 'alpha-bot', 'SOUL.md.bak'))

    const svc = new OrcaKernelService({ botsDir, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null })

    const skRes = await svc.actSkill({
      action: 'createBotSkill',
      botDir: 'alpha-bot',
      skillName: 'evil-skill',
      markdown: '# Evil'
    })
    assert.equal(skRes.ok, false)
    const outsideEntries = await fs.readdir(outsideDir)
    assert.equal(outsideEntries.length, 0, 'actSkill must not create any directory inside symlinked outsideDir')

    const soulRes = await svc.updateBotSoul('alpha-bot', '# New Alpha')
    assert.equal(soulRes.ok, false)
    await assert.rejects(() => fs.access(path.join(outsideDir, 'pwned-bak.txt')))

    await fs.rm(tmpRoot, { recursive: true, force: true })
  })
})

describe('3. Secret Redaction & Write Guards', () => {
  it('redacts sensitive tokens in text & MCP env maps and blocks unredacted secret writes', async () => {
    const rawSecrets = [
      'ghp_' + '1234567890abcdefghij1234',
      'ntn_' + '1234567890abcdefghij1234',
      'AKIA' + 'IOSFODNN7EXAMPLE',
      'ASIA' + 'IOSFODNN7EXAMPLE',
      'AIza' + 'SyDaGmWKa4JsXZ-HjGw7ISLn_3nam020269',
      'eyJhbGciOiJIUzI1NiJ9.payload.sig12345',
      'BasicAuthPayload123456',
      'super_secret_value_12345',
      'urlpass12345',
      'qtoksecret999'
    ]
    const sample = [
      `gh=${rawSecrets[0]}`,
      `ntn=${rawSecrets[1]}`,
      `aws=${rawSecrets[2]}`,
      `sts=${rawSecrets[3]}`,
      `goog=${rawSecrets[4]}`,
      `hdr=Bearer ${rawSecrets[5]}`,
      `auth=Basic ${rawSecrets[6]}`,
      `API_KEY=${rawSecrets[7]}`,
      `url=https://alice:${rawSecrets[8]}@example.com/hook?token=${rawSecrets[9]}&x=1`
    ].join('\n')

    assert.equal(containsUnredactedSecret(sample), true)
    const clean = redactSecrets(sample)
    assert.equal(containsUnredactedSecret(clean), false)
    assert.ok(clean.includes(REDACTED))
    for (const secret of rawSecrets) {
      assert.equal(clean.includes(secret), false, `raw secret remained unredacted: ${secret}`)
    }

    const envRed = redactEnvMap({ NOTION_TOKEN: 'secret-value-xyz', EMPTY: '' })
    assert.equal(envRed.NOTION_TOKEN, REDACTED)
    assert.equal(envRed.EMPTY, '')

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-sec-'))
    const botsDir = path.join(tmpRoot, 'bots')
    await fs.mkdir(path.join(botsDir, 'alpha-bot'), { recursive: true })
    const svc = new OrcaKernelService({ botsDir, orcaBin: null, rexBin: null, wikiBin: null })

    const soulRes = await svc.updateBotSoul('alpha-bot', `key=${'sk-proj-abcdef1234567890xyz'}`)
    assert.equal(soulRes.ok, false)

    const memRes = await svc.actMemory({ action: 'append', botDir: 'alpha-bot', fact: `Bearer ${'AbCdEfGhIjKlMnOpQrStUvWx'}` })
    assert.equal(memRes.ok, false)

    await fs.rm(tmpRoot, { recursive: true, force: true })
  })
})

describe('4. OrcaKernelService: Bot Files, Memory, Skills, MCP, Wiki, Squads & Attribution', () => {
  it('manages Bot SOUL.md backups, MEMORY.md budget/append/forget, per-bot skills, MCP redaction, and Wiki fallback', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-kernel-'))
    const botsDir = path.join(tmpRoot, 'bots')
    const botA = path.join(botsDir, 'alpha-dev')
    const groupDir = path.join(botsDir, 'group-strike')
    const claudeCfg = path.join(tmpRoot, 'claude.json')
    await fs.mkdir(path.join(botA, 'memory'), { recursive: true })
    await fs.mkdir(path.join(botA, 'skills', 'custom-nav'), { recursive: true })
    await fs.mkdir(groupDir, { recursive: true })

    await fs.writeFile(path.join(botA, 'bot.json'), JSON.stringify({ id: 'bot-a', name: 'alpha-dev', agent: 'codex', purpose: 'Delivery unit' }))
    await fs.writeFile(path.join(botA, 'SOUL.md'), '# Original Soul\n', 'utf8')
    await fs.writeFile(path.join(botA, 'MEMORY.md'), '# Memory\n- 2026-01-01: Keep tests green\n', 'utf8')
    await fs.writeFile(path.join(botA, 'memory', '2026-01-02.md'), `Daily note\nAPI_KEY=${'verysecretkey12345'}`, 'utf8')
    await fs.writeFile(path.join(botA, 'skills', 'custom-nav', 'SKILL.md'), '---\nname: custom-nav\ndescription: Nav helper\n---\nBody', 'utf8')
    await fs.writeFile(path.join(groupDir, 'bot.json'), JSON.stringify({ id: 'grp-1', name: 'Strike Team', kind: 'group', members: ['alpha-dev'] }))
    await fs.writeFile(claudeCfg, JSON.stringify({
      mcpServers: {
        notion: { command: 'npx', env: { NOTION_TOKEN: 'secret-token-value' } }
      }
    }))

    const calls: Array<{ file: string; args: readonly string[] }> = []
    const svc = new OrcaKernelService({
      botsDir,
      globalSkillsDirs: [],
      mcpConfigPaths: [claudeCfg],
      orcaBin: '/usr/local/bin/orca',
      rexBin: null,
      wikiBin: null,
      execFn: async (file, args) => {
        calls.push({ file, args })
        if (args[0] === 'skills' && args[1] === 'installed') return { stdout: '{"skills":[]}', stderr: '' }
        if (args[0] === 'mcp' && args[1] === 'list') return { stdout: '{"servers":[]}', stderr: '' }
        return { stdout: '{}', stderr: '' }
      }
    })

    // SOUL.md update + backup
    const soulUp = await svc.updateBotSoul('alpha-dev', '# Updated Soul\n')
    assert.equal(soulUp.ok, true)
    assert.ok(soulUp.backupPath)
    assert.equal(await fs.readFile(path.join(botA, 'SOUL.md'), 'utf8'), '# Updated Soul\n')
    assert.equal(await fs.readFile(soulUp.backupPath!, 'utf8'), '# Original Soul\n')

    // Memory append + search + exact-line forget + daily redaction
    const appRes = await svc.actMemory({ action: 'append', botDir: 'alpha-dev', fact: 'Verify watertight GLB' })
    assert.equal(appRes.ok, true)
    const searchRes = await svc.queryMemory({ action: 'search', query: 'watertight' })
    assert.equal(searchRes.matches?.length, 1)
    assert.equal(searchRes.bots[0].dailyNotes[0].content.includes('verysecretkey12345'), false)
    assert.equal(searchRes.bots[0].dailyNotes[0].content.includes(REDACTED), true)

    // Substring "2026" must NOT delete "- 2026-01-01: Keep tests green"
    const subForget = await svc.actMemory({ action: 'forget', botDir: 'alpha-dev', fact: '2026' })
    assert.equal(subForget.ok, true)
    const memAfterSub = await fs.readFile(path.join(botA, 'MEMORY.md'), 'utf8')
    assert.ok(memAfterSub.includes('Keep tests green'), 'exact-line forget must not delete substring matches')

    const forgetRes = await svc.actMemory({ action: 'forget', botDir: 'alpha-dev', fact: 'Verify watertight GLB' })
    assert.equal(forgetRes.ok, true)
    const memAfterExact = await fs.readFile(path.join(botA, 'MEMORY.md'), 'utf8')
    assert.equal(memAfterExact.includes('Verify watertight GLB'), false)
    assert.ok(memAfterExact.includes('Keep tests green'))

    // Skills create & path-jailed read
    const skCreate = await svc.actSkill({ action: 'createBotSkill', botDir: 'alpha-dev', skillName: 'radar-scan', markdown: '# Radar Scan' })
    assert.equal(skCreate.ok, true)
    const skList = await svc.listSkills('alpha-dev')
    assert.ok(skList.some((s) => s.name === 'radar-scan' && s.source === 'bot-local'))
    const badRead = await svc.readSkillFile('/etc/passwd')
    assert.ok(badRead.error)

    // MCP secret redaction
    const mcpList = await svc.listMcpServers()
    const notionMcp = mcpList.find((m) => m.name === 'notion')
    assert.ok(notionMcp)
    assert.equal(notionMcp.envRedacted.NOTION_TOKEN, REDACTED)

    // Wiki graceful offline fallback
    const wikiRes = (await svc.queryWiki({ action: 'tree' }, 'hub-1')) as { available: boolean; reason?: string }
    assert.equal(wikiRes.available, false)
    assert.ok(wikiRes.reason)

    // Squad CRUD
    const { groups } = await svc.discoverLocalBotsAndGroups()
    let squads = svc.deriveInitialSquads(
      [{
        id: 'bot-a', dirName: 'alpha-dev', name: 'alpha-dev', shortName: 'alpha-dev',
        squadId: '', squadName: '', role: 'delivery', botHost: 'local', primaryHost: 'local',
        targetHosts: [], agent: 'codex', state: 'idle', chatsCount: 0, workspaceId: null,
        workspacePath: null, activeDispatchCount: 0, activeSessionTitle: null, activeToolName: null,
        lastActivityAt: null, needsYouCount: 0, needsYouSummary: null, progressPct: null,
        blueprintId: 'gundam-assault'
      }],
      groups
    )
    assert.equal(squads.length, 1)
    assert.equal(squads[0].name, 'Strike Team')

    const created = svc.applySquadMutation(squads, { action: 'create', name: 'Vanguard', color: 'magenta', blueprintId: 'eva-unit-01' }, 'hybrid')
    assert.equal(created.ok, true)
    assert.equal(created.squads.length, 2)
    squads = created.squads
    const assigned = svc.applySquadMutation(squads, { action: 'assignBot', squadId: squads[1].id, botId: 'bot-a' }, 'hybrid')
    assert.equal(assigned.squads[1].botIds.includes('bot-a'), true)
    assert.equal(assigned.squads[0].botIds.includes('bot-a'), false)

    // Send message uses execFile argv array
    await svc.sendBotMessage({ botNames: ['alpha-dev'], type: 'handoff', subject: 'Build', body: 'Run tests' })
    const sendCall = calls.find((c) => c.args.includes('send'))
    assert.ok(sendCall)
    assert.deepEqual(sendCall.args.slice(0, 4), ['orchestration', 'send', '--to', 'bot:alpha-dev'])

    await fs.rm(tmpRoot, { recursive: true, force: true })
  })

  it('performs strict Bot-to-Worker attribution without substring guessing and detects 30m stalls', () => {
    const dispatchesById = new Map([['disp_1', { bot: 'delivery-bot', dispatchId: 'disp_1' }]])
    const dispatchesByWorkspace = new Map()
    const botsByName = new Map([
      ['alpha', { id: 'b1', workspacePath: '/ws/alpha', workspaceId: 'ws_alpha' }],
      ['delivery-bot', { id: 'b2', workspacePath: '/ws/del', workspaceId: 'ws_del' }]
    ])

    // Substring "alpha" in title/workspace must NOT attribute to bot "alpha"
    const noGuess = attributeWorkerToBot({
      rawWorker: { id: 'w1', title: 'alpha-experiment', workspace: '/tmp/alpha-work' },
      dispatchesById,
      dispatchesByWorkspace,
      botsByName
    })
    assert.equal(noGuess.botName, null)

    // Exact dispatchId match attributes strictly
    const exact = attributeWorkerToBot({
      rawWorker: { id: 'w2', dispatchId: 'disp_1', title: 'task' },
      dispatchesById,
      dispatchesByWorkspace,
      botsByName
    })
    assert.equal(exact.botName, 'delivery-bot')

    const now = 1_700_000_000_000
    assert.equal(isWorkerStalled('working', now - 31 * 60 * 1000, now), true)
    assert.equal(isWorkerStalled('working', now - 5 * 60 * 1000, now), false)

    const feed = diffOpsFeed({
      prevHosts: [],
      nextHosts: [],
      prevWorkers: [],
      nextWorkers: [{
        id: 'w2', title: 'Build Core', host: 'local', bot: 'delivery-bot', parentBotWorkspaceId: null,
        squadId: 'sq1', agent: 'codex', state: 'working', branch: 'main', workspaceId: null,
        workspacePath: '/tmp', sessionId: null, terminalId: null, dispatchId: 'disp_1',
        sessionTitle: null, activeToolName: null, lastActivityAt: now - 35 * 60 * 1000,
        progressPct: null, stalled: true
      }],
      prevNeedsYou: [],
      nextNeedsYou: [],
      existingFeed: [],
      now
    })
    assert.ok(feed.some((e) => e.message.includes('JOB STARTED')))
    assert.ok(feed.some((e) => e.message.includes('JOB STALLED')))
  })
})

describe('5. Loopback Wall Server HTTP Security, Models & Static Assets', () => {
  it('enforces constant-time X-HQ-Token, CSRF Origin/Sec-Fetch-Site, /favicon.ico 204, and serves Sculta GLB', async () => {
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-srv-'))
    const kernel = new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null })
    const runtime = new CyberHq3dRuntime(null, {
      kernel,
      cli: async () => null,
      rexBin: null
    })
    runtime.wallToken = 'test-secret-token-0123456789abcdef'
    await runtime.startWallServer(0)
    await runtime.refreshSnapshot()

    const base = `http://127.0.0.1:${runtime.wallPort}`
    try {
      // 1. /favicon.ico -> 204
      const fav = await fetch(`${base}/favicon.ico`)
      assert.equal(fav.status, 204)

      // 2. Unauthenticated GET /api/snapshot -> 403
      const unauth = await fetch(`${base}/api/snapshot`)
      assert.equal(unauth.status, 403)

      // 3. Authenticated GET /api/snapshot -> 200 JSON
      const snapRes = await fetch(`${base}/api/snapshot?token=${encodeURIComponent(runtime.wallToken)}`)
      assert.equal(snapRes.status, 200)
      const snapJson = (await snapRes.json()) as { summary: { defcon: number } }
      assert.ok(snapJson.summary.defcon >= 1)

      // 4. Authenticated GET /api/models/gundam-command.glb -> 200 valid glTF, unknown model -> 404
      const glbRes = await fetch(`${base}/api/models/gundam-command.glb?color=%2300f0ff&token=${encodeURIComponent(runtime.wallToken)}`)
      assert.equal(glbRes.status, 200)
      const glbBuf = new Uint8Array(await glbRes.arrayBuffer())
      assertValidGlb(glbBuf)

      const unknownGlb = await fetch(`${base}/api/models/unknown-model.glb?token=${encodeURIComponent(runtime.wallToken)}`)
      assert.equal(unknownGlb.status, 404)
      const missingCustom = await fetch(`${base}/api/models/custom-missing.glb?token=${encodeURIComponent(runtime.wallToken)}`)
      assert.equal(missingCustom.status, 404)

      // 4b. GET / serves panel.html with security headers
      const htmlRes = await fetch(`${base}/?token=${encodeURIComponent(runtime.wallToken)}`)
      assert.equal(htmlRes.status, 200)
      assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY')
      assert.equal(htmlRes.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff')
      assert.ok(htmlRes.headers.get('content-security-policy')?.includes("default-src 'self'"))

      // 5. Public /assets/app/main.mjs -> 200, path traversal blocked
      const assetOk = await fetch(`${base}/assets/app/main.mjs`)
      assert.equal(assetOk.status, 200)
      const assetEscape = await fetch(`${base}/assets/../../package.json`)
      assert.notEqual(assetEscape.status, 200)

      // 6. POST /api/theme without X-HQ-Token, with cross-site Origin, or Sec-Fetch-Site: cross-site -> 403
      const noHdr = await fetch(`${base}/api/theme?token=${encodeURIComponent(runtime.wallToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ themeMode: 'eva' })
      })
      assert.equal(noHdr.status, 403)

      const crossSite = await fetch(`${base}/api/theme`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HQ-Token': runtime.wallToken,
          'Sec-Fetch-Site': 'cross-site'
        },
        body: JSON.stringify({ themeMode: 'eva' })
      })
      assert.equal(crossSite.status, 403)

      const evilOrigin = await fetch(`${base}/api/theme?token=${encodeURIComponent(runtime.wallToken)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HQ-Token': runtime.wallToken,
          Origin: 'http://evil.example.com'
        },
        body: JSON.stringify({ themeMode: 'eva' })
      })
      assert.equal(evilOrigin.status, 403)

      // 7. Valid loopback mutation -> 200
      const okPost = await fetch(`${base}/api/theme`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HQ-Token': runtime.wallToken,
          'Sec-Fetch-Site': 'same-origin',
          Origin: `http://127.0.0.1:${runtime.wallPort}`
        },
        body: JSON.stringify({ themeMode: 'eva' })
      })
      assert.equal(okPost.status, 200)
      const postJson = (await okPost.json()) as { ok: boolean; themeMode: string }
      assert.equal(postJson.ok, true)
      assert.equal(postJson.themeMode, 'eva')

      // 8. saveVideo extension jail & stopWorker strict confirm === true & invalid assignTarget
      const badVid = (await runtime.handleRpc('hq3d.saveVideo', {
        base64: Buffer.from('echo pwned').toString('base64'),
        filename: '../../evil.sh'
      })) as { saved: boolean; error?: string }
      assert.equal(badVid.saved, false)

      const dotVid = (await runtime.handleRpc('hq3d.saveVideo', {
        base64: Buffer.from('echo pwned').toString('base64'),
        filename: '.bashrc'
      })) as { saved: boolean; error?: string }
      assert.equal(dotVid.saved, false)

      const stopStr = (await runtime.handleRpc('hq3d.stopWorker', {
        dispatchId: 'ctx_1234',
        confirm: 'false'
      })) as { ok: boolean }
      assert.equal(stopStr.ok, false)

      const badAssign = (await runtime.handleRpc('hq3d.compileSculta', {
        code: 'b = box(1,1,1) | mat("m", color=(0.5,0.5,0.5))',
        assignTarget: { kind: 'bot', id: 'nonexistent-bot' }
      })) as { ok: boolean; error?: string }
      assert.equal(badAssign.ok, false)

      const bpSrc = (await runtime.handleRpc('hq3d.getBlueprintSource', {
        blueprintId: 'nerv-magi-core'
      })) as { ok: boolean; code?: string }
      assert.equal(bpSrc.ok, true)
      assert.ok(bpSrc.code?.includes('magi_triad'))

      // Direct unit check on isTrustedLoopbackMutation
      const fakeReq = {
        socket: { remoteAddress: '10.0.0.5' },
        headers: { 'x-hq-token': runtime.wallToken }
      } as unknown as http.IncomingMessage
      assert.equal(isTrustedLoopbackMutation(fakeReq, runtime.wallToken, runtime.wallPort), false)
    } finally {
      await runtime.dispose()
      await fs.rm(tmpBots, { recursive: true, force: true })
    }
  })

  it('unwraps Orca CLI .result envelope, classifies Bots with members:[] as Bots, and enforces CLI flag/validation safety', async () => {
    // 1. Envelope unwrapping
    assert.deepEqual(unwrapOrcaCliEnvelope({ id: '1', ok: true, result: { bots: [{ name: 'a' }] } }), {
      bots: [{ name: 'a' }]
    })
    assert.deepEqual(unwrapOrcaCliEnvelope({ bots: [{ name: 'b' }] }), { bots: [{ name: 'b' }] })

    // 2. Bot with members: [] must be Bot (not Group); group-* must be Group
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-botcls-'))
    await fs.mkdir(path.join(tmpBots, 'real-bot'), { recursive: true })
    await fs.mkdir(path.join(tmpBots, 'teammate-bot'), { recursive: true })
    await fs.mkdir(path.join(tmpBots, 'group-ops'), { recursive: true })
    await fs.writeFile(
      path.join(tmpBots, 'real-bot', 'bot.json'),
      JSON.stringify({ id: 'bot-real', name: 'real-bot', members: [] })
    )
    await fs.writeFile(
      path.join(tmpBots, 'teammate-bot', 'bot.json'),
      JSON.stringify({ id: 'bot-tm', name: 'teammate-bot', members: [{ id: 'human-1' }] })
    )
    await fs.writeFile(
      path.join(tmpBots, 'group-ops', 'bot.json'),
      JSON.stringify({ id: 'grp-ops', name: 'Ops Group', members: ['real-bot'] })
    )

    const recordedCalls: Array<{ file: string; args: readonly string[] }> = []
    const svc = new OrcaKernelService({
      botsDir: tmpBots,
      globalSkillsDirs: [],
      mcpConfigPaths: [],
      orcaBin: '/usr/local/bin/orca',
      rexBin: '/usr/local/bin/rex',
      wikiBin: '/usr/local/bin/llm-wiki',
      execFn: async (file, args) => {
        recordedCalls.push({ file, args })
        if (file === '/usr/local/bin/orca' && args[0] === 'mcp') {
          return { stdout: '{"id":"req-1","ok":true,"result":{"servers":[{"name":"env-mcp"}]}}', stderr: '' }
        }
        return { stdout: '{"results":[]}', stderr: '' }
      }
    })

    const { bots, groups } = await svc.discoverLocalBotsAndGroups()
    assert.equal(bots.length, 2)
    assert.ok(bots.some((b) => b.name === 'real-bot'))
    assert.ok(bots.some((b) => b.name === 'teammate-bot'))
    assert.equal(groups.length, 1)
    assert.equal(groups[0].name, 'Ops Group')

    const unwrappedMcp = (await svc.runOrcaJson(['mcp', 'list', '--json'])) as { servers?: Array<{ name: string }> }
    assert.equal(unwrappedMcp?.servers?.[0]?.name, 'env-mcp')

    // 3. CLI flag injection & fail-closed checks
    const badCwd = await svc.handleRexAction({ action: 'launchTerm', cwd: '/tmp/ok;rm -rf /' }, {})
    assert.equal(badCwd.ok, false)

    const badDec = await svc.handleRexAction(
      { action: 'sendDecision', blockId: 'blk_1', decision: 'custom', text: '   ' },
      {}
    )
    assert.equal(badDec.ok, false)

    const badAgent = await svc.proposeNewBot({ name: 'good-bot', purpose: 'Test', agent: '--evil-flag' })
    assert.equal(badAgent.ok, false)

    await svc.queryWiki({ action: 'search', query: '--inject' }, 'hub-1')
    const wikiCall = recordedCalls.find((c) => c.file === '/usr/local/bin/llm-wiki' && c.args[0] === 'search')
    assert.ok(wikiCall)
    assert.ok(wikiCall.args.includes('--'), 'llm-wiki search must separate positional query with --')

    await svc.handleRexAction({ action: 'sendDecision', blockId: 'blk_1', decision: 'approve' }, {})
    const rexCall = recordedCalls.find((c) => c.file === '/usr/local/bin/rex' && c.args.includes('send'))
    assert.ok(rexCall)
    assert.ok(rexCall.args.includes('--'), 'rex send must separate text with --')

    // 4. Rex tokenSavingsPct is null with 0 captures, computed truthfully with captures
    const noCapOverview = buildRexFleetOverview('on', [{
      id: 'local', label: 'local', role: 'Local', endpoint: '127.0.0.1', online: true,
      isControlPlane: true, activeWorkers: 0, totalWorkspaces: 0, specs: '', metrics: null,
      rex: {
        available: true, sessionCount: 1, blockCount: 1, latencyMs: 12,
        restoreTrustedCount: 1, restoreTotalCount: 1, restorePct: 100,
        oscCounts: { working: 0, blocked: 0, done: 0, error: 0 },
        blocks: [{ blockId: 'b1', sessionId: 's1', label: 'sh' }]
      }
    }], null)
    assert.equal(noCapOverview?.tokenSavingsPct, null)

    const capOverview = buildRexFleetOverview('on', [{
      id: 'local', label: 'local', role: 'Local', endpoint: '127.0.0.1', online: true,
      isControlPlane: true, activeWorkers: 0, totalWorkspaces: 0, specs: '', metrics: null,
      rex: {
        available: true, sessionCount: 1, blockCount: 1, latencyMs: 12,
        restoreTrustedCount: 1, restoreTotalCount: 1, restorePct: 100,
        oscCounts: { working: 0, blocked: 0, done: 0, error: 0 },
        blocks: [{ blockId: 'b1', sessionId: 's1', label: 'sh', rawBytes: 1000, tailBytes: 250 }]
      }
    }], null)
    assert.equal(capOverview?.tokenSavingsPct, 75)

    await fs.rm(tmpBots, { recursive: true, force: true })
  })
})

describe('6. R2 Real-Fleet Polish: Bot Names With Spaces, Multi-Squad Clustering, Wiki Auto-Detect & Fail-Closed MCP', () => {
  it('validates printable Bot names with spaces while rejecting flag injection, shell meta, control chars, and traversal', () => {
    assert.equal(isValidBotName('HQ Copilot'), true)
    assert.equal(isValidBotName('Alpha Leader'), true)
    assert.equal(isValidBotName('Gamma Product'), true)
    assert.equal(isValidBotName('a'), true)

    assert.equal(isValidBotName(''), false)
    assert.equal(isValidBotName('   '), false)
    assert.equal(isValidBotName('-flag-bot'), false)
    assert.equal(isValidBotName('bot;rm -rf /'), false)
    assert.equal(isValidBotName('bot$(id)'), false)
    assert.equal(isValidBotName('foo..bar'), false)
    assert.equal(isValidBotName('line\nbreak'), false)
    assert.equal(isValidBotName('HQ Copilot\n'), false)
    assert.equal(isValidBotName('\tHQ Copilot'), false)
    assert.equal(isValidBotName('HQ\rCopilot'), false)
    assert.equal(isValidBotName('HQ\0Copilot'), false)
  })

  it('classifies inferBotRole from name first and preserves Gundam x EVA diversity across group-*-team Squads', () => {
    assert.equal(inferBotRole('Alpha Leader', 'follows standard-delivery-workflow'), 'leader')
    assert.equal(inferBotRole('Beta QA', 'supports delivery'), 'qa')
    assert.equal(inferBotRole('HQ Copilot', 'general assistant'), 'copilot')
    assert.equal(inferBotRole('Runner Unit', 'Handles delivery and builds'), 'delivery')

    assert.equal(defaultBlueprintForRole('copilot', 'hybrid'), 'gundam-command')
    assert.equal(defaultBlueprintForRole('leader', 'hybrid'), 'eva-unit-01')
    assert.equal(defaultBlueprintForRole('delivery', 'hybrid'), 'gundam-assault')
    assert.equal(defaultBlueprintForRole('qa', 'hybrid'), 'eva-unit-00')
    assert.equal(defaultBlueprintForRole('product', 'hybrid'), 'orbital-support')

    const makeBot = (id: string, name: string, purpose = ''): BotNodeInfo => {
      const role = inferBotRole(name, purpose)
      return {
        id,
        dirName: id,
        name,
        shortName: name.slice(0, 14),
        squadId: 'squad-command',
        squadName: 'Command Wing',
        role,
        botHost: 'local',
        primaryHost: 'local',
        targetHosts: [],
        agent: 'codex',
        state: 'idle',
        chatsCount: 0,
        workspaceId: null,
        workspacePath: null,
        activeDispatchCount: 0,
        activeSessionTitle: null,
        activeToolName: null,
        lastActivityAt: null,
        needsYouCount: 0,
        needsYouSummary: null,
        progressPct: null,
        blueprintId: defaultBlueprintForRole(role, 'hybrid')
      }
    }

    const bots: BotNodeInfo[] = [
      makeBot('b1', 'HQ Copilot'),
      makeBot('b2', 'Ops copilot'),
      makeBot('b3', 'Alpha Leader', 'follows standard-delivery-workflow'),
      makeBot('b4', 'Alpha Delivery'),
      makeBot('b5', 'Beta Delivery', 'delivery bot'),
      makeBot('b6', 'Gamma Product', 'follows standard-delivery-workflow'),
      makeBot('b7', 'Delta QA'),
      makeBot('b8', 'Epsilon Dev'),
      makeBot('b9', 'Epsilon Release')
    ]

    const groups = [
      { dirName: 'group-alpha-team', botId: 'g-alpha', name: 'group-alpha-team', agent: 'codex', purpose: '', isGroup: true, members: [], memoryLines: 0, hasSoul: false, skillCount: 0 },
      { dirName: 'group-beta-xp-team', botId: 'g-beta', name: 'group-beta-xp-team', agent: 'codex', purpose: '', isGroup: true, members: [], memoryLines: 0, hasSoul: false, skillCount: 0 },
      { dirName: 'group-gamma-team', botId: 'g-gamma', name: 'group-gamma-team', agent: 'codex', purpose: '', isGroup: true, members: [], memoryLines: 0, hasSoul: false, skillCount: 0 },
      { dirName: 'group-delta-team', botId: 'g-delta', name: 'group-delta-team', agent: 'codex', purpose: '', isGroup: true, members: [], memoryLines: 0, hasSoul: false, skillCount: 0 },
      { dirName: 'group-test-empty', botId: 'g-empty', name: 'group-test-empty', agent: 'codex', purpose: '', isGroup: true, members: [], memoryLines: 0, hasSoul: false, skillCount: 0 }
    ]

    const svc = new OrcaKernelService({ orcaBin: null, rexBin: null, wikiBin: null })
    const squads = svc.deriveInitialSquads(bots, groups, [], 'hybrid')

    // Empty group-test-empty must be skipped
    assert.equal(squads.some((s) => s.groupDir === 'group-test-empty'), false)
    assert.equal(squads.find((s) => s.id === 'squad-command')?.color, 'cyan')
    assert.equal(squads.find((s) => s.groupDir === 'group-alpha-team')?.name, 'Alpha Squad')
    assert.equal(squads.find((s) => s.groupDir === 'group-beta-xp-team')?.name, 'Beta Squad')
    assert.equal(squads.find((s) => s.groupDir === 'group-gamma-team')?.name, 'Gamma Squad')
    assert.equal(squads.find((s) => s.groupDir === 'group-delta-team')?.name, 'Delta Squad')
    assert.equal(squads.find((s) => s.id === 'sq-epsilon')?.botIds.length, 2)

    // Distinct colors across Squads
    const colors = squads.map((s) => s.color)
    assert.equal(new Set(colors).size, colors.length)

    // Per-role Gundam/EVA diversity preserved when overrideBlueprint is false
    const applied = svc.applySquadsToBots(bots, squads)
    assert.equal(applied.find((b) => b.id === 'b1')?.blueprintId, 'gundam-command')
    assert.equal(applied.find((b) => b.id === 'b3')?.blueprintId, 'eva-unit-01')
    assert.equal(applied.find((b) => b.id === 'b4')?.blueprintId, 'gundam-assault')
    assert.equal(applied.find((b) => b.id === 'b7')?.blueprintId, 'eva-unit-00')
    assert.equal(applied.find((b) => b.id === 'b9')?.blueprintId, 'orbital-support')

    // Explicit manageSquad('setBlueprint') sets overrideBlueprint: true and overrides squad chassis
    const alphaSq = squads.find((s) => s.groupDir === 'group-alpha-team')!
    const mut = svc.applySquadMutation(squads, { action: 'setBlueprint', squadId: alphaSq.id, blueprintId: 'eva-unit-00' }, 'hybrid')
    assert.equal(mut.ok, true)
    assert.equal(mut.squads.find((s) => s.id === alphaSq.id)?.overrideBlueprint, true)
    const overridden = svc.applySquadsToBots(bots, mut.squads)
    assert.equal(overridden.find((b) => b.id === 'b3')?.blueprintId, 'eva-unit-00')
    assert.equal(overridden.find((b) => b.id === 'b4')?.blueprintId, 'eva-unit-00')
    // Other squads still keep their per-role diversity
    assert.equal(overridden.find((b) => b.id === 'b1')?.blueprintId, 'gundam-command')
  })

  it('prioritizes LLM Wiki Hub over RSI Hub in autoDetectWikiHubId and fails closed on invalid botName in actMcp', async () => {
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-r2-'))
    await fs.mkdir(path.join(tmpBots, 'alpha-bot'), { recursive: true })
    await fs.mkdir(path.join(tmpBots, 'beta-bot'), { recursive: true })
    await fs.writeFile(
      path.join(tmpBots, 'alpha-bot', 'MEMORY.md'),
      '# Memory\n- RSI Hub: 11111111-1111-1111-1111-111111111111\n',
      'utf8'
    )
    await fs.writeFile(
      path.join(tmpBots, 'beta-bot', 'MEMORY.md'),
      '# Memory\n- LLM Wiki Hub: 22222222-2222-2222-2222-222222222222\n',
      'utf8'
    )

    const recorded: Array<readonly string[]> = []
    const svc = new OrcaKernelService({
      botsDir: tmpBots,
      globalSkillsDirs: [],
      mcpConfigPaths: [],
      orcaBin: '/usr/local/bin/orca',
      rexBin: null,
      wikiBin: null,
      execFn: async (_file, args) => {
        recorded.push(args)
        return { stdout: '{}', stderr: '' }
      }
    })

    const detected = await svc.autoDetectWikiHubId()
    assert.equal(detected, '22222222-2222-2222-2222-222222222222')

    // actMcp fails closed on invalid botName
    const badMcp = await svc.actMcp({ action: 'connect', name: 'notion', botName: '; rm -rf /' })
    assert.equal(badMcp.ok, false)
    assert.equal(badMcp.detail, 'Invalid botName')
    assert.equal(recorded.length, 0)

    // actMcp, openBotChat, and manageItem accept space-separated Bot names via execFile argv
    const okMcp = await svc.actMcp({ action: 'connect', name: 'notion', botName: 'HQ Copilot' })
    assert.equal(okMcp.ok, true)
    assert.deepEqual(recorded[0], ['bot', 'tools', 'connect', '--bot', 'HQ Copilot', '--', 'notion'])

    const okChat = await svc.openBotChat('Alpha Leader')
    assert.equal(okChat.opened, true)
    assert.deepEqual(recorded[1], ['bot', 'chats', 'open', '--bot', 'Alpha Leader', '--focus'])

    await fs.rm(tmpBots, { recursive: true, force: true })
  })
})

describe('7. v0.2.0 Sculta CAD Studio & Multi-Host / Active-Bot Telemetry', () => {
  it('supports Sculta CAD Studio lint, features, tx checkpoint/undo/rollback/reset, quad PNG, SVG, spec, and unit-aware exports', async () => {
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-studio-'))
    const kernel = new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null })
    const runtime = new CyberHq3dRuntime(null, { kernel, cli: async () => null, rexBin: null })

    try {
      const flangeSrc = (await runtime.handleRpc('hq3d.getBlueprintSource', { presetId: 'flange-5hole' })) as {
        ok: boolean
        code?: string
        unit?: string
      }
      assert.equal(flangeSrc.ok, true)
      assert.equal(flangeSrc.unit, 'mm')
      assert.ok(flangeSrc.code?.includes('revolve'))

      // Eval + lint + features + syncStatus
      const evalRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'eval',
        studioId: 'test-studio',
        code: flangeSrc.code,
        strict: true,
        unit: 'mm'
      })) as {
        ok: boolean
        lint?: { clean: boolean }
        sync?: { rev: number; parts: number }
        features?: { features?: { cylinders?: unknown[]; planes?: unknown[] } }
        glbBase64?: string
      }
      assert.equal(evalRes.ok, true)
      assert.equal(evalRes.lint?.clean, true)
      assert.ok((evalRes.sync?.rev ?? 0) >= 1)
      assert.ok((evalRes.features?.features?.cylinders?.length ?? 0) >= 1)
      assert.ok(evalRes.glbBase64)

      // Explicit features lookup
      const featRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'features',
        studioId: 'test-studio',
        part: 'flange'
      })) as { ok: boolean; features?: { part: string } }
      assert.equal(featRes.ok, true)
      assert.equal(featRes.features?.part, 'flange')

      // Transactions: checkpoint -> second eval -> undo -> rollback -> reset
      const ckptRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'tx',
        studioId: 'test-studio',
        txAction: 'checkpoint',
        tag: 'default'
      })) as { ok: boolean; txMessage?: string }
      assert.equal(ckptRes.ok, true)
      assert.ok(ckptRes.txMessage?.includes('checkpoint'))

      const eval2 = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'eval',
        studioId: 'test-studio',
        code: 'cap = box(10, 10, 4, z0=0) | bevel(top_rim, 0.5, segs=2)',
        strict: true,
        unit: 'mm'
      })) as { ok: boolean; sync?: { last_part: string | null } }
      assert.equal(eval2.ok, true)
      assert.equal(eval2.sync?.last_part, 'cap')

      const undoRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'tx',
        studioId: 'test-studio',
        txAction: 'undo'
      })) as { ok: boolean; sync?: { last_part: string | null } }
      assert.equal(undoRes.ok, true)
      assert.equal(undoRes.sync?.last_part, 'flange')

      const rbRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'tx',
        studioId: 'test-studio',
        txAction: 'rollback',
        tag: 'default'
      })) as { ok: boolean; sync?: { last_part: string | null } }
      assert.equal(rbRes.ok, true)

      // Quad PNG + SVG Blueprint
      const pngRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'renderPng',
        studioId: 'test-studio',
        view: 'quad',
        size: 512
      })) as { ok: boolean; pngBase64?: string }
      assert.equal(pngRes.ok, true)
      const pngBytes = Buffer.from(pngRes.pngBase64 || '', 'base64')
      assert.equal(pngBytes[0], 0x89)
      assert.equal(pngBytes[1], 0x50)

      const svgRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'renderSvg',
        studioId: 'test-studio'
      })) as { ok: boolean; svg?: string }
      assert.equal(svgRes.ok, true)
      assert.ok(svgRes.svg?.includes('<svg'))

      // Spec & SpecTopic
      const coreSpec = (await runtime.handleRpc('hq3d.studioSpec', { topic: 'core' })) as { ok: boolean; spec: string }
      assert.equal(coreSpec.ok, true)
      assert.ok(coreSpec.spec.includes('Sculta-Pipe'))
      const deformSpec = (await runtime.handleRpc('hq3d.studioSpec', { topic: 'deform' })) as { ok: boolean; spec: string }
      assert.equal(deformSpec.ok, true)
      assert.ok(deformSpec.spec.includes('solidify'))
      const badSpec = (await runtime.handleRpc('hq3d.studioSpec', { topic: 'nonexistent' })) as { ok: boolean }
      assert.equal(badSpec.ok, false)

      // Unit-aware 3MF & OBJ exports
      const out3mf = (await runtime.handleRpc('hq3d.exportSculta', {
        code: flangeSrc.code,
        format: '3mf',
        unit: 'mm',
        strict: true
      })) as { ok: boolean; dataBase64?: string; mimeType?: string }
      assert.equal(out3mf.ok, true)
      assert.equal(out3mf.mimeType, 'model/3mf')
      assert.ok(Buffer.from(out3mf.dataBase64 || '', 'base64').byteLength > 100)

      const outObj = (await runtime.handleRpc('hq3d.exportSculta', {
        code: flangeSrc.code,
        format: 'obj',
        unit: 'mm',
        strict: true
      })) as { ok: boolean; dataBase64?: string }
      assert.equal(outObj.ok, true)
      assert.ok(Buffer.from(outObj.dataBase64 || '', 'base64').toString('utf8').includes('v '))

      // Reset studio session
      const resetRes = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'tx',
        studioId: 'test-studio',
        txAction: 'reset'
      })) as { ok: boolean; invariants?: { partCount: number } }
      assert.equal(resetRes.ok, true)
      assert.equal(resetRes.invariants?.partCount, 0)
    } finally {
      await runtime.dispose()
      await fs.rm(tmpBots, { recursive: true, force: true })
    }
  })

  it('discovers multi-source Hosts without duplicating local and detects active Bots from worktree ps & bot work list', async () => {
    const hosts = discoverHostDescriptors({
      localHostname: 'workstation-a.local',
      rawEnvs: [{ id: 'env-1', name: 'host-alpha', status: 'connected' }],
      rawHosts: [
        { kind: 'local', id: 'local', name: 'this machine', machineName: 'workstation-a' },
        { kind: 'ssh', id: 'ssh:gpu-node', name: 'gpu-node', machineName: 'gpu-node', platform: 'linux', connected: true },
        { kind: 'paired', id: 'host-alpha', name: 'host-alpha', connected: true }
      ],
      botClients: [
        { name: 'workstation-a', onClient: 'c0' },
        { name: 'host-beta', onClient: 'c1' }
      ],
      unreachableClients: ['host-gamma'],
      discoveredRexHosts: [{ label: 'gpu-node', endpointHost: 'gpu-node.internal' }],
      sshTargets: { 'host-delta': 'ops@host-delta.internal' },
      hubRelays: {}
    })

    const ids = hosts.map((h) => h.id)
    assert.equal(ids.includes('workstation-a'), false, 'local hostname must not duplicate local host')
    assert.ok(ids.includes('host-alpha'))
    assert.ok(ids.includes('gpu-node'))
    assert.ok(ids.includes('host-beta'))
    assert.ok(ids.includes('host-gamma'))
    assert.ok(ids.includes('host-delta'))
    assert.equal(hosts.filter((h) => h.id === 'gpu-node').length, 1, 'ssh + rex host must merge into 1 entry')
    assert.equal(hosts.find((h) => h.id === 'host-alpha')?.canQueryEnvCli, true)
    assert.equal(hosts.find((h) => h.id === 'gpu-node')?.canQueryEnvCli, false)

    // Verify worktree ps active agent & bot work list active dispatch detection
    const psAct = extractWorktreeAgentActivity({
      bot: 'Pilot Unit',
      botHome: true,
      status: 'working',
      agents: [{ agentType: 'antigravity', state: 'working', taskTitle: 'Inspect CAD scene', toolName: 'execute' }]
    })
    assert.equal(psAct.active, true)
    assert.equal(psAct.title, 'Inspect CAD scene')
    assert.equal(psAct.toolName, 'execute')

    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-active-bot-'))
    await fs.mkdir(path.join(tmpBots, 'pilot-unit'), { recursive: true })
    await fs.mkdir(path.join(tmpBots, 'build-unit'), { recursive: true })
    await fs.writeFile(path.join(tmpBots, 'pilot-unit', 'bot.json'), JSON.stringify({ id: 'b-pilot', name: 'Pilot Unit', agent: 'codex' }))
    await fs.writeFile(path.join(tmpBots, 'build-unit', 'bot.json'), JSON.stringify({ id: 'b-build', name: 'Build Unit', agent: 'codex' }))

    const kernel = new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null })
    const runtime = new CyberHq3dRuntime(null, {
      kernel,
      rexBin: null,
      cli: async (args) => {
        if (args[0] === 'environment' && args[1] === 'list') return { environments: [] }
        if (args[0] === 'host' && args[1] === 'list') {
          return {
            hosts: [
              { kind: 'local', id: 'local', name: 'this machine' },
              { kind: 'ssh', id: 'ssh:remote-box', name: 'remote-box', machineName: 'remote-box', connected: true, platform: 'linux' }
            ]
          }
        }
        if (args[0] === 'bot' && args[1] === 'list') return { bots: [], clients: [{ name: 'paired-client', bots: [] }] }
        if (args[0] === 'worktree' && args[1] === 'ps') {
          return {
            worktrees: [
              {
                worktreeId: 'ws-pilot',
                path: path.join(tmpBots, 'pilot-unit'),
                bot: 'Pilot Unit',
                botHome: true,
                status: 'working',
                agents: [{ state: 'working', taskTitle: 'Coordinate fleet', toolName: 'orchestrate' }]
              }
            ]
          }
        }
        if (args[0] === 'bot' && args[1] === 'work' && args[4] === 'Build Unit') {
          return { items: [{ dispatchId: 'disp_build', state: 'working', title: 'Compile firmware' }] }
        }
        if (args[0] === 'orchestration' && args[1] === 'worker-list') return { workers: [] }
        return null
      }
    })

    try {
      const snap = await runtime.refreshSnapshot()
      assert.ok(snap.hosts.length >= 3, 'should include local + ssh remote-box + paired-client')
      assert.equal(snap.bots.find((b) => b.name === 'Pilot Unit')?.state, 'working')
      assert.equal(snap.bots.find((b) => b.name === 'Pilot Unit')?.activeSessionTitle, 'Coordinate fleet')
      assert.equal(snap.bots.find((b) => b.name === 'Build Unit')?.state, 'working')
      assert.equal(snap.bots.find((b) => b.name === 'Build Unit')?.activeSessionTitle, 'Compile firmware')
      assert.equal(snap.summary.workingBots, 2)
    } finally {
      await runtime.dispose()
      await fs.rm(tmpBots, { recursive: true, force: true })
    }
  })

  it('prevents Studio preset switch corruption, preserves single-part inst() exports, and returns clean bundle GLBs', async () => {
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-r1-studio-'))
    const kernel = new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null })
    const runtime = new CyberHq3dRuntime(null, { kernel, cli: async () => null, rexBin: null })
    try {
      const gundamCode = renderBlueprintScript('gundam-command', '#00f0ff')
      const flangeCode = renderShowcasePresetScript('flange-5hole')!

      const eval1 = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'eval',
        studioId: 'preset-switch-test',
        code: gundamCode,
        unit: 'm',
        strict: true
      })) as { ok: boolean; parts?: Record<string, unknown> }
      assert.equal(eval1.ok, true)
      assert.ok(eval1.parts && 'leg_l' in eval1.parts)

      // Preset switch with replace: true must reset previous multi-part & inst() state cleanly
      const eval2 = (await runtime.handleRpc('hq3d.studioAction', {
        action: 'eval',
        studioId: 'preset-switch-test',
        code: flangeCode,
        unit: 'mm',
        strict: true,
        replace: true
      })) as { ok: boolean; parts?: Record<string, unknown>; lint?: { clean: boolean } }
      assert.equal(eval2.ok, true)
      assert.deepEqual(Object.keys(eval2.parts || {}), ['flange'])
      assert.equal(eval2.lint?.clean, true)

      // Single-part + inst(...) must retain instances in both compileScriptToGlb & studioAction eval
      const singleWithInst = `
_fin = box(0.2, 0.2, 0.6) | bevel(sharp, 0.02) | mat("fin_mat", color=(0.1, 0.8, 1.0), metallic=0.8)
fins = inst(_fin, at=[(-1.0, 0.0, 0.0), (0.0, 0.0, 0.0), (1.0, 0.0, 0.0)], group="demo/fins")
main = cyl(0.3, 0.4, z0=0) | bevel(top_rim, 0.02) | move(3.0, 0.0, 0.0) | mat("base_mat", color=(0.5, 0.6, 0.7), metallic=0.8)
`.trim()
      const singleOnly = `main = cyl(0.3, 0.4, z0=0) | bevel(top_rim, 0.02) | move(3.0, 0.0, 0.0) | mat("base_mat", color=(0.5, 0.6, 0.7), metallic=0.8)`
      const withInst = `
_fin = box(0.2, 0.2, 0.6) | bevel(sharp, 0.02) | mat("fin_mat", color=(0.1, 0.8, 1.0), metallic=0.8)
fins = inst(_fin, at=[(-1.0, 0.0, 0.0), (0.0, 0.0, 0.0), (1.0, 0.0, 0.0)], group="demo/fins")
`.trim()
      const sculta = new ScultaKernel()
      const plainGlb = await sculta.compileScriptToGlb(singleOnly, { strict: true })
      const instGlb = await sculta.compileScriptToGlb(singleWithInst, { strict: true })
      assert.ok(instGlb.glb.byteLength > plainGlb.glb.byteLength)
      const instJsonChunkLen = Buffer.from(instGlb.glb).readUInt32LE(12)
      const instGltfText = Buffer.from(instGlb.glb).subarray(20, 20 + instJsonChunkLen).toString('utf8')
      const instGltf = JSON.parse(instGltfText) as { nodes?: unknown[] }
      assert.ok((instGltf.nodes?.length || 0) >= 4, 'single-part + inst() GLB must retain main part and all 3 instances')

      // hq3d.getModelBundle batch RPC & 192 KiB bounded multi-batch reassembly
      const bundleSpecs = [
        { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00' },
        { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff' },
        { blueprintId: 'worker-pod', colorHex: '#00ff9d' },
        { blueprintId: 'squad-beacon', colorHex: '#00f0ff' }
      ]
      const collectedModels: Record<string, { ok: boolean; glbBase64?: string; chunkRequired?: boolean; sha256?: string; totalBytes?: number; chunkSize?: number }> = {}
      let queue = [...bundleSpecs]
      let batches = 0
      while (queue.length > 0 && batches < 8) {
        batches += 1
        const res = (await runtime.handleRpc('hq3d.getModelBundle', {
          specs: queue,
          maxBytes: 192 * 1024
        })) as { ok: boolean; models: typeof collectedModels; truncated?: boolean }
        assert.equal(res.ok, true)
        assert.ok(Buffer.byteLength(JSON.stringify(res), 'utf8') < 192 * 1024, 'model bundle must stay strictly under 192 KiB')
        Object.assign(collectedModels, res.models)
        queue = queue.filter((sp) => !Object.hasOwn(res.models, `bp:${sp.blueprintId}:${sp.colorHex}`))
        if (!res.truncated) break
      }
      assert.equal(queue.length, 0)
      for (const sp of bundleSpecs) {
        const entry = collectedModels[`bp:${sp.blueprintId}:${sp.colorHex}`]
        assert.equal(entry?.ok, true)
        assertValidGlb(Buffer.from(entry?.glbBase64 || '', 'base64'))
      }
    } finally {
      await runtime.dispose()
      await fs.rm(tmpBots, { recursive: true, force: true })
    }
  })

  it('maintains deterministic snap.hosts order under out-of-order async timing and extracts ssh:// Rex endpoints + ORCA_CLI_COMMAND', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-r1-tel-'))
    const prevEnv = process.env.ORCA_CLI_COMMAND
    try {
      // Test ORCA_CLI_COMMAND resolution
      const fakeOrca = path.join(tmpDir, 'orca-custom')
      await fs.writeFile(fakeOrca, '#!/bin/sh\necho "{}"\n', { mode: 0o755 })
      process.env.ORCA_CLI_COMMAND = fakeOrca
      assert.equal(await resolveBin('orca'), fakeOrca)

      // Test ssh:// extraction in discoverRexHosts + discoverHostDescriptors
      const fakeRex = path.join(tmpDir, 'rex-mock')
      const mockJson = JSON.stringify({
        hosts: [
          { host: { label: 'gpu-rig', endpoints: ['http://gpu-rig.local:7501', 'ssh://ops@10.20.30.40:22'] } },
          { host: { label: 'laptop-box', endpoints: ['ssh://dev@laptop-box.example.net'] } }
        ]
      })
      await fs.writeFile(fakeRex, `#!/bin/sh\necho '${mockJson}'\n`, { mode: 0o755 })
      const rexHosts = await discoverRexHosts(fakeRex)
      assert.equal(rexHosts.find((h) => h.label === 'gpu-rig')?.sshTarget, 'ops@10.20.30.40')
      assert.equal(rexHosts.find((h) => h.label === 'laptop-box')?.sshTarget, 'dev@laptop-box.example.net')

      const merged = discoverHostDescriptors({
        localHostname: 'control-node.local',
        rawEnvs: [{ id: 'e1', name: 'gpu-rig', status: 'connected' }],
        rawHosts: [],
        discoveredRexHosts: rexHosts,
        sshTargets: {},
        hubRelays: {}
      })
      assert.equal(merged.find((h) => h.id === 'gpu-rig')?.sshTarget, 'ops@10.20.30.40')

      // Deterministic host order when first host resolves slower than third host
      const tmpBots = path.join(tmpDir, 'bots')
      await fs.mkdir(tmpBots, { recursive: true })
      const kernel = new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null })
      const runtime = new CyberHq3dRuntime(null, {
        kernel,
        rexBin: null,
        cli: async (args) => {
          if (args[0] === 'environment' && args[1] === 'list') {
            return {
              environments: [
                { id: 'e-a', name: 'host-slow', status: 'connected' },
                { id: 'e-b', name: 'host-mid', status: 'connected' },
                { id: 'e-c', name: 'host-fast', status: 'connected' }
              ]
            }
          }
          if (args[0] === 'host' && args[1] === 'list') return { hosts: [] }
          if (args[0] === 'bot' && args[1] === 'list') return { bots: [] }
          if (args[0] === 'worktree' && args[1] === 'ps') return { worktrees: [] }
          if (args[0] === 'orchestration' && args[1] === 'worker-list') {
            const envIdx = args.indexOf('--environment')
            const envName = envIdx >= 0 ? args[envIdx + 1] : ''
            if (envName === 'host-slow') await new Promise((r) => setTimeout(r, 45))
            if (envName === 'host-mid') await new Promise((r) => setTimeout(r, 20))
            return { workers: [] }
          }
          return null
        }
      })
      try {
        const snap = await runtime.refreshSnapshot()
        assert.deepEqual(
          snap.hosts.map((h) => h.id),
          ['local', 'host-slow', 'host-mid', 'host-fast']
        )
      } finally {
        await runtime.dispose()
      }
    } finally {
      if (prevEnv === undefined) delete process.env.ORCA_CLI_COMMAND
      else process.env.ORCA_CLI_COMMAND = prevEnv
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('R2 polish: filters SSH aliases, deduplicates macOS clients, slims panel pushes <200KiB, resolves mission titles, and bundles host-carrier accents', async () => {
    // 1) Exclude git/VM SSH aliases & deduplicate paired macOS GUI client into existing mac env host
    const hosts = discoverHostDescriptors({
      localHostname: 'control-node.local',
      rawEnvs: [
        { id: 'env-mac', name: 'macbook-dev', status: 'connected' },
        { id: 'env-gpu', name: 'gpu-worker-01', status: 'connected' }
      ],
      rawHosts: [
        { name: 'github.com', kind: 'ssh', status: 'offline' },
        { name: 'gitlab.com', kind: 'ssh', status: 'offline' },
        { name: 'colima', kind: 'ssh', status: 'online' },
        { name: 'lima-default', kind: 'ssh', status: 'offline' },
        { name: 'stale-ssh-box', kind: 'ssh', status: 'offline' }
      ],
      botClients: [
        { id: 'client-1', name: 'Ops Laptop', platform: 'darwin', onClient: 'client-1', connected: true },
        { id: 'client-2', name: 'Ops MacBook', onClient: 'client-2', connected: true }
      ],
      discoveredRexHosts: [],
      sshTargets: {},
      hubRelays: {}
    })
    const hostIds = hosts.map((h) => h.id)
    assert.deepEqual(hostIds, ['macbook-dev', 'gpu-worker-01'])

    // 1b) sanitizeActiveTitle strips Orca mail envelopes & task preambles
    assert.equal(
      sanitizeActiveTitle('──── From: peer:peerconv_1\nTo: self\nSubject: Ship R3 telemetry polish\n\nBody lines here'),
      'Ship R3 telemetry polish'
    )
    assert.equal(
      sanitizeActiveTitle(
        'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.\n...\n=== TASK ===\n# R3 Final Surgical Fix (`feat/v020`, Item #1023)\n\nDetails'
      ),
      'R3 Final Surgical Fix (`feat/v020`, Item #1023)'
    )
    const psExtracted = extractWorktreeAgentActivity({
      workspaceId: 'wt-mail',
      path: '/tmp/wt-mail',
      status: 'working',
      agents: [
        {
          state: 'working',
          lastAsked: '──── From: peer:peerconv_abc\nSubject: Review PR #42 with token=sk-live-secret123456\n\nPlease review.'
        }
      ]
    })
    assert.equal(psExtracted.title?.startsWith('Review PR #42'), true)
    assert.equal(containsUnredactedSecret(psExtracted.title || ''), false)

    // 2) buildPanelPushSnapshot keeps bloated snapshots <200 KiB and triggers refreshRequired fallback above 220 KiB
    const makeWorker = (idx: number, state: WorkerNodeInfo['state']): WorkerNodeInfo => ({
      id: `w-${idx}`,
      title: `Worker task ${idx} ${'x'.repeat(180)}`,
      host: 'local',
      bot: null,
      parentBotWorkspaceId: null,
      squadId: 'core',
      agent: 'codex',
      state,
      branch: `feat/task-${idx}`,
      workspaceId: null,
      workspacePath: `/tmp/ws-${idx}`,
      sessionId: null,
      terminalId: null,
      dispatchId: null,
      sessionTitle: null,
      activeToolName: null,
      lastActivityAt: Date.now() - idx * 1000,
      progressPct: null,
      stalled: false
    })
    const workers: WorkerNodeInfo[] = [
      makeWorker(1, 'working'),
      makeWorker(2, 'permission'),
      ...Array.from({ length: 80 }, (_, idx) => makeWorker(idx + 10, 'succeeded'))
    ]
    const bigLine = 'log-output-'.repeat(45)
    const bloatedSnap: Hq3dSnapshot = {
      generatedAt: 1700000000000,
      controlHostId: 'local',
      controlHostLabel: 'control-node',
      themeMode: 'hybrid',
      hosts: [
        {
          id: 'local',
          label: 'control-node',
          role: 'Control Plane',
          endpoint: 'local',
          online: true,
          isControlPlane: true,
          activeWorkers: 1,
          totalWorkspaces: 2,
          specs: 'Apple Silicon',
          metrics: null,
          rex: {
            available: true,
            version: '0.1.0',
            sessionCount: 1,
            blockCount: 40,
            restoreTrustedCount: 1,
            restoreTotalCount: 1,
            oscCounts: { working: 1, blocked: 0, done: 0, error: 0 },
            blocks: Array.from({ length: 40 }, (_, i) => ({
              blockId: `blk-${i}`,
              sessionId: 'sess-1',
              sessionLabel: 'main',
              label: `block-${i}`,
              host: 'local',
              agent: 'codex',
              cwd: '/tmp',
              oscState: i === 0 ? 'working' : 'idle',
              oscKind: null,
              oscProgress: null,
              oscApp: null,
              oscTitle: null,
              oscMsg: null,
              lastLine: bigLine,
              tailLines: Array.from({ length: 12 }, () => bigLine),
              updatedAt: 1700000000000
            }))
          }
        }
      ],
      bots: [],
      squads: [],
      workers,
      needsYou: [],
      opsFeed: Array.from({ length: 80 }, (_, i) => ({
        id: `op-${i}`,
        ts: 1700000000000 - i,
        severity: 'info' as const,
        category: 'job' as const,
        message: `Event ${i} ${'z'.repeat(180)}`
      })),
      rex: {
        mode: 'auto',
        rexAvailable: true,
        enabledHosts: 1,
        totalHosts: 1,
        totalSessions: 1,
        totalBlocks: 40,
        avgLatencyMs: 12,
        maxLatencyMs: 12,
        restoreTrustedCount: 1,
        restoreTotalCount: 1,
        restorePct: 100,
        oscCounts: { working: 1, blocked: 0, done: 0, error: 0 },
        tokenSavingsPct: null,
        hosts: []
      },
      rsiEval: null,
      knowledgeOrbit: {
        wiki: { available: false, hubId: '', spaceCount: 0, pageCount: 0 },
        memory: { botCount: 0, totalLines: 0, overBudgetBots: 0, noteFilesCount: 0 },
        skills: { installedCount: 0, globalCount: 0, perBotCount: 0 },
        mcp: { globalCount: 0, perBotCount: 0, connectedCount: 0 }
      },
      blueprints: SCULTA_BLUEPRINTS,
      studioPresets: SCULTA_STUDIO_PRESETS,
      customModels: [],
      config: { wallUrl: null, llmWikiHubId: '', pollIntervalSec: 5, rexMode: 'auto' },
      summary: { totalBots: 0, workingBots: 0, onlineHosts: 1, totalHosts: 1, activeWorkers: 1, needsYouCount: 0, defcon: 3 }
    }
    const slim = buildPanelPushSnapshot(bloatedSnap) as unknown as Hq3dSnapshot
    const slimBytes = Buffer.byteLength(JSON.stringify(slim), 'utf8')
    assert.ok(slimBytes < 200 * 1024, `expected slim push < 200 KiB, got ${slimBytes}`)
    assert.equal(slim.workers.some((w) => w.state === 'working'), true)
    assert.equal(slim.workers.some((w) => w.state === 'permission'), true)
    assert.ok(slim.workers.filter((w) => w.state === 'succeeded').length <= 20)
    assert.equal(slim.blueprints.length, 0)
    assert.equal(slim.hosts[0]?.rex?.blocks?.[0]?.tailLines?.length, 4)

    // Oversized un-trimmable payload must degrade cleanly to { refreshRequired: true }
    const giantSnap: Hq3dSnapshot = {
      ...bloatedSnap,
      needsYou: Array.from({ length: 25 }, (_, i) => ({
        id: `ny-${i}`,
        kind: 'item' as const,
        number: i,
        bot: 'AlphaBot',
        host: 'local',
        title: `Need ${i}`,
        question: 'Q'.repeat(10_000),
        replyCount: 0,
        chatId: null,
        chatTitle: null,
        workspaceId: null,
        workspacePath: null,
        terminalId: null,
        updatedAt: null
      }))
    }
    const fallbackPush = buildPanelPushSnapshot(giantSnap) as { refreshRequired?: boolean }
    assert.equal(fallbackPush.refreshRequired, true)

    // 3) Generic-title bot chat mission fallback + host-carrier bundle prefetch colors
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-r2-'))
    try {
      const botDir = path.join(tmpDir, 'bots', 'alpha-lead')
      await fs.mkdir(botDir, { recursive: true })
      await fs.writeFile(
        path.join(botDir, 'SOUL.md'),
        '# Alpha Lead\n\nCoordinates release verification.\n'
      )
      const kernel = new OrcaKernelService({
        botsDir: path.join(tmpDir, 'bots'),
        globalSkillsDirs: [],
        mcpConfigPaths: [],
        orcaBin: null,
        rexBin: null,
        wikiBin: null
      })
      const runtime = new CyberHq3dRuntime(null, {
        kernel,
        rexBin: null,
        cli: async (args) => {
          if (args[0] === 'environment' && args[1] === 'list') return { environments: [] }
          if (args[0] === 'host' && args[1] === 'list') return { hosts: [] }
          if (args[0] === 'bot' && args[1] === 'list') {
            return {
              bots: [
                {
                  name: 'Alpha Lead',
                  dir: 'alpha-lead',
                  home: botDir,
                  agent: 'claude',
                  state: 'working',
                  working: true
                }
              ]
            }
          }
          if (args[0] === 'bot' && args[1] === 'chats') {
            return {
              chats: [
                {
                  id: 'chat-1',
                  title: 'Alpha Lead',
                  lastAsked: 'Ship v0.2.0 telemetry polish with token=sk-live-secret123456789',
                  lastActivityAt: Date.now()
                }
              ]
            }
          }
          if (args[0] === 'worktree' && args[1] === 'ps') {
            return {
              worktrees: [
                {
                  id: 'wt-alpha',
                  path: botDir,
                  status: 'working',
                  displayName: 'Alpha Lead',
                  agent: { state: 'working', cli: 'claude' }
                }
              ]
            }
          }
          if (args[0] === 'orchestration' && args[1] === 'worker-list') return { workers: [] }
          return null
        }
      })
      try {
        const snap = await runtime.refreshSnapshot()
        const alpha = snap.bots.find((b) => b.name === 'Alpha Lead')
        assert.ok(alpha)
        assert.ok(alpha.activeSessionTitle?.includes('Ship v0.2.0 telemetry polish'))
        assert.equal(containsUnredactedSecret(alpha.activeSessionTitle || ''), false)

        const carrierSpecs = [
          { blueprintId: 'host-carrier', colorHex: '#22d3ee' },
          { blueprintId: 'host-carrier', colorHex: '#ef4444' },
          { blueprintId: 'host-carrier', colorHex: '#38bdf8' },
          { blueprintId: 'host-carrier', colorHex: '#475569' }
        ]
        const reassembled: Record<string, { ok: boolean; glbBase64?: string }> = {}
        let pendingCarriers = [...carrierSpecs]
        let batchCalls = 0
        while (pendingCarriers.length > 0 && batchCalls < 8) {
          batchCalls += 1
          const carrierBundle = (await runtime.handleRpc('hq3d.getModelBundle', {
            specs: pendingCarriers,
            maxBytes: 192 * 1024
          })) as { ok: boolean; models: Record<string, { ok: boolean; glbBase64?: string }>; truncated?: boolean }
          assert.equal(carrierBundle.ok, true)
          assert.ok(Buffer.byteLength(JSON.stringify(carrierBundle), 'utf8') < 192 * 1024)
          Object.assign(reassembled, carrierBundle.models)
          pendingCarriers = pendingCarriers.filter((sp) => !Object.hasOwn(carrierBundle.models, `bp:${sp.blueprintId}:${sp.colorHex}`))
          if (!carrierBundle.truncated) break
        }
        assert.ok(batchCalls >= 2, '4 host-carrier GLBs must reassemble across multiple bounded batches')
        for (const color of ['#22d3ee', '#ef4444', '#38bdf8', '#475569']) {
          const entry = reassembled[`bp:host-carrier:${color}`]
          assert.equal(entry?.ok, true, `expected host-carrier ${color} bundle entry to succeed`)
          assertValidGlb(Buffer.from(entry?.glbBase64 || '', 'base64'))
        }
      } finally {
        await runtime.dispose()
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('8. v0.3.0 GeoFront Ascension: Semantic Clustering, Migration, Leadership & 200 KiB Budgets', () => {
  const makeTestBot = (id: string, name: string, overrides: Partial<BotNodeInfo> = {}): BotNodeInfo => {
    const role = overrides.role ?? inferBotRole(name)
    return {
      id,
      dirName: overrides.dirName || id,
      name,
      shortName: name.slice(0, 14),
      squadId: 'squad-command',
      squadName: 'Command Wing',
      role,
      botHost: 'local',
      primaryHost: 'local',
      targetHosts: [],
      agent: 'codex',
      state: 'idle',
      chatsCount: 0,
      workspaceId: null,
      workspacePath: null,
      activeDispatchCount: 0,
      activeSessionTitle: null,
      activeToolName: null,
      lastActivityAt: null,
      needsYouCount: 0,
      needsYouSummary: null,
      progressPct: null,
      blueprintId: defaultBlueprintForRole(role, 'hybrid'),
      ...overrides
    }
  }

  it('classifies creative roles via Unicode escapes and bounded English terms without false positives', () => {
    assert.equal(isCreativeRole('VideoStudio Editor'), true)
    assert.equal(isCreativeRole('AE Motion Lead'), true)
    assert.equal(isCreativeRole('LUT Colorist'), true)
    assert.equal(isCreativeRole('DaVinci Studio'), true)
    assert.equal(isCreativeRole('\u521b\u610f\u603b\u76d1'), true)
    assert.equal(isCreativeRole('\u8fbe\u82ac\u5947\u8c03\u8272\u5e08'), true)
    assert.equal(isCreativeRole('\u5f71\u89c6\u526a\u8f91\u52a8\u6548'), true)
    assert.equal(isCreativeRole('Bot Alpha', '\u89c6\u9891\u526a\u8f91'), true)

    // Bounded token checks: "ae" and "lut" must not match inside longer words
    assert.equal(isCreativeRole('Aerospace Lead'), false)
    assert.equal(isCreativeRole('Salute Ops'), false)
    assert.equal(isCreativeRole('Backend Delivery'), false)
  })

  it('keeps Command Wing Copilot-only, assigns creative bots to VideoStudio or Creative Studio, and enforces 7-priority precedence', () => {
    const svc = new OrcaKernelService({ orcaBin: null, rexBin: null, wikiBin: null })
    const bots: BotNodeInfo[] = [
      makeTestBot('b-cop', 'HQ Copilot'),
      makeTestBot('b-aiden', 'Aiden Delivery'),
      makeTestBot('b-ai', 'AI Researcher'),
      makeTestBot('b-vid1', '\u8fbe\u82ac\u5947\u8c03\u8272'),
      makeTestBot('b-vid2', 'Motion Graphics AE'),
      makeTestBot('b-alpha-cr', 'Alpha Creative'),
      makeTestBot('b-grp-cr', 'Studio Colorist'),
      makeTestBot('b-uni-1', '\u6d4b\u8bd5 Alpha'),
      makeTestBot('b-uni-2', '\u6d4b\u8bd5 Beta')
    ]
    const purposeMap = new Map<string, string>([
      ['b-alpha-cr', 'Creative motion post'],
      ['b-grp-cr', 'Colorist']
    ])

    // Case A: VideoStudio group exists -> ungrouped creative bots route to VideoStudio, explicit group bots stay in owning group
    const groupsWithVs = [
      { dirName: 'group-ai-team', botId: 'g-ai', name: 'AI Core', agent: 'codex', purpose: '', isGroup: true, members: [], memoryLines: 0, hasSoul: false, skillCount: 0 },
      { dirName: 'group-alpha-team', botId: 'g-alpha', name: 'Alpha Squad', agent: 'codex', purpose: '', isGroup: true, members: ['b-grp-cr'], memoryLines: 0, hasSoul: false, skillCount: 0 },
      { dirName: 'group-video-studio', botId: 'g-vs', name: 'VideoStudio', agent: 'codex', purpose: '', isGroup: true, members: ['b-vid1'], memoryLines: 0, hasSoul: false, skillCount: 0 }
    ]

    const squadsA = svc.deriveInitialSquads(bots, groupsWithVs, [], 'hybrid', purposeMap)
    const cmdA = squadsA.find((s) => s.id === 'squad-command')!
    assert.deepEqual(cmdA.botIds, ['b-cop'], 'Command Wing must only contain copilot Bots')

    const vsSq = squadsA.find((s) => s.id === 'sq-group-video-studio')!
    assert.ok(vsSq.botIds.includes('b-vid1'))
    assert.ok(vsSq.botIds.includes('b-vid2'))
    assert.ok(vsSq.botIds.includes('b-alpha-cr'), 'ungrouped creative bot must route to VideoStudio over group-prefix')
    assert.equal(squadsA.some((s) => s.id === 'squad-creative'), false, 'Creative Studio must not appear when VideoStudio exists')

    // Explicit group membership beats creative classification
    const alphaSq = squadsA.find((s) => s.id === 'sq-group-alpha-team')!
    assert.ok(alphaSq.botIds.includes('b-grp-cr'))

    // Token boundary: group-ai-team must claim "AI Researcher" but NOT "Aiden Delivery"
    const aiSq = squadsA.find((s) => s.id === 'sq-group-ai-team')!
    assert.ok(aiSq.botIds.includes('b-ai'))
    assert.equal(aiSq.botIds.includes('b-aiden'), false)
    const opsSq = squadsA.find((s) => s.id === 'squad-operations')!
    assert.ok(opsSq.botIds.includes('b-aiden'))

    // Unicode-only prefix creates non-empty hashed sq-<hex> ID
    const uniSq = squadsA.find((s) => s.botIds.includes('b-uni-1') && s.botIds.includes('b-uni-2'))!
    assert.ok(uniSq)
    assert.match(uniSq.id, /^sq-[a-f0-9]{8}$/)

    // Case B: No VideoStudio group -> ungrouped creative bots enter Creative Studio
    const squadsB = svc.deriveInitialSquads(bots, groupsWithVs.slice(0, 2), [], 'hybrid', purposeMap)
    const crSq = squadsB.find((s) => s.id === 'squad-creative')!
    assert.ok(crSq)
    assert.ok(crSq.botIds.includes('b-vid1'))
    assert.ok(crSq.botIds.includes('b-vid2'))
    assert.ok(crSq.botIds.includes('b-alpha-cr'))
  })

  it('migrates v0.2.0 layouts, preserves manualBotIds & exclusions, rejects non-copilots in Command Wing, and enriches leaders', () => {
    const svc = new OrcaKernelService({ orcaBin: null, rexBin: null, wikiBin: null })
    const bots: BotNodeInfo[] = [
      makeTestBot('b-cop', 'HQ Copilot', { state: 'working' }),
      makeTestBot('b-del', 'Rogue Delivery', { state: 'working', needsYouCount: 2 }),
      makeTestBot('b-lead', 'Alpha Leader', { role: 'leader', state: 'working' }),
      makeTestBot('b-mem', 'Alpha Dev', { role: 'delivery', needsYouCount: 1 })
    ]
    const legacyV020: TeamSquadConfig[] = [
      {
        id: 'squad-command',
        name: 'Command Wing',
        color: 'cyan',
        colorHex: '#00f0ff',
        blueprintId: 'gundam-command',
        botIds: ['b-cop', 'b-del'] // non-copilot leaked into Command Wing in v0.2.0
      },
      {
        id: 'sq-custom-1',
        name: 'Vanguard',
        color: 'magenta',
        colorHex: '#ff2a85',
        blueprintId: 'eva-unit-01',
        botIds: ['b-mem']
      }
    ]

    const migrated = svc.deriveInitialSquads(bots, [], legacyV020, 'hybrid')
    const cmd = migrated.find((s) => s.id === 'squad-command')!
    assert.deepEqual(cmd.botIds, ['b-cop'], 'non-copilot must be evacuated from Command Wing on v0.2.0 migration')
    const vanguard = migrated.find((s) => s.id === 'sq-custom-1')!
    assert.equal(vanguard.category, 'custom')
    assert.deepEqual(vanguard.manualBotIds, ['b-mem'])
    const ops = migrated.find((s) => s.id === 'squad-operations')!
    assert.ok(ops.botIds.includes('b-del'))

    // Reject non-copilot assignment into Command Wing
    const badAssign = svc.applySquadMutation(migrated, { action: 'assignBot', squadId: 'squad-command', botId: 'b-del' }, 'hybrid', { bots })
    assert.equal(badAssign.ok, false)

    // Manual assignment survives rediscovery
    const goodAssign = svc.applySquadMutation(migrated, { action: 'assignBot', squadId: 'sq-custom-1', botId: 'b-lead' }, 'hybrid', { bots })
    assert.equal(goodAssign.ok, true)
    const afterRediscovery = svc.deriveInitialSquads(bots, [], goodAssign.squads, 'hybrid')
    assert.ok(afterRediscovery.find((s) => s.id === 'sq-custom-1')?.botIds.includes('b-lead'))

    // enrichSquads selects leader by role rank & aggregates counts
    const enriched = enrichSquads(afterRediscovery, bots)
    const enrichedVan = enriched.find((s) => s.id === 'sq-custom-1')!
    assert.equal(enrichedVan.leaderBotId, 'b-lead')
    assert.equal(enrichedVan.memberCount, 2)
    assert.equal(enrichedVan.workingCount, 1)
    assert.equal(enrichedVan.needsYouCount, 1)
  })

  it('enforces < 200 KiB panel push budget with multibyte UTF-8 and serves bounded 128 KiB model chunks', async () => {
    const baseSnap: Hq3dSnapshot = {
      generatedAt: Date.now(),
      controlHostId: 'local',
      controlHostLabel: 'local',
      themeMode: 'hybrid',
      hosts: [{ id: 'local', label: 'local', role: 'Control', endpoint: '127.0.0.1', online: true, isControlPlane: true, activeWorkers: 0, totalWorkspaces: 0, specs: '8c', metrics: null }],
      bots: [],
      squads: [],
      workers: [],
      needsYou: [],
      opsFeed: [],
      rex: null,
      rsiEval: null,
      knowledgeOrbit: { wiki: { available: false, hubId: '', spaceCount: 0, pageCount: 0 }, memory: { botCount: 0, totalLines: 0, overBudgetBots: 0, noteFilesCount: 0 }, skills: { installedCount: 0, globalCount: 0, perBotCount: 0 }, mcp: { globalCount: 0, perBotCount: 0, connectedCount: 0 } },
      blueprints: SCULTA_BLUEPRINTS,
      studioPresets: SCULTA_STUDIO_PRESETS,
      customModels: [],
      config: { wallUrl: null, llmWikiHubId: '', pollIntervalSec: 5, rexMode: 'auto' },
      summary: { totalBots: 0, workingBots: 0, onlineHosts: 1, totalHosts: 1, activeWorkers: 0, needsYouCount: 0, defcon: 5 }
    }

    // Multibyte UTF-8 payload just over 200 KiB must fall back to RefreshNotice
    const bigText = '\u4e2d'.repeat(70_000) // ~210 KiB UTF-8
    const oversizedSnap: Hq3dSnapshot = {
      ...baseSnap,
      needsYou: [{ id: 'ny1', kind: 'item', number: 1, bot: 'b1', host: 'local', title: bigText, question: null, replyCount: 0, chatId: null, chatTitle: null, workspaceId: null, workspacePath: null, terminalId: null, updatedAt: null }]
    }
    const pushed = buildPanelPushSnapshot(oversizedSnap)
    assert.equal(pushed.refreshRequired, true)
    assert.equal(fitsPanelBudget(pushed), true)

    // Exact 204799 vs 204800 UTF-8 byte boundary
    const probeSnap: Hq3dSnapshot = {
      ...baseSnap,
      needsYou: [{ id: 'ny-exact', kind: 'item', number: 1, bot: 'b1', host: 'local', title: '', question: null, replyCount: 0, chatId: null, chatTitle: null, workspaceId: null, workspacePath: null, terminalId: null, updatedAt: null }]
    }
    const baseBytes = Buffer.byteLength(JSON.stringify(buildPanelPushSnapshot(probeSnap)), 'utf8')
    const neededUnder = 204799 - baseBytes
    const underSnap: Hq3dSnapshot = {
      ...probeSnap,
      needsYou: [{ ...probeSnap.needsYou[0], title: 'x'.repeat(neededUnder) }]
    }
    const pushedUnder = buildPanelPushSnapshot(underSnap)
    assert.equal(Buffer.byteLength(JSON.stringify(pushedUnder), 'utf8'), 204799)
    assert.equal(pushedUnder.refreshRequired, undefined, '204799 bytes must fit slim panel push budget (< 204800)')

    const atLimitSnap: Hq3dSnapshot = {
      ...probeSnap,
      needsYou: [{ ...probeSnap.needsYou[0], title: 'x'.repeat(neededUnder + 1) }]
    }
    const pushedAtLimit = buildPanelPushSnapshot(atLimitSnap)
    assert.equal(pushedAtLimit.refreshRequired, true, '204800 bytes must trigger refreshRequired notice')

    // Verify 128 KiB chunked model delivery RPC
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-chunk-'))
    const runtime = new CyberHq3dRuntime(null, {
      kernel: new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null }),
      rexBin: null,
      cli: async () => ({})
    })
    try {
      const glbRes = (await runtime.handleRpc('hq3d.getModelGlb', { blueprintId: 'squad-beacon', colorHex: '#00f0ff' })) as { ok: boolean; sha256: string; glbBase64: string }
      assert.equal(glbRes.ok, true)
      const chunk1 = (await runtime.handleRpc('hq3d.getModelChunk', { sha256: glbRes.sha256, offset: 0, length: 16384 })) as { ok: boolean; dataBase64: string; totalBytes: number; eof: boolean }
      assert.equal(chunk1.ok, true)
      assert.equal(chunk1.eof, false)
      const chunk2 = (await runtime.handleRpc('hq3d.getModelChunk', { sha256: glbRes.sha256, offset: 16384, length: 128 * 1024 })) as { ok: boolean; dataBase64: string; eof: boolean }
      assert.equal(chunk2.ok, true)
      assert.equal(chunk2.eof, true)
      const reassembled = Buffer.concat([Buffer.from(chunk1.dataBase64, 'base64'), Buffer.from(chunk2.dataBase64, 'base64')])
      assert.equal(reassembled.toString('base64'), glbRes.glbBase64)
    } finally {
      await runtime.dispose()
      await fs.rm(tmpBots, { recursive: true, force: true })
    }
  })

  it('persists ejectBot exclusions across Creative, prefix, and 1-member groups, fails closed on unknown assignBot, persists disband, and avoids ambiguous NeedsYou double-count', async () => {
    const svc = new OrcaKernelService({ orcaBin: null, rexBin: null, wikiBin: null })
    const bots: BotNodeInfo[] = [
      makeTestBot('b-cr', 'AE Motion Lead'),
      makeTestBot('b-ep1', 'Epsilon Alpha', { role: 'delivery' }),
      makeTestBot('b-ep2', 'Epsilon Beta', { role: 'delivery' }),
      makeTestBot('b-solo', 'Solo Member', { role: 'delivery' })
    ]
    const groups = [
      { dirName: 'group-solo-team', botId: 'g-solo', name: 'Solo Team', agent: 'codex', purpose: '', isGroup: true, members: ['b-solo'], memoryLines: 0, hasSoul: false, skillCount: 0 }
    ]
    const initial = svc.deriveInitialSquads(bots, groups, [], 'hybrid')
    assert.ok(initial.find((s) => s.id === 'squad-creative')?.botIds.includes('b-cr'))
    assert.ok(initial.find((s) => s.id === 'sq-epsilon')?.botIds.includes('b-ep1'))
    assert.ok(initial.find((s) => s.id === 'sq-group-solo-team')?.botIds.includes('b-solo'))

    // Fail-closed assignBot when context.bots rejects unknown botIds
    const badUnknown = svc.applySquadMutation(initial, { action: 'assignBot', squadId: 'squad-command', botId: 'b-missing' }, 'hybrid', { bots })
    assert.equal(badUnknown.ok, false)

    // Eject from squad-creative -> stays in squad-operations after deriveInitialSquads
    const ejCr = svc.applySquadMutation(initial, { action: 'ejectBot', squadId: 'squad-creative', botId: 'b-cr' }, 'hybrid', { bots })
    assert.equal(ejCr.ok, true)
    const afterCr = svc.deriveInitialSquads(bots, groups, ejCr.squads, 'hybrid')
    assert.equal(afterCr.find((s) => s.id === 'squad-creative')?.botIds.includes('b-cr') ?? false, false)
    assert.ok(afterCr.find((s) => s.id === 'squad-operations')?.botIds.includes('b-cr'))

    // Eject from prefix squad sq-epsilon -> stays in squad-operations after deriveInitialSquads
    const ejPrefix = svc.applySquadMutation(afterCr, { action: 'ejectBot', squadId: 'sq-epsilon', botId: 'b-ep1' }, 'hybrid', { bots })
    assert.equal(ejPrefix.ok, true)
    const afterPrefix = svc.deriveInitialSquads(bots, groups, ejPrefix.squads, 'hybrid')
    assert.equal(afterPrefix.find((s) => s.id === 'sq-epsilon')?.botIds.includes('b-ep1') ?? false, false)
    assert.ok(afterPrefix.find((s) => s.id === 'squad-operations')?.botIds.includes('b-ep1'))

    // Eject sole member from 1-member non-custom group -> group hits 0 members and bot remains in squad-operations
    const ejSolo = svc.applySquadMutation(afterPrefix, { action: 'ejectBot', squadId: 'sq-group-solo-team', botId: 'b-solo' }, 'hybrid', { bots })
    assert.equal(ejSolo.ok, true)
    const afterSolo = svc.deriveInitialSquads(bots, groups, ejSolo.squads, 'hybrid')
    assert.equal(afterSolo.find((s) => s.id === 'sq-group-solo-team')?.botIds.includes('b-solo') ?? false, false)
    assert.ok(afterSolo.find((s) => s.id === 'squad-operations')?.botIds.includes('b-solo'))

    // Direct unit check for P2-1: duplicate bot names without valid botId never match ambiguously
    const validIds = new Set(['b-dup-1', 'b-dup-2', 'b-uniq'])
    const dupCounts = new Map([['DupBot', 2], ['UniqBot', 1]])
    assert.equal(matchesNeedsYouForBot({ botId: null, bot: 'DupBot' }, { id: 'b-dup-1', name: 'DupBot' }, validIds, dupCounts), false)
    assert.equal(matchesNeedsYouForBot({ botId: 'b-dup-2', bot: 'DupBot' }, { id: 'b-dup-1', name: 'DupBot' }, validIds, dupCounts), false)
    assert.equal(matchesNeedsYouForBot({ botId: 'b-dup-2', bot: 'DupBot' }, { id: 'b-dup-2', name: 'DupBot' }, validIds, dupCounts), true)
    assert.equal(matchesNeedsYouForBot({ botId: null, bot: 'UniqBot' }, { id: 'b-uniq', name: 'UniqBot' }, validIds, dupCounts), true)

    // Full runtime persistence check: disband persists across restart, persisted squads strip derived fields
    const store = new Map<string, unknown>()
    const mockStorage = {
      get: async <T>(key: string): Promise<T | undefined> => store.get(key) as T | undefined,
      set: async (key: string, val: unknown): Promise<void> => {
        store.set(key, JSON.parse(JSON.stringify(val)))
      }
    }
    const tmpBots = await fs.mkdtemp(path.join(os.tmpdir(), 'hq3d-persist-'))
    try {
      for (const [dir, id, name] of [
        ['ops-alpha', 'b-ops-1', 'Ops Delivery'],
        ['zeta-alpha', 'b-zeta-1', 'Zeta Alpha'],
        ['zeta-beta', 'b-zeta-2', 'Zeta Beta']
      ]) {
        await fs.mkdir(path.join(tmpBots, dir), { recursive: true })
        await fs.writeFile(path.join(tmpBots, dir, 'bot.json'), JSON.stringify({ id, name, agent: 'codex' }))
      }

      const cliMock = async () => ({})

      const runtime1 = new CyberHq3dRuntime(
        { storage: mockStorage } as never,
        {
          kernel: new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null }),
          rexBin: null,
          cli: cliMock
        }
      )
      await runtime1.loadPersistedState()
      const snap1 = (await runtime1.handleRpc('hq3d.refresh', {})) as Hq3dSnapshot
      assert.ok(snap1.squads.some((s) => s.id === 'sq-zeta'), 'Zeta prefix squad initially created')

      const disbandRes = (await runtime1.handleRpc('hq3d.manageSquad', { action: 'disband', squadId: 'sq-zeta' })) as { ok: boolean }
      assert.equal(disbandRes.ok, true)
      await runtime1.dispose()

      const savedSquads = store.get('hq3d.squads.v1') as Array<Record<string, unknown>>
      assert.ok(Array.isArray(savedSquads) && savedSquads.length > 0)
      for (const s of savedSquads) {
        assert.equal('workingCount' in s, false, 'persisted squads must omit transient workingCount')
        assert.equal('needsYouCount' in s, false, 'persisted squads must omit transient needsYouCount')
        assert.equal('leaderBotId' in s, false, 'persisted squads must omit transient leaderBotId')
        assert.equal('memberCount' in s, false, 'persisted squads must omit transient memberCount')
      }

      // Second runtime instance loads persisted state -> sq-zeta stays disbanded
      const runtime2 = new CyberHq3dRuntime(
        { storage: mockStorage } as never,
        {
          kernel: new OrcaKernelService({ botsDir: tmpBots, globalSkillsDirs: [], mcpConfigPaths: [], orcaBin: null, rexBin: null, wikiBin: null }),
          rexBin: null,
          cli: cliMock
        }
      )
      await runtime2.loadPersistedState()
      const snap2 = (await runtime2.handleRpc('hq3d.refresh', {})) as Hq3dSnapshot
      assert.equal(snap2.squads.some((s) => s.id === 'sq-zeta'), false, 'disbanded prefix squad must stay disbanded after restart')
      await runtime2.dispose()
    } finally {
      await fs.rm(tmpBots, { recursive: true, force: true })
    }
  })
})
