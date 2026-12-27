import { describe, it, expect } from 'vitest'
import { RaceSim, FIXED_DT } from '../src/game/raceSim.js'
import { DIFFICULTIES } from '../src/game/data.js'

function createMockTrack(theme = 'beach') {
  const N = 360
  const R = 140
  const centers = []
  const rights = []
  const tangents = []
  const curvature = []
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2
    centers.push({ x: Math.cos(a) * R, y: 0, z: Math.sin(a) * R })
    tangents.push({ x: -Math.sin(a), y: 0, z: Math.cos(a) })
    rights.push({ x: Math.cos(a), y: 0, z: Math.sin(a) })
    curvature.push(0.28)
  }
  const length = 2 * Math.PI * R
  return {
    def: { id: 'mock', name: 'Mock Ring', theme },
    N,
    halfWidth: 9,
    length,
    centers,
    rights,
    tangents,
    curvature,
    itemBoxes: [{ x: centers[40].x, z: centers[40].z, active: true, respawn: 0 }],
    boostPads: [{ idx: 90, lat: 0, radius: 4 }],
    hazards: [],
    nearestIndex(pos, hint = -1) {
      let best = 0
      let bestD = Infinity
      const start = hint >= 0 ? -24 : 0
      const end = hint >= 0 ? 25 : N
      for (let k = start; k < end; k++) {
        const i = ((hint >= 0 ? hint + k : k) % N + N) % N
        const c = centers[i]
        const d = (c.x - pos.x) ** 2 + (c.z - pos.z) ** 2
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      return best
    },
    lateral(pos, idx) {
      const r = rights[idx]
      const c = centers[idx]
      return (pos.x - c.x) * r.x + (pos.z - c.z) * r.z
    },
    samplePos(idx, lat, out) {
      const i = ((idx % N) + N) % N
      const c = centers[i]
      const r = rights[i]
      out.x = c.x + r.x * lat
      out.y = c.y
      out.z = c.z + r.z * lat
      return out
    },
    headingAt(idx) {
      const t = tangents[((idx % N) + N) % N]
      return Math.atan2(t.x, t.z)
    },
    curvatureAt(idx) {
      return curvature[((idx % N) + N) % N]
    },
  }
}

function runHeadless(seed, difficulty, weather = 'clear', theme = 'beach') {
  const track = createMockTrack(theme)
  const sim = new RaceSim({
    track,
    config: { buggyId: 'agera', laps: 1, difficulty, weather },
    seed,
    headless: true,
  })
  // Drive player using the same AI controller for repeatable full-race verification
  for (let i = 0; i < 60 * 90 && !sim.results; i++) {
    const inp = sim.aiInput(sim.player)
    sim.step(FIXED_DT, inp)
  }
  if (!sim.results) sim.finishRace()
  return sim.results
}

describe('RaceSim determinism, full-field finish & weather impact', () => {
  it('produces identical order, times, and results for the same seed and inputs', () => {
    const a = runHeadless(4242, 'normal', 'clear')
    const b = runHeadless(4242, 'normal', 'clear')
    expect(a.racers.map((r) => [r.name, r.time.toFixed(4)])).toEqual(
      b.racers.map((r) => [r.name, r.time.toFixed(4)])
    )
  })

  it('completes races on all 5 difficulties with numeric times & best laps for every car', () => {
    for (const diff of Object.keys(DIFFICULTIES)) {
      const res = runHeadless(999, diff, 'clear')
      expect(res.racers.length).toBeGreaterThanOrEqual(4)
      for (const r of res.racers) {
        expect(Number.isFinite(r.time)).toBe(true)
        expect(r.time).toBeGreaterThan(0)
        expect(Number.isFinite(r.bestLap)).toBe(true)
        expect(r.bestLap).toBeGreaterThan(0)
      }
    }
  })

  it('makes storm measurably slower than clear dry conditions', () => {
    const clear = runHeadless(777, 'normal', 'clear', 'beach')
    const storm = runHeadless(777, 'normal', 'storm', 'beach')
    expect(storm.time).toBeGreaterThan(clear.time)
  })
})
