# Cyber HQ 3D · Mecha Command OS (`v0.1.0`) — Architecture & Design Specification

## 1. Overview & Goals

**Cyber HQ 3D · Mecha Command OS** (`peterhiroshi-hub/cyber-hq-3d`, `GPL-3.0-or-later`) is a standalone 3D Orca plugin (`trusted-worker`, `pluginApi: 1`) combining:

1. **Real-Time 3D CAD Asset Pipeline (`sculta-3d` WASM)**: Compiles parametric `Sculta-Pipe` CAD blueprints in-process via pure-Rust WebAssembly (`assets/vendor/sculta/sculta.wasm.gz` + `edge.mjs`) into watertight (`WT=ok`, `NM=0`) glTF 2.0 binary (`.glb`) meshes with PBR materials and dynamic Squad livery accents.
2. **Three.js PBR WebGL Command Stage**: Renders a 3D Gundam × EVA GeoFront command theater with 3 visual doctrines (`HYBRID NERV×UC`, `GUNDAM UC`, `EVA NERV`), live plasma beam conduits, host hardware gauge columns, worker drop pods, and high-orbit knowledge stations.
3. **Full Cyber HQ Radar Telemetry Parity**: Dynamic multi-host fleet discovery (local + paired Orca environments + Tailscale Hub Relays), exact Bot-to-Worker dispatch/workspace attribution, host CPU/RAM/Disk/GPU metrics, Rex 1.0.1 War Room telemetry (sessions, blocks, OSC 7501 states, token economy, RSI Eval), Ops Feed diffing, and Needs You aggregation.
4. **Full Orca Kernel Control Plane & Knowledge Orbit**:
   - **Bots & Teams**: Live Bot inspection, `SOUL.md` path-jailed editing, chats + `[OPEN IN ORCA]`, handoff/question dispatch, Item management (`add`/`comment`/`set`/`done`), Worker inspection & 2-step stop, Squad CRUD + 12-color & custom `#RRGGBB` palette + mecha chassis assignment, and Bot creation proposals (`orca bot create --offer`).
   - **LLM Wiki**: Interactive Notion LLM Wiki tree/read/search/lint/log via `llm-wiki` CLI with graceful fallback.
   - **Memory Vault**: Cross-bot `MEMORY.md` (with 20-line budget tracking) and `memory/*.md` viewer, global search, dated append, and safe fact removal.
   - **Skills Armory**: Installed, global, and per-Bot skills browser + path-jailed custom Bot `SKILL.md` authoring.
   - **MCP Reactor Grid**: Global (`orca mcp list`) and per-Bot (`orca bot tools`) MCP inspection with secret redaction + `add`/`rm`/`connect`.
   - **Sculta Mecha Forge**: Live `Sculta-Pipe` editor, strict WASM compile diagnostics, Three.js preview, Squad/Bot mesh override, and `.glb`/`.stl`/`.step`/`.png`/`.svg` export.

---

## 2. System Architecture

```mermaid
flowchart LR
  subgraph OrcaDesktop["Orca Host & Sidebar / Browser Wallboard"]
    UI["panel.html\nassets/app/main.mjs\nassets/app/drawer.mjs"]
    Scene["assets/app/scene3d.mjs\nThree.js PBR + GLTFLoader\nOrbitControls (Offline Vendor)"]
    UI <--> Scene
  end

  subgraph Worker["Node trusted-worker (src/worker.ts)"]
    Bridge["Orca RPC (orca.panels.handle)\n+ Commands & Events"]
    Wall["Loopback Wall Server (:19779)\nGET /, /assets/*, /api/models/:id.glb\nGET /api/snapshot, /api/stream (SSE)\nPOST /api/* (CSRF + X-HQ-Token)"]
    Sculta["src/sculta-engine.ts\nScultaKernel + SHA-256 LRU Cache\nsculta.wasm.gz (gunzip in-mem)"]
    BP["src/sculta-blueprints.ts\n13 Watertight Sculta-Pipe Blueprints"]
    Tel["src/telemetry.ts\nMulti-Host Fleet, GPU, Rex 1.0.1,\nOps Feed, Strict Attribution"]
    Kernel["src/orca-kernel.ts\nBot/Team/Item/Wiki/Memory/Skills/MCP\nPath Jails & Secret Redaction"]
    Bridge --> Sculta
    Bridge --> Tel
    Bridge --> Kernel
    Wall --> Sculta
    Wall --> Tel
    Wall --> Kernel
    Sculta --> BP
  end

  subgraph External["Local & Paired Runtimes (execFile argv only)"]
    OrcaCLI["orca CLI & orca.host IPC"]
    RexCLI["rex CLI (OSC 7501 / War Room)"]
    WikiCLI["llm-wiki CLI (Notion Wiki)"]
    BotFS["~/.orca/bots/<bot-dir>/\n(bot.json, SOUL.md, MEMORY.md, skills/)"]
  end

  UI <-- "orca.plugin.request / on('hq3d.snapshot')" --> Bridge
  UI <-- "HTTP + SSE + X-HQ-Token" --> Wall
  Tel --> OrcaCLI
  Tel --> RexCLI
  Kernel --> OrcaCLI
  Kernel --> WikiCLI
  Kernel --> BotFS
```

