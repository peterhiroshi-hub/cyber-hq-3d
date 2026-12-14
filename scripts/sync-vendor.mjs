#!/usr/bin/env node
import { createRequire } from 'node:module'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as zlib from 'node:zlib'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const VENDOR_DIR = path.join(ROOT, 'assets', 'vendor')
const THREE_DEST = path.join(VENDOR_DIR, 'three')
const SCULTA_DEST = path.join(VENDOR_DIR, 'sculta')

const require = createRequire(import.meta.url)

async function main() {
  const esbuild = await import('esbuild').catch(() => null)

  await fs.mkdir(THREE_DEST, { recursive: true })
  await fs.mkdir(SCULTA_DEST, { recursive: true })

  // 1. Copy & compress Sculta-3D edge binding + WASM (< 1 MiB per file)
  const scultaEdgePath = fileURLToPath(import.meta.resolve('sculta-3d/edge'))
  const scultaPkgDir = path.resolve(path.dirname(scultaEdgePath), '..')
  const edgeSrc = path.join(scultaPkgDir, 'lib', 'edge.mjs')
  const wasmSrc = path.join(scultaPkgDir, 'wasm', 'sculta.wasm')
  await fs.copyFile(edgeSrc, path.join(SCULTA_DEST, 'edge.mjs'))
  const wasmRaw = await fs.readFile(wasmSrc)
  const wasmGz = zlib.gzipSync(wasmRaw, { level: 9 })
  await fs.writeFile(path.join(SCULTA_DEST, 'sculta.wasm.gz'), wasmGz)

  // 2. Copy & minify Three.js ESM core + WebGL module + controls + GLTFLoader
  const threeEntryPath = fileURLToPath(import.meta.resolve('three'))
  const threePkgDir = path.resolve(path.dirname(threeEntryPath), '..')
  const threeBuild = path.join(threePkgDir, 'build')
  const threeJsm = path.join(threePkgDir, 'examples', 'jsm')

  let coreCode = await fs.readFile(path.join(threeBuild, 'three.core.js'), 'utf8')
  let modCode = await fs.readFile(path.join(threeBuild, 'three.module.js'), 'utf8')
  modCode = modCode.replace(/['"]\.\/three\.core\.js['"]/g, "'./three.core.min.js'")

  let orbitCode = await fs.readFile(path.join(threeJsm, 'controls', 'OrbitControls.js'), 'utf8')
  orbitCode = orbitCode.replace(/from\s+['"]three['"]/g, "from './three.module.min.js'")

  let gltfCode = await fs.readFile(path.join(threeJsm, 'loaders', 'GLTFLoader.js'), 'utf8')
  gltfCode = gltfCode
    .replace(/from\s+['"]three['"]/g, "from './three.module.min.js'")
    .replace(/from\s+['"]\.\.\/utils\/BufferGeometryUtils\.js['"]/g, "from './BufferGeometryUtils.js'")
    .replace(/from\s+['"]\.\.\/utils\/SkeletonUtils\.js['"]/g, "from './SkeletonUtils.js'")

  let bufUtilsCode = await fs.readFile(path.join(threeJsm, 'utils', 'BufferGeometryUtils.js'), 'utf8')
  bufUtilsCode = bufUtilsCode.replace(/from\s+['"]three['"]/g, "from './three.module.min.js'")

  let skelUtilsCode = await fs.readFile(path.join(threeJsm, 'utils', 'SkeletonUtils.js'), 'utf8')
  skelUtilsCode = skelUtilsCode.replace(/from\s+['"]three['"]/g, "from './three.module.min.js'")

  let roomEnvCode = await fs.readFile(path.join(threeJsm, 'environments', 'RoomEnvironment.js'), 'utf8')
  roomEnvCode = roomEnvCode.replace(/from\s+['"]three['"]/g, "from './three.module.min.js'")

  const minifyJs = async (code, filename) => {
    if (!esbuild) {
      return code
    }
    const res = await esbuild.transform(code, {
      loader: 'js',
      minify: true,
      format: 'esm',
      target: 'es2022',
      sourcefile: filename
    })
    return res.code
  }

  await fs.writeFile(path.join(THREE_DEST, 'three.core.min.js'), await minifyJs(coreCode, 'three.core.js'), 'utf8')
  await fs.writeFile(path.join(THREE_DEST, 'three.module.min.js'), await minifyJs(modCode, 'three.module.js'), 'utf8')
  await fs.writeFile(path.join(THREE_DEST, 'OrbitControls.js'), await minifyJs(orbitCode, 'OrbitControls.js'), 'utf8')
  await fs.writeFile(path.join(THREE_DEST, 'GLTFLoader.js'), await minifyJs(gltfCode, 'GLTFLoader.js'), 'utf8')
  await fs.writeFile(path.join(THREE_DEST, 'BufferGeometryUtils.js'), await minifyJs(bufUtilsCode, 'BufferGeometryUtils.js'), 'utf8')
  await fs.writeFile(path.join(THREE_DEST, 'SkeletonUtils.js'), await minifyJs(skelUtilsCode, 'SkeletonUtils.js'), 'utf8')
  await fs.writeFile(path.join(THREE_DEST, 'RoomEnvironment.js'), await minifyJs(roomEnvCode, 'RoomEnvironment.js'), 'utf8')

  const files = []
  for (const dir of [SCULTA_DEST, THREE_DEST]) {
    const entries = await fs.readdir(dir)
    for (const entry of entries) {
      const full = path.join(dir, entry)
      const st = await fs.stat(full)
      files.push({ file: path.relative(ROOT, full), bytes: st.size })
      if (st.size >= 1024 * 1024) {
        throw new Error(`Vendor file exceeds 1 MiB limit: ${full} (${st.size} bytes)`)
      }
    }
  }
  console.log('Synced vendor files (all < 1 MiB):')
  for (const f of files) {
    console.log(`  ${f.file}: ${(f.bytes / 1024).toFixed(1)} KiB (${f.bytes} B)`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
