/**
 * Pure ordered checkpoint & lap validation helpers (no Three.js dependency).
 */

export const DEFAULT_CHECKPOINT_COUNT = 6

/**
 * Evenly spaced intermediate sector checkpoint indices around a closed loop of length N.
 * Example for N = 700, count = 6 -> [100, 200, 300, 400, 500, 600].
 * Gate 0 is always the start/finish line.
 */
export function buildCheckpoints(N, count = DEFAULT_CHECKPOINT_COUNT) {
  const safeN = Math.max(8, Math.floor(N))
  const safeCount = Math.max(2, Math.floor(count))
  const gates = []
  for (let i = 1; i <= safeCount; i++) {
    gates.push(Math.floor((i * safeN) / (safeCount + 1)))
  }
  return gates
}

/**
 * Normalizes an index into [0, N).
 */
export function wrapIdx(idx, N) {
  return ((idx % N) + N) % N
}

/**
 * Returns true if stepping from prevIdx to currIdx along the shorter forward arc
 * (forward delta in (0, N/2)) reaches or crosses gateIdx.
 */
export function crossedForward(prevIdx, currIdx, gateIdx, N) {
  const p = wrapIdx(prevIdx, N)
  const c = wrapIdx(currIdx, N)
  const g = wrapIdx(gateIdx, N)
  const forwardDelta = wrapIdx(c - p, N)
  if (forwardDelta === 0 || forwardDelta >= N * 0.5) return false
  const gateDelta = wrapIdx(g - p, N)
  return gateDelta > 0 && gateDelta <= forwardDelta
}

/**
 * Creates per-vehicle checkpoint/lap state for a closed loop of length N.
 */
export function createLapState(spawnIdx, N, count = DEFAULT_CHECKPOINT_COUNT) {
  const safeN = Math.max(8, Math.floor(N))
  const wrappedSpawn = wrapIdx(spawnIdx, safeN)
  return {
    N: safeN,
    checkpoints: buildCheckpoints(safeN, count),
    spawnIdx: wrappedSpawn,
    awaitingStart: wrappedSpawn > safeN * 0.75,
    nextCheckpoint: 0,
    lastCheckpointIdx: null, // null means still before the first sector / on grid
    lap: 1,
    finished: false,
  }
}

/**
 * Advances checkpoint and lap validation for one movement step (prevIdx -> currIdx).
 * - Preserves awaitingStart on grid starts (crossing line first time starts lap 1 cleanly).
 * - Never decrements lap on reverse crossings.
 * - Requires every intermediate checkpoint to be passed in order before counting a lap.
 * - Crossing the start line with missing checkpoints triggers cutDetected without counting the lap.
 */
export function stepLapState(state, prevIdx, currIdx, totalLaps = 3) {
  const N = state.N
  const p = wrapIdx(prevIdx, N)
  const c = wrapIdx(currIdx, N)
  const out = { justCrossed: 0, cutDetected: false, passedCheckpoint: false, finished: false }

  if (state.finished) return out

  const forwardDelta = wrapIdx(c - p, N)
  const movingForward = forwardDelta > 0 && forwardDelta < N * 0.5
  const movingReverse = forwardDelta >= N * 0.5

  // Reverse movement across the start line must never decrement lap or change progress.
  if (movingReverse && p < N * 0.25 && c > N * 0.75) {
    return out
  }

  // Handle start/finish line crossing (gate 0) in the forward direction.
  if (movingForward && p > N * 0.75 && c < N * 0.25) {
    if (state.awaitingStart) {
      state.awaitingStart = false
      state.lastCheckpointIdx = 0
      state.nextCheckpoint = 0
      state.lap = Math.max(1, state.lap)
      return out
    }

    if (state.nextCheckpoint >= state.checkpoints.length) {
      state.lap = Math.max(1, state.lap) + 1
      state.nextCheckpoint = 0
      state.lastCheckpointIdx = 0
      out.justCrossed = 1
      if (state.lap > totalLaps) {
        state.finished = true
        out.finished = true
      }
      return out
    }

    // Missing required checkpoints: reject lap and flag cut for recovery.
    out.cutDetected = true
    return out
  }

  // Track ordered sector checkpoints once past the start line.
  if (!state.awaitingStart && movingForward) {
    while (state.nextCheckpoint < state.checkpoints.length) {
      const gateIdx = state.checkpoints[state.nextCheckpoint]
      if (!crossedForward(p, c, gateIdx, N)) break
      state.lastCheckpointIdx = gateIdx
      state.nextCheckpoint++
      out.passedCheckpoint = true
    }
  }

  return out
}

/**
 * Returns the fair reset target index: last validated checkpoint, or spawn grid
 * before the first sector is reached. Never uses the car's current nearest index.
 */
export function getResetTargetIdx(state) {
  if (state.lastCheckpointIdx != null) return state.lastCheckpointIdx
  return state.spawnIdx
}

/**
 * Returns validated monotonic race progress for ranking so skipping sectors cannot
 * inflate race position.
 */
export function getValidatedProgress(state, currIdx) {
  const N = state.N
  const idx = wrapIdx(currIdx, N)
  if (state.awaitingStart) {
    // Behind start line: ordered by grid proximity, always < 0 (behind anyone racing).
    return idx > N * 0.5 ? idx - N : -1
  }
  const base = (Math.max(1, state.lap) - 1) * N
  const prevGate = state.nextCheckpoint > 0 ? state.checkpoints[state.nextCheckpoint - 1] : 0
  const nextGate = state.nextCheckpoint < state.checkpoints.length ? state.checkpoints[state.nextCheckpoint] : N - 0.001
  // Clamp raw index inside the active sector so cutting ahead cannot jump rankings.
  const clampedSectorIdx = Math.max(prevGate, Math.min(idx, nextGate))
  return base + clampedSectorIdx
}