---

## 3. Spatial 3D Layout Specification

The Three.js scene uses right-handed Y-up world coordinates (`1 unit ≈ 1 meter`), ACESFilmic tone mapping, dual shadow-casting key/rim lighting, and dynamic doctrine palettes (`hybrid`, `gundam`, `eva`):

| Zone | Coordinates | Elements | Visual & Interactive Behavior |
| --- | --- | --- | --- |
| **Center GeoFront Core** | `(0, 0, 0)`, `R = 0..6` | `nerv-magi-core` + `ramiel-octahedron` + Psycho-Frame Ring + Hex GeoFront Shader Floor + AT-Field Barrier | MAGI Triad monoliths on stepped octagonal dais; Ramiel crystalline core bobs & rotates (`Y = +6.2`); AT-Field pulsing hex dome activates when `needsYouCount > 0`. Clicking opens Core/Ops inspection. |
| **Inner Ring (Bot & Squad Hangar)** | Dynamic `R >= 14`, `Y = 0` | Elevated hexagonal Squad Catapult Platforms + Bot Mechas (`gundam-command`, `gundam-assault`, `eva-unit-01`, `eva-unit-00`, `orbital-support`, or custom Forge `.glb`) | Bots grouped by Squad angle sectors; Squad color tints platform trim, mecha armor accent, thruster glow, and aura ring. Working bots hover with animated thruster cones, Fin-Funnels (Gundam) or umbilical power cable (EVA). Projected HTML tactical nameplates show name, state, `%`, agent. |
| **Outer Ring (Compute Carriers & Worker Pods)** | Dynamic `R >= 26`, `Y = 0` | `host-carrier` Fortresses + 5 animated 3D vertical bar gauges (`CPU`, `RAM`, `DISK`, `GPU`, `VRAM`) + orbiting `worker-pod` units | Each Host Carrier displays online/offline hull material, Rex session halo ring, and orbiting Worker Drop Pods colored by attributed Squad/state (`working`, `permission`, `stalled`, `succeeded`, `failed`). |
| **3D Plasma Beam Conduits** | Inner -> Outer Ring, `Y = 1.5..6.5` | Elevated cubic-Bezier `TubeGeometry` conduits + traveling glowing energy pulse spheres | Strictly drawn only for verified Bot-to-Worker attribution (exact dispatch/workspace/folder match — zero substring name guessing). Highlighted on hover/selection. |
| **High-Orbit Knowledge & Capability Ring** | `R = 20`, `Y = +12.5` | 4 orbital stations at diagonal 45° intervals (`45°`, `135°`, `225°`, `315°`): `wiki-spire`, `memory-cube`, `skill-cartridge`, `mcp-pylon` | Slow orbital drift clear of the `+Z` centerline, vertical data-link beams to MAGI Core, live metric badges (`pages`, `memories`, `skills`, `servers`). Clicking opens the corresponding Knowledge tab (`LLM WIKI`, `MEMORY`, `SKILLS`, `MCP`). |

