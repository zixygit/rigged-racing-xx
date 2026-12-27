import { describe, it, expect } from 'vitest'
import { getConditionProfile } from '../src/game/conditions.js'

describe('weather & theme conditions', () => {
  it('keeps clear Sunset Cove (beach) at exact 1.0 baseline', () => {
    const base = getConditionProfile('beach', 'clear')
    expect(base.grip).toBe(1)
    expect(base.brake).toBe(1)
    expect(base.speed).toBe(1)
    expect(base.accel).toBe(1)
    expect(base.driftCharge).toBe(1)
    expect(base.slideDamp).toBe(1)
  })

  it('reduces grip, braking, and speed monotonically from clear to rain to storm', () => {
    const dry = getConditionProfile('alpine', 'clear')
    const rain = getConditionProfile('alpine', 'rain')
    const storm = getConditionProfile('alpine', 'storm')
    expect(dry.grip).toBeGreaterThan(rain.grip)
    expect(rain.grip).toBeGreaterThan(storm.grip)
    expect(dry.brake).toBeGreaterThan(rain.brake)
    expect(rain.brake).toBeGreaterThan(storm.brake)
    expect(dry.speed).toBeGreaterThan(rain.speed)
    expect(rain.speed).toBeGreaterThan(storm.speed)
  })
})
