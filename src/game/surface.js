/**
 * Shared road/curb/shoulder/off-road surface classifier and drift charge math.
 * Matches visible track geometry in src/game/track.js (asphalt halfWidth + 0.65m curbs).
 */

export const CURB_WIDTH = 0.65
export const SHOULDER_WIDTH = 1.0

/**
 * Classifies lateral distance from track centerline into one of:
 * 'air' | 'road' | 'curb' | 'shoulder' | 'offroad'.
 */
export function classifySurface(absLateral, halfWidth, { airborne = false, fallingOut = false } = {}) {
  if (fallingOut || airborne) return 'air'
  if (absLateral <= halfWidth) return 'road'
  if (absLateral <= halfWidth + CURB_WIDTH) return 'curb'
  if (absLateral <= halfWidth + CURB_WIDTH + SHOULDER_WIDTH) return 'shoulder'
  return 'offroad'
}

/**
 * Top-speed multiplier per surface. Curbs carry NO top-speed penalty.
 */
export function surfaceSpeedFactor(surface) {
  if (surface === 'offroad') return 0.68
  if (surface === 'shoulder') return 0.86
  return 1.0
}

/**
 * Acceleration grip multiplier per surface. Curbs stay planted.
 */
export function surfaceGripFactor(surface) {
  if (surface === 'offroad') return 0.68
  if (surface === 'shoulder') return 0.84
  return 1.0
}

/**
 * Coasting drag multiplier per surface.
 */
export function surfaceDragFactor(surface) {
  if (surface === 'offroad') return 1.25
  if (surface === 'shoulder') return 0.96
  return 0.72
}

/**
 * Camera micro-rumble magnitude matching the shared surface classifier.
 */
export function surfaceRumble(surface, speedAbs, boosting = false) {
  if (surface === 'offroad' && speedAbs > 6) return 0.085
  if (surface === 'shoulder' && speedAbs > 6) return 0.072
  if (surface === 'curb' && speedAbs > 6) return 0.058
  if (boosting) return 0.045
  return 0
}

/**
 * Computes drift mini-turbo charge rate per second.
 * Holding Shift on a straight with little/no steering or slip yields 0 charge
 * so straight-line repeat-farming is impossible.
 */
export function driftChargeRate(steer, slip, curveAhead = 0, speedAbs = 0) {
  if (speedAbs <= 10) return 0
  const steerMag = Math.abs(steer)
  const slipMag = Math.abs(slip)
  if (steerMag < 0.22) return 0
  const steerFactor = Math.max(0, Math.min(1, (steerMag - 0.2) / 0.8))
  const slipFactor = Math.max(0.25, Math.min(1.25, slipMag / 2.4))
  const curveBonus = curveAhead > 0.22 ? 1 + Math.min(0.45, (curveAhead - 0.22) * 0.9) : 0.7
  return 1.15 * steerFactor * slipFactor * curveBonus
}
