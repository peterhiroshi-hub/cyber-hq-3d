# Cyber HQ 3D v0.3.0 Design Blueprint

**Code name:** GeoFront Ascension  
**Target:** Cyber HQ 3D - Mecha Command OS  
**Baseline:** v0.2.0  
**Primary surfaces:** 1920x1080 wallboard and 544x1020 Orca sidebar  
**Rendering:** Bundled Three.js r187, WebGL2, Sculta-3D 0.4.6

## Part 1 - Visual criticism and design vision

### 1.1 Screenshot audit

| Surface | Observed problem | v0.3.0 correction |
|---|---|---|
| 1080p Theater | All 27 machines share one continuous circular formation. Individual pads visually overpower squad boundaries. | Separate armored islands with recognizable silhouettes and visible negative space between squads. |
| 1080p Theater | Central wireframe competes with the core, orbital tethers and mission labels. | Reactive hexagonal energy envelope with restrained opacity and directional illumination. |
| 1080p Theater | Large unused upper area and partially clipped foreground carrier. | Dynamically frame the complete fleet using the actual stage dimensions. |
| 544px sidebar | Mission titles and host telemetry overlap the machines and each other. Squad identification disappears. | Persistent squad headers, compact status indicators and contextual details on demand. |
| 544px sidebar | Opening Inspector leaves approximately half the workspace for the scene. | Dedicated compact composition with measured HUD and camera exclusions. |
| Fleet & Ops | Repetitive bot cards consume the first screen. Several squads require scrolling to discover. | One operational card per squad with nested member chips and direct commands. |
| Fleet & Ops | Creative roles appear inside Command Wing. | Explicit group membership followed by deterministic semantic classification. |

### 1.2 Root causes in the source

`assets/app/scene3d.mjs`

- `rebuildDynamicRings()` calculates `botRadius` from the entire bot population.
- Around line 1005, every bot receives an equally spaced global angle.
- The existing `RingGeometry` sectors decorate the formation without changing its physical organization.
- `projectLabels()` hides unselected squad tags below **620px**.
- The existing 780px threshold governs other compact behavior, including drawer layout and camera exclusions.
- The collision solver allows overlapping priority labels through `alwaysShow`, selection and hover exceptions.
- `refreshConduitSpotlight()` scales complete tubes around their origin, potentially moving their endpoints away from the connected entities.

`src/orca-kernel.ts`

- `deriveInitialSquads()` has separate initial and persisted-layout paths.
- Singleton prefixes enter `commandBots`.
- Existing layouts place newly discovered bots in Command Wing or the first available squad.
- Group prefix matching can claim bots before another group's explicit membership is evaluated.
- `applySquadMutation()` currently transfers disbanded members into the first squad.

`assets/app/drawer.mjs`

- `renderFleetView()` groups bots logically, then gives each bot a full-size card.
- `renderBotsTeams()` already provides assignment, color, model, broadcast and management actions. Reuse those flows.

### 1.3 Visual language - Cyber GeoFront

The viewer should recognize the following hierarchy within one second.

1. **MAGI Core** establishes the central command position.
2. **Squad Islands** identify the operational groups.
3. **Commander Podiums** identify leadership.
4. **Energy fields and conduits** communicate urgency and activity.
5. **Individual machines** become the focal point during inspection.

The intended scene resembles an underground orbital command facility. Heavy graphite architecture supports luminous tactical instrumentation. Translucent effects remain secondary to the physical models.

#### Visual tokens

| Element | Value |
|---|---|
| Deep-space background | `#030812` |
| Architectural shadow | `#081221` |
| Deck armor | `#14243A` |
| Machined edge | `#344D68` |
| Primary text | `#EDF6FF` |
| Secondary text | `#A0B7CD` |
| Command cyan | `#00E5FF` |
| Working mint | `#38F2B0` |
| Need Me amber | `#FFB52E` |
| Blocked crimson | `#FF365F` |
| Commander gold | `#FFD579` |

Squad colors remain user-configurable through `resolveSquadHex()`. Operational urgency receives a separate visual channel.

A blocked violet squad retains its violet deck perimeter and gains a crimson barrier, warning badge and illuminated conduit.

### 1.4 Lighting direction

Keep `RoomEnvironment`, `PMREMGenerator`, ACES filmic tone mapping and the existing doctrine system.

Use these initial hybrid values.

```js
const HYBRID_LIGHTING = {
  bg: 0x030812,
  fog: 0x06101c,
  ambientIntensity: 0.42,
  envIntensity: 1.12,
  keyIntensity: 3.1,
  fillIntensity: 0.74,
  rimAIntensity: 38,
  rimBIntensity: 28,
  exposure: 1.12
}
```

- Move the key light to `(18, 38, 24)`.
- Move the cool fill to `(-24, 16, -22)`.
- Retain two fleet-wide rim lights.
- Reduce hemisphere intensity to `0.62`.
- Set hybrid fog density to `0.0065`.
- Use emissive meshes and shaders for local illumination.
- Avoid adding one real point light or shadow map per squad.

Preserve the three doctrines.

| Doctrine | Architectural treatment |
|---|---|
| Hybrid | Graphite armor, cyan instrumentation, gold leadership details |
| Gundam | Cooler ceramic panels, stronger white key light, blue instrumentation |
| EVA | Obsidian architectural mass, amber floor geometry, lime telemetry |

Urgency colors remain consistent across all doctrines.

---

## Part 2 - Physical Squad Hangar Islands

### 2.1 Replace the continuous ring

Modify `Scene3D.rebuildDynamicRings()`.

Retain host carriers, worker pods, knowledge orbitals and existing GLB template machinery. Replace the current squad arc and globally spaced mecha sections.

The scene uses meters, Three.js Y-up coordinates and radians.

Each island receives an independent local coordinate system.

- Local `+Z` points outward from MAGI.
- Local `-Z` points toward MAGI.
- Local `X` follows the tangent.
- Local `Y` represents elevation.

```text
MAGI CORE
    |
    |     Rear service edge
    |    /-----------------\
    |   /  M1   M2   M3     \
    |  |     M4    M5        |
    |  |       BEACON        |
    |   \     LEADER        /
    |    \_________________/
    |
    +---- Outward inspection direction
```

### 2.2 Exact member-slot algorithm

Build a compact crescent arrangement using approximately square rows, with the commander elevated in the front.

The following functions are directly usable in `scene3d.mjs`.

```js
function island(n) {
  const m = n - 1
  const cols = Math.min(m, Math.ceil(Math.sqrt(1.6 * m)))
  const rows = m ? Math.ceil(m / cols) : 0
  const z0 = 1.62 * rows

  // The first slot belongs to the commander.
  const slots = [[0, z0]]

  for (let r = 0; r < rows; r++) {
    const k = Math.min(cols, m - r * cols)

    for (let j = 0; j < k; j++) {
      const u = j - (k - 1) / 2
      const curve = 0.30 * (2 * u / Math.max(1, k - 1)) ** 2

      slots.push([
        3.16 * u,
        z0 - 3.24 * (r + 1) - curve
      ])
    }
  }

  const a = Math.max(
    ...slots.map(([x, z]) => Math.hypot(x, z))
  )

  const d = Math.max(
    2.65,
    (a + 1.75) / Math.cos(Math.PI / 8)
  )

  return {
    slots,
    d,
    b: d + 0.75
  }
}
```

Call `island()` only for nonempty squads.

`d` is the octagonal deck circumradius. `b` includes the outer safety clearance.

The octagon's apothem is `d * cos(pi / 8)`. Consequently, every slot has at least `1.75m` of radial deck clearance.

#### Machine sizing

| Property | Member | Commander |
|---|---:|---:|
| Nominal model scale | 1.04 | 1.18 |
| Maximum horizontal bounding radius | 1.40m | 1.48m |
| Maximum model height | 2.65m | 3.05m |
| Pad radius | 1.38m | 1.51m |
| Pad elevation above deck | 0.12m | 0.64m |

Measure each template once using `THREE.Box3`.

```js
function computeFitScale(root, desired, radius, maxHeight) {
  const box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())

  const horizontal = Math.hypot(size.x, size.z) * 0.5

  return Math.min(
    desired,
    radius / Math.max(horizontal, 0.001),
    maxHeight / Math.max(size.y, 0.001)
  )
}
```

Center the clone's horizontal bounding box on its slot and align its minimum Y to the podium surface.

Calculate fitting against the unscaled template. Apply the selected scale and centering to a wrapper group, preserving the cached template's original transform.

This also handles unusually broad support machines and custom Sculta models.

### 2.3 Exact angular partitioning

Fit independently sized islands around a shared command radius.

Each island requires angular width:

```text
requiredAngle[i] = 2 * asin(b[i] / R)
```

The explicit inter-squad gap is:

```text
gap = min(7.5 degrees, 90 degrees / squadCount)
```

Increase `R` until every island and gap fits within one revolution.

```js
function pack(counts) {
  const all = counts.map(island)
  const N = all.length
  const tau = 2 * Math.PI

  if (!N) return { all, R: 14, H: 26 }

  const gap = Math.min(Math.PI / 24, Math.PI / (2 * N))
  const B = Math.max(...all.map(i => i.b))

  let R = Math.max(14, 8 + B)

  const used = () => all.reduce(
    (sum, i) => sum + 2 * Math.asin(i.b / R) + gap,
    0
  )

  while (used() > tau) R *= 1.03

  const slack = (tau - used()) / N
  const widths = all.map(
    i => 2 * Math.asin(i.b / R) + slack
  )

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
```

The first squad is centered on the foreground meridian. Command Wing receives that position when present.

```js
const visibleSquads = snap.squads.filter(
  sq => sq.botIds.length > 0
)

const layout = pack(
  visibleSquads.map(sq => sq.botIds.length)
)

visibleSquads.forEach((sq, index) => {
  const { theta, d, slots } = layout.all[index]

  const root = new THREE.Group()
  root.name = `island:${sq.id}`

  root.position.set(
    Math.sin(theta) * layout.R,
    0,
    Math.cos(theta) * layout.R
  )

  root.rotation.y = theta
  this.hangarGroup.add(root)
})
```

For the synthetic 27-member distribution `[2,4,6,3,5,7]`, this produces:

| Metric | Result |
|---|---:|
| Island center radius | 15.785m |
| Host carrier radius | 31.570m |
| Smallest deck radius | 3.648m |
| Largest deck radius | 7.035m |
| Minimum slot separation | 3.160m |

The algorithm was exercised in memory across 4,000 synthetic layouts covering 1-40 squads with varying membership. The smallest measured member-slot separation was `3.16m`. The smallest clearance between inflated island bounds was approximately `2.55m` across those cases.

#### Ordering stability

