/**
 * Pure, deterministic driving-assist input transform & Rookie Run tutorial state.
 * Never mutates vehicle state directly. When all assists are off, returns input unchanged.
 */

export const DEFAULT_ASSISTS = {
  steerAssist: 'off', // 'off' | 'standard' | 'high'
  brakeAssist: false,
  autoThrottle: false,
  racingLine: false,
}

export function normalizeAssists(raw = {}) {
  const steerAssist = ['off', 'standard', 'high'].includes(raw.steerAssist) ? raw.steerAssist : 'off'
  return {
    steerAssist,
    brakeAssist: !!raw.brakeAssist,
    autoThrottle: !!raw.autoThrottle,
    racingLine: !!raw.racingLine,
  }
}

/**
 * Visual-only racingLine does NOT mark a run as assisted for leaderboards.
 */
export function hasActiveAssists(assists) {
  if (!assists) return false
  return (assists.steerAssist && assists.steerAssist !== 'off') || !!assists.brakeAssist || !!assists.autoThrottle
}

/**
 * Pure input transform executed inside RaceSim.
 * - autoThrottle applies ONLY during 'racing' (never charges countdown launch boost).
 * - steerAssist gently biases back toward the road near edges / sharp turns (bounded).
 * - brakeAssist progressively eases into upcoming sharp corners without slamming.
 */
export function applyAssists(rawInput, assists, ctx = {}) {
  const input = {
    throttle: rawInput?.throttle ?? 0,
    brake: rawInput?.brake ?? 0,
    steer: rawInput?.steer ?? 0,
    drift: !!rawInput?.drift,
  }
  if (!hasActiveAssists(assists)) return input

  const phase = ctx.phase || 'racing'
  const speed = Math.abs(ctx.speed || 0)
  const maxSpeed = Math.max(10, ctx.maxSpeed || 50)
  const speedRatio = speed / maxSpeed
  const lateral = ctx.lateral || 0
  const halfWidth = Math.max(4, ctx.halfWidth || 9)
  const curveAhead = Math.max(0, Math.min(1, ctx.curveAhead || 0))
  const headingError = ctx.headingError || 0 // desiredTangentHeading - carHeading
  const grip = ctx.grip ?? 1

  // 1. Auto-throttle (never active in countdown so it cannot charge launch boost!)
  if (assists.autoThrottle && phase === 'racing') {
    input.throttle = input.brake > 0.1 ? 0 : 1
  }

  // 2. Bounded braking assist for upcoming sharp corners
  if (assists.brakeAssist && phase === 'racing') {
    const cornerThresh = grip < 0.85 ? 0.36 : 0.45
    if (curveAhead > cornerThresh && speedRatio > 0.6) {
      const severity = Math.min(1, (curveAhead - cornerThresh) / 0.42)
      const assistBrake = Math.min(0.65, severity * Math.min(1, speedRatio) * 0.72)
      if (assistBrake > input.brake) {
        input.brake = assistBrake
        input.throttle = Math.min(input.throttle, Math.max(0, 1 - assistBrake * 1.15))
      }
    }
  }

  // 3. Gentle steering assist (edge guard + curve anticipation — never rails the car)
  if (assists.steerAssist !== 'off' && phase === 'racing' && speed > 4) {
    const strength = assists.steerAssist === 'high' ? 0.46 : 0.26
    let bias = 0
    // Push gently back inside when straying toward/beyond the outer half of the road
    const absLat = Math.abs(lateral)
    if (absLat > halfWidth * 0.55) {
      const edgeFrac = Math.min(1, (absLat - halfWidth * 0.55) / (halfWidth * 0.65))
      // Positive lateral sits on +right (left in heading coords); steer negative to move toward 0
      bias += -Math.sign(lateral) * edgeFrac * strength * 0.75
    }
    // Slight anticipation toward upcoming road heading
    bias += Math.max(-strength * 0.65, Math.min(strength * 0.65, headingError * strength * 0.8))
    const clampedBias = Math.max(-strength, Math.min(strength, bias))
    input.steer = Math.max(-1, Math.min(1, input.steer + clampedBias))
  }

  return input
}

/**
 * Rookie Run tutorial state machine (non-blocking, skippable, replayable).
 */
export const TUTORIAL_STAGES = [
  { id: 'launch', title: 'Launch Boost', action: 'accel' },
  { id: 'brake', title: 'Brake for a Corner', action: 'brake' },
  { id: 'drift', title: 'Drift Mini-Turbo', action: 'drift' },
  { id: 'reset', title: 'Recover to Track', action: 'reset' },
  { id: 'finish', title: 'Finish the Lap', action: 'accel' },
]

export function createTutorialState() {
  return {
    active: true,
    stageIdx: 0,
    completed: [],
    done: false,
    skipped: false,
  }
}

export function stepTutorialState(state, snap = {}) {
  if (!state || !state.active || state.done) return state
  const stage = TUTORIAL_STAGES[state.stageIdx]
  if (!stage) {
    state.done = true
    state.active = false
    return state
  }

  let advanced = false
  if (stage.id === 'launch' && snap.phase === 'racing') advanced = true
  else if (stage.id === 'brake' && snap.brake > 0.25 && snap.speed > 6) advanced = true
  else if (stage.id === 'drift' && snap.driftJustBoosted) advanced = true
  else if (stage.id === 'reset' && snap.justRespawned) advanced = true
  else if (stage.id === 'finish' && snap.finished) advanced = true

  if (advanced) {
    state.completed.push(stage.id)
    state.stageIdx++
    if (state.stageIdx >= TUTORIAL_STAGES.length) {
      state.done = true
      state.active = false
    }
  }
  return state
}
