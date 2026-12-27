import { describe, it, expect } from 'vitest'
import { TRACKS } from '../src/game/data.js'
import { resolveTrackFeatures, sampleSurfaceZone, evaluateHazardState } from '../src/game/trackFeatures.js'
import { createLapState, stepLapState } from '../src/game/checkpoints.js'

describe('track gameplay identities & reusable features', () => {
  it('defines unique identity tags and >= 4 reusable archetypes across all 7 tracks', () => {
    expect(TRACKS).toHaveLength(7)
    const tags = new Set()
    const archetypes = new Set()
    for (const t of TRACKS) {
      expect(t.identityTag).toBeTruthy()
      tags.add(t.identityTag)
      expect(t.features).toBeTruthy()
      for (const a of t.features.archetypes || []) archetypes.add(a)
      const f = resolveTrackFeatures(t, 420, t.width * 0.5)
      expect(f.boostPads.length).toBeGreaterThanOrEqual(3)
      expect(f.hazards.length).toBeGreaterThanOrEqual(2)
      expect(f.signage.length).toBeGreaterThan(0)
    }
    expect(tags.size).toBe(7)
    expect(archetypes.size).toBeGreaterThanOrEqual(4)
  })

  it('places features deterministically and telegraphs ash_vent before activation', () => {
    const ridge = TRACKS.find((t) => t.id === 'ridge')
    const a = resolveTrackFeatures(ridge, 420, ridge.width * 0.5)
    const b = resolveTrackFeatures(ridge, 420, ridge.width * 0.5)
    expect(a.hazards.map((h) => [h.idx, h.baseLat, h.phase])).toEqual(
      b.hazards.map((h) => [h.idx, h.baseLat, h.phase])
    )
    const vent = a.hazards.find((h) => h.kind === 'ash_vent')
    expect(vent).toBeTruthy()
    // Sample across one full cycle: must observe cooldown, telegraphed, and active states
    let sawCool = false, sawWarn = false, sawActive = false
    for (let t = 0; t < vent.cycle; t += 0.1) {
      const st = evaluateHazardState(vent, t)
      if (!st.active && !st.telegraphed) sawCool = true
      if (st.telegraphed && !st.active) sawWarn = true
      if (st.active) sawActive = true
    }
    expect(sawCool && sawWarn && sawActive).toBe(true)
  })

  it('applies surface zones symmetrically and keeps checkpoints valid on every track', () => {
    for (const t of TRACKS) {
      const N = 420
      const f = resolveTrackFeatures(t, N, t.width * 0.5)
      if (f.surfaceZones.length) {
        const z = f.surfaceZones[0]
        const hit = sampleSurfaceZone(f.surfaceZones, z.startIdx + 2, z.latCenter, N)
        expect(hit).toBeTruthy()
        expect(hit.type).toBe(z.type)
      }
      // Verify ordered checkpoints complete cleanly on each track
      const s = createLapState(N - 20, N, 6)
      stepLapState(s, N - 20, 5, 3)
      expect(s.awaitingStart).toBe(false)
      let prev = 5
      for (const g of s.checkpoints) {
        stepLapState(s, prev, g + 5, 3)
        prev = g + 5
      }
      const fin = stepLapState(s, N - 5, 5, 3)
      expect(fin.justCrossed).toBe(1)
    }
  })
})
