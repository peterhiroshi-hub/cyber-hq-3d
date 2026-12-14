# Gate 1 Design Doc & Scope Ledger — Cyber HQ 3D v0.2.0

## 1. Root-Cause Findings (v0.1.0 Production & Live Sidebar Audit)

### 1.1 Fallback Diamond Geometry in Orca Sidebar (`OctahedronGeometry`)
- **Symptom**: In the live Orca sidebar (`544x1020`), 3D nodes rendered opaque diamond fallbacks (`OctahedronGeometry(0.8, 0)`) instead of Sculta-compiled GLBs.
- **Root Causes**:
  1. `Scene3D.constructor()` fires `hq3d.getModelGlb` for the Core immediately before boot finishes, while `rebuildDynamicRings()` fires 20–35 concurrent `hq3d.getModelGlb` RPC calls over `orca.plugin.request` simultaneously.
  2. In `worker.ts`, `runtime.start()` runs `refreshSnapshot()` (spawning dozens of CLI/SSH/Rex subprocesses) before warming the Sculta WASM engine or pre-compiling core blueprints, creating cold-start IPC contention and hitting `panelBridge` timeout/backpressure.
  3. `Scene3D.loadGlbTemplate()` catches any rejection silently, permanently substitutes an `OctahedronGeometry(0.8, 0)` diamond with zero retry, zero concurrency bounding, and zero binary HTTP fallback when `wallUrl` is available.
  4. `attachGlbModel()` only checks `this.disposed` and does not verify `parent.parent` is still attached after a dynamic ring rebuild.
- **Fix**:
  - Pre-warm `ScultaKernel.getEngine()` and core blueprint GLBs during `runtime.start()`.
  - Keep `hq3d.getModelGlb` response lean by default (`{ ok, glbBase64, sha256 }`) to minimize IPC JSON size and serialization cost.
  - Add a bounded concurrency queue (`maxConcurrent = 4`) + exponential retry (3 attempts) in `Scene3D.loadGlbTemplate()`, plus loopback binary `/api/models/*.glb` fallback if `wallUrl` is reachable from the panel, and a clean wireframe loading beacon while compiling rather than permanent diamonds.

### 1.2 `HOSTS 1/1` & Active Bot Working Detection (`BOTS 0/23`)
- **Symptom**: Snapshot collection on macOS Orca reported `HOSTS 1/1` and `BOTS 0/23` despite paired remote hosts and actively working Bots.
- **Root Causes**:
  1. Host discovery only queried `orca environment list --json`. Paired machines and SSH targets also live in `orca host list --json` (`local`, `ssh`, `paired`), `orca bot list --json` (`clients`, `unreachable`), `rex hosts list --json`, `sshTargets`, `hubRelays`, and worker `host` fields. Passing `--environment <name>` to SSH targets fails.
  2. Active Bot detection only checked `rec.cli?.status === 'working'` and `orchestration worker-list` workers. Bots running turns in their own Home Chat / Bot workspace (visible in `orca worktree ps` via `bot`, `botHome`, `path`, `crossStoreParent`, `status`, `sidebarStatus`, `agents[].state`, `orca bot work list`, `rec.cli?.state`/`active`, or `orca.host.call('agents.list')`) had zero child workers in `worker-list`, so they appeared `idle`.
  3. `orca bot list --json` also exposes `clients[].bots` for connected client hosts, which was previously ignored.
- **Fix**:
  - Aggregate hosts across `local`, `environment list`, `host list` (distinguishing `--environment` vs `--host ssh:<id>`), `bot list` (`clients` / `unreachable`), Rex hosts, configured relays/SSH targets, and active workers, deduplicating by normalized host ID/label/hostname.
  - Detect active Bot states from `bot list`, `bot work list`, `worktree ps` home/child agent activity, Rex OSC `working` blocks, and `orca.host.call('agents.list')`, populating `activeSessionTitle`, `activeToolName`, and `progressPct`.

### 1.3 Sculta Blueprint Lint & PBR Lighting Defects
- **Root Causes**:
  1. 12 of 13 existing blueprints failed `session.lint({ includeRawBox: false })` with `FLOATING_SHELL` (multiple disconnected `add(...)` shells in one part) and `PART_INTERSECTION` (overlapping bounding volumes between separate material parts).
  2. Three.js scenes lacked a procedural `PMREMGenerator` IBL environment (`RoomEnvironment`), causing high-metallic PBR surfaces (`metallic >= 0.75`) to reflect `#000000` black.
  3. All 27+ labels competed at rest and up to 40 floor pods + gray tethers created severe visual clutter, especially at `544px` sidebar width.

## 2. Architecture & Scope Ledger (`v0.2.0`)

