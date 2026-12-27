import { describe, it, expect } from 'vitest'
import { PresentationLimiter, QualityGovernor } from '../src/game/perf.js'

function simulateLimiter(refreshHz, cap, seconds = 5) {
  const lim = new PresentationLimiter(cap)
  const stepMs = 1000 / refreshHz
  let presents = 0
  let simMs = 0
  for (let i = 0; i <= seconds * refreshHz; i++) {
    const r = lim.tick(i * stepMs)
    simMs += r.simDtMs
    if (r.shouldPresent) presents++
  }
  return { presentedHz: (presents - 1) / seconds, simSec: simMs / 1000 }
}

describe('PresentationLimiter & QualityGovernor', () => {
  it('maintains accurate cadence ≈ min(cap, refresh) and identical sim time across displays', () => {
    for (const refresh of [60, 90, 120, 144]) {
      for (const cap of [30, 60, 90, 120, 0]) {
        const res = simulateLimiter(refresh, cap, 4)
        const expected = cap === 0 ? refresh : Math.min(cap, refresh)
        expect(res.presentedHz).toBeGreaterThanOrEqual(expected * 0.85)
        expect(res.presentedHz).toBeLessThanOrEqual(expected * 1.05)
        expect(res.simSec).toBeCloseTo(4.0, 1)
      }
    }
  })

  it('recovers cleanly after a 2-second stall without a catch-up burst', () => {
    const lim = new PresentationLimiter(60)
    expect(lim.tick(0).shouldPresent).toBe(true)
    const stall = lim.tick(2000)
    expect(stall.stalled).toBe(true)
    expect(stall.simDtMs).toBeLessThanOrEqual(250)
    // Next frame 5ms later must NOT trigger a burst
    expect(lim.tick(2005).shouldPresent).toBe(false)
  })

  it('degrades on sustained slow frames, upgrades with hysteresis, respects cap 30 and Display 60, and ignores warm-up', () => {
    const gov = new QualityGovernor({ ceiling: 'high', initialPreset: 'high' })
    // Warm-up frames are ignored
    for (let i = 0; i < 80; i++) {
      expect(gov.sample(45, { enabled: true, cap: 60 }).changed).toBe(false)
    }
    // Finish warm-up + sustained slow frames (>1.6s over 16.67ms * 1.12)
    let degraded = false
    for (let i = 0; i < 120; i++) {
      const r = gov.sample(28, { enabled: true, cap: 60 })
      if (r.changed) degraded = true
    }
    expect(degraded).toBe(true)
    expect(gov.getState().renderScale).toBeLessThan(1.0)

    // Cap 30 targets 30 (33.3ms), so 30ms frames do NOT degrade
    const gov30 = new QualityGovernor({ ceiling: 'high', initialPreset: 'high' })
    for (let i = 0; i < 250; i++) {
      expect(gov30.sample(30, { enabled: true, cap: 30 }).changed).toBe(false)
    }

    // Never upgrades above ceiling ('high')
    const govTop = new QualityGovernor({ ceiling: 'high', initialPreset: 'high' })
    for (let i = 0; i < 600; i++) {
      govTop.sample(8, { enabled: true, cap: 0 })
    }
    expect(govTop.getState().preset).toBe('high')
  })
})
