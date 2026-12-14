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
  | 'squad-beacon'

export type BlueprintCategory = 'mecha' | 'core' | 'host' | 'worker' | 'knowledge'

export interface ScultaBlueprintMeta {
  id: BlueprintId
  name: string
  category: BlueprintCategory
  description: string
  defaultAccentHex: string
}

export interface ScultaPresetMeta {
  id: string
  name: string
  category: 'fleet' | 'showcase'
  unit: 'm' | 'mm' | 'cm' | 'in'
  description: string
  blueprintId?: BlueprintId
}

export const SCULTA_BLUEPRINTS: readonly ScultaBlueprintMeta[] = [
  {
    id: 'gundam-command',
    name: 'RX-00 Command Mobile Suit',
    category: 'mecha',
    description: 'Flagship Gundam command suit with beveled titanium armor, gold V-fin crest, psycho-frame chest, dual vernier bells & 6 fin-funnels',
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
    description: 'EVA-01 armored frame with signature tall swept shoulder pylons, horn crest, faceted rib plates & dorsal entry plug',
    defaultAccentHex: '#9d4edd'
  },
  {
    id: 'eva-unit-00',
    name: 'EVA-00 Optical Recon Unit',
    category: 'mecha',
    description: 'EVA-00 QA/recon frame with cyclops dome sensor head, asymmetric shoulder pylon & dish targeting array',
    defaultAccentHex: '#ff9900'
  },
  {
    id: 'orbital-support',
    name: 'EWAC Orbital Support Mecha',
    category: 'mecha',
    description: 'Product/release support unit with dorsal hexagonal AWACS radar radome, thruster nacelles & swept wings',
    defaultAccentHex: '#00ff9d'
  },
  {
    id: 'nerv-magi-core',
    name: 'NERV Central Dogma + MAGI Triad',
    category: 'core',
    description: 'Inverted Central Dogma stepped pyramid, chamfered octagonal command dais & 3 MAGI supercomputer monoliths',
    defaultAccentHex: '#ff6b00'
  },
  {
    id: 'ramiel-octahedron',
    name: 'Ramiel Crystalline Core',
    category: 'core',
    description: 'Translucent beveled crystalline octahedron core inside nested gyroscopic containment rings',
    defaultAccentHex: '#00d4ff'
  },
  {
    id: 'host-carrier',
    name: 'Orbital Compute Carrier',
    category: 'host',
    description: 'Multi-host compute carrier with radial GPU heatsink array, dual revolve fusion reactors & recessed launch deck',
    defaultAccentHex: '#22d3ee'
  },
  {
    id: 'worker-pod',
    name: 'Mobile Armor Drop Pod',
    category: 'worker',
    description: 'Autonomous worker drop pod capsule with revolve ogive hull, 3 radial stabilizer fins & optical sensor eye',
    defaultAccentHex: '#00ff88'
  },
  {
    id: 'wiki-spire',
    name: 'LLM Wiki Archive Spire',
    category: 'knowledge',
    description: 'Crystalline fluted hexagonal knowledge monolith spire with orbiting index halo',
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
    description: 'Modular notched skill ROM cartridge with beveled casing & gold edge-connector pin array',
    defaultAccentHex: '#10b981'
  },
  {
    id: 'mcp-pylon',
    name: 'MCP Reactor Relay Pylon',
    category: 'knowledge',
    description: 'Tapered energy relay pylon with toroidal flux coils, parabolic dish & emitter core',
    defaultAccentHex: '#f59e0b'
  },
  {
    id: 'squad-beacon',
    name: 'GeoFront Squad Command Beacon',
    category: 'core',
    description: 'Octagonal armored plinth, illuminated flux collar, tapered command mast and faceted holographic crest',
    defaultAccentHex: '#00f0ff'
  }
] as const

