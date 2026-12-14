export type BlueprintId =
  | 'gundam-command'
  | 'gundam-assault'
  | 'eva-unit-01'
  | 'eva-unit-00'
  | 'orbital-support'
  | 'nerv-magi-core'
  | 'ramiel-octahedron'
  | 'host-carrier'
  | 'worker-pod'
  | 'wiki-spire'
  | 'memory-cube'
  | 'skill-cartridge'
  | 'mcp-pylon'

export type BlueprintCategory = 'mecha' | 'core' | 'host' | 'worker' | 'knowledge'

export interface ScultaBlueprintMeta {
  id: BlueprintId
  name: string
  category: BlueprintCategory
  description: string
  defaultAccentHex: string
}

export const SCULTA_BLUEPRINTS: readonly ScultaBlueprintMeta[] = [
  {
    id: 'gundam-command',
    name: 'RX-00 Command Mobile Suit',
    category: 'mecha',
    description: 'Flagship Gundam command suit with twin V-fin crest, psycho-frame chest, dual shoulder pauldrons, thruster pack & 6 fin-funnels',
    defaultAccentHex: '#00f0ff'
  },
  {
    id: 'gundam-assault',
    name: 'FA-78 Heavy Assault MS',
    category: 'mecha',
    description: 'Heavy delivery mobile suit with armored torso, twin dorsal beam cannons, tower shield & beam rifle',
    defaultAccentHex: '#38bdf8'
  },
  {
    id: 'eva-unit-01',
    name: 'EVA-01 Test Frame',
    category: 'mecha',
    description: 'EVA-01 armored frame with signature tall angular shoulder pylons, horn crest, rib plates & dorsal entry plug',
    defaultAccentHex: '#9d4edd'
  },
  {
    id: 'eva-unit-00',
    name: 'EVA-00 Optical Recon Unit',
    category: 'mecha',
    description: 'EVA-00 QA/recon frame with cyclops dome sensor head, asymmetric shoulder pylon & targeting array',
    defaultAccentHex: '#ff9900'
  },
  {
    id: 'orbital-support',
    name: 'EWAC Orbital Support Mecha',
    category: 'mecha',
    description: 'Product/release support unit with dorsal hexagonal AWACS radar radome & twin swept stabilizer wings',
    defaultAccentHex: '#00ff9d'
  },
  {
    id: 'nerv-magi-core',
    name: 'NERV Central Dogma + MAGI Triad',
    category: 'core',
    description: 'Inverted Central Dogma stepped pyramid, hexagonal command dais & 3 MAGI supercomputer monoliths',
    defaultAccentHex: '#ff6b00'
  },
  {
    id: 'ramiel-octahedron',
    name: 'Ramiel Crystalline Core',
    category: 'core',
    description: 'Crystalline beveled octahedron angel core inside nested gyroscopic containment rings',
    defaultAccentHex: '#00d4ff'
  },
  {
    id: 'host-carrier',
    name: 'Orbital Compute Carrier',
    category: 'host',
    description: 'Multi-host server fortress with radial GPU heatsink fins, dual fusion reactors & worker launch deck',
    defaultAccentHex: '#22d3ee'
  },
  {
    id: 'worker-pod',
    name: 'Mobile Armor Drop Pod',
    category: 'worker',
    description: 'Autonomous worker drop pod capsule with 3 radial stabilizer fins & forward telemetry eye',
    defaultAccentHex: '#00ff88'
  },
  {
    id: 'wiki-spire',
    name: 'LLM Wiki Archive Spire',
    category: 'knowledge',
    description: 'Crystalline hexagonal knowledge monolith spire with orbiting index halo',
    defaultAccentHex: '#38bdf8'
  },
  {
    id: 'memory-cube',
    name: 'Neural Memory Vault Cube',
    category: 'knowledge',
    description: 'Interlocking beveled memory lattice vault surrounding a luminous core',
    defaultAccentHex: '#a77bff'
  },
  {
    id: 'skill-cartridge',
    name: 'Tactical Skill Cartridge',
    category: 'knowledge',
    description: 'Modular notched skill ROM cartridge with gold edge-connector array',
    defaultAccentHex: '#10b981'
  },
  {
    id: 'mcp-pylon',
    name: 'MCP Reactor Relay Pylon',
    category: 'knowledge',
    description: 'Hexagonal energy relay pylon with toroidal flux coils & emitter tip',
    defaultAccentHex: '#f59e0b'
  }
] as const

