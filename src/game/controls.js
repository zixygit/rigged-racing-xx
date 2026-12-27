/**
 * Pure control remapping, validation, conflict handling, input-aware label
 * formatting, and haptic rate-limiting helpers (no DOM/WebGL dependency).
 */

export const KEYBOARD_ACTIONS = ['accel', 'brake', 'left', 'right', 'drift', 'item', 'reset']
export const GAMEPAD_ACTIONS = ['accel', 'brake', 'drift', 'item', 'reset']

export const ACTION_LABELS = {
  accel: 'Accelerate',
  brake: 'Brake / Reverse',
  left: 'Steer Left',
  right: 'Steer Right',
  drift: 'Drift',
  item: 'Use Item',
  reset: 'Reset Car',
  pause: 'Pause',
}

export const DEFAULT_KEY_MAP = {
  accel: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  drift: ['ShiftLeft', 'ShiftRight', 'KeyX'],
  item: ['Space'],
  reset: ['KeyR'],
}

export const DEFAULT_PAD_MAP = {
  accel: [7, 0], // RT, A
  brake: [6, 1], // LT, B
  drift: [4, 5], // LB, RB
  item: [2],     // X
  reset: [3],    // Y
}

export const PAD_PAUSE_BUTTON = 9 // Start / Menu

const PAD_BUTTON_NAMES = {
  0: 'A',
  1: 'B',
  2: 'X',
  3: 'Y',
  4: 'LB',
  5: 'RB',
  6: 'LT',
  7: 'RT',
  8: 'View',
  9: 'Menu',
  10: 'L3',
  11: 'R3',
  12: 'D-Up',
  13: 'D-Down',
  14: 'D-Left',
  15: 'D-Right',
}

const TOUCH_LABELS = {
  accel: 'GAS',
  brake: 'BRAKE',
  left: '◀',
  right: '▶',
  drift: 'DRIFT',
  item: 'ITEM',
  reset: 'RESET',
  pause: '❙❙',
}

export function cloneDefaultControls() {
  const keyboard = {}
  for (const a of KEYBOARD_ACTIONS) keyboard[a] = [...DEFAULT_KEY_MAP[a]]
  const gamepad = {}
  for (const a of GAMEPAD_ACTIONS) gamepad[a] = [...DEFAULT_PAD_MAP[a]]
  return { keyboard, gamepad }
}

/**
 * Validates and normalizes keyboard & gamepad binding maps.
 * - Escape is never bindable.
 * - Invalid/empty maps fall back to defaults.
 * - Duplicate bindings within a device are stripped keeping the first action.
 */
export function normalizeControls(raw) {
  const fallback = cloneDefaultControls()
  if (!raw || typeof raw !== 'object') return fallback

  const keyboard = {}
  const usedKeys = new Set()
  for (const action of KEYBOARD_ACTIONS) {
    const src = Array.isArray(raw.keyboard?.[action]) ? raw.keyboard[action] : fallback.keyboard[action]
    const clean = []
    for (const code of src) {
      if (typeof code !== 'string' || !code || code === 'Escape') continue
      if (usedKeys.has(code)) continue
      usedKeys.add(code)
      clean.push(code)
    }
    keyboard[action] = clean.length ? clean : fallback.keyboard[action].filter((c) => !usedKeys.has(c))
    for (const c of keyboard[action]) usedKeys.add(c)
  }

  const gamepad = {}
  const usedBtns = new Set()
  for (const action of GAMEPAD_ACTIONS) {
    const src = Array.isArray(raw.gamepad?.[action]) ? raw.gamepad[action] : fallback.gamepad[action]
    const clean = []
    for (const b of src) {
      const idx = Number(b)
      if (!Number.isInteger(idx) || idx < 0 || idx > 20 || idx === PAD_PAUSE_BUTTON) continue
      if (usedBtns.has(idx)) continue
      usedBtns.add(idx)
      clean.push(idx)
    }
    gamepad[action] = clean.length ? clean : fallback.gamepad[action].filter((idx) => !usedBtns.has(idx))
    for (const idx of gamepad[action]) usedBtns.add(idx)
  }

  return { keyboard, gamepad }
}

/**
 * Rebinds an action on the given device ('keyboard' or 'gamepad').
 * Detects conflicts cleanly and either swaps or rejects.
 */