### Camera Presets & Doctrine Modes
- **Camera Presets**: `[1]` Dynamic Overview `(0, round(R*0.96), round(R*1.72))` targeting `(0, 2.2, 0)` (auto-framed on first fleet snapshot), `[2]` Bot Hangar `(0, 12, 24)`, `[3]` Host Carriers `(0, 20, 42)`, `[4]` Knowledge Orbit `(0, 24, 34)`, `[5]` Cinematic Auto-Tour (smooth orbital sweep), `[F]` Focus Selected Entity.
- **Visual Doctrines (`[T]`)**:
  - `hybrid`: Deep Obsidian GeoFront (`#03060d`), Electric Cyan (`#00f0ff`) + NERV Amber (`#ff9900`) + Unit-01 Violet (`#9d4edd`) rim lights.
  - `gundam`: Orbital Space Colony (`#040916`), RX-78 White/Cobalt/Gold (`#38bdf8` + `#fbbf24`), Psycho-Frame Emerald (`#00ff9d`) grid.
  - `eva`: NERV Central Dogma (`#0b0408`), Warning Orange (`#ff6b00`) + Crimson (`#ff1e56`) + Unit-01 Acid Green (`#a3ff12`) AT-Field.

---

## 4. Specification of All 13 Parametric `Sculta-Pipe` CAD Blueprints

Every blueprint is authored in `src/sculta-blueprints.ts` using `Sculta-Pipe` v0.4.6 (`Z-up` in Sculta, converted to `Y-up` automatically by glTF export), parameterized by Squad `accentRgb = [r, g, b]`, and compiled with `{ strict: true }` guaranteeing `watertight === true`, `non_manifold_edges === 0`, and valid `glTF` binary headers:

| # | Blueprint ID | Category | Geometry & Key Primitives/Ops | PBR Materials & Squad Color Slot |
| --- | --- | --- | --- | --- |
| 1 | `gundam-command` | Mecha | Articulated torso/hips/legs/arms (`box`, `bevel`), twin V-fin crest (`extrude2d`), glowing cyan visor, layered shoulder pauldrons, twin thruster backpack + 6 hovering fin-funnels (`array`/`move`) | Titanium white `(0.90,0.93,0.97)` metallic `0.35`; Squad `accentRgb` chest/shoulders; gold V-fin `(0.95,0.75,0.20)` metallic `0.85`; emissive cyan visor `(0.0,0.95,1.0)` |
| 2 | `gundam-assault` | Mecha | Heavy chest armor (`box`/`bevel`), twin dorsal beam cannons (`pipe`/`cyl`), left-arm beveled tower shield (`extrude2d`), right-arm beam rifle assembly | Gunmetal frame `(0.22,0.26,0.32)` metallic `0.75`; Squad `accentRgb` heavy armor & shield trim; emissive muzzle `(0.2,0.9,1.0)` |
| 3 | `eva-unit-01` | Mecha | Slender segmented torso & rib plates (`loft`/`box`), signature tall twin angular shoulder pylons (`extrude2d`/`bevel`), horned head crest, dorsal Entry-Plug spine | Deep EVA obsidian `(0.12,0.10,0.18)` metallic `0.55`; Squad `accentRgb` primary plates; neon acid/cyan emissive trim `(0.64,1.0,0.08)` |
| 4 | `eva-unit-00` | Mecha | Cyclops optical dome sensor head (`sphere`/`cyl`), asymmetric single shoulder pylon (`extrude2d`), torso & articulated limbs, targeting sensor pod | Recon armor `(0.85,0.52,0.14)` or Squad `accentRgb` blend; metallic `0.45`; glowing crimson/cyan cyclops lens |
| 5 | `orbital-support` | Mecha | Broad fuselage torso, dorsal hexagonal AWACS radar radome (`cyl(segs=6)` + ring), twin swept stabilizer wings (`extrude2d`), twin VTOL thrusters | Aerospace slate `(0.25,0.32,0.42)`; Squad `accentRgb` wing/radome markings; emissive radar ring |
| 6 | `nerv-magi-core` | Core | Stepped inverted Central Dogma pyramid (`loft`/`box`), beveled hexagonal dais (`cyl(segs=6)`), 3 orbiting MAGI monolith slabs (`MELCHIOR-1`, `BALTHASAR-2`, `CASPER-3`) | Dark basalt `(0.10,0.13,0.18)` metallic `0.65`; orange-gold MAGI glyph trim `(1.0,0.55,0.0)` emissive `(0.9,0.4,0.0)` |
| 7 | `ramiel-octahedron` | Core | Crystalline double-cone octahedron (`cone`/`add`) with nested gyroscopic containment rings (`torus`) | Translucent-look metallic prism `(0.18,0.68,1.0)` metallic `0.9`, roughness `0.1`, emissive `(0.05,0.45,0.85)` |
| 8 | `host-carrier` | Host | Tiered server carrier hull (`box`/`bevel`), radial GPU heatsink fins (`array`), dual reactor cylinders (`cyl`/`pipe`), forward worker launch deck | Industrial hull `(0.14,0.19,0.27)` metallic `0.78`; Squad/status `accentRgb` deck strip; emissive reactor core |
| 9 | `worker-pod` | Worker | Streamlined drop-pod capsule (`revolve`/`cone`), 3 landing/stabilizer fins (`radial`), forward telemetry eye | Carbon shell `(0.18,0.22,0.28)` metallic `0.7`; Squad `accentRgb` stripe; glowing status beacon |
| 10 | `wiki-spire` | Knowledge | Crystalline hexagonal data spire (`loft` + `cyl(segs=6)`), floating index halo ring (`torus`) | Azure crystal `(0.12,0.72,0.95)` metallic `0.6`, roughness `0.15`, emissive `(0.05,0.55,0.85)` |
| 11 | `memory-cube` | Knowledge | Interlocking beveled neural vault core (`box` + `inset`/`cut` lattice) with inner glowing core sphere | Violet alloy `(0.58,0.34,0.96)` metallic `0.7`, emissive `(0.35,0.15,0.75)` |
| 12 | `skill-cartridge` | Knowledge | Tactical notched weapon/skill cartridge (`extrude2d`/`bevel`) with golden edge connector pins (`array`) | Tactical emerald `(0.06,0.78,0.55)` metallic `0.65`, gold pins `(0.95,0.78,0.22)` |
| 13 | `mcp-pylon` | Knowledge | Hexagonal energy relay pylon (`pipe` + `torus` coils + top emitter cone) | Amber reactor `(0.96,0.62,0.12)` metallic `0.75`, emissive `(0.95,0.45,0.05)` |

