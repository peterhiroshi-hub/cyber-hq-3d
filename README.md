# Cyber HQ 3D · Mecha Command OS

![Cyber HQ 3D · Mecha Command OS](./assets/cover.webp)

Standalone 3D Orca plugin (`v0.3.0` — **GeoFront Ascension**) powered by **`sculta-3d`** (pure-Rust headless 3D CAD WASM engine) and **Three.js Studio PBR**, unifying distinct physical **Squad Hangar Islands**, custom WebGL2 GLSL shaders (AT-Field hex barriers, GeoFront radar sweep, volumetric spotlights & plasma conduits), multi-host Orca fleet telemetry, Rex 1.0.1 War Room control, 3D Knowledge & Capability Orbital Stations (LLM Wiki, Memory, Skills, MCP), and full Orca-kernel Squad & Bot management with **`Sculta CAD Studio`**.

## Showcase

### GeoFront Ascension (Hybrid) - Armored Squad Hangar Islands, AT-Field Shaders & Executive Brief
![GeoFront Ascension (Hybrid) - Armored Squad Hangar Islands, AT-Field Shaders & Executive Brief](./assets/cover.webp)

### Gundam UC Doctrine - Folded Squad Crest Mode, Hangar Formation & Squad Inspector
![Gundam UC Doctrine - Folded Squad Crest Mode, Hangar Formation & Squad Inspector](./assets/screenshot-gundam.webp)

### Fleet & Ops Command Matrix - Collapsible Squad Dock Cards & Multi-Host GPU Telemetry
![Fleet & Ops Command Matrix - Collapsible Squad Dock Cards & Multi-Host GPU Telemetry](./assets/screenshot-eva.webp)

### Rex 1.0.1 War Room & OSC 7501 Cockpit - Trimmed Streams & Arm Decisions
![Rex 1.0.1 War Room & OSC 7501 Cockpit - Trimmed Streams & Arm Decisions](./assets/screenshot-rex.webp)

### Sculta CAD Studio - Watertight GeoFront Squad Beacon (4 FlushContacts, 0 Warnings)
![Sculta CAD Studio - Watertight GeoFront Squad Beacon (4 FlushContacts, 0 Warnings)](./assets/screenshot-forge.webp)

## Key Capabilities (`v0.3.0`)

- **Physical Squad Hangar Islands & Commander Podiums**: Each non-empty Squad occupies an independent angular-partitioned octagonal armored island with a raised gold **Commander Podium** (`leaderBotId`), crescent member bays, floating **`squad-beacon`** crest pylon, per-Squad **Fold Idle / Expand All** flagship crest collapse (`0.32s` cubic ease), and smart FOV-aware camera framing (`focusSquad`).
- **Custom WebGL2 GLSL Tactical Shaders**:
  - **Hexagonal AT-Field Barrier Dome**: Stereographic hex lattice with Fresnel edge glow and urgency-driven color interpolation (Cyan -> Amber -> Crimson) for MAGI Core and Squad Islands.
  - **GeoFront Tactical Radar Floor**: Derivative-aware concentric range rings, 12-spoke compass grid, rotating radar sweep, and instanced under-island energy pools.
  - **Volumetric Spotlights & Direct Squad-to-Host Conduits**: Additive spotlight cones and high-speed directional plasma pulses aggregating live `(squadId, hostId)` activity with bounded link budgets.
- **Deterministic Semantic Squad Clustering**: 7-priority reconciliation (`manualBotIds` -> explicit Orca Groups -> `copilot` Command Wing -> Unicode-safe `isCreativeRole()` to `VideoStudio` / `Creative Studio` -> normalized group-prefix token match -> shared multi-bot prefix -> `Operations Reserve`) with v0.2.0 migration, stable `leaderBotId` ranking, and strict `< 200 KiB` panel push + `192 KiB` chunked model transport.
- **Squad-First 2D Cockpit & Compact Rail**: Shared collapsible **Squad Dock Cards** across **Fleet & Ops**, **Inspector -> Squads**, and **Live Ops HUD** (with inline Squad Broadcast & Assign Bot composers that preserve drafts across background polls), plus a persistent 2-column **Compact Squad Rail** and collision-free label hierarchy for `544×1020` sidebars.
- **4-View Command Workspace (Sidebar `544×1020` & Wallboard `1920×1080`)**:
  1. **3D Theater**: Interactive Three.js Studio PBR stage with procedural `PMREMGenerator` (`RoomEnvironment`) IBL lighting, `ACESFilmicToneMapping`, toggleable Sculta CAD crease edges, collapsible **Live Ops & Quick Actions** HUD, **Fold Idle / Expand All** controls, floating camera pill (`All | Mecha | Hosts | Orbit | Tour | Fit | Edges | REC`), and **Contextual Inspector**.
  2. **Fleet & Ops**: Squad-first Command Dock, Attention Desk, Host Carrier CPU/RAM/Disk/GPU/VRAM telemetry, Live Workers, Ops Feed, plus **Manage Squads & Bots**, **LLM Wiki**, **Memory**, **Skills**, and **MCP** control views.
  3. **Rex War Room**: Multi-host Rex 1.0.1 interactive terminal launcher (`+ Term`), trimmed live block previews (`capture --trim`), OSC 7501 status badges, and 2-step armed `[Approve y] / [Deny n] / [Reply]` micro-decisions for `blocked` prompts.
  4. **Sculta CAD Studio**: `3D Studio PBR`, `4-View Studio PNG`, `SVG Blueprint`, Craftsmanship Critic & Feature Inspector, Copy-on-Write Transactions (`tx`), all 14 fleet blueprints + 3 industrial showcase presets, multi-format export, and built-in `Sculta-Pipe` language reference.