export const SCULTA_STUDIO_PRESETS: readonly ScultaPresetMeta[] = [
  ...SCULTA_BLUEPRINTS.map((bp) => ({
    id: bp.id,
    name: bp.name,
    category: 'fleet' as const,
    unit: 'm' as const,
    description: bp.description,
    blueprintId: bp.id
  })),
  {
    id: 'flange-5hole',
    name: '5-Hole Steel Mounting Flange',
    category: 'showcase',
    unit: 'mm',
    description: 'Revolved precision shaft flange with central bore, 5 radial bolt holes & top-rim fillet (mm)'
  },
  {
    id: 'hex-bolt',
    name: 'Helical M12 Hex Bolt',
    category: 'showcase',
    unit: 'mm',
    description: 'Machined hexagonal bolt head, washer flange, shank & helical metric threads (mm)'
  },
  {
    id: 'beveled-enclosure',
    name: 'Anodized Avionics Enclosure',
    category: 'showcase',
    unit: 'mm',
    description: 'Shelled aluminum electronics chassis with beveled rim, recessed I/O ports & flush cover (mm)'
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

export function renderShowcasePresetScript(presetId: string): string | null {
  switch (presetId) {
    case 'flange-5hole':
      return `units("mm")
def bolt_hole(r, ang) = cyl(4.5, 22, segs=16, at=(r * cos(ang), r * sin(ang), -1))

flange = revolve([(12, 0), (50, 0), (50, 12), (24, 14), (24, 28), (12, 28)], segs=48)
  | cut(bolt_hole(37, 0))
  | cut(bolt_hole(37, 72))
  | cut(bolt_hole(37, 144))
  | cut(bolt_hole(37, 216))
  | cut(bolt_hole(37, 288))
  | bevel(top_rim, 1.2, segs=2)
  | smooth(35)
  | mat("machined_steel", color=(0.74, 0.78, 0.84), metallic=0.92, roughness=0.22)`

    case 'hex-bolt':
      return `units("mm")
head = cyl(10.5, 7.5, segs=6, z0=0)
  | bevel(top_rim, 0.9, segs=2)
  | mat("titanium_head", color=(0.78, 0.82, 0.88), metallic=0.92, roughness=0.20)

collar = revolve([(5.8, 7.5), (9.2, 7.5), (9.2, 9.0), (5.8, 9.4)], segs=32)
  | smooth(35)
  | mat("collar_alloy", color=(0.68, 0.73, 0.80), metallic=0.90, roughness=0.24)

shank = cyl(5.6, 12.0, segs=24, z0=9.4)
  | smooth(35)
  | mat("shank_steel", color=(0.74, 0.78, 0.84), metallic=0.92, roughness=0.22)

threads = thread(4.9, 5.8, 1.75, 9, segs=24)
  | move(0, 0, 21.4)
  | mat("threaded_tip", color=(0.86, 0.72, 0.28), metallic=0.90, roughness=0.20)`

    case 'beveled-enclosure':
      return `units("mm")
chassis = box(140, 96, 36, z0=0)
  | bevel(vertical, 6.0, segs=3)
  | shell(3.2, open_top=true)
  | cut(box(18, 12, 8, at=(0, -48, 16)))
  | cut(box(48, 12, 6, at=(-34, -48, 16)))
  | cut(box(48, 12, 6, at=(34, -48, 16)))
  | bevel(outer_rim, 1.5, segs=2)
  | mat("anodized_teal", color=(0.08, 0.48, 0.62), metallic=0.82, roughness=0.26)

lid = box(136, 92, 4, z0=36)
  | bevel(vertical, 5.0, segs=3)
  | bevel(top_rim, 1.0, segs=2)
  | mat("slate_cover", color=(0.16, 0.20, 0.26), metallic=0.78, roughness=0.30)

_boss = cyl(4.5, 4.0, segs=16, z0=0) | bevel(top_rim, 0.5, segs=2) | mat("brass_screw", color=(0.92, 0.74, 0.26), metallic=0.92, roughness=0.18)
screws = inst(_boss, at=[(-56, -36, 40), (56, -36, 40), (-56, 36, 40), (56, 36, 40)], group="enclosure/fasteners")`

    default:
      return null
  }
}

export function renderBlueprintScript(id: BlueprintId, accentHex?: string | null): string {
  const meta = SCULTA_BLUEPRINTS.find((b) => b.id === id)
  const rgb = hexToNormalizedRgb(accentHex || meta?.defaultAccentHex || '#00f0ff')
  const acc = rgbTuple(rgb, 1)
  const emi = rgbTuple(rgb, 0.95)

  switch (id) {
    case 'gundam-command':
      return `
def leg_geo(xs) = loft([(0.00, [(xs*0.24-0.14,-0.21),(xs*0.24+0.14,-0.21),(xs*0.24+0.13,0.16),(xs*0.24-0.13,0.16)]), (0.14, [(xs*0.24-0.12,-0.14),(xs*0.24+0.12,-0.14),(xs*0.24+0.12,0.13),(xs*0.24-0.12,0.13)]), (0.48, [(xs*0.24-0.13,-0.15),(xs*0.24+0.13,-0.15),(xs*0.24+0.13,0.13),(xs*0.24-0.13,0.13)]), (0.78, [(xs*0.24-0.15,-0.15),(xs*0.24+0.15,-0.15),(xs*0.24+0.15,0.15),(xs*0.24-0.15,0.15)])])

leg_l = leg_geo(-1) | add(box(0.18, 0.09, 0.20, at=(-0.24, -0.15, 0.48))) | bevel(sharp, 0.012, segs=2) | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)
leg_r = leg_geo(1) | add(box(0.18, 0.09, 0.20, at=(0.24, -0.15, 0.48))) | bevel(sharp, 0.012, segs=2) | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)

pelvis = loft([(0.78, [(-0.34,-0.16),(0.34,-0.16),(0.34,0.16),(-0.34,0.16)]), (1.02, [(-0.28,-0.14),(0.28,-0.14),(0.28,0.14),(-0.28,0.14)])])
  | add(box(0.22, 0.10, 0.20, at=(-0.20, -0.15, 0.90)))
  | add(box(0.22, 0.10, 0.20, at=(0.20, -0.15, 0.90)))
  | add(box(0.14, 0.12, 0.22, at=(0.0, -0.16, 0.90)))
  | bevel(sharp, 0.014, segs=2)
  | mat("gunmetal_frame", color=(0.20, 0.24, 0.31), metallic=0.84, roughness=0.28)

torso = loft([(1.02, [(-0.28,-0.16),(0.28,-0.16),(0.28,0.16),(-0.28,0.16)]), (1.48, [(-0.40,-0.22),(0.40,-0.22),(0.40,0.22),(-0.40,0.22)])])
  | add(box(0.84, 0.32, 0.22, at=(0.0, 0.0, 1.37)))
  | add(box(0.46, 0.12, 0.32, at=(0.0, 0.18, 1.30)))
  | cut(box(0.24, 0.09, 0.14, at=(0.0, -0.205, 1.28)))
  | bevel(sharp, 0.014, segs=2)
  | mat("squad_accent", color=${acc}, metallic=0.62, roughness=0.24)

psycho_core = box(0.20, 0.055, 0.11, at=(0.0, -0.1875, 1.28))
  | bevel(sharp, 0.008, segs=2)
  | mat("psycho_visor", color=${acc}, metallic=0.20, roughness=0.10, emissive=${emi}, emissive_strength=2.2)

collar = box(0.44, 0.24, 0.07, z0=1.48)
  | bevel(sharp, 0.008, segs=2)
  | mat("gold_vfin", color=(0.96, 0.78, 0.22), metallic=0.90, roughness=0.18)

_pauldron = box(0.32, 0.34, 0.28) | bevel(sharp, 0.016, segs=2) | mat("squad_accent", color=${acc}, metallic=0.62, roughness=0.24)
pauldrons = inst(_pauldron, at=[(-0.58, 0.0, 1.40), (0.58, 0.0, 1.40)], group="rx00/shoulders")

_arm = box(0.19, 0.21, 0.50) | bevel(sharp, 0.012, segs=2) | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)
arms = inst(_arm, at=[(-0.58, 0.0, 1.01), (0.58, 0.0, 1.01)], group="rx00/arms")

shield = extrude2d([(-0.18,-0.44),(0.18,-0.44),(0.22,0.44),(-0.22,0.44)], -0.045, 0.045)
  | rot(0, 90, 0)
  | move(-0.72, -0.02, 1.02)
  | bevel(sharp, 0.012, segs=2)
  | mat("squad_accent", color=${acc}, metallic=0.62, roughness=0.24)

backpack = box(0.46, 0.24, 0.34, at=(0.0, 0.36, 1.30))
  | bevel(sharp, 0.015, segs=2)
  | mat("gunmetal_frame", color=(0.20, 0.24, 0.31), metallic=0.84, roughness=0.28)

wing_l = extrude2d([(-0.96,0.32),(-0.23,0.26),(-0.23,0.44),(-1.06,0.58)], 1.24, 1.44)
  | bevel(sharp, 0.01, segs=2)
  | mat("fin_funnels", color=${acc}, metallic=0.66, roughness=0.22, emissive=${emi}, emissive_strength=0.45)

wing_r = extrude2d([(0.23,0.26),(0.96,0.32),(1.06,0.58),(0.23,0.44)], 1.24, 1.44)
  | bevel(sharp, 0.01, segs=2)
  | mat("fin_funnels", color=${acc}, metallic=0.66, roughness=0.22, emissive=${emi}, emissive_strength=0.45)

_vernier = revolve([(0.02, 0.0), (0.09, 0.02), (0.06, 0.16), (0.02, 0.16)], segs=18) | smooth(35) | mat("gold_vfin", color=(0.94, 0.76, 0.24), metallic=0.90, roughness=0.20)
verniers = inst(_vernier, at=[(-0.14, 0.36, 0.97), (0.14, 0.36, 0.97)], group="rx00/thrusters")

neck = cyl(0.09, 0.06, segs=16, z0=1.55) | mat("gunmetal_frame", color=(0.20, 0.24, 0.31), metallic=0.84, roughness=0.28)

helmet = loft([(1.61, [(-0.16,-0.16),(0.16,-0.16),(0.16,0.16),(-0.16,0.16)]), (1.92, [(-0.14,-0.14),(0.14,-0.14),(0.14,0.14),(-0.14,0.14)])])
  | add(box(0.09, 0.24, 0.07, at=(0.0, 0.0, 1.94)))
  | cut(box(0.22, 0.09, 0.09, at=(0.0, -0.14, 1.76)))
  | bevel(sharp, 0.012, segs=2)
  | mat("white_armor", color=(0.92, 0.95, 0.99), metallic=0.35, roughness=0.25)

visor = box(0.20, 0.035, 0.07, at=(0.0, -0.125, 1.76))
  | mat("psycho_visor", color=${acc}, metallic=0.20, roughness=0.10, emissive=${emi}, emissive_strength=2.3)

vfin = extrude2d([(0,0),(0.54,0.25),(0.50,0.33),(0,0.10),(-0.50,0.33),(-0.54,0.25)], 0.0, 0.04)
  | rot(90, 0, 0)
  | move(0, -0.165, 1.84)
  | bevel(sharp, 0.004)
  | mat("gold_vfin", color=(0.96, 0.78, 0.22), metallic=0.90, roughness=0.18)
`.trim()

    case 'gundam-assault':
      return `
def heavy_leg(xs) = loft([(0.00, [(xs*0.24-0.16,-0.21),(xs*0.24+0.16,-0.21),(xs*0.24+0.15,0.18),(xs*0.24-0.15,0.18)]), (0.78, [(xs*0.24-0.15,-0.15),(xs*0.24+0.15,-0.15),(xs*0.24+0.15,0.15),(xs*0.24-0.15,0.15)])])

leg_l = heavy_leg(-1) | add(box(0.20, 0.10, 0.22, at=(-0.24, -0.16, 0.48))) | bevel(sharp, 0.014, segs=2) | mat("heavy_frame", color=(0.24, 0.28, 0.36), metallic=0.80, roughness=0.30)
leg_r = heavy_leg(1) | add(box(0.20, 0.10, 0.22, at=(0.24, -0.16, 0.48))) | bevel(sharp, 0.014, segs=2) | mat("heavy_frame", color=(0.24, 0.28, 0.36), metallic=0.80, roughness=0.30)

pelvis = box(0.74, 0.36, 0.24, z0=0.78)
  | add(box(0.24, 0.12, 0.22, at=(-0.21, -0.16, 0.90)))
  | add(box(0.24, 0.12, 0.22, at=(0.21, -0.16, 0.90)))
  | bevel(sharp, 0.016, segs=2)
  | mat("heavy_frame", color=(0.24, 0.28, 0.36), metallic=0.80, roughness=0.30)

chest = loft([(1.02, [(-0.34,-0.18),(0.34,-0.18),(0.34,0.18),(-0.34,0.18)]), (1.50, [(-0.44,-0.24),(0.44,-0.24),(0.44,0.24),(-0.44,0.24)])])
  | add(box(0.88, 0.34, 0.24, at=(0.0, 0.0, 1.38)))
  | add(box(0.64, 0.14, 0.36, at=(0.0, 0.20, 1.32)))
  | bevel(sharp, 0.016, segs=2)
  | mat("assault_armor", color=${acc}, metallic=0.64, roughness=0.26)

_spod = box(0.34, 0.36, 0.32) | bevel(sharp, 0.018, segs=2) | mat("assault_armor", color=${acc}, metallic=0.64, roughness=0.26)
shoulder_pods = inst(_spod, at=[(-0.61, 0.0, 1.42), (0.61, 0.0, 1.42)], group="fa78/shoulders")

_arm = box(0.22, 0.24, 0.50) | bevel(sharp, 0.012, segs=2) | mat("heavy_frame", color=(0.24, 0.28, 0.36), metallic=0.80, roughness=0.30)
arms = inst(_arm, at=[(-0.61, 0.0, 1.01), (0.61, 0.0, 1.01)], group="fa78/arms")

backpack = box(0.64, 0.22, 0.36, at=(0.0, 0.38, 1.32))
  | bevel(sharp, 0.016, segs=2)
  | mat("heavy_frame", color=(0.24, 0.28, 0.36), metallic=0.80, roughness=0.30)

head = box(0.32, 0.30, 0.32, z0=1.50)
  | cut(box(0.22, 0.11, 0.11, at=(0.0, -0.14, 1.66)))
  | bevel(sharp, 0.014, segs=2)
  | mat("heavy_frame", color=(0.24, 0.28, 0.36), metallic=0.80, roughness=0.30)

visor = box(0.20, 0.035, 0.07, at=(0.0, -0.125, 1.66))
  | mat("beam_glow", color=${acc}, metallic=0.20, roughness=0.10, emissive=${emi}, emissive_strength=2.3)

_cannon = revolve([(0.01,0.0),(0.09,0.0),(0.09,0.58),(0.06,0.62),(0.06,0.92),(0.04,0.92),(0.04,0.62),(0.01,0.62)], segs=20) | rot(90, 0, 0) | smooth(35) | mat("beam_ordnance", color=(0.78, 0.82, 0.88), metallic=0.90, roughness=0.20)
cannons = inst(_cannon, at=[(-0.27, 0.44, 1.59), (0.27, 0.44, 1.59)], group="fa78/cannons")

shield = extrude2d([(-0.18,-0.50),(0.18,-0.50),(0.24,0.50),(-0.24,0.50)], -0.045, 0.045)
  | rot(0, 90, 0)
  | move(-0.765, -0.02, 1.02)
  | bevel(sharp, 0.012, segs=2)
  | mat("assault_armor", color=${acc}, metallic=0.64, roughness=0.26)

rifle = cyl(0.055, 0.72, segs=12, z0=0.0)
  | rot(90, 0, 0)
  | move(0.61, -0.12, 0.96)
  | bevel(sharp, 0.006, segs=2)
  | mat("beam_ordnance", color=(0.78, 0.82, 0.88), metallic=0.90, roughness=0.20)

muzzle_glow = cyl(0.035, 0.07, segs=12, z0=0.72)
  | rot(90, 0, 0)
  | move(0.61, -0.12, 0.96)
  | mat("beam_glow", color=${acc}, metallic=0.20, roughness=0.10, emissive=${emi}, emissive_strength=2.4)
`.trim()

    case 'eva-unit-01':
      return `
def eva_leg(xs) = loft([(0.00, [(xs*0.18-0.09,-0.14),(xs*0.18+0.09,-0.14),(xs*0.18+0.09,0.12),(xs*0.18-0.09,0.12)]), (0.90, [(xs*0.18-0.11,-0.10),(xs*0.18+0.11,-0.10),(xs*0.18+0.11,0.10),(xs*0.18-0.11,0.10)])])

leg_l = eva_leg(-1) | add(box(0.12, 0.08, 0.20, at=(-0.18, -0.11, 0.56))) | bevel(sharp, 0.01, segs=2) | mat("eva_obsidian", color=(0.13, 0.11, 0.20), metallic=0.58, roughness=0.28)
leg_r = eva_leg(1) | add(box(0.12, 0.08, 0.20, at=(0.18, -0.11, 0.56))) | bevel(sharp, 0.01, segs=2) | mat("eva_obsidian", color=(0.13, 0.11, 0.20), metallic=0.58, roughness=0.28)

abdomen = loft([(0.90, [(-0.22,-0.13),(0.22,-0.13),(0.22,0.13),(-0.22,0.13)]), (1.28, [(-0.21,-0.12),(0.21,-0.12),(0.21,0.12),(-0.21,0.12)])])
  | bevel(sharp, 0.012, segs=2)
  | mat("eva_obsidian", color=(0.13, 0.11, 0.20), metallic=0.58, roughness=0.28)

chest = loft([(1.28, [(-0.24,-0.14),(0.24,-0.14),(0.24,0.14),(-0.24,0.14)]), (1.66, [(-0.36,-0.20),(0.36,-0.20),(0.36,0.20),(-0.36,0.20)])])
  | add(box(0.76, 0.28, 0.20, at=(0.0, 0.0, 1.54)))
  | bevel(sharp, 0.014, segs=2)
  | mat("eva_armor", color=${acc}, metallic=0.62, roughness=0.24)

chest_trim = box(0.44, 0.05, 0.07, at=(0.0, -0.225, 1.52))
  | bevel(sharp, 0.006, segs=2)
  | mat("eva_neon", color=(0.64, 1.0, 0.08), metallic=0.20, roughness=0.10, emissive=(0.64, 1.0, 0.08), emissive_strength=2.2)

entry_plug = revolve([(0.01,0.0),(0.10,0.0),(0.11,0.44),(0.07,0.54),(0.01,0.54)], segs=20)
  | rot(-16, 0, 0)
  | move(0.0, 0.28, 1.24)
  | smooth(35)
  | mat("eva_obsidian", color=(0.13, 0.11, 0.20), metallic=0.58, roughness=0.28)

_pylon = extrude2d([(-0.12,-0.14),(0.12,-0.14),(0.14,0.14),(-0.12,0.14)], 0.0, 0.88) | bevel(sharp, 0.012, segs=2) | mat("eva_armor", color=${acc}, metallic=0.62, roughness=0.24)
pylons = inst(_pylon, at=[(-0.52, 0.0, 1.44), (0.52, 0.0, 1.44)], rot=[(0, 0, 0), (0, 0, 180)], group="eva01/pylons")

_arm = box(0.14, 0.16, 0.56) | bevel(sharp, 0.01, segs=2) | mat("eva_obsidian", color=(0.13, 0.11, 0.20), metallic=0.58, roughness=0.28)
arms = inst(_arm, at=[(-0.50, 0.0, 1.16), (0.50, 0.0, 1.16)], group="eva01/arms")

_ptrim = box(0.04, 0.06, 0.54) | bevel(sharp, 0.005) | mat("eva_neon", color=(0.64, 1.0, 0.08), metallic=0.20, roughness=0.10, emissive=(0.64, 1.0, 0.08), emissive_strength=2.2)
pylon_trims = inst(_ptrim, at=[(-0.66, 0.0, 1.90), (0.66, 0.0, 1.90)], group="eva01/trims")

head = loft([(1.66, [(-0.12,-0.16),(0.12,-0.16),(0.12,0.16),(-0.12,0.16)]), (1.94, [(-0.11,-0.14),(0.11,-0.14),(0.11,0.14),(-0.11,0.14)])])
  | bevel(sharp, 0.012, segs=2)
  | mat("eva_obsidian", color=(0.13, 0.11, 0.20), metallic=0.58, roughness=0.28)

horn = extrude2d([(-0.035,0),(0.035,0),(0.018,0.40),(-0.018,0.40)], -0.02, 0.02)
  | rot(112, 0, 0)
  | move(0.0, -0.06, 1.96)
  | bevel(sharp, 0.004)
  | mat("eva_armor", color=${acc}, metallic=0.62, roughness=0.24)

visor = box(0.18, 0.035, 0.06, at=(0.0, -0.17, 1.80))
  | mat("eva_neon", color=(0.64, 1.0, 0.08), metallic=0.20, roughness=0.10, emissive=(0.64, 1.0, 0.08), emissive_strength=2.2)
`.trim()

    case 'eva-unit-00':
      return `
def eva0_leg(xs) = loft([(0.00, [(xs*0.18-0.09,-0.13),(xs*0.18+0.09,-0.13),(xs*0.18+0.09,0.12),(xs*0.18-0.09,0.12)]), (0.88, [(xs*0.18-0.11,-0.10),(xs*0.18+0.11,-0.10),(xs*0.18+0.11,0.10),(xs*0.18-0.11,0.10)])])

leg_l = eva0_leg(-1) | bevel(sharp, 0.01, segs=2) | mat("eva00_frame", color=(0.18, 0.20, 0.25), metallic=0.64, roughness=0.32)
leg_r = eva0_leg(1) | bevel(sharp, 0.01, segs=2) | mat("eva00_frame", color=(0.18, 0.20, 0.25), metallic=0.64, roughness=0.32)

torso = loft([(0.88, [(-0.22,-0.13),(0.22,-0.13),(0.22,0.13),(-0.22,0.13)]), (1.58, [(-0.34,-0.18),(0.34,-0.18),(0.34,0.18),(-0.34,0.18)])])
  | add(box(0.72, 0.28, 0.18, at=(0.0, 0.0, 1.48)))
  | bevel(sharp, 0.014, segs=2)
  | mat("eva00_armor", color=${acc}, metallic=0.56, roughness=0.24)

entry_plug = revolve([(0.01,0.0),(0.09,0.0),(0.10,0.42),(0.06,0.50),(0.01,0.50)], segs=20)
  | rot(-16, 0, 0)
  | move(0.0, 0.27, 1.18)
  | smooth(35)
  | mat("eva00_frame", color=(0.18, 0.20, 0.25), metallic=0.64, roughness=0.32)

left_pylon = extrude2d([(-0.11,-0.14),(0.11,-0.14),(0.11,0.14),(-0.11,0.14)], 0.0, 0.78)
  | move(-0.47, 0.0, 1.38)
  | bevel(sharp, 0.012, segs=2)
  | mat("eva00_armor", color=${acc}, metallic=0.56, roughness=0.24)

right_cap = box(0.18, 0.26, 0.22, at=(0.45, 0.0, 1.50))
  | bevel(sharp, 0.012, segs=2)
  | mat("eva00_frame", color=(0.18, 0.20, 0.25), metallic=0.64, roughness=0.32)

_arm = box(0.14, 0.16, 0.54) | bevel(sharp, 0.01, segs=2) | mat("eva00_frame", color=(0.18, 0.20, 0.25), metallic=0.64, roughness=0.32)
arms = inst(_arm, at=[(-0.46, 0.0, 1.11), (0.45, 0.0, 1.12)], group="eva00/arms")

recon_dish = revolve([(0.01,0.0),(0.24,0.08),(0.24,0.12),(0.06,0.14),(0.01,0.14)], segs=24)
  | rot(-70, 0, 0)
  | move(0.45, -0.02, 1.82)
  | smooth(35)
  | mat("eva00_armor", color=${acc}, metallic=0.56, roughness=0.24)

dome_head = revolve([(0.01, 1.58), (0.18, 1.60), (0.21, 1.72), (0.17, 1.84), (0.01, 1.90)], segs=24)
  | smooth(35)
  | mat("eva00_armor", color=${acc}, metallic=0.56, roughness=0.24)

cyclops_eye = cyl(0.09, 0.06, axis=y, at=(0.0, -0.255, 1.73))
  | bevel(top_rim, 0.012, segs=2)
  | mat("cyclops_eye", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.5)
`.trim()

    case 'orbital-support':
      return `
def sup_leg(xs) = loft([(0.00, [(xs*0.20-0.11,-0.13),(xs*0.20+0.11,-0.13),(xs*0.20+0.11,0.14),(xs*0.20-0.11,0.14)]), (0.72, [(xs*0.20-0.12,-0.12),(xs*0.20+0.12,-0.12),(xs*0.20+0.12,0.12),(xs*0.20-0.12,0.12)])])

leg_l = sup_leg(-1) | bevel(sharp, 0.01, segs=2) | mat("awacs_hull", color=(0.24, 0.30, 0.40), metallic=0.76, roughness=0.28)
leg_r = sup_leg(1) | bevel(sharp, 0.01, segs=2) | mat("awacs_hull", color=(0.24, 0.30, 0.40), metallic=0.76, roughness=0.28)

fuselage = loft([(0.72, [(-0.34,-0.20),(0.34,-0.20),(0.34,0.20),(-0.34,0.20)]), (1.36, [(-0.38,-0.24),(0.38,-0.24),(0.38,0.24),(-0.38,0.24)])])
  | bevel(sharp, 0.016, segs=2)
  | mat("awacs_hull", color=(0.24, 0.30, 0.40), metallic=0.76, roughness=0.28)

_nacelle = revolve([(0.01,0.0),(0.13,0.02),(0.14,0.36),(0.09,0.44),(0.01,0.44)], segs=20) | rot(-90, 0, 0) | smooth(35) | mat("awacs_hull", color=(0.24, 0.30, 0.40), metallic=0.76, roughness=0.28)
nacelles = inst(_nacelle, at=[(-0.32, 0.24, 0.96), (0.32, 0.24, 0.96)], group="ewac/nacelles")

wing_l = extrude2d([(-1.26,0.08),(-0.38,-0.12),(-0.38,0.14),(-1.32,0.40)], 1.18, 1.26)
  | bevel(sharp, 0.008, segs=2)
  | mat("awacs_accent", color=${acc}, metallic=0.60, roughness=0.24)
wing_r = extrude2d([(0.38,-0.12),(1.26,0.08),(1.32,0.40),(0.38,0.14)], 1.18, 1.26)
  | bevel(sharp, 0.008, segs=2)
  | mat("awacs_accent", color=${acc}, metallic=0.60, roughness=0.24)

head = box(0.30, 0.24, 0.28, z0=1.36)
  | bevel(sharp, 0.014, segs=2)
  | mat("awacs_hull", color=(0.24, 0.30, 0.40), metallic=0.76, roughness=0.28)

visor = box(0.22, 0.04, 0.09, at=(0, -0.14, 1.50))
  | mat("awacs_radar", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.2)

mast = cyl(0.08, 0.34, segs=16, z0=1.36)
  | move(0, 0.21, 0)
  | mat("awacs_hull", color=(0.24, 0.30, 0.40), metallic=0.76, roughness=0.28)

radome = cyl(0.64, 0.14, segs=6, z0=1.70)
  | move(0, 0.21, 0)
  | bevel(outer_rim, 0.025, segs=2)
  | mat("awacs_accent", color=${acc}, metallic=0.60, roughness=0.24)

radome_ring = torus(0.70, 0.035, at=(0, 0.21, 1.77))
  | mat("awacs_radar", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.2)
`.trim()

    case 'nerv-magi-core':
      return `
dais = cyl(2.65, 0.24, segs=8, z0=0.0)
  | add(cyl(2.10, 0.22, segs=8, z0=0.24))
  | bevel(outer_rim, 0.035, segs=2)
  | mat("dogma_dais", color=(0.14, 0.17, 0.25), metallic=0.82, roughness=0.26)

central_core = revolve([(0.01,0.46),(0.52,0.46),(0.38,1.02),(0.58,1.38),(0.36,1.76),(0.50,2.14),(0.01,2.22)], segs=12)
  | bevel(sharp, 0.02, segs=2)
  | mat("magi_core_crystal", color=${acc}, metallic=0.72, roughness=0.12, emissive=${emi}, emissive_strength=1.4)

core_rings = torus(0.84, 0.055, at=(0, 0, 1.38))
  | mat("magi_amber", color=${acc}, metallic=0.30, roughness=0.12, emissive=${emi}, emissive_strength=2.4)

_magi = loft([(0.46, [(-0.48,-0.24),(0.48,-0.24),(0.48,0.22),(-0.48,0.22)]), (1.92, [(-0.34,-0.12),(0.34,-0.12),(0.34,0.22),(-0.34,0.22)]), (2.34, [(-0.22,-0.04),(0.22,-0.04),(0.22,0.22),(-0.22,0.22)])]) | bevel(sharp, 0.024, segs=2) | mat("magi_monolith", color=(0.24, 0.29, 0.38), metallic=0.86, roughness=0.20)
magi_triad = inst(_magi, at=[(0.0, 1.48, 0.0), (-1.28, -0.74, 0.0), (1.28, -0.74, 0.0)], rot=[(0, 0, 0), (0, 0, 120), (0, 0, -120)], group="core/magi")

_mglyph = box(0.46, 0.06, 0.20) | bevel(sharp, 0.008) | mat("magi_amber", color=${acc}, metallic=0.30, roughness=0.12, emissive=${emi}, emissive_strength=2.5)
magi_glyphs = inst(_mglyph, at=[(0.0, 1.73, 1.62), (-1.50, -0.865, 1.62), (1.50, -0.865, 1.62)], rot=[(0, 0, 0), (0, 0, 120), (0, 0, -120)], group="core/glyphs")

dais_ring = torus(2.38, 0.045, at=(0.0, 0.0, 0.285))
  | mat("magi_amber", color=${acc}, metallic=0.30, roughness=0.12, emissive=${emi}, emissive_strength=2.2)
`.trim()

    case 'ramiel-octahedron':
      return `
crystal = cone(1.02, 0.03, 1.22, z0=1.25)
  | add(cone(0.03, 1.02, 1.22, z0=0.03))
  | bevel(sharp, 0.022, segs=2)
  | mat("ramiel_crystal", color=${acc}, metallic=0.82, roughness=0.06, emissive=${emi}, emissive_strength=1.15, transmission=0.62, alpha=0.88)

ring_inner = torus(1.42, 0.04)
  | move(0, 0, 1.25)
  | mat("containment_rings", color=(0.84, 0.91, 0.98), metallic=0.94, roughness=0.14)

ring_mid = torus(1.66, 0.035)
  | rot(55, 25, 0)
  | move(0, 0, 1.25)
  | mat("containment_rings", color=(0.84, 0.91, 0.98), metallic=0.94, roughness=0.14)

ring_outer = torus(1.90, 0.03)
  | rot(-45, 40, 20)
  | move(0, 0, 1.25)
  | mat("containment_rings", color=(0.84, 0.91, 0.98), metallic=0.94, roughness=0.14)
`.trim()

    case 'host-carrier':
      return `
hull = loft([(0.0, [(-1.22,0.88),(1.22,0.88),(0.92,-0.96),(-0.92,-0.96)]), (0.64, [(-1.38,0.92),(1.38,0.92),(0.82,-0.98),(-0.82,-0.98)]), (0.98, [(-1.05,0.74),(1.05,0.74),(0.64,-0.72),(-0.64,-0.72)])])
  | cut(box(1.16, 0.50, 0.28, at=(0, -0.78, 0.52)))
  | bevel(sharp, 0.03, segs=2)
  | mat("carrier_hull", color=(0.17, 0.23, 0.32), metallic=0.84, roughness=0.26)

bridge_tower = loft([(0.98, [(-0.52,0.16),(0.52,0.16),(0.44,0.52),(-0.44,0.52)]), (1.42, [(-0.40,0.22),(0.40,0.22),(0.34,0.48),(-0.34,0.48)])])
  | bevel(sharp, 0.02, segs=2)
  | mat("carrier_hull", color=(0.17, 0.23, 0.32), metallic=0.84, roughness=0.26)

_fin = box(0.09, 0.58, 0.40) | bevel(sharp, 0.012, segs=2) | mat("gpu_fins", color=(0.38, 0.45, 0.56), metallic=0.90, roughness=0.20)
heatsinks = inst(_fin, at=[(-0.80 + i * 0.20, -0.22, 1.18) for i in range(9)], group="carrier/heatsinks")

_reactor = revolve([(0.01,0.0),(0.30,0.0),(0.32,0.18),(0.24,0.68),(0.28,0.82),(0.01,0.82)], segs=24) | smooth(35) | mat("reactor_stack", color=(0.24, 0.29, 0.38), metallic=0.86, roughness=0.22)
reactors = inst(_reactor, at=[(-0.78, 0.52, 0.98), (0.78, 0.52, 0.98)], group="carrier/reactors")

_rglow = torus(0.30, 0.04) | mat("carrier_beacon", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.2)
reactor_rings = inst(_rglow, at=[(-0.78, 0.52, 1.84), (0.78, 0.52, 1.84)], group="carrier/beacons")

deck_beacon = box(1.20, 0.08, 0.07, at=(0.0, -0.62, 1.015))
  | bevel(sharp, 0.01)
  | mat("carrier_beacon", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.2)
`.trim()

    case 'worker-pod':
      return `
capsule = revolve([(0.01,0.0),(0.38,0.18),(0.46,0.58),(0.42,1.02),(0.24,1.32),(0.01,1.42)], segs=28)
  | smooth(35)
  | mat("pod_shell", color=(0.20, 0.24, 0.32), metallic=0.80, roughness=0.24)

_fin = extrude2d([(0.0,-0.04),(0.34,-0.14),(0.28,0.28),(0.0,0.34)], -0.03, 0.03) | rot(90, 0, 0) | bevel(sharp, 0.008, segs=2) | mat("pod_fins", color=${acc}, metallic=0.66, roughness=0.22)
fins = inst(_fin, at=[(0, 0.49, 0.34), (-0.42, -0.24, 0.34), (0.42, -0.24, 0.34)], rot=[(0, 0, 90), (0, 0, 210), (0, 0, 330)], group="pod/fins")

belt = torus(0.505, 0.035, at=(0, 0, 0.72))
  | mat("pod_eye", color=${acc}, metallic=0.20, roughness=0.10, emissive=${emi}, emissive_strength=2.3)

eye = cyl(0.11, 0.06, axis=y, at=(0, -0.475, 0.98))
  | bevel(top_rim, 0.015, segs=2)
  | mat("pod_eye", color=${acc}, metallic=0.20, roughness=0.10, emissive=${emi}, emissive_strength=2.4)
`.trim()

    case 'wiki-spire':
      return `
plinth = cyl(0.60, 0.24, segs=6, z0=0.0)
  | bevel(top_rim, 0.03, segs=2)
  | mat("wiki_halo", color=(0.82, 0.89, 0.97), metallic=0.90, roughness=0.18)

spire = loft([(0.24, [(-0.46,0),(-0.23,0.40),(0.23,0.40),(0.46,0),(0.23,-0.40),(-0.23,-0.40)]), (1.55, [(-0.26,0),(-0.13,0.22),(0.13,0.22),(0.26,0),(0.13,-0.22),(-0.13,-0.22)]), (2.30, [(-0.04,0),(-0.02,0.035),(0.02,0.035),(0.04,0),(0.02,-0.035),(-0.02,-0.035)])])
  | bevel(sharp, 0.008, segs=2)
  | mat("wiki_crystal", color=${acc}, metallic=0.68, roughness=0.12, emissive=${emi}, emissive_strength=1.15, transmission=0.45, alpha=0.92)

halo = torus(0.70, 0.045, at=(0, 0, 1.38))
  | mat("wiki_halo", color=(0.86, 0.93, 1.0), metallic=0.90, roughness=0.16)
`.trim()

    case 'memory-cube':
      return `
lattice = box(1.16, 1.16, 1.16, at=(0, 0, 0.62))
  | cut(box(0.76, 0.76, 1.32, at=(0, 0, 0.62)))
  | cut(box(1.32, 0.76, 0.76, at=(0, 0, 0.62)))
  | cut(box(0.76, 1.32, 0.76, at=(0, 0, 0.62)))
  | bevel(sharp, 0.03, segs=2)
  | mat("memory_vault", color=${acc}, metallic=0.78, roughness=0.22)

core = sphere(0.32, at=(0, 0, 0.62))
  | smooth(35)
  | mat("memory_core", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.5)
`.trim()

    case 'skill-cartridge':
      return `
body = extrude2d([(-0.54,-0.17),(0.54,-0.17),(0.54,0.17),(-0.54,0.17)], 0.22, 1.48)
  | add(box(1.18, 0.38, 0.24, at=(0, 0, 1.44)))
  | cut(box(0.74, 0.08, 0.48, at=(0, -0.16, 0.88)))
  | bevel(sharp, 0.012, segs=2)
  | mat("cartridge_body", color=${acc}, metallic=0.68, roughness=0.24)

_pin = box(0.09, 0.18, 0.22) | bevel(sharp, 0.008) | mat("gold_pins", color=(0.96, 0.78, 0.22), metallic=0.94, roughness=0.16)
pins = inst(_pin, at=[(-0.36 + i * 0.18, 0, 0.11) for i in range(5)], group="cartridge/pins")

badge = box(0.68, 0.04, 0.42, at=(0, -0.14, 0.88))
  | bevel(sharp, 0.006)
  | mat("skill_label", color=(0.12, 0.16, 0.22), metallic=0.50, roughness=0.28, emissive=${emi}, emissive_strength=1.0)
`.trim()

    case 'mcp-pylon':
      return `
base = cyl(0.64, 0.22, segs=6, z0=0.0)
  | bevel(top_rim, 0.025, segs=2)
  | mat("pylon_tower", color=(0.22, 0.26, 0.35), metallic=0.84, roughness=0.26)

tower = revolve([(0.20, 0.22), (0.40, 0.22), (0.30, 1.56), (0.20, 1.56)], segs=24)
  | smooth(35)
  | mat("pylon_tower", color=(0.22, 0.26, 0.35), metallic=0.84, roughness=0.26)

coil_1 = torus(0.50, 0.055, at=(0, 0, 0.56)) | mat("flux_coils", color=${acc}, metallic=0.76, roughness=0.18)
coil_2 = torus(0.46, 0.055, at=(0, 0, 0.94)) | mat("flux_coils", color=${acc}, metallic=0.76, roughness=0.18)
coil_3 = torus(0.42, 0.055, at=(0, 0, 1.32)) | mat("flux_coils", color=${acc}, metallic=0.76, roughness=0.18)

dish = revolve([(0.01, 1.56), (0.28, 1.56), (0.44, 1.84), (0.38, 1.88), (0.01, 1.66)], segs=24)
  | smooth(35)
  | mat("pylon_tower", color=(0.22, 0.26, 0.35), metallic=0.84, roughness=0.26)

emitter = sphere(0.16, at=(0, 0, 2.02))
  | smooth(35)
  | mat("mcp_emitter", color=${acc}, metallic=0.25, roughness=0.10, emissive=${emi}, emissive_strength=2.5)
`.trim()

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
  }
}
