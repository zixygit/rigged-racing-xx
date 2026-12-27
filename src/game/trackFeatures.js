/**
 * Reusable, deterministic, data-driven track feature generator and evaluators.
 * Zero Three.js dependency — shared symmetrically by RaceSim (player + AI)
 * and Track rendering.
 */
import { mulberry32 } from './math.js'

export const ZONE_TYPES = {
  tide_wash: {
    id: 'tide_wash',
    label: 'TIDE WASH',
    pattern: 'wave',
    color: 0x35c9e0,
    grip: 0.9,
    brake: 0.88,
    speed: 0.86,
    accel: 0.9,
    driftCharge: 1.08,
    slideDamp: 0.88,
  },
  leaf_litter: {
    id: 'leaf_litter',
    label: 'LEAF LITTER',
    pattern: 'speck',
    color: 0xb67a2c,
    grip: 0.82,
    brake: 0.84,
    speed: 0.95,
    accel: 0.94,
    driftCharge: 1.16,
    slideDamp: 0.8,
  },
  sand_pocket: {
    id: 'sand_pocket',
    label: 'SOFT SAND',
    pattern: 'ripple',
    color: 0xd9a95e,
    grip: 0.88,
    brake: 0.92,
    speed: 0.8,
    accel: 0.82,
    driftCharge: 1.05,
    slideDamp: 0.92,
  },
  ice_patch: {
    id: 'ice_patch',
    label: 'BLACK ICE',
    pattern: 'glint',
    color: 0xaee8ff,
    grip: 0.68,
    brake: 0.66,
    speed: 0.97,
    accel: 0.9,
    driftCharge: 1.24,
    slideDamp: 0.62,
  },
}

function hashId(id) {
  let h = 2166136261 >>> 0
  const s = String(id || 'cove')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * Resolves declarative track feature specs into deterministic, index-based
 * zones, hazards, boost pads, and warning signage.
 */
export function resolveTrackFeatures(trackDef, N, halfWidth) {
  const specs = trackDef?.features || {}
  const rng = mulberry32(hashId(trackDef?.id) ^ 0x9e3779b9)

  // 1. Surface zones
  const surfaceZones = []
  for (const zSpec of specs.zones || []) {
    const def = ZONE_TYPES[zSpec.type] || ZONE_TYPES.leaf_litter
    const startIdx = Math.floor(((zSpec.u ?? 0.25) % 1) * N)
    const span = Math.max(8, Math.floor((zSpec.len ?? 0.06) * N))
    const latOffset = zSpec.lat != null ? zSpec.lat * halfWidth : 0
    const width = Math.max(3.2, (zSpec.width ?? 0.45) * halfWidth)
    surfaceZones.push({
      id: `${def.id}_${surfaceZones.length}`,
      type: def.id,
      label: def.label,
      pattern: def.pattern,
      color: def.color,
      startIdx,
      endIdx: (startIdx + span) % N,
      span,
      latCenter: latOffset,
      halfSpanLat: width * 0.5,
      grip: def.grip,
      brake: def.brake,
      speed: def.speed,
      accel: def.accel,
      driftCharge: def.driftCharge,
      slideDamp: def.slideDamp,
    })
  }

  // 2. Telegraphed hazards (always deterministic & never blocking the full center line)
  const hazards = []
  for (let k = 0; k < (specs.hazards || []).length; k++) {
    const hs = specs.hazards[k]
    const idx = Math.floor(((hs.u ?? 0.3 + k * 0.2) % 1) * N)
    const kind = hs.kind || 'swing_rock'
    const baseLat = hs.lat != null ? hs.lat * (halfWidth - 2.6) : (k % 2 === 0 ? 1 : -1) * Math.min(3.5, halfWidth * 0.4)
    const amp = hs.amp != null ? hs.amp : kind === 'ash_vent' ? 0 : Math.min(4.6, halfWidth - 3.2)
    const cycle = hs.cycle ?? (kind === 'ash_vent' ? 4.4 : 0)
    const phase = hs.phase != null ? hs.phase : rng() * Math.PI * 2
    hazards.push({
      id: `${kind}_${k}`,
      kind,
      idx,
      baseLat,
      lat: baseLat,
      amp,
      speed: hs.speed ?? (kind === 'rolling_log' ? 0.65 : 0.55),
      phase,
      cycle,
      radius: hs.radius ?? (kind === 'ash_vent' ? 2.4 : kind === 'rolling_log' ? 1.8 : 1.5),
      mesh: null,
      warnRing: null,
    })
  }

  // 3. Risk/reward boost lines
  const boostPads = []
  for (let k = 0; k < (specs.boosts || []).length; k++) {
    const bs = specs.boosts[k]
    const idx = Math.floor(((bs.u ?? 0.2 + k * 0.25) % 1) * N)
    const lat = (bs.lat ?? 0) * Math.max(2, halfWidth - 3.2)
    boostPads.push({ idx, lat, radius: bs.radius ?? 3.8, mesh: null })
  }

  // 4. Warning signage ahead of zones and hazards
  const signage = []
  for (const z of surfaceZones) {
    signage.push({
      kind: 'zone_warn',
      label: z.label,
      color: z.color,
      idx: (z.startIdx - 12 + N) % N,
      side: z.latCenter >= 0 ? 1 : -1,
    })
  }
  for (const h of hazards) {
    signage.push({
      kind: 'hazard_warn',
      label: h.kind === 'ash_vent' ? 'VENT' : h.kind === 'rolling_log' ? 'LOG' : 'HAZARD',
      color: h.kind === 'ash_vent' ? 0xff5a2a : 0xffbe3b,
      idx: (h.idx - 13 + N) % N,
      side: h.baseLat >= 0 ? 1 : -1,
    })
  }

  return { surfaceZones, hazards, boostPads, signage }
}

/**
 * Checks whether (idx, lat) lies inside a wrap-safe surface zone.
 */
export function isInSurfaceZone(zone, idx, lat, N) {
  const rel = ((idx - zone.startIdx) % N + N) % N
  if (rel > zone.span) return false
  return Math.abs(lat - zone.latCenter) <= zone.halfSpanLat
}

/**
 * Returns the active surface zone modifier at (idx, lat), or null if clear tarmac.
 * Used identically for player and AI.
 */
export function sampleSurfaceZone(zones, idx, lat, N) {
  if (!zones || !zones.length) return null
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i]
    if (isInSurfaceZone(z, idx, lat, N)) return z
  }
  return null
}

/**
 * Pure deterministic hazard state evaluator shared by RaceSim & Track visual update.
 * For pulsing ash_vent: cooldown -> telegraph (clear warning!) -> active burst.
 */
export function evaluateHazardState(h, simTime) {
  if (h.kind === 'ash_vent') {
    const period = h.cycle || 4.4
    const phaseTime = ((simTime + h.phase) % period + period) % period
    const warnStart = period * 0.45
    const activeStart = period * 0.72
    const telegraphed = phaseTime >= warnStart && phaseTime < activeStart
    const active = phaseTime >= activeStart
    return {
      active,
      telegraphed,
      lat: h.baseLat,
      radius: h.radius,
      progress: active ? (phaseTime - activeStart) / (period - activeStart) : telegraphed ? (phaseTime - warnStart) / (activeStart - warnStart) : 0,
    }
  }
  const lat = h.baseLat + Math.sin(simTime * h.speed + h.phase) * h.amp
  return {
    active: true,
    telegraphed: false,
    lat,
    radius: h.radius,
    progress: 0,
  }
}