### 2.1 Backend & Protocol (`src/`)
- `src/sculta-blueprints.ts`:
  - Rebuild all 13 built-in blueprints (`gundam-command`, `gundam-assault`, `eva-unit-01`, `eva-unit-00`, `orbital-support`, `nerv-magi-core`, `ramiel-octahedron`, `host-carrier`, `worker-pod`, `wiki-spire`, `memory-cube`, `skill-cartridge`, `mcp-pylon`) using Sculta best practices (`def`, list comprehensions, `loft`, `revolve`, `bevel(..., segs=2..3)`, `shell`, `cut`, `pipe`/`arc_tube`/`tube`, `gear`, `pattern_radial`, `smooth(35)`, `group`, `inst`, multi-material PBR including translucent `transmission`/`alpha`).
  - Enforce `session.eval(..., { strict: true })` AND `session.lint({ includeRawBox: false })` (`clean: true`, `PART_INTERSECTION == 0`, `FLOATING_SHELL == 0`, `WT=ok`, `NM=0`, `B=0`) on all 13 blueprints and all curated Studio presets (`flange-5hole`, `hex-bolt`, `beveled-enclosure`).
- `src/sculta-engine.ts`:
  - Upgrade `ScultaKernel` to support stateful Studio sessions (`studioSessions` keyed by `studioId`), `tx` (`checkpoint`, `rollback`, `undo`, `reset`), `unit` (`m | cm | mm | in`), `strict` mode, full `lint({ includeRawBox: true })` (findings + assembly `contacts`), `features(part)` (wall thickness, planes, cylindrical bores/bosses, symmetry), `syncStatus()`, `exportViewPngBytes({ scene: true, view, size })`, `exportSceneSvg()`, unit-aware `.3mf` / `.obj` / `.step` / `.stl` / `.glb` exports, and `engine.spec()` / `engine.specTopic()`.
- `src/protocol.ts`, `src/telemetry.ts`, `src/worker.ts`:
  - Add new Studio RPCs (`hq3d.studioAction`, `hq3d.studioSpec`) and HTTP routes (`/api/sculta/studio`, `/api/sculta/spec`) protected by existing constant-time `X-HQ-Token` + loopback CSRF checks.
  - Multi-source Host & active Bot working detection + pre-warmed Sculta engine + lean `hq3d.getModelGlb`.
- `src/worker.test.ts`:
  - Automated Craftsmanship Gate across all 13 blueprints + Studio presets (`strict: true` + `lint({ includeRawBox: false })` clean, 0 `PART_INTERSECTION`, 0 `FLOATING_SHELL`).
  - Tests for Studio `lint`, `features`, `tx`, `quad png`, `svg`, `spec`/`specTopic`, and unit-aware multi-format exports (`glb`, `step`, `3mf`, `stl`, `obj`, `png`, `svg`).
  - Tests for multi-source host discovery, active Bot detection from `worktree ps` / `bot work list`, and `isValidBotName` explicit `\r` and `\0` rejection.

### 2.2 Frontend & 3D Theater (`assets/app/`, `assets/vendor/`, `panel.html`)
- `scripts/sync-vendor.mjs` & `assets/vendor/three/RoomEnvironment.js`:
  - Vendor `RoomEnvironment.js` (< 1 MiB limit).
- `assets/app/scene3d.mjs`:
  - Procedural `PMREMGenerator` (`RoomEnvironment`) Studio IBL calibrated per doctrine (`HYBRID`, `GUNDAM`, `EVA`), `ACESFilmicToneMapping`, 3-point key/fill/rim lights, crisp ground contact platform, toggleable `EdgesGeometry` CAD crease lines.
  - Spatial de-cluttering: Squad hangar sector arcs + sector headers, active-first label/glow hierarchy (compact markers for idle units, detail on hover/selection), worker pod aggregation around Host Carriers with collapsed archived badge (`+N archived`), spotlight conduit tracing on hover/selection, removal of raw coordinate debug strings.
  - Resilient pooled/retried GLB loader + wireframe loading hologram.
  - Upgraded `ForgePreview3D` with Studio IBL, toggleable CAD edges, wireframe, turntable, and `resetCamera()`.
- `panel.html`, `assets/app/styles.css`, `assets/app/main.mjs`, `assets/app/drawer.mjs`:
  - Clean 2-tier header + 4 explicit views (`3D Theater`, `Fleet & Ops`, `Rex War Room`, `Sculta CAD Studio`).
  - Live clickable attention summary, `Help [?]` Quick-Start Guide popover, `Command [K]` bar, `Wallboard` launcher, `themeSeq` race guard.
  - Collapsible **Live Ops & Quick Actions** HUD card + floating compact camera pill + subtle mouse hint in `3D Theater`.
  - Responsive layout supporting both `544x1020` Orca sidebar and `1920x1080` Wallboard.
  - Full `Sculta CAD Studio` UI: 3-mode viewport (`3D Studio PBR`, `4-View Studio PNG`, `SVG Blueprint`), Craftsmanship Critic & Feature Inspector, `tx` controls (`Checkpoint`, `Rollback`, `Undo`, `Reset`, `Strict`), Preset Gallery, Unit selector, multi-format export, Fleet deploy, and `Sculta-Pipe` reference drawer.

### 2.3 Docs, Manifest & Public Hygiene
- `orca-plugin.json`: bump `version` to `"0.2.0"`, update `description`.
- `README.md`: update `v0.2.0` features, usage guide, and changelog.
- Zero CJK characters, zero private fleet names/hostnames/usernames/IPs/UUIDs anywhere in committed files.