- Preserve persisted squad order.
- Keep Command Wing first when present.
- Append new squads in deterministic ID order.
- Within each island, place `leaderBotId` first.
- Preserve existing `botIds` order for remaining members.
- Never reorder positions based on transient working, idle or attention state.

### 2.4 Scene graph

```text
Scene
+-- coreGroup
|   +-- coreAnchor
|   +-- psychoRing
|   +-- magiBarrier
+-- hangarGroup
|   +-- island:<squadId>
|       +-- deckGroup
|       |   +-- lowerArmor
|       |   +-- upperDeck
|       |   +-- perimeterRim
|       |   +-- cornerInlays
|       +-- commanderGroup
|       |   +-- podium
|       |   +-- goldRing
|       |   +-- leaderHolder
|       +-- memberGroup
|       |   +-- bay:<botId>
|       +-- beaconGroup
|       |   +-- squadBeaconGlb
|       |   +-- crestHalo
|       +-- fxGroup
|           +-- barrier
|           +-- spotlight
+-- hostsGroup
+-- conduitsGroup
+-- orbitGroup
+-- floorGroup
    +-- tacticalFloor
    +-- islandPools
```

Add the following fields to `Scene3D.constructor()`.

```js
this.squadIslands = new Map()
this.collapsedSquads = new Set()
this.focusedSquadId = null
this.squadFx = new Map()
this.islandLayout = null
this.hostAnchorMap = new Map()
this.fxTime = { value: 0 }
this.fxResources = new Set()
this.layoutDirty = true
```

Each island record contains:

```js
{
  id,
  root,
  deckGroup,
  memberGroup,
  commanderGroup,
  beaconGroup,
  fxGroup,
  leaderHolder,
  headerAnchor,
  conduitAnchor,
  pick,
  radius,
  theta,
  slots,
  members,
  urgency,
  collapsed,
  transition
}
```

Store `Object3D` anchors for labels and conduits. Obtain their coordinates through `getWorldPosition()` after transforms are updated.

Static local positions cannot safely substitute for world positions after introducing nested island groups.

### 2.5 Armored deck construction

Use shared PBR materials wherever possible.

| Layer | Geometry | Height | Center Y |
|---|---|---:|---:|
| Lower armored hull | `CylinderGeometry(0.94d,d,0.34,8)` | 0.34 | 0.17 |
| Upper deck | `CylinderGeometry(d,0.94d,0.18,8)` | 0.18 | 0.43 |
| Perimeter band | `RingGeometry(0.956d,0.995d,8)` | - | 0.535 |
| Inner panel seam | `RingGeometry(0.87d,0.88d,8)` | - | 0.538 |
| Commander podium | `CylinderGeometry(1.40,1.51,0.64,8)` | 0.64 | 0.84 |
| Member socket | `CylinderGeometry(1.30,1.38,0.12,6)` | 0.12 | 0.58 |

Align cylinder and ring vertices consistently. Three.js cylinders and rings use different angular origins. Give both the appropriate Y or Z rotation so their octagonal edges coincide.

```js
function createDeck(radius, colorHex) {
  const group = new THREE.Group()

  const armor = new THREE.MeshStandardMaterial({
    color: 0x101d30,
    metalness: 0.78,
    roughness: 0.36
  })

  const top = new THREE.MeshStandardMaterial({
    color: 0x1a2b40,
    metalness: 0.62,
    roughness: 0.41
  })

  const lower = new THREE.Mesh(
    new THREE.CylinderGeometry(
      radius * 0.94, radius, 0.34, 8
    ),
    armor
  )

  lower.position.y = 0.17

  const upper = new THREE.Mesh(
    new THREE.CylinderGeometry(
      radius, radius * 0.94, 0.18, 8
    ),
    top
  )

  upper.position.y = 0.43
  upper.receiveShadow = true

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(
      radius * 0.956, radius * 0.995, 8
    ),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  )

  rim.rotation.x = -Math.PI / 2
  rim.position.y = 0.535

  group.add(lower, upper, rim)
  return group
}
```

Use `EdgesGeometry` only for the upper structural silhouette, with an opacity of `0.17`.

Reserve bright CAD crease overlays for the existing Edges toggle.

Place eight short illuminated inserts near the perimeter vertices. Use one `InstancedMesh` for these details across the fleet.

### 2.6 Commander Podium

The commander is the island's inspection target.

- Position the podium at slot `0`.
- Add a gold octagonal perimeter.
- Add three narrow luminous bars on the podium's forward edge.
- Keep the machine grounded when idle.
- Lift an active commander by `0.08m` with a slow `1.8 rad/s` oscillation.
- Show the commander badge in all corresponding 2D cards.

The leader remains identifiable without requiring a floating name tag.

### 2.7 Floating squad beacon

Load the new blueprint through the existing GLB pipeline.

```js
this.attachGlbModel(beaconHolder, {
  blueprintId: 'squad-beacon',
  colorHex: sq.colorHex,
  scale: 0.78,
  y: 0
})
```

Place the beacon above the island center.

```js
beaconHolder.position.set(0, 4.55, -0.35)
```

Use a slow vertical motion.

```js
beaconHolder.position.y =
  4.55 + Math.sin(elapsed * 1.4 + phase) * 0.085
```

Add one narrow horizontal halo with a `0.82m` radius. Keep the halo on the same color channel as the squad.

The GLB remains a connected physical assembly. Floating occurs at runtime through its parent transform.

### 2.8 Fold and expand behavior

Expose these public methods.

```js
setSquadCollapsed(squadId, collapsed)
toggleSquad(squadId)
foldIdleSquads()
expandAllSquads()
focusSquad(squadId)
```

#### Expanded Island mode

- Complete armored deck.
- Individual member bays.
- Raised commander.
- Floating beacon.
- Squad header.
- Active conduits and urgency effects.

#### Collapsed Flagship Crest mode

- Retain the island's world-space center and allocated sector.
- Reduce the deck circumradius to `2.65m`.
- Hide member bays and individual member labels.
- Move the commander to the island center.
- Raise beacon scale from `0.78` to `1.05`.
- Retain squad header, working count and attention badges.
- Keep active squad-to-host conduits connected.
- Use a compact barrier matching the reduced radius.

The rest of the fleet remains spatially stable during a fold.

#### Transition rules

```js
const FOLD_DURATION = 0.32

function easeInOutCubic(t) {
  return t < 0.5
    ? 4 * t * t * t
    : 1 - Math.pow(-2 * t + 2, 3) / 2
}
```

Interpolate the deck's horizontal scale, commander position, member-group scale and beacon position independently.

Avoid animating a shared cached GLB material's opacity.

Remove folded member roots from the raycast list. When folding finishes, set `memberGroup.visible = false`.

On expansion, restore visibility before animation and restore picking after the member group becomes legible.

```js
foldIdleSquads() {
  for (const sq of this.latestSnap?.squads || []) {
    const island = this.squadIslands.get(sq.id)
    if (!island) continue

    const idle =
      sq.workingCount === 0 &&
      sq.needsYouCount === 0 &&
      island.urgency === 0

    if (idle && sq.id !== this.focusedSquadId) {
      this.setSquadCollapsed(sq.id, true)
    }
  }
}

expandAllSquads() {
  for (const id of [...this.collapsedSquads]) {
    this.setSquadCollapsed(id, false)
  }
}
```

Use derived counts when older snapshots omit enrichment fields.

Maintain manual folds during telemetry refreshes. Automatically reopen an idle-auto-folded island when it gains a working member or an unresolved decision.

Track manual and automatic fold reasons separately.

Persist layout preferences locally under:

```text
hq3d.ui.v030.collapsedSquads
```

Use a guarded `localStorage` read/write with an in-memory fallback.

### 2.9 Camera framing

Replace the fixed-distance behavior for squad selection in `focusSelected()`.

Use the existing `PerspectiveCamera(46, ...)`, OrbitControls and `flyTarget`.

For a bounding sphere of radius `r`:

```text
vfov = camera.fov * pi / 180
hfov = 2 * atan(tan(vfov / 2) * usableAspect)
distance = 1.14 * r / sin(min(vfov, hfov) / 2)
```

Account for HUD exclusions by reducing the effective vertical and horizontal field of view.

```js
function fitDistance(camera, radius, usableW, usableH, w, h) {
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2)

  const fitV = Math.atan(
    Math.tan(halfV) * usableH / h
  )

  const fitH = Math.atan(
    Math.tan(halfV) * camera.aspect * usableW / w
  )

  return 1.14 * radius / Math.sin(Math.min(fitV, fitH))
}
```

```js
focusSquad(id) {
  const island = this.squadIslands.get(id)
  if (!island || !this.camera) return false

  this.tourActive = false
  this.focusedSquadId = id

  this.setSquadCollapsed(id, false)

  const target = island.root.getWorldPosition(
    new THREE.Vector3()
  )

  target.y += 2.5

  const radius = Math.hypot(island.radius, 3.6)
  const w = this.canvas.clientWidth
  const h = this.canvas.clientHeight

  const distance = fitDistance(
    this.camera,
    radius,
    Math.max(120, w - 48),
    Math.max(120, h - (w <= 780 ? 164 : 108)),
    w,
    h
  )

  const direction = new THREE.Vector3(
    Math.sin(island.theta),
    0.78,
    Math.cos(island.theta)
  ).normalize()

  this.controls.maxDistance = Math.max(
    this.controls.maxDistance,
    distance * 1.25
  )

  this.flyTarget = {
    target,
    pos: target.clone().addScaledVector(direction, distance)
  }

  return true
}
```

In `animate()`, replace frame-dependent interpolation with:

```js
const k = 1 - Math.exp(-7.5 * dt)

this.camera.position.lerp(this.flyTarget.pos, k)
this.controls.target.lerp(this.flyTarget.target, k)
```

Finish when both position and target errors are below `0.04m`.

Cancel flight on direct OrbitControls input.

For overview framing:

- Use all carrier and island bounding spheres.
- Include worker pods and knowledge stations.
- Start with elevation `39 degrees` on desktop and `53 degrees` in compact mode.
- Fit projected bounds into the measured usable stage rectangle.
- Use `camera.setViewOffset()` when asymmetric overlays move the desired optical center.
- Recalculate camera far plane and `controls.maxDistance` for large fleets.
- Clear any obsolete view offset when entering a symmetrical composition.

Use `ResizeObserver` on `.stage-wrap` so the camera tracks Inspector transitions and view changes.

### 2.10 Smart label hierarchy

Replace the current `compactWidth` suppression and permissive overlap exceptions in `projectLabels()`.

#### Required hierarchy

