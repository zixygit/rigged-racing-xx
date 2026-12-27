/**
 * Pure drivetrain RPM / gear / shift / load model (no Web Audio / DOM dependency).
 * Consumed by AudioEngine for both WAV crossfade and fallback synthesis.
 */

export const DRIVETRAIN_PROFILES = {
  agera: {
    gears: [3.2, 2.25, 1.65, 1.28, 1.02, 0.84],
    finalDrive: 3.1,
    idleRpm: 1050,
    redline: 8600,
    shiftUp: 8050,
    shiftDown: 3900,
    tone: 1.08,
    volume: 1.0,
    bassBoost: 0.9,
  },
  senna: {
    gears: [3.35, 2.38, 1.76, 1.36, 1.08, 0.88],
    finalDrive: 3.25,
    idleRpm: 1150,
    redline: 8800,
    shiftUp: 8250,
    shiftDown: 4100,
    tone: 1.16,
    volume: 1.0,
    bassBoost: 0.82,
  },
  testarossa: {
    gears: [3.1, 2.15, 1.56, 1.18, 0.92],
    finalDrive: 3.3,
    idleRpm: 950,
    redline: 7600,
    shiftUp: 7050,
    shiftDown: 3400,
    tone: 1.02,
    volume: 0.98,
    bassBoost: 1.0,
  },
  challenger: {
    gears: [2.95, 2.02, 1.44, 1.08, 0.82],
    finalDrive: 3.15,
    idleRpm: 780,
    redline: 6600,
    shiftUp: 6150,
    shiftDown: 2700,
    tone: 0.78,
    volume: 1.08,
    bassBoost: 1.28,
  },
  mustang: {
    gears: [3.05, 2.12, 1.52, 1.16, 0.88],
    finalDrive: 3.3,
    idleRpm: 840,
    redline: 7100,
    shiftUp: 6600,
    shiftDown: 3000,
    tone: 0.86,
    volume: 1.04,
    bassBoost: 1.18,
  },
  gls580: {
    gears: [3.2, 2.18, 1.54, 1.16, 0.88],
    finalDrive: 3.45,
    idleRpm: 700,
    redline: 6200,
    shiftUp: 5750,
    shiftDown: 2450,
    tone: 0.72,
    volume: 0.9,
    bassBoost: 1.22,
  },
}

export function getDrivetrainProfile(buggyId) {
  return DRIVETRAIN_PROFILES[buggyId] || DRIVETRAIN_PROFILES.agera
}

export function createDrivetrainState(buggyId = 'agera') {
  const profile = getDrivetrainProfile(buggyId)
  return {
    buggyId,
    profile,
    gear: 1,
    rpm: profile.idleRpm,
    rpmNorm: 0,
    load: 0,
    shiftCooldown: 0,
    shiftEvent: null,
    overrun: 0,
    revHold: 0,
  }
}

/**
 * Steps the drivetrain model without mutating gameplay state.
 * Returns { gear, rpm, rpmNorm, load, shiftEvent, overrun }.
 */
export function stepDrivetrain(state, telemetry, dt) {
  const p = state.profile
  const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 0))
  const speed = Math.abs(Number(telemetry?.speed) || 0)
  const maxSpeed = Math.max(10, Number(telemetry?.maxSpeed) || 50)
  const throttle = Math.max(0, Math.min(1, Number(telemetry?.throttle) || 0))
  const brake = Math.max(0, Math.min(1, Number(telemetry?.brake) || 0))
  const boosting = !!telemetry?.boosting
  const countdown = !!telemetry?.countdown
  const slipping = Math.max(0, Math.min(1, Number(telemetry?.slipNorm) || 0))

  if (state.shiftCooldown > 0) state.shiftCooldown = Math.max(0, state.shiftCooldown - safeDt)
  state.shiftEvent = null

  // Neutral / countdown revving
  if (countdown || speed < 1.2) {
    state.gear = 1
    const targetRev = countdown
      ? p.idleRpm + throttle * (p.redline * 0.86 - p.idleRpm)
      : p.idleRpm + throttle * (p.redline * 0.42 - p.idleRpm)
    const rate = targetRev > state.rpm ? 9.0 : 5.5
    state.rpm += (targetRev - state.rpm) * (1 - Math.exp(-safeDt * rate))
    state.rpm = Math.max(p.idleRpm, Math.min(p.redline, state.rpm))
    state.rpmNorm = (state.rpm - p.idleRpm) / Math.max(1, p.redline - p.idleRpm)
    state.load = throttle
    state.overrun = 0
    return { gear: state.gear, rpm: state.rpm, rpmNorm: state.rpmNorm, load: state.load, shiftEvent: null, overrun: 0 }
  }

  // Wheel RPM approximation from current speed ratio & active gear ratio
  const speedNorm = Math.min(1.38, speed / maxSpeed)
  const gearIdx = Math.max(0, Math.min(p.gears.length - 1, state.gear - 1))
  const topGear = p.gears[p.gears.length - 1]
  const gearRatio = p.gears[gearIdx] / topGear
  const targetRpm =
    p.idleRpm +
    speedNorm * (p.redline - p.idleRpm) * 0.82 * gearRatio +
    (boosting ? 480 : 0) +
    slipping * 280 +
    (throttle > 0.05 ? throttle * 220 : -180)

  // Shift up / down hysteresis
  if (state.shiftCooldown <= 0) {
    if (targetRpm >= p.shiftUp && state.gear < p.gears.length && throttle > 0.15) {
      state.gear++
      state.shiftCooldown = 0.24
      state.shiftEvent = 'up'
    } else if (targetRpm <= p.shiftDown && state.gear > 1) {
      state.gear--
      state.shiftCooldown = 0.24
      state.shiftEvent = 'down'
    }
  }

  // Recompute RPM after any gear change for smooth clutch drop/blip
  const newGearRatio = p.gears[state.gear - 1] / topGear
  const postRpm = Math.max(
    p.idleRpm,
    Math.min(
      p.redline,
      p.idleRpm +
        speedNorm * (p.redline - p.idleRpm) * 0.82 * newGearRatio +
        (boosting ? 480 : 0) +
        slipping * 280 +
        (throttle > 0.05 ? throttle * 220 : -180)
    )
  )

  const prevRpm = state.rpm
  const response = throttle > 0.05 ? 11.5 : brake > 0.1 ? 8.5 : 4.5
  state.rpm += (postRpm - state.rpm) * (1 - Math.exp(-safeDt * response))
  state.rpm = Math.max(p.idleRpm, Math.min(p.redline, state.rpm))
  state.rpmNorm = (state.rpm - p.idleRpm) / Math.max(1, p.redline - p.idleRpm)

  // Engine braking / overrun burble on liftoff from high RPM
  const liftoff = throttle < 0.08 && prevRpm > p.idleRpm + (p.redline - p.idleRpm) * 0.45
  state.overrun = liftoff ? Math.min(1, state.overrun + safeDt * 4) : Math.max(0, state.overrun - safeDt * 5)
  state.load = Math.max(0, Math.min(1, throttle * 0.85 + (boosting ? 0.3 : 0) - brake * 0.35))

  return {
    gear: state.gear,
    rpm: state.rpm,
    rpmNorm: state.rpmNorm,
    load: state.load,
    shiftEvent: state.shiftEvent,
    overrun: state.overrun,
  }
}
