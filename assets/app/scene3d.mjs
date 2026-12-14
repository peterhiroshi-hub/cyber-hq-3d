import * as THREE from '../vendor/three/three.module.min.js'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { GLTFLoader } from '../vendor/three/GLTFLoader.js'
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js'

const DOCTRINES = {
  hybrid: {
    bg: 0x030812,
    fog: 0x06101c,
    fogDensity: 0.0065,
    gridA: 0x00e5ff,
    gridB: 0x356da0,
    ambientColor: 0x9ec9f5,
    ambientIntensity: 0.42,
    hemiIntensity: 0.62,
    envIntensity: 1.12,
    keyColor: 0xf4fbff,
    keyIntensity: 3.1,
    fillColor: 0x60a5fa,
    fillIntensity: 0.74,
    rimA: 0x00e5ff,
    rimAIntensity: 38,
    rimB: 0x9d4edd,
    rimBIntensity: 28,
    exposure: 1.12
  },
  gundam: {
    bg: 0x071a38,
    fog: 0x092248,
    fogDensity: 0.0062,
    gridA: 0x38bdf8,
    gridB: 0xfbbf24,
    ambientColor: 0xd0ebff,
    ambientIntensity: 0.56,
    hemiIntensity: 0.72,
    envIntensity: 1.35,
    keyColor: 0xffffff,
    keyIntensity: 3.25,
    fillColor: 0x7dd3fc,
    fillIntensity: 0.88,
    rimA: 0x00f0ff,
    rimAIntensity: 36,
    rimB: 0xfbbf24,
    rimBIntensity: 30,
    exposure: 1.14
  },
  eva: {
    bg: 0x160408,
    fog: 0x1f060c,
    fogDensity: 0.0070,
    gridA: 0xff8c1a,
    gridB: 0xa3ff12,
    ambientColor: 0xffb8a0,
    ambientIntensity: 0.44,
    hemiIntensity: 0.58,
    envIntensity: 0.96,
    keyColor: 0xffdfc8,
    keyIntensity: 2.85,
    fillColor: 0xf43f5e,
    fillIntensity: 0.72,
    rimA: 0xff4800,
    rimAIntensity: 40,
    rimB: 0xa3ff12,
    rimBIntensity: 32,
    exposure: 1.10
  }
}

const CAMERA_PRESETS = {
  overview: { pos: [0, 32, 49], target: [0, 3.0, 0] },
  hangar: { pos: [0, 8.5, 22.0], target: [0, 1.5, 0] },
  hosts: { pos: [0, 22, 44], target: [0, 2.2, 0] },
  orbit: { pos: [0, 24, 34], target: [0, 10.5, 0] }
}

const TEX_KEYS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'alphaMap', 'envMap']
const MAX_GLB_CONCURRENT = 4
const MAX_MODEL_CACHE = 48
const MODEL_BUNDLE_LIMIT = 192 * 1024
const FOLD_DURATION = 0.32
const COLLAPSED_STORAGE_KEY = 'hq3d.ui.v030.collapsedSquads'
const HEADER_OFFSETS = [
  [0, -12],
  [0, -38],
  [-32, -24],
  [32, -24],
  [0, 16],
  [-64, -38],
  [64, -38]
]

const FX_VERTEX = /* glsl */ `
varying vec3 vP, vN, vV;
varying vec2 vUv;

void main() {
  vec4 p = vec4(position, 1.0);

  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif

  vec4 mv = modelViewMatrix * p;

  vP = position;
  vN = normalMatrix * normal;
  vV = -mv.xyz;
  vUv = uv;

  gl_Position = projectionMatrix * mv;
}
`

const AT_FIELD_FRAGMENT = /* glsl */ `
varying vec3 vP, vN, vV;

uniform float uTime;
uniform float uUrgency;
uniform float uGain;

void main() {
  vec3 n = normalize(vP);

  vec2 p = 11.0 * n.xz /
           (1.0 + max(n.y, 0.0));

  vec2 s = vec2(1.0, 1.7320508);

  vec2 a = mod(p, s) - 0.5 * s;
  vec2 b = mod(p + 0.5 * s, s) - 0.5 * s;

  vec2 q = abs(dot(a,a) < dot(b,b) ? a : b);

  float d = 0.5 - max(
    q.x,
    dot(q, vec2(0.5, 0.8660254))
  );

  float w = max(0.001, length(fwidth(p)) * 0.55);

  float edge =
    (1.0 - smoothstep(0.0, w + 0.018, d)) *
    (1.0 - smoothstep(0.16, 0.46, w));

  float f = clamp(
    abs(dot(normalize(vN), normalize(vV))),
    0.0,
    1.0
  );

  float rim = pow(1.0 - f, 2.5);

  float z = fract(
    n.y - uTime * 0.24 + 0.5
  ) - 0.5;

  float wave = exp(-220.0 * z * z);

  vec3 c = mix(
    vec3(0.0, 0.83, 1.0),
    vec3(1.0, 0.48, 0.01),
    clamp(uUrgency, 0.0, 1.0)
  );

  c = mix(
    c,
    vec3(1.0, 0.018, 0.09),
    clamp(uUrgency - 1.0, 0.0, 1.0)
  );

  float alpha =
    0.018 +
    0.29 * rim +
    edge * (0.19 + 0.43 * wave) +
    0.06 * wave;

  gl_FragColor = vec4(
    c,
    min(0.78, alpha * uGain)
  );

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const FLOOR_FRAGMENT = /* glsl */ `
varying vec3 vP;

uniform vec3 uColorA;
uniform vec3 uColorB;

uniform float uTime;
uniform float uHostRadius;
uniform float uBotRadius;
uniform float uPool;
uniform float uGain;

float ink(float d, float w) {
  return 1.0 - smoothstep(
    0.0,
    max(w, 0.001),
    abs(d)
  );
}