| Label | Desktop overview | Compact overview | Squad focus |
|---|---|---|---|
| Squad header | Always | Always | Always |
| Selected bot | Yes | Yes | Yes |
| Hovered bot | Yes | Yes | Yes |
| Working bot | Short name if space | Status indicator | Short name |
| Idle bot | Hover only | Hover only | Short name if space |
| Host telemetry | Compact summary | Hover or selection | Contextual |
| Knowledge label | If space | Orbit view or selection | Contextual |
| Mission title | Inspector or HUD | Inspector or HUD | Inspector or HUD |

A standard squad label displays:

```text
[crest] ALPHA SQUAD · 2/5   !1
```

The middle dot may be written in JavaScript as `\u00B7`.

Always construct squad header entries with:

```js
{
  kind: 'squad-header',
  cls: 'squad-tag',
  priority: 200,
  alwaysShow: true,
  showOnHoverOnly: false
}
```

#### Placement algorithm

1. Measure the actual stage rectangle.
2. Reserve rectangles occupied by Live Ops, camera controls, hover pill and compact header rail.
3. Project header anchors.
4. Use actual measured text widths from a cached canvas text context or DOM measurements.
5. Try header offsets in this order.

```js
const HEADER_OFFSETS = [
  [0, -12],
  [0, -38],
  [-32, -24],
  [32, -24],
  [0, 16],
  [-64, -38],
  [64, -38]
]
```

6. Reject any candidate crossing a reserved rectangle or an accepted label, including a `6px` safety margin.
7. Move unresolved squad headers into a fixed squad rail.
8. Place selected, hovered and contextual bot labels using the remaining space.
9. Send any unresolved selected-bot information to the hover pill or Inspector.

Never force a label through the collision solver.

#### 544px solution

Use a two-column squad rail with three rows for the expected six-squad fleet.

Place it directly below the collapsed Live Ops header.

```text
+------------------------------------------------+
| LIVE OPS & QUICK ACTIONS                  [+]  |
+-----------------------+------------------------+
| COMMAND          1/2  | ALPHA             1/4  |
| BETA             1/6  | GAMMA             1/3  |
| DELTA            0/5  | VIDEO             1/7  |
+-----------------------+------------------------+
|                                                |
|              3D ISLAND THEATER                 |
|                                                |
+------------------------------------------------+
| Fold Idle | Expand All | Camera controls       |
+------------------------------------------------+
```

All six headers remain readable when the Inspector is open.

For larger fleets, use a bounded, independently scrollable rail with a visible squad count. Every squad must remain discoverable and keyboard accessible. Unlimited simultaneous labels cannot fit a finite viewport.

When compact Live Ops expands, place the squad rail inside its scrollable command surface and remove duplicate floating headers.

---

## Part 3 - GLSL shaders and visual effects

### 3.1 Rendering contract

Use Three.js `ShaderMaterial` with its default GLSL compatibility injection.

The following shared vertex shader is used by all three fragment shaders. The floor additionally supports an instanced pool pass.

The shader pairs were compiled and linked successfully in an ANGLE SwiftShader OpenGL ES 3 context using the bundled r187 tone-mapping and color-space chunks.

Use the existing offline Three.js import. No additional vendor dependency is required.

```js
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
```

Only the floor pools use instancing in this shader implementation. The cones and barriers use individual meshes with correct normal matrices.

```js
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
```

Initialize all shader uniforms before first render.

Use one shared time uniform.

```js
this.fxTime = { value: 0 }
```

Update it inside `animate()`.

```js
if (!this.reducedMotion) {
  this.fxTime.value += dt
}
```

### 3.2 Shader 1 - Animated hexagonal AT-Field

Replace the existing `IcosahedronGeometry` and wireframe `MeshBasicMaterial` in `buildCoreStation()`.

The barrier uses stereographic hemisphere coordinates to generate a continuous hexagonal lattice. Fresnel illumination strengthens the silhouette. A traveling wave energizes the grid.

```js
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
```

#### Geometry and material

```js
function createBarrier(radius, height, time) {
  const geometry = new THREE.SphereGeometry(
    1, 40, 20,
    0, Math.PI * 2,
    0, Math.PI / 2
  )

  const material = makeFxMaterial(
    AT_FIELD_FRAGMENT,
    {
      uTime: time,
      uUrgency: { value: 0 },
      uGain: { value: 0.42 }
    }
  )

  const mesh = new THREE.Mesh(geometry, material)

  mesh.scale.set(radius, height, radius)
  mesh.position.y = 0.54
  mesh.renderOrder = 30
  mesh.raycast = () => {}

  return mesh
}
```

Use `radius=7.4`, `height=10.2` for MAGI.

For squad islands:

```js
const radius = island.radius + 0.45
const height = Math.max(7.1, island.radius * 1.15)
```

#### Urgency mapping

| State | `uUrgency` | `uGain` |
|---|---:|---:|
| MAGI normal | 0 | 0.35 |
| Normal squad | 0 | 0 |
| Focused squad | 0 | 0.45 |
| Need Me | 1 | 0.78 |
| Blocked | 2 | 1.00 |

Determine blocked status using explicitly associated worker or Rex telemetry.

```js
function squadUrgency(sq, snap) {
  const ids = new Set(sq.botIds)

  const names = new Set(
    snap.bots
      .filter(b => ids.has(b.id))
      .map(b => b.name)
  )

  const workers = snap.workers.filter(
    w => w.bot && names.has(w.bot)
  )

  const workerIds = new Set(workers.map(w => w.id))

  const blockedWorker = workers.some(
    w => w.state === 'permission' ||
         w.rexOscState === 'blocked'
  )

  const blockedRex = snap.hosts.some(h =>
    (h.rex?.blocks || []).some(block =>
      block.oscState === 'blocked' &&
      (
        names.has(block.matchedBotName) ||
        workerIds.has(block.matchedWorkerId)
      )
    )
  )

  if (blockedWorker || blockedRex) return 2

  const need = sq.needsYouCount ??
    snap.bots
      .filter(b => ids.has(b.id))
      .reduce((sum, b) => sum + b.needsYouCount, 0)

  return need > 0 ? 1 : 0
}
```

An unattributed Rex block should affect the core and corresponding host. It must not mark every squad using that host as blocked.

Smooth changes using:

```js
const k = 1 - Math.exp(-5 * dt)

uniforms.uUrgency.value +=
  (targetUrgency - uniforms.uUrgency.value) * k

uniforms.uGain.value +=
  (targetGain - uniforms.uGain.value) * k
```

Disable rendering when gain falls below `0.005` and the target gain is zero.

Remove legacy references to `this.atFieldMat.color`, `opacity` and the old wireframe animation from `applyDoctrine()`, `updateSnapshot()` and `animate()`.

### 3.3 Shader 2 - Tactical GeoFront floor

Replace `buildGeoFrontFloor()`.

The existing shader contains reversed-edge `smoothstep()` calls. GLSL leaves results undefined when the lower edge is greater than or equal to the upper edge.

The replacement uses ordered edges, derivative-aware lines, radial instrumentation, a directional sweep and an instanced ambient-pool pass.

```js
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
```

#### Main floor

```js
this.gridUniforms = {
  uTime: this.fxTime,
  uColorA: { value: new THREE.Color(0x00e5ff) },
  uColorB: { value: new THREE.Color(0x356da0) },
  uBotRadius: { value: 14 },
  uHostRadius: { value: 26 },
  uPool: { value: 0 },
  uGain: { value: 0.86 }
}

const floorMaterial = makeFxMaterial(
  FLOOR_FRAGMENT,
  this.gridUniforms
)

this.floor = new THREE.Mesh(
  new THREE.CircleGeometry(70, 96),
  floorMaterial
)

this.floor.rotation.x = -Math.PI / 2
this.floor.position.y = -0.03
this.floor.renderOrder = 1
this.floor.raycast = () => {}

this.scene.add(this.floor)
```

For large fleets, recreate the floor geometry when the required radius exceeds its current size.

```js
const neededFloorRadius = Math.max(
  70,
  Math.ceil(layout.H + 12)
)
```

Avoid scaling the main floor mesh because this shader derives meter-scale distances from its local geometry.

#### Under-island energy pools

Use one instanced mesh for the whole fleet.

```js
function createIslandPools(islands, gridUniforms) {
  if (!islands.length) return null

  const material = makeFxMaterial(
    FLOOR_FRAGMENT,
    {
      ...gridUniforms,
      uPool: { value: 1 },
      uGain: { value: 0.78 }
    }
  )

  const pools = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 32),
    material,
    islands.length
  )

  const dummy = new THREE.Object3D()

  islands.forEach((island, i) => {
    const r = island.radius * 1.42

    dummy.position.set(
      island.root.position.x,
      0.015,
      island.root.position.z
    )

    dummy.rotation.set(-Math.PI / 2, 0, 0)
    dummy.scale.set(r, r, 1)
    dummy.updateMatrix()

    pools.setMatrixAt(i, dummy.matrix)
  })

  pools.instanceMatrix.needsUpdate = true
  pools.computeBoundingSphere()
  pools.raycast = () => {}
  pools.renderOrder = 2

  return pools
}
```

The ambient pool extends beyond the deck perimeter, giving the architecture an illuminated underside.

Update affected instance matrices during fold transitions.

### 3.4 Shader 3 - Squad spotlights and conduit pulses

Use a single shader program for spotlight cones and directional plasma conduits.

The spotlight approximates volumetric scattering using a transparent geometric shell. It requires no ray marching, depth texture or post-processing pipeline.

```js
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
```

#### Spotlight cone

```js
function createSpotlight(radius, colorHex, time) {
  const height = 5.8

  const geometry = new THREE.CylinderGeometry(
    0.22,
    radius * 0.72,
    height,
    24,
    1,
    true
  )

  const material = makeFxMaterial(
    FLUX_FRAGMENT,
    {
      uTime: time,
      uColor: { value: new THREE.Color(colorHex) },
      uGain: { value: 0.56 },
      uTube: { value: 0 },
      uLength: { value: 1 },
      uPhase: { value: 0 }
    }
  )

  const mesh = new THREE.Mesh(geometry, material)

  mesh.position.y = 0.56 + height / 2
  mesh.renderOrder = 20
  mesh.raycast = () => {}

  return mesh
}
```

Show a spotlight for:

- The focused squad.
- A selected squad.
- A squad undergoing a new attention transition.

Cap ordinary simultaneous spotlights at three on desktop and one in compact mode. Preserve urgency barriers and badges independently.

#### Direct squad-to-host conduits

Replace the current per-worker `botPosMap -> workerPosMap` visual path with aggregated live links.

Build one link per distinct `(squadId, hostId)`.

Use active worker states `working` and `permission`. Include explicitly matched blocked Rex activity.

For a working member without an active worker, use its `primaryHost` only when that host exists in the snapshot. Treat it as inferred activity with reduced opacity.

