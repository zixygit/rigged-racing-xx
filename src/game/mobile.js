/**
 * Pure mobile device detection and multi-touch state helpers (no DOM/React imports).
 */

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i

/**
 * True only on actual phones/tablets — not desktop or laptop touchscreen PCs.
 */
export function isMobileDevice({
  coarsePointer = false,
  hoverNone = false,
  userAgent = '',
  platform = '',
  maxTouchPoints = 0,
} = {}) {
  const ua = String(userAgent || '')
  if (MOBILE_UA_RE.test(ua)) return true
  // iPadOS Safari reports MacIntel with multi-touch points.
  if (platform === 'MacIntel' && maxTouchPoints > 1) return true
  // Pointer-only fallback: strictly require coarse primary pointer AND no hover (phones/tablets).
  return !!(coarsePointer && hoverNone)
}

/**
 * Chooses the default input device label according to the user's system.
 */
export function getDefaultDevice(signals = {}) {
  return isMobileDevice(signals) ? 'touch' : 'keyboard'
}

/**
 * Touch overlay visibility:
 * - 'on' / 'off' honor explicit user overrides in Settings
 * - 'auto' shows controls ONLY on mobile phones/tablets (never on desktop/laptop PCs)
 */
export function shouldShowTouchControls(touchMode, signals = {}) {
  if (touchMode === 'on') return true
  if (touchMode === 'off') return false
  return isMobileDevice(signals)
}

/**
 * Resolves horizontal steering value from active pointer-to-action map.
 * Multiple simultaneous touches never clobber each other: releasing left
 * while right is still held cleanly yields -1 (right).
 */
export function resolveTouchPatch(pointerMap) {
  let left = false
  let right = false
  let gas = false
  let brake = false
  let drift = false
  for (const act of pointerMap.values()) {
    if (act === 'left') left = true
    else if (act === 'right') right = true
    else if (act === 'gas') gas = true
    else if (act === 'brake') brake = true
    else if (act === 'drift') drift = true
  }
  const steer = left && !right ? 1 : right && !left ? -1 : 0
  return {
    steer,
    throttle: gas ? 1 : 0,
    brake: brake ? 1 : 0,
    drift,
    held: { left, right, gas, brake, drift },
  }
}

/**
 * Maps a horizontal clientX inside a steering pad rect to 'left' or 'right'.
 */
export function steerActionFromX(clientX, rect) {
  if (!rect || rect.width <= 0) return 'left'
  const rel = (clientX - rect.left) / rect.width
  return rel < 0.5 ? 'left' : 'right'
}
