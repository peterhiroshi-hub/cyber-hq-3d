import * as THREE from '../vendor/three/three.module.min.js'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { GLTFLoader } from '../vendor/three/GLTFLoader.js'
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js'

const DOCTRINES = {
  hybrid: {
    bg: 0x040914,
    fog: 0x040b18,
    gridA: 0x00f0ff,
    gridB: 0xff8c00,
    ambientColor: 0x9ec9f5,
    ambientIntensity: 0.85,
    envIntensity: 1.05,
    keyColor: 0xf4fbff,
    keyIntensity: 2.35,
    fillColor: 0x60a5fa,
    fillIntensity: 0.95,
    rimA: 0x00f0ff,
    rimAIntensity: 32,
    rimB: 0x9d4edd,
    rimBIntensity: 26,
    atField: 0xff9900
  },
  gundam: {
    bg: 0x071a38,
    fog: 0x092248,
    gridA: 0x38bdf8,
    gridB: 0xfbbf24,
    ambientColor: 0xd0ebff,
    ambientIntensity: 1.05,
    envIntensity: 1.38,
    keyColor: 0xffffff,
    keyIntensity: 2.75,
    fillColor: 0x7dd3fc,
    fillIntensity: 1.22,
    rimA: 0x00f0ff,
    rimAIntensity: 36,
    rimB: 0xfbbf24,
    rimBIntensity: 34,
    atField: 0x00ff9d
  },
  eva: {
    bg: 0x1c0509,
    fog: 0x26060c,
    gridA: 0xff5e00,
    gridB: 0xa3ff12,
    ambientColor: 0xffb8a0,
    ambientIntensity: 0.80,
    envIntensity: 0.92,
    keyColor: 0xffdfc8,
    keyIntensity: 2.45,
    fillColor: 0xf43f5e,
    fillIntensity: 0.92,
    rimA: 0xff4800,
    rimAIntensity: 40,
    rimB: 0xa3ff12,
    rimBIntensity: 34,
    atField: 0xff2a00
  }
}

const CAMERA_PRESETS = {
  overview: { pos: [0, 32, 49], target: [0, 3.0, 0] },
  hangar: { pos: [0, 6.2, 17.0], target: [0, 1.3, 0] },
  hosts: { pos: [0, 21, 40], target: [0, 2.2, 0] },
  orbit: { pos: [0, 23, 33], target: [0, 10.5, 0] }
}

const TEX_KEYS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'alphaMap', 'envMap']
const MAX_GLB_CONCURRENT = 4

function decodeBase64ToArrayBuffer(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

function stateColorHex(state) {
  switch (state) {
    case 'working':
      return '#00ff9d'
    case 'permission':
      return '#ffb800'
    case 'failed':
      return '#ff2a5f'
    case 'succeeded':
      return '#38bdf8'
    default:
      return '#64748b'
  }
}

function disposeMaterialAndTextures(mat, protectedAssets) {
  if (!mat || protectedAssets?.has(mat)) return
  for (const tk of TEX_KEYS) {
    const tex = mat[tk]
    if (tex && !protectedAssets?.has(tex) && typeof tex.dispose === 'function') {
      tex.dispose()
    }
  }
  if (typeof mat.dispose === 'function') {
    mat.dispose()
  }
}

export function disposeObject3D(root, protectedAssets = null) {
  if (!root) return
  root.traverse((obj) => {
    if (obj.geometry && !protectedAssets?.has(obj.geometry) && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose()
    }
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) disposeMaterialAndTextures(m, protectedAssets)
      } else {
        disposeMaterialAndTextures(obj.material, protectedAssets)
      }
    }
  })
}

function addCadEdgeOverlays(root, color = 0x94d8ff, opacity = 0.24) {
  const toAttach = []
  root.traverse((obj) => {
    if (obj.isMesh && obj.geometry && !obj.userData?.isCadEdge) {
      toAttach.push(obj)
    }
  })
  for (const mesh of toAttach) {
    const edgeGeo = new THREE.EdgesGeometry(mesh.geometry, 26)
    const edgeMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false
    })
    const lines = new THREE.LineSegments(edgeGeo, edgeMat)
    lines.userData.isCadEdge = true
    lines.raycast = () => {}
    mesh.add(lines)
  }
}

function setCadEdgeVisibility(root, visible) {
  if (!root) return
  root.traverse((obj) => {
    if (obj.userData?.isCadEdge) {
      obj.visible = Boolean(visible)
    }
  })
}

function isAttachedToScene(obj, scene) {
  let cur = obj
  while (cur) {
    if (cur === scene) return true
    cur = cur.parent
  }
  return false
}

function makeModelCacheKey(spec) {
  return `${spec.blueprintId || ''}|${spec.customModelKey || ''}|${spec.colorHex || ''}`
}

function makeBundleRpcKey(spec) {
  if (spec.customModelKey) return `custom:${spec.customModelKey}`
  return `bp:${spec.blueprintId || 'gundam-command'}:${spec.colorHex || ''}`
}

function createLoadingBeacon(colorHex = '#00f0ff') {
  const group = new THREE.Group()
  group.userData.isLoadingBeacon = true
  const geo = new THREE.CylinderGeometry(0.45, 0.55, 1.3, 6, 1, true)
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    wireframe: true,
    transparent: true,
    opacity: 0.35
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.y = 0.75
  group.add(mesh)
  return group
}

