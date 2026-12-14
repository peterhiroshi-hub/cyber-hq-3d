import * as THREE from '../vendor/three/three.module.min.js'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { GLTFLoader } from '../vendor/three/GLTFLoader.js'

const DOCTRINES = {
  hybrid: {
    bg: 0x030711,
    fog: 0x040b18,
    gridA: 0x00f0ff,
    gridB: 0xff8c00,
    ambientColor: 0x88bbee,
    ambientIntensity: 0.78,
    keyColor: 0xe6f7ff,
    keyIntensity: 2.25,
    rimA: 0x00f0ff,
    rimAIntensity: 28,
    rimB: 0x9d4edd,
    rimBIntensity: 24,
    atField: 0xff9900
  },
  gundam: {
    bg: 0x061226,
    fog: 0x081a34,
    gridA: 0x38bdf8,
    gridB: 0x00ff9d,
    ambientColor: 0xaad8ff,
    ambientIntensity: 0.95,
    keyColor: 0xffffff,
    keyIntensity: 2.55,
    rimA: 0x38bdf8,
    rimAIntensity: 32,
    rimB: 0xfbbf24,
    rimBIntensity: 28,
    atField: 0x00ff9d
  },
  eva: {
    bg: 0x13040b,
    fog: 0x1c0710,
    gridA: 0xff6b00,
    gridB: 0xa3ff12,
    ambientColor: 0xffb399,
    ambientIntensity: 0.72,
    keyColor: 0xffe4cc,
    keyIntensity: 2.35,
    rimA: 0xff5500,
    rimAIntensity: 34,
    rimB: 0xff1e56,
    rimBIntensity: 30,
    atField: 0xff3b00
  }
}

const CAMERA_PRESETS = {
  overview: { pos: [0, 28, 46], target: [0, 2.5, 0] },
  hangar: { pos: [0, 12, 24], target: [0, 1.5, 0] },
  hosts: { pos: [0, 20, 42], target: [0, 2.0, 0] },
  orbit: { pos: [0, 24, 34], target: [0, 10.5, 0] }
}

const TEX_KEYS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'alphaMap', 'envMap']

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

export class Scene3D {
  constructor(canvas, labelsEl, apiRequest, callbacks = {}) {
    this.canvas = canvas
    this.labelsEl = labelsEl
    this.apiRequest = apiRequest
    this.onSelect = callbacks.onSelect || (() => {})
    this.onWebGlError = callbacks.onWebGlError || (() => {})
    this.onWebGlRestored = callbacks.onWebGlRestored || (() => {})

    this.gltfLoader = new GLTFLoader()
    this.modelCache = new Map()
    this.pendingLoads = new Map()
    this.pickables = []
    this.labelEntries = []
    this.hostGaugeBars = new Map()
    this.hostLabelEntries = new Map()
    this.animatedBots = []
    this.animatedOrbitals = []
    this.conduitPulses = []
    this.selected = null
    this.hoveredObj = null
    this.tourActive = false
    this.tourAngle = 0
    this.flyTarget = null
    this.themeMode = 'hybrid'
    this.lastRenderSig = ''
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
    this.renderer.toneMappingExposure = 1.2
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.2, 300)
    const initOv = this.getOverviewPreset()
    this.camera.position.set(...initOv.pos)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.07
    this.controls.maxDistance = 140
    this.controls.minDistance = 6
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