---

## 5. Orca Kernel Control Plane RPC & HTTP API Contract

All RPC methods operate uniformly via `orca.plugin.request(method, input)` inside Orca and via authenticated loopback HTTP endpoints (`/api/*`) on the Fullscreen Command Wall (`default port 19779`, fallback `0`):

| RPC Method | HTTP Route | Purpose |
| --- | --- | --- |
| `hq3d.getSnapshot` / `hq3d.refresh` | `GET /api/snapshot`, `POST /api/refresh` | Full `Hq3dSnapshot` (hosts, bots, squads, workers, needsYou, opsFeed, rexFleet, rsiEval, knowledgeOrbit, themeMode) |
| `hq3d.getModelGlb` | `GET /api/models/:id.glb?color=...` | Compile/serve cached watertight `.glb` bytes (Base64 over Orca IPC, `model/gltf-binary` over HTTP) |
| `hq3d.compileSculta` | `POST /api/sculta/compile` | Compile custom `Sculta-Pipe` script with `strict: true`, returning invariants + Base64 `.glb` or diagnostic error |
| `hq3d.exportSculta` | `POST /api/sculta/export` | Export custom script as `.glb`, `.stl`, `.step`, `.svg`, or `.png` |
| `hq3d.getBotDetail` | `POST /api/bot-detail` | Read Bot `SOUL.md`, `MEMORY.md`, `memory/*.md`, chats, items, connectors, skills, MCP tools |
| `hq3d.updateBotSoul` | `POST /api/bot/soul` | Path-jailed `SOUL.md` write with `.bak` backup & secret rejection |
| `hq3d.sendBotMessage` | `POST /api/bot/send` | Send `handoff` or `question` to Bot or Squad via `orca orchestration send` |
| `hq3d.proposeBot` | `POST /api/bot/propose` | Propose new Bot via `orca bot create --offer` |
| `hq3d.openBotChat` / `hq3d.openSession` / `hq3d.openNeedsYou` | `POST /api/open-bot-chat`, `/api/open-session`, `/api/open-needs-you` | Open Bot chat / workspace / terminal / Needs You in Orca |
| `hq3d.manageItem` | `POST /api/item` | `add`, `comment`, `set`, `done` via `orca bot item` |
| `hq3d.inspectWorker` / `hq3d.stopWorker` | `POST /api/worker/inspect`, `/api/worker/stop` | `orca orchestration worker-show` and confirmed `worker-stop` |
| `hq3d.manageSquad` | `POST /api/squad` | Create/rename/disband Squad, move/eject Bots, set 12-color/hex & mecha blueprint |
| `hq3d.setThemeMode` | `POST /api/theme` | Switch `hybrid` / `gundam` / `eva` doctrine & persist to `orca.storage` |
| `hq3d.rexAction` | `POST /api/rex` | Launch Rex term, Commander `[K]` intent/probe, 2-step `WAIT ON YOU` decision |
| `hq3d.wikiQuery` / `hq3d.wikiAction` | `POST /api/wiki/query`, `/api/wiki/action` | `tree`, `read`, `search`, `lint`, `log`, `upsert` via `llm-wiki` |
| `hq3d.memoryQuery` / `hq3d.memoryAction` | `POST /api/memory/query`, `/api/memory/action` | Read all Bot memories, global search, dated append, safe `forget` |
| `hq3d.skillsQuery` / `hq3d.skillsAction` | `POST /api/skills/query`, `/api/skills/action` | List global + per-Bot skills, read `SKILL.md`, create/update per-Bot skill |
| `hq3d.mcpQuery` / `hq3d.mcpAction` | `POST /api/mcp/query`, `/api/mcp/action` | List global + per-Bot MCP servers (redacted), `add`/`rm`/`connect` |
| `hq3d.saveVideo` / `hq3d.openFullscreenWall` | `POST /api/save-video`, `/api/open-wall` | Save 1080p Canvas/WebCodecs recording; launch fullscreen browser wall |

