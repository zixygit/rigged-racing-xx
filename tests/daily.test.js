import { describe, it, expect } from 'vitest'
import {
  getUtcDateKey,
  getMsUntilUtcMidnight,
  buildDailyChallenge,
  saveDailyResult,
  getDailyBest,
  loadDailyState,
} from '../src/game/daily.js'

function memStore(init = {}) {
  const m = new Map(Object.entries(init))
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  }
}

describe('UTC-seeded Daily Challenge', () => {
  it('generates identical config from UTC date alone and rotates at UTC midnight', () => {
    const a = getUtcDateKey(new Date('2026-12-26T00:00:01Z'))
    const b = getUtcDateKey(new Date('2026-12-26T23:59:59Z'))
    const nextDay = getUtcDateKey(new Date('2026-12-27T00:00:01Z'))
    expect(a).toBe('2026-12-26')
    expect(a).toBe(b)
    expect(nextDay).toBe('2026-12-27')
    expect(buildDailyChallenge(a)).toEqual(buildDailyChallenge(b))
    expect(buildDailyChallenge(a).seed).not.toBe(buildDailyChallenge(nextDay).seed)
    expect(getMsUntilUtcMidnight(new Date('2026-12-26T23:59:00Z'))).toBe(60000)
  })

  it('persists only improving valid results per UTC date and survives corrupt storage', () => {
    const bad = memStore({ 'tiderush.daily.v1': '{broken' })
    expect(loadDailyState(bad).history).toEqual({})

    const store = memStore()
    const r1 = saveDailyResult('2026-12-26', { time: 72.4, bestLap: 23.1, position: 2 }, store)
    expect(r1.improved).toBe(true)
    const r2 = saveDailyResult('2026-12-26', { time: 75.0, bestLap: 24.0, position: 3 }, store)
    expect(r2.improved).toBe(false)
    const r3 = saveDailyResult('2026-12-26', { time: 69.2, bestLap: 22.4, position: 1 }, store)
    expect(r3.improved).toBe(true)
    expect(getDailyBest(r3.state, '2026-12-26').bestTime).toBe(69.2)
    expect(getDailyBest(r3.state, '2026-12-27')).toBeNull()
  })
})