    this._onPointerMove = (e) => this.updatePointer(e)
    this._onClick = (e) => this.handlePointerClick(e)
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
    this.canvas.addEventListener('webglcontextlost', this._onContextLost)
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored)

    this.timer = new THREE.Timer()
    this.timer.connect(document)
    this.animate()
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
    this.ambientLight = new THREE.AmbientLight(0x88bbee, 0.78)
    this.scene.add(this.ambientLight)

    this.keyLight = new THREE.DirectionalLight(0xe6f7ff, 2.25)
    this.keyLight.position.set(22, 40, 24)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(1024, 1024)
    this.keyLight.shadow.camera.left = -42
    this.keyLight.shadow.camera.right = 42
    this.keyLight.shadow.camera.top = 42
    this.keyLight.shadow.camera.bottom = -42
    this.keyLight.shadow.camera.near = 1
    this.keyLight.shadow.camera.far = 120
    this.keyLight.shadow.bias = -0.0005
    this.keyLight.shadow.camera.updateProjectionMatrix()
    this.scene.add(this.keyLight)

    this.rimLightA = new THREE.PointLight(0x00f0ff, 28, 85, 1.35)
    this.rimLightA.position.set(-20, 14, -18)
    this.scene.add(this.rimLightA)

    this.rimLightB = new THREE.PointLight(0x9d4edd, 24, 85, 1.35)
    this.rimLightB.position.set(20, 12, 18)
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
          float ringBot = smoothstep(0.20, 0.0, abs(dist - uBotRadius));
          float ringHost = smoothstep(0.24, 0.0, abs(dist - uHostRadius));
          float ringCore = smoothstep(0.18, 0.0, abs(dist - 5.2));
          vec2 g = abs(fract(vWorld.xz * 0.35 - 0.5) - 0.5) / fwidth(vWorld.xz * 0.35);
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          float pulse = 0.58 + 0.42 * sin(dist * 0.38 - uTime * 1.8);
          float fade = smoothstep(68.0, 10.0, dist);
          vec3 col = mix(uColorA, uColorB, clamp(dist / max(28.0, uHostRadius + 4.0), 0.0, 1.0));
          float alpha = (line * 0.22 + (ringBot + ringHost + ringCore) * 0.58 * pulse) * fade;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
        }
      `
    })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(68, 84), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.02
    this.scene.add(floor)
  }

  buildStarfield() {
    const count = 650
    const pos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const r = 74 + Math.random() * 68
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.65 + 2
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.starMat = new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.16, transparent: true, opacity: 0.78 })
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

    // Luminous stepped octagonal command dais under MAGI Core
    const daisBase = new THREE.Mesh(
      new THREE.CylinderGeometry(4.6, 5.1, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0x0b1526, metalness: 0.82, roughness: 0.26 })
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

    // Scaled & elevated NERV Central Dogma + MAGI Triad
    this.attachGlbModel(this.coreAnchor, { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00', scale: 1.75, y: 0.28 })

    // Hovering Ramiel Octahedron cleanly above MAGI Triad at Y = 6.2
    this.ramielBaseY = 6.2
    this.ramielHolder = new THREE.Group()
    this.ramielHolder.position.set(0, this.ramielBaseY, 0)
    this.attachGlbModel(this.ramielHolder, { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff', scale: 1.15, y: 0 })
    this.coreAnchor.add(this.ramielHolder)

    const psychoGeo = new THREE.TorusGeometry(5.3, 0.065, 12, 64)
    this.psychoMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00f0ff,
      emissiveIntensity: 1.45,
      roughness: 0.2,
      metalness: 0.8
    })
    this.psychoRing = new THREE.Mesh(psychoGeo, this.psychoMat)
    this.psychoRing.rotation.x = Math.PI / 2
    this.psychoRing.position.y = 0.48
    this.coreGroup.add(this.psychoRing)

    // AT-Field hexagonal containment barrier (visible when Needs You > 0)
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
    this.scene.fog = new THREE.FogExp2(d.fog, 0.0095)
    this.ambientLight.color.setHex(d.ambientColor)
    this.ambientLight.intensity = d.ambientIntensity
    this.keyLight.color.setHex(d.keyColor)
    this.keyLight.intensity = d.keyIntensity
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
    return {
      pos: [0, Math.round(r * 0.96), Math.round(r * 1.72)],
      target: [0, 2.2, 0]
    }
  }

  setCameraPreset(preset) {
    if (preset === 'tour') {
      this.tourActive = !this.tourActive
      return this.tourActive
    }
    this.tourActive = false
    const p = preset === 'overview' ? this.getOverviewPreset() : CAMERA_PRESETS[preset]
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
    horiz.normalize().multiplyScalar(11)
    horiz.y = 6.5
    this.flyTarget = {
      pos: tp.clone().add(horiz),
      target: tp.clone().add(new THREE.Vector3(0, 1.4, 0))
    }
  }

  async loadGlbTemplate(spec) {
    const key = `${spec.blueprintId || ''}|${spec.customModelKey || ''}|${spec.colorHex || ''}`
    if (this.modelCache.has(key)) return this.modelCache.get(key)
    if (this.pendingLoads.has(key)) return this.pendingLoads.get(key)

    const p = (async () => {
      try {
        const res = await this.apiRequest('hq3d.getModelGlb', {
          blueprintId: spec.blueprintId,
          customModelKey: spec.customModelKey,
          colorHex: spec.colorHex
        })
        if (!res?.ok || !res.glbBase64) throw new Error('GLB RPC missing data')
        const buf = decodeBase64ToArrayBuffer(res.glbBase64)
        const gltf = await new Promise((resolve, reject) => {
          this.gltfLoader.parse(buf, '', resolve, reject)
        })
        const root = gltf.scene || new THREE.Group()
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true
            obj.receiveShadow = true
          }
        })
        this.modelCache.set(key, root)
        return root
      } catch {
        const fb = new THREE.Group()
        const mat = new THREE.MeshStandardMaterial({
          color: spec.colorHex || '#00f0ff',
          metalness: 0.7,
          roughness: 0.25
        })
        const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.8, 0), mat)
        mesh.position.y = 1.0
        fb.add(mesh)
        return fb
      } finally {
        this.pendingLoads.delete(key)
      }
    })()

    this.pendingLoads.set(key, p)
    return p
  }

  attachGlbModel(parent, spec) {
    this.loadGlbTemplate(spec).then((tpl) => {
      if (this.disposed) return
      const clone = tpl.clone()
      const s = spec.scale || 1
      clone.scale.set(s, s, s)
      clone.position.y = spec.y ?? 0
      parent.add(clone)
    })
  }

  updateSnapshot(snap) {
    if (!this.scene || !snap) return
    this.applyDoctrine(snap.themeMode || 'hybrid')
    const hasNeedsYou = (snap.summary?.needsYouCount || 0) > 0
    this.atFieldMat.opacity = hasNeedsYou ? 0.22 : 0.0

    // Structural signature ONLY: excludes continuously varying cpuPct/ramPct/diskPct/gpu.utilPct
    const sig = JSON.stringify({
      t: snap.themeMode,
      s: (snap.squads || []).map((q) => [q.id, q.colorHex, q.blueprintId, q.customModelKey, q.botIds]),
      b: (snap.bots || []).map((b) => [b.id, b.state, b.blueprintId, b.customModelKey, b.needsYouCount, b.squadId]),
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
        lbl.text = `${host.label} · ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} · W:${host.activeWorkers}`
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
    this.conduitPulses = []

    const squads = snap.squads || []
    const squadById = new Map(squads.map((s) => [s.id, s]))
    const botPosMap = new Map()
    const workerPosMap = new Map()

    // Group Bots into distinct Squad sectors and scale dynamic radii cleanly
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

    const botRadius = Math.max(14, (orderedBots.length * 4.4) / (2 * Math.PI))
    const hostRadius = Math.max(26, botRadius + 12)
    this.currentHostRadius = hostRadius
    this.gridUniforms.uBotRadius.value = botRadius
    this.gridUniforms.uHostRadius.value = hostRadius
    if (this.controls) {
      this.controls.maxDistance = Math.max(140, Math.round(hostRadius * 3.5))
    }
    if (!this.hasFramedInitialFleet && (orderedBots.length > 0 || (snap.hosts || []).length > 0)) {
      this.hasFramedInitialFleet = true
      const ov = this.getOverviewPreset()
      this.camera.position.set(...ov.pos)
      this.controls.target.set(...ov.target)
      this.controls.update()
      this.flyTarget = null
    }

    // Squad sector floor arcs
    const totalBots = Math.max(1, orderedBots.length)
    let cursorIdx = 0
    for (const sq of squads) {
      const sqCount = orderedBots.filter((b) => b.squadId === sq.id).length
      if (sqCount <= 0) continue
      const startA = (cursorIdx / totalBots) * Math.PI * 2 - Math.PI / 2 - 0.08
      const sweepA = (sqCount / totalBots) * Math.PI * 2
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(botRadius - 2.3, botRadius - 2.0, Math.max(8, sqCount * 6), 1, startA, Math.max(0.12, sweepA - 0.06)),
        new THREE.MeshBasicMaterial({ color: sq.colorHex || '#00f0ff', side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
      )
      arc.rotation.x = Math.PI / 2
      arc.position.y = 0.03
      this.hangarGroup.add(arc)
      cursorIdx += sqCount
    }

    // 1. Inner Ring (dynamic botRadius): Bot Mechas & Squad Catapults
    orderedBots.forEach((bot, idx) => {
      const angle = (idx / totalBots) * Math.PI * 2 - Math.PI / 2
      const x = Math.cos(angle) * botRadius
      const z = Math.sin(angle) * botRadius
      const squad = squadById.get(bot.squadId)
      const colorHex = squad?.colorHex || '#00f0ff'

      const unit = new THREE.Group()
      unit.position.set(x, 0, z)
      unit.lookAt(0, 0, 0)
      unit.userData.pick = { kind: 'bot', id: bot.id, botName: bot.name, squadId: bot.squadId, worldPos: new THREE.Vector3(x, 1.5, z) }
      this.hangarGroup.add(unit)
      this.pickables.push(unit)
      botPosMap.set(bot.name, new THREE.Vector3(x, 1.6, z))

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 1.95, 0.24, 6),
        new THREE.MeshStandardMaterial({ color: 0x101a2d, metalness: 0.78, roughness: 0.3 })
      )
      pad.position.y = 0.12
      unit.add(pad)

      const trimRing = new THREE.Mesh(
        new THREE.RingGeometry(1.75, 1.92, 6),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide })
      )
      trimRing.rotation.x = -Math.PI / 2
      trimRing.position.y = 0.25
      unit.add(trimRing)

      const mechaHolder = new THREE.Group()
      mechaHolder.position.y = 0.24
      unit.add(mechaHolder)
      this.attachGlbModel(mechaHolder, {
        blueprintId: bot.blueprintId,
        customModelKey: bot.customModelKey || squad?.customModelKey,
        colorHex,
        scale: 1.25,
        y: 0
      })

      if (bot.state === 'working') {
        const exhaust = new THREE.Mesh(
          new THREE.ConeGeometry(0.28, 0.9, 12),
          new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.75 })
        )
        exhaust.rotation.x = Math.PI
        exhaust.position.set(0, 0.6, -0.65)
        mechaHolder.add(exhaust)
        this.animatedBots.push({ holder: mechaHolder, baseY: 0.24, phase: idx * 1.1 })
      }

      if (bot.needsYouCount > 0) {
        const alertRing = new THREE.Mesh(
          new THREE.TorusGeometry(2.15, 0.05, 8, 32),
          new THREE.MeshBasicMaterial({ color: 0xffb800 })
        )
        alertRing.rotation.x = Math.PI / 2
        alertRing.position.y = 0.35
        unit.add(alertRing)
      }

      const priority = bot.needsYouCount > 0 ? 90 : bot.state === 'working' ? 70 : 20
      this.labelEntries.push({
        worldPos: new THREE.Vector3(x, 3.3, z),
        text: `${bot.shortName} · ${bot.state.toUpperCase()}${bot.needsYouCount > 0 ? ` [${bot.needsYouCount}!]` : ''}`,
        cls: bot.needsYouCount > 0 ? 'alert' : bot.state === 'working' ? 'working' : '',
        priority,
        alwaysShow: bot.needsYouCount > 0,
        pick: unit.userData.pick
      })
    })

    // 2. Outer Ring (dynamic hostRadius): Compute Host Carriers + 5 Metric Columns + Worker Pods
    const hosts = snap.hosts || []
    const totalHosts = Math.max(1, hosts.length)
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

      // 5 unit-height scaled 3D telemetry columns: CPU, RAM, DISK, GPU, VRAM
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
          new THREE.RingGeometry(2.6, 2.78, 32),
          new THREE.MeshBasicMaterial({
            color: host.rex.oscCounts.blocked > 0 ? 0xffb800 : 0x00ff9d,
            side: THREE.DoubleSide
          })
        )
        rexRing.rotation.x = -Math.PI / 2
        rexRing.position.y = 0.08
        carrier.add(rexRing)
      }

      const hostLbl = {
        worldPos: new THREE.Vector3(hx, 4.6, hz),
        text: `${host.label} · ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} · W:${host.activeWorkers}`,
        cls: !host.online ? 'alert' : host.activeWorkers > 0 ? 'working' : '',
        priority: 60,
        alwaysShow: false,
        pick: carrier.userData.pick
      }
      this.labelEntries.push(hostLbl)
      this.hostLabelEntries.set(host.id, hostLbl)

      const workerPriority = (state) => {
        if (state === 'working') return 3
        if (state === 'permission') return 2
        if (state === 'failed') return 1
        return 0
      }
      const hostWorkers = (snap.workers || [])
        .filter((w) => w.host === host.id)
        .slice()
        .sort((a, b) => {
          const pa = workerPriority(a.state)
          const pb = workerPriority(b.state)
          if (pa !== pb) return pb - pa
          return (b.lastActivityAt || 0) - (a.lastActivityAt || 0)
        })
        .slice(0, 10)
      hostWorkers.forEach((w, wIdx) => {
        const wa = angle + (wIdx - (hostWorkers.length - 1) / 2) * 0.22
        const wr = hostRadius - 4.2
        const wx = Math.cos(wa) * wr
        const wz = Math.sin(wa) * wr
        const wy = 1.6 + (wIdx % 2) * 0.7
        const pod = new THREE.Group()
        pod.position.set(wx, wy, wz)
        pod.userData.pick = { kind: 'worker', id: w.id, botName: w.bot, worldPos: new THREE.Vector3(wx, wy, wz) }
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

    // 3. 3D Plasma Beam Conduits (Strictly attributed Bot -> Worker only)
    for (const w of snap.workers || []) {
      if (!w.bot) continue
      const fromPos = botPosMap.get(w.bot)
      const toPos = workerPosMap.get(w.id)
      if (!fromPos || !toPos) continue
      const squad = squadById.get(w.squadId)
      const colorHex = w.state === 'permission' ? '#ffb800' : w.state === 'failed' ? '#ff2a5f' : squad?.colorHex || '#00f0ff'
      const mid = fromPos.clone().lerp(toPos, 0.5)
      mid.y += 4.2
      const curve = new THREE.QuadraticBezierCurve3(fromPos, mid, toPos)
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, w.state === 'working' ? 0.07 : 0.04, 8, false),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: w.state === 'working' ? 0.78 : 0.32
        })
      )
      this.conduitsGroup.add(tube)

      if (w.state === 'working' || w.state === 'permission') {
        const pulse = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        )
        this.conduitsGroup.add(pulse)
        this.conduitPulses.push({ curve, mesh: pulse, t: Math.random(), speed: 0.35 + Math.random() * 0.25 })
      }
    }

    // 4. High-Orbit Knowledge & Capability Ring (Y = +12.5, R = 20) — clears MAGI Core & Ramiel
    const ko = snap.knowledgeOrbit
    const orbitY = 12.5
    const orbitR = 20
    const orbitals = [
      {
        id: 'wiki',
        tab: 'wiki',
        blueprintId: 'wiki-spire',
        colorHex: '#38bdf8',
        label: `LLM WIKI · ${ko?.wiki?.available ? 'ONLINE' : 'OFFLINE'}`,
        angle: Math.PI * 0.25
      },
      {
        id: 'memory',
        tab: 'memory',
        blueprintId: 'memory-cube',
        colorHex: '#a77bff',
        label: `MEMORY · ${ko?.memory?.totalLines ?? 0}L (${ko?.memory?.botCount ?? 0} BOTS)`,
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
        label: `MCP GRID · ${(ko?.mcp?.globalCount ?? 0) + (ko?.mcp?.perBotCount ?? 0)}`,
        angle: Math.PI * 1.75
      }
    ]

    const orbitRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(orbitR, 0.045, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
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
          new THREE.LineBasicMaterial({ color: orb.colorHex, transparent: true, opacity: 0.25 })
        )
      )

      this.labelEntries.push({
        worldPos: new THREE.Vector3(ox, orbitY + 2.8, oz),
        text: orb.label,
        cls: '',
        priority: 50,
        alwaysShow: false,
        pick: node.userData.pick
      })
    })
  }

  updatePointer(e) {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  }

  handlePointerClick(e) {
    this.updatePointer(e)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.pickables, true)
    if (hits.length === 0) return
    let cur = hits[0].object
    while (cur && !cur.userData?.pick) {
      cur = cur.parent
    }
    if (cur?.userData?.pick) {
      this.selected = cur.userData.pick
      this.onSelect(this.selected)
    }
  }

  handleResize() {
    if (!this.renderer) return
    const parent = this.canvas.parentElement
    if (!parent) return
    const w = Math.max(240, parent.clientWidth)
    const h = Math.max(200, parent.clientHeight)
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
          this.onSelect(el._pick)
        }
      })
      this.labelsEl.appendChild(el)
    }
    while (this.labelsEl.children.length > this.labelEntries.length) {
      this.labelsEl.removeChild(this.labelsEl.lastChild)
    }

    const vec = new THREE.Vector3()
    const projected = this.labelEntries.map((entry, i) => {
      const isSel = Boolean(this.selected && this.selected.id === entry.pick.id && this.selected.kind === entry.pick.kind)
      vec.copy(entry.worldPos).project(this.camera)
      if (vec.z > 1 || vec.z < -1) return { i, visible: false, isSel, prio: 0 }
      const x = (vec.x * 0.5 + 0.5) * w
      const y = (-vec.y * 0.5 + 0.5) * h
      if (x < -40 || x > w + 40 || y < -20 || y > h + 20) return { i, visible: false, isSel, prio: 0 }
      const prio = isSel ? 100 : (entry.priority ?? 20)
      return { i, visible: true, x, y, isSel, prio, entry }
    })

    // Priority-sorted screen-space AABB decluttering
    const sorted = projected.filter((p) => p.visible).sort((a, b) => b.prio - a.prio)
    const placed = []
    const visibleSet = new Set()

    for (const item of sorted) {
      const boxW = Math.max(68, item.entry.text.length * 6.0 + 14)
      const boxH = 20
      const left = item.x - boxW / 2
      const right = item.x + boxW / 2
      const top = item.y - boxH
      const bottom = item.y
      const overlaps = placed.some(
        (r) => left < r.right + 4 && right > r.left - 4 && top < r.bottom + 3 && bottom > r.top - 3
      )
      if (!overlaps || item.isSel || item.entry.alwaysShow) {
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
      el.style.left = `${p.x.toFixed(1)}px`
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
      this.ramielHolder.position.y = (this.ramielBaseY || 6.2) + Math.sin(elapsed * 1.5) * 0.25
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
      this.camera.position.lerp(this.flyTarget.pos, 0.1)
      this.controls.target.lerp(this.flyTarget.target, 0.1)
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
    window.removeEventListener('resize', this._onResize)
    this.canvas.removeEventListener('pointermove', this._onPointerMove)
    this.canvas.removeEventListener('click', this._onClick)
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored)
    this.timer?.dispose?.()
    if (this.scene) disposeObject3D(this.scene)
    for (const root of this.modelCache.values()) {
      disposeObject3D(root)
    }
    this.modelCache.clear()
    this.controls?.dispose()
    this.renderer?.dispose()
  }
}

export class ForgePreview3D {
  constructor(canvas) {
    this.canvas = canvas
    this.gltfLoader = new GLTFLoader()
    this.disposed = false
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    } catch {
      return
    }
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(45, 2, 0.1, 100)
    this.camera.position.set(3.2, 2.4, 3.6)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.target.set(0, 0.9, 0)

    this.scene.add(new THREE.AmbientLight(0xaaccff, 0.9))
    const key = new THREE.DirectionalLight(0xffffff, 2.1)
    key.position.set(4, 6, 4)
    this.scene.add(key)
    const rim = new THREE.PointLight(0x00f0ff, 10, 20)
    rim.position.set(-3, 2, -3)
    this.scene.add(rim)

    const grid = new THREE.GridHelper(6, 12, 0x00f0ff, 0x1e293b)
    this.scene.add(grid)

    this.modelRoot = new THREE.Group()
    this.scene.add(this.modelRoot)
    this.resize()
    this.tick()
  }

  resize() {
    if (!this.renderer) return
    const w = Math.max(200, this.canvas.clientWidth || 360)
    const h = Math.max(150, this.canvas.clientHeight || 210)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
  }

  async setGlbBase64(b64) {
    if (!this.renderer || !b64) return
    const buf = decodeBase64ToArrayBuffer(b64)
    const gltf = await new Promise((resolve, reject) => this.gltfLoader.parse(buf, '', resolve, reject))
    while (this.modelRoot.children.length) {
      const child = this.modelRoot.children[0]
      disposeObject3D(child)
      this.modelRoot.remove(child)
    }
    this.modelRoot.add(gltf.scene)
  }

  tick() {
    if (this.disposed || !this.renderer) return
    requestAnimationFrame(() => this.tick())
    this.modelRoot.rotation.y += 0.008
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    if (this.scene) disposeObject3D(this.scene)
    this.controls?.dispose()
    this.renderer?.dispose()
  }
}
