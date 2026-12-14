import * as THREE from '../vendor/three/three.module.min.js'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { GLTFLoader } from '../vendor/three/GLTFLoader.js'

const DOCTRINES = {
  hybrid: {
    bg: 0x03060d,
    fog: 0x040914,
    gridA: 0x00f0ff,
    gridB: 0xff7b00,
    keyColor: 0xe6f7ff,
    rimA: 0x00f0ff,
    rimB: 0x9d4edd,
    atField: 0xff9900
  },
  gundam: {
    bg: 0x040a18,
    fog: 0x050e20,
    gridA: 0x38bdf8,
    gridB: 0x00ff9d,
    keyColor: 0xffffff,
    rimA: 0x38bdf8,
    rimB: 0xfbbf24,
    atField: 0x00ff9d
  },
  eva: {
    bg: 0x0b0409,
    fog: 0x12060c,
    gridA: 0xff7b00,
    gridB: 0xa3ff12,
    keyColor: 0xffe8d6,
    rimA: 0xff7b00,
    rimB: 0xff2a5f,
    atField: 0xff4500
  }
}

const CAMERA_PRESETS = {
  overview: { pos: [0, 26, 44], target: [0, 2, 0] },
  hangar: { pos: [0, 11, 23], target: [0, 1.5, 0] },
  hosts: { pos: [0, 18, 38], target: [0, 2, 0] },
  orbit: { pos: [0, 22, 30], target: [0, 8, 0] }
}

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

export class Scene3D {
  constructor(canvas, labelsEl, apiRequest, callbacks = {}) {
    this.canvas = canvas
    this.labelsEl = labelsEl
    this.apiRequest = apiRequest
    this.onSelect = callbacks.onSelect || (() => {})
    this.onWebGlError = callbacks.onWebGlError || (() => {})

    this.gltfLoader = new GLTFLoader()
    this.modelCache = new Map()
    this.pendingLoads = new Map()
    this.pickables = []
    this.labelEntries = []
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
    this.disposed = false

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
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.2, 260)
    this.camera.position.set(...CAMERA_PRESETS.overview.pos)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.07
    this.controls.maxDistance = 95
    this.controls.minDistance = 6
    this.controls.maxPolarAngle = Math.PI * 0.48
    this.controls.target.set(...CAMERA_PRESETS.overview.target)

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
    this.canvas.addEventListener('pointermove', this._onPointerMove)
    this.canvas.addEventListener('click', this._onClick)

