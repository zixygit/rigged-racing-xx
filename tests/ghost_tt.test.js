import { describe, it, expect } from 'vitest'
import {
  createGhostRecorder,
  recordGhostSample,
  encodeGhost,
  decodeGhost,
  sampleGhostAt,
} from '../src/game/ghost.js'
import { saveTimeTrialRecord, loadTimeTrialRecords, makeTimeTrialKey } from '../src/game/records.js'
import { RaceSim, FIXED_DT } from '../src/game/raceSim.js'

function memStore() {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  }
}

describe('Time Trial ghost & separate record store', () => {
  it('encodes, decodes, interpolates smoothly, and rejects corrupt/version-mismatched ghosts', () => {
    const rec = createGhostRecorder()
    recordGhostSample(rec, 0.0, { x: 0, y: 0, z: 0 }, 0)
    recordGhostSample(rec, 1.0, { x: 10, y: 2, z: 0 }, 1.0)
    const raw = encodeGhost(rec.samples, { key: 'k1', buggyId: 'agera', driverId: 'kai' })
    const decoded = decodeGhost(raw, 'k1')
    expect(decoded).toBeTruthy()
    const mid = sampleGhostAt(decoded, 0.5)
    expect(mid.x).toBeCloseTo(5, 1)
    expect(mid.y).toBeCloseTo(1, 1)
    expect(decodeGhost('{bad', 'k1')).toBeNull()
    expect(decodeGhost(raw.replace('"v":1', '"v":99'), 'k1')).toBeNull()
    expect(decodeGhost(raw, 'wrong_key')).toBeNull()
  })

  it('keeps Time Trial records strictly separate by car, driver, weather, and assist state', () => {
    const store = memStore()
    const a = saveTimeTrialRecord({ trackId: 'cove', buggyId: 'agera', driverId: 'kai', laps: 3, weather: 'clear', assisted: false, time: 60, bestLap: 19.5 }, store)
    expect(a.improvedTotal).toBe(true)
    const b = saveTimeTrialRecord({ trackId: 'cove', buggyId: 'agera', driverId: 'kai', laps: 3, weather: 'clear', assisted: false, time: 64, bestLap: 20.5 }, store)
    expect(b.improvedTotal).toBe(false)
    saveTimeTrialRecord({ trackId: 'cove', buggyId: 'agera', driverId: 'lani', laps: 3, weather: 'clear', assisted: false, time: 58, bestLap: 18.8 }, store)
    expect(Object.keys(loadTimeTrialRecords(store))).toHaveLength(2)
    expect(makeTimeTrialKey({ trackId: 'cove', buggyId: 'agera', driverId: 'kai', laps: 3, weather: 'clear', assisted: false }))
      .not.toBe(makeTimeTrialKey({ trackId: 'cove', buggyId: 'agera', driverId: 'kai', laps: 3, weather: 'clear', assisted: true }))
  })

  it('runs zero AI and disables item boxes in RaceSim timeTrial mode', () => {
    const N = 120
    const centers = Array.from({ length: N }, (_, i) => ({ x: Math.cos((i / N) * Math.PI * 2) * 80, y: 0, z: Math.sin((i / N) * Math.PI * 2) * 80 }))
    const rights = Array.from({ length: N }, (_, i) => ({ x: Math.cos((i / N) * Math.PI * 2), y: 0, z: Math.sin((i / N) * Math.PI * 2) }))
    const tangents = Array.from({ length: N }, (_, i) => ({ x: -Math.sin((i / N) * Math.PI * 2), y: 0, z: Math.cos((i / N) * Math.PI * 2) }))
    const track = {
      def: { id: 'tt', name: 'TT', theme: 'beach' },
      N, halfWidth: 9, length: 500, centers, rights, tangents, curvature: new Float32Array(N),
      itemBoxes: [{ x: centers[10].x, z: centers[10].z, active: true, respawn: 0 }],
      boostPads: [], hazards: [],
      nearestIndex: () => 0,
      lateral: () => 0,
      samplePos: (i, l, o) => { const c = centers[((i % N) + N) % N]; o.x = c.x; o.y = 0; o.z = c.z; return o },
      headingAt: () => 0,
      curvatureAt: () => 0,
    }
    const sim = new RaceSim({ track, config: { mode: 'timeTrial', laps: 1 }, seed: 123, headless: true })
    expect(sim.vehicles).toHaveLength(1)
    expect(track.itemBoxes[0].active).toBe(false)
    sim.step(FIXED_DT, { throttle: 1, brake: 0, steer: 0, drift: false })
    expect(sim.timeTrial).toBe(true)
  })
})