export function isValidBlueprintId(id: string): id is BlueprintId {
  return SCULTA_BLUEPRINTS.some((b) => b.id === id)
}

export function hexToNormalizedRgb(hex?: string | null): [number, number, number] {
  const clean = String(hex || '').trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [0.0, 0.94, 1.0]
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  return [Number(r.toFixed(3)), Number(g.toFixed(3)), Number(b.toFixed(3))]
}

function rgbTuple(rgb: [number, number, number], scale = 1): string {
  const clamp = (v: number) => Math.max(0.02, Math.min(1, v * scale)).toFixed(3)
  return `(${clamp(rgb[0])}, ${clamp(rgb[1])}, ${clamp(rgb[2])})`
}

export function renderBlueprintScript(id: BlueprintId, accentHex?: string | null): string {
  const meta = SCULTA_BLUEPRINTS.find((b) => b.id === id)
  const rgb = hexToNormalizedRgb(accentHex || meta?.defaultAccentHex || '#00f0ff')
  const acc = rgbTuple(rgb, 1)
  const emi = rgbTuple(rgb, 0.95)

  switch (id) {
    case 'gundam-command':
      return `
frame = box(0.28, 0.20, 0.72, at=(-0.22, 0, 0.36))
  | add(box(0.28, 0.20, 0.72, at=(0.22, 0, 0.36)))
  | add(box(0.70, 0.34, 0.28, at=(0, 0, 0.86)))
  | add(box(0.46, 0.28, 0.42, at=(0, 0, 1.20)))
  | add(box(0.18, 0.22, 0.54, at=(-0.64, 0, 1.24)))
  | add(box(0.18, 0.22, 0.54, at=(0.64, 0, 1.24)))
  | bevel(sharp, 0.02)
  | mat("gunmetal", color=(0.18, 0.22, 0.28), metallic=0.80, roughness=0.35)

armor = box(0.32, 0.28, 0.20, at=(-0.22, 0.04, 0.10))
  | add(box(0.32, 0.28, 0.20, at=(0.22, 0.04, 0.10)))
  | add(box(0.30, 0.26, 0.42, at=(-0.22, 0.02, 0.48)))
  | add(box(0.30, 0.26, 0.42, at=(0.22, 0.02, 0.48)))
  | add(box(0.34, 0.32, 0.32, at=(0, 0.02, 1.78)))
  | add(box(0.56, 0.44, 0.42, at=(0, -0.34, 1.32)))
  | bevel(sharp, 0.025)
  | mat("white_armor", color=(0.90, 0.93, 0.97), metallic=0.32, roughness=0.28)

accent_armor = box(0.76, 0.42, 0.42, at=(0, 0.02, 1.34))
  | add(extrude2d([(-0.48,-0.22),(-0.88,-0.22),(-0.96,0.22),(-0.42,0.22)], 1.42, 1.72))
  | add(extrude2d([(0.48,-0.22),(0.88,-0.22),(0.96,0.22),(0.42,0.22)], 1.42, 1.72))
  | bevel(sharp, 0.02)
  | mat("squad_accent", color=${acc}, metallic=0.58, roughness=0.25)

vfin = extrude2d([(0,0),(0.55,0.24),(0.50,0.31),(0,0.09),(-0.50,0.31),(-0.55,0.24)], 0.0, 0.05)
  | rot(90, 0, 0)
  | move(0, 0.20, 1.88)
  | mat("gold_vfin", color=(0.96, 0.78, 0.22), metallic=0.88, roughness=0.20)

visor = box(0.24, 0.08, 0.09, at=(0, 0.18, 1.77))
  | add(box(0.26, 0.08, 0.14, at=(0, 0.22, 1.38)))
  | mat("psycho_visor", color=${acc}, metallic=0.2, roughness=0.1, emissive=${emi}, emissive_strength=2.2)

funnels = box(0.08, 0.16, 0.56, at=(-0.92, -0.38, 1.66))
  | add(box(0.08, 0.16, 0.56, at=(-1.06, -0.44, 1.54)))
  | add(box(0.08, 0.16, 0.56, at=(-1.20, -0.50, 1.42)))
  | add(box(0.08, 0.16, 0.56, at=(0.92, -0.38, 1.66)))
  | add(box(0.08, 0.16, 0.56, at=(1.06, -0.44, 1.54)))
  | add(box(0.08, 0.16, 0.56, at=(1.20, -0.50, 1.42)))
  | bevel(sharp, 0.01)
  | mat("fin_funnels", color=${acc}, metallic=0.65, roughness=0.22, emissive=${emi}, emissive_strength=0.6)
`.trim()

    case 'gundam-assault':
      return `
chassis = box(0.32, 0.24, 0.74, at=(-0.24, 0, 0.37))
  | add(box(0.32, 0.24, 0.74, at=(0.24, 0, 0.37)))
  | add(box(0.76, 0.38, 0.30, at=(0, 0, 0.88)))
  | add(box(0.68, 0.44, 0.52, at=(0, 0, 1.32)))
  | add(box(0.24, 0.24, 0.58, at=(-0.68, 0, 1.24)))
  | add(box(0.24, 0.24, 0.58, at=(0.68, 0, 1.24)))
  | add(box(0.36, 0.34, 0.32, at=(0, 0.02, 1.76)))
  | bevel(sharp, 0.02)
  | mat("heavy_frame", color=(0.22, 0.26, 0.33), metallic=0.78, roughness=0.32)

heavy_plate = box(0.86, 0.50, 0.46, at=(0, 0.04, 1.36))
  | add(box(0.42, 0.36, 0.32, at=(-0.72, 0, 1.56)))
  | add(box(0.42, 0.36, 0.32, at=(0.72, 0, 1.56)))
  | add(extrude2d([(-0.18,-0.55),(0.18,-0.55),(0.24,0.55),(-0.24,0.55)], -0.05, 0.05) | rot(0, 90, 0) | move(-0.92, 0.16, 1.22))
  | bevel(sharp, 0.02)
  | mat("assault_armor", color=${acc}, metallic=0.62, roughness=0.28)

cannons = cyl(0.08, 0.88, axis=y, at=(-0.30, 0.08, 1.76))
  | add(cyl(0.08, 0.88, axis=y, at=(0.30, 0.08, 1.76)))
  | add(cyl(0.06, 0.82, axis=y, at=(0.72, 0.42, 1.08)))
  | add(box(0.14, 0.40, 0.16, at=(0.72, 0.22, 1.06)))
  | mat("beam_ordnance", color=(0.76, 0.80, 0.86), metallic=0.88, roughness=0.22)

visor = box(0.24, 0.08, 0.10, at=(0, 0.18, 1.76))
  | add(cyl(0.05, 0.08, axis=y, at=(-0.30, 0.53, 1.76)))
  | add(cyl(0.05, 0.08, axis=y, at=(0.30, 0.53, 1.76)))
  | mat("beam_glow", color=${acc}, metallic=0.2, roughness=0.1, emissive=${emi}, emissive_strength=2.3)
`.trim()

    case 'eva-unit-01':
      return `
body = box(0.20, 0.18, 0.86, at=(-0.18, 0, 0.43))
  | add(box(0.20, 0.18, 0.86, at=(0.18, 0, 0.43)))
  | add(loft([(0.82, [(-0.22,-0.14),(0.22,-0.14),(0.22,0.14),(-0.22,0.14)]), (1.56, [(-0.36,-0.20),(0.36,-0.20),(0.36,0.20),(-0.36,0.20)])]))
  | add(box(0.14, 0.14, 0.62, at=(-0.50, 0, 1.24)))
  | add(box(0.14, 0.14, 0.62, at=(0.50, 0, 1.24)))
  | add(box(0.26, 0.40, 0.28, at=(0, 0.06, 1.78)))
  | add(cyl(0.10, 0.58, at=(0, -0.22, 1.44)) | rot(-18, 0, 0))
  | bevel(sharp, 0.015)
  | mat("eva_obsidian", color=(0.12, 0.10, 0.18), metallic=0.55, roughness=0.30)

pylons = extrude2d([(-0.44,-0.16),(-0.62,-0.16),(-0.74,0.18),(-0.46,0.18)], 1.48, 2.32)
  | add(extrude2d([(0.44,-0.16),(0.62,-0.16),(0.74,0.18),(0.46,0.18)], 1.48, 2.32))
  | add(box(0.56, 0.34, 0.22, at=(0, 0.02, 1.46)))
  | add(extrude2d([(-0.04,0),(0.04,0),(0.02,0.44),(-0.02,0.44)], -0.03, 0.03) | rot(72, 0, 0) | move(0, 0.24, 1.88))
  | bevel(sharp, 0.018)
  | mat("eva_armor", color=${acc}, metallic=0.60, roughness=0.25)

nerv_trim = box(0.22, 0.06, 0.08, at=(0, 0.25, 1.78))
  | add(box(0.12, 0.06, 0.64, at=(-0.56, 0.04, 1.92)))
  | add(box(0.12, 0.06, 0.64, at=(0.56, 0.04, 1.92)))
  | add(box(0.46, 0.06, 0.08, at=(0, 0.20, 1.46)))
  | mat("eva_neon", color=(0.64, 1.0, 0.08), metallic=0.2, roughness=0.1, emissive=(0.64, 1.0, 0.08), emissive_strength=2.2)
`.trim()

    case 'eva-unit-00':
      return `
frame = box(0.20, 0.18, 0.84, at=(-0.18, 0, 0.42))
  | add(box(0.20, 0.18, 0.84, at=(0.18, 0, 0.42)))
  | add(loft([(0.80, [(-0.22,-0.14),(0.22,-0.14),(0.22,0.14),(-0.22,0.14)]), (1.54, [(-0.34,-0.20),(0.34,-0.20),(0.34,0.20),(-0.34,0.20)])]))
  | add(box(0.15, 0.15, 0.58, at=(-0.48, 0, 1.22)))
  | add(box(0.15, 0.15, 0.58, at=(0.48, 0, 1.22)))
  | add(cyl(0.10, 0.52, at=(0, -0.22, 1.42)) | rot(-15, 0, 0))
  | bevel(sharp, 0.015)
  | mat("eva00_frame", color=(0.16, 0.18, 0.22), metallic=0.60, roughness=0.34)

armor = sphere(0.22, at=(0, 0.02, 1.76))
  | add(box(0.62, 0.34, 0.26, at=(0, 0.02, 1.42)))
  | add(extrude2d([(-0.42,-0.15),(-0.60,-0.15),(-0.70,0.16),(-0.42,0.16)], 1.46, 2.20))
  | add(box(0.26, 0.26, 0.24, at=(0.48, 0, 1.54)))
  | bevel(sharp, 0.015)
  | mat("eva00_armor", color=${acc}, metallic=0.52, roughness=0.26)

optic = cyl(0.11, 0.10, axis=y, at=(0, 0.19, 1.76))
  | add(box(0.08, 0.08, 0.32, at=(-0.54, 0.04, 1.92)))
  | mat("cyclops_eye", color=${acc}, metallic=0.25, roughness=0.1, emissive=${emi}, emissive_strength=2.5)
`.trim()

    case 'orbital-support':
      return `
fuselage = box(0.24, 0.20, 0.68, at=(-0.22, 0, 0.34))
  | add(box(0.24, 0.20, 0.68, at=(0.22, 0, 0.34)))
  | add(box(0.76, 0.44, 0.56, at=(0, 0, 1.06)))
  | add(box(0.32, 0.30, 0.28, at=(0, 0.04, 1.54)))
  | add(cyl(0.14, 0.40, at=(-0.30, -0.30, 1.10)))
  | add(cyl(0.14, 0.40, at=(0.30, -0.30, 1.10)))
  | bevel(sharp, 0.02)
  | mat("awacs_hull", color=(0.24, 0.30, 0.39), metallic=0.72, roughness=0.30)

wings = extrude2d([(-0.36,-0.18),(-1.32,-0.46),(-1.26,-0.12),(-0.36,0.10)], 1.24, 1.32)
  | add(extrude2d([(0.36,-0.18),(1.32,-0.46),(1.26,-0.12),(0.36,0.10)], 1.24, 1.32))
  | add(cyl(0.68, 0.14, segs=6, at=(0, -0.06, 1.88)))
  | add(cyl(0.10, 0.32, at=(0, -0.06, 1.66)))
  | bevel(sharp, 0.015)
  | mat("awacs_accent", color=${acc}, metallic=0.58, roughness=0.24)

radome_ring = torus(0.68, 0.04, at=(0, -0.06, 1.88))
  | add(box(0.24, 0.08, 0.09, at=(0, 0.19, 1.54)))
  | mat("awacs_radar", color=${acc}, metallic=0.25, roughness=0.1, emissive=${emi}, emissive_strength=2.2)
`.trim()

    case 'nerv-magi-core':
      return `
dais = cyl(2.2, 0.32, segs=6, z0=0.0)
  | add(cyl(1.6, 0.24, segs=6, z0=0.32))
  | bevel(outer_rim, 0.04)
  | mat("dogma_dais", color=(0.10, 0.13, 0.18), metallic=0.75, roughness=0.30)

pyramid = loft([(0.56, [(-0.30,-0.30),(0.30,-0.30),(0.30,0.30),(-0.30,0.30)]), (2.30, [(-1.35,-1.35),(1.35,-1.35),(1.35,1.35),(-1.35,1.35)])])
  | bevel(sharp, 0.03)
  | mat("nerv_pyramid", color=(0.15, 0.18, 0.24), metallic=0.68, roughness=0.28)

magi_triad = box(0.62, 0.24, 1.45, at=(0, 1.25, 1.28))
  | add(box(0.62, 0.24, 1.45, at=(-1.08, -0.62, 1.28)) | rot(0, 0, 120))
  | add(box(0.62, 0.24, 1.45, at=(1.08, -0.62, 1.28)) | rot(0, 0, -120))
  | bevel(sharp, 0.025)
  | mat("magi_monolith", color=(0.20, 0.24, 0.30), metallic=0.82, roughness=0.22)

glyphs = torus(1.90, 0.04, at=(0, 0, 0.58))
  | add(box(0.42, 0.26, 0.12, at=(0, 1.25, 1.75)))
  | add(box(0.42, 0.26, 0.12, at=(-1.08, -0.62, 1.75)) | rot(0, 0, 120))
  | add(box(0.42, 0.26, 0.12, at=(1.08, -0.62, 1.75)) | rot(0, 0, -120))
  | mat("magi_amber", color=${acc}, metallic=0.30, roughness=0.12, emissive=${emi}, emissive_strength=2.4)
`.trim()

    case 'ramiel-octahedron':
      return `
crystal = cone(1.05, 0.04, 1.25, z0=1.25)
  | add(cone(0.04, 1.05, 1.25, z0=0.0))
  | bevel(sharp, 0.02)
  | mat("ramiel_crystal", color=${acc}, metallic=0.88, roughness=0.08, emissive=${emi}, emissive_strength=1.2)

rings = torus(1.48, 0.04, at=(0, 0, 1.25))
  | add(torus(1.68, 0.035, at=(0, 0, 1.25)) | rot(55, 25, 0))
  | add(torus(1.86, 0.03, at=(0, 0, 1.25)) | rot(-45, 40, 20))
  | mat("containment_rings", color=(0.82, 0.90, 0.98), metallic=0.92, roughness=0.15)
`.trim()

    case 'host-carrier':
      return `
hull = box(2.6, 1.6, 0.85, z0=0.0)
  | add(box(1.8, 1.1, 0.55, z0=0.85))
  | bevel(sharp, 0.04)
  | mat("carrier_hull", color=(0.14, 0.19, 0.27), metallic=0.80, roughness=0.32)

heatsinks = box(0.10, 1.35, 0.46, at=(-1.0, 0, 1.08))
  | pattern_linear(9, step=(0.25, 0, 0))
  | mat("gpu_fins", color=(0.30, 0.36, 0.45), metallic=0.88, roughness=0.22)

reactors = pipe(0.28, 0.16, 1.05, at=(-0.85, -0.52, 0.90))
  | add(pipe(0.28, 0.16, 1.05, at=(0.85, -0.52, 0.90)))
  | mat("reactor_stack", color=(0.24, 0.28, 0.36), metallic=0.82, roughness=0.26)

deck_strip = box(2.46, 0.12, 0.10, at=(0, 0.80, 0.42))
  | add(cyl(0.14, 0.92, at=(-0.85, -0.52, 0.92)))
  | add(cyl(0.14, 0.92, at=(0.85, -0.52, 0.92)))
  | mat("carrier_beacon", color=${acc}, metallic=0.3, roughness=0.1, emissive=${emi}, emissive_strength=2.2)
`.trim()

    case 'worker-pod':
      return `
capsule = revolve([(0.01,0.0),(0.38,0.18),(0.46,0.58),(0.42,1.02),(0.24,1.32),(0.01,1.42)], segs=24)
  | mat("pod_shell", color=(0.18, 0.22, 0.28), metallic=0.75, roughness=0.28)

fins = box(0.08, 0.42, 0.52, at=(0, 0.44, 0.38))
  | pattern_radial(3, r=0.0, axis=z)
  | bevel(sharp, 0.015)
  | mat("pod_fins", color=${acc}, metallic=0.65, roughness=0.24)

eye = torus(0.45, 0.04, at=(0, 0, 0.72))
  | add(sphere(0.14, at=(0, 0.38, 0.96)))
  | mat("pod_eye", color=${acc}, metallic=0.2, roughness=0.1, emissive=${emi}, emissive_strength=2.4)
`.trim()

    case 'wiki-spire':
      return `
spire = loft([(0.0, [(-0.48,0),(-0.24,0.42),(0.24,0.42),(0.48,0),(0.24,-0.42),(-0.24,-0.42)]), (1.55, [(-0.28,0),(-0.14,0.24),(0.14,0.24),(0.28,0),(0.14,-0.24),(-0.14,-0.24)]), (2.25, [(-0.04,0),(-0.02,0.035),(0.02,0.035),(0.04,0),(0.02,-0.035),(-0.02,-0.035)])])
  | bevel(sharp, 0.015)
  | mat("wiki_crystal", color=${acc}, metallic=0.65, roughness=0.15, emissive=${emi}, emissive_strength=1.1)

halo = torus(0.68, 0.045, at=(0, 0, 1.32))
  | add(cyl(0.56, 0.14, segs=6, z0=-0.08))
  | mat("wiki_halo", color=(0.86, 0.93, 1.0), metallic=0.88, roughness=0.18)
`.trim()

    case 'memory-cube':
      return `
lattice = box(1.15, 1.15, 1.15, at=(0, 0, 0.65))
  | cut(box(0.76, 0.76, 1.30, at=(0, 0, 0.65)))
  | cut(box(1.30, 0.76, 0.76, at=(0, 0, 0.65)))
  | cut(box(0.76, 1.30, 0.76, at=(0, 0, 0.65)))
  | bevel(sharp, 0.03)
  | mat("memory_vault", color=${acc}, metallic=0.72, roughness=0.24)

core = sphere(0.36, at=(0, 0, 0.65))
  | mat("memory_core", color=${acc}, metallic=0.25, roughness=0.1, emissive=${emi}, emissive_strength=2.5)
`.trim()

    case 'skill-cartridge':
      return `
body = extrude2d([(-0.52,-0.16),(0.52,-0.16),(0.52,0.16),(-0.52,0.16)], 0.22, 1.48)
  | add(box(1.16, 0.36, 0.24, at=(0, 0, 1.40)))
  | bevel(sharp, 0.02)
  | mat("cartridge_body", color=${acc}, metallic=0.65, roughness=0.28)

pins = box(0.08, 0.20, 0.24, at=(-0.36, 0, 0.12))
  | pattern_linear(5, step=(0.18, 0, 0))
  | mat("gold_pins", color=(0.96, 0.78, 0.22), metallic=0.92, roughness=0.18)

badge = box(0.68, 0.36, 0.44, at=(0, 0.02, 0.88))
  | mat("skill_label", color=(0.12, 0.16, 0.22), metallic=0.5, roughness=0.3, emissive=${emi}, emissive_strength=0.9)
`.trim()

    case 'mcp-pylon':
      return `
pylon = pipe(0.46, 0.24, 1.55, z0=0.0)
  | add(cyl(0.62, 0.20, segs=6, z0=0.0))
  | bevel(sharp, 0.02)
  | mat("pylon_tower", color=(0.20, 0.24, 0.32), metallic=0.82, roughness=0.28)

coils = torus(0.56, 0.06, at=(0, 0, 0.55))
  | add(torus(0.52, 0.06, at=(0, 0, 0.95)))
  | add(torus(0.48, 0.06, at=(0, 0, 1.35)))
  | mat("flux_coils", color=${acc}, metallic=0.70, roughness=0.20)

emitter = cone(0.32, 0.03, 0.55, z0=1.55)
  | add(sphere(0.16, at=(0, 0, 2.16)))
  | mat("mcp_emitter", color=${acc}, metallic=0.25, roughness=0.1, emissive=${emi}, emissive_strength=2.5)
`.trim()
  }
}
