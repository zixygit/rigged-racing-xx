import { describe, it, expect } from 'vitest'
import { createDrivetrainState, stepDrivetrain } from '../src/game/drivetrain.js'
import { AudioEngine } from '../src/game/audio.js'

describe('drivetrain model & audio fallback', () => {
  it('shifts through gears with hysteresis and clamps RPM at redline', () => {
    const dtState = createDrivetrainState('agera')
    const shifts = []
    for (let i = 0; i < 200; i++) {
      const speed = (i / 200) * 65
      const out = stepDrivetrain(dtState, { speed, maxSpeed: 55.6, throttle: 1, brake: 0, boosting: false, countdown: false }, 1 / 60)
      expect(out.rpm).toBeLessThanOrEqual(dtState.profile.redline)
      expect(out.rpm).toBeGreaterThanOrEqual(dtState.profile.idleRpm)
      if (out.shiftEvent) shifts.push(out.shiftEvent)
    }
    expect(shifts).toContain('up')
    expect(dtState.gear).toBeGreaterThanOrEqual(3)

    // Coasting down shifts back toward lower gears smoothly
    for (let i = 0; i < 180; i++) {
      stepDrivetrain(dtState, { speed: Math.max(2, 45 - i * 0.25), maxSpeed: 55.6, throttle: 0, brake: 0.4 }, 1 / 60)
    }
    expect(dtState.gear).toBeLessThan(dtState.profile.gears.length)
  })

  it('activates fallback synth quietly when WAV loading fails', async () => {
    const engine = new AudioEngine({
      loader: async () => {
        throw new Error('blocked')
      },
    })
    engine.ctx = { decodeAudioData: async () => ({}) }
    await engine.loadEngineLoops()
    expect(engine.useFallbackSynth).toBe(true)
    expect(engine.engineLoaded).toBe(false)
  })
})