Keep per-worker attribution in the conduit record.

```js
{
  squadId,
  hostId,
  botIds: new Set(),
  workerIds: new Set(),
  urgency,
  inferred,
  mesh,
  baseGain
}
```

Collect host anchors as carriers are constructed.

```js
const hostAnchor = new THREE.Vector3(hx, 2.6, hz)

this.hostAnchorMap.set(host.id, hostAnchor)
```

Create the conduit geometry.

```js
function createConduit(from, to, colorHex, time, phase) {
  const span = from.distanceTo(to)

  const mid = from.clone().lerp(to, 0.5)
  mid.y += THREE.MathUtils.clamp(span * 0.18, 2.2, 6.5)

  const curve = new THREE.QuadraticBezierCurve3(
    from.clone(),
    mid,
    to.clone()
  )

  const geometry = new THREE.TubeGeometry(
    curve, 24, 0.067, 6, false
  )

  const material = makeFxMaterial(
    FLUX_FRAGMENT,
    {
      uTime: time,
      uColor: { value: new THREE.Color(colorHex) },
      uGain: { value: 0.78 },
      uTube: { value: 1 },
      uLength: { value: curve.getLength() },
      uPhase: { value: phase }
    }
  )

  const mesh = new THREE.Mesh(geometry, material)

  mesh.renderOrder = 25
  mesh.raycast = () => {}

  return mesh
}
```

Use a deterministic phase.

```js
function stablePhase(value) {
  let h = 2166136261

  for (let i = 0; i < value.length; i++) {
    h = Math.imul(h ^ value.charCodeAt(i), 16777619)
  }

  return (h >>> 0) / 4294967296
}
```

Set the conduit origin to the island's deck-mounted uplink, which remains stationary through folding. Avoid attaching it to the animated beacon.

Replace `refreshConduitSpotlight()` opacity and scale manipulation.

```js
refreshConduitSpotlight() {
  const pick = this.hoveredPick || this.selected

  for (const c of this.conduitEntries) {
    const related =
      pick && this.isRelatedConduit(c, pick)

    c.mesh.material.uniforms.uGain.value =
      !pick || pick.kind === 'core'
        ? c.baseGain
        : related
          ? 1.18
          : 0.10
  }
}
```

Update `isRelatedConduit()` to check the aggregated bot and worker ID sets.

Delete the moving point-sphere allocation and per-frame `conduitPulses` traversal.

#### Link budget

| Mode | Max ordinary links |
|---|---:|
| Desktop | 24 |
| Compact | 8 |
| Reduced effects | 6 |

Prioritize blocked links, selected entities, focused squads and active activity.

When the budget is exceeded, retain complete relationship data in the Inspector. Represent omitted links through host badges and counts.

### 3.5 Resource ownership and disposal

The existing `collectProtectedCacheAssets()` already protects shared GLB resources during dynamic group cleanup.

Extend this ownership model to shared shader geometry, deck materials and instance buffers.

```js
class ResourceScope {
  constructor() {
    this.resources = new Set()
  }

  own(resource) {
    if (resource?.dispose) this.resources.add(resource)
    return resource
  }

  dispose() {
    for (const resource of this.resources) {
      resource.dispose()
    }

    this.resources.clear()
  }
}
```

Use three independent scopes.

| Scope | Ownership |
|---|---|
| `sceneScope` | Floor, core effects, long-lived shared materials and geometry |
| `dynamicScope` | Current island geometry, conduits, instance buffers and dynamic effects |
| `modelCache` | GLB templates and shared CAD overlays |

Rules:

1. Register every newly allocated geometry and material with exactly one owner.
2. Register `InstancedMesh` itself for disposal as well as its owned geometry and material.
3. When disposing dynamic roots, protect resources registered in either scope or `modelCache`.
4. Detach dynamic roots before disposing their owned resources.
5. Release geometries, materials and textures once through deduplicated sets.
6. Keep theme changes uniform-driven wherever possible.
7. Evict unused template variants through a bounded cache. Never evict assets still referenced by live clones.
8. Prevent stale asynchronous GLB callbacks from attaching to removed islands.
9. Stop RAF callbacks, resize observers, retry timers and controls listeners on disposal.
10. Dispose PMREM render targets, generator, renderer and Studio preview independently.

Extend `disposeObject3D()` with a shared `disposedAssets` set so cached clones and template roots cannot double-dispose the same material or geometry.

Add a generation check to asynchronous model attachment.

```js
const generation = this.layoutGeneration

this.loadGlbTemplate(spec).then(template => {
  if (
    this.disposed ||
    generation !== this.layoutGeneration ||
    !isAttachedToScene(parent, this.scene)
  ) return

  // Attach the model through the existing clone path.
})
```

Apply this generation check to dynamic islands. Core model requests require their own persistent generation.

#### Performance targets

| Metric | Desktop target | Compact target |
|---|---:|---:|
| Added VFX draw calls | <= 40 | <= 20 |
| Additional active shader programs | <= 4 | <= 4 |
| Pixel ratio cap | 1.5 | 1.25 |
| Shadow map | 1024 | 512 or disabled |
| Maximum active cones | 3 | 1 |
| Floor passes | 2 | 2 |
| Hardware-rendered target | 60 FPS | 45-60 FPS |
| SwiftShader acceptance | Stable interaction | Stable interaction |

These are implementation targets requiring measurement.

Introduce adaptive degradation when the rolling average frame duration exceeds `40ms` for three seconds.

1. Reduce pixel ratio to `1.0`.
2. Disable spotlight cones.
3. Reduce barrier subdivisions to `24 x 12`.
4. Disable dynamic shadows.
5. Retain squad headers, state signals and interaction.

Pause Theater rendering when another workspace view is active. Continue accepting snapshots and resume with fresh transforms when Theater returns.

For lifecycle QA, warm all doctrine and effect combinations, then repeat 50 view changes, 50 theme changes and 100 fold transitions. Compare `renderer.info.memory` and `renderer.info.programs.length` against the warmed baseline. Require no sustained growth.

---

## Part 4 - Sculta-3D squad-beacon blueprint

### 4.1 Registry integration

In `src/sculta-blueprints.ts`, append the following ID.

```ts
| 'squad-beacon'
```

Retain the existing categories by registering it as a `core` architectural asset.

```ts
{
  id: 'squad-beacon',
  name: 'GeoFront Squad Command Beacon',
  category: 'core',
  description:
    'Octagonal armored plinth, illuminated flux collar, ' +
    'tapered command mast and faceted holographic crest',
  defaultAccentHex: '#00f0ff'
}
```

This automatically adds the blueprint to `SCULTA_STUDIO_PRESETS`, producing 14 fleet blueprints and 3 industrial showcase presets.

The current squad chassis dropdown already filters categories to `mecha` and `worker`. Preserve that restriction.

### 4.2 Exact Sculta-Pipe implementation

Insert this case inside `renderBlueprintScript()`.

It uses the existing `acc` and `emi` variables generated by `rgbTuple()`.

```ts
case 'squad-beacon':
  return `
base = cyl(0.72, 0.22, segs=8, z0=0)
  | bevel(top_rim, 0.032, segs=2)
  | mat("crest_basalt", color=(0.10,0.15,0.24), metallic=0.82, roughness=0.31)

band = cyl(0.56, 0.10, segs=8, z0=0.22)
  | mat("crest_flux", color=${acc}, metallic=0.24, roughness=0.18, emissive=${emi}, emissive_strength=1.8)

stem = loft([(0.32,[(-0.38,-0.22),(0.38,-0.22),(0.38,0.22),(-0.38,0.22)]),(0.56,[(-0.21,-0.13),(0.21,-0.13),(0.21,0.13),(-0.21,0.13)]),(1.04,[(-0.31,-0.17),(0.31,-0.17),(0.31,0.17),(-0.31,0.17)])])
  | bevel(sharp, 0.012, segs=2)
  | mat("crest_steel", color=(0.32,0.42,0.55), metallic=0.86, roughness=0.23)

lens = cyl(0.40, 0.12, segs=8, z0=1.04)
  | bevel(top_rim, 0.014, segs=2)
  | mat("crest_flux", color=${acc}, metallic=0.24, roughness=0.18, emissive=${emi}, emissive_strength=1.8)

crown = loft([(1.16,[(-0.12,-0.08),(0.12,-0.08),(0.12,0.08),(-0.12,0.08)]),(1.86,[(-0.54,-0.12),(0.54,-0.12),(0.54,0.12),(-0.54,0.12)]),(2.34,[(-0.035,-0.03),(0.035,-0.03),(0.035,0.03),(-0.035,0.03)])])
  | bevel(sharp, 0.008, segs=2)
  | mat("crest_prism", color=${acc}, metallic=0.32, roughness=0.14, emissive=${emi}, emissive_strength=0.85)
`.trim()
```

### 4.3 Verified topology and contacts

The script above was evaluated with the repository's bundled WASM using `ScultaKernel` and the default cyan accent.

| Measurement | Verified result |
|---|---:|
| Strict evaluation | Pass |
| Parts | 5 |
| Vertices | 372 |
| Triangles | 724 |
| Watertight | True |
| Non-manifold edges | 0 |
| Boundary edges | 0 |
| Lint findings | 0 |
| Exact flush contacts | 4 |
| GLB size | 28,980 bytes |
| Dimensions | 1.44 x 1.44 x 2.34m |

Each individual part passed the topology checks.

| Joint | Shared Z plane | Contact | Minimum distance |
|---|---:|---|---:|
| Base / band | 0.22 | FlushContact | 0 |
| Band / stem | 0.32 | FlushContact | 0 |
| Stem / lens | 1.04 | FlushContact | 0 |
| Lens / crown | 1.16 | FlushContact | 0 |

The existing `mcp-pylon` blueprint also uses coincident contact planes. Its base ends at `0.22m`, exactly where the tower begins. The tower ends at `1.56m`, exactly where the dish begins.

Use exact coincident planes for the new assembly. Do not introduce a `0.004m` intentional intersection or depend on a presumed `0.005m` tolerance.

The GLB was also parsed successfully through the repository's bundled `GLTFLoader`. Its vertical bounds are approximately `0` to `2.34m` on Three.js Y.

No additional axis correction is required.

### 4.4 Craftsmanship regression test

Update the existing blueprint count assertions and test descriptions in `src/worker.test.ts`.

```ts
assert.equal(SCULTA_BLUEPRINTS.length, 14)
assert.equal(SCULTA_STUDIO_PRESETS.length, 17)
```

Add a dedicated test.

