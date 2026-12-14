import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as zlib from 'node:zlib'
import type {
  ScultaEngine,
  ScultaFeaturesResult,
  ScultaLintFinding,
  ScultaLintReport,
  ScultaPartContact,
  ScultaSession,
  ScultaSyncStatus,
  ScultaUnit as RawScultaUnit,
  ScultaView as RawScultaView
} from 'sculta-3d'
import type { ScultaStudioActionInput, ScultaStudioResult, ScultaSpecResult } from './protocol.ts'

export type ScultaUnit = 'm' | 'cm' | 'mm' | 'in'
export type ScultaView = 'quad' | 'iso' | 'front' | 'back' | 'right' | 'left' | 'top'
export type ScultaExportFormat = 'glb' | 'stl' | 'step' | '3mf' | 'obj' | 'png' | 'svg'

export type { ScultaFeaturesResult, ScultaLintFinding, ScultaLintReport, ScultaPartContact, ScultaSyncStatus }

export interface ScultaPartInvariants {
  verts: number
  edges: number
  faces: number
  tris: number
  watertight: boolean
  non_manifold_edges: number
  boundary_edges: number
  euler?: number
  genus?: number
  consistent_winding?: boolean
  degenerate_faces: number
  nan_verts: number
  components: number
  volume: number
  surface_area: number
  bbox_min: [number, number, number]
  bbox_max: [number, number, number]
  size: [number, number, number]
  tags?: Record<string, number>
}

export interface ScultaAggregateInvariants {
  partCount: number
  verts: number
  faces: number
  tris: number
  watertight: boolean
  nonManifoldEdges: number
  boundaryEdges: number
  genus: number
  volume: number
  bboxMin: [number, number, number]
  bboxMax: [number, number, number]
  size: [number, number, number]
}

export interface ScultaCompileResponse {
  glb: Uint8Array
  invariants: ScultaAggregateInvariants
  parts: Record<string, ScultaPartInvariants>
  diagnostics: {
    warnings: string[]
    lintClean: boolean
    lintFindings: ScultaLintFinding[]
    contacts: ScultaPartContact[]
    diff: string
  }
  durationMs: number
  sha256: string
  cached: boolean
}

export interface ScultaExportResponse {
  bytes: Uint8Array
  mimeType: string
  ext: string
  invariants: ScultaAggregateInvariants
  diagnostics: ScultaCompileResponse['diagnostics']
  durationMs: number
}

const MAX_CACHE_ENTRIES = 96
const MAX_STUDIO_SESSIONS = 12
const VALID_UNITS = new Set<ScultaUnit>(['m', 'cm', 'mm', 'in'])
const VALID_VIEWS = new Set<ScultaView>(['quad', 'iso', 'front', 'back', 'right', 'left', 'top'])
const VALID_SPEC_TOPICS = new Set(['deform', 'curves', 'uv', 'remesh', 'scene'])

export function normalizeScultaUnit(raw?: string | null): ScultaUnit {
  const u = String(raw || 'm').trim().toLowerCase() as ScultaUnit
  return VALID_UNITS.has(u) ? u : 'm'
}

export function normalizeScultaView(raw?: string | null): ScultaView {
  const v = String(raw || 'quad').trim().toLowerCase() as ScultaView
  return VALID_VIEWS.has(v) ? v : 'quad'
}

function resolveRepoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(here, '..')
}