    this.clock = new THREE.Clock()
    this.animate()
  }

  setupEnvironment() {
    this.ambientLight = new THREE.AmbientLight(0x88bbee, 0.75)
    this.scene.add(this.ambientLight)

    this.keyLight = new THREE.DirectionalLight(0xe6f7ff, 2.2)
    this.keyLight.position.set(20, 36, 22)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(1024, 1024)
    this.scene.add(this.keyLight)

    this.rimLightA = new THREE.PointLight(0x00f0ff, 26, 70, 1.4)
    this.rimLightA.position.set(-18, 12, -16)
    this.scene.add(this.rimLightA)

    this.rimLightB = new THREE.PointLight(0x9d4edd, 24, 70, 1.4)
    this.rimLightB.position.set(18, 10, 16)
    this.scene.add(this.rimLightB)
  }

  buildGeoFrontFloor() {
    this.gridUniforms = {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0x00f0ff) },
      uColorB: { value: new THREE.Color(0xff7b00) }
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
        varying vec3 vWorld;
        void main() {
          float dist = length(vWorld.xz);
          float ring14 = smoothstep(0.18, 0.0, abs(dist - 14.0));
          float ring26 = smoothstep(0.22, 0.0, abs(dist - 26.0));
          float ring6 = smoothstep(0.16, 0.0, abs(dist - 6.0));
          vec2 g = abs(fract(vWorld.xz * 0.35 - 0.5) - 0.5) / fwidth(vWorld.xz * 0.35);
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          float pulse = 0.55 + 0.45 * sin(dist * 0.4 - uTime * 1.8);
          float fade = smoothstep(46.0, 8.0, dist);
          vec3 col = mix(uColorA, uColorB, clamp(dist / 32.0, 0.0, 1.0));
          float alpha = (line * 0.22 + (ring14 + ring26 + ring6) * 0.55 * pulse) * fade;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `
    })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(46, 72), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.02
    this.scene.add(floor)
  }

  buildStarfield() {
    const count = 600
    const pos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const r = 42 + Math.random() * 68
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.65 + 2
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.starMat = new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.26, transparent: true, opacity: 0.75 })
    this.scene.add(new THREE.Points(geo, this.starMat))
  }

  buildCoreStation() {
    this.coreAnchor = new THREE.Group()
    this.coreAnchor.userData.pick = { kind: 'core', id: 'magi-core', label: 'NERV MAGI CORE' }
    this.coreGroup.add(this.coreAnchor)

    // Load Sculta MAGI Core + Ramiel Octahedron
    this.attachGlbModel(this.coreAnchor, { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00', scale: 1.45, y: 0 })
    this.ramielHolder = new THREE.Group()
    this.ramielHolder.position.set(0, 4.2, 0)
    this.attachGlbModel(this.ramielHolder, { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff', scale: 1.05, y: 0 })
    this.coreAnchor.add(this.ramielHolder)

    const psychoGeo = new THREE.TorusGeometry(4.2, 0.06, 12, 64)
    this.psychoMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00f0ff,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.8
    })
    this.psychoRing = new THREE.Mesh(psychoGeo, this.psychoMat)
    this.psychoRing.rotation.x = Math.PI / 2
    this.psychoRing.position.y = 0.4
    this.coreGroup.add(this.psychoRing)

    // AT-Field hexagonal containment barrier (visible when Needs You > 0)
    const atGeo = new THREE.IcosahedronGeometry(7.2, 1)
    this.atFieldMat = new THREE.MeshBasicMaterial({
      color: 0xff9900,
      wireframe: true,
      transparent: true,
      opacity: 0.0
    })
    this.atFieldMesh = new THREE.Mesh(atGeo, this.atFieldMat)
    this.atFieldMesh.position.y = 2.8
    this.coreGroup.add(this.atFieldMesh)
  }

  applyDoctrine(mode) {
    this.themeMode = DOCTRINES[mode] ? mode : 'hybrid'
    const d = DOCTRINES[this.themeMode]
    if (!this.scene) return
    this.scene.background = new THREE.Color(d.bg)
    this.scene.fog = new THREE.FogExp2(d.fog, 0.011)
    this.keyLight.color.setHex(d.keyColor)
    this.rimLightA.color.setHex(d.rimA)
    this.rimLightB.color.setHex(d.rimB)
    this.gridUniforms.uColorA.value.setHex(d.gridA)
    this.gridUniforms.uColorB.value.setHex(d.gridB)
    this.psychoMat.color.setHex(d.gridA)
    this.psychoMat.emissive.setHex(d.gridA)
    this.atFieldMat.color.setHex(d.atField)
    this.starMat.color.setHex(d.gridA)
  }

  setCameraPreset(preset) {
    if (preset === 'tour') {
      this.tourActive = !this.tourActive
      return this.tourActive
    }
    this.tourActive = false
    const p = CAMERA_PRESETS[preset]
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
    const offset = tp.clone().normalize().multiplyScalar(11)
    offset.y = 6.5
    this.flyTarget = {
      pos: tp.clone().add(offset),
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
        // Clean geometric fallback if a compile fails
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

    const sig = JSON.stringify({
      t: snap.themeMode,
      s: snap.squads.map((q) => [q.id, q.colorHex, q.blueprintId, q.customModelKey, q.botIds]),
      b: snap.bots.map((b) => [b.id, b.state, b.blueprintId, b.customModelKey, b.needsYouCount]),
      h: snap.hosts.map((h) => [h.id, h.online, h.metrics?.cpuPct, h.metrics?.ramPct, h.metrics?.diskPct, h.metrics?.gpu?.utilPct, h.rex?.sessionCount]),
      w: snap.workers.map((w) => [w.id, w.host, w.bot, w.state, w.stalled]),
      k: snap.knowledgeOrbit
    })
    if (sig === this.lastRenderSig) return
    this.lastRenderSig = sig

    this.rebuildDynamicRings(snap)
  }

  clearGroup(group) {
    while (group.children.length > 0) {
      group.remove(group.children[0])
    }
  }

  rebuildDynamicRings(snap) {
    this.clearGroup(this.hangarGroup)
    this.clearGroup(this.hostsGroup)
    this.clearGroup(this.conduitsGroup)
    this.clearGroup(this.orbitGroup)
    this.pickables = [this.coreAnchor]
    this.labelEntries = []
    this.animatedBots = []
    this.animatedOrbitals = []
    this.conduitPulses = []

    const squadById = new Map(snap.squads.map((s) => [s.id, s]))
    const botPosMap = new Map()
    const workerPosMap = new Map()

    // 1. Inner Ring (R = 14): Bot Mechas & Squad Catapults
    const bots = snap.bots || []
    const totalBots = Math.max(1, bots.length)
    bots.forEach((bot, idx) => {
      const angle = (idx / totalBots) * Math.PI * 2 - Math.PI / 2
      const r = 14
      const x = Math.cos(angle) * r
      const z = Math.sin(angle) * r
      const squad = squadById.get(bot.squadId)
      const colorHex = squad?.colorHex || '#00f0ff'

      const unit = new THREE.Group()
      unit.position.set(x, 0, z)
      unit.lookAt(0, 0, 0)
      unit.userData.pick = { kind: 'bot', id: bot.id, botName: bot.name, squadId: bot.squadId, worldPos: new THREE.Vector3(x, 1.5, z) }
      this.hangarGroup.add(unit)
      this.pickables.push(unit)
      botPosMap.set(bot.name, new THREE.Vector3(x, 1.6, z))

      // Hexagonal catapult pad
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

      // Mecha holder (bobs when working)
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

      // Working thruster glow + status ring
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

      this.labelEntries.push({
        worldPos: new THREE.Vector3(x, 3.3, z),
        text: `${bot.shortName} · ${bot.state.toUpperCase()}${bot.needsYouCount > 0 ? ` [${bot.needsYouCount}!]` : ''}`,
        cls: bot.needsYouCount > 0 ? 'alert' : bot.state === 'working' ? 'working' : '',
        pick: unit.userData.pick
      })
    })

    // 2. Outer Ring (R = 26): Compute Host Carriers + 5 Metric Columns + Worker Pods
    const hosts = snap.hosts || []
    const totalHosts = Math.max(1, hosts.length)
    hosts.forEach((host, hIdx) => {
      const angle = (hIdx / totalHosts) * Math.PI * 2 + 0.35
      const r = 26
      const hx = Math.cos(angle) * r
      const hz = Math.sin(angle) * r
      const carrier = new THREE.Group()
      carrier.position.set(hx, 0, hz)
      carrier.lookAt(0, 0, 0)
      carrier.userData.pick = { kind: 'host', id: host.id, worldPos: new THREE.Vector3(hx, 1.5, hz) }
      this.hostsGroup.add(carrier)
      this.pickables.push(carrier)

      const hullColor = host.online ? '#22d3ee' : '#ef4444'
      this.attachGlbModel(carrier, { blueprintId: 'host-carrier', colorHex: hullColor, scale: 1.4, y: 0 })

      // 5 animated 3D telemetry columns: CPU, RAM, DISK, GPU, VRAM
      const m = host.metrics
      const vramPct = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : 0
      const cols = [
        { pct: m?.cpuPct ?? 0, color: 0x00f0ff },
        { pct: m?.ramPct ?? 0, color: 0x38bdf8 },
        { pct: m?.diskPct ?? 0, color: 0xa77bff },
        { pct: m?.gpu?.utilPct ?? 0, color: 0x00ff9d },
        { pct: vramPct, color: 0xffb800 }
      ]
      cols.forEach((c, cIdx) => {
        const h = Math.max(0.2, (Math.min(100, c.pct) / 100) * 3.4)
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, h, 0.24),
          new THREE.MeshStandardMaterial({
            color: c.color,
            emissive: c.color,
            emissiveIntensity: 0.9,
            roughness: 0.2
          })
        )
        bar.position.set(-1.1 + cIdx * 0.55, h / 2 + 1.4, -1.35)
        carrier.add(bar)
      })

      // Rex status halo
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

      this.labelEntries.push({
        worldPos: new THREE.Vector3(hx, 4.6, hz),
        text: `${host.label} · ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} · W:${host.activeWorkers}`,
        cls: !host.online ? 'alert' : host.activeWorkers > 0 ? 'working' : '',
        pick: carrier.userData.pick
      })

      // Orbiting Worker Drop Pods around this Host Carrier
      const hostWorkers = (snap.workers || []).filter((w) => w.host === host.id).slice(0, 10)
      hostWorkers.forEach((w, wIdx) => {
        const wa = angle + (wIdx - (hostWorkers.length - 1) / 2) * 0.24
        const wr = 21.8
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

    // 3. 3D Plasma Beam Conduits (Strictly attributed Bot -> Worker only!)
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

    // 4. High-Orbit Knowledge & Capability Ring (Y = +10, R = 20)
    const ko = snap.knowledgeOrbit
    const orbitals = [
      {
        id: 'wiki',
        tab: 'wiki',
        blueprintId: 'wiki-spire',
        colorHex: '#38bdf8',
        label: `LLM WIKI · ${ko?.wiki?.available ? 'ONLINE' : 'OFFLINE'}`,
        angle: 0
      },
      {
        id: 'memory',
        tab: 'memory',
        blueprintId: 'memory-cube',
        colorHex: '#a77bff',
        label: `MEMORY · ${ko?.memory?.totalLines ?? 0}L (${ko?.memory?.botCount ?? 0} BOTS)`,
        angle: Math.PI * 0.5
      },
      {
        id: 'skills',
        tab: 'skills',
        blueprintId: 'skill-cartridge',
        colorHex: '#10b981',
        label: `SKILLS · ${(ko?.skills?.installedCount ?? 0) + (ko?.skills?.globalCount ?? 0) + (ko?.skills?.perBotCount ?? 0)}`,
        angle: Math.PI
      },
      {
        id: 'mcp',
        tab: 'mcp',
        blueprintId: 'mcp-pylon',
        colorHex: '#f59e0b',
        label: `MCP GRID · ${(ko?.mcp?.globalCount ?? 0) + (ko?.mcp?.perBotCount ?? 0)}`,
        angle: Math.PI * 1.5
      }
    ]

    const orbitRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(20, 0.04, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
    )
    orbitRingMesh.rotation.x = Math.PI / 2
    orbitRingMesh.position.y = 10
    this.orbitGroup.add(orbitRingMesh)

    orbitals.forEach((orb, idx) => {
      const ox = Math.cos(orb.angle) * 20
      const oz = Math.sin(orb.angle) * 20
      const oy = 10
      const node = new THREE.Group()
      node.position.set(ox, oy, oz)
      node.userData.pick = { kind: 'knowledge', id: orb.id, tab: orb.tab, worldPos: new THREE.Vector3(ox, oy, oz) }
      this.orbitGroup.add(node)
      this.pickables.push(node)

      this.attachGlbModel(node, { blueprintId: orb.blueprintId, colorHex: orb.colorHex, scale: 1.15, y: 0 })
      this.animatedOrbitals.push({ node, baseY: oy, phase: idx * 1.5 })

      // Subtle data tether down to MAGI Core
      const tetherGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 3.5, 0),
        new THREE.Vector3(ox, oy, oz)
      ])
      this.orbitGroup.add(
        new THREE.Line(
          tetherGeo,
          new THREE.LineBasicMaterial({ color: orb.colorHex, transparent: true, opacity: 0.25 })
        )
      )

      this.labelEntries.push({
        worldPos: new THREE.Vector3(ox, oy + 2.8, oz),
        text: orb.label,
        cls: '',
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
    for (let i = 0; i < this.labelEntries.length; i++) {
      const entry = this.labelEntries[i]
      const el = this.labelsEl.children[i]
      vec.copy(entry.worldPos).project(this.camera)
      if (vec.z > 1 || vec.z < -1) {
        el.style.display = 'none'
        continue
      }
      const x = (vec.x * 0.5 + 0.5) * w
      const y = (-vec.y * 0.5 + 0.5) * h
      el.style.display = 'block'
      el.style.left = `${x.toFixed(1)}px`
      el.style.top = `${y.toFixed(1)}px`
      el.textContent = entry.text
      const isSel = this.selected && this.selected.id === entry.pick.id && this.selected.kind === entry.pick.kind
      el.className = `tag-3d ${entry.cls}${isSel ? ' selected' : ''}`
      el._pick = entry.pick
    }
  }

  animate() {
    if (this.disposed) return
    requestAnimationFrame(() => this.animate())

    const dt = Math.min(0.05, this.clock.getDelta())
    const elapsed = this.clock.elapsedTime
    this.gridUniforms.uTime.value = elapsed

    if (this.ramielHolder) {
      this.ramielHolder.rotation.y += dt * 0.45
      this.ramielHolder.position.y = 4.2 + Math.sin(elapsed * 1.5) * 0.25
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
      this.camera.position.set(Math.cos(this.tourAngle) * 38, 20 + Math.sin(this.tourAngle * 0.7) * 5, Math.sin(this.tourAngle) * 38)
      this.controls.target.set(0, 2, 0)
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
    while (this.modelRoot.children.length) this.modelRoot.remove(this.modelRoot.children[0])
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
    this.controls?.dispose()
    this.renderer?.dispose()
  }
}