export class Scene3D {
  constructor(canvas, labelsEl, apiRequest, callbacks = {}) {
    this.canvas = canvas
    this.labelsEl = labelsEl
    this.apiRequest = apiRequest
    this.onSelect = callbacks.onSelect || (() => {})
    this.onHover = callbacks.onHover || (() => {})
    this.onWebGlError = callbacks.onWebGlError || (() => {})
    this.onWebGlRestored = callbacks.onWebGlRestored || (() => {})
    this.onGlbStatus = callbacks.onGlbStatus || (() => {})

    this.gltfLoader = new GLTFLoader()
    this.modelCache = new Map()
    this.pendingLoads = new Map()
    this.rpcQueue = []
    this.rpcActive = 0
    this.showCadEdges = false
    this.failedLoadRetryTimer = null

    this.pickables = []
    this.labelEntries = []
    this.hostGaugeBars = new Map()
    this.hostLabelEntries = new Map()
    this.animatedBots = []
    this.animatedOrbitals = []
    this.conduitEntries = []
    this.conduitPulses = []
    this.selected = null
    this.hoveredPick = null
    this.tourActive = false
    this.tourAngle = 0
    this.flyTarget = null
    this.themeMode = 'hybrid'
    this.lastRenderSig = ''
    this.latestSnap = null
    this.currentHostRadius = 26
    this.hasFramedInitialFleet = false
    this.disposed = false
    this.contextLost = false

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance'
      })
    } catch (err) {
      this.onWebGlError(err)
      return
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.18
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.2, 320)
    const initOv = this.getOverviewPreset()
    this.camera.position.set(...initOv.pos)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.075
    this.controls.maxDistance = 150
    this.controls.minDistance = 5
    this.controls.maxPolarAngle = Math.PI * 0.48
    this.controls.target.set(...initOv.target)

    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2(-99, -99)

    this.coreGroup = new THREE.Group()
    this.hangarGroup = new THREE.Group()
    this.hostsGroup = new THREE.Group()
    this.conduitsGroup = new THREE.Group()
    this.orbitGroup = new THREE.Group()
    this.scene.add(this.coreGroup, this.hangarGroup, this.hostsGroup, this.conduitsGroup, this.orbitGroup)

    this.setupEnvironment()
    this.buildGeoFrontFloor()
    this.buildStarfield()
    this.buildCoreStation()
    this.applyDoctrine('hybrid')

    this.handleResize()
    this._onResize = () => this.handleResize()
    window.addEventListener('resize', this._onResize)

    this._onPointerMove = (e) => this.handlePointerMove(e)
    this._onClick = (e) => this.handlePointerClick(e)
    this._onDblClick = (e) => this.handlePointerDblClick(e)
    this._onContextLost = (e) => {
      e.preventDefault()
      this.contextLost = true
      this.onWebGlError(e)
    }
    this._onContextRestored = () => {
      this.contextLost = false
      this.onWebGlRestored()
      this.handleResize()
    }
    this.canvas.addEventListener('pointermove', this._onPointerMove)
    this.canvas.addEventListener('click', this._onClick)
    this.canvas.addEventListener('dblclick', this._onDblClick)
    this.canvas.addEventListener('webglcontextlost', this._onContextLost)
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored)

    this.timer = new THREE.Timer()
    this.timer.connect(document)
    this.animate()
  }

  setWallFetchInfo(_wallUrl) {
    // Wallboard same-origin requests route through apiRequest; no cross-origin fetch fallback is used in sidebar mode.
  }

  setShowCadEdges(enabled) {
    this.showCadEdges = Boolean(enabled)
    setCadEdgeVisibility(this.scene, this.showCadEdges)
    for (const root of this.modelCache.values()) {
      setCadEdgeVisibility(root, this.showCadEdges)
    }
  }

  collectProtectedCacheAssets() {
    const set = new Set()
    for (const root of this.modelCache.values()) {
      root.traverse((obj) => {
        if (obj.geometry) set.add(obj.geometry)
        if (obj.material) {
          if (Array.isArray(obj.material)) {
            for (const m of obj.material) {
              set.add(m)
              for (const tk of TEX_KEYS) if (m[tk]) set.add(m[tk])
            }
          } else {
            set.add(obj.material)
            for (const tk of TEX_KEYS) if (obj.material[tk]) set.add(obj.material[tk])
          }
        }
      })
    }
    return set
  }

  setupEnvironment() {
    // Procedural Studio IBL so metallic Sculta PBR surfaces reflect studio light boxes instead of pitch black
    try {
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer)
      this.pmremGenerator.compileEquirectangularShader()
      const roomEnv = new RoomEnvironment()
      this.envTarget = this.pmremGenerator.fromScene(roomEnv, 0.04)
      roomEnv.dispose()
      this.scene.environment = this.envTarget.texture
      this.scene.environmentIntensity = 1.05
    } catch {
      // Fall back gracefully if PMREM fails
    }

    this.hemiLight = new THREE.HemisphereLight(0xa5d8ff, 0x0b1220, 0.95)
    this.scene.add(this.hemiLight)

    this.ambientLight = new THREE.AmbientLight(0x9ec9f5, 0.85)
    this.scene.add(this.ambientLight)

    this.keyLight = new THREE.DirectionalLight(0xf4fbff, 2.35)
    this.keyLight.position.set(24, 42, 26)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(1024, 1024)
    this.keyLight.shadow.camera.left = -44
    this.keyLight.shadow.camera.right = 44
    this.keyLight.shadow.camera.top = 44
    this.keyLight.shadow.camera.bottom = -44
    this.keyLight.shadow.camera.near = 1
    this.keyLight.shadow.camera.far = 130
    this.keyLight.shadow.bias = -0.0005
    this.keyLight.shadow.camera.updateProjectionMatrix()
    this.scene.add(this.keyLight)

    this.fillLight = new THREE.DirectionalLight(0x60a5fa, 0.95)
    this.fillLight.position.set(-28, 18, -22)
    this.scene.add(this.fillLight)

    this.rimLightA = new THREE.PointLight(0x00f0ff, 32, 95, 1.3)
    this.rimLightA.position.set(-22, 16, -20)
    this.scene.add(this.rimLightA)

    this.rimLightB = new THREE.PointLight(0x9d4edd, 26, 95, 1.3)
    this.rimLightB.position.set(22, 14, 20)
    this.scene.add(this.rimLightB)
  }

  buildGeoFrontFloor() {
    this.gridUniforms = {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0x00f0ff) },
      uColorB: { value: new THREE.Color(0xff8c00) },
      uBotRadius: { value: 14.0 },
      uHostRadius: { value: 26.0 }
    }
    const floorMat = new THREE.ShaderMaterial({
      uniforms: this.gridUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform float uBotRadius;
        uniform float uHostRadius;
        varying vec3 vWorld;
        void main() {
          float dist = length(vWorld.xz);
          float ringBot = smoothstep(0.18, 0.0, abs(dist - uBotRadius));
          float ringHost = smoothstep(0.22, 0.0, abs(dist - uHostRadius));
          float ringCore = smoothstep(0.16, 0.0, abs(dist - 5.2));
          vec2 g = abs(fract(vWorld.xz * 0.25 - 0.5) - 0.5) / fwidth(vWorld.xz * 0.25);
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          float pulse = 0.65 + 0.35 * sin(dist * 0.32 - uTime * 1.6);
          float fade = smoothstep(70.0, 12.0, dist);
          vec3 col = mix(uColorA, uColorB, clamp(dist / max(28.0, uHostRadius + 4.0), 0.0, 1.0));
          float alpha = (line * 0.14 + (ringBot + ringHost + ringCore) * 0.52 * pulse) * fade;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `
    })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(70, 84), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.02
    this.scene.add(floor)
  }

  buildStarfield() {
    const count = 520
    const pos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const r = 76 + Math.random() * 68
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.65 + 3
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.starMat = new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.15, transparent: true, opacity: 0.7 })
    this.scene.add(new THREE.Points(geo, this.starMat))
  }

  buildCoreStation() {
    this.coreAnchor = new THREE.Group()
    this.coreAnchor.userData.pick = {
      kind: 'core',
      id: 'magi-core',
      label: 'NERV MAGI CORE',
      worldPos: new THREE.Vector3(0, 2.2, 0)
    }
    this.coreGroup.add(this.coreAnchor)

    const daisBase = new THREE.Mesh(
      new THREE.CylinderGeometry(4.6, 5.1, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0x101c30, metalness: 0.82, roughness: 0.24 })
    )
    daisBase.position.y = 0.17
    daisBase.receiveShadow = true
    this.coreAnchor.add(daisBase)

    this.daisTrimMat = new THREE.MeshStandardMaterial({
      color: 0xff8c00,
      emissive: 0xff8c00,
      emissiveIntensity: 1.5,
      metalness: 0.5,
      roughness: 0.2
    })
    const daisRim = new THREE.Mesh(new THREE.TorusGeometry(4.75, 0.065, 8, 8), this.daisTrimMat)
    daisRim.rotation.x = Math.PI / 2
    daisRim.rotation.z = Math.PI / 8
    daisRim.position.y = 0.35
    this.coreAnchor.add(daisRim)

    this.attachGlbModel(this.coreAnchor, { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00', scale: 1.75, y: 0.28 })

    this.ramielBaseY = 6.3
    this.ramielHolder = new THREE.Group()
    this.ramielHolder.position.set(0, this.ramielBaseY, 0)
    this.attachGlbModel(this.ramielHolder, { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff', scale: 1.15, y: 0 })
    this.coreAnchor.add(this.ramielHolder)

    const psychoGeo = new THREE.TorusGeometry(5.3, 0.06, 12, 64)
    this.psychoMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00f0ff,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.8
    })
    this.psychoRing = new THREE.Mesh(psychoGeo, this.psychoMat)
    this.psychoRing.rotation.x = Math.PI / 2
    this.psychoRing.position.y = 0.48
    this.coreGroup.add(this.psychoRing)

    const atGeo = new THREE.IcosahedronGeometry(7.8, 1)
    this.atFieldMat = new THREE.MeshBasicMaterial({
      color: 0xff9900,
      wireframe: true,
      transparent: true,
      opacity: 0.0
    })
    this.atFieldMesh = new THREE.Mesh(atGeo, this.atFieldMat)
    this.atFieldMesh.position.y = 3.6
    this.coreGroup.add(this.atFieldMesh)
  }

  applyDoctrine(mode) {
    this.themeMode = DOCTRINES[mode] ? mode : 'hybrid'
    const d = DOCTRINES[this.themeMode]
    if (!this.scene) return
    this.scene.background = new THREE.Color(d.bg)
    this.scene.fog = new THREE.FogExp2(d.fog, 0.0082)
    if (this.scene.environment) {
      this.scene.environmentIntensity = d.envIntensity
    }
    this.ambientLight.color.setHex(d.ambientColor)
    this.ambientLight.intensity = d.ambientIntensity
    this.keyLight.color.setHex(d.keyColor)
    this.keyLight.intensity = d.keyIntensity
    if (this.fillLight) {
      this.fillLight.color.setHex(d.fillColor)
      this.fillLight.intensity = d.fillIntensity
    }
    this.rimLightA.color.setHex(d.rimA)
    this.rimLightA.intensity = d.rimAIntensity
    this.rimLightB.color.setHex(d.rimB)
    this.rimLightB.intensity = d.rimBIntensity
    this.gridUniforms.uColorA.value.setHex(d.gridA)
    this.gridUniforms.uColorB.value.setHex(d.gridB)
    this.psychoMat.color.setHex(d.gridA)
    this.psychoMat.emissive.setHex(d.gridA)
    if (this.daisTrimMat) {
      this.daisTrimMat.color.setHex(d.gridB)
      this.daisTrimMat.emissive.setHex(d.gridB)
    }
    this.atFieldMat.color.setHex(d.atField)
    this.starMat.color.setHex(d.gridA)
  }

  getOverviewPreset() {
    const r = this.currentHostRadius || 26
    const w = this.canvas?.clientWidth || this.canvas?.parentElement?.clientWidth || 1280
    const h = this.canvas?.clientHeight || this.canvas?.parentElement?.clientHeight || 800
    const aspect = w / Math.max(1, h)
    const aspectScale = aspect < 0.85 ? Math.min(1.62, 0.94 / Math.max(0.45, aspect)) : 1.0
    return {
      pos: [0, Math.round(r * 1.18 * aspectScale), Math.round(r * 1.85 * aspectScale)],
      target: [0, aspect < 0.85 ? 3.8 : 3.0, 0]
    }
  }

  setCameraPreset(preset) {
    if (preset === 'tour') {
      this.tourActive = !this.tourActive
      return this.tourActive
    }
    this.tourActive = false
    const p = preset === 'overview' || preset === 'fit' ? this.getOverviewPreset() : CAMERA_PRESETS[preset]
    if (!p) return false
    this.flyTarget = {
      pos: new THREE.Vector3(...p.pos),
      target: new THREE.Vector3(...p.target)
    }
    return true
  }

  focusSelected() {
    if (!this.selected || !this.selected.worldPos) {
      this.setCameraPreset('overview')
      return
    }
    const tp = this.selected.worldPos.clone()
    const horiz = new THREE.Vector3(tp.x, 0, tp.z)
    if (horiz.lengthSq() < 0.01) horiz.set(0, 0, 1)
    horiz.normalize().multiplyScalar(10.5)
    horiz.y = 6.2
    this.flyTarget = {
      pos: tp.clone().add(horiz),
      target: tp.clone().add(new THREE.Vector3(0, 1.3, 0))
    }
  }

  enqueueRpc(fn) {
    return new Promise((resolve, reject) => {
      this.rpcQueue.push({ fn, resolve, reject })
      this.drainRpcQueue()
    })
  }

  drainRpcQueue() {
    while (this.rpcActive < MAX_GLB_CONCURRENT && this.rpcQueue.length > 0) {
      const task = this.rpcQueue.shift()
      this.rpcActive++
      Promise.resolve()
        .then(() => task.fn())
        .then(task.resolve, task.reject)
        .finally(() => {
          this.rpcActive--
          this.drainRpcQueue()
        })
    }
  }

  async fetchGlbBufferWithRetry(spec) {
    let lastErr = null
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.disposed) throw new Error('disposed')
      try {
        const res = await this.enqueueRpc(() =>
          this.apiRequest('hq3d.getModelGlb', {
            blueprintId: spec.blueprintId,
            customModelKey: spec.customModelKey,
            colorHex: spec.colorHex
          })
        )
        if (res?.ok && res.glbBase64) {
          return decodeBase64ToArrayBuffer(res.glbBase64)
        }
        lastErr = new Error(res?.error || 'GLB RPC missing data')
      } catch (err) {
        lastErr = err
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt)))
      }
    }
    throw lastErr || new Error('Failed to load Sculta GLB')
  }

  async parseGlbBase64ToTemplate(key, glbBase64) {
    const buf = decodeBase64ToArrayBuffer(glbBase64)
    const gltf = await new Promise((resolve, reject) => {
      this.gltfLoader.parse(buf, '', resolve, reject)
    })
    if (this.disposed) {
      disposeObject3D(gltf.scene)
      return null
    }
    const root = gltf.scene || new THREE.Group()
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true
        obj.receiveShadow = true
      }
    })
    addCadEdgeOverlays(root, 0x94d8ff, 0.26)
    setCadEdgeVisibility(root, this.showCadEdges)
    this.modelCache.set(key, root)
    this.onGlbStatus({ ok: true, key })
    return root
  }

  async preloadModelBundle(specs = []) {
    if (this.disposed || !Array.isArray(specs) || specs.length === 0) return
    const unique = []
    const seen = new Set()
    for (const sp of specs) {
      if (!sp) continue
      const key = makeModelCacheKey(sp)
      if (seen.has(key) || this.modelCache.has(key) || this.pendingLoads.has(key)) continue
      seen.add(key)
      unique.push({ spec: sp, key, rpcKey: makeBundleRpcKey(sp) })
    }
    if (unique.length === 0) return

    const resolvers = new Map()
    for (const item of unique) {
      let resolveFn
      const p = new Promise((resolve) => {
        resolveFn = resolve
      })
      this.pendingLoads.set(item.key, p)
      resolvers.set(item.key, resolveFn)
    }

    try {
      const BATCH_LIMIT = 6
      for (let i = 0; i < unique.length && !this.disposed; i += BATCH_LIMIT) {
        const chunk = unique.slice(i, i + BATCH_LIMIT)
        const pendingQueue = [...chunk]
        while (pendingQueue.length > 0 && !this.disposed) {
          const res = await this.enqueueRpc(() =>
            this.apiRequest('hq3d.getModelBundle', {
              specs: pendingQueue.map((c) => ({
                blueprintId: c.spec.blueprintId,
                customModelKey: c.spec.customModelKey,
                colorHex: c.spec.colorHex
              })),
              maxBytes: 700 * 1024
            })
          ).catch(() => null)

          const modelsMap = res?.ok && res.models ? res.models : {}
          const remaining = []
          const parseTasks = []
          for (const item of pendingQueue) {
            const entry = modelsMap[item.rpcKey]
            if (entry?.ok && entry.glbBase64) {
              parseTasks.push(
                this.parseGlbBase64ToTemplate(item.key, entry.glbBase64)
                  .then((root) => {
                    resolvers.get(item.key)?.(root)
                    resolvers.delete(item.key)
                    this.pendingLoads.delete(item.key)
                  })
                  .catch(() => {
                    resolvers.get(item.key)?.(null)
                    resolvers.delete(item.key)
                    this.pendingLoads.delete(item.key)
                  })
              )
            } else if (res?.truncated && !Object.prototype.hasOwnProperty.call(modelsMap, item.rpcKey)) {
              remaining.push(item)
            } else {
              resolvers.get(item.key)?.(null)
              resolvers.delete(item.key)
              this.pendingLoads.delete(item.key)
            }
          }
          await Promise.all(parseTasks)
          if (remaining.length === pendingQueue.length) break
          pendingQueue.splice(0, pendingQueue.length, ...remaining)
        }
      }
    } finally {
      for (const [key, resFn] of resolvers.entries()) {
        resFn(this.modelCache.get(key) || null)
        this.pendingLoads.delete(key)
      }
    }
  }

  scheduleGlbSelfHeal() {
    if (this.failedLoadRetryTimer || this.disposed) return
    this.failedLoadRetryTimer = setTimeout(() => {
      this.failedLoadRetryTimer = null
      if (this.disposed) return
      const coreHasBeacon = this.coreAnchor?.children?.some((c) => c.userData?.isLoadingBeacon)
      if (coreHasBeacon) {
        this.attachGlbModel(this.coreAnchor, { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00', scale: 1.75, y: 0.28 })
      }
      const ramielHasBeacon = this.ramielHolder?.children?.some((c) => c.userData?.isLoadingBeacon)
      if (ramielHasBeacon) {
        this.attachGlbModel(this.ramielHolder, { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff', scale: 1.15, y: 0 })
      }
      if (this.latestSnap) {
        this.lastRenderSig = ''
        this.updateSnapshot(this.latestSnap)
      }
    }, 3000)
  }

  async loadGlbTemplate(spec) {
    const key = makeModelCacheKey(spec)
    if (this.modelCache.has(key)) return this.modelCache.get(key)
    if (this.pendingLoads.has(key)) return this.pendingLoads.get(key)

    const p = (async () => {
      try {
        const buf = await this.fetchGlbBufferWithRetry(spec)
        const gltf = await new Promise((resolve, reject) => {
          this.gltfLoader.parse(buf, '', resolve, reject)
        })
        if (this.disposed) {
          disposeObject3D(gltf.scene)
          return null
        }
        const root = gltf.scene || new THREE.Group()
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true
            obj.receiveShadow = true
          }
        })
        addCadEdgeOverlays(root, 0x94d8ff, 0.26)
        setCadEdgeVisibility(root, this.showCadEdges)
        this.modelCache.set(key, root)
        this.onGlbStatus({ ok: true, key })
        return root
      } catch (err) {
        this.onGlbStatus({ ok: false, key, error: err?.message || String(err) })
        this.scheduleGlbSelfHeal()
        return null
      } finally {
        this.pendingLoads.delete(key)
      }
    })()

    this.pendingLoads.set(key, p)
    return p
  }

  attachGlbModel(parent, spec) {
    const cached = this.modelCache.get(makeModelCacheKey(spec))
    const s = spec.scale || 1
    if (cached) {
      const clone = cached.clone()
      clone.scale.set(s, s, s)
      clone.position.y = spec.y ?? 0
      setCadEdgeVisibility(clone, this.showCadEdges)
      parent.add(clone)
      return
    }
    const existingBeacon = parent.children.find((c) => c.userData?.isLoadingBeacon)
    const beacon = existingBeacon || createLoadingBeacon(spec.colorHex || '#00f0ff')
    if (!existingBeacon) {
      beacon.scale.set(s, s, s)
      beacon.position.y = spec.y ?? 0
      parent.add(beacon)
    }

    this.loadGlbTemplate(spec).then((tpl) => {
      if (this.disposed || !isAttachedToScene(parent, this.scene)) return
      if (!tpl) {
        this.scheduleGlbSelfHeal()
        return
      }
      if (beacon.parent === parent) {
        disposeObject3D(beacon)
        parent.remove(beacon)
      }
      const clone = tpl.clone()
      clone.scale.set(s, s, s)
      clone.position.y = spec.y ?? 0
      setCadEdgeVisibility(clone, this.showCadEdges)
      parent.add(clone)
    })
  }

  updateSnapshot(snap) {
    if (!this.scene || !snap) return
    this.latestSnap = snap
    if (snap.config?.wallUrl) this.setWallFetchInfo(snap.config.wallUrl)
    this.applyDoctrine(snap.themeMode || 'hybrid')
    const hasNeedsYou = (snap.summary?.needsYouCount || 0) > 0
    this.atFieldMat.opacity = hasNeedsYou ? 0.22 : 0.0

    const sig = JSON.stringify({
      t: snap.themeMode,
      s: (snap.squads || []).map((q) => [q.id, q.colorHex, q.blueprintId, q.customModelKey, q.botIds]),
      b: (snap.bots || []).map((b) => [b.id, b.state, b.blueprintId, b.customModelKey, b.needsYouCount, b.squadId, b.activeSessionTitle]),
      h: (snap.hosts || []).map((h) => [h.id, h.online, h.activeWorkers, Boolean(h.rex?.available), h.rex?.oscCounts?.blocked ?? 0]),
      w: (snap.workers || []).map((w) => [w.id, w.host, w.bot, w.state, w.stalled]),
      k: snap.knowledgeOrbit
    })
    if (sig === this.lastRenderSig) {
      this.updateMetricsInPlace(snap)
      return
    }
    this.lastRenderSig = sig
    this.rebuildDynamicRings(snap)
  }

  updateMetricsInPlace(snap) {
    for (const host of snap.hosts || []) {
      const m = host.metrics
      const bars = this.hostGaugeBars.get(host.id)
      if (bars) {
        const vramPct = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : 0
        const pcts = [m?.cpuPct ?? 0, m?.ramPct ?? 0, m?.diskPct ?? 0, m?.gpu?.utilPct ?? 0, vramPct]
        bars.forEach((barMesh, idx) => {
          const h = Math.max(0.2, (Math.min(100, pcts[idx] ?? 0) / 100) * 3.4)
          barMesh.scale.y = h
          barMesh.position.y = h / 2 + 1.4
        })
      }
      const lbl = this.hostLabelEntries.get(host.id)
      if (lbl) {
        const archivedSuffix = lbl.archivedCount > 0 ? ` · +${lbl.archivedCount} arch` : ''
        lbl.text = `${host.label} · ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} · W:${host.activeWorkers}${archivedSuffix}`
      }
    }
  }

  clearGroup(group) {
    const protectedAssets = this.collectProtectedCacheAssets()
    while (group.children.length > 0) {
      const child = group.children[0]
      disposeObject3D(child, protectedAssets)
      group.remove(child)
    }
  }

  isRelatedConduit(conduit, pick) {
    if (!pick) return false
    if (pick.kind === 'bot') return conduit.botName === pick.botName || conduit.botId === pick.id
    if (pick.kind === 'squad') return conduit.squadId === pick.id
    if (pick.kind === 'host') return conduit.hostId === pick.id
    if (pick.kind === 'worker') return conduit.workerId === pick.id
    return false
  }

  refreshConduitSpotlight() {
    const focusPick = this.hoveredPick || this.selected
    for (const c of this.conduitEntries) {
      if (!focusPick) {
        c.mesh.material.opacity = c.baseOpacity
        c.mesh.scale.set(1, 1, 1)
      } else if (this.isRelatedConduit(c, focusPick)) {
        c.mesh.material.opacity = 0.94
        c.mesh.scale.set(1.25, 1.25, 1.25)
      } else {
        c.mesh.material.opacity = 0.08
        c.mesh.scale.set(0.8, 0.8, 0.8)
      }
    }
  }

  rebuildDynamicRings(snap) {
    this.clearGroup(this.hangarGroup)
    this.clearGroup(this.hostsGroup)
    this.clearGroup(this.conduitsGroup)
    this.clearGroup(this.orbitGroup)
    this.pickables = [this.coreAnchor]
    this.labelEntries = []
    this.hostGaugeBars.clear()
    this.hostLabelEntries.clear()
    this.animatedBots = []
    this.animatedOrbitals = []
    this.conduitEntries = []
    this.conduitPulses = []

    const squads = snap.squads || []
    const squadById = new Map(squads.map((s) => [s.id, s]))
    const botPosMap = new Map()
    const workerPosMap = new Map()

    const bots = snap.bots || []
    const orderedBots = []
    const seenBotIds = new Set()
    for (const sq of squads) {
      for (const b of bots) {
        if (b.squadId === sq.id && !seenBotIds.has(b.id)) {
          orderedBots.push(b)
          seenBotIds.add(b.id)
        }
      }
    }
    for (const b of bots) {
      if (!seenBotIds.has(b.id)) {
        orderedBots.push(b)
        seenBotIds.add(b.id)
      }
    }

    const botRadius = Math.max(14, (orderedBots.length * 4.5) / (2 * Math.PI))
    const hostRadius = Math.max(26, botRadius + 12.5)
    this.currentHostRadius = hostRadius
    this.gridUniforms.uBotRadius.value = botRadius
    this.gridUniforms.uHostRadius.value = hostRadius
    if (this.controls) {
      this.controls.maxDistance = Math.max(150, Math.round(hostRadius * 3.5))
    }
    if (!this.hasFramedInitialFleet && (orderedBots.length > 0 || (snap.hosts || []).length > 0)) {
      this.hasFramedInitialFleet = true
      const ov = this.getOverviewPreset()
      this.camera.position.set(...ov.pos)
      this.controls.target.set(...ov.target)
      this.controls.update()
      this.flyTarget = null
    }

    // 1. Squad Hangar Sectors (curved floor arcs + clean sector headers)
    const totalBots = Math.max(1, orderedBots.length)
    let cursorIdx = 0
    for (const sq of squads) {
      const sqBots = orderedBots.filter((b) => b.squadId === sq.id)
      const sqCount = sqBots.length
      if (sqCount <= 0) continue
      const startA = (cursorIdx / totalBots) * Math.PI * 2 - Math.PI / 2 - 0.08
      const sweepA = (sqCount / totalBots) * Math.PI * 2
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(botRadius - 2.35, botRadius - 1.95, Math.max(10, sqCount * 6), 1, startA, Math.max(0.14, sweepA - 0.06)),
        new THREE.MeshBasicMaterial({ color: sq.colorHex || '#00f0ff', side: THREE.DoubleSide, transparent: true, opacity: 0.52 })
      )
      arc.rotation.x = Math.PI / 2
      arc.position.y = 0.03
      this.hangarGroup.add(arc)

      const midA = startA + sweepA * 0.5
      const hx = Math.cos(midA) * (botRadius - 3.6)
      const hz = Math.sin(midA) * (botRadius - 3.6)
      const workingInSq = sqBots.filter((b) => b.state === 'working').length
      this.labelEntries.push({
        worldPos: new THREE.Vector3(hx, 0.85, hz),
        text: `${sq.name.toUpperCase()} (${workingInSq}/${sqCount})`,
        cls: workingInSq > 0 ? 'working squad-tag' : 'squad-tag',
        priority: 64,
        alwaysShow: false,
        showOnHoverOnly: false,
        pick: { kind: 'squad', id: sq.id, label: sq.name, worldPos: new THREE.Vector3(hx, 1.2, hz) }
      })

      cursorIdx += sqCount
    }

    // 2. Inner Ring: Bot Mechas (Active-first hierarchy; compact idle markers)
    orderedBots.forEach((bot, idx) => {
      const angle = (idx / totalBots) * Math.PI * 2 - Math.PI / 2
      const x = Math.cos(angle) * botRadius
      const z = Math.sin(angle) * botRadius
      const squad = squadById.get(bot.squadId)
      const colorHex = squad?.colorHex || '#00f0ff'
      const isWorking = bot.state === 'working'
      const isAlert = bot.needsYouCount > 0

      const unit = new THREE.Group()
      unit.position.set(x, 0, z)
      unit.lookAt(0, 0, 0)
      unit.userData.pick = { kind: 'bot', id: bot.id, botName: bot.name, squadId: bot.squadId, worldPos: new THREE.Vector3(x, 1.5, z) }
      this.hangarGroup.add(unit)
      this.pickables.push(unit)
      botPosMap.set(bot.name, new THREE.Vector3(x, 1.6, z))

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.65, 1.85, 0.22, 6),
        new THREE.MeshStandardMaterial({
          color: isWorking ? 0x13283d : 0x0d1626,
          metalness: 0.82,
          roughness: 0.25
        })
      )
      pad.position.y = 0.11
      pad.receiveShadow = true
      unit.add(pad)

      const trimRing = new THREE.Mesh(
        new THREE.RingGeometry(1.66, 1.84, 6),
        new THREE.MeshBasicMaterial({
          color: isAlert ? '#ffb800' : colorHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isWorking || isAlert ? 0.95 : 0.42
        })
      )
      trimRing.rotation.x = -Math.PI / 2
      trimRing.position.y = 0.23
      unit.add(trimRing)

      const mechaHolder = new THREE.Group()
      mechaHolder.position.y = 0.22
      unit.add(mechaHolder)
      this.attachGlbModel(mechaHolder, {
        blueprintId: bot.blueprintId,
        customModelKey: bot.customModelKey || squad?.customModelKey,
        colorHex,
        scale: isWorking || isAlert ? 1.32 : 1.18,
        y: 0
      })

      if (isWorking) {
        const beaconRing = new THREE.Mesh(
          new THREE.TorusGeometry(2.02, 0.045, 8, 32),
          new THREE.MeshBasicMaterial({ color: 0x00ff9d, transparent: true, opacity: 0.85 })
        )
        beaconRing.rotation.x = Math.PI / 2
        beaconRing.position.y = 0.28
        unit.add(beaconRing)
        this.animatedBots.push({ holder: mechaHolder, baseY: 0.22, phase: idx * 1.1 })
      }

      if (isAlert) {
        const alertRing = new THREE.Mesh(
          new THREE.TorusGeometry(2.18, 0.06, 8, 32),
          new THREE.MeshBasicMaterial({ color: 0xffb800 })
        )
        alertRing.rotation.x = Math.PI / 2
        alertRing.position.y = 0.36
        unit.add(alertRing)
      }

      const priority = isAlert ? 95 : isWorking ? 82 : 15
      const taskNote = isWorking && bot.activeSessionTitle ? ` · ${bot.activeSessionTitle.slice(0, 22)}` : ''
      const pctNote = typeof bot.progressPct === 'number' ? ` ${bot.progressPct}%` : ''
      this.labelEntries.push({
        worldPos: new THREE.Vector3(x, isWorking || isAlert ? 3.55 : 3.2, z),
        text: `${bot.shortName}${isWorking ? ` · ACTIVE${pctNote}${taskNote}` : ''}${isAlert ? ` [${bot.needsYouCount}!]` : ''}`,
        cls: isAlert ? 'alert' : isWorking ? 'working' : '',
        priority,
        alwaysShow: isAlert || isWorking,
        showOnHoverOnly: !isAlert && !isWorking,
        pick: unit.userData.pick
      })
    })

    // 3. Outer Ring: Compute Host Carriers + 5 Metric Columns + Aggregated Worker Pods
    const hosts = snap.hosts || []
    const totalHosts = Math.max(1, hosts.length)
    const visibleWorkerIds = new Set()

    hosts.forEach((host, hIdx) => {
      const angle = (hIdx / totalHosts) * Math.PI * 2 + 0.35
      const hx = Math.cos(angle) * hostRadius
      const hz = Math.sin(angle) * hostRadius
      const carrier = new THREE.Group()
      carrier.position.set(hx, 0, hz)
      carrier.lookAt(0, 0, 0)
      carrier.userData.pick = { kind: 'host', id: host.id, worldPos: new THREE.Vector3(hx, 1.5, hz) }
      this.hostsGroup.add(carrier)
      this.pickables.push(carrier)

      const hullColor = host.online ? '#22d3ee' : '#ef4444'
      this.attachGlbModel(carrier, { blueprintId: 'host-carrier', colorHex: hullColor, scale: 1.4, y: 0 })

      const m = host.metrics
      const vramPct = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : 0
      const cols = [
        { pct: m?.cpuPct ?? 0, color: 0x00f0ff },
        { pct: m?.ramPct ?? 0, color: 0x38bdf8 },
        { pct: m?.diskPct ?? 0, color: 0xa77bff },
        { pct: m?.gpu?.utilPct ?? 0, color: 0x00ff9d },
        { pct: vramPct, color: 0xffb800 }
      ]
      const barMeshes = []
      cols.forEach((c, cIdx) => {
        const h = Math.max(0.2, (Math.min(100, c.pct) / 100) * 3.4)
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, 1.0, 0.24),
          new THREE.MeshStandardMaterial({
            color: c.color,
            emissive: c.color,
            emissiveIntensity: 0.9,
            roughness: 0.2
          })
        )
        bar.scale.y = h
        bar.position.set(-1.1 + cIdx * 0.55, h / 2 + 1.4, -1.35)
        carrier.add(bar)
        barMeshes.push(bar)
      })
      this.hostGaugeBars.set(host.id, barMeshes)

      if (host.rex?.available) {
        const rexRing = new THREE.Mesh(
          new THREE.RingGeometry(2.65, 2.82, 32),
          new THREE.MeshBasicMaterial({
            color: host.rex.oscCounts.blocked > 0 ? 0xffb800 : 0x00ff9d,
            side: THREE.DoubleSide
          })
        )
        rexRing.rotation.x = -Math.PI / 2
        rexRing.position.y = 0.08
        carrier.add(rexRing)
      }

      const workerPriority = (state) => {
        if (state === 'permission') return 4
        if (state === 'working') return 3
        if (state === 'failed') return 2
        if (state === 'succeeded') return 1
        return 0
      }
      const allHostWorkers = (snap.workers || [])
        .filter((w) => w.host === host.id)
        .slice()
        .sort((a, b) => {
          const pa = workerPriority(a.state)
          const pb = workerPriority(b.state)
          if (pa !== pb) return pb - pa
          return (b.lastActivityAt || 0) - (a.lastActivityAt || 0)
        })

      // Show all active/blocked/failed pods up to 6, plus at most 1-2 recent pods; aggregate older completed pods
      const activeOrImportant = allHostWorkers.filter((w) => w.state === 'working' || w.state === 'permission' || w.state === 'failed')
      const visiblePods = (activeOrImportant.length > 0 ? activeOrImportant : allHostWorkers.slice(0, 2)).slice(0, 6)
      const archivedCount = Math.max(0, allHostWorkers.length - visiblePods.length)

      const archivedSuffix = archivedCount > 0 ? ` · +${archivedCount} arch` : ''
      const hostLbl = {
        worldPos: new THREE.Vector3(hx, 4.7, hz),
        text: `${host.label} · ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} · W:${host.activeWorkers}${archivedSuffix}`,
        cls: !host.online ? 'alert' : host.activeWorkers > 0 ? 'working' : '',
        priority: 75,
        alwaysShow: true,
        showOnHoverOnly: false,
        archivedCount,
        pick: carrier.userData.pick
      }
      this.labelEntries.push(hostLbl)
      this.hostLabelEntries.set(host.id, hostLbl)

      visiblePods.forEach((w, wIdx) => {
        visibleWorkerIds.add(w.id)
        const wa = angle + (wIdx - (visiblePods.length - 1) / 2) * 0.26
        const wr = hostRadius - 4.0
        const wx = Math.cos(wa) * wr
        const wz = Math.sin(wa) * wr
        const wy = 1.65 + (wIdx % 2) * 0.65
        const pod = new THREE.Group()
        pod.position.set(wx, wy, wz)
        pod.userData.pick = { kind: 'worker', id: w.id, botName: w.bot, hostId: host.id, squadId: w.squadId, worldPos: new THREE.Vector3(wx, wy, wz) }
        this.hostsGroup.add(pod)
        this.pickables.push(pod)
        workerPosMap.set(w.id, new THREE.Vector3(wx, wy + 0.5, wz))

        this.attachGlbModel(pod, {
          blueprintId: 'worker-pod',
          colorHex: stateColorHex(w.state),
          scale: 0.72,
          y: 0
        })
      })
    })

    // 4. Spotlight Plasma Conduits (active/blocked/failed or related to selected/hovered)
    for (const w of snap.workers || []) {
      if (!w.bot || !visibleWorkerIds.has(w.id)) continue
      const fromPos = botPosMap.get(w.bot)
      const toPos = workerPosMap.get(w.id)
      if (!fromPos || !toPos) continue
      const squad = squadById.get(w.squadId)
      const colorHex = w.state === 'permission' ? '#ffb800' : w.state === 'failed' ? '#ff2a5f' : squad?.colorHex || '#00f0ff'
      const isLive = w.state === 'working' || w.state === 'permission'
      const baseOpacity = isLive ? 0.76 : 0.22
      const mid = fromPos.clone().lerp(toPos, 0.5)
      mid.y += 4.2
      const curve = new THREE.QuadraticBezierCurve3(fromPos, mid, toPos)
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, isLive ? 0.065 : 0.035, 8, false),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: baseOpacity
        })
      )
      this.conduitsGroup.add(tube)
      this.conduitEntries.push({
        mesh: tube,
        baseOpacity,
        botName: w.bot,
        botId: bots.find((b) => b.name === w.bot)?.id || '',
        squadId: w.squadId,
        hostId: w.host,
        workerId: w.id
      })

      if (isLive) {
        const pulse = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        )
        this.conduitsGroup.add(pulse)
        this.conduitPulses.push({ curve, mesh: pulse, t: Math.random(), speed: 0.35 + Math.random() * 0.25 })
      }
    }
    this.refreshConduitSpotlight()

    // 5. High-Orbit Knowledge & Capability Ring (Y = +12.5, R = 20)
    const ko = snap.knowledgeOrbit
    const orbitY = 12.5
    const orbitR = 20
    const orbitals = [
      {
        id: 'wiki',
        tab: 'wiki',
        blueprintId: 'wiki-spire',
        colorHex: '#38bdf8',
        label: `WIKI · ${ko?.wiki?.available ? 'ONLINE' : 'OFFLINE'}`,
        angle: Math.PI * 0.25
      },
      {
        id: 'memory',
        tab: 'memory',
        blueprintId: 'memory-cube',
        colorHex: '#a77bff',
        label: `MEMORY · ${ko?.memory?.totalLines ?? 0}L`,
        angle: Math.PI * 0.75
      },
      {
        id: 'skills',
        tab: 'skills',
        blueprintId: 'skill-cartridge',
        colorHex: '#10b981',
        label: `SKILLS · ${(ko?.skills?.installedCount ?? 0) + (ko?.skills?.globalCount ?? 0) + (ko?.skills?.perBotCount ?? 0)}`,
        angle: Math.PI * 1.25
      },
      {
        id: 'mcp',
        tab: 'mcp',
        blueprintId: 'mcp-pylon',
        colorHex: '#f59e0b',
        label: `MCP · ${(ko?.mcp?.globalCount ?? 0) + (ko?.mcp?.perBotCount ?? 0)}`,
        angle: Math.PI * 1.75
      }
    ]

    const orbitRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(orbitR, 0.04, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28 })
    )
    orbitRingMesh.rotation.x = Math.PI / 2
    orbitRingMesh.position.y = orbitY
    this.orbitGroup.add(orbitRingMesh)

    orbitals.forEach((orb, idx) => {
      const ox = Math.cos(orb.angle) * orbitR
      const oz = Math.sin(orb.angle) * orbitR
      const node = new THREE.Group()
      node.position.set(ox, orbitY, oz)
      node.userData.pick = { kind: 'knowledge', id: orb.id, tab: orb.tab, worldPos: new THREE.Vector3(ox, orbitY, oz) }
      this.orbitGroup.add(node)
      this.pickables.push(node)

      this.attachGlbModel(node, { blueprintId: orb.blueprintId, colorHex: orb.colorHex, scale: 1.15, y: 0 })
      this.animatedOrbitals.push({ node, baseY: orbitY, phase: idx * 1.5 })

      const tetherGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 4.4, 0),
        new THREE.Vector3(ox, orbitY, oz)
      ])
      this.orbitGroup.add(
        new THREE.Line(
          tetherGeo,
          new THREE.LineBasicMaterial({ color: orb.colorHex, transparent: true, opacity: 0.14 })
        )
      )

      this.labelEntries.push({
        worldPos: new THREE.Vector3(ox, orbitY + 2.8, oz),
        text: orb.label,
        cls: '',
        priority: 52,
        alwaysShow: false,
        showOnHoverOnly: false,
        pick: node.userData.pick
      })
    })
  }

  updatePointer(e) {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  }

  pickUnderPointer() {
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.pickables, true)
    if (hits.length === 0) return null
    let cur = hits[0].object
    while (cur && !cur.userData?.pick) {
      cur = cur.parent
    }
    return cur?.userData?.pick || null
  }

  handlePointerMove(e) {
    this.updatePointer(e)
    const nextHover = this.pickUnderPointer()
    const prevKey = this.hoveredPick ? `${this.hoveredPick.kind}:${this.hoveredPick.id}` : ''
    const nextKey = nextHover ? `${nextHover.kind}:${nextHover.id}` : ''
    if (prevKey !== nextKey) {
      this.hoveredPick = nextHover
      this.canvas.style.cursor = nextHover ? 'pointer' : 'grab'
      this.refreshConduitSpotlight()
      this.onHover(nextHover)
    }
  }

  handlePointerClick(e) {
    this.updatePointer(e)
    const pick = this.pickUnderPointer()
    if (!pick) return
    this.selected = pick
    this.refreshConduitSpotlight()
    this.onSelect(this.selected)
  }

  handlePointerDblClick(e) {
    this.updatePointer(e)
    const pick = this.pickUnderPointer()
    if (pick) {
      this.selected = pick
      this.refreshConduitSpotlight()
      this.onSelect(this.selected)
      this.focusSelected()
    }
  }

  handleResize() {
    if (!this.renderer) return
    const parent = this.canvas.parentElement
    if (!parent) return
    const w = Math.max(220, parent.clientWidth)
    const h = Math.max(180, parent.clientHeight)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
  }

  projectLabels() {
    if (!this.labelsEl) return
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    if (!w || !h) return

    while (this.labelsEl.children.length < this.labelEntries.length) {
      const el = document.createElement('div')
      el.className = 'tag-3d'
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        if (el._pick) {
          this.selected = el._pick
          this.refreshConduitSpotlight()
          this.onSelect(el._pick)
        }
      })
      this.labelsEl.appendChild(el)
    }
    while (this.labelsEl.children.length > this.labelEntries.length) {
      this.labelsEl.removeChild(this.labelsEl.lastChild)
    }

    const vec = new THREE.Vector3()
    const compactWidth = w < 620
    const projected = this.labelEntries.map((entry, i) => {
      const isSel = Boolean(this.selected && this.selected.id === entry.pick.id && this.selected.kind === entry.pick.kind)
      const isHov = Boolean(this.hoveredPick && this.hoveredPick.id === entry.pick.id && this.hoveredPick.kind === entry.pick.kind)
      if (entry.showOnHoverOnly && !isSel && !isHov) {
        return { i, visible: false, isSel, isHov, prio: 0 }
      }
      if (compactWidth && entry.cls.includes('squad-tag') && !isSel && !isHov) {
        return { i, visible: false, isSel, isHov, prio: 0 }
      }
      vec.copy(entry.worldPos).project(this.camera)
      if (vec.z > 1 || vec.z < -1) return { i, visible: false, isSel, isHov, prio: 0 }
      const x = (vec.x * 0.5 + 0.5) * w
      const y = (-vec.y * 0.5 + 0.5) * h
      if (x < -40 || x > w + 40 || y < 14 || y > h) return { i, visible: false, isSel, isHov, prio: 0 }
      const prio = isSel ? 120 : isHov ? 110 : (entry.priority ?? 20)
      return { i, visible: true, x, y, isSel, isHov, prio, entry }
    })

    const sorted = projected.filter((p) => p.visible).sort((a, b) => b.prio - a.prio)
    const placed = []
    const visibleSet = new Set()

    for (const item of sorted) {
      const boxW = Math.min(260, Math.max(72, item.entry.text.length * 6.6 + 18))
      const boxH = 20
      const clampedX = Math.max(boxW / 2 + 12, Math.min(w - boxW / 2 - 12, item.x))
      const narrow = w <= 780
      const camPillHalfBand = narrow ? w * 0.48 : 175
      const inBottomCamPillBand = Math.abs(clampedX - w / 2) < camPillHalfBand
      const bottomSafe = narrow ? 96 : 56
      const maxLabelY = inBottomCamPillBand ? Math.max(44, h - bottomSafe) : h - (narrow ? 28 : 14)
      const clampedY = Math.max(24, Math.min(maxLabelY, item.y))
      item.y = clampedY
      const left = clampedX - boxW / 2
      const right = clampedX + boxW / 2
      const top = clampedY - boxH
      const bottom = clampedY
      item.clampedX = clampedX
      const overlaps = placed.some(
        (r) => left < r.right + 5 && right > r.left - 5 && top < r.bottom + 4 && bottom > r.top - 4
      )
      if (!overlaps || item.isSel || item.isHov || (item.entry.alwaysShow && placed.length < 10)) {
        visibleSet.add(item.i)
        placed.push({ left, right, top, bottom })
      }
    }

    for (const p of projected) {
      const el = this.labelsEl.children[p.i]
      if (!p.visible || !visibleSet.has(p.i)) {
        el.style.display = 'none'
        continue
      }
      el.style.display = 'block'
      el.style.left = `${(p.clampedX ?? p.x).toFixed(1)}px`
      el.style.top = `${p.y.toFixed(1)}px`
      el.textContent = p.entry.text
      el.className = `tag-3d ${p.entry.cls}${p.isSel ? ' selected' : ''}`
      el._pick = p.entry.pick
    }
  }

  animate() {
    if (this.disposed) return
    requestAnimationFrame(() => this.animate())
    if (this.contextLost) return

    this.timer.update()
    const dt = Math.min(0.05, Math.max(0, this.timer.getDelta()))
    const elapsed = Math.max(0, this.timer.getElapsed())
    this.gridUniforms.uTime.value = elapsed

    if (this.ramielHolder) {
      this.ramielHolder.rotation.y += dt * 0.45
      this.ramielHolder.position.y = (this.ramielBaseY || 6.3) + Math.sin(elapsed * 1.5) * 0.25
    }
    if (this.psychoRing) {
      this.psychoRing.rotation.z -= dt * 0.35
    }
    if (this.atFieldMesh && this.atFieldMat.opacity > 0) {
      this.atFieldMesh.rotation.y += dt * 0.25
      const s = 1 + Math.sin(elapsed * 3.0) * 0.03
      this.atFieldMesh.scale.set(s, s, s)
    }

    for (const ab of this.animatedBots) {
      ab.holder.position.y = ab.baseY + Math.sin(elapsed * 2.6 + ab.phase) * 0.12
    }
    for (const orb of this.animatedOrbitals) {
      orb.node.rotation.y += dt * 0.4
      orb.node.position.y = orb.baseY + Math.sin(elapsed * 1.2 + orb.phase) * 0.35
    }
    for (const cp of this.conduitPulses) {
      cp.t = (cp.t + dt * cp.speed) % 1
      cp.curve.getPoint(cp.t, cp.mesh.position)
    }

    if (this.tourActive) {
      this.tourAngle += dt * 0.22
      const tourR = Math.max(40, Math.round(this.currentHostRadius * 1.45))
      this.camera.position.set(
        Math.cos(this.tourAngle) * tourR,
        Math.round(this.currentHostRadius * 0.85) + Math.sin(this.tourAngle * 0.7) * 5,
        Math.sin(this.tourAngle) * tourR
      )
      this.controls.target.set(0, 2.2, 0)
    } else if (this.flyTarget) {
      this.camera.position.lerp(this.flyTarget.pos, 0.12)
      this.controls.target.lerp(this.flyTarget.target, 0.12)
      if (this.camera.position.distanceTo(this.flyTarget.pos) < 0.2) {
        this.flyTarget = null
      }
    }

    this.controls.update()
    this.renderer.render(this.scene, this.camera)
    this.projectLabels()
  }

  dispose() {
    this.disposed = true
    if (this.failedLoadRetryTimer) {
      clearTimeout(this.failedLoadRetryTimer)
      this.failedLoadRetryTimer = null
    }
    window.removeEventListener('resize', this._onResize)
    this.canvas.removeEventListener('pointermove', this._onPointerMove)
    this.canvas.removeEventListener('click', this._onClick)
    this.canvas.removeEventListener('dblclick', this._onDblClick)
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored)
    this.timer?.dispose?.()
    if (this.scene) disposeObject3D(this.scene)
    for (const root of this.modelCache.values()) {
      disposeObject3D(root)
    }
    this.modelCache.clear()
    this.envTarget?.dispose?.()
    this.pmremGenerator?.dispose?.()
    this.controls?.dispose()
    this.renderer?.dispose()
  }
}

export class ForgePreview3D {
  constructor(canvas, opts = {}) {
    this.canvas = canvas
    this.gltfLoader = new GLTFLoader()
    this.disposed = false
    this.showEdges = opts.cadEdges !== false
    this.wireframe = Boolean(opts.wireframe)
    this.turntable = opts.turntable !== false
    this.defaultCamPos = new THREE.Vector3(3.2, 2.4, 3.6)
    this.defaultTarget = new THREE.Vector3(0, 0.9, 0)

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
    } catch {
      return
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.18

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x050b18)

    try {
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer)
      this.pmremGenerator.compileEquirectangularShader()
      const roomEnv = new RoomEnvironment()
      this.envTarget = this.pmremGenerator.fromScene(roomEnv, 0.04)
      roomEnv.dispose()
      this.scene.environment = this.envTarget.texture
      this.scene.environmentIntensity = 1.15
    } catch {
      // ignore
    }

    this.camera = new THREE.PerspectiveCamera(44, 1.8, 0.05, 2000)
    this.camera.position.copy(this.defaultCamPos)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.target.copy(this.defaultTarget)

    this.scene.add(new THREE.AmbientLight(0xb8dcff, 0.95))
    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(6, 9, 6)
    this.scene.add(key)
    const fill = new THREE.DirectionalLight(0x60a5fa, 0.95)
    fill.position.set(-6, 4, -5)
    this.scene.add(fill)
    const rim = new THREE.PointLight(0x00f0ff, 14, 40)
    rim.position.set(-4, 3, -4)
    this.scene.add(rim)

    this.grid = new THREE.GridHelper(6, 12, 0x00f0ff, 0x1e293b)
    this.scene.add(this.grid)

    this.modelRoot = new THREE.Group()
    this.scene.add(this.modelRoot)
    this.resize()
    this.tick()
  }

  setCadEdges(enabled) {
    this.showEdges = Boolean(enabled)
    setCadEdgeVisibility(this.modelRoot, this.showEdges)
  }

  setWireframe(enabled) {
    this.wireframe = Boolean(enabled)
    this.modelRoot.traverse((obj) => {
      if (obj.isMesh && obj.material && !obj.userData?.isCadEdge) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) m.wireframe = this.wireframe
      }
    })
  }

  setTurntable(enabled) {
    this.turntable = Boolean(enabled)
  }

  resetCamera() {
    if (!this.camera || !this.controls) return
    this.camera.position.copy(this.defaultCamPos)
    this.controls.target.copy(this.defaultTarget)
    this.controls.update()
  }

  resize() {
    if (!this.renderer) return
    const w = Math.max(200, this.canvas.clientWidth || 360)
    const h = Math.max(150, this.canvas.clientHeight || 240)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
  }

  async setGlbBase64(b64) {
    if (this.disposed || !this.renderer || !b64) return
    const buf = decodeBase64ToArrayBuffer(b64)
    const gltf = await new Promise((resolve, reject) => this.gltfLoader.parse(buf, '', resolve, reject))
    if (this.disposed) {
      disposeObject3D(gltf.scene)
      return
    }
    while (this.modelRoot.children.length) {
      const child = this.modelRoot.children[0]
      disposeObject3D(child)
      this.modelRoot.remove(child)
    }
    const sceneObj = gltf.scene || new THREE.Group()
    addCadEdgeOverlays(sceneObj, 0x7dd3fc, 0.42)
    setCadEdgeVisibility(sceneObj, this.showEdges)
    this.modelRoot.add(sceneObj)
    this.setWireframe(this.wireframe)

    // Auto-frame any model unit (m, cm, mm) cleanly
    const box = new THREE.Box3().setFromObject(sceneObj)
    if (!box.isEmpty()) {
      const center = new THREE.Vector3()
      const size = new THREE.Vector3()
      box.getCenter(center)
      box.getSize(size)
      const maxDim = Math.max(0.5, size.x, size.y, size.z)
      const dist = maxDim * 1.95
      this.defaultTarget.copy(center)
      this.defaultCamPos.set(center.x + dist * 0.72, center.y + dist * 0.48, center.z + dist * 0.78)
      this.resetCamera()
      this.grid.position.y = box.min.y
      const gridScale = Math.max(0.5, maxDim / 2.2)
      this.grid.scale.set(gridScale, 1, gridScale)
    }
  }

  tick() {
    if (this.disposed || !this.renderer) return
    requestAnimationFrame(() => this.tick())
    if (this.turntable) {
      this.modelRoot.rotation.y += 0.008
    }
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    if (this.scene) disposeObject3D(this.scene)
    this.envTarget?.dispose?.()
    this.pmremGenerator?.dispose?.()
    this.controls?.dispose()
    this.renderer?.dispose()
  }
}
