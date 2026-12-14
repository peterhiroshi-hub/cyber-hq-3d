import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as zlib from 'node:zlib'

export interface ScultaPartInvariants {
  verts: number
  edges: number
  faces: number
  tris: number
  watertight: boolean
  non_manifold_edges: number
  boundary_edges: number
  degenerate_faces: number
  nan_verts: number
  components: number
  volume: number
  surface_area: number
  bbox_min: [number, number, number]
  bbox_max: [number, number, number]
  size: [number, number, number]
}

export interface ScultaAggregateInvariants {
  partCount: number
  verts: number
  faces: number
  tris: number
  watertight: boolean
  nonManifoldEdges: number
  volume: number
}

export interface ScultaCompileResponse {
  glb: Uint8Array
  invariants: ScultaAggregateInvariants
  parts: Record<string, ScultaPartInvariants>
  diagnostics: {
    warnings: string[]
    lintClean: boolean
    lintFindings: Array<{ severity: string; code: string; part: string; message: string }>
    diff: string
  }
  durationMs: number
  sha256: string
  cached: boolean
}

export type ScultaExportFormat = 'glb' | 'stl' | 'step' | 'png' | 'svg'

export interface ScultaExportResponse {
  bytes: Uint8Array
  mimeType: string
  ext: string
  invariants: ScultaAggregateInvariants
  diagnostics: ScultaCompileResponse['diagnostics']
  durationMs: number
}

interface RawScultaSession {
  eval(code: string, opts?: { strict?: boolean; dialect?: string; unit?: string }): {
    ok: boolean
    elapsed_ms: number
    parts: Record<string, ScultaPartInvariants>
    diff: string
    warnings: string[]
    text: string
  }
  lint(opts?: { includeRawBox?: boolean }): {
    clean: boolean
    findings: Array<{ severity: string; code: string; part: string; message: string }>
  }
  exportBytes(format: string, opts?: { part?: string; size?: number; view?: string }): Uint8Array
  exportSceneBytes(format?: string): Uint8Array
  exportScenePngBytes(size?: number, view?: string): Uint8Array
  exportSceneSvg(): string
  free(): void
}

interface RawScultaEngine {
  createSession(): RawScultaSession
  spec?(opts?: { dialect?: string; gbnf?: boolean }): string
}

const MAX_CACHE_ENTRIES = 96

function resolveRepoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(here, '..')
}

