/**
 * Pure accessibility palette, motion gating, and UI scale helpers.
 * Never alters car paints in 3D space — affects UI, HUD, minimap, and drift cues only.
 */

export const COLORBLIND_MODES = ['off', 'protanopia', 'deuteranopia', 'tritanopia']
export const REDUCED_MOTION_MODES = ['auto', 'on', 'off']
export const UI_SCALES = [1, 1.15, 1.3]

const PALETTES = {
  off: {
    player: '#35d0c0',
    rival: '#ff8a3d',
    boost: '#ff7a1f',
    danger: '#ff384c',
    safe: '#30e37a',
    warn: '#ffc43d',
    drift1: '#3ad8ff',
    drift2: '#ff7b29',
    drift3: '#d84dff',
    lineStraight: '#30e37a',
    lineMid: '#ffc43d',
    lineBrake: '#ff384c',
  },
  protanopia: {
    player: '#0099ff',
    rival: '#f0b400',
    boost: '#e69f00',
    danger: '#d55e00',
    safe: '#0072b2',
    warn: '#f0e442',
    drift1: '#56b4e9',
    drift2: '#f0e442',
    drift3: '#cc79a7',
    lineStraight: '#56b4e9',
    lineMid: '#f0e442',
    lineBrake: '#d55e00',
  },
  deuteranopia: {
    player: '#0072b2',
    rival: '#e69f00',
    boost: '#f0a500',
    danger: '#d55e00',
    safe: '#56b4e9',
    warn: '#f0e442',
    drift1: '#56b4e9',
    drift2: '#f0e442',
    drift3: '#cc79a7',
    lineStraight: '#56b4e9',
    lineMid: '#f0e442',
    lineBrake: '#d55e00',
  },
  tritanopia: {
    player: '#009e73',
    rival: '#ff5c77',
    boost: '#ff6f59',
    danger: '#e63946',
    safe: '#2ec4b6',
    warn: '#ffb3c1',
    drift1: '#2ec4b6',
    drift2: '#ff9f1c',
    drift3: '#ff4d6d',
    lineStraight: '#2ec4b6',
    lineMid: '#ffd6e0',
    lineBrake: '#e63946',
  },
}

export function getPalette(mode = 'off') {
  return PALETTES[mode] || PALETTES.off
}

export function normalizeColorblindMode(mode) {
  return COLORBLIND_MODES.includes(mode) ? mode : 'off'
}

export function normalizeReducedMotion(mode) {
  return REDUCED_MOTION_MODES.includes(mode) ? mode : 'auto'
}

export function normalizeUiScale(val) {
  const n = Number(val)
  if (UI_SCALES.includes(n)) return n
  if (Number.isFinite(n)) {
    let best = UI_SCALES[0]
    for (const s of UI_SCALES) {
      if (Math.abs(s - n) < Math.abs(best - n)) best = s
    }
    return best
  }
  return 1
}

export function isReducedMotionActive(mode = 'auto', prefersReduced = false) {
  if (mode === 'on') return true
  if (mode === 'off') return false
  return !!prefersReduced
}

export function effectiveMotionFx(motionFx, reducedMode = 'auto', prefersReduced = false) {
  return !!motionFx && !isReducedMotionActive(reducedMode, prefersReduced)
}

export function readPrefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