```ts
it('squad beacon has four exact flush contacts', async () => {
  const kernel = new ScultaKernel()
  const engine = await kernel.getEngine()

  const code = renderBlueprintScript(
    'squad-beacon',
    '#00f0ff'
  )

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

    const lint = session.lint({
      includeRawBox: true
    })

    assert.equal(lint.clean, true)
    assert.equal(lint.findings.length, 0)

    const contacts = lint.contacts || []

    assert.equal(contacts.length, 4)

    for (const contact of contacts) {
      assert.equal(contact.kind, 'FlushContact')
      assert.equal(contact.min_distance, 0)
    }

    const compiled = await kernel.compileScriptToGlb(
      code,
      { strict: true }
    )

    assertValidGlb(compiled.glb)

    assert.equal(compiled.invariants.boundaryEdges, 0)
    assert.equal(compiled.diagnostics.lintClean, true)
  } finally {
    session.free()
    kernel.dispose()
  }
})
```

### 4.5 Architectural polish

Retain the existing machine topology for this release unless an individual refinement passes the complete strict gate.

Recommended render-time enhancements:

- Make commander gold trims slightly warmer.
- Increase contrast between metallic structural frames and ceramic armor.
- Keep broad white surfaces below clipping under ACES.
- Use restrained emissive intensity on small mechanical details.
- Keep architectural perimeter illumination continuous.
- Reserve full-strength CAD edges for the Studio or selected subject.
- Avoid transparent transmission materials across the fleet's ordinary machines.

For a color-reactive beacon, either request an accent-specific template through the existing cache or clone only the named `crest_flux` and `crest_prism` materials from a single neutral template.

Never mutate the cached materials directly.

---

## Part 5 - Semantic group clustering and backend enrichment

### 5.1 Protocol additions

Modify `src/protocol.ts`.

```ts
export type SquadCategory =
  | 'command'
  | 'group'
  | 'creative'
  | 'prefix'
  | 'operations'
  | 'custom'
```

Extend `TeamSquadConfig`.

```ts
export interface TeamSquadConfig {
  id: string
  name: string
  color: SquadColor
  colorHex: string
  blueprintId: BlueprintId
  overrideBlueprint?: boolean
  customModelKey?: string | null
  botIds: string[]

  groupDir?: string | null
  purpose?: string | null
  memberCount?: number

  category?: SquadCategory
  leaderBotId?: string | null
  workingCount?: number
  needsYouCount?: number

  manualBotIds?: string[]
}
```

`manualBotIds` records explicit operator assignments. Store it in the persisted squad configuration and omit it from normal panel snapshots.

Keep all new fields optional for v0.2.0 compatibility.

Do not introduce a new `BotRole` solely for visual clustering. Creative classification is orthogonal to the operational role and model-selection logic.

### 5.2 Unicode-safe creative classification

Add these helpers to `src/orca-kernel.ts`.

All role expressions below contain ASCII source characters.

```ts
const CREATIVE_UNICODE_RE =
  /\u521b\u610f|\u8fbe\u82ac\u5947|\u8c03\u8272|\u526a\u8f91|\u52a8\u6548|\u89c6\u9891|\u5f71\u89c6/u

const CREATIVE_ENGLISH_RE =
  /(?:^|[^a-z0-9])(?:creative|motion|ae|lut|video|videostudio|davinci|colorist|colourist|after[\s_-]*effects|motion[\s_-]*graphics?)(?=$|[^a-z0-9])/i

function normalizeClusterText(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase()
}

export function isCreativeRole(
  name: string,
  purpose = ''
): boolean {
  const text = normalizeClusterText(`${name} ${purpose}`)

  return CREATIVE_UNICODE_RE.test(text) ||
    CREATIVE_ENGLISH_RE.test(text)
}
```

The bounded ASCII expressions prevent `ae` and `lut` from matching arbitrary longer English words.

Use the role name as the primary signal. Use purpose as a secondary signal when the name is inconclusive.

Exclude transient task titles, active tool names, chat previews and mission descriptions from permanent classification.

#### VideoStudio detection

```ts
function isVideoStudioGroup(
  group: Pick<LocalBotRecord, 'name' | 'dirName'>
): boolean {
  const key = normalizeClusterText(
    `${group.name} ${group.dirName}`
  ).replace(/[\s_-]+/g, '')

  return key.includes('videostudio')
}
```

When multiple eligible VideoStudio groups exist, choose the one with the largest explicit membership, then break ties by stable group ID.

### 5.3 Deterministic assignment precedence

Replace both branches of `deriveInitialSquads()` with one reconciliation pipeline.

| Priority | Assignment source |
|---:|---|
| 1 | Valid explicit operator assignment |
| 2 | Explicit membership in an Orca Group |
| 3 | Coordinator role `copilot` |
| 4 | Creative/media semantic classification |
| 5 | Exact normalized group-prefix match |
| 6 | Shared prefix containing at least two remaining bots |
| 7 | Operations Reserve |

An explicitly grouped creative bot stays with its owning Orca Group. Creative bots without stronger membership enter VideoStudio when available, otherwise Creative Studio.

An explicitly grouped coordinator may remain in its owning group. Every member inside the reserved Command Wing must have the `copilot` role.

#### Canonical IDs

| Squad | ID |
|---|---|
| Command Wing | `squad-command` |
| Creative Studio | `squad-creative` |
| Operations Reserve | `squad-operations` |
| Orca Group | Existing `sq-${group.dirName}` |
| Prefix squad | Existing normalized `sq-${prefix}` |
| Operator-created squad | Existing generated ID |

Preserve the current `sq-epsilon` style identifiers for ordinary ASCII prefix groups.

For a Unicode-only prefix or collisions after ASCII normalization, append a stable hexadecimal hash to the ID. Never generate an empty `sq-` identifier.

#### Source integration

`BotNodeInfo` currently contains no purpose field. Avoid adding purpose strings to panel payloads.

When constructing bots in `src/worker.ts`, create a worker-local map.

```ts
const clusteringPurpose = new Map<string, string>()
```

Inside the bot construction callback:

```ts
clusteringPurpose.set(
  id,
  rec.cli?.purpose || rec.fs?.purpose || ''
)
```

Extend `deriveInitialSquads()` with an optional final argument.

```ts
deriveInitialSquads(
  bots: BotNodeInfo[],
  groups: LocalBotRecord[],
  existingSquads: TeamSquadConfig[] = [],
  themeMode: 'hybrid' | 'gundam' | 'eva' = 'hybrid',
  purposeByBot: ReadonlyMap<string, string> = new Map()
): TeamSquadConfig[]
```

Existing callers and tests remain compatible.

#### Assignment core

Build a normalized membership table first.

```ts
const compareId = (a: string, b: string) =>
  a < b ? -1 : a > b ? 1 : 0

const orderedBots = [...bots].sort(
  (a, b) => compareId(a.id, b.id)
)

const orderedGroups = [...groups].sort(
  (a, b) => compareId(a.dirName, b.dirName)
)

const owners = new Map<string, string>()
const validBots = new Map(
  orderedBots.map(b => [b.id, b])
)

function claim(botId: string, squadId: string) {
  if (!validBots.has(botId)) return false
  if (owners.has(botId)) return false

  const bot = validBots.get(botId)!

  if (
    squadId === 'squad-command' &&
    bot.role !== 'copilot'
  ) return false

  owners.set(botId, squadId)
  return true
}
```

Build exact alias indexes for bot ID, bot name and directory name.

For each explicit group member, match by exact ID first, then an unambiguous directory name, then an unambiguous bot name.

Resolve all explicit groups before applying any heuristic prefix matching.

If a bot is explicitly present in multiple groups, select the previously persisted valid group when possible. Otherwise choose the lexicographically first group ID.

Then classify the remaining bots.

```ts
for (const bot of orderedBots) {
  if (owners.has(bot.id)) continue

  if (bot.role === 'copilot') {
    claim(bot.id, 'squad-command')
    continue
  }

  if (
    isCreativeRole(
      bot.name,
      purposeByBot.get(bot.id) || ''
    )
  ) {
    claim(
      bot.id,
      videoStudioId || 'squad-creative'
    )
  }
}
```

Continue with exact group-prefix matches.

```ts
function groupToken(dirName: string): string {
  return normalizeClusterText(
    dirName
      .replace(/^group-/i, '')
      .replace(/-(?:xp-)?team$|-squad$/i, '')
  )
}

function firstToken(name: string): string {
  return normalizeClusterText(name)
    .split(/[\s_-]+/)[0] || ''
}
```

For group prefixes containing multiple words, compare canonical token sequences with a complete token boundary.

Avoid unrestricted `firstWord.startsWith(groupToken)` matching because short group names may absorb unrelated entities.

Collect all remaining bots into prefix buckets.

- Bucket size `>= 2` creates or reuses a prefix squad.
- A singleton joins Operations Reserve.
- A missing prefix joins Operations Reserve.
- No non-coordinator enters Command Wing through a fallback.

Preserve existing colors, names, chassis overrides and custom models when reconciling matching IDs.

Allocate unused colors from `SQUAD_COLOR_ORDER` before reusing colors.

Skip empty auto-generated groups. Preserve explicitly created empty squads so operators can assign members.

### 5.4 Persisted layout migration

Retain the current `hq3d.squads.v1` storage key.

A v0.2.0 snapshot lacks assignment provenance. Use these migration rules.

1. Preserve existing custom squads, names, colors and model settings.
2. Treat members of clearly user-created squads as manually assigned.
3. Remove every non-copilot from the reserved Command Wing and reclassify it.
4. Reconcile known group-derived squads against explicit group membership.
5. Preserve ambiguous existing non-command assignments when provenance cannot be recovered.
6. Populate `category` and `manualBotIds` for future reconciliation.
7. Persist the migrated structure once after successful normalization.
8. Compare normalized durable fields before subsequent writes.

Do not persist `workingCount`, `needsYouCount` or raw mission details.

`src/worker.ts` currently saves automatically derived squads only when the previous collection is empty. Change that logic to persist meaningful structural changes after migration and discovery.

### 5.5 CRUD behavior

Modify `applySquadMutation()` and its caller.

| Operation | Required behavior |
|---|---|
| Create | Set category to `custom` and record explicitly supplied members. |
| Assign | Remove the bot from every other squad and record its new manual membership. |
| Eject | Clear its manual assignment and route to Operations Reserve pending reassignment. |
| Disband | Reconcile former members through valid automatic routes, excluding the removed squad. |
| Rename | Preserve category, ID and assignment provenance. |
| Set color | Preserve all semantic metadata. |
| Set blueprint | Preserve existing `overrideBlueprint` behavior. |

Prevent assignment of a non-copilot into the reserved Command Wing at both the UI and worker validation layers.

Resolve bot IDs against the latest discovered bot collection before applying mutations.

For explicit ejection from an automatically discovered Orca Group, persist a small exclusion record so the next discovery pass does not immediately recreate the assignment. Clear that exclusion on the operator's next explicit assignment.

