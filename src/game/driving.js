/**
 * Pure arcade/simcade driving dynamics helpers (no Three.js or DOM imports).
 * Combines proven racing-game techniques:
 * - Hybrid cubic S-curve steering with speed-sensitive yaw poise
 * - Soft-saturating Pacejka-lite lateral tire grip curve
 * - Quasi-static longitudinal weight transfer (trail-braking bite & exit squat)
 * - Mario Kart / Beach Buggy style locked-arc drift widening & tightening
 * - Slope-follow chassis pitch for hills and crests
 */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t

/**
 * Maps raw steering [-1, 1] through a hybrid cubic S-curve for fine center
 * precision without sacrificing full-lock authority, then scales by speed poise.
 */
export function shapeSteerInput(rawSteer) {
  const x = clamp(rawSteer || 0, -1, 1)
  return Math.sign(x) * (0.52 * Math.abs(x) + 0.48 * Math.pow(Math.abs(x), 3))
}

/**
 * Speed-sensitive steering poise factor: nimble in low-speed hairpins,
 * calm and controllable at 200+ km/h.
 */
export function speedPoiseFactor(speedNorm) {
  const t = clamp(speedNorm || 0, 0, 1)
  return lerp(1.14, 0.72, t * (2 - t * 0.5))
}

/**
 * Soft-saturating tire lateral grip curve (Pacejka-lite approximation).
 * Feels crisp below the limit and transitions progressively into a slide.
 */
export function tireLateralGrip(slipRatio, gripMul = 1) {
  const s = slipRatio || 0
  return (s / (1 + 0.28 * Math.abs(s))) * gripMul
}

/**
 * Quasi-static longitudinal weight transfer [-1, +1]:
 * +1 = nose dive / front axle loaded (braking & lift-off -> sharper turn-in)
 * -1 = rear squat / rear axle loaded (hard throttle & boost -> exit stability)
 */
export function computeWeightTransfer(prevBias, longAccel, dt) {
  const target = clamp(-(longAccel || 0) / 22, -1, 1)
  const alpha = 1 - Math.exp(-Math.max(0, dt || 0) * 9.5)
  return lerp(prevBias || 0, target, alpha)
}

/**
 * Locked-arc drift steering factor (Mario Kart / Beach Buggy Racing style).
 * Once driftDir (-1 right, +1 left) locks on entry:
 * - steering INTO driftDir tightens the arc toward the apex (up to 1.40x)
 * - neutral steering holds a smooth committed drift arc (0.76x)
 * - counter-steering AWAY from driftDir widens the arc gracefully (down to 0.16x)
 *   without abruptly reversing the slide direction mid-corner.
 */
export function computeDriftArc(driftDir, steerInput) {
  if (!driftDir) return { arcFactor: 0, into: 0, chargeSteer: 0 }
  const dir = Math.sign(driftDir)
  const into = clamp(steerInput * dir, -1, 1)
  const arcFactor = clamp(0.76 + into * 0.64, 0.16, 1.4)
  // Only steering into or holding the drift angle contributes to mini-turbo charge.
  const chargeSteer = into >= 0.05 ? clamp(0.28 + into * 0.72, 0, 1) : 0
  return { arcFactor, into, chargeSteer }
}

/**
 * Smooth vertical micro-hop arc (0 -> peak -> 0) over drift initiation.
 */
export function computeHopOffset(hopTimer, duration = 0.14, height = 0.22) {
  if (hopTimer <= 0 || duration <= 0) return 0
  const p = clamp(1 - hopTimer / duration, 0, 1)
  return Math.sin(p * Math.PI) * height
}

/**
 * Computes clamped chassis pitch angle (radians) along track hills/crests.
 */
export function computeSlopePitch(yAhead, yBehind, spanMeters) {
  const span = Math.max(1, spanMeters || 12)
  return clamp(Math.atan2((yAhead || 0) - (yBehind || 0), span), -0.22, 0.22)
}
