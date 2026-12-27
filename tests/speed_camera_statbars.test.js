import { describe, it, expect } from 'vitest'
import { BUGGIES } from '../src/game/data.js'
import { normalizeSettings } from '../src/game/settings.js'
import { CURB_WIDTH, classifySurface, surfaceSpeedFactor, driftChargeRate } from '../src/game/surface.js'

describe('speed rebalance, camera normalization & surface bands', () => {
  it('places fastest car in 190-210 km/h and slowest in 145-165 km/h preserving rank order', () => {
    const agera = BUGGIES.find((b) => b.id === 'agera')
    const gls = BUGGIES.find((b) => b.id === 'gls580')
    const ageraKmh = agera.stats.maxSpeed * 3.6
    const glsKmh = gls.stats.maxSpeed * 3.6
    expect(ageraKmh).toBeGreaterThanOrEqual(190)
    expect(ageraKmh).toBeLessThanOrEqual(210)
    expect(glsKmh).toBeGreaterThanOrEqual(145)
    expect(glsKmh).toBeLessThanOrEqual(165)

    // No stat exceeds updated StatBars normalizers (60 / 15.5 / 1.3 / 1.4)
    for (const b of BUGGIES) {
      expect(b.stats.maxSpeed / 60).toBeLessThan(1)
      expect(b.stats.accel / 15.5).toBeLessThan(1)
      expect(b.stats.handling / 1.3).toBeLessThan(1)
      expect(b.stats.brake / 1.4).toBeLessThan(1)
    }
    expect(agera.rank).toBe(1)
    expect(agera.rating).toBeGreaterThan(BUGGIES[1].rating)
  })

  it('normalizes unknown cameraMode values to chase', () => {
    expect(normalizeSettings({ cameraMode: 'bumper' }).cameraMode).toBe('bumper')
    expect(normalizeSettings({ cameraMode: 'far' }).cameraMode).toBe('far')
    expect(normalizeSettings({ cameraMode: 'orbit-invalid' }).cameraMode).toBe('chase')
  })

  it('aligns curb band and blocks straight-line drift farming', () => {
    expect(classifySurface(8.9, 9)).toBe('road')
    expect(classifySurface(9.4, 9)).toBe('curb')
    expect(surfaceSpeedFactor('curb')).toBe(1.0)
    expect(classifySurface(9 + CURB_WIDTH + 0.5, 9)).toBe('shoulder')
    expect(classifySurface(9 + CURB_WIDTH + 1.5, 9)).toBe('offroad')
    expect(driftChargeRate(0, 0, 0, 40)).toBe(0)
    expect(driftChargeRate(0.9, 2.5, 0.5, 40)).toBeGreaterThan(0.7)
  })
})