export function summarizeInvariants(parts: Record<string, ScultaPartInvariants>): ScultaAggregateInvariants {
  const entries = Object.values(parts)
  if (entries.length === 0) {
    return {
      partCount: 0,
      verts: 0,
      faces: 0,
      tris: 0,
      watertight: false,
      nonManifoldEdges: 0,
      boundaryEdges: 0,
      genus: 0,
      volume: 0,
      bboxMin: [0, 0, 0],
      bboxMax: [0, 0, 0],
      size: [0, 0, 0]
    }
  }
  let verts = 0
  let faces = 0
  let tris = 0
  let nonManifoldEdges = 0
  let boundaryEdges = 0
  let genus = 0
  let volume = 0
  let watertight = true
  const bMin: [number, number, number] = [Infinity, Infinity, Infinity]
  const bMax: [number, number, number] = [-Infinity, -Infinity, -Infinity]

  for (const p of entries) {
    verts += p.verts || 0
    faces += p.faces || 0
    tris += p.tris || 0
    nonManifoldEdges += p.non_manifold_edges || 0
    boundaryEdges += p.boundary_edges || 0
    genus += Math.max(0, p.genus || 0)
    volume += Math.abs(p.volume || 0)
    if (!p.watertight || (p.non_manifold_edges || 0) > 0 || (p.boundary_edges || 0) > 0) {
      watertight = false
    }
    if (Array.isArray(p.bbox_min) && Array.isArray(p.bbox_max)) {
      for (let i = 0; i < 3; i++) {
        bMin[i] = Math.min(bMin[i], Number(p.bbox_min[i]) || 0)
        bMax[i] = Math.max(bMax[i], Number(p.bbox_max[i]) || 0)
      }
    }
  }
  const safeMin: [number, number, number] = bMin.map((v) => (Number.isFinite(v) ? Number(v.toFixed(4)) : 0)) as [number, number, number]
  const safeMax: [number, number, number] = bMax.map((v) => (Number.isFinite(v) ? Number(v.toFixed(4)) : 0)) as [number, number, number]
  const size: [number, number, number] = [
    Number(Math.max(0, safeMax[0] - safeMin[0]).toFixed(4)),
    Number(Math.max(0, safeMax[1] - safeMin[1]).toFixed(4)),
    Number(Math.max(0, safeMax[2] - safeMin[2]).toFixed(4))
  ]

  return {
    partCount: entries.length,
    verts,
    faces,
    tris,
    watertight,
    nonManifoldEdges,
    boundaryEdges,
    genus,
    volume: Number(volume.toFixed(6)),
    bboxMin: safeMin,
    bboxMax: safeMax,
    size
  }
}

export function assertValidGlb(glb: Uint8Array): void {
  if (!glb || glb.byteLength < 20) {
    throw new Error('Compiled GLB output is empty or truncated')
  }
  if (glb[0] !== 0x67 || glb[1] !== 0x6c || glb[2] !== 0x54 || glb[3] !== 0x46) {
    throw new Error('Compiled GLB missing glTF binary magic header')
  }
}

function normalizeScultaScript(code: string): string {
  const normalizedCode = String(code || '').trim()
  if (!normalizedCode) {
    throw new Error('Sculta-Pipe script cannot be empty')
  }
  if (normalizedCode.length > 64 * 1024) {
    throw new Error('Sculta-Pipe script exceeds 64 KiB safety limit')
  }
  return normalizedCode
}

interface StudioSessionRecord {
  session: ScultaSession
  unit: ScultaUnit
  lastCode: string
  knownParts: string[]
  knownInstSets: string[]
  updatedAt: number
}

function clampRenderSize(raw: number | undefined, min = 256, max = 1024, fallback = 768): number {
  const n = Number(raw)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback
}

function extractAssignedIdentifiers(code: string): Set<string> {
  const names = new Set<string>()
  for (const line of code.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/)
    if (m && m[1]) names.add(m[1])
  }
  return names
}

function extractInstSetNames(code: string): Set<string> {
  const sets = new Set<string>()
  const re = /\binst\s*\(/g
  let match: RegExpExecArray | null
  while ((match = re.exec(code)) !== null) {
    let idx = match.index + match[0].length
    let depth = 1
    let inStr: string | null = null
    const start = idx
    while (idx < code.length && depth > 0) {
      const ch = code[idx]
      if (inStr) {
        if (ch === '\\') {
          idx += 2
          continue
        }
        if (ch === inStr) inStr = null
      } else {
        if (ch === '"' || ch === "'") inStr = ch
        else if (ch === '(') depth += 1
        else if (ch === ')') depth -= 1
      }
      idx += 1
    }
    const argsStr = code.slice(start, Math.max(start, idx - 1))
    const nameMatch = argsStr.match(/\bname\s*=\s*(?:"([^"]+)"|'([^']+)')/)
    if (nameMatch) {
      const explicit = (nameMatch[1] || nameMatch[2] || '').trim()
      if (explicit) sets.add(explicit)
      continue
    }
    const protoMatch = argsStr.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\b/)
    if (protoMatch && protoMatch[1]) {
      const derived = protoMatch[1].replace(/^_+/, '')
      if (derived) sets.add(derived)
    }
  }
  return sets
}

