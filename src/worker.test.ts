import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { describe, it } from 'node:test'
import { OrcaKernelService } from './orca-kernel.ts'
import { SCULTA_BLUEPRINTS, renderBlueprintScript } from './sculta-blueprints.ts'
import { ScultaKernel, assertValidGlb } from './sculta-engine.ts'
import {
  REDACTED,
  containsUnredactedSecret,
  isSafeWorkingDir,
  isTrustedLoopbackMutation,
  isValidBotDir,
  isValidRexId,
  isValidSkillName,
  isValidSshTarget,
  posixSingleQuote,
  redactEnvMap,
  redactSecrets,
  resolvePathInJail
} from './security.ts'
import { attributeWorkerToBot, diffOpsFeed, isWorkerStalled } from './telemetry.ts'
import { CyberHq3dRuntime } from './worker.ts'

describe('1. Sculta-3D WASM CAD Engine & All 13 Parametric Blueprints', () => {
  const kernel = new ScultaKernel()

  it('compiles all 13 Sculta-Pipe blueprints strictly watertight with valid glTF headers and SHA-256 caching', async () => {
    assert.equal(SCULTA_BLUEPRINTS.length, 13)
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

    // Non-manifold / syntax error must reject cleanly
    await assert.rejects(() => kernel.compileScriptToGlb('bad = nonexistent_prim(1,2,3)', { strict: true }))
    await assert.rejects(() => kernel.compileScriptToGlb('   ', { strict: true }))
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

    const okPath = await resolvePathInJail(botsDir, 'unit-01', 'SOUL.md')
    assert.ok(okPath.endsWith(path.join('unit-01', 'SOUL.md')))

    await assert.rejects(() => resolvePathInJail(botsDir, '..', 'outside', 'secret.txt'))
    await assert.rejects(() => resolvePathInJail(botsDir, 'unit-01', 'escape.md'))

    await fs.rm(tmpRoot, { recursive: true, force: true })
  })
})

describe('3. Secret Redaction & Write Guards', () => {
  it('redacts sensitive tokens in text & MCP env maps and blocks unredacted secret writes', async () => {
    const sample = [
      'gh=' + 'ghp_' + '1234567890abcdefghij1234',
      'ntn=' + 'ntn_' + '1234567890abcdefghij1234',
      'aws=' + 'AKIA' + 'IOSFODNN7EXAMPLE1',
      'hdr=Bearer ' + 'eyJhbGciOiJIUzI1NiJ9.payload.sig12345',
      'API_KEY=' + 'super_secret_value_12345'
    ].join('\n')

    assert.equal(containsUnredactedSecret(sample), true)
    const clean = redactSecrets(sample)
    assert.equal(containsUnredactedSecret(clean), false)
    assert.ok(clean.includes(REDACTED))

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

    // Memory append + search + forget + daily redaction
    const appRes = await svc.actMemory({ action: 'append', botDir: 'alpha-dev', fact: 'Verify watertight GLB' })
    assert.equal(appRes.ok, true)
    const searchRes = await svc.queryMemory({ action: 'search', query: 'watertight' })
    assert.equal(searchRes.matches?.length, 1)
    assert.equal(searchRes.bots[0].dailyNotes[0].content.includes('verysecretkey12345'), false)
    assert.equal(searchRes.bots[0].dailyNotes[0].content.includes(REDACTED), true)

    const forgetRes = await svc.actMemory({ action: 'forget', botDir: 'alpha-dev', fact: 'Verify watertight GLB' })
    assert.equal(forgetRes.ok, true)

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
      cli: async () => null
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

      // 4. Authenticated GET /api/models/gundam-command.glb -> 200 valid glTF
      const glbRes = await fetch(`${base}/api/models/gundam-command.glb?color=%2300f0ff&token=${encodeURIComponent(runtime.wallToken)}`)
      assert.equal(glbRes.status, 200)
      const glbBuf = new Uint8Array(await glbRes.arrayBuffer())
      assertValidGlb(glbBuf)

      // 5. Public /assets/app/main.mjs -> 200, path traversal blocked
      const assetOk = await fetch(`${base}/assets/app/main.mjs`)
      assert.equal(assetOk.status, 200)
      const assetEscape = await fetch(`${base}/assets/../../package.json`)
      assert.notEqual(assetEscape.status, 200)

      // 6. POST /api/theme without X-HQ-Token or with cross-site Origin -> 403
      const noHdr = await fetch(`${base}/api/theme?token=${encodeURIComponent(runtime.wallToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ themeMode: 'eva' })
      })
      assert.equal(noHdr.status, 403)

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
      const okPost = await fetch(`${base}/api/theme?token=${encodeURIComponent(runtime.wallToken)}`, {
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
})
