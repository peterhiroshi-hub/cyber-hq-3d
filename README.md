# Cyber HQ 3D · Mecha Command OS

![Cyber HQ 3D · Mecha Command OS](./assets/cover.webp)

Standalone 3D Orca plugin (`v0.1.0`) powered by **`sculta-3d`** (pure-Rust headless 3D CAD WASM engine) and **Three.js PBR WebGL**, unifying multi-host Orca fleet telemetry, Rex 1.0.1 War Room control, 3D Knowledge & Capability Orbital Stations (LLM Wiki, Memory, Skills, MCP), and full Orca-kernel Bot & Team management with an interactive `Sculta-Pipe` 3D Mecha Forge.

## Showcase

### Gundam UC Doctrine — Mecha Hangar Close-Up & Psycho-Frame Telemetry
![Gundam UC Doctrine — Mecha Hangar Close-Up & Psycho-Frame Telemetry](./assets/screenshot-gundam.webp)

### EVA NERV Doctrine — Central Dogma Alert Grid & Bots/Teams Squad Manager
![EVA NERV Doctrine — Central Dogma Alert Grid & Bots/Teams Squad Manager](./assets/screenshot-eva.webp)

### Sculta-Pipe 3D Mecha Forge — Sub-10ms Pure-Rust WASM CAD & Live GLB/STL/STEP Export
![Sculta-Pipe 3D Mecha Forge — Sub-10ms Pure-Rust WASM CAD & Live GLB/STL/STEP Export](./assets/screenshot-forge.webp)

## Key Capabilities

- **Real-Time Parametric 3D CAD (`sculta-3d` WASM)**: Compiles 13 watertight (`WT=ok`, `NM=0`) `Sculta-Pipe` CAD blueprints (`gundam-command`, `gundam-assault`, `eva-unit-01`, `eva-unit-00`, `orbital-support`, `nerv-magi-core`, `ramiel-octahedron`, `host-carrier`, `worker-pod`, `wiki-spire`, `memory-cube`, `skill-cartridge`, `mcp-pylon`) into Squad-tinted `.glb` binaries with SHA-256 caching.
- **3D Gundam × EVA GeoFront Theater (`Three.js PBR`)**:
  - **Center**: NERV Central Dogma + MAGI Triad + crystalline Ramiel core + Psycho-Frame ring + hexagonal shader floor + AT-Field containment dome on `NEED ME` alerts.
  - **Dynamic Inner Bot Mecha Ring (`R >= 14`)**: Squad-grouped Catapult Platforms and animated Bot Mechas wearing Gundam×EVA mixed chassis livery, thruster glow, and projected tactical nameplates.
  - **Dynamic Outer Compute Carrier Ring (`R >= 26`)**: Multi-host Compute Carrier Fortresses with 5 real-time 3D telemetry columns (`CPU`, `RAM`, `DISK`, `GPU`, `VRAM`), Rex halos, and active-first orbiting Worker Drop Pods.
  - **3D Plasma Beam Conduits**: Elevated cubic-Bezier conduits linking Bots to strictly attributed Worker Pods.
  - **Diagonal High-Orbit Knowledge Stations (`Y = +10`)**: Non-occluding diagonal stations for **LLM Wiki**, **Memory Vault**, **Skills Armory**, and **MCP Reactor Grid**.
  - **3 Visual Doctrines (`[T]`)**: 0ms optimistic switching across `HYBRID NERV×UC`, `GUNDAM UC`, and `EVA NERV`, plus camera presets `[1]–[5]` and `[F]`.
- **7-Tab Tactical Command Drawer**:
  1. `INSPECT & CONTROL` — Deep Bot/Host/Worker/Core inspection, path-jailed `SOUL.md` editor (`.bak` backup), live chats + `[OPEN IN ORCA]`, handoff/question dispatch, Item tracking, `[+ REX TERM]`, Worker inspection & 2-step stop.
  2. `BOTS & TEAMS` — Squad CRUD, 12-color + `#RRGGBB` palette, mecha chassis assignment, `[+ PROPOSE BOT]`, and Squad broadcast.
  3. `LLM WIKI` — Notion LLM Wiki tree/read/search/lint/log browser via `llm-wiki`.
  4. `MEMORY` — Cross-bot `MEMORY.md` (20-line budget meter) + `memory/*.md` viewer, search, dated append, and safe `forget`.
  5. `SKILLS` — Installed, global, and per-Bot skills catalog + path-jailed custom `SKILL.md` authoring.
  6. `MCP` — Global and per-Bot MCP Reactor Grid with strict secret redaction (`***REDACTED***`) and `add`/`rm`/`connect`.
  7. `SCULTA FORGE` — Live `Sculta-Pipe` editor, strict WASM compile diagnostics, auto-compiled Three.js preview, Squad/Bot mesh deploy, and `.glb`/`.stl`/`.step`/`.png`/`.svg` export.
- **Security Hardening**: Zero shell string interpolation (`execFile` argv arrays only), canonical `realpath` jails on Bot directories, secret pattern redaction & write rejection, and loopback CSRF + constant-time `X-HQ-Token` protection on the Fullscreen Command Wall (`:19779`).

## Installation

Install directly from GitHub via the Orca CLI or from the **Orca Plugin Marketplace**:

```bash
orca plugin install peterhiroshi-hub/cyber-hq-3d
```

Once enabled, open the **Cyber HQ 3D** panel in the Orca sidebar or launch the Fullscreen 3D Command Wall (`Cyber HQ 3D: Open Fullscreen 3D Command Wall`).

## Keyboard Shortcuts

- `[1]`–`[5]`: Switch 3D camera presets (`Overview`, `Hangar`, `Core`, `Hosts`, `Orbit`)
- `[F]`: Auto-fit camera to frame the active fleet radius
- `[T]`: Cycle visual doctrine (`HYBRID` -> `GUNDAM` -> `EVA`) instantaneously
- `[R]`: Force fleet & telemetry refresh
- `[W]`: Open Fullscreen 3D Command Wall in browser

## Changelog

### v0.1.0
- Initial public release of **Cyber HQ 3D · Mecha Command OS**.
- Added offline bundled `sculta-3d` WASM CAD compiler + `Three.js r187` PBR GeoFront Command Stage with 13 watertight `Sculta-Pipe` blueprints (`WT=ok`, `NM=0`).
- Added full Cyber HQ Radar & Rex 1.0.1 multi-host telemetry, dynamic multi-Squad clustering, and 3D Knowledge & Capability Orbital Stations (`LLM Wiki`, `Memory`, `Skills`, `MCP`).
- Added Orca-kernel 7-tab Tactical Command Drawer, interactive `Sculta-Pipe` 3D Mecha Forge, and hardened loopback Command Wall (`:19779`).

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