### 5.6 Leader selection and derived counts

Add a pure enrichment helper.

```ts
export function enrichSquads(
  squads: TeamSquadConfig[],
  bots: BotNodeInfo[]
): TeamSquadConfig[] {
  const byId = new Map(
    bots.map(bot => [bot.id, bot])
  )

  const compare = (a: string, b: string) =>
    a < b ? -1 : a > b ? 1 : 0

  return squads.map(sq => {
    const members = sq.botIds
      .map(id => byId.get(id))
      .filter((b): b is BotNodeInfo => Boolean(b))

    const rank = (bot: BotNodeInfo): number => {
      if (sq.id === 'squad-command') {
        return bot.role === 'copilot' ? 0 : 3
      }

      if (bot.role === 'leader') return 0
      if (bot.role === 'copilot') return 1
      return 2
    }

    const ranked = [...members].sort(
      (a, b) => rank(a) - rank(b) || compare(a.id, b.id)
    )

    const previous = members.find(
      b => b.id === sq.leaderBotId
    )

    const leader =
      previous &&
      ranked.length &&
      rank(previous) === rank(ranked[0])
        ? previous
        : ranked[0]

    return {
      ...sq,
      memberCount: members.length,
      leaderBotId: leader?.id ?? null,
      workingCount: members.filter(
        b => b.state === 'working'
      ).length,
      needsYouCount: members.reduce(
        (sum, b) => sum + Math.max(0, b.needsYouCount),
        0
      )
    }
  })
}
```

The leader assignment remains stable across telemetry changes. A newly discovered true leader supersedes a provisional member when its role has a stronger rank.

#### Correct enrichment timing

Inside `CyberHq3dRuntime.refreshSnapshot()`:

1. Discover bots and groups.
2. Reconcile structural squad membership.
3. Call `applySquadsToBots()`.
4. Reapply existing per-bot model overrides.
5. Attribute workers and normalize Needs You entries.
6. Compute final bot states and `needsYouCount`.
7. Call `enrichSquads()` immediately before snapshot construction.
8. Strip private persistence-only fields from the outgoing squads.

```ts
const publishedSquads = enrichSquads(
  this.squads,
  bots
).map(({ manualBotIds, ...sq }) => sq)

const snap: Hq3dSnapshot = {
  // Existing snapshot fields.
  squads: publishedSquads,
  // Existing remaining fields.
}
```

The current worker computes bot attention counts after initial squad assignment. Enriching during initial discovery would produce stale counts.

When associating Needs You items, prefer an explicit valid `botId` and fall back to an unambiguous bot name.

### 5.7 Payload budget

#### Existing behavior

`buildPanelPushSnapshot()` currently accepts two slim payloads below `220 * 1024` bytes.

A synthetic in-memory test confirmed:

| Serialized size | Current behavior |
|---:|---|
| 204,799 bytes | Full slim push |
| 204,800 bytes | Full slim push |
| 210,000 bytes | Full slim push |
| 225,280 bytes | Refresh notification |

The six-squad synthetic enrichment fixture added only 438 bytes for the four requested metadata fields. Actual overhead depends on squad count and ID lengths.

#### Required correction

In `src/worker.ts`:

```ts
const PANEL_PUSH_LIMIT = 200 * 1024

function fitsPanelBudget(payload: unknown): boolean {
  return Buffer.byteLength(
    JSON.stringify(payload),
    'utf8'
  ) < PANEL_PUSH_LIMIT
}
```

Replace both existing `220 * 1024` checks.

```ts
if (fitsPanelBudget(slimPass1)) {
  return slimPass1
}

if (fitsPanelBudget(slimPass2)) {
  return slimPass2
}

return {
  refreshRequired: true,
  generatedAt: snap.generatedAt,
  themeMode: snap.themeMode,
  summary: snap.summary
}
```

The corrected threshold was tested in memory with multibyte UTF-8 content. The 204,799-byte case passed. The 204,800-byte and 210,000-byte cases returned the small refresh notification.

Preserve the existing `applySnapshot()` refresh-pull mechanism and metadata cache.

Update the event type in `src/protocol.ts`.

```ts
export interface SnapshotRefreshNotice {
  refreshRequired: true
  generatedAt: number
  themeMode: ThemeDoctrine
  summary: Hq3dSnapshot['summary']
}
```

```ts
'hq3d.snapshot': Hq3dSnapshot | SnapshotRefreshNotice
```

#### Model bundle transport

The current scene requests `700 * 1024` bytes per bundle. The worker permits up to `760 * 1024` and accepts an oversized first model.

Apply a separate strict budget for v0.3.0 model delivery.

```ts
const MODEL_BUNDLE_LIMIT = 192 * 1024
```

In `preloadModelBundle()`, request the new maximum.

In the worker, clamp the requested size to that limit. Measure candidate responses using the complete serialized UTF-8 result, including keys, metadata and Base64 expansion.

```ts
const candidate = {
  ok: true,
  models: {
    ...models,
    [cacheKey]: entry
  },
  truncated: true
}

if (Buffer.byteLength(
  JSON.stringify(candidate),
  'utf8'
) >= MODEL_BUNDLE_LIMIT) {
  truncated = true
  break
}
```

All existing fleet blueprints individually fit within the proposed model budget at their default accents in the inspected build. The largest measured default Base64 model was approximately 124,364 characters.

The new beacon requires 38,640 Base64 characters.

For an individually oversized custom model, return an explicit chunk-required response. Add a bounded model-chunk request using a stable model hash, offset and length, then reassemble on the client before parsing.

Use a raw chunk size of `128 KiB`. Its Base64 representation is approximately `171 KiB`, leaving room for response metadata.

Update existing bundle tests that currently expect three or four large models in one response. Verify reassembly across multiple batches instead.

Do not put GLBs, shader source or Sculta scripts into snapshot pushes.

Retain the existing transport distinction between snapshot event pushes, explicit full snapshot requests and export operations. If the 200 KiB requirement applies to every bridge response, add equivalent chunked transport for oversized full snapshots and Studio exports before release.

---

## Part 6 - Squad-first 2D cockpit and sidebar UX

### 6.1 Shared component architecture

Create one reusable component in `assets/app/drawer.mjs`.

```js
export function renderSquadDockCard(
  squad,
  members,
  hosts,
  options = {}
) {
  // Return escaped HTML for the requested surface.
}
```

Support four surfaces.

```js
'fleet'
'inspector'
'hud'
'manage'
```

Use the same membership, leadership, attention, host and fold-state sources everywhere.

```text
SquadDock
+-- Global commands
|   +-- Fold Idle
|   +-- Expand All
+-- SquadDockCard
    +-- Header disclosure button
    |   +-- Squad crest
    |   +-- Squad name
    |   +-- Working / total
    |   +-- Need Me badge
    |   +-- Blocked badge
    +-- Commander summary
    +-- Target host chips
    +-- Member chip grid
    +-- Action grid
    |   +-- Focus 3D
    |   +-- Fold / Expand 3D
    |   +-- Broadcast to Squad
    |   +-- Assign Bot
    +-- Optional broadcast composer
    +-- Optional management controls
```

Example presentation:

```text
+-------------------------------------------------+
| [A] ALPHA SQUAD              2/5  !1        [v] |
| Commander   Unit 01                             |
| Hosts       [Carrier A] [Carrier B]             |
|                                                 |
| [* Unit 01]  [> Unit 02]  [! Unit 03]           |
| [  Unit 04]  [  Unit 05]                        |
|                                                 |
| [Focus 3D]             [Fold 3D]                |
| [Broadcast to Squad]   [+ Assign Bot]           |
+-------------------------------------------------+
```

Keep 2D disclosure state independent of 3D fold state.

```js
this.expandedDockCards = new Set()
this.broadcastDrafts = new Map()
this.pendingSquadActions = new Set()
```

### 6.2 Reusable card markup

```js
export function renderSquadDockCard(
  sq,
  members,
  hosts,
  options = {}
) {
  const {
    expanded = true,
    folded = false,
    surface = 'fleet',
    blocked = false
  } = options

  const color = /^#[0-9a-f]{6}$/i.test(sq.colorHex)
    ? sq.colorHex
    : '#00e5ff'

  const working = sq.workingCount ??
    members.filter(b => b.state === 'working').length

  const need = sq.needsYouCount ??
    members.reduce(
      (sum, b) => sum + (b.needsYouCount || 0),
      0
    )

  const leader = members.find(
    b => b.id === sq.leaderBotId
  ) || members[0]

  const hostIds = new Set(
    members.flatMap(b =>
      b.targetHosts?.length
        ? b.targetHosts
        : [b.primaryHost]
    ).filter(Boolean)
  )

  const hostLabels = hosts.filter(
    h => hostIds.has(h.id)
  )

  const sorted = [...members].sort(
    (a, b) =>
      Number(b.id === leader?.id) -
      Number(a.id === leader?.id)
  )

  const bodyId =
    `dock-${surface}-${encodeURIComponent(sq.id)}`

  const crest = Array.from(sq.name.trim())[0] || 'S'

  return `
    <article
      class="squad-dock-card"
      data-squad="${esc(sq.id)}"
      data-surface="${esc(surface)}"
      style="--squad:${color}"
    >
      <button
        class="squad-dock-header"
        data-squad-action="disclose"
        aria-expanded="${expanded}"
        aria-controls="${esc(bodyId)}"
      >
        <span class="squad-crest" aria-hidden="true">
          ${esc(crest.toUpperCase())}
        </span>

        <strong class="squad-name">
          ${esc(sq.name)}
        </strong>

        <span class="squad-count">
          ${working}/${members.length}
        </span>

        ${need
          ? `<span class="badge warn">!${need}</span>`
          : ''}

        ${blocked
          ? '<span class="badge crit">BLOCK</span>'
          : ''}

        <span aria-hidden="true">
          ${expanded ? '&#8722;' : '+'}
        </span>
      </button>

      <div
        class="squad-dock-content"
        id="${esc(bodyId)}"
        ${expanded ? '' : 'hidden'}
      >
        <div class="squad-commander">
          <span>Commander</span>
          <strong>${esc(leader?.name || 'Unassigned')}</strong>
        </div>

        <div class="squad-hosts">
          ${hostLabels.map(h => `
            <button
              class="squad-host-chip"
              data-squad-action="host"
              data-host-id="${esc(h.id)}"
            >
              ${esc(h.label)}
            </button>
          `).join('')}
        </div>

        <div class="squad-members">
          ${sorted.map(b => `
            <button
              class="squad-member"
              data-squad-action="inspect"
              data-bot-id="${esc(b.id)}"
              data-state="${esc(b.state)}"
              data-alert="${b.needsYouCount > 0}"
              data-leader="${b.id === leader?.id}"
              title="${esc(b.name)}"
              aria-label="${esc(
                `${b.name}, ${b.state}, ` +
                `${b.needsYouCount || 0} pending`
              )}"
            >
              <span class="member-signal"></span>
              <span class="member-name">${esc(b.name)}</span>
              ${b.id === leader?.id
                ? '<span class="leader-mark">&#9733;</span>'
                : ''}
            </button>
          `).join('') || '<span>No members assigned</span>'}
        </div>

        <div class="squad-actions">
          <button class="btn"
            data-squad-action="focus"
            ${members.length ? '' : 'disabled'}>
            Focus 3D
          </button>

          <button class="btn"
            data-squad-action="fold"
            ${members.length ? '' : 'disabled'}>
            ${folded ? 'Expand 3D' : 'Fold 3D'}
          </button>

          <button class="btn"
            data-squad-action="broadcast"
            ${members.length ? '' : 'disabled'}>
            Broadcast to Squad
          </button>

          <button class="btn"
            data-squad-action="assign">
            + Assign Bot
          </button>
        </div>

        <div class="squad-inline-editor"></div>
      </div>
    </article>
  `
}
```