---

## 6. Security Threat Model & Path-Jail Guarantees

1. **Zero Shell Interpolation**: Every CLI call (`orca`, `rex`, `llm-wiki`, `ssh`) uses `execFile` / `execFileSync` with fixed argument arrays. Remote SSH commands use strict single-quoted POSIX escaping and validate `isValidSshTarget`, `isValidRexId`, `isSafeWorkingDir`, and `sanitizeSingleLineInput`.
2. **Canonical Realpath Jails**: Any read or write to `<ORCA_BOTS_DIR>/<bot-dir>/{SOUL.md,MEMORY.md,memory/*.md,skills/<name>/SKILL.md}` validates `bot-dir` via `isValidBotDir`, resolves `fs.realpath` on both the target directory and parent root, and asserts strict prefix containment (`resolved.startsWith(jailRoot + path.sep)`). Symlinks escaping the jail or `..` segments are rejected.
3. **Secret Redaction & Write Guard**: A shared `redactSecrets(text)` / `containsUnredactedSecret(text)` utility masks AWS keys (`AKIA...`), GitHub tokens (`ghp_`, `github_pat_`), Notion tokens (`secret_`, `ntn_`), OpenAI/Anthropic keys (`sk-...`), Bearer tokens, PEM private keys, and all MCP `env` / `headers` values (`***REDACTED***`). Mutations refuse payloads containing unredacted secrets.
4. **Loopback Wall Server Hardening**:
   - Binds strictly to `127.0.0.1`.
   - `GET /favicon.ico` returns `204 No Content`.
   - `GET /` and `GET /api/*` verify `wallToken` using `crypto.timingSafeEqual`.
   - Every `POST /api/*` mutation calls `isTrustedLoopbackMutation(req, activeToken, boundPort)` verifying loopback peer IP (`127.0.0.1` / `::1` / `::ffff:127.0.0.1`), `X-HQ-Token` header (`timingSafeEqual`), `Sec-Fetch-Site` (`same-origin` or `none`), and `Origin` (`http://127.0.0.1:<port>` or `http://localhost:<port>`).
   - `GET /assets/*` validates normalized path containment strictly under `assets/` with an allowlisted MIME extension map.

---

## 7. Vendor Asset Size Budget (`assets/vendor/` & `< 1 MiB` Compliance)

All frontend runtime dependencies are bundled offline via `scripts/sync-vendor.mjs` (zero CDN/network fetches). To guarantee **every individual file in the plugin is `< 1 MiB`** (and total plugin `< 15 MiB`, `< 200` files):