void main() {
  vec2 p = vec2(vP.x, -vP.y);
  float r = length(p);

  float w = max(fwidth(r), 0.018);

  float a = atan(
    p.y,
    p.x + (r < 0.0001 ? 0.001 : 0.0)
  );

  float ring = ink(
    mod(r + 1.5, 3.0) - 1.5,
    w + 0.025
  );

  float spoke = ink(
    sin(12.0 * a) * r / 12.0,
    w + 0.025
  );

  float marks =
    ink(r - uHostRadius, w + 0.09) +
    ink(r - 5.3, w + 0.06);

  float t = fract(
    (uTime * 0.72 - a) * 0.159154943
  );

  float sweep =
    exp(-20.0 * t) *
    (1.0 - smoothstep(0.18, 0.25, t));

  float fade =
    smoothstep(1.0, 5.0, r) *
    (1.0 - smoothstep(
      uHostRadius + 1.0,
      uHostRadius + 9.0,
      r
    ));

  vec3 c = mix(
    uColorA,
    uColorB,
    0.32 * smoothstep(
      uBotRadius,
      uHostRadius,
      r
    )
  );

  float alpha = fade * (
    0.083 * ring +
    0.064 * spoke +
    0.24 * marks +
    sweep * (0.10 + 0.22 * ring)
  );

  if (uPool > 0.5) {
    c = uColorA;

    alpha = 0.23 * (
      1.0 - smoothstep(0.12, 1.0, r * r)
    );
  }

  gl_FragColor = vec4(
    c,
    clamp(alpha * uGain, 0.0, 0.65)
  );

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const FLUX_FRAGMENT = /* glsl */ `
varying vec3 vN, vV;
varying vec2 vUv;

uniform vec3 uColor;

uniform float uTime;
uniform float uGain;
uniform float uTube;
uniform float uLength;
uniform float uPhase;

void main() {
  float y = clamp(vUv.y, 0.0, 1.0);

  float f = clamp(
    abs(dot(normalize(vN), normalize(vV))),
    0.0,
    1.0
  );

  float cap =
    smoothstep(0.0, 0.10, y) *
    (1.0 - smoothstep(0.78, 1.0, y));

  float alpha =
    cap * (0.07 + 0.17 * f) *
    (1.0 - 0.67 * y);

  vec3 c = uColor;

  if (uTube > 0.5) {
    float s = vUv.x * max(0.01, uLength);

    float t = fract(
      (uTime * 18.0 - s) / 9.0 + uPhase
    );

    float head = exp(-480.0 * t * t);
    float tail = exp(-12.0 * t);

    c = mix(c, vec3(1.0), 0.85 * head);

    alpha =
      0.16 +
      0.38 * tail +
      0.45 * head;
  }

  gl_FragColor = vec4(
    c,
    clamp(alpha * uGain, 0.0, 1.0)
  );

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

class ResourceScope {
  constructor() {
    this.resources = new Set()
  }

  own(resource) {
    if (resource && typeof resource.dispose === 'function') {
      this.resources.add(resource)
    }
    return resource
  }

  dispose(disposedSet = new Set()) {
    for (const resource of this.resources) {
      if (disposedSet.has(resource)) continue
      disposedSet.add(resource)
      try {
        resource.dispose()
      } catch {
        // ignore disposal errors
      }
    }
    this.resources.clear()
  }
}

function makeFxMaterial(fragmentShader, uniforms, options = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: FX_VERTEX,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: true,
    ...options
  })
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function stablePhase(value) {
  let h = 2166136261
  const str = String(value || '')
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  }
  return (h >>> 0) / 4294967296
}

function islandLayoutForCount(n) {
  const m = Math.max(0, n - 1)
  const cols = Math.min(m, Math.ceil(Math.sqrt(1.6 * m)))
  const rows = m ? Math.ceil(m / cols) : 0
  const z0 = 1.62 * rows
  const slots = [[0, z0]]

  for (let r = 0; r < rows; r++) {
    const k = Math.min(cols, m - r * cols)
    for (let j = 0; j < k; j++) {
      const u = j - (k - 1) / 2
      const curve = 0.30 * Math.pow((2 * u) / Math.max(1, k - 1), 2)
      slots.push([3.16 * u, z0 - 3.24 * (r + 1) - curve])
    }
  }

  const a = Math.max(...slots.map(([x, z]) => Math.hypot(x, z)))
  const d = Math.max(2.65, (a + 1.75) / Math.cos(Math.PI / 8))

  return {
    slots,
    d,
    b: d + 0.75,
    z0
  }
}

function packIslands(counts) {
  const all = counts.map(islandLayoutForCount)
  const N = all.length
  const tau = 2 * Math.PI

  if (!N) return { all, R: 14, H: 26 }

  const gap = Math.min(Math.PI / 24, Math.PI / (2 * N))
  const B = Math.max(...all.map((i) => i.b))
  let R = Math.max(14, 8 + B)

  const used = () => all.reduce((sum, i) => sum + 2 * Math.asin(Math.min(0.99, i.b / R)) + gap, 0)
  while (used() > tau) R *= 1.03

  const slack = (tau - used()) / N
  const widths = all.map((i) => 2 * Math.asin(Math.min(0.99, i.b / R)) + slack)
  let edge = -widths[0] / 2

  all.forEach((i, k) => {
    i.theta = edge + widths[k] / 2
    edge += widths[k] + gap
  })

  return {
    all,
    R,
    H: Math.max(26, R + B + 8)
  }
}

function computeFitScale(root, desired, radius, maxHeight) {
  const box = new THREE.Box3().setFromObject(root)
  if (box.isEmpty()) return desired
  const size = box.getSize(new THREE.Vector3())
  const horizontal = Math.hypot(size.x, size.z) * 0.5
  return Math.min(
    desired,
    radius / Math.max(horizontal, 0.001),
    maxHeight / Math.max(size.y, 0.001)
  )
}

function fitDistance(camera, radius, usableW, usableH, w, h) {
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2)
  const fitV = Math.atan((Math.tan(halfV) * usableH) / Math.max(1, h))
  const fitH = Math.atan((Math.tan(halfV) * camera.aspect * usableW) / Math.max(1, w))
  return (1.14 * radius) / Math.max(0.05, Math.sin(Math.min(fitV, fitH)))
}

function squadUrgency(sq, snap) {
  const ids = new Set(sq.botIds || [])
  const names = new Set(
    (snap.bots || [])
      .filter((b) => ids.has(b.id))
      .map((b) => b.name)
  )
  const workers = (snap.workers || []).filter((w) => w.bot && names.has(w.bot))
  const workerIds = new Set(workers.map((w) => w.id))
  const blockedWorker = workers.some(
    (w) => w.state === 'permission' || w.rexOscState === 'blocked'
  )
  const blockedRex = (snap.hosts || []).some((h) =>
    (h.rex?.blocks || []).some(
      (block) =>
        block.oscState === 'blocked' &&
        (names.has(block.matchedBotName) || workerIds.has(block.matchedWorkerId))
    )
  )
  if (blockedWorker || blockedRex) return 2
  const need =
    sq.needsYouCount ??
    (snap.bots || [])
      .filter((b) => ids.has(b.id))
      .reduce((sum, b) => sum + (b.needsYouCount || 0), 0)
  return need > 0 ? 1 : 0
}

function createBarrier(radius, height, time, segsW = 40, segsH = 20) {
  const geometry = new THREE.SphereGeometry(1, segsW, segsH, 0, Math.PI * 2, 0, Math.PI / 2)
  const material = makeFxMaterial(AT_FIELD_FRAGMENT, {
    uTime: time,
    uUrgency: { value: 0 },
    uGain: { value: 0 }
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.scale.set(radius, height, radius)
  mesh.position.y = 0.54
  mesh.renderOrder = 30
  mesh.raycast = () => {}
  return mesh
}

function createSpotlight(radius, colorHex, time) {
  const height = 5.8
  const geometry = new THREE.CylinderGeometry(0.22, radius * 0.72, height, 24, 1, true)
  const material = makeFxMaterial(FLUX_FRAGMENT, {
    uTime: time,
    uColor: { value: new THREE.Color(colorHex) },
    uGain: { value: 0.56 },
    uTube: { value: 0 },
    uLength: { value: 1 },
    uPhase: { value: 0 }
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.y = 0.56 + height / 2
  mesh.renderOrder = 20
  mesh.raycast = () => {}
  return mesh
}

function createConduit(from, to, colorHex, time, phase, baseGain = 0.78) {
  const span = from.distanceTo(to)
  const mid = from.clone().lerp(to, 0.5)
  mid.y += THREE.MathUtils.clamp(span * 0.18, 2.2, 6.5)
  const curve = new THREE.QuadraticBezierCurve3(from.clone(), mid, to.clone())
  const geometry = new THREE.TubeGeometry(curve, 24, 0.067, 6, false)
  const material = makeFxMaterial(FLUX_FRAGMENT, {
    uTime: time,
    uColor: { value: new THREE.Color(colorHex) },
    uGain: { value: baseGain },
    uTube: { value: 1 },
    uLength: { value: curve.getLength() },
    uPhase: { value: phase }
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.renderOrder = 25
  mesh.raycast = () => {}
  return mesh
}

function isObjectVisibleInHierarchy(obj) {
  let cur = obj
  while (cur) {
    if (cur.visible === false) return false
    cur = cur.parent
  }
  return true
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

function disposeMaterialAndTextures(mat, protectedAssets, disposedSet) {
  if (!mat || protectedAssets?.has(mat) || disposedSet?.has(mat)) return
  disposedSet?.add(mat)
  for (const tk of TEX_KEYS) {
    const tex = mat[tk]
    if (tex && !protectedAssets?.has(tex) && !disposedSet?.has(tex) && typeof tex.dispose === 'function') {
      disposedSet?.add(tex)
      tex.dispose()
    }
  }
  if (typeof mat.dispose === 'function') {
    mat.dispose()
  }
}

export function disposeObject3D(root, protectedAssets = null, disposedSet = new Set()) {
  if (!root) return
  root.traverse((obj) => {
    if (obj.geometry && !protectedAssets?.has(obj.geometry) && !disposedSet.has(obj.geometry) && typeof obj.geometry.dispose === 'function') {
      disposedSet.add(obj.geometry)
      obj.geometry.dispose()
    }
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) disposeMaterialAndTextures(m, protectedAssets, disposedSet)
      } else {
        disposeMaterialAndTextures(obj.material, protectedAssets, disposedSet)
      }
    }
    if (obj.isInstancedMesh && !protectedAssets?.has(obj) && !disposedSet.has(obj) && typeof obj.dispose === 'function') {
      disposedSet.add(obj)
      obj.dispose()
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
    this.onUnresolvedSquadHeaders = callbacks.onUnresolvedSquadHeaders || (() => {})
    this.onSquadFoldChange = callbacks.onSquadFoldChange || (() => {})

    this.gltfLoader = new GLTFLoader()
    this.modelCache = new Map()
    this.pendingLoads = new Map()
    this.rpcQueue = []
    this.rpcActive = 0
    this.showCadEdges = false
    this.failedLoadRetryTimer = null

    this.sceneScope = new ResourceScope()
    this.dynamicScope = new ResourceScope()
    this.layoutGeneration = 0
    this.coreGeneration = 0
    this.fxTime = { value: 0 }
    this.fxResources = this.dynamicScope.resources

    this.squadIslands = new Map()
    this.collapsedSquads = new Set()
    this.collapsedReasons = new Map()
    this.focusedSquadId = null
    this.squadFx = new Map()
    this.islandLayout = null
    this.hostAnchorMap = new Map()
    this.islandPools = null
    this.inlaysMesh = null
    this.conduitResources = new Set()
    this._scratchDummy = new THREE.Object3D()
    this._scratchVec = new THREE.Vector3()
    this.layoutDirty = true

    this.pickables = []
    this.labelEntries = []
    this.hostGaugeBars = new Map()
    this.hostLabelEntries = new Map()
    this.orbitalEntries = new Map()
    this.animatedBots = []
    this.animatedOrbitals = []
    this.conduitEntries = []
    this.selected = null
    this.hoveredPick = null
    this.tourActive = false
    this.tourAngle = 0
    this.flyTarget = null
    this.themeMode = 'hybrid'
    this.lastStructureSig = ''
    this.lastWorkersSig = ''
    this.lastConduitsSig = ''
    this.latestSnap = null
    this.currentHostRadius = 26
    this.floorRadius = 70
    this.hasFramedInitialFleet = false
    this.disposed = false
    this.contextLost = false
    this.renderActive = true
    this.degradedMode = false
    this.rollingFrameSum = 0
    this.rollingFrameCount = 0
    this.reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
    this.coreTargetUrgency = 0
    this.coreTargetGain = 0.35
    this._lastUnresolvedRailKey = ''
    this._measureCtx = null

    this.loadCollapsedPreference()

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

    this.applyPixelRatioCap()
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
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
    this.ensureCameraBounds(initOv.dist)
    this._onControlsStart = () => {
      this.flyTarget = null
      this.tourActive = false
    }
    this.controls.addEventListener('start', this._onControlsStart)

    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2(-99, -99)

    this.coreGroup = new THREE.Group()
    this.hangarGroup = new THREE.Group()
    this.hostsGroup = new THREE.Group()
    this.conduitsGroup = new THREE.Group()
    this.orbitGroup = new THREE.Group()
    this.floorGroup = new THREE.Group()
    this.scene.add(this.coreGroup, this.hangarGroup, this.hostsGroup, this.conduitsGroup, this.orbitGroup, this.floorGroup)

    this.setupEnvironment()
    this.buildGeoFrontFloor()
    this.buildStarfield()
    this.buildCoreStation()
    this.applyDoctrine('hybrid')

    this.handleResize()
    this._onResize = () => this.handleResize()
    window.addEventListener('resize', this._onResize)
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(() => this.handleResize())
      this._resizeObserver.observe(this.canvas.parentElement)
    }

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
      this.createEnvironmentIbl()
      this.applyDoctrine(this.themeMode)
      this.onWebGlRestored()
      this.lastStructureSig = ''
      this.handleResize()
      if (this.latestSnap) this.updateSnapshot(this.latestSnap)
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

  isCompactMode() {
    const w = this.canvas?.clientWidth || this.canvas?.parentElement?.clientWidth || window.innerWidth || 1280
    return w <= 780
  }

  applyPixelRatioCap() {
    if (!this.renderer) return
    const cap = this.degradedMode ? 1.0 : this.isCompactMode() ? 1.25 : 1.5
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap))
  }

  setActive(active) {
    this.renderActive = Boolean(active)
    if (this.renderActive) {
      this.handleResize()
      if (this.latestSnap && this.layoutDirty) {
        this.rebuildDynamicRings(this.latestSnap)
      }
    }
  }

  loadCollapsedPreference() {
    try {
      const raw = window.localStorage?.getItem(COLLAPSED_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string' && id) {
            this.collapsedSquads.add(id)
            this.collapsedReasons.set(id, 'manual')
          }
        }
      }
    } catch {
      // in-memory fallback
    }
  }

  saveCollapsedPreference() {
    try {
      const manualIds = [...this.collapsedSquads].filter((id) => this.collapsedReasons.get(id) !== 'auto')
      window.localStorage?.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(manualIds))
    } catch {
      // ignore storage failure
    }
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
    for (const r of this.sceneScope.resources) set.add(r)
    return set
  }

  createEnvironmentIbl() {
    try {
      this.envTarget?.dispose?.()
      this.pmremGenerator?.dispose?.()
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer)
      this.pmremGenerator.compileEquirectangularShader()
      const roomEnv = new RoomEnvironment()
      this.envTarget = this.pmremGenerator.fromScene(roomEnv, 0.04)
      roomEnv.dispose()
      this.scene.environment = this.envTarget.texture
      this.scene.environmentIntensity = DOCTRINES[this.themeMode]?.envIntensity ?? 1.12
    } catch {
      // Fall back gracefully if PMREM fails
    }
  }

  setupEnvironment() {
    this.createEnvironmentIbl()

    this.hemiLight = new THREE.HemisphereLight(0xa5d8ff, 0x0b1220, 0.62)
    this.scene.add(this.hemiLight)

    this.ambientLight = new THREE.AmbientLight(0x9ec9f5, 0.42)
    this.scene.add(this.ambientLight)

    this.keyLight = new THREE.DirectionalLight(0xf4fbff, 3.1)
    this.keyLight.position.set(18, 38, 24)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(1024, 1024)
    this.keyLight.shadow.camera.left = -44
    this.keyLight.shadow.camera.right = 44
    this.keyLight.shadow.camera.top = 44
    this.keyLight.shadow.camera.bottom = -44
    this.keyLight.shadow.camera.near = 1
    this.keyLight.shadow.camera.far = 140
    this.keyLight.shadow.bias = -0.0005
    this.keyLight.shadow.camera.updateProjectionMatrix()
    this.scene.add(this.keyLight)

    this.fillLight = new THREE.DirectionalLight(0x60a5fa, 0.74)
    this.fillLight.position.set(-24, 16, -22)
    this.scene.add(this.fillLight)

    this.rimLightA = new THREE.PointLight(0x00e5ff, 38, 105, 1.3)
    this.rimLightA.position.set(-22, 16, -20)
    this.scene.add(this.rimLightA)

    this.rimLightB = new THREE.PointLight(0x9d4edd, 28, 105, 1.3)
    this.rimLightB.position.set(22, 14, 20)
    this.scene.add(this.rimLightB)
  }

  buildGeoFrontFloor() {
    this.gridUniforms = {
      uTime: this.fxTime,
      uColorA: { value: new THREE.Color(0x00e5ff) },
      uColorB: { value: new THREE.Color(0x356da0) },
      uBotRadius: { value: 14 },
      uHostRadius: { value: 26 },
      uPool: { value: 0 },
      uGain: { value: 0.86 }
    }
    const floorMaterial = this.sceneScope.own(makeFxMaterial(FLOOR_FRAGMENT, this.gridUniforms))
    const floorGeometry = this.sceneScope.own(new THREE.CircleGeometry(this.floorRadius, 96))
    this.floor = new THREE.Mesh(floorGeometry, floorMaterial)
    this.floor.rotation.x = -Math.PI / 2
    this.floor.position.y = -0.03
    this.floor.renderOrder = 1
    this.floor.raycast = () => {}
    this.scene.add(this.floor)
  }

  ensureFloorRadius(neededRadius) {
    if (!this.floor || neededRadius <= this.floorRadius) return
    this.floorRadius = neededRadius
    const oldGeo = this.floor.geometry
    const newGeo = this.sceneScope.own(new THREE.CircleGeometry(this.floorRadius, 96))
    this.floor.geometry = newGeo
    if (oldGeo) {
      this.sceneScope.resources.delete(oldGeo)
      oldGeo.dispose()
    }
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
    const geo = this.sceneScope.own(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.starMat = this.sceneScope.own(new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.15, transparent: true, opacity: 0.7 }))
    const pts = new THREE.Points(geo, this.starMat)
    pts.raycast = () => {}
    this.scene.add(pts)
  }

  buildCoreStation() {
    this.coreGeneration++
    this.coreAnchor = new THREE.Group()
    this.coreAnchor.userData.pick = {
      kind: 'core',
      id: 'magi-core',
      label: 'NERV MAGI CORE',
      worldPos: new THREE.Vector3(0, 2.2, 0)
    }
    this.coreGroup.add(this.coreAnchor)

    const daisBase = new THREE.Mesh(
      this.sceneScope.own(new THREE.CylinderGeometry(4.6, 5.1, 0.34, 8)),
      this.sceneScope.own(new THREE.MeshStandardMaterial({ color: 0x101c30, metalness: 0.82, roughness: 0.24 }))
    )
    daisBase.position.y = 0.17
    daisBase.receiveShadow = true
    this.coreAnchor.add(daisBase)

    this.daisTrimMat = this.sceneScope.own(new THREE.MeshStandardMaterial({
      color: 0xff8c00,
      emissive: 0xff8c00,
      emissiveIntensity: 1.5,
      metalness: 0.5,
      roughness: 0.2
    }))
    const daisRim = new THREE.Mesh(this.sceneScope.own(new THREE.TorusGeometry(4.75, 0.065, 8, 8)), this.daisTrimMat)
    daisRim.rotation.x = Math.PI / 2
    daisRim.rotation.z = Math.PI / 8
    daisRim.position.y = 0.35
    this.coreAnchor.add(daisRim)

    this.attachGlbModel(this.coreAnchor, { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00', scale: 1.75, y: 0.28 }, { isCore: true })

    this.ramielBaseY = 6.3
    this.ramielHolder = new THREE.Group()
    this.ramielHolder.position.set(0, this.ramielBaseY, 0)
    this.attachGlbModel(this.ramielHolder, { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff', scale: 1.15, y: 0 }, { isCore: true })
    this.coreAnchor.add(this.ramielHolder)

    const psychoGeo = this.sceneScope.own(new THREE.TorusGeometry(5.3, 0.06, 12, 64))
    this.psychoMat = this.sceneScope.own(new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.8
    }))
    this.psychoRing = new THREE.Mesh(psychoGeo, this.psychoMat)
    this.psychoRing.rotation.x = Math.PI / 2
    this.psychoRing.position.y = 0.48
    this.coreGroup.add(this.psychoRing)

    this.magiBarrier = createBarrier(7.4, 10.2, this.fxTime)
    this.sceneScope.own(this.magiBarrier.geometry)
    this.sceneScope.own(this.magiBarrier.material)
    this.magiBarrier.material.uniforms.uGain.value = 0.35
    this.coreGroup.add(this.magiBarrier)
  }

  applyDoctrine(mode) {
    this.themeMode = DOCTRINES[mode] ? mode : 'hybrid'
    const d = DOCTRINES[this.themeMode]
    if (!this.scene) return
    this.scene.background = new THREE.Color(d.bg)
    this.scene.fog = new THREE.FogExp2(d.fog, d.fogDensity ?? 0.0065)
    if (this.scene.environment) {
      this.scene.environmentIntensity = d.envIntensity
    }
    if (this.renderer && typeof d.exposure === 'number') {
      this.renderer.toneMappingExposure = d.exposure
    }
    if (this.hemiLight) this.hemiLight.intensity = d.hemiIntensity ?? 0.62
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
    this.starMat.color.setHex(d.gridA)
  }

  getViewportMetrics() {
    const w = Math.max(220, this.canvas?.clientWidth || this.canvas?.parentElement?.clientWidth || 1280)
    const h = Math.max(180, this.canvas?.clientHeight || this.canvas?.parentElement?.clientHeight || 800)
    const compact = w <= 780
    const usableW = Math.max(120, w - (compact ? 24 : 48))
    const usableH = Math.max(120, h - (compact ? 164 : 108))
    return { w, h, compact, usableW, usableH }
  }

  updateCameraViewOffset() {
    if (!this.camera) return
    const { w, h, compact } = this.getViewportMetrics()
    if (compact) {
      const hud = document.getElementById('live-ops-hud')
      const rail = document.getElementById('squad-rail')
      const topOccupied = Math.max(
        hud ? hud.getBoundingClientRect().height + 12 : 44,
        rail && !rail.hidden ? rail.getBoundingClientRect().bottom - (this.canvas.parentElement?.getBoundingClientRect().top || 0) : 44
      )
      const camPill = document.getElementById('cam-buttons')
      const bottomOccupied = camPill ? camPill.getBoundingClientRect().height + 24 : 52
      const centerShiftY = (bottomOccupied - topOccupied) * 0.25
      if (Math.abs(centerShiftY) > 6) {
        this.camera.setViewOffset(w, h, 0, Math.round(centerShiftY), w, h)
        return
      }
    }
    this.camera.clearViewOffset()
  }

  ensureCameraBounds(dist = 0) {
    const r = this.currentHostRadius || 26
    if (this.controls) {
      this.controls.maxDistance = Math.max(
        this.controls.maxDistance || 150,
        150,
        Math.round(r * 3.5),
        Math.ceil(dist * 1.25)
      )
    }
    if (this.camera) {
      const neededFar = Math.max(320, Math.round(r * 6), Math.ceil(dist * 2.5))
      if (neededFar > this.camera.far) {
        this.camera.far = neededFar
        this.camera.updateProjectionMatrix()
      }
    }
  }

  getOverviewPreset() {
    const r = this.currentHostRadius || 26
    const { w, h, compact, usableW, usableH } = this.getViewportMetrics()
    const elevDeg = compact ? 53 : 39
    const elevRad = THREE.MathUtils.degToRad(elevDeg)
    const fleetRadius = Math.max(r + 4.5, (this.islandLayout?.H || r) + 4.5)
    const dist = this.camera
      ? fitDistance(this.camera, fleetRadius, usableW, usableH, w, h)
      : fleetRadius * 2.1
    const y = Math.round(Math.sin(elevRad) * dist * 10) / 10
    const z = Math.round(Math.cos(elevRad) * dist * 10) / 10
    return {
      pos: [0, y, z],
      target: [0, compact ? 2.8 : 2.2, 0],
      dist
    }
  }

  setCameraPreset(preset) {
    if (preset === 'tour') {
      this.tourActive = !this.tourActive
      return this.tourActive
    }
    this.tourActive = false
    if (preset === 'overview' || preset === 'fit') {
      this.focusedSquadId = null
      this.updateCameraViewOffset()
    }
    const p = preset === 'overview' || preset === 'fit' ? this.getOverviewPreset() : CAMERA_PRESETS[preset]
    if (!p) return false
    if (typeof p.dist === 'number') this.ensureCameraBounds(p.dist)
    this.flyTarget = {
      pos: new THREE.Vector3(...p.pos),
      target: new THREE.Vector3(...p.target)
    }
    return true
  }

  focusSquad(id) {
    const island = this.squadIslands.get(id)
    if (!island || !this.camera) return false

    this.tourActive = false
    this.focusedSquadId = id
    this.setSquadCollapsed(id, false, 'focus')

    const target = island.root.getWorldPosition(new THREE.Vector3())
    target.y += 2.5

    const radius = Math.hypot(island.radius, 3.6)
    const { w, h, usableW, usableH } = this.getViewportMetrics()
    const distance = fitDistance(this.camera, radius, usableW, usableH, w, h)

    const direction = new THREE.Vector3(Math.sin(island.theta), 0.78, Math.cos(island.theta)).normalize()
    this.controls.maxDistance = Math.max(this.controls.maxDistance, distance * 1.25)
    this.updateCameraViewOffset()

    this.flyTarget = {
      target,
      pos: target.clone().addScaledVector(direction, distance)
    }
    this.refreshSquadFxTargets()
    return true
  }

  setSquadCollapsed(squadId, collapsed, reason = 'manual') {
    const island = this.squadIslands.get(squadId)
    const want = Boolean(collapsed)
    const was = this.collapsedSquads.has(squadId)
    if (want) {
      this.collapsedSquads.add(squadId)
      this.collapsedReasons.set(squadId, reason)
    } else {
      this.collapsedSquads.delete(squadId)
      this.collapsedReasons.delete(squadId)
    }
    if (reason !== 'auto') {
      this.saveCollapsedPreference()
    }
    if (island) {
      island.collapsed = want
      if (!want && island.memberGroup) {
        island.memberGroup.visible = true
      }
    }
    if (was !== want) {
      this.onSquadFoldChange(squadId, want)
    }
  }

  toggleSquad(squadId) {
    const next = !this.collapsedSquads.has(squadId)
    this.setSquadCollapsed(squadId, next, 'manual')
    return next
  }

  foldIdleSquads() {
    for (const sq of this.latestSnap?.squads || []) {
      const island = this.squadIslands.get(sq.id)
      if (!island) continue
      const working = sq.workingCount ?? island.members.filter((b) => b.state === 'working').length
      const need = sq.needsYouCount ?? island.members.reduce((sum, b) => sum + (b.needsYouCount || 0), 0)
      const idle = working === 0 && need === 0 && island.urgency === 0
      if (idle && sq.id !== this.focusedSquadId) {
        this.setSquadCollapsed(sq.id, true, 'auto')
      }
    }
  }

  expandAllSquads() {
    for (const id of [...this.collapsedSquads]) {
      this.setSquadCollapsed(id, false, 'manual')
    }
  }

  focusSelected() {
    if (!this.selected) {
      this.setCameraPreset('overview')
      return
    }
    if (this.selected.kind === 'squad') {
      if (this.focusSquad(this.selected.id)) return
    }
    if (!this.selected.worldPos) {
      this.setCameraPreset('overview')
      return
    }
    this.tourActive = false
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

  async fetchChunkedGlb(sha256, totalBytes, chunkSize = 128 * 1024) {
    const parts = []
    let offset = 0
    let received = 0
    while (offset < totalBytes) {
      if (this.disposed) throw new Error('disposed')
      const chunkRes = await this.enqueueRpc(() =>
        this.apiRequest('hq3d.getModelChunk', { sha256, offset, length: chunkSize })
      )
      if (!chunkRes?.ok || !chunkRes.dataBase64) {
        throw new Error(chunkRes?.error || 'Chunk fetch failed')
      }
      const chunkBuf = new Uint8Array(decodeBase64ToArrayBuffer(chunkRes.dataBase64))
      if (chunkBuf.byteLength === 0) break
      parts.push(chunkBuf)
      received += chunkBuf.byteLength
      offset += chunkBuf.byteLength
      if (chunkRes.eof) break
    }
    const combined = new Uint8Array(received)
    let cursor = 0
    for (const part of parts) {
      combined.set(part, cursor)
      cursor += part.byteLength
    }
    return combined.buffer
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
        if (res?.ok && res.chunkRequired && res.sha256 && res.totalBytes) {
          return await this.fetchChunkedGlb(res.sha256, res.totalBytes, res.chunkSize)
        }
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

  evictUnusedModelCache() {
    if (this.modelCache.size <= MAX_MODEL_CACHE) return
    const activeKeys = new Set([
      makeModelCacheKey({ blueprintId: 'nerv-magi-core', colorHex: '#ff6b00' }),
      makeModelCacheKey({ blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff' }),
      makeModelCacheKey({ blueprintId: 'wiki-spire', colorHex: '#38bdf8' }),
      makeModelCacheKey({ blueprintId: 'memory-cube', colorHex: '#a77bff' }),
      makeModelCacheKey({ blueprintId: 'skill-cartridge', colorHex: '#10b981' }),
      makeModelCacheKey({ blueprintId: 'mcp-pylon', colorHex: '#f59e0b' })
    ])
    if (this.latestSnap) {
      const sqMap = new Map((this.latestSnap.squads || []).map((s) => [s.id, s]))
      for (const b of this.latestSnap.bots || []) {
        const sq = sqMap.get(b.squadId)
        activeKeys.add(makeModelCacheKey({ blueprintId: b.blueprintId, customModelKey: b.customModelKey || sq?.customModelKey, colorHex: sq?.colorHex || '#00f0ff' }))
      }
      for (const s of this.latestSnap.squads || []) {
        activeKeys.add(makeModelCacheKey({ blueprintId: 'squad-beacon', colorHex: s.colorHex || '#00f0ff' }))
      }
      for (const h of this.latestSnap.hosts || []) {
        activeKeys.add(makeModelCacheKey({ blueprintId: 'host-carrier', colorHex: h.online ? '#22d3ee' : '#ef4444' }))
      }
      for (const w of this.latestSnap.workers || []) {
        activeKeys.add(makeModelCacheKey({ blueprintId: 'worker-pod', colorHex: stateColorHex(w.state) }))
      }
    }
    const protectedAssets = new Set()
    this.scene?.traverse((obj) => {
      if (obj.geometry) protectedAssets.add(obj.geometry)
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          protectedAssets.add(m)
          for (const tk of TEX_KEYS) if (m[tk]) protectedAssets.add(m[tk])
        }
      }
    })
    for (const key of this.modelCache.keys()) {
      if (this.modelCache.size <= MAX_MODEL_CACHE) break
      if (activeKeys.has(key)) continue
      const tpl = this.modelCache.get(key)
      this.modelCache.delete(key)
      disposeObject3D(tpl, protectedAssets)
    }
  }

  async parseGlbArrayBufferToTemplate(key, buf) {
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
    this.evictUnusedModelCache()
    this.onGlbStatus({ ok: true, key })
    return root
  }

  async parseGlbBase64ToTemplate(key, glbBase64) {
    return this.parseGlbArrayBufferToTemplate(key, decodeBase64ToArrayBuffer(glbBase64))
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
              maxBytes: MODEL_BUNDLE_LIMIT
            })
          ).catch(() => null)

          const modelsMap = res?.ok && res.models ? res.models : {}
          const remaining = []
          const parseTasks = []
          for (const item of pendingQueue) {
            const entry = modelsMap[item.rpcKey]
            if (entry?.ok && entry.chunkRequired && entry.sha256 && entry.totalBytes) {
              parseTasks.push(
                this.fetchChunkedGlb(entry.sha256, entry.totalBytes, entry.chunkSize)
                  .then((buf) => this.parseGlbArrayBufferToTemplate(item.key, buf))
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
            } else if (entry?.ok && entry.glbBase64) {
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
        this.attachGlbModel(this.coreAnchor, { blueprintId: 'nerv-magi-core', colorHex: '#ff6b00', scale: 1.75, y: 0.28 }, { isCore: true })
      }
      const ramielHasBeacon = this.ramielHolder?.children?.some((c) => c.userData?.isLoadingBeacon)
      if (ramielHasBeacon) {
        this.attachGlbModel(this.ramielHolder, { blueprintId: 'ramiel-octahedron', colorHex: '#00d4ff', scale: 1.15, y: 0 }, { isCore: true })
      }
      if (this.latestSnap) {
        this.lastStructureSig = ''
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
        return await this.parseGlbArrayBufferToTemplate(key, buf)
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

  mountFittedClone(parent, tpl, spec, fit) {
    const clone = tpl.clone()
    if (fit) {
      const box = new THREE.Box3().setFromObject(tpl)
      const center = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3())
      const minY = box.isEmpty() ? 0 : box.min.y
      const s = computeFitScale(tpl, fit.desired, fit.radius, fit.maxHeight)
      const wrapper = new THREE.Group()
      clone.scale.set(s, s, s)
      clone.position.set(-center.x * s, -minY * s, -center.z * s)
      wrapper.position.y = spec.y ?? 0
      setCadEdgeVisibility(clone, this.showCadEdges)
      wrapper.add(clone)
      parent.add(wrapper)
      return wrapper
    }
    const s = spec.scale || 1
    clone.scale.set(s, s, s)
    clone.position.y = spec.y ?? 0
    setCadEdgeVisibility(clone, this.showCadEdges)
    parent.add(clone)
    return clone
  }

  attachGlbModel(parent, spec, options = {}) {
    const cached = this.modelCache.get(makeModelCacheKey(spec))
    const s = options.fit ? options.fit.desired : spec.scale || 1
    if (cached) {
      this.mountFittedClone(parent, cached, spec, options.fit)
      return
    }
    const existingBeacon = parent.children.find((c) => c.userData?.isLoadingBeacon)
    const beacon = existingBeacon || createLoadingBeacon(spec.colorHex || '#00f0ff')
    if (!existingBeacon) {
      beacon.scale.set(s, s, s)
      beacon.position.y = spec.y ?? 0
      parent.add(beacon)
    }

    const gen = options.isCore ? this.coreGeneration : this.layoutGeneration
    this.loadGlbTemplate(spec).then((tpl) => {
      const activeGen = options.isCore ? this.coreGeneration : this.layoutGeneration
      if (this.disposed || gen !== activeGen || !isAttachedToScene(parent, this.scene)) return
      if (!tpl) {
        this.scheduleGlbSelfHeal()
        return
      }
      if (beacon.parent === parent) {
        disposeObject3D(beacon)
        parent.remove(beacon)
      }
      this.mountFittedClone(parent, tpl, spec, options.fit)
    })
  }

  updateSnapshot(snap) {
    if (!this.scene || !snap) return
    this.latestSnap = snap
    if (snap.config?.wallUrl) this.setWallFetchInfo(snap.config.wallUrl)
    this.applyDoctrine(snap.themeMode || 'hybrid')
    this.updateCoreUrgency(snap)

    const structureSig = JSON.stringify({
      squads: (snap.squads || []).map((s) => [s.id, s.colorHex, s.leaderBotId, s.botIds, s.blueprintId, s.customModelKey]),
      bots: (snap.bots || []).map((b) => [b.id, b.squadId, b.blueprintId, b.customModelKey]),
      hosts: (snap.hosts || []).map((h) => h.id)
    })

    if (!this.renderActive) {
      this.layoutDirty = true
      return
    }

    if (structureSig !== this.lastStructureSig || this.layoutDirty) {
      this.lastStructureSig = structureSig
      this.layoutDirty = false
      this.rebuildDynamicRings(snap)
      return
    }

    this.reconcileInPlace(snap)
  }

  updateCoreUrgency(snap) {
    const squads = snap.squads || []
    let maxSqUrgency = 0
    for (const sq of squads) {
      maxSqUrgency = Math.max(maxSqUrgency, squadUrgency(sq, snap))
    }
    const unattributedBlocked = (snap.hosts || []).some((h) =>
      (h.rex?.blocks || []).some((b) => b.oscState === 'blocked' && !b.matchedBotName && !b.matchedWorkerId)
    )
    const hasFailedWorker = (snap.workers || []).some((w) => w.state === 'failed')
    if (maxSqUrgency === 2 || unattributedBlocked || hasFailedWorker) {
      this.coreTargetUrgency = 2
      this.coreTargetGain = 0.92
    } else if (maxSqUrgency === 1 || (snap.summary?.needsYouCount || 0) > 0) {
      this.coreTargetUrgency = 1
      this.coreTargetGain = 0.68
    } else {
      this.coreTargetUrgency = 0
      this.coreTargetGain = 0.35
    }
  }

  reconcileInPlace(snap) {
    this.updateMetricsInPlace(snap)

    const botsById = new Map((snap.bots || []).map((b) => [b.id, b]))
    for (const sq of snap.squads || []) {
      const island = this.squadIslands.get(sq.id)
      if (!island) continue
      const members = (sq.botIds || []).map((id) => botsById.get(id)).filter(Boolean)
      island.members = members
      island.urgency = squadUrgency(sq, snap)

      const working = sq.workingCount ?? members.filter((b) => b.state === 'working').length
      const need = sq.needsYouCount ?? members.reduce((sum, b) => sum + (b.needsYouCount || 0), 0)

      // Auto-reopen idle-auto-folded islands if they gain active work or attention
      if (
        this.collapsedSquads.has(sq.id) &&
        this.collapsedReasons.get(sq.id) === 'auto' &&
        (working > 0 || need > 0 || island.urgency > 0)
      ) {
        this.setSquadCollapsed(sq.id, false, 'auto-reopen')
      }

      if (island.headerEntry) {
        island.headerEntry.squadName = sq.name
        island.headerEntry.colorHex = sq.colorHex || island.colorHex
        island.headerEntry.text = `${sq.name.toUpperCase()} \u00B7 ${working}/${members.length}${need > 0 ? ` !${need}` : ''}`
        island.headerEntry.cls = island.urgency === 2 ? 'alert squad-tag' : need > 0 ? 'alert squad-tag' : working > 0 ? 'working squad-tag' : 'squad-tag'
        island.headerEntry.workingCount = working
        island.headerEntry.totalCount = members.length
        island.headerEntry.needsYouCount = need
        island.headerEntry.urgency = island.urgency
      }
      if (island.pick) {
        island.pick.label = sq.name
      }

      for (const rec of island.memberEntries || []) {
        const bot = botsById.get(rec.botId)
        if (!bot) continue
        const isWorking = bot.state === 'working'
        const isAlert = bot.needsYouCount > 0
        rec.isWorking = isWorking
        rec.isAlert = isAlert
        rec.isLeader = bot.id === island.leaderId
        if (rec.trimMat) {
          rec.trimMat.color.set(isAlert ? '#ffb52e' : island.colorHex)
          rec.trimMat.opacity = isWorking || isAlert ? 0.95 : 0.42
        }
        if (rec.workingRing) rec.workingRing.visible = isWorking
        if (rec.alertRing) rec.alertRing.visible = isAlert
        if (rec.labelEntry) {
          const pctNote = typeof bot.progressPct === 'number' ? ` ${bot.progressPct}%` : ''
          rec.labelEntry.text = `${bot.shortName}${isWorking ? ` \u00B7 ACTIVE${pctNote}` : ''}${isAlert ? ` [${bot.needsYouCount}!]` : ''}`
          rec.labelEntry.cls = isAlert ? 'alert' : isWorking ? 'working' : ''
          rec.labelEntry.isWorking = isWorking
          rec.labelEntry.isAlert = isAlert
          rec.labelEntry.priority = isAlert ? 140 : isWorking ? 120 : 30
        }
      }
    }

    // Update host online state/hull ring + knowledge counters in place
    for (const h of snap.hosts || []) {
      const lbl = this.hostLabelEntries.get(h.id)
      if (lbl) {
        lbl.cls = !h.online ? 'alert' : h.activeWorkers > 0 ? 'working' : ''
      }
    }
    const ko = snap.knowledgeOrbit
    if (ko) {
      const koMap = {
        wiki: `WIKI \u00B7 ${ko.wiki?.available ? 'ONLINE' : 'OFFLINE'}`,
        memory: `MEMORY \u00B7 ${ko.memory?.totalLines ?? 0}L`,
        skills: `SKILLS \u00B7 ${(ko.skills?.installedCount ?? 0) + (ko.skills?.globalCount ?? 0) + (ko.skills?.perBotCount ?? 0)}`,
        mcp: `MCP \u00B7 ${(ko.mcp?.globalCount ?? 0) + (ko.mcp?.perBotCount ?? 0)}`
      }
      for (const [k, text] of Object.entries(koMap)) {
        const entry = this.orbitalEntries.get(k)
        if (entry) entry.text = text
      }
    }

    // Reconcile worker pods and aggregated conduits if worker/host link endpoints changed
    const workersSig = this.computeWorkersSig(snap)
    const conduitsSig = this.computeConduitsSig(snap, workersSig)
    if (workersSig !== this.lastWorkersSig) {
      this.lastWorkersSig = workersSig
      this.rebuildWorkerPods(snap)
    }
    if (conduitsSig !== this.lastConduitsSig) {
      this.lastConduitsSig = conduitsSig
      this.rebuildAggregatedConduits(snap)
    }

    this.refreshSquadFxTargets()
  }

  computeWorkersSig(snap) {
    return JSON.stringify((snap.workers || []).map((w) => [w.id, w.host, w.bot, w.state, w.stalled]))
  }

  computeConduitsSig(snap, workersSig = this.computeWorkersSig(snap)) {
    return JSON.stringify([
      workersSig,
      (snap.bots || []).map((b) => [b.id, b.state, b.primaryHost, b.squadId]),
      (snap.hosts || []).map((h) => (h.rex?.blocks || []).filter((blk) => blk.oscState === 'blocked').map((blk) => [blk.blockId, blk.matchedBotName, blk.matchedWorkerId]))
    ])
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
        const archivedSuffix = lbl.archivedCount > 0 ? ` \u00B7 +${lbl.archivedCount} arch` : ''
        lbl.text = `${host.label} \u00B7 ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} \u00B7 W:${host.activeWorkers}${archivedSuffix}`
      }
    }
  }

  clearDynamicScene() {
    const protectedAssets = this.collectProtectedCacheAssets()
    const disposedSet = new Set()
    for (const group of [this.hangarGroup, this.hostsGroup, this.conduitsGroup, this.orbitGroup, this.floorGroup]) {
      while (group.children.length > 0) {
        const child = group.children[0]
        disposeObject3D(child, protectedAssets, disposedSet)
        group.remove(child)
      }
    }
    this.dynamicScope.dispose(disposedSet)
    this.islandPools = null
    this.inlaysMesh = null
    this.conduitResources.clear()
    this.hostAnchorMap.clear()
    this.squadIslands.clear()
    this.squadFx.clear()
    this.workerPodsGroup = null
    this.workerPodPickables = []
  }

  updateIslandInlayMatrices(island, deckScale) {
    if (!this.inlaysMesh || typeof island.inlayOffset !== 'number') return
    const dummy = this._scratchDummy
    const rIn = island.radius * 0.91 * deckScale
    const sinT = Math.sin(island.theta)
    const cosT = Math.cos(island.theta)
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8
      const lx = Math.sin(a) * rIn
      const lz = Math.cos(a) * rIn
      const wx = island.root.position.x + sinT * lz + cosT * lx
      const wz = island.root.position.z + cosT * lz - sinT * lx
      dummy.position.set(wx, 0.54, wz)
      dummy.rotation.set(0, island.theta + a, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      this.inlaysMesh.setMatrixAt(island.inlayOffset + k, dummy.matrix)
    }
  }

  clearGroup(group) {
    const protectedAssets = this.collectProtectedCacheAssets()
    const disposedSet = new Set()
    while (group.children.length > 0) {
      const child = group.children[0]
      disposeObject3D(child, protectedAssets, disposedSet)
      group.remove(child)
    }
  }

  isRelatedConduit(conduit, pick) {
    if (!pick) return false
    if (pick.kind === 'bot') return conduit.botIds.has(pick.id) || (pick.botName && conduit.botNames.has(pick.botName))
    if (pick.kind === 'squad') return conduit.squadId === pick.id
    if (pick.kind === 'host') return conduit.hostId === pick.id
    if (pick.kind === 'worker') return conduit.workerIds.has(pick.id)
    return false
  }

  refreshConduitSpotlight() {
    const pick = this.hoveredPick || this.selected
    for (const c of this.conduitEntries) {
      const related = pick && this.isRelatedConduit(c, pick)
      if (c.mesh?.material?.uniforms?.uGain) {
        c.mesh.material.uniforms.uGain.value =
          !pick || pick.kind === 'core'
            ? c.baseGain
            : related
              ? 1.18
              : 0.10
      }
    }
  }

  refreshSquadFxTargets() {
    const compact = this.isCompactMode()
    const maxCones = this.degradedMode ? 0 : compact ? 1 : 3
    let activeCones = 0
    const candidates = [...this.squadIslands.values()].sort((a, b) => {
      const aFocus = Number(this.focusedSquadId === a.id || (this.selected?.kind === 'squad' && this.selected.id === a.id))
      const bFocus = Number(this.focusedSquadId === b.id || (this.selected?.kind === 'squad' && this.selected.id === b.id))
      return bFocus - aFocus || b.urgency - a.urgency
    })

    for (const island of candidates) {
      const isFocused = this.focusedSquadId === island.id
      const isSelected =
        (this.selected?.kind === 'squad' && this.selected.id === island.id) ||
        (this.selected?.kind === 'bot' && this.selected.squadId === island.id)

      if (island.urgency === 2) {
        island.targetUrgency = 2
        island.targetBarrierGain = 1.0
      } else if (island.urgency === 1) {
        island.targetUrgency = 1
        island.targetBarrierGain = 0.78
      } else if (isFocused || isSelected) {
        island.targetUrgency = 0
        island.targetBarrierGain = 0.45
      } else {
        island.targetUrgency = 0
        island.targetBarrierGain = 0
      }

      const wantsSpot = isFocused || isSelected || island.urgency > 0
      if (island.spotlightMesh) {
        const allowSpot = wantsSpot && activeCones < maxCones
        island.spotlightMesh.visible = allowSpot
        if (allowSpot) {
          activeCones += 1
          island.spotlightMesh.material.uniforms.uGain.value = isFocused ? 0.62 : 0.48
        }
      }
    }
  }

  rebuildWorkerPods(snap) {
    if (!this.workerPodsGroup) {
      this.workerPodsGroup = new THREE.Group()
      this.hostsGroup.add(this.workerPodsGroup)
    } else {
      this.clearGroup(this.workerPodsGroup)
    }
    const oldPodSet = new Set(this.workerPodPickables || [])
    this.pickables = this.pickables.filter((p) => !oldPodSet.has(p))
    this.workerPodPickables = []

    const hosts = snap.hosts || []
    const totalHosts = Math.max(1, hosts.length)
    const hostRadius = this.currentHostRadius || 26

    const workerPriority = (state) => {
      if (state === 'permission') return 4
      if (state === 'working') return 3
      if (state === 'failed') return 2
      if (state === 'succeeded') return 1
      return 0
    }

    hosts.forEach((host, hIdx) => {
      const angle = (hIdx / totalHosts) * Math.PI * 2 + 0.35
      const allHostWorkers = (snap.workers || [])
        .filter((w) => w.host === host.id)
        .slice()
        .sort((a, b) => {
          const pa = workerPriority(a.state)
          const pb = workerPriority(b.state)
          if (pa !== pb) return pb - pa
          return (b.lastActivityAt || 0) - (a.lastActivityAt || 0)
        })

      const activeOrImportant = allHostWorkers.filter(
        (w) => w.state === 'working' || w.state === 'permission' || w.state === 'failed'
      )
      const visiblePods = (activeOrImportant.length > 0 ? activeOrImportant : allHostWorkers.slice(0, 2)).slice(0, 6)
      const archivedCount = Math.max(0, allHostWorkers.length - visiblePods.length)
      const lbl = this.hostLabelEntries.get(host.id)
      if (lbl) {
        lbl.archivedCount = archivedCount
        const archivedSuffix = archivedCount > 0 ? ` \u00B7 +${archivedCount} arch` : ''
        const m = host.metrics
        lbl.text = `${host.label} \u00B7 ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} \u00B7 W:${host.activeWorkers}${archivedSuffix}`
      }

      visiblePods.forEach((w, wIdx) => {
        const wa = angle + (wIdx - (visiblePods.length - 1) / 2) * 0.26
        const wr = hostRadius - 4.0
        const wx = Math.cos(wa) * wr
        const wz = Math.sin(wa) * wr
        const wy = 1.65 + (wIdx % 2) * 0.65
        const pod = new THREE.Group()
        pod.position.set(wx, wy, wz)
        pod.userData.pick = {
          kind: 'worker',
          id: w.id,
          botName: w.bot,
          hostId: host.id,
          squadId: w.squadId,
          worldPos: new THREE.Vector3(wx, wy, wz)
        }
        this.workerPodsGroup.add(pod)
        this.pickables.push(pod)
        this.workerPodPickables.push(pod)

        this.attachGlbModel(pod, {
          blueprintId: 'worker-pod',
          colorHex: stateColorHex(w.state),
          scale: 0.72,
          y: 0
        })
      })
    })
  }

  rebuildAggregatedConduits(snap) {
    this.clearGroup(this.conduitsGroup)
    for (const res of this.conduitResources) {
      this.dynamicScope.resources.delete(res)
    }
    this.conduitResources.clear()
    this.conduitEntries = []

    const bots = snap.bots || []
    const botsById = new Map(bots.map((b) => [b.id, b]))
    const botsByName = new Map(bots.map((b) => [b.name, b]))
    const hostIds = new Set((snap.hosts || []).map((h) => h.id))
    const linksMap = new Map()

    const getOrCreateLink = (squadId, hostId) => {
      if (!squadId || !hostId || !this.squadIslands.has(squadId) || !this.hostAnchorMap.has(hostId)) return null
      const key = `${squadId}|${hostId}`
      let entry = linksMap.get(key)
      if (!entry) {
        entry = {
          squadId,
          hostId,
          botIds: new Set(),
          botNames: new Set(),
          workerIds: new Set(),
          urgency: 0,
          inferred: true,
          baseGain: 0.42
        }
        linksMap.set(key, entry)
      }
      return entry
    }

    // 1. Active workers (working or permission)
    for (const w of snap.workers || []) {
      if (w.state !== 'working' && w.state !== 'permission') continue
      const bot = w.bot ? botsByName.get(w.bot) : null
      const sqId = bot?.squadId || w.squadId
      const link = getOrCreateLink(sqId, w.host)
      if (!link) continue
      link.inferred = false
      if (bot) link.botIds.add(bot.id)
      if (w.bot) link.botNames.add(w.bot)
      link.workerIds.add(w.id)
      const u = w.state === 'permission' || w.rexOscState === 'blocked' ? 2 : 1
      link.urgency = Math.max(link.urgency, u)
    }

    // 2. Explicitly matched blocked Rex blocks
    const workersById = new Map((snap.workers || []).map((w) => [w.id, w]))
    for (const h of snap.hosts || []) {
      for (const blk of h.rex?.blocks || []) {
        if (blk.oscState !== 'blocked') continue
        const bot = blk.matchedBotName ? botsByName.get(blk.matchedBotName) : null
        const w = blk.matchedWorkerId ? workersById.get(blk.matchedWorkerId) : null
        const sqId = bot?.squadId || w?.squadId
        const link = getOrCreateLink(sqId, h.id)
        if (!link) continue
        link.inferred = false
        if (bot) link.botIds.add(bot.id)
        if (blk.matchedBotName) link.botNames.add(blk.matchedBotName)
        if (blk.matchedWorkerId) link.workerIds.add(blk.matchedWorkerId)
        link.urgency = 2
      }
    }

    // 3. Inferred links for working bots without an active worker record
    for (const bot of bots) {
      if (bot.state !== 'working') continue
      const hasExplicit = [...linksMap.values()].some((l) => !l.inferred && l.botIds.has(bot.id))
      if (hasExplicit) continue
      if (!bot.primaryHost || !hostIds.has(bot.primaryHost)) continue
      const link = getOrCreateLink(bot.squadId, bot.primaryHost)
      if (!link) continue
      link.botIds.add(bot.id)
      link.botNames.add(bot.name)
      link.urgency = Math.max(link.urgency, bot.needsYouCount > 0 ? 1 : 0)
    }

    const maxLinks = this.degradedMode ? 6 : this.isCompactMode() ? 8 : 24
    const sortedLinks = [...linksMap.values()]
      .sort((a, b) => {
        const aFocus = Number(this.focusedSquadId === a.squadId || this.selected?.id === a.squadId || this.selected?.id === a.hostId)
        const bFocus = Number(this.focusedSquadId === b.squadId || this.selected?.id === b.squadId || this.selected?.id === b.hostId)
        return (
          (b.urgency === 2 ? 1 : 0) - (a.urgency === 2 ? 1 : 0) ||
          bFocus - aFocus ||
          Number(a.inferred) - Number(b.inferred) ||
          b.urgency - a.urgency
        )
      })
      .slice(0, maxLinks)

    this.scene.updateMatrixWorld(true)
    for (const link of sortedLinks) {
      const island = this.squadIslands.get(link.squadId)
      const to = this.hostAnchorMap.get(link.hostId)
      if (!island || !to) continue
      const from = island.conduitAnchor.getWorldPosition(new THREE.Vector3())
      const colorHex = link.urgency === 2 ? '#ff365f' : link.urgency === 1 ? '#ffb52e' : island.colorHex
      const baseGain = link.inferred ? 0.36 : link.urgency === 2 ? 0.96 : 0.78
      const mesh = createConduit(from, to, colorHex, this.fxTime, stablePhase(`${link.squadId}:${link.hostId}`), baseGain)
      this.conduitResources.add(this.dynamicScope.own(mesh.geometry))
      this.conduitResources.add(this.dynamicScope.own(mesh.material))
      this.conduitsGroup.add(mesh)
      this.conduitEntries.push({
        ...link,
        mesh,
        baseGain
      })
    }
    this.refreshConduitSpotlight()
  }

  rebuildDynamicRings(snap) {
    this.layoutGeneration++
    this.clearDynamicScene()
    this.pickables = [this.coreAnchor]
    this.labelEntries = []
    this.hostGaugeBars.clear()
    this.hostLabelEntries.clear()
    this.orbitalEntries.clear()
    this.animatedBots = []
    this.animatedOrbitals = []
    this.conduitEntries = []

    const squads = snap.squads || []
    const bots = snap.bots || []
    const botsById = new Map(bots.map((b) => [b.id, b]))
    const visibleSquads = squads.filter((sq) => (sq.botIds || []).some((id) => botsById.has(id)))

    const layout = packIslands(
      visibleSquads.map((sq) => (sq.botIds || []).filter((id) => botsById.has(id)).length)
    )
    this.islandLayout = layout

    const neededFloorRadius = Math.max(70, Math.ceil(layout.H + 12))
    this.ensureFloorRadius(neededFloorRadius)

    this.currentHostRadius = layout.H
    this.gridUniforms.uBotRadius.value = layout.R
    this.gridUniforms.uHostRadius.value = layout.H
    if (this.camera) {
      this.camera.far = Math.max(320, Math.round(layout.H * 6))
      this.camera.updateProjectionMatrix()
    }
    this.ensureCameraBounds(this.getOverviewPreset().dist)

    // Shared PBR deck materials in dynamicScope
    const deckArmorMat = this.dynamicScope.own(new THREE.MeshStandardMaterial({ color: 0x101d30, metalness: 0.78, roughness: 0.36 }))
    const deckTopMat = this.dynamicScope.own(new THREE.MeshStandardMaterial({ color: 0x1a2b40, metalness: 0.62, roughness: 0.41 }))
    const podiumMat = this.dynamicScope.own(new THREE.MeshStandardMaterial({ color: 0x16273d, metalness: 0.76, roughness: 0.32 }))
    const podiumGoldMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({ color: 0xffd579, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }))
    const podiumBarsMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({ color: 0xffd579, transparent: true, opacity: 0.88 }))
    const socketMat = this.dynamicScope.own(new THREE.MeshStandardMaterial({ color: 0x111f32, metalness: 0.80, roughness: 0.28 }))
    const sharedPodiumGeo = this.dynamicScope.own(new THREE.CylinderGeometry(1.40, 1.51, 0.64, 8))
    const sharedPodiumRingGeo = this.dynamicScope.own(new THREE.RingGeometry(1.42, 1.50, 8))
    const sharedPodiumBarGeo = this.dynamicScope.own(new THREE.BoxGeometry(0.46, 0.05, 0.08))
    const sharedSocketGeo = this.dynamicScope.own(new THREE.CylinderGeometry(1.30, 1.38, 0.12, 6))
    const sharedSocketTrimGeo = this.dynamicScope.own(new THREE.RingGeometry(1.31, 1.37, 6))
    const sharedWorkRingGeo = this.dynamicScope.own(new THREE.TorusGeometry(1.52, 0.04, 8, 28))
    const sharedAlertRingGeo = this.dynamicScope.own(new THREE.TorusGeometry(1.64, 0.05, 8, 28))
    const sharedWorkRingMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({ color: 0x38f2b0, transparent: true, opacity: 0.88 }))
    const sharedAlertRingMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({ color: 0xffb52e }))
    const sharedEdgeMat = this.dynamicScope.own(new THREE.LineBasicMaterial({ color: 0x7cb7e8, transparent: true, opacity: 0.17, depthWrite: false }))
    const sharedHaloGeo = this.dynamicScope.own(new THREE.RingGeometry(0.79, 0.85, 32))

    // 1. Build Physical Squad Hangar Islands
    const inlayCount = visibleSquads.length * 8
    let inlaysMesh = null
    if (inlayCount > 0) {
      const inlayGeo = this.dynamicScope.own(new THREE.BoxGeometry(0.36, 0.04, 0.08))
      const inlayMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }))
      inlaysMesh = this.dynamicScope.own(new THREE.InstancedMesh(inlayGeo, inlayMat, inlayCount))
      inlaysMesh.raycast = () => {}
      this.hangarGroup.add(inlaysMesh)
    }
    this.inlaysMesh = inlaysMesh
    const inlayColor = new THREE.Color()
    let inlayIdx = 0

    const islandList = []
    visibleSquads.forEach((sq, sIdx) => {
      const { theta, d, slots, z0 } = layout.all[sIdx]
      const colorHex = sq.colorHex || '#00e5ff'
      const members = (sq.botIds || []).map((id) => botsById.get(id)).filter(Boolean)
      const leaderId = sq.leaderBotId && members.some((m) => m.id === sq.leaderBotId) ? sq.leaderBotId : members[0]?.id
      const orderedMembers = [
        ...members.filter((m) => m.id === leaderId),
        ...members.filter((m) => m.id !== leaderId)
      ]
      const isCollapsed = this.collapsedSquads.has(sq.id)
      const collapsedDeckScale = Math.min(1, 2.65 / d)
      const tInit = isCollapsed ? 1 : 0

      const root = new THREE.Group()
      root.name = `island:${sq.id}`
      root.position.set(Math.sin(theta) * layout.R, 0, Math.cos(theta) * layout.R)
      root.rotation.y = theta
      const islandPick = {
        kind: 'squad',
        id: sq.id,
        label: sq.name,
        squadId: sq.id,
        worldPos: root.position.clone().add(new THREE.Vector3(0, 1.8, 0))
      }
      root.userData.pick = islandPick
      this.hangarGroup.add(root)
      this.pickables.push(root)

      // Deck group
      const deckGroup = new THREE.Group()
      deckGroup.scale.set(isCollapsed ? collapsedDeckScale : 1, 1, isCollapsed ? collapsedDeckScale : 1)
      root.add(deckGroup)

      const lowerGeo = this.dynamicScope.own(new THREE.CylinderGeometry(d * 0.94, d, 0.34, 8))
      const lower = new THREE.Mesh(lowerGeo, deckArmorMat)
      lower.position.y = 0.17
      deckGroup.add(lower)

      const upperGeo = this.dynamicScope.own(new THREE.CylinderGeometry(d, d * 0.94, 0.18, 8))
      const upper = new THREE.Mesh(upperGeo, deckTopMat)
      upper.position.y = 0.43
      upper.receiveShadow = true
      deckGroup.add(upper)

      const upperSilhouetteGeo = this.dynamicScope.own(new THREE.EdgesGeometry(upperGeo, 20))
      const upperSilhouette = new THREE.LineSegments(upperSilhouetteGeo, sharedEdgeMat)
      upperSilhouette.raycast = () => {}
      upper.add(upperSilhouette)

      const rimMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        side: THREE.DoubleSide
      }))
      const rim = new THREE.Mesh(this.dynamicScope.own(new THREE.RingGeometry(d * 0.956, d * 0.995, 8)), rimMat)
      rim.rotation.x = -Math.PI / 2
      rim.position.y = 0.535
      deckGroup.add(rim)

      const seamMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        side: THREE.DoubleSide
      }))
      const seam = new THREE.Mesh(this.dynamicScope.own(new THREE.RingGeometry(d * 0.87, d * 0.88, 8)), seamMat)
      seam.rotation.x = -Math.PI / 2
      seam.position.y = 0.538
      deckGroup.add(seam)

      // 8 perimeter corner inlays in shared InstancedMesh
      const inlayOffset = inlayIdx
      if (inlaysMesh) {
        inlayColor.set(colorHex)
        for (let k = 0; k < 8; k++) {
          inlaysMesh.setColorAt(inlayIdx, inlayColor)
          inlayIdx += 1
        }
      }

      // Stationary conduit anchor + header anchor on root
      const conduitAnchor = new THREE.Object3D()
      conduitAnchor.position.set(0, 0.58, 0.35)
      root.add(conduitAnchor)

      const headerAnchor = new THREE.Object3D()
      headerAnchor.position.set(0, 6.2, 0)
      root.add(headerAnchor)

      // Commander group (slot 0)
      const commanderGroup = new THREE.Group()
      commanderGroup.position.set(0, 0, isCollapsed ? 0 : z0)
      root.add(commanderGroup)

      const podium = new THREE.Mesh(sharedPodiumGeo, podiumMat)
      podium.position.y = 0.84
      podium.receiveShadow = true
      commanderGroup.add(podium)

      const goldRing = new THREE.Mesh(sharedPodiumRingGeo, podiumGoldMat)
      goldRing.rotation.x = -Math.PI / 2
      goldRing.position.y = 1.165
      commanderGroup.add(goldRing)

      for (let bi = -1; bi <= 1; bi++) {
        const bar = new THREE.Mesh(sharedPodiumBarGeo, podiumBarsMat)
        bar.position.set(bi * 0.54, 0.88, 1.38)
        commanderGroup.add(bar)
      }

      const leaderBot = orderedMembers[0]
      const leaderHolder = new THREE.Group()
      leaderHolder.position.y = 1.16
      commanderGroup.add(leaderHolder)
      const memberEntries = []

      if (leaderBot) {
        const leaderPick = {
          kind: 'bot',
          id: leaderBot.id,
          botName: leaderBot.name,
          squadId: sq.id,
          worldPos: root.position.clone().add(new THREE.Vector3(0, 2.2, 0))
        }
        commanderGroup.userData.pick = leaderPick
        const isWorking = leaderBot.state === 'working'
        const isAlert = leaderBot.needsYouCount > 0

        this.attachGlbModel(
          leaderHolder,
          {
            blueprintId: leaderBot.blueprintId,
            customModelKey: leaderBot.customModelKey || sq.customModelKey,
            colorHex,
            y: 0
          },
          { fit: { desired: 1.18, radius: 1.48, maxHeight: 3.05 } }
        )

        const workRing = new THREE.Mesh(sharedWorkRingGeo, sharedWorkRingMat)
        workRing.rotation.x = Math.PI / 2
        workRing.position.y = 1.19
        workRing.visible = isWorking
        commanderGroup.add(workRing)

        const alertRing = new THREE.Mesh(sharedAlertRingGeo, sharedAlertRingMat)
        alertRing.rotation.x = Math.PI / 2
        alertRing.position.y = 1.24
        alertRing.visible = isAlert
        commanderGroup.add(alertRing)

        const leaderAnchor = new THREE.Object3D()
        leaderAnchor.position.set(0, 3.6, 0)
        commanderGroup.add(leaderAnchor)

        const pctNote = typeof leaderBot.progressPct === 'number' ? ` ${leaderBot.progressPct}%` : ''
        const leaderLabelEntry = {
          kind: 'bot',
          anchor: leaderAnchor,
          squadId: sq.id,
          isWorking,
          isAlert,
          isLeader: true,
          text: `${leaderBot.shortName}${isWorking ? ` \u00B7 ACTIVE${pctNote}` : ''}${isAlert ? ` [${leaderBot.needsYouCount}!]` : ''}`,
          cls: isAlert ? 'alert' : isWorking ? 'working' : '',
          priority: isAlert ? 140 : isWorking ? 120 : 30,
          pick: leaderPick
        }
        this.labelEntries.push(leaderLabelEntry)
        this.animatedBots.push({
          holder: leaderHolder,
          baseY: 1.16,
          phase: sIdx * 0.9,
          isCommander: true,
          isActive: () => leaderLabelEntry.isWorking || leaderLabelEntry.isAlert
        })
        memberEntries.push({
          botId: leaderBot.id,
          isWorking,
          isAlert,
          isLeader: true,
          workingRing: workRing,
          alertRing,
          labelEntry: leaderLabelEntry
        })
      }

      // Member bays (slots 1..n-1)
      const memberGroup = new THREE.Group()
      memberGroup.scale.setScalar(isCollapsed ? 0.001 : 1)
      memberGroup.visible = !isCollapsed
      root.add(memberGroup)

      for (let i = 1; i < orderedMembers.length; i++) {
        const bot = orderedMembers[i]
        const [sx, sz] = slots[i] || [0, 0]
        const bay = new THREE.Group()
        bay.name = `bay:${bot.id}`
        bay.position.set(sx, 0, sz)
        const botPick = {
          kind: 'bot',
          id: bot.id,
          botName: bot.name,
          squadId: sq.id,
          worldPos: root.position.clone().add(new THREE.Vector3(
            Math.sin(theta) * sz + Math.cos(theta) * sx,
            1.6,
            Math.cos(theta) * sz - Math.sin(theta) * sx
          ))
        }
        bay.userData.pick = botPick
        memberGroup.add(bay)

        const socket = new THREE.Mesh(sharedSocketGeo, socketMat)
        socket.position.y = 0.58
        socket.receiveShadow = true
        bay.add(socket)

        const isWorking = bot.state === 'working'
        const isAlert = bot.needsYouCount > 0
        const trimMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({
          color: isAlert ? '#ffb52e' : colorHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isWorking || isAlert ? 0.95 : 0.42
        }))
        const trim = new THREE.Mesh(sharedSocketTrimGeo, trimMat)
        trim.rotation.x = -Math.PI / 2
        trim.rotation.z = Math.PI / 6
        trim.position.y = 0.645
        bay.add(trim)

        const mechaHolder = new THREE.Group()
        mechaHolder.position.y = 0.64
        bay.add(mechaHolder)
        this.attachGlbModel(
          mechaHolder,
          {
            blueprintId: bot.blueprintId,
            customModelKey: bot.customModelKey || sq.customModelKey,
            colorHex,
            y: 0
          },
          { fit: { desired: 1.04, radius: 1.40, maxHeight: 2.65 } }
        )

        const workRing = new THREE.Mesh(sharedWorkRingGeo, sharedWorkRingMat)
        workRing.rotation.x = Math.PI / 2
        workRing.position.y = 0.68
        workRing.visible = isWorking
        bay.add(workRing)

        const alertRing = new THREE.Mesh(sharedAlertRingGeo, sharedAlertRingMat)
        alertRing.rotation.x = Math.PI / 2
        alertRing.position.y = 0.72
        alertRing.visible = isAlert
        bay.add(alertRing)

        const botAnchor = new THREE.Object3D()
        botAnchor.position.set(0, 3.25, 0)
        bay.add(botAnchor)

        const pctNote = typeof bot.progressPct === 'number' ? ` ${bot.progressPct}%` : ''
        const botLabelEntry = {
          kind: 'bot',
          anchor: botAnchor,
          squadId: sq.id,
          isWorking,
          isAlert,
          isLeader: false,
          text: `${bot.shortName}${isWorking ? ` \u00B7 ACTIVE${pctNote}` : ''}${isAlert ? ` [${bot.needsYouCount}!]` : ''}`,
          cls: isAlert ? 'alert' : isWorking ? 'working' : '',
          priority: isAlert ? 140 : isWorking ? 120 : 30,
          pick: botPick
        }
        this.labelEntries.push(botLabelEntry)
        this.animatedBots.push({
          holder: mechaHolder,
          baseY: 0.64,
          phase: (sIdx * 7 + i) * 0.85,
          isCommander: false,
          isActive: () => botLabelEntry.isWorking || botLabelEntry.isAlert
        })
        memberEntries.push({
          botId: bot.id,
          isWorking,
          isAlert,
          isLeader: false,
          trimMat,
          workingRing: workRing,
          alertRing,
          labelEntry: botLabelEntry
        })
      }

      // Beacon group
      const beaconGroup = new THREE.Group()
      beaconGroup.position.set(0, 4.55, -0.35)
      beaconGroup.scale.setScalar(isCollapsed ? 1.05 : 0.78)
      root.add(beaconGroup)
      this.attachGlbModel(beaconGroup, {
        blueprintId: 'squad-beacon',
        colorHex,
        scale: 1,
        y: 0
      })

      const crestHaloMat = this.dynamicScope.own(new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false
      }))
      const crestHalo = new THREE.Mesh(sharedHaloGeo, crestHaloMat)
      crestHalo.rotation.x = -Math.PI / 2
      crestHalo.position.y = 0.28
      beaconGroup.add(crestHalo)

      // FX group: AT-field barrier + spotlight cone
      const fxGroup = new THREE.Group()
      root.add(fxGroup)

      const segsW = this.degradedMode ? 24 : 40
      const segsH = this.degradedMode ? 12 : 20
      const bRad = d + 0.45
      const bH = Math.max(7.1, d * 1.15)
      const barrierMesh = createBarrier(bRad, bH, this.fxTime, segsW, segsH)
      this.dynamicScope.own(barrierMesh.geometry)
      this.dynamicScope.own(barrierMesh.material)
      if (isCollapsed) {
        const cr = 2.65 + 0.45
        barrierMesh.scale.set(cr, bH, cr)
      }
      fxGroup.add(barrierMesh)

      const spotlightMesh = createSpotlight(d, colorHex, this.fxTime)
      this.dynamicScope.own(spotlightMesh.geometry)
      this.dynamicScope.own(spotlightMesh.material)
      spotlightMesh.visible = false
      fxGroup.add(spotlightMesh)

      const working = sq.workingCount ?? members.filter((b) => b.state === 'working').length
      const need = sq.needsYouCount ?? members.reduce((sum, b) => sum + (b.needsYouCount || 0), 0)
      const urgency = squadUrgency(sq, snap)

      const headerEntry = {
        kind: 'squad-header',
        squadId: sq.id,
        squadName: sq.name,
        colorHex,
        workingCount: working,
        totalCount: members.length,
        needsYouCount: need,
        urgency,
        anchor: headerAnchor,
        text: `${sq.name.toUpperCase()} \u00B7 ${working}/${members.length}${need > 0 ? ` !${need}` : ''}`,
        cls: urgency === 2 || need > 0 ? 'alert squad-tag' : working > 0 ? 'working squad-tag' : 'squad-tag',
        priority: 200,
        alwaysShow: true,
        showOnHoverOnly: false,
        pick: islandPick
      }
      this.labelEntries.push(headerEntry)

      const islandRec = {
        id: sq.id,
        colorHex,
        root,
        deckGroup,
        memberGroup,
        commanderGroup,
        beaconGroup,
        fxGroup,
        leaderHolder,
        headerAnchor,
        conduitAnchor,
        barrierMesh,
        spotlightMesh,
        headerEntry,
        pick: islandPick,
        radius: d,
        theta,
        z0,
        slots,
        leaderId,
        members,
        memberEntries,
        urgency,
        targetUrgency: 0,
        targetBarrierGain: 0,
        collapsed: isCollapsed,
        transition: tInit,
        poolIndex: sIdx,
        inlayOffset,
        beaconPhase: stablePhase(sq.id) * Math.PI * 2
      }
      this.updateIslandInlayMatrices(islandRec, isCollapsed ? collapsedDeckScale : 1)
      this.squadIslands.set(sq.id, islandRec)
      islandList.push(islandRec)
    })

    if (inlaysMesh) {
      inlaysMesh.instanceMatrix.needsUpdate = true
      if (inlaysMesh.instanceColor) inlaysMesh.instanceColor.needsUpdate = true
      inlaysMesh.computeBoundingSphere()
    }

    // Instanced under-island energy pools
    if (islandList.length > 0) {
      const poolGeo = this.dynamicScope.own(new THREE.CircleGeometry(1, 32))
      const poolMat = this.dynamicScope.own(
        makeFxMaterial(FLOOR_FRAGMENT, {
          ...this.gridUniforms,
          uPool: { value: 1 },
          uGain: { value: 0.78 }
        })
      )
      const pools = this.dynamicScope.own(new THREE.InstancedMesh(poolGeo, poolMat, islandList.length))
      const dummy = new THREE.Object3D()
      islandList.forEach((island, i) => {
        const scaleDeck = island.collapsed ? Math.min(1, 2.65 / island.radius) : 1
        const r = island.radius * scaleDeck * 1.42
        dummy.position.set(island.root.position.x, 0.015, island.root.position.z)
        dummy.rotation.set(-Math.PI / 2, 0, 0)
        dummy.scale.set(r, r, 1)
        dummy.updateMatrix()
        pools.setMatrixAt(i, dummy.matrix)
      })
      pools.instanceMatrix.needsUpdate = true
      pools.computeBoundingSphere()
      pools.raycast = () => {}
      pools.renderOrder = 2
      this.floorGroup.add(pools)
      this.islandPools = pools
    }

    // 2. Outer Ring: Compute Host Carriers + 5 Metric Columns
    const hosts = snap.hosts || []
    const totalHosts = Math.max(1, hosts.length)
    hosts.forEach((host, hIdx) => {
      const angle = (hIdx / totalHosts) * Math.PI * 2 + 0.35
      const hx = Math.cos(angle) * layout.H
      const hz = Math.sin(angle) * layout.H
      this.hostAnchorMap.set(host.id, new THREE.Vector3(hx, 2.6, hz))

      const carrier = new THREE.Group()
      carrier.position.set(hx, 0, hz)
      carrier.lookAt(0, 0, 0)
      carrier.userData.pick = { kind: 'host', id: host.id, label: host.label, worldPos: new THREE.Vector3(hx, 1.5, hz) }
      this.hostsGroup.add(carrier)
      this.pickables.push(carrier)

      const hullColor = host.online ? '#22d3ee' : '#ef4444'
      this.attachGlbModel(carrier, { blueprintId: 'host-carrier', colorHex: hullColor, scale: 1.4, y: 0 })

      const m = host.metrics
      const vramPct = m?.gpu?.vramTotalMiB ? Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) : 0
      const cols = [
        { pct: m?.cpuPct ?? 0, color: 0x00e5ff },
        { pct: m?.ramPct ?? 0, color: 0x38bdf8 },
        { pct: m?.diskPct ?? 0, color: 0xa77bff },
        { pct: m?.gpu?.utilPct ?? 0, color: 0x38f2b0 },
        { pct: vramPct, color: 0xffb52e }
      ]
      const barMeshes = []
      const barGeo = this.dynamicScope.own(new THREE.BoxGeometry(0.24, 1.0, 0.24))
      cols.forEach((c, cIdx) => {
        const h = Math.max(0.2, (Math.min(100, c.pct) / 100) * 3.4)
        const barMat = this.dynamicScope.own(new THREE.MeshStandardMaterial({
          color: c.color,
          emissive: c.color,
          emissiveIntensity: 0.9,
          roughness: 0.2
        }))
        const bar = new THREE.Mesh(barGeo, barMat)
        bar.scale.y = h
        bar.position.set(-1.1 + cIdx * 0.55, h / 2 + 1.4, -1.35)
        carrier.add(bar)
        barMeshes.push(bar)
      })
      this.hostGaugeBars.set(host.id, barMeshes)

      if (host.rex?.available) {
        const rexRing = new THREE.Mesh(
          this.dynamicScope.own(new THREE.RingGeometry(2.65, 2.82, 32)),
          this.dynamicScope.own(new THREE.MeshBasicMaterial({
            color: host.rex.oscCounts.blocked > 0 ? 0xffb52e : 0x38f2b0,
            side: THREE.DoubleSide
          }))
        )
        rexRing.rotation.x = -Math.PI / 2
        rexRing.position.y = 0.08
        carrier.add(rexRing)
      }

      const hostLbl = {
        kind: 'host',
        worldPos: new THREE.Vector3(hx, 4.7, hz),
        text: `${host.label} \u00B7 ${host.online ? `CPU ${m?.cpuPct ?? 0}%` : 'OFFLINE'} \u00B7 W:${host.activeWorkers}`,
        cls: !host.online ? 'alert' : host.activeWorkers > 0 ? 'working' : '',
        priority: 75,
        alwaysShow: false,
        showOnHoverOnly: false,
        archivedCount: 0,
        pick: carrier.userData.pick
      }
      this.labelEntries.push(hostLbl)
      this.hostLabelEntries.set(host.id, hostLbl)
    })

    // Worker Pods & Direct Squad-to-Host Conduits
    this.lastWorkersSig = this.computeWorkersSig(snap)
    this.lastConduitsSig = this.computeConduitsSig(snap, this.lastWorkersSig)
    this.rebuildWorkerPods(snap)
    this.rebuildAggregatedConduits(snap)

    // 3. High-Orbit Knowledge & Capability Ring
    const ko = snap.knowledgeOrbit
    const orbitY = 12.5
    const orbitR = Math.max(20, Math.min(28, Math.round(layout.R + 4)))
    const orbitals = [
      {
        id: 'wiki',
        tab: 'wiki',
        blueprintId: 'wiki-spire',
        colorHex: '#38bdf8',
        label: `WIKI \u00B7 ${ko?.wiki?.available ? 'ONLINE' : 'OFFLINE'}`,
        angle: Math.PI * 0.25
      },
      {
        id: 'memory',
        tab: 'memory',
        blueprintId: 'memory-cube',
        colorHex: '#a77bff',
        label: `MEMORY \u00B7 ${ko?.memory?.totalLines ?? 0}L`,
        angle: Math.PI * 0.75
      },
      {
        id: 'skills',
        tab: 'skills',
        blueprintId: 'skill-cartridge',
        colorHex: '#10b981',
        label: `SKILLS \u00B7 ${(ko?.skills?.installedCount ?? 0) + (ko?.skills?.globalCount ?? 0) + (ko?.skills?.perBotCount ?? 0)}`,
        angle: Math.PI * 1.25
      },
      {
        id: 'mcp',
        tab: 'mcp',
        blueprintId: 'mcp-pylon',
        colorHex: '#f59e0b',
        label: `MCP \u00B7 ${(ko?.mcp?.globalCount ?? 0) + (ko?.mcp?.perBotCount ?? 0)}`,
        angle: Math.PI * 1.75
      }
    ]

    const orbitRingMesh = new THREE.Mesh(
      this.dynamicScope.own(new THREE.TorusGeometry(orbitR, 0.04, 8, 96)),
      this.dynamicScope.own(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28 }))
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

      const tetherGeo = this.dynamicScope.own(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 4.4, 0),
        new THREE.Vector3(ox, orbitY, oz)
      ]))
      this.orbitGroup.add(
        new THREE.Line(
          tetherGeo,
          this.dynamicScope.own(new THREE.LineBasicMaterial({ color: orb.colorHex, transparent: true, opacity: 0.14 }))
        )
      )

      const orbLabelEntry = {
        kind: 'knowledge',
        worldPos: new THREE.Vector3(ox, orbitY + 2.8, oz),
        text: orb.label,
        cls: '',
        priority: 52,
        alwaysShow: false,
        showOnHoverOnly: false,
        pick: node.userData.pick
      }
      this.labelEntries.push(orbLabelEntry)
      this.orbitalEntries.set(orb.id, orbLabelEntry)
    })

    this.refreshSquadFxTargets()

    if (!this.hasFramedInitialFleet && (visibleSquads.length > 0 || hosts.length > 0)) {
      this.hasFramedInitialFleet = true
      this.updateCameraViewOffset()
      const ov = this.getOverviewPreset()
      this.camera.position.set(...ov.pos)
      this.controls.target.set(...ov.target)
      this.controls.update()
      this.flyTarget = null
    }
  }

  updatePointer(e) {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  }

  pickUnderPointer() {
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.pickables, true)
    for (const hit of hits) {
      if (!isObjectVisibleInHierarchy(hit.object)) continue
      let cur = hit.object
      while (cur && !cur.userData?.pick) {
        cur = cur.parent
      }
      if (cur?.userData?.pick) return cur.userData.pick
    }
    return null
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
    this.refreshSquadFxTargets()
    this.onSelect(this.selected)
  }

  handlePointerDblClick(e) {
    this.updatePointer(e)
    const pick = this.pickUnderPointer()
    if (pick) {
      this.selected = pick
      this.refreshConduitSpotlight()
      this.refreshSquadFxTargets()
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
    this.applyPixelRatioCap()
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.updateCameraViewOffset()
    this.ensureCameraBounds(this.getOverviewPreset().dist)
    this.renderer.setSize(w, h, false)
    this.refreshSquadFxTargets()
  }

  measureTextWidth(text, font = '700 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace') {
    if (!this._measureCtx && typeof document !== 'undefined') {
      const c = document.createElement('canvas')
      this._measureCtx = c.getContext('2d')
    }
    if (!this._measureCtx) return text.length * 6.8
    this._measureCtx.font = font
    return this._measureCtx.measureText(text).width
  }

  getReservedStageRects() {
    const stage = this.canvas?.parentElement
    if (!stage) return []
    const sRect = stage.getBoundingClientRect()
    const rects = []
    for (const id of ['live-ops-hud', 'cam-buttons', 'squad-global-actions', 'hover-pill', 'squad-rail']) {
      const el = document.getElementById(id)
      if (!el || el.hidden) continue
      const style = window.getComputedStyle?.(el)
      if (style && (style.display === 'none' || style.visibility === 'hidden')) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      rects.push({
        left: r.left - sRect.left,
        right: r.right - sRect.left,
        top: r.top - sRect.top,
        bottom: r.bottom - sRect.top
      })
    }
    return rects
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
          this.refreshSquadFxTargets()
          this.onSelect(el._pick)
        }
      })
      this.labelsEl.appendChild(el)
    }
    while (this.labelsEl.children.length > this.labelEntries.length) {
      this.labelsEl.removeChild(this.labelsEl.lastChild)
    }

    const compact = w <= 780
    const hudEl = document.getElementById('live-ops-hud')
    const compactLiveOpsExpanded = compact && hudEl && !hudEl.classList.contains('collapsed')
    const reservedRects = this.getReservedStageRects()
    const vec = this._scratchVec
    const focusedOrSelectedSquadId =
      this.focusedSquadId ||
      (this.selected?.kind === 'squad' ? this.selected.id : this.selected?.kind === 'bot' ? this.selected.squadId : null)

    const projected = this.labelEntries.map((entry, i) => {
      if (entry.anchor && !isObjectVisibleInHierarchy(entry.anchor)) {
        return { i, visible: false, isSel: false, isHov: false, prio: 0, entry }
      }
      const isSel = Boolean(this.selected && this.selected.id === entry.pick?.id && this.selected.kind === entry.pick?.kind)
      const isHov = Boolean(this.hoveredPick && this.hoveredPick.id === entry.pick?.id && this.hoveredPick.kind === entry.pick?.kind)

      if (entry.kind === 'squad-header') {
        if (compactLiveOpsExpanded) {
          return { i, visible: false, isSel, isHov, prio: 0, entry }
        }
      } else if (entry.kind === 'bot') {
        const inFocusedSquad = Boolean(focusedOrSelectedSquadId && entry.squadId === focusedOrSelectedSquadId)
        if (!isSel && !isHov && !entry.isAlert) {
          if (entry.isWorking) {
            if (compact && !inFocusedSquad) {
              return { i, visible: false, isSel, isHov, prio: 0, entry }
            }
          } else {
            // Idle bot: hover/selected only, or inside currently focused/selected Squad
            if (!inFocusedSquad) {
              return { i, visible: false, isSel, isHov, prio: 0, entry }
            }
          }
        }
      } else if (entry.kind === 'host') {
        if (compact && !isSel && !isHov) {
          return { i, visible: false, isSel, isHov, prio: 0, entry }
        }
      } else if (entry.kind === 'knowledge') {
        if (compact && !isSel && !isHov && this.focusedSquadId) {
          return { i, visible: false, isSel, isHov, prio: 0, entry }
        }
      }

      if (entry.anchor) {
        entry.anchor.getWorldPosition(vec)
      } else {
        vec.copy(entry.worldPos)
      }
      vec.project(this.camera)
      if (vec.z > 1 || vec.z < -1) {
        return { i, visible: false, isSel, isHov, prio: 0, entry, forceUnresolved: entry.kind === 'squad-header' }
      }
      const x = (vec.x * 0.5 + 0.5) * w
      const y = (-vec.y * 0.5 + 0.5) * h
      if (x < -40 || x > w + 40 || y < 10 || y > h) {
        return { i, visible: false, isSel, isHov, prio: 0, entry, forceUnresolved: entry.kind === 'squad-header' }
      }
      const prio = entry.kind === 'squad-header' ? (isSel ? 220 : 200) : isSel ? 185 : isHov ? 175 : (entry.priority ?? 20)
      return { i, visible: true, x, y, isSel, isHov, prio, entry }
    })

    const sorted = projected.filter((p) => p.visible).sort((a, b) => b.prio - a.prio)
    const placed = []
    const visibleSet = new Set()
    const unresolvedHeaders = projected.filter((p) => p.forceUnresolved).map((p) => p.entry)

    const intersectsRect = (a, b, margin = 6) =>
      a.left < b.right + margin &&
      a.right > b.left - margin &&
      a.top < b.bottom + margin &&
      a.bottom > b.top - margin

    const fitsAt = (cx, bottomY, boxW, boxH) => {
      const left = cx - boxW / 2
      const right = cx + boxW / 2
      const top = bottomY - boxH
      const bottom = bottomY
      if (left < 6 || right > w - 6 || top < 6 || bottom > h - 6) return null
      const rect = { left, right, top, bottom }
      if (reservedRects.some((r) => intersectsRect(rect, r, 4))) return null
      if (placed.some((r) => intersectsRect(rect, r, 6))) return null
      return rect
    }

    for (const item of sorted) {
      const isHeader = item.entry.kind === 'squad-header'
      const measuredW = this.measureTextWidth(item.entry.text, isHeader ? '700 11px monospace' : '600 10px monospace')
      const boxW = Math.min(isHeader ? 210 : 220, Math.max(64, measuredW + 20))
      const boxH = isHeader ? 24 : 20

      if (isHeader) {
        let accepted = null
        let acceptedPos = null
        for (const [ox, oy] of HEADER_OFFSETS) {
          const cx = Math.max(boxW / 2 + 6, Math.min(w - boxW / 2 - 6, item.x + ox))
          const cy = Math.max(boxH + 6, Math.min(h - 6, item.y + oy))
          const rect = fitsAt(cx, cy, boxW, boxH)
          if (rect) {
            accepted = rect
            acceptedPos = { x: cx, y: cy }
            break
          }
        }
        if (accepted && acceptedPos) {
          item.clampedX = acceptedPos.x
          item.y = acceptedPos.y
          visibleSet.add(item.i)
          placed.push(accepted)
        } else {
          unresolvedHeaders.push(item.entry)
        }
        continue
      }

      const cx = Math.max(boxW / 2 + 6, Math.min(w - boxW / 2 - 6, item.x))
      const cy = Math.max(boxH + 6, Math.min(h - 6, item.y))
      const rect = fitsAt(cx, cy, boxW, boxH)
      if (rect) {
        item.clampedX = cx
        item.y = cy
        visibleSet.add(item.i)
        placed.push(rect)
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
      el.style.setProperty('--squad', p.entry.colorHex || '')
      el._pick = p.entry.pick
    }

    const railKey = unresolvedHeaders.map((u) => `${u.squadId}:${u.workingCount}/${u.totalCount}:${u.needsYouCount}`).join('|')
    if (railKey !== this._lastUnresolvedRailKey) {
      this._lastUnresolvedRailKey = railKey
      this.onUnresolvedSquadHeaders(unresolvedHeaders)
    }
  }

  animate() {
    if (this.disposed) return
    requestAnimationFrame(() => this.animate())
    if (this.contextLost || !this.renderActive) return

    this.timer.update()
    const dt = Math.min(0.05, Math.max(0, this.timer.getDelta()))
    const elapsed = Math.max(0, this.timer.getElapsed())

    if (!this.reducedMotion) {
      this.fxTime.value += dt
    }

    // Adaptive degradation check (3s rolling avg > 40ms)
    if (!this.degradedMode && dt > 0) {
      this.rollingFrameSum += dt
      this.rollingFrameCount += 1
      if (this.rollingFrameSum >= 3.0) {
        const avg = this.rollingFrameSum / Math.max(1, this.rollingFrameCount)
        this.rollingFrameSum = 0
        this.rollingFrameCount = 0
        if (avg > 0.04) {
          this.degradedMode = true
          this.applyPixelRatioCap()
          if (this.renderer) this.renderer.shadowMap.enabled = false
          this.refreshSquadFxTargets()
        }
      }
    }

    if (this.ramielHolder) {
      this.ramielHolder.rotation.y += dt * 0.45
      this.ramielHolder.position.y = (this.ramielBaseY || 6.3) + Math.sin(elapsed * 1.5) * 0.25
    }
    if (this.psychoRing) {
      this.psychoRing.rotation.z -= dt * 0.35
    }

    // Smooth MAGI AT-Field barrier
    const fxK = 1 - Math.exp(-5 * dt)
    if (this.magiBarrier?.material?.uniforms) {
      const u = this.magiBarrier.material.uniforms
      u.uUrgency.value += (this.coreTargetUrgency - u.uUrgency.value) * fxK
      u.uGain.value += (this.coreTargetGain - u.uGain.value) * fxK
      this.magiBarrier.visible = !(u.uGain.value < 0.005 && this.coreTargetGain === 0)
    }

    // Animate Squad Islands (fold/expand transitions, beacons, barriers, pools, inlays)
    let poolDirty = false
    let inlaysDirty = false
    const poolDummy = this._scratchDummy
    for (const island of this.squadIslands.values()) {
      const targetT = island.collapsed ? 1 : 0
      if (Math.abs(island.transition - targetT) > 0.0005) {
        const step = dt / FOLD_DURATION
        island.transition = targetT > island.transition
          ? Math.min(1, island.transition + step)
          : Math.max(0, island.transition - step)
        const e = easeInOutCubic(island.transition)
        const collapsedDeckScale = Math.min(1, 2.65 / island.radius)
        const deckScale = 1 + (collapsedDeckScale - 1) * e
        island.deckGroup.scale.set(deckScale, 1, deckScale)
        island.commanderGroup.position.z = island.z0 * (1 - e)
        island.memberGroup.scale.setScalar(Math.max(0.001, 1 - e))
        island.memberGroup.visible = island.transition < 0.999
        island.beaconGroup.scale.setScalar(0.78 + (1.05 - 0.78) * e)
        const bRad = (island.radius + 0.45) * deckScale
        const bH = Math.max(7.1, island.radius * 1.15)
        island.barrierMesh.scale.set(bRad, bH, bRad)
        if (this.inlaysMesh) {
          this.updateIslandInlayMatrices(island, deckScale)
          inlaysDirty = true
        }
        if (this.islandPools) {
          const pr = island.radius * deckScale * 1.42
          poolDummy.position.set(island.root.position.x, 0.015, island.root.position.z)
          poolDummy.rotation.set(-Math.PI / 2, 0, 0)
          poolDummy.scale.set(pr, pr, 1)
          poolDummy.updateMatrix()
          this.islandPools.setMatrixAt(island.poolIndex, poolDummy.matrix)
          poolDirty = true
        }
      }

      if (!this.reducedMotion) {
        island.beaconGroup.position.y = 4.55 + Math.sin(elapsed * 1.4 + island.beaconPhase) * 0.085
      }

      const bu = island.barrierMesh?.material?.uniforms
      if (bu) {
        bu.uUrgency.value += (island.targetUrgency - bu.uUrgency.value) * fxK
        bu.uGain.value += (island.targetBarrierGain - bu.uGain.value) * fxK
        island.barrierMesh.visible = !(bu.uGain.value < 0.005 && island.targetBarrierGain === 0)
      }
    }
    if (poolDirty && this.islandPools) {
      this.islandPools.instanceMatrix.needsUpdate = true
    }
    if (inlaysDirty && this.inlaysMesh) {
      this.inlaysMesh.instanceMatrix.needsUpdate = true
    }

    for (const ab of this.animatedBots) {
      const active = ab.isActive()
      if (ab.isCommander) {
        ab.holder.position.y = active && !this.reducedMotion
          ? ab.baseY + 0.08 + Math.sin(elapsed * 1.8 + ab.phase) * 0.04
          : ab.baseY
      } else {
        ab.holder.position.y = active && !this.reducedMotion
          ? ab.baseY + Math.sin(elapsed * 2.4 + ab.phase) * 0.09
          : ab.baseY
      }
    }

    for (const orb of this.animatedOrbitals) {
      if (!this.reducedMotion) {
        orb.node.rotation.y += dt * 0.4
        orb.node.position.y = orb.baseY + Math.sin(elapsed * 1.2 + orb.phase) * 0.35
      }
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
      const camK = 1 - Math.exp(-7.5 * dt)
      this.camera.position.lerp(this.flyTarget.pos, camK)
      this.controls.target.lerp(this.flyTarget.target, camK)
      if (
        this.camera.position.distanceTo(this.flyTarget.pos) < 0.04 &&
        this.controls.target.distanceTo(this.flyTarget.target) < 0.04
      ) {
        this.camera.position.copy(this.flyTarget.pos)
        this.controls.target.copy(this.flyTarget.target)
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
    this._resizeObserver?.disconnect?.()
    window.removeEventListener('resize', this._onResize)
    if (this.controls && this._onControlsStart) {
      this.controls.removeEventListener('start', this._onControlsStart)
    }
    this.canvas.removeEventListener('pointermove', this._onPointerMove)
    this.canvas.removeEventListener('click', this._onClick)
    this.canvas.removeEventListener('dblclick', this._onDblClick)
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored)
    this.timer?.dispose?.()

    const disposedSet = new Set()
    this.clearDynamicScene()
    if (this.scene) disposeObject3D(this.scene, this.collectProtectedCacheAssets(), disposedSet)
    this.sceneScope.dispose(disposedSet)
    for (const root of this.modelCache.values()) {
      disposeObject3D(root, null, disposedSet)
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
