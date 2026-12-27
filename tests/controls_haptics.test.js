import { describe, it, expect } from 'vitest'
import {
  cloneDefaultControls,
  normalizeControls,
  rebindAction,
  resetActionBinding,
  keyMatchesAction,
  readPadAction,
  getActionHint,
  createHapticLimiter,
  PAD_PAUSE_BUTTON,
} from '../src/game/controls.js'
import { normalizeSettings } from '../src/game/settings.js'

describe('control remapping, hints & haptic limiter', () => {
  it('strips reserved Escape/Menu bindings, deduplicates, and falls back on malformed maps', () => {
    expect(normalizeControls(null)).toEqual(cloneDefaultControls())
    const clean = normalizeControls({
      keyboard: { accel: ['Escape', 'KeyI'], item: ['KeyI', 'KeyJ'] },
      gamepad: { item: [PAD_PAUSE_BUTTON, 2], reset: [2, 3] },
    })
    expect(clean.keyboard.accel).toEqual(['KeyI'])
    expect(clean.keyboard.item).toEqual(['KeyJ'])
    expect(clean.gamepad.item).toEqual([2])
    expect(clean.gamepad.reset).toEqual([3])
  })

  it('rejects Escape, handles conflict swaps, and resets individual actions', () => {
    const base = cloneDefaultControls()
    expect(rebindAction(base, 'keyboard', 'item', 'Escape').ok).toBe(false)
    expect(rebindAction(base, 'keyboard', 'item', 'KeyW', { swap: false }).ok).toBe(false)

    const swapped = rebindAction(base, 'keyboard', 'item', 'KeyE', { swap: true })
    expect(swapped.ok).toBe(true)
    expect(keyMatchesAction('KeyE', 'item', swapped.controls)).toBe(true)
    expect(keyMatchesAction('Space', 'item', swapped.controls)).toBe(false)

    const reset = resetActionBinding(swapped.controls, 'keyboard', 'item')
    expect(keyMatchesAction('Space', 'item', reset)).toBe(true)
  })

  it('reads gamepad button/analog bindings and resolves device-aware hints without leaking key names', () => {
    const c = cloneDefaultControls()
    const btns = Array.from({ length: 12 }, () => ({ pressed: false, value: 0 }))
    btns[7] = { pressed: true, value: 0.72 }
    expect(readPadAction(btns, 'accel', c)).toBeCloseTo(0.72)

    expect(getActionHint('item', 'keyboard', c)).toBe('Space')
    expect(getActionHint('item', 'gamepad', c)).toBe('X')
    expect(getActionHint('item', 'touch', c)).toBe('ITEM')
    expect(getActionHint('left', 'gamepad', c)).toBe('Left Stick')
    expect(getActionHint('pause', 'gamepad', c)).toBe('Menu')

    // Rebinding updates hint immediately
    const custom = rebindAction(c, 'keyboard', 'item', 'KeyF').controls
    expect(getActionHint('item', 'keyboard', custom)).toBe('F')
  })

  it('normalizes touchReset and rate-limits rough-surface haptics', () => {
    expect(normalizeSettings({}).touchReset).toBe(true)
    expect(normalizeSettings({ touchReset: false }).touchReset).toBe(false)

    const lim = createHapticLimiter(150)
    expect(lim.canFire(100)).toBe(true)
    expect(lim.canFire(200)).toBe(false)
    expect(lim.canFire(260)).toBe(true)
  })
})