export class ScultaKernel {
  private readonly rootDir: string
  private enginePromise: Promise<ScultaEngine> | null = null
  private wasmBytesPromise: Promise<Uint8Array> | null = null
  private readonly cache = new Map<string, ScultaCompileResponse>()
  private readonly studioSessions = new Map<string, StudioSessionRecord>()

  constructor(rootDir = resolveRepoRoot()) {
    this.rootDir = rootDir
  }

  async getWasmBytes(): Promise<Uint8Array> {
    if (!this.wasmBytesPromise) {
      this.wasmBytesPromise = (async () => {
        const gzPath = path.join(this.rootDir, 'assets', 'vendor', 'sculta', 'sculta.wasm.gz')
        try {
          const gz = await fs.readFile(gzPath)
          return new Uint8Array(zlib.gunzipSync(gz))
        } catch {
          const rawPath = path.join(this.rootDir, 'node_modules', 'sculta-3d', 'wasm', 'sculta.wasm')
          const raw = await fs.readFile(rawPath)
          return new Uint8Array(raw)
        }
      })().catch((err) => {
        this.wasmBytesPromise = null
        throw err
      })
    }
    return this.wasmBytesPromise
  }

  async getEngine(): Promise<ScultaEngine> {
    if (!this.enginePromise) {
      this.enginePromise = (async () => {
        const edgeVendorPath = path.join(this.rootDir, 'assets', 'vendor', 'sculta', 'edge.mjs')
        let edgeMod: { loadSculta: (src: Uint8Array) => Promise<ScultaEngine> }
        try {
          edgeMod = (await import(pathToFileURL(edgeVendorPath).href)) as {
            loadSculta: (src: Uint8Array) => Promise<ScultaEngine>
          }
        } catch {
          const fallbackPath = path.join(this.rootDir, 'node_modules', 'sculta-3d', 'lib', 'edge.mjs')
          edgeMod = (await import(pathToFileURL(fallbackPath).href)) as {
            loadSculta: (src: Uint8Array) => Promise<ScultaEngine>
          }
        }
        const wasmBytes = await this.getWasmBytes()
        return edgeMod.loadSculta(wasmBytes)
      })().catch((err) => {
        this.enginePromise = null
        throw err
      })
    }
    return this.enginePromise
  }

  getCacheSize(): number {
    return this.cache.size
  }

  clearCache(): void {
    this.cache.clear()
  }

  dispose(): void {
    for (const rec of this.studioSessions.values()) {
      try {
        rec.session.free()
      } catch {
        // ignore free error
      }
    }
    this.studioSessions.clear()
  }

  async getSpec(topic?: string): Promise<ScultaSpecResult> {
    const engine = await this.getEngine()
    const cleanTopic = String(topic || '').trim().toLowerCase()
    if (!cleanTopic || cleanTopic === 'core') {
      return { ok: true, topic: 'core', spec: engine.spec({ dialect: 'pipe' }) }
    }
    if (!VALID_SPEC_TOPICS.has(cleanTopic)) {
      return { ok: false, topic: cleanTopic, spec: '', error: `Unknown spec topic: ${cleanTopic}` }
    }
    return { ok: true, topic: cleanTopic, spec: engine.specTopic(cleanTopic) }
  }