| File | Purpose | Approx Size | `< 1 MiB` |
| --- | --- | --- | --- |
| `assets/vendor/sculta/edge.mjs` | Zero-dep Sculta WASM JS binding | ~19 KiB | Yes |
| `assets/vendor/sculta/sculta.wasm.gz` | Gzipped pure-Rust Sculta-3D v0.4.6 WASM (decompressed in-memory by worker & HTTP `/assets/vendor/sculta/sculta.wasm`) | ~521 KiB | Yes |
| `assets/vendor/three/three.core.min.js` | Minified Three.js r187 core | ~387 KiB | Yes |
| `assets/vendor/three/three.module.min.js` | Minified Three.js r187 WebGL ES module (rewritten to `./three.core.min.js`) | ~368 KiB | Yes |
| `assets/vendor/three/OrbitControls.js` | Three.js OrbitControls (rewritten to `./three.module.min.js`) | ~30 KiB | Yes |
| `assets/vendor/three/GLTFLoader.js` | Three.js GLTFLoader (rewritten to `./three.module.min.js` & local utils) | ~90 KiB | Yes |
| `assets/vendor/three/BufferGeometryUtils.js` | Three.js geometry chunk required by `GLTFLoader.js` | ~30 KiB | Yes |
| `assets/vendor/three/SkeletonUtils.js` | Three.js skeleton chunk required by `GLTFLoader.js` | ~15 KiB | Yes |

Total vendor size: **~1.46 MiB** across 8 files, max single file **~521 KiB** (`< 1 MiB`).

---

## 8. Scope Ledger

| # | Requirement / Feature | Source | Status |
| --- | --- | --- | --- |
| 1 | Repo hygiene (`0` CJK, `0` private hostnames/IPs/usernames, `GPL-3.0-or-later`, clean `.gitignore`) | Spec §1 | done |
| 2 | `scripts/sync-vendor.mjs` offline Three.js + Sculta WASM vendor bundle (every file `< 1 MiB`, zero CDN) | Spec §3, §1.1 | done |
| 3 | `orca-plugin.json`, `package.json`, `tsconfig.json`, valid `assets/icon.png` & `assets/cover.webp` | Spec §1 | done |
| 4 | `src/sculta-engine.ts`: WASM loader (`sculta.wasm.gz`), SHA-256 LRU cache, strict compile & `.glb`/`.stl`/`.step`/`.png`/`.svg` export | Spec §2 | done |
| 5 | `src/sculta-blueprints.ts`: All 13 watertight (`WT=ok`, `NM=0`) parametric `Sculta-Pipe` blueprints with Squad `accentRgb` | Spec §2 | done |
| 6 | `src/protocol.ts`: Complete shared TypeScript contracts & `orca` `PluginRequests` / `PluginPanelEvents` | Spec §3 | done |
| 7 | `src/telemetry.ts`: Multi-host fleet discovery, strict Bot-to-Worker attribution, CPU/RAM/Disk/GPU, Rex 1.0.1, RSI Eval, Ops Feed | Spec §4 | done |
| 8 | `src/orca-kernel.ts`: Path-jailed Bot `SOUL.md`/`MEMORY.md`/`memory/*.md`/`skills/`, Squad CRUD, Items, Chats, Worker control, Rex actions, LLM Wiki, MCP redaction & tools | Spec §4 | done |
| 9 | `src/worker.ts`: Orca worker lifecycle, all `hq3d.*` RPC handlers, Loopback Wall Server (`:19779`), SSE, `isTrustedLoopbackMutation`, `/favicon.ico` `204` | Spec §5 | done |
| 10 | `assets/app/scene3d.mjs`: Three.js PBR + `GLTFLoader` GeoFront Core, Squad-clustered dynamic Bot & Host rings, GPU resource disposal + `THREE.Timer`/`PCFShadowMap`, Plasma Conduits, `Y=+12.5` Knowledge Orbit, 3 Doctrines, Presets `1-5`/`F`, Raycasting, Context-Loss/WebGL fallback | Spec §6 / R1 | done |
| 11 | `assets/app/drawer.mjs` & `main.mjs` & `styles.css` & `panel.html`: Top HUD, 7-tab Tactical Drawer, edit-safe polling, `getBlueprintSource` + auto-preview Forge, Worker inspection, inline Squad rename, token scrubbing & CSP headers | Spec §6 / R1 | done |
| 12 | `src/worker.test.ts`: Comprehensive `node:test` coverage (13 blueprints, Forge export/64 KiB cap/rollback, CLI envelope/injection, path & pre-jail symlink safety, secret redaction, CSRF/token/CSP security, Squads/Wiki/Memory/Skills/MCP) | Spec §7 / R1 | done |
| 13 | Verification: `tsc --noEmit`, `npm test`, `orca plugin validate . --json`, `orca plugin check . --json`, `0` CJK / private-data / hardcoded-UUID grep, file size `< 1 MiB`, total `< 15 MiB`, commit & push | Spec §7 / R1 | done |
