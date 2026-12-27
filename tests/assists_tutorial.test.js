import { describe, it, expect } from 'vitest'
import {
  applyAssists,
  hasActiveAssists,
  createTutorialState,
  stepTutorialState,
} from '../src/game/assists.js'
import { saveRecord, loadRecords, queryRecords } from '../src/game/records.js'

function memStore() {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  }
}

describe('driving assists, tutorial state & record tagging', () => {
  it('leaves input identical when all assists are off (racingLine stays unassisted)', () => {
    const raw = { throttle: 0.4, brake: 0.1, steer: -0.6, drift: true }
    const assists = { steerAssist: 'off', brakeAssist: false, autoThrottle: false, racingLine: true }
    expect(hasActiveAssists(assists)).toBe(false)
    expect(applyAssists(raw, assists, { phase: 'racing', speed: 40, curveAhead: 0.9, lateral: 8, halfWidth: 9 })).toEqual(raw)
  })

  it('never applies autoThrottle during countdown and yields to brake while racing', () => {
    const assists = { steerAssist: 'off', brakeAssist: false, autoThrottle: true, racingLine: false }
    expect(applyAssists({ throttle: 0, brake: 0, steer: 0, drift: false }, assists, { phase: 'countdown' }).throttle).toBe(0)
    expect(applyAssists({ throttle: 0, brake: 0, steer: 0, drift: false }, assists, { phase: 'racing' }).throttle).toBe(1)
    expect(applyAssists({ throttle: 0, brake: 0.8, steer: 0, drift: false }, assists, { phase: 'racing' }).throttle).toBe(0)
  })

  it('bounds steerAssist and brakeAssist deterministically', () => {
    const assists = { steerAssist: 'high', brakeAssist: true, autoThrottle: false, racingLine: false }
    const ctx = { phase: 'racing', speed: 50, maxSpeed: 55, lateral: 10, halfWidth: 9, curveAhead: 0.95, headingError: -1.5, grip: 0.9 }
    const a = applyAssists({ throttle: 1, brake: 0, steer: 0, drift: false }, assists, ctx)
    const b = applyAssists({ throttle: 1, brake: 0, steer: 0, drift: false }, assists, ctx)
    expect(a).toEqual(b)
    expect(a.brake).toBeGreaterThan(0)
    expect(a.brake).toBeLessThanOrEqual(0.65)
    expect(Math.abs(a.steer)).toBeLessThanOrEqual(0.46)
  })

  it('steps Rookie Run tutorial cleanly through all 5 stages', () => {
    const st = createTutorialState()
    stepTutorialState(st, { phase: 'racing' })
    stepTutorialState(st, { brake: 0.6, speed: 20 })
    stepTutorialState(st, { driftJustBoosted: true })
    stepTutorialState(st, { justRespawned: true })
    stepTutorialState(st, { finished: true })
    expect(st.done).toBe(true)
    expect(st.completed).toEqual(['launch', 'brake', 'drift', 'reset', 'finish'])
  })

  it('separates assisted and unassisted records cleanly', () => {
    const store = memStore()
    saveRecord({ trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', assisted: false, buggy: 'agera', time: 62 }, store)
    saveRecord({ trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', assisted: true, buggy: 'agera', time: 58 }, store)
    const all = loadRecords(store)
    expect(queryRecords(all, { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', assisted: false })).toHaveLength(1)
    expect(queryRecords(all, { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', assisted: true })).toHaveLength(1)
    expect(queryRecords(all, { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', assisted: 'ALL' })).toHaveLength(2)
  })
})