  async compileScriptToGlb(
    code: string,
    options: { strict?: boolean; name?: string; scene?: boolean; unit?: ScultaUnit } = {}
  ): Promise<ScultaCompileResponse> {
    const strict = options.strict !== false
    const scene = options.scene !== false
    const unit = normalizeScultaUnit(options.unit)
    const normalizedCode = normalizeScultaScript(code)
    const sha256 = crypto
      .createHash('sha256')
      .update(`${strict ? '1' : '0'}|${scene ? '1' : '0'}|${unit}|${normalizedCode}`)
      .digest('hex')

    const existing = this.cache.get(sha256)
    if (existing) {
      this.cache.delete(sha256)
      this.cache.set(sha256, existing)
      return { ...existing, cached: true }
    }

    const t0 = performance.now()
    const engine = await this.getEngine()
    const sess = engine.createSession()
    try {
      const obs = sess.eval(normalizedCode, { strict, unit: unit as RawScultaUnit })
      if (!obs.ok) {
        throw new Error(obs.text || 'Sculta evaluation failed')
      }
      const partNames = Object.keys(obs.parts || {})
      if (partNames.length === 0) {
        throw new Error('Sculta script produced zero solid parts')
      }
      const invariants = summarizeInvariants(obs.parts as Record<string, ScultaPartInvariants>)
      if (strict && (!invariants.watertight || invariants.nonManifoldEdges > 0)) {
        throw new Error(
          `Strict topology check failed (watertight=${invariants.watertight}, nonManifoldEdges=${invariants.nonManifoldEdges})`
        )
      }
      const lintReport = sess.lint({ includeRawBox: true })
      const glb = scene ? sess.exportSceneBytes('glb') : sess.exportBytes('glb')
      assertValidGlb(glb)

      const durationMs = Number((performance.now() - t0).toFixed(2))
      const result: ScultaCompileResponse = {
        glb: new Uint8Array(glb),
        invariants,
        parts: obs.parts as Record<string, ScultaPartInvariants>,
        diagnostics: {
          warnings: obs.warnings || [],
          lintClean: Boolean(lintReport?.clean),
          lintFindings: lintReport?.findings || [],
          contacts: lintReport?.contacts || [],
          diff: obs.diff || ''
        },
        durationMs,
        sha256,
        cached: false
      }

      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value
        if (oldestKey) this.cache.delete(oldestKey)
      }
      this.cache.set(sha256, result)
      return result
    } finally {
      try {
        sess.free()
      } catch {
        // Ignore double-free or trapped session cleanup
      }
    }
  }

  async exportCustomModel(
    code: string,
    format: ScultaExportFormat,
    options: { strict?: boolean; size?: number; view?: string; unit?: ScultaUnit } = {}
  ): Promise<ScultaExportResponse> {
    const strict = options.strict !== false
    const unit = normalizeScultaUnit(options.unit)
    const normalizedCode = normalizeScultaScript(code)
    const t0 = performance.now()
    const engine = await this.getEngine()
    const sess = engine.createSession()
    try {
      const obs = sess.eval(normalizedCode, { strict, unit: unit as RawScultaUnit })
      if (!obs.ok) {
        throw new Error(obs.text || 'Sculta evaluation failed')
      }
      const partNames = Object.keys(obs.parts || {})
      if (partNames.length === 0) {
        throw new Error('Sculta script produced zero solid parts')
      }
      const invariants = summarizeInvariants(obs.parts as Record<string, ScultaPartInvariants>)
      if (strict && (!invariants.watertight || invariants.nonManifoldEdges > 0)) {
        throw new Error(
          `Strict topology check failed (watertight=${invariants.watertight}, nonManifoldEdges=${invariants.nonManifoldEdges})`
        )
      }
      const lintReport = sess.lint({ includeRawBox: true })
      let bytes: Uint8Array
      let mimeType: string
      let ext: string

      switch (format) {
        case 'glb':
          bytes = sess.exportSceneBytes('glb')
          assertValidGlb(bytes)
          mimeType = 'model/gltf-binary'
          ext = 'glb'
          break
        case 'stl':
          bytes = sess.exportSceneBytes('stl')
          mimeType = 'model/stl'
          ext = 'stl'
          break
        case 'step':
          bytes = sess.exportSceneBytes('step')
          mimeType = 'application/step'
          ext = 'step'
          break
        case '3mf':
          bytes = sess.exportSceneBytes('3mf')
          mimeType = 'model/3mf'
          ext = '3mf'
          break
        case 'obj':
          bytes = sess.exportSceneBytes('obj')
          mimeType = 'text/plain; charset=utf-8'
          ext = 'obj'
          break
        case 'png': {
          const size = clampRenderSize(options.size, 128, 1024, 768)
          const view = normalizeScultaView(options.view)
          bytes = sess.exportViewPngBytes({ scene: true, view: view as RawScultaView, size })
          mimeType = 'image/png'
          ext = 'png'
          break
        }
        case 'svg': {
          const svgStr = sess.exportSceneSvg()
          bytes = new TextEncoder().encode(svgStr)
          mimeType = 'image/svg+xml'
          ext = 'svg'
          break
        }
        default:
          throw new Error(`Unsupported export format: ${String(format)}`)
      }

      return {
        bytes: new Uint8Array(bytes),
        mimeType,
        ext,
        invariants,
        diagnostics: {
          warnings: obs.warnings || [],
          lintClean: Boolean(lintReport?.clean),
          lintFindings: lintReport?.findings || [],
          contacts: lintReport?.contacts || [],
          diff: obs.diff || ''
        },
        durationMs: Number((performance.now() - t0).toFixed(2))
      }
    } finally {
      try {
        sess.free()
      } catch {
        // Ignore session cleanup errors
      }
    }
  }

  private async getOrCreateStudioSession(studioId: string): Promise<StudioSessionRecord> {
    const existing = this.studioSessions.get(studioId)
    if (existing) {
      this.studioSessions.delete(studioId)
      existing.updatedAt = Date.now()
      this.studioSessions.set(studioId, existing)
      return existing
    }
    const engine = await this.getEngine()
    const session = engine.createSession()
    const rec: StudioSessionRecord = {
      session,
      unit: 'm',
      lastCode: '',
      knownParts: [],
      knownInstSets: [],
      updatedAt: Date.now()
    }
    if (this.studioSessions.size >= MAX_STUDIO_SESSIONS) {
      const oldestKey = this.studioSessions.keys().next().value
      if (oldestKey) {
        const old = this.studioSessions.get(oldestKey)
        this.studioSessions.delete(oldestKey)
        try {
          old?.session.free()
        } catch {
          // ignore
        }
      }
    }
    this.studioSessions.set(studioId, rec)
    return rec
  }

  async runStudioAction(input: ScultaStudioActionInput): Promise<ScultaStudioResult> {
    const studioId = String(input.studioId || 'default').replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 64) || 'default'
    const t0 = performance.now()
    const rec = await this.getOrCreateStudioSession(studioId)
    const sess = rec.session

    const buildStatePayload = (opts: {
      unit: ScultaUnit
      part?: string
      includePng?: boolean
      includeSvg?: boolean
      view?: ScultaView
      size?: number
      txMessage?: string
    }): ScultaStudioResult => {
      const obs = sess.inspect()
      const partMap = (obs.parts || {}) as Record<string, ScultaPartInvariants>
      const partNames = Object.keys(partMap)
      rec.knownParts = partNames
      const invariants = summarizeInvariants(partMap)
      const lint = sess.lint({ includeRawBox: true })
      const sync = sess.syncStatus()

      let glbBase64: string | undefined
      if (partNames.length > 0) {
        const glb = sess.exportSceneBytes('glb')
        assertValidGlb(glb)
        glbBase64 = Buffer.from(glb).toString('base64')
      }

      let pngBase64: string | undefined
      if (opts.includePng && partNames.length > 0) {
        const pngBytes = sess.exportViewPngBytes({
          scene: true,
          view: normalizeScultaView(opts.view) as RawScultaView,
          size: clampRenderSize(opts.size, 256, 1024, 768)
        })
        pngBase64 = Buffer.from(pngBytes).toString('base64')
      }

      let svg: string | undefined
      if (opts.includeSvg && partNames.length > 0) {
        svg = sess.exportSceneSvg()
      }

      let features: ScultaFeaturesResult | null = null
      const featurePart =
        opts.part && Object.hasOwn(partMap, opts.part)
          ? opts.part
          : sync.last_part && Object.hasOwn(partMap, sync.last_part)
            ? sync.last_part
            : partNames[partNames.length - 1]
      if (featurePart && Object.hasOwn(partMap, featurePart)) {
        try {
          features = sess.features(featurePart)
        } catch {
          features = null
        }
      }

      return {
        ok: true,
        studioId,
        unit: opts.unit,
        glbBase64,
        pngBase64,
        svg,
        invariants,
        parts: partMap,
        lint,
        sync,
        features,
        txMessage: opts.txMessage,
        durationMs: Number((performance.now() - t0).toFixed(2))
      }
    }

    const evalStudioCode = (rawCode: string, strict: boolean, unit: ScultaUnit, replace?: boolean): void => {
      const code = normalizeScultaScript(rawCode)
      rec.unit = unit
      rec.lastCode = code
      if (replace) {
        sess.tx('reset')
        rec.knownParts = []
        rec.knownInstSets = []
      }
      sess.setUnit(unit as RawScultaUnit)

      const nextAssigned = extractAssignedIdentifiers(code)
      const nextInstSets = extractInstSetNames(code)
      const deleteTargets = new Set<string>()
      for (const p of rec.knownParts) {
        if (!nextAssigned.has(p)) deleteTargets.add(p)
      }
      for (const instName of rec.knownInstSets) {
        if (!nextInstSets.has(instName) && !nextAssigned.has(instName)) deleteTargets.add(instName)
      }
      const staleDeletes = [...deleteTargets].map((name) => `del("${name}")`)
      const evalScript = staleDeletes.length > 0 ? `${staleDeletes.join('\n')}\n${code}` : code
      const obs = sess.eval(evalScript, { strict, unit: unit as RawScultaUnit })
      if (!obs.ok) {
        throw new Error(obs.text || 'Sculta evaluation failed')
      }
      if (Object.keys(obs.parts || {}).length === 0) {
        throw new Error('Sculta script produced zero solid parts')
      }
      rec.knownInstSets = [...nextInstSets]
    }

    try {
      switch (input.action) {
        case 'eval': {
          const strict = input.strict !== false
          const unit = normalizeScultaUnit(input.unit || rec.unit)
          evalStudioCode(input.code, strict, unit, input.replace)
          return buildStatePayload({
            unit,
            part: input.part,
            includePng: input.includePng,
            includeSvg: input.includeSvg,
            view: input.view,
            size: input.size
          })
        }
        case 'renderPng': {
          const unit = normalizeScultaUnit(input.unit || rec.unit)
          if (input.code && input.code.trim()) {
            evalStudioCode(input.code, input.strict !== false, unit, input.replace)
          }
          const partNames = Object.keys(sess.inspect().parts || {})
          if (partNames.length === 0) throw new Error('No parts in Studio session to render')
          const pngBytes = sess.exportViewPngBytes({
            scene: true,
            view: normalizeScultaView(input.view) as RawScultaView,
            size: clampRenderSize(input.size, 256, 1024, 768)
          })
          return {
            ok: true,
            studioId,
            unit,
            pngBase64: Buffer.from(pngBytes).toString('base64'),
            sync: sess.syncStatus(),
            durationMs: Number((performance.now() - t0).toFixed(2))
          }
        }
        case 'renderSvg': {
          const unit = normalizeScultaUnit(input.unit || rec.unit)
          if (input.code && input.code.trim()) {
            evalStudioCode(input.code, input.strict !== false, unit, input.replace)
          }
          const partNames = Object.keys(sess.inspect().parts || {})
          if (partNames.length === 0) throw new Error('No parts in Studio session to export SVG')
          const svg = sess.exportSceneSvg()
          return {
            ok: true,
            studioId,
            unit,
            svg,
            sync: sess.syncStatus(),
            durationMs: Number((performance.now() - t0).toFixed(2))
          }
        }
        case 'features': {
          const obs = sess.inspect()
          const partMap = (obs.parts || {}) as Record<string, ScultaPartInvariants>
          const partNames = Object.keys(partMap)
          const targetPart =
            input.part && Object.hasOwn(partMap, input.part) ? input.part : partNames[partNames.length - 1]
          if (!targetPart) throw new Error('No compiled parts in Studio session')
          const features = sess.features(targetPart)
          return {
            ok: true,
            studioId,
            unit: rec.unit,
            features,
            sync: sess.syncStatus(),
            durationMs: Number((performance.now() - t0).toFixed(2))
          }
        }
        case 'tx': {
          const tag = String(input.tag || 'default').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 32) || 'default'
          let txMessage: string
          if (input.txAction === 'checkpoint') {
            txMessage = sess.tx('checkpoint', tag)
          } else if (input.txAction === 'rollback') {
            txMessage = sess.tx('rollback', tag)
          } else if (input.txAction === 'undo') {
            txMessage = sess.tx('undo')
          } else if (input.txAction === 'reset') {
            txMessage = sess.tx('reset')
            rec.knownParts = []
            rec.knownInstSets = []
          } else {
            throw new Error(`Unsupported txAction: ${String((input as { txAction?: unknown }).txAction)}`)
          }
          return buildStatePayload({
            unit: rec.unit,
            part: input.part,
            includePng: input.includePng,
            includeSvg: input.includeSvg,
            view: input.view,
            size: input.size,
            txMessage
          })
        }
        default:
          throw new Error('Unknown studio action')
      }
    } catch (err: unknown) {
      return {
        ok: false,
        studioId,
        unit: rec.unit,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Number((performance.now() - t0).toFixed(2))
      }
    }
  }
}