All dynamic names and values must pass through the existing `esc()` helper. Validate custom colors before interpolating a CSS variable.

### 6.3 Fleet & Ops

Modify `CommandDrawer.renderFleetView()`.

Replace the existing `SQUADS & BOTS MATRIX` bot-card expansion with a primary squad dock.

New ordering:

1. Command summary and global actions.
2. Attention Desk.
3. Squad Dock.
4. Host Carrier Telemetry.
5. Worker activity and operations feed.
6. Existing knowledge and management subtabs.

At 1920px, use three or four squad columns depending on available width.

The expected six-squad fleet should fit within two rows of cards under normal content lengths.

Show compact member chips. Display full mission details when a member is selected or hovered.

Maintain immediate access to:

- Open in Orca.
- Inspect bot.
- Inspect host.
- Manage squad.
- Open in Sculta Studio.
- Resolve pending decisions.

The full management controls remain under `fleetSubTab === 'bots'`.

### 6.4 Inspector - Squads

The existing Inspector tab uses `data-tab="bots"`. Keep this identifier for compatibility.

Modify `renderBotsTeams()`.

Render:

```text
Squad toolbar
Squad Dock Cards
Create Squad
Propose Bot
Advanced appearance and assignment controls
```

Default behavior:

- Expand the selected squad.
- Expand a squad with unresolved attention.
- Collapse other squads into compact headers.
- Preserve manual disclosure state during polling.
- Keep the selected card visible when switching between Theater and Squads.

Modify the `sel.kind === 'squad'` branch of `renderInspect()` to render the same card with `surface: 'inspector'`.

Retain the existing `openInForge()` integration.

### 6.5 Live Ops and Quick Actions

Modify `renderLiveOpsHud()` in `assets/app/main.mjs`.

The current implementation shows only the first four active bots even when the total is larger.

Replace this with an operational squad list.

```text
LIVE OPS & QUICK ACTIONS

[Fold Idle] [Expand All]

NEEDS ATTENTION
  [Squad with pending decision]
  [Squad with blocked activity]

ACTIVE SQUADS
  [Squad crest] 2/5    [Focus]
  [Squad crest] 1/4    [Focus]

HOST PULSE
  Compact availability and load summaries
```

The HUD version initially renders collapsed cards.

Selecting a squad header opens its member chips and action grid.

Preserve the existing attention-resolution, Rex access and host-management handlers.

Maintain mutual exclusion between compact Inspector expansion and Live Ops expansion.

### 6.6 Action wiring

Add callbacks to `CommandDrawer.constructor()`.

```js
this.onFocusSquad =
  callbacks.onFocusSquad || (() => {})

this.onFoldSquad =
  callbacks.onFoldSquad || (() => {})

this.onFoldIdle =
  callbacks.onFoldIdle || (() => {})

this.onExpandAll =
  callbacks.onExpandAll || (() => {})

this.isSquadCollapsed =
  callbacks.isSquadCollapsed || (() => false)
```

Supply the callbacks from `main.mjs`.

```js
onFocusSquad: id => {
  setActiveView('theater')

  requestAnimationFrame(() => {
    scene.handleResize()
    scene.focusSquad(id)
  })
},

onFoldSquad: id => {
  scene.toggleSquad(id)
  syncSquadControls()
},

onFoldIdle: () => {
  scene.foldIdleSquads()
  syncSquadControls()
},

onExpandAll: () => {
  scene.expandAllSquads()
  syncSquadControls()
},

isSquadCollapsed: id =>
  scene.collapsedSquads.has(id)
```

The callbacks close over `scene`. Avoid invoking them synchronously during drawer construction, because the current `main.mjs` creates the drawer before creating `Scene3D`.

Use event delegation for card actions.

```js
function bindSquadDock(root, handlers) {
  root.addEventListener('click', event => {
    const button = event.target.closest(
      '[data-squad-action]'
    )

    if (!button || !root.contains(button)) return

    const card = button.closest('[data-squad]')
    const id = card?.dataset.squad

    if (!id || button.disabled) return

    const handler = handlers[button.dataset.squadAction]

    if (handler) {
      handler({ id, button, card })
    }
  })
}
```

Bind once per persistent root. Remove listeners when the owning surface is disposed.

#### Broadcast to Squad

One click opens the existing mission composer equivalent.

```js
await this.apiRequest('hq3d.sendBotMessage', {
  targetKind: 'squad',
  targetId: squadId,
  type: 'handoff',
  subject: 'Squad Mission',
  body: draft.trim()
})
```

- Require a nonempty message.
- Show the recipient count before dispatch.
- Disable the Send button during the request.
- Display individual delivery receipts.
- Preserve the draft when delivery fails.
- Avoid automatically resending to successful recipients after a partial failure.

Use a deliberate Send action inside the composer.

#### Assign Bot

One click opens the eligible member selector.

```js
await this.apiRequest('hq3d.manageSquad', {
  action: 'assignBot',
  squadId,
  botId
})
```

Exclude current members and enforce reserved Command Wing eligibility.

Show the current squad beside each assignable bot so the operator understands the move.

Use the existing refresh callback after successful mutation.

### 6.7 Panel HTML changes

Add a persistent squad rail inside `.stage-wrap`, immediately after `#scene-labels`.

```html
<nav
  id="squad-rail"
  class="squad-rail"
  aria-label="Squad overview"
></nav>
```

Add global fold actions alongside the camera controls.

```html
<div class="squad-global-actions" id="squad-global-actions">
  <button class="btn" id="btn-fold-idle">
    Fold Idle
  </button>

  <button class="btn" id="btn-expand-all">
    Expand All
  </button>
</div>
```

Wire the buttons independently of the existing `[data-cam]` selector.

```js
document.getElementById('btn-fold-idle')
  .addEventListener('click', () => {
    scene.foldIdleSquads()
    syncSquadControls()
  })

document.getElementById('btn-expand-all')
  .addEventListener('click', () => {
    scene.expandAllSquads()
    syncSquadControls()
  })
```

Convert `#live-ops-toggle` from a clickable `div` into a native button with an `aria-expanded` state and `aria-controls="live-ops-body"`.

Update the Help modal to describe:

- Squad Islands.
- Commander Podiums.
- Fold and expand behavior.
- Attention barriers.
- Aggregated host links.
- Compact squad rail.

### 6.8 CSS implementation

Append the following styles to `assets/app/styles.css`.

```css
:root {
  --geo-bg: #030812;
  --geo-panel: #081321;
  --geo-surface: #0e1d30;
  --geo-raised: #14263b;
  --geo-line: rgba(140, 189, 230, 0.19);

  --geo-text: #edf6ff;
  --geo-muted: #a0b7cd;
  --geo-live: #38f2b0;
  --geo-attention: #ffb52e;
  --geo-blocked: #ff365f;
  --geo-gold: #ffd579;

  --dock-gap: 10px;
  --dock-pad: 12px;
  --dock-radius: 9px;
  --dock-control: 32px;
  --dock-type: 12px;
}

.squad-dock {
  display: grid;
  grid-template-columns:
    repeat(auto-fit, minmax(min(100%, 390px), 1fr));
  gap: 12px;
  min-width: 0;
  align-items: start;
}

.squad-dock-card {
  --squad: var(--accent);
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--geo-line);
  border-left: 3px solid var(--squad);
  border-radius: var(--dock-radius);
  background: var(--geo-panel);
  color: var(--geo-text);
  font-size: var(--dock-type);
}

.squad-dock-card:focus-within {
  border-color: var(--squad);
}

.squad-dock-header {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 8px 10px;
  text-align: left;
  background: var(--geo-surface);
  border: 0;
  color: var(--geo-text);
  cursor: pointer;
  font: 600 12px/1.35 var(--sans);
}

.squad-dock-header:hover {
  background: var(--geo-raised);
}

.squad-crest {
  width: 27px;
  height: 29px;
  flex: 0 0 27px;
  display: grid;
  place-items: center;
  color: #04101b;
  background: var(--squad);
  font: 800 13px var(--mono);
  clip-path: polygon(
    22% 0, 78% 0,
    100% 24%, 100% 72%,
    50% 100%, 0 72%, 0 24%
  );
}

.squad-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 13px;
}

.squad-count {
  flex: 0 0 auto;
  color: var(--geo-live);
  font: 700 12px var(--mono);
  font-variant-numeric: tabular-nums;
}

.squad-dock-content {
  display: grid;
  gap: var(--dock-gap);
  padding: var(--dock-pad);
  min-width: 0;
}

.squad-dock-content[hidden] {
  display: none;
}

.squad-commander {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 5px 10px;
  min-width: 0;
}

.squad-commander > span {
  color: var(--geo-muted);
  font: 11px var(--mono);
}

.squad-commander strong {
  color: var(--geo-gold);
  overflow-wrap: anywhere;
}

.squad-hosts {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.squad-host-chip {
  max-width: 100%;
  min-height: 26px;
  padding: 4px 8px;
  border: 1px solid var(--geo-line);
  border-radius: 5px;
  background: var(--geo-surface);
  color: var(--geo-muted);
  font: 11px var(--mono);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
}

.squad-members {
  display: grid;
  grid-template-columns:
    repeat(auto-fit, minmax(min(100%, 142px), 1fr));
  gap: 6px;
  min-width: 0;
}

.squad-member {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: var(--dock-control);
  padding: 6px 8px;
  border: 1px solid var(--geo-line);
  border-radius: 5px;
  background: var(--geo-surface);
  color: var(--geo-text);
  cursor: pointer;
  font: 500 12px/1.3 var(--sans);
  text-align: left;
}

.squad-member:hover {
  background: var(--geo-raised);
  border-color: var(--squad);
}

.member-name {
  min-width: 0;
  flex: 1 1 auto;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-signal {
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  border-radius: 50%;
  background: #637b93;
}

.squad-member[data-state="working"] .member-signal {
  background: var(--geo-live);
  box-shadow: 0 0 7px rgba(56, 242, 176, 0.5);
}

.squad-member[data-alert="true"] .member-signal {
  background: var(--geo-attention);
  border-radius: 1px;
  transform: rotate(45deg);
}

.leader-mark {
  color: var(--geo-gold);
  flex: 0 0 auto;
}

.squad-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.squad-actions .btn {
  min-width: 0;
  min-height: var(--dock-control);
  padding: 6px 7px;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.3;
  font-size: 11.5px;
}

.squad-inline-editor {
  min-width: 0;
}

.squad-inline-editor:empty {
  display: none;
}

.squad-inline-editor select,
.squad-inline-editor input,
.squad-inline-editor textarea {
  width: 100%;
  max-width: 100%;
  min-width: 0;
}

.squad-dock-card button:focus-visible,
.squad-rail button:focus-visible,
.squad-global-actions button:focus-visible {
  outline: 2px solid #ffffff;
  outline-offset: -3px;
}

.squad-dock-card button:disabled {
  opacity: 0.48;
  cursor: default;
}
```

