import { describe, it, expect } from 'vitest'
import {
  shapeSteerInput,
  speedPoiseFactor,
  tireLateralGrip,
  computeWeightTransfer,
  computeDriftArc,
  computeHopOffset,
  computeSlopePitch,
} from '../src/game/driving.js'
import { driftChargeRate } from '../src/game/surface.js'

describe('arcade/simcade driving helpers', () => {
  it('shapes steering with an odd S-curve preserving center finesse and full lock', () => {
    expect(shapeSteerInput(0)).toBe(0)
    expect(shapeSteerInput(1)).toBeCloseTo(1, 5)
    expect(shapeSteerInput(-1)).toBeCloseTo(-1, 5)
    // Smaller near center than linear for fine lane control
    expect(Math.abs(shapeSteerInput(0.3))).toBeLessThan(0.3)
    expect(shapeSteerInput(-0.5)).toBeCloseTo(-shapeSteerInput(0.5), 5)
    // Speed poise drops smoothly as velocity rises
    expect(speedPoiseFactor(0)).toBeGreaterThan(speedPoiseFactor(0.5))
    expect(speedPoiseFactor(0.5)).toBeGreaterThan(speedPoiseFactor(1))
  })

  it('soft-saturates lateral tire grip and shifts weight transfer correctly', () => {
    const low = tireLateralGrip(0.5, 1)
    const high = tireLateralGrip(5.0, 1)
    expect(high).toBeGreaterThan(low)
    expect(high / 5.0).toBeLessThan(low / 0.5) // progressive saturation near limit

    // Braking (negative longAccel) shifts load forward (+bias)
    expect(computeWeightTransfer(0, -18, 0.2)).toBeGreaterThan(0.5)
    // Hard acceleration (positive longAccel) squats rearward (-bias)
    expect(computeWeightTransfer(0, 18, 0.2)).toBeLessThan(-0.5)
  })

  it('locks drift arc without reversing direction and blocks straight-line charge farming', () => {
    const tight = computeDriftArc(1, 1)
    const neutral = computeDriftArc(1, 0)
    const wide = computeDriftArc(1, -1)
    expect(tight.arcFactor).toBeGreaterThan(neutral.arcFactor)
    expect(neutral.arcFactor).toBeGreaterThan(wide.arcFactor)
    expect(wide.arcFactor).toBeGreaterThan(0) // never reverses mid-drift
    expect(wide.chargeSteer).toBe(0)
    expect(tight.chargeSteer).toBeGreaterThan(0.8)

    // Unlocked straight-line drift yields 0 mini-turbo charge
    const none = computeDriftArc(0, 0)
    expect(driftChargeRate(none.chargeSteer, 0, 0, 35)).toBe(0)
    expect(driftChargeRate(tight.chargeSteer, 3.0, 0.5, 35)).toBeGreaterThan(0.5)
  })

  it('computes bounded drift hop arcs and hill slope pitch', () => {
    expect(computeHopOffset(0, 0.14, 0.22)).toBe(0)
    expect(computeHopOffset(0.07, 0.14, 0.22)).toBeCloseTo(0.22, 3)
    expect(computeHopOffset(0.14, 0.14, 0.22)).toBeCloseTo(0, 3)

    expect(computeSlopePitch(4, 0, 16)).toBeGreaterThan(0.2)
    expect(computeSlopePitch(0, 4, 16)).toBeLessThan(-0.2)
    expect(computeSlopePitch(100, 0, 10)).toBeLessThanOrEqual(0.22)
  })
})
