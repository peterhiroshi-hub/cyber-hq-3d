# Cyber HQ 3D · Mecha Command OS

![Cyber HQ 3D · Mecha Command OS](./assets/cover.webp)

Standalone 3D Orca plugin (`v0.2.0`) powered by **`sculta-3d`** (pure-Rust headless 3D CAD WASM engine) and **Three.js Studio PBR**, unifying multi-host Orca fleet telemetry, Rex 1.0.1 War Room control, 3D Knowledge & Capability Orbital Stations (LLM Wiki, Memory, Skills, MCP), and full Orca-kernel Bot & Team management with a full **`Sculta CAD Studio`** workbench.

## Showcase

### Hybrid NERV x UC 3D Theater - Live Ops HUD, Host Carriers & Executive Brief
![Hybrid NERV x UC 3D Theater - Live Ops HUD, Host Carriers & Executive Brief](./assets/cover.webp)

### Gundam UC Doctrine - Studio PBR Mecha Hangar Close-Up & CAD Edges
![Gundam UC Doctrine - Studio PBR Mecha Hangar Close-Up & CAD Edges](./assets/screenshot-gundam.webp)

### Fleet & Ops Command Matrix - GPU/CPU Telemetry & Squads Grid
![Fleet & Ops Command Matrix - GPU/CPU Telemetry & Squads Grid](./assets/screenshot-eva.webp)

### Rex 1.0.1 War Room & OSC 7501 Cockpit - Live Terminal Streams & Arm Decisions
![Rex 1.0.1 War Room & OSC 7501 Cockpit - Live Terminal Streams & Arm Decisions](./assets/screenshot-rex.webp)

### Sculta CAD Studio - Pure-Rust WASM 3D PBR, Lint Critic & Multi-Format Export
![Sculta CAD Studio - Pure-Rust WASM 3D PBR, Lint Critic & Multi-Format Export](./assets/screenshot-forge.webp)

## Key Capabilities (`v0.2.0`)

- **4-View Command Workspace (Sidebar `544×1020` & Wallboard `1920×1080`)**:
  1. **3D Theater**: Interactive Three.js Studio PBR stage with procedural `PMREMGenerator` (`RoomEnvironment`) IBL lighting, `ACESFilmicToneMapping`, toggleable Sculta CAD crease edges, collapsible **Live Ops & Quick Actions** HUD card (active missions, 1-click Need Me / Rex Blocked actions, Host CPU/GPU/VRAM bars), floating compact camera pill (`All | Mecha | Hosts | Orbit | Tour | Fit | Edges | REC`), and **Contextual Inspector** (Executive Fleet Brief on Core selection).
  2. **Fleet & Ops**: 2D Tactical Matrix with Squad & Bot cards (2-line active task summaries, progress bars, 1-click `Open in Orca`), Host Carrier CPU/RAM/Disk/GPU/VRAM telemetry, Live Workers, Ops Feed, plus full **Manage Squads & Bots**, **LLM Wiki**, **Memory**, **Skills**, and **MCP** control views.
  3. **Rex War Room**: Multi-host Rex 1.0.1 interactive terminal launcher (`+ Term`), trimmed live block previews (`capture --trim`), OSC 7501 status badges, and 2-step armed `[Approve y] / [Deny n] / [Reply]` micro-decisions for `blocked` prompts.
  4. **Sculta CAD Studio**:
     - **3-Mode Viewport**: `3D Studio PBR` (IBL + CAD Edges + Wireframe + Turntable + Auto-Frame), `4-View Studio PNG` (`exportViewPngBytes`), and `SVG Blueprint` (`exportSceneSvg` dimensioned 1200×900 orthographic blueprint).
     - **Craftsmanship Critic & Feature Inspector**: `WT=ok / NM=0 / B=0 / Genus / Volume / Size`, Assembly Contact Graph (`FlushContact`, `NearGap`, `Disjoint`, `Intersecting`), wall thickness & cylindrical bore/boss detection (`session.features`), lint findings, and `sync:` staleness status.
     - **Copy-on-Write Transactions (`tx`)**: `Checkpoint`, `Undo`, `Rollback`, `Reset`, and `Strict` mode toggle.
     - **Preset Gallery & Multi-Format Export**: All 13 Fleet Mecha/Carrier/Knowledge blueprints plus classic Sculta industrial showcases (`5-Hole Steel Mounting Flange`, `Helical M12 Hex Bolt`, `Anodized Avionics Enclosure`), unit selector (`m | mm | cm | in`), `.glb`/`.step`/`.3mf`/`.stl`/`.obj`/`.png`/`.svg` exports, 1-click Fleet deploy, and built-in `Sculta-Pipe` language reference (`spec` / `specTopic`).
- **Craftsmanship-Verified `sculta-3d` Blueprints**: All 13 built-in blueprints and showcase presets are built with `def` macros, `loft`, `revolve`, `bevel`, `shell`, `cut`, `inst`, and `group`, and pass both `eval(..., { strict: true })` (`WT=ok`, `NM=0`, `B=0`) and `lint({ includeRawBox: false })` (`PART_INTERSECTION == 0`, `FLOATING_SHELL == 0`).
- **Spatial De-Cluttering & Spotlight Tracing**: Curved Squad Hangar Sectors, active-first label & glow hierarchy, aggregated Host Worker Drop Pods (`+N arch` badge), and hover/selection spotlight conduit tracing.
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