function summarizeInvariants(parts: Record<string, ScultaPartInvariants>): ScultaAggregateInvariants {
  const entries = Object.values(parts)
  if (entries.length === 0) {
    return {
      partCount: 0,
      verts: 0,
      faces: 0,
      tris: 0,
      watertight: false,
      nonManifoldEdges: 0,
      volume: 0
    }
  }
  let verts = 0
  let faces = 0
  let tris = 0
  let nonManifoldEdges = 0
  let volume = 0
  let watertight = true
  for (const p of entries) {
    verts += p.verts || 0
    faces += p.faces || 0
    tris += p.tris || 0
    nonManifoldEdges += p.non_manifold_edges || 0
    volume += Math.abs(p.volume || 0)
    if (!p.watertight || (p.non_manifold_edges || 0) > 0) {
      watertight = false
    }
  }
  return {
    partCount: entries.length,
    verts,
    faces,
    tris,
    watertight,
    nonManifoldEdges,
    volume: Number(volume.toFixed(6))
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

export class ScultaKernel {
  private readonly rootDir: string
  private enginePromise: Promise<RawScultaEngine> | null = null
  private wasmBytesPromise: Promise<Uint8Array> | null = null
  private readonly cache = new Map<string, ScultaCompileResponse>()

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

  async getEngine(): Promise<RawScultaEngine> {
    if (!this.enginePromise) {
      this.enginePromise = (async () => {
        const edgeVendorPath = path.join(this.rootDir, 'assets', 'vendor', 'sculta', 'edge.mjs')
        let edgeMod: { loadSculta: (src: Uint8Array) => Promise<RawScultaEngine> }
        try {
          edgeMod = (await import(pathToFileURL(edgeVendorPath).href)) as {
            loadSculta: (src: Uint8Array) => Promise<RawScultaEngine>
          }
        } catch {
          const fallbackPath = path.join(this.rootDir, 'node_modules', 'sculta-3d', 'lib', 'edge.mjs')
          edgeMod = (await import(pathToFileURL(fallbackPath).href)) as {
            loadSculta: (src: Uint8Array) => Promise<RawScultaEngine>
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

  async compileScriptToGlb(
    code: string,
    options: { strict?: boolean; name?: string; scene?: boolean } = {}
  ): Promise<ScultaCompileResponse> {
    const strict = options.strict !== false
    const scene = options.scene !== false
    const normalizedCode = String(code || '').trim()
    if (!normalizedCode) {
      throw new Error('Sculta-Pipe script cannot be empty')
    }
    if (normalizedCode.length > 64 * 1024) {
      throw new Error('Sculta-Pipe script exceeds 64 KiB safety limit')
    }
    if (normalizedCode.length > 64 * 1024) {
      throw new Error('Sculta-Pipe script exceeds 64 KiB safety limit')
    }
    const sha256 = crypto
      .createHash('sha256')
      .update(`${strict ? '1' : '0'}|${scene ? '1' : '0'}|${normalizedCode}`)
      .digest('hex')

    const existing = this.cache.get(sha256)
    if (existing) {
      // Refresh LRU position
      this.cache.delete(sha256)
      this.cache.set(sha256, existing)
      return { ...existing, cached: true }
    }

    const t0 = performance.now()
    const engine = await this.getEngine()
    const sess = engine.createSession()
    try {
      const obs = sess.eval(normalizedCode, { strict })
      if (!obs.ok) {
        throw new Error(obs.text || 'Sculta evaluation failed')
      }
      const partNames = Object.keys(obs.parts || {})
      if (partNames.length === 0) {
        throw new Error('Sculta script produced zero solid parts')
      }
      const invariants = summarizeInvariants(obs.parts)
      if (strict && (!invariants.watertight || invariants.nonManifoldEdges > 0)) {
        throw new Error(
          `Strict topology check failed (watertight=${invariants.watertight}, nonManifoldEdges=${invariants.nonManifoldEdges})`
        )
      }
      const lintReport = sess.lint({ includeRawBox: true })
      const glb =
        scene && partNames.length > 1
          ? sess.exportSceneBytes('glb')
          : sess.exportBytes('glb')
      assertValidGlb(glb)

      const durationMs = Number((performance.now() - t0).toFixed(2))
      const result: ScultaCompileResponse = {
        glb: new Uint8Array(glb),
        invariants,
        parts: obs.parts,
        diagnostics: {
          warnings: obs.warnings || [],
          lintClean: Boolean(lintReport?.clean),
          lintFindings: lintReport?.findings || [],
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
    options: { strict?: boolean; size?: number; view?: string } = {}
  ): Promise<ScultaExportResponse> {
    const strict = options.strict !== false
    const normalizedCode = String(code || '').trim()
    if (!normalizedCode) {
      throw new Error('Sculta-Pipe script cannot be empty')
    }
    if (normalizedCode.length > 64 * 1024) {
      throw new Error('Sculta-Pipe script exceeds 64 KiB safety limit')
    }
    const t0 = performance.now()
    const engine = await this.getEngine()
    const sess = engine.createSession()
    try {
      const obs = sess.eval(normalizedCode, { strict })
      if (!obs.ok) {
        throw new Error(obs.text || 'Sculta evaluation failed')
      }
      const partNames = Object.keys(obs.parts || {})
      if (partNames.length === 0) {
        throw new Error('Sculta script produced zero solid parts')
      }
      const invariants = summarizeInvariants(obs.parts)
      if (strict && (!invariants.watertight || invariants.nonManifoldEdges > 0)) {
        throw new Error(
          `Strict topology check failed (watertight=${invariants.watertight}, nonManifoldEdges=${invariants.nonManifoldEdges})`
        )
      }
      const lintReport = sess.lint({ includeRawBox: true })
      const multi = partNames.length > 1
      let bytes: Uint8Array
      let mimeType: string
      let ext: string

      switch (format) {
        case 'glb':
          bytes = multi ? sess.exportSceneBytes('glb') : sess.exportBytes('glb')
          assertValidGlb(bytes)
          mimeType = 'model/gltf-binary'
          ext = 'glb'
          break
        case 'stl':
          bytes = multi ? sess.exportSceneBytes('stl') : sess.exportBytes('stl')
          mimeType = 'model/stl'
          ext = 'stl'
          break
        case 'step':
          bytes = multi ? sess.exportSceneBytes('step') : sess.exportBytes('step')
          mimeType = 'application/step'
          ext = 'step'
          break
        case 'png': {
          const size = Math.min(1024, Math.max(128, Number(options.size || 512)))
          const view = options.view || 'quad'
          bytes = multi ? sess.exportScenePngBytes(size, view) : sess.exportBytes('png', { size, view })
          mimeType = 'image/png'
          ext = 'png'
          break
        }
        case 'svg': {
          const svgStr = multi ? sess.exportSceneSvg() : new TextDecoder().decode(sess.exportBytes('svg'))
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
}
