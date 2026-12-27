import { describe, it, expect } from 'vitest'
import { createLapState, stepLapState, getResetTargetIdx, getValidatedProgress } from '../src/game/checkpoints.js'

describe('ordered checkpoints & fair reset', () => {
  it('validates grid start, rejects cuts, ignores reverse crossing, and finishes 3 laps', () => {
    const N = 420
    const s = createLapState(390, N, 6)
    expect(s.awaitingStart).toBe(true)
    expect(s.lap).toBe(1)
    expect(getResetTargetIdx(s)).toBe(390)
    expect(getValidatedProgress(s, 390)).toBeLessThan(0)

    // Reverse crossing before start does nothing
    const rev0 = stepLapState(s, 10, 410, 3)
    expect(s.lap).toBe(1)
    expect(rev0.justCrossed).toBe(0)

    // First forward crossing clears awaitingStart
    const startRes = stepLapState(s, 410, 10, 3)
    expect(s.awaitingStart).toBe(false)
    expect(s.lap).toBe(1)
    expect(startRes.justCrossed).toBe(0)
    expect(startRes.cutDetected).toBe(false)

    // Cutting straight to start line rejects the lap
    const cutRes = stepLapState(s, 400, 5, 3)
    expect(cutRes.cutDetected).toBe(true)
    expect(s.lap).toBe(1)
    expect(getResetTargetIdx(s)).toBe(0)

    // Pass first checkpoint, verify progress cannot jump past active sector
    const cp1 = stepLapState(s, 10, 80, 3)
    expect(cp1.passedCheckpoint).toBe(true)
    expect(getResetTargetIdx(s)).toBe(60)
    expect(getValidatedProgress(s, 400)).toBeLessThan(200)

    // Complete 3 valid laps
    for (let lap = 1; lap <= 3; lap++) {
      let prev = lap === 1 ? 80 : 5
      for (const g of s.checkpoints) {
        if (prev < g) {
          stepLapState(s, prev, g + 10, 3)
          prev = g + 10
        }
      }
      const fin = stepLapState(s, 410, 5, 3)
      expect(fin.justCrossed).toBe(1)
      expect(fin.cutDetected).toBe(false)
      if (lap < 3) expect(s.lap).toBe(lap + 1)
      else expect(fin.finished).toBe(true)
    }
  })
})