- **Craftsmanship-Verified `sculta-3d` Blueprints**: All 14 built-in blueprints (including the 14th `squad-beacon` assembly with 4 exact `FlushContact` joints) and 3 showcase presets pass `eval(..., { strict: true })` (`WT=ok`, `NM=0`, `B=0`) and `lint({ includeRawBox: true })`.
- **Security Hardening**: Zero shell string interpolation (`execFile` argv arrays only), `--` flag-injection guards, canonical `realpath` jails on Bot directories, fail-closed secret redaction (`***REDACTED***`), and loopback CSRF + constant-time `X-HQ-Token` protection on the Fullscreen Command Wall (`:19779`).

## Installation

Install directly from GitHub via the Orca CLI or from the **Orca Plugin Marketplace**:

```bash
orca plugin install peterhiroshi-hub/cyber-hq-3d
```

Once enabled, open the **Cyber HQ 3D** panel in the Orca sidebar or launch the Fullscreen 3D Command Wall (`Wallboard` button or `Cyber HQ 3D: Open Fullscreen 3D Command Wall`).

## Keyboard Shortcuts

- `[1]`–`[4]`: Camera presets (`All`, `Mecha`, `Hosts`, `Orbit`)
- `[5]`: Toggle cinematic Auto-Tour
- `[F]`: Focus / Fit selected node
- `[K]`: Open Commander Intent & Host Probe modal
- `[W]`: Switch to Rex War Room
- `[M]`: Switch to Sculta CAD Studio
- `[T]`: Cycle visual doctrine (`Hybrid` -> `Gundam` -> `EVA`)
- `[R]`: Force fleet & telemetry refresh
- `[?]`: Open Quick-Start Guide & Color Legend

## Changelog

### v0.3.0 ("GeoFront Ascension")
- Replaced continuous circular bot placement in `Scene3D` with angular-partitioned **Physical Squad Hangar Islands**, elevated gold **Commander Podiums**, crescent crew bays, floating **`squad-beacon`** pylons (14th Sculta-3D blueprint with 4 exact `FlushContact` joints), per-Squad **Fold Idle / Expand All** crest collapse, and `ResourceScope` lifecycle disposal.
- Added 3 custom WebGL2/SwiftShader-safe GLSL `ShaderMaterial` pipelines: hexagonal **AT-Field Barrier Domes**, **GeoFront Tactical Radar Floor** + instanced under-island pools, and **Volumetric Squad Spotlights & Direct Squad-to-Host Conduits**.
- Unified 7-priority deterministic semantic Squad clustering (`manualBotIds`, explicit Orca Groups, `copilot`-only `Command Wing`, Unicode-safe `isCreativeRole()` -> `VideoStudio` / `Creative Studio`, token-bounded group prefixes, multi-bot prefixes, `Operations Reserve`), `enrichSquads()` leader/count derivation, and strict `< 200 KiB` panel snapshots + `192 KiB` chunked model delivery (`hq3d.getModelChunk`).
- Built shared collapsible **Squad Dock Cards** across **Fleet & Ops**, **Inspector -> Squads**, and **Live Ops HUD**, plus a 2-column **Compact Squad Rail** and non-overlapping label collision solver for `544×1020` sidebars.

### v0.2.0
- Fixed Orca sidebar panel GLB loading reliability (pre-warmed Sculta WASM engine, bounded RPC concurrency queue, exponential retry + loopback HTTP fallback, wireframe loading beacon instead of permanent diamond fallbacks).
- Fixed multi-source Host discovery (`environment list`, `host list`, `bot list` clients, Rex hosts, SSH/relay config) and active Bot working detection (`worktree ps` home/child agents, `bot work list` dispatches, Rex OSC `working` blocks).
- Rebuilt all 13 built-in `Sculta-Pipe` blueprints + 3 industrial showcase presets to pass `strict: true` and `lint({ includeRawBox: false })` with zero intersections or floating shells.
- Added procedural `PMREMGenerator` (`RoomEnvironment`) Studio IBL, `ACESFilmicToneMapping`, toggleable CAD crease edges, Squad Hangar Sectors, active-first visual hierarchy, Worker Pod aggregation, and spotlight conduit tracing.
- Redesigned UI into a clean 2-tier header + 4 explicit workspace views (`3D Theater`, `Fleet & Ops`, `Rex War Room`, `Sculta CAD Studio`), collapsible Live Ops HUD, Executive Fleet Brief, `Help [?]` guide, and full `Sculta CAD Studio` (`lint`, `features`, `tx`, `quad png`, `svg`, `3mf`/`obj`, `spec`).
- Added client-side `themeSeq` race guard for doctrine switching and explicit `\r`/`\0` validation tests for `isValidBotName`.

### v0.1.0
- Initial public release of **Cyber HQ 3D · Mecha Command OS**.

## Development & Verification

```bash
npm install
npm run sync:vendor
npm run typecheck
npm test
npm run validate
```

## Attribution & License

- **3D CAD Engine**: Built with [`sculta-3d`](https://github.com/wrong-nebula/sculta) (`wrong-nebula/sculta`, `GPL-3.0-or-later`).
- **Host Platform**: Built for [`Orca`](https://github.com/stablyai/orca) (`stablyai/orca`).
- **3D Renderer**: Built with [`Three.js`](https://threejs.org/) (`MIT`), bundled offline under `assets/vendor/three/`.
- **License**: `GPL-3.0-or-later` (see [LICENSE](./LICENSE)).
