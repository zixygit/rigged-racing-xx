import { describe, it, expect } from 'vitest'
import { isMobileDevice, getDefaultDevice, shouldShowTouchControls, resolveTouchPatch, steerActionFromX } from '../src/game/mobile.js'

describe('mobile detection and multi-touch state', () => {
  it('shows touch controls in auto mode only on phones and tablets, never on desktops/laptops', () => {
    const desktop = { coarsePointer: false, hoverNone: false, userAgent: 'Windows NT 10.0', maxTouchPoints: 0 }
    const touchLaptop = { coarsePointer: true, hoverNone: false, userAgent: 'Windows NT 10.0', maxTouchPoints: 10 }
    const smallDesktopWin = { coarsePointer: false, hoverNone: false, userAgent: 'Windows NT 10.0', maxTouchPoints: 5 }
    const android = { coarsePointer: true, hoverNone: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile' }
    const iphone = { coarsePointer: true, hoverNone: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' }
    const ipadOs = { coarsePointer: true, hoverNone: true, userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }

    expect(isMobileDevice(desktop)).toBe(false)
    expect(isMobileDevice(touchLaptop)).toBe(false)
    expect(isMobileDevice(smallDesktopWin)).toBe(false)
    expect(isMobileDevice(android)).toBe(true)
    expect(isMobileDevice(iphone)).toBe(true)
    expect(isMobileDevice(ipadOs)).toBe(true)

    expect(getDefaultDevice(desktop)).toBe('keyboard')
    expect(getDefaultDevice(touchLaptop)).toBe('keyboard')
    expect(getDefaultDevice(android)).toBe('touch')

    expect(shouldShowTouchControls('auto', desktop)).toBe(false)
    expect(shouldShowTouchControls('auto', touchLaptop)).toBe(false)
    expect(shouldShowTouchControls('auto', android)).toBe(true)
    expect(shouldShowTouchControls('on', desktop)).toBe(true)
    expect(shouldShowTouchControls('off', android)).toBe(false)
  })

  it('keeps simultaneous touches isolated without clobbering steering or gas', () => {
    const map = new Map()
    map.set(1, 'gas')
    map.set(2, 'left')
    expect(resolveTouchPatch(map)).toMatchObject({ throttle: 1, steer: 1, brake: 0, drift: false })

    // Second thumb presses right while first still holds left -> neutral until left lifts
    map.set(3, 'right')
    expect(resolveTouchPatch(map)).toMatchObject({ throttle: 1, steer: 0 })

    // Lifting left keeps right AND gas active!
    map.delete(2)
    expect(resolveTouchPatch(map)).toMatchObject({ throttle: 1, steer: -1 })

    map.set(4, 'drift')
    expect(resolveTouchPatch(map)).toMatchObject({ throttle: 1, steer: -1, drift: true })

    map.clear()
    expect(resolveTouchPatch(map)).toMatchObject({ throttle: 0, steer: 0, brake: 0, drift: false })
  })

  it('maps steering pad X coordinates smoothly to left or right', () => {
    const rect = { left: 20, width: 160 }
    expect(steerActionFromX(40, rect)).toBe('left')
    expect(steerActionFromX(99, rect)).toBe('left')
    expect(steerActionFromX(100, rect)).toBe('right')
    expect(steerActionFromX(170, rect)).toBe('right')
  })
})