#### Squad header styles

```css
.tag-3d.squad-tag {
  max-width: 210px;
  padding: 5px 9px;
  border: 1px solid var(--squad, var(--accent));
  border-left-width: 3px;
  border-radius: 5px;
  background: rgba(4, 12, 24, 0.95);
  color: var(--geo-text);
  font: 700 11px/1.25 var(--mono);
  letter-spacing: 0.015em;
  opacity: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
  backdrop-filter: none;
}

.squad-rail {
  display: none;
}

.squad-global-actions {
  position: absolute;
  z-index: 11;
  display: flex;
  gap: 5px;
  bottom: 28px;
  right: 12px;
}

.squad-global-actions .btn {
  min-height: 30px;
  font-size: 11px;
}
```

#### Compact mode

```css
@media (max-width: 780px) {
  :root {
    --dock-gap: 8px;
    --dock-pad: 10px;
    --dock-control: 36px;
    --dock-type: 12px;
  }

  .workspace-body {
    flex-direction: column;
    min-height: 0;
  }

  .stage-wrap {
    flex: 1 1 0;
    height: auto;
    min-width: 0;
    min-height: 0;
  }

  .drawer {
    flex: 0 0 44%;
    width: 100%;
    max-width: 100%;
    height: auto;
    min-height: 0;
  }

  .drawer.collapsed {
    flex-basis: 0;
    height: 0;
    min-height: 0;
    overflow: hidden;
  }

  .drawer-body,
  .full-view-scroll {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
  }

  .squad-dock {
    grid-template-columns: minmax(0, 1fr);
    gap: 9px;
  }

  .squad-dock-header {
    min-height: 44px;
    padding: 8px 10px;
    gap: 7px;
  }

  .squad-members {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .squad-member {
    min-height: 36px;
    font-size: 12px;
  }

  .squad-actions .btn {
    min-height: 36px;
    font-size: 12px;
  }

  .live-ops-hud {
    left: 8px;
    top: 8px;
    width: calc(100% - 16px);
  }

  .live-ops-body {
    max-height: min(54vh, 420px);
    overflow-y: auto;
  }

  .squad-rail {
    position: absolute;
    z-index: 9;
    left: 8px;
    right: 8px;
    top: var(--rail-top, 50px);
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 6px;
    max-height: 112px;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }

  .squad-rail[hidden] {
    display: none;
  }

  .squad-rail button {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 32px;
    padding: 5px 8px;
    color: var(--geo-text);
    background: rgba(6, 16, 30, 0.94);
    border: 1px solid var(--geo-line);
    border-left: 3px solid var(--squad);
    border-radius: 5px;
    cursor: pointer;
    font: 600 11px/1.25 var(--mono);
  }

  .squad-rail .squad-name {
    font-size: 11px;
  }

  .squad-global-actions {
    bottom: 48px;
    right: auto;
    left: 50%;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100% - 16px);
  }

  .cam-pill {
    bottom: 6px;
    width: calc(100% - 16px);
    max-width: calc(100% - 16px);
    border-radius: 8px;
    flex-wrap: nowrap;
    overflow-x: auto;
    justify-content: flex-start;
    padding: 4px;
  }

  .cam-pill .btn {
    min-width: max-content;
    min-height: 30px;
    flex: 0 0 auto;
  }

  .hover-pill {
    max-width: calc(100% - 16px);
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .mouse-hint {
    display: none;
  }
}

@media (max-width: 380px) {
  .squad-members {
    grid-template-columns: minmax(0, 1fr);
  }

  .squad-actions {
    grid-template-columns: minmax(0, 1fr);
  }

  .squad-rail {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .drawer,
  .squad-dock-card,
  .squad-member {
    transition: none;
  }
}
```

Calculate `--rail-top` from the actual collapsed Live Ops rectangle. Recalculate when text wrapping, accessibility scaling or layout changes affect the header.

Do not assume every sidebar remains exactly 544px wide.

### 6.9 Snapshot-safe updates

The current `CommandDrawer.setSnapshot()` already protects dirty form fields and active editing.

Preserve that behavior and extend it to broadcast composers hosted in Live Ops.

Separate structural and telemetry changes in `Scene3D.updateSnapshot()`.

```js
const structureSignature = JSON.stringify({
  squads: snap.squads.map(s => [
    s.id,
    s.colorHex,
    s.leaderBotId,
    s.botIds,
    s.blueprintId,
    s.customModelKey
  ]),

  bots: snap.bots.map(b => [
    b.id,
    b.squadId,
    b.blueprintId,
    b.customModelKey
  ]),

  hosts: snap.hosts.map(h => h.id)
})
```

Use separate reconciliation for worker pod membership and conduit endpoint changes.

The following fields should update in place:

- CPU, RAM, disk and GPU metrics.
- Working state.
- Progress.
- Attention count.
- Mission title.
- Squad name and header counts.
- Barrier intensity.
- Beacon activity.
- Host online state and accent.
- Knowledge counters.

A changing mission title should never rebuild the complete fleet.

### 6.10 Implementation sequence

| Phase | Files | Deliverable |
|---|---|---|
| 1 | `src/protocol.ts`, `src/orca-kernel.ts`, `src/worker.ts` | Deterministic membership, migration, leaders and payload limits |
| 2 | `src/sculta-blueprints.ts`, `src/worker.test.ts` | Validated fourteenth blueprint and registry updates |
| 3 | `assets/app/scene3d.mjs` | Island packing, elevated leaders, picking and folding |
| 4 | `assets/app/scene3d.mjs` | Camera fitting, persistent squad headers and collision solver |
| 5 | `assets/app/scene3d.mjs` | Energy fields, tactical floor and aggregated conduits |
| 6 | `assets/app/drawer.mjs`, `assets/app/main.mjs` | Shared squad cards, interaction callbacks and draft preservation |
| 7 | `panel.html`, `assets/app/styles.css` | Responsive cockpit and compact command rail |
| 8 | Tests and release metadata | Performance, compatibility, privacy and visual regression gates |

### 6.11 Release acceptance criteria

#### Functional gates

- [ ] Every discovered bot belongs to exactly one squad.
- [ ] Every Command Wing member has role `copilot`.
- [ ] Explicit Orca Group membership survives refresh and restart.
- [ ] Creative names using escaped Unicode and ASCII keywords classify correctly.
- [ ] Creative Studio appears only when a suitable VideoStudio group is unavailable and eligible members exist.
- [ ] Manual assignments survive rediscovery.
- [ ] Every nonempty squad has a valid member as leader.
- [ ] A changed mission title causes no full island rebuild.
- [ ] Fold Idle preserves active, blocked and focused squads.
- [ ] Expand All restores every member bay.
- [ ] Focus 3D switches from Fleet to the correct island.
- [ ] Direct conduits terminate at actual host carriers.

#### Visual gates

- [ ] Capture 1920x1080 Hybrid Theater with Inspector open.
- [ ] Capture 1920x1080 fullscreen wallboard.
- [ ] Capture 1920x1080 Fleet & Ops.
- [ ] Capture 544x1020 Theater with Inspector collapsed.
- [ ] Capture 544x1020 Theater with Inspector expanded.
- [ ] Capture 544x1020 Live Ops expanded.
- [ ] Capture 544x1020 squad focus and folded states.
- [ ] Repeat representative views for Gundam and EVA doctrines.
- [ ] No persistent label intersects another label or reserved HUD rectangle.
- [ ] Every expected squad header is visible in the six-squad sidebar fixture.
- [ ] No foreground host is clipped in the settled overview.
- [ ] No workspace-level horizontal scrolling occurs at 544px.
- [ ] Long member names truncate cleanly and remain accessible.

#### Technical gates

- [ ] All 14 fleet blueprints pass strict WASM evaluation.
- [ ] All blueprint parts have zero boundary and non-manifold edges.
- [ ] All blueprints pass `lint({ includeRawBox: true })`.
- [ ] The beacon retains four exact flush contacts.
- [ ] All shader programs compile and link under packaged Electron and headless SwiftShader.
- [ ] No sustained geometry, texture or shader-program growth after lifecycle stress tests.
- [ ] Every `panels.post` snapshot payload is strictly below 204,800 UTF-8 bytes.
- [ ] The model bundle follows the bounded transport contract.
- [ ] WebGL context restoration rebuilds all dynamic effects.
- [ ] WebGL failure leaves the complete 2D squad management workflow usable.
- [ ] Offline mode requests no external assets.

#### Repository hygiene

Run the existing project checks after implementation.

```sh
npm run typecheck
npm test
npm run validate
git diff --check
```

Check source and documentation for raw CJK characters.

```sh
rg -n --pcre2 \
  '[\p{Han}\p{Hiragana}\p{Katakana}\p{Hangul}]' \
  src assets/app docs panel.html
```

Review changed files for private infrastructure identifiers, bot names, tokens and captured runtime data. Use synthetic fixtures and anonymized screenshots in public documentation.

### 6.12 Definition of done

The release succeeds when the operator can open Theater, recognize all squads immediately, identify the group requiring attention, focus its commander, inspect its members and issue a squad command without searching through a scattered collection of machines.

The defining visual is a luminous command core surrounded by distinct armored hangar islands, each carrying its own commander, crest, crew and live connection to the compute fleet.

**The squad becomes the primary unit of command across both 3D and 2D.**
