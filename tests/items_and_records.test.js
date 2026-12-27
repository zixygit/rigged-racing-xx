import { describe, it, expect } from 'vitest'
import { ITEM_WEIGHTS } from '../src/game/data.js'
import {
  RECORDS_KEY,
  LEGACY_RECORDS_KEY,
  loadRecords,
  saveRecord,
  clearAllRecords,
  queryRecords,
} from '../src/game/records.js'

function createMemStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    has: (k) => map.has(k),
  }
}

describe('item weights', () => {
  it('keeps all 6 items active and differentiates front vs back', () => {
    const keys = ['turbo', 'rocket', 'oil', 'shield', 'mine', 'shock']
    for (const bucket of ['front', 'mid', 'back']) {
      for (const k of keys) expect(ITEM_WEIGHTS[bucket][k]).toBeGreaterThan(0)
    }
    expect(ITEM_WEIGHTS.front.shield).toBeGreaterThan(ITEM_WEIGHTS.back.shield)
    expect(ITEM_WEIGHTS.front.oil).toBeGreaterThan(ITEM_WEIGHTS.back.oil)
    expect(ITEM_WEIGHTS.back.turbo).toBeGreaterThan(ITEM_WEIGHTS.front.turbo)
    expect(ITEM_WEIGHTS.back.rocket).toBeGreaterThan(ITEM_WEIGHTS.front.rocket)
    expect(ITEM_WEIGHTS.back.shock).toBeGreaterThan(ITEM_WEIGHTS.front.shock)
  })
})

describe('versioned v3 records & migration safety', () => {
  it('separates laps, difficulty, class, and weather, ignores legacy v2, and clears both', () => {
    const store = createMemStorage({
      [LEGACY_RECORDS_KEY]: JSON.stringify({ cove: [{ time: 12.3, buggy: 'agera' }] }),
    })

    // Legacy v2 is untouched and unused
    expect(loadRecords(store)).toEqual({})
    expect(store.has(LEGACY_RECORDS_KEY)).toBe(true)

    const r1 = saveRecord({ trackId: 'cove', laps: 1, difficulty: 'normal', carClass: 'S', weather: 'clear', buggy: 'agera', time: 20, bestLap: 20 }, store)
    expect(r1.isPersonalBest).toBe(true)

    const r3 = saveRecord({ trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', buggy: 'agera', time: 62, bestLap: 19.5 }, store)
    expect(r3.isPersonalBest).toBe(true)

    saveRecord({ trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'rain', buggy: 'agera', time: 71, bestLap: 22.8 }, store)
    saveRecord({ trackId: 'cove', laps: 3, difficulty: 'hard', carClass: 'S', weather: 'clear', buggy: 'agera', time: 59, bestLap: 19.0 }, store)
    saveRecord({ trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'B', weather: 'clear', buggy: 'mustang', time: 69, bestLap: 22.0 }, store)

    const all = loadRecords(store)
    expect(queryRecords(all, { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear' })).toHaveLength(1)
    expect(queryRecords(all, { trackId: 'cove', laps: 1, difficulty: 'normal', carClass: 'S', weather: 'clear' })).toHaveLength(1)
    expect(queryRecords(all, { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'rain' })).toHaveLength(1)
    expect(queryRecords(all, { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'ALL', weather: 'clear' })).toHaveLength(2)

    clearAllRecords(store)
    expect(store.has(RECORDS_KEY)).toBe(false)
    expect(store.has(LEGACY_RECORDS_KEY)).toBe(false)
  })

  it('survives malformed storage cleanly and keeps top 8', () => {
    const bad = createMemStorage({ [RECORDS_KEY]: '{not-valid-json' })
    expect(loadRecords(bad)).toEqual({})

    const store = createMemStorage()
    for (let i = 0; i < 12; i++) {
      saveRecord({ trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear', buggy: 'agera', time: 80 - i }, store)
    }
    const rows = queryRecords(loadRecords(store), { trackId: 'cove', laps: 3, difficulty: 'normal', carClass: 'S', weather: 'clear' })
    expect(rows).toHaveLength(8)
    expect(rows[0].time).toBe(69)
  })
})