export function rebindAction(controls, device, action, binding, { swap = true } = {}) {
  const cur = normalizeControls(controls)
  const actions = device === 'gamepad' ? GAMEPAD_ACTIONS : KEYBOARD_ACTIONS
  if (!actions.includes(action)) {
    return { controls: cur, ok: false, reason: 'Invalid action', swappedWith: null }
  }
  if (device === 'keyboard') {
    if (typeof binding !== 'string' || !binding || binding === 'Escape') {
      return { controls: cur, ok: false, reason: 'Escape is reserved for Pause.', swappedWith: null }
    }
  } else {
    const idx = Number(binding)
    if (!Number.isInteger(idx) || idx < 0 || idx > 20 || idx === PAD_PAUSE_BUTTON) {
      return { controls: cur, ok: false, reason: 'Menu button is reserved for Pause.', swappedWith: null }
    }
  }

  const map = { ...cur[device] }
  let conflictAction = null
  for (const a of actions) {
    if (a === action) continue
    if (map[a].includes(binding)) {
      conflictAction = a
      break
    }
  }

  if (conflictAction) {
    if (!swap) {
      return {
        controls: cur,
        ok: false,
        reason: `Already bound to ${ACTION_LABELS[conflictAction]}.`,
        swappedWith: conflictAction,
      }
    }
    const prevMine = [...map[action]]
    const otherRemaining = map[conflictAction].filter((v) => v !== binding)
    map[conflictAction] = otherRemaining.length ? otherRemaining : prevMine.length ? [prevMine[0]] : []
    map[action] = [binding]
    return {
      controls: normalizeControls({ ...cur, [device]: map }),
      ok: true,
      reason: `Swapped with ${ACTION_LABELS[conflictAction]}.`,
      swappedWith: conflictAction,
    }
  }

  map[action] = [binding]
  return {
    controls: normalizeControls({ ...cur, [device]: map }),
    ok: true,
    reason: '',
    swappedWith: null,
  }
}

export function resetActionBinding(controls, device, action) {
  const cur = normalizeControls(controls)
  const def = device === 'gamepad' ? DEFAULT_PAD_MAP[action] : DEFAULT_KEY_MAP[action]
  if (!def) return cur
  const map = { ...cur[device] }
  const actions = device === 'gamepad' ? GAMEPAD_ACTIONS : KEYBOARD_ACTIONS
  for (const a of actions) {
    if (a === action) continue
    map[a] = map[a].filter((v) => !def.includes(v))
  }
  map[action] = [...def]
  return normalizeControls({ ...cur, [device]: map })
}

export function keyMatchesAction(code, action, controls) {
  const list = controls?.keyboard?.[action] || DEFAULT_KEY_MAP[action] || []
  return list.includes(code)
}

export function readPadAction(buttons, action, controls) {
  if (!buttons) return 0
  const list = controls?.gamepad?.[action] || DEFAULT_PAD_MAP[action] || []
  let maxVal = 0
  for (const idx of list) {
    const btn = buttons[idx]
    if (!btn) continue
    const val = typeof btn.value === 'number' ? btn.value : btn.pressed ? 1 : 0
    if (val > maxVal) maxVal = val
  }
  return maxVal
}

export function formatKeyCode(code) {
  if (!code) return '—'
  if (code === 'Space') return 'Space'
  if (code === 'ArrowUp') return '↑'
  if (code === 'ArrowDown') return '↓'
  if (code === 'ArrowLeft') return '←'
  if (code === 'ArrowRight') return '→'
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift'
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl'
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt'
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  return code
}

export function formatPadButton(idx) {
  return PAD_BUTTON_NAMES[idx] || `Btn ${idx}`
}

/**
 * Resolves an action to a user-facing control hint for the active device.
 * Never returns keyboard key names when device is 'gamepad' or 'touch'.
 */
export function getActionHint(action, device = 'keyboard', controls = null) {
  if (action === 'pause') {
    if (device === 'gamepad') return 'Menu'
    if (device === 'touch') return '❙❙'
    return 'Esc'
  }
  if (device === 'touch') return TOUCH_LABELS[action] || action.toUpperCase()
  if (device === 'gamepad') {
    if (action === 'left' || action === 'right') return 'Left Stick'
    const list = controls?.gamepad?.[action] || DEFAULT_PAD_MAP[action] || []
    return list.length ? formatPadButton(list[0]) : '—'
  }
  const list = controls?.keyboard?.[action] || DEFAULT_KEY_MAP[action] || []
  return list.length ? formatKeyCode(list[0]) : '—'
}

/**
 * Rate limiter for low-strength rough-surface haptic pulses.
 */
export function createHapticLimiter(minIntervalMs = 150) {
  let lastAt = -Infinity
  return {
    canFire(nowMs) {
      if (nowMs - lastAt < minIntervalMs) return false
      lastAt = nowMs
      return true
    },
    reset() {
      lastAt = -Infinity
    },
  }
}
