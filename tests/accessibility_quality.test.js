import { describe, it, expect } from 'vitest'
import {
  COLORBLIND_MODES,
  getPalette,
  isReducedMotionActive,
  effectiveMotionFx,
  normalizeUiScale,
} from '../src/game/accessibility.js'
import {
  resolveAutoQuality,
  resolveEffectiveQuality,
  shouldEnableComposer,
  getComposerSamples,
  getCubeUpdateInterval,
  getWaterTargetSize,
  getShadowHalfExtent,
} from '../src/game/quality.js'
import { normalizeSettings, QUALITY_PRESETS } from '../src/game/settings.js'

describe('accessibility settings & palettes', () => {
  it('provides distinct palettes for all colorblind modes and gates reduced motion', () => {
    for (const m of COLORBLIND_MODES) {
      const p = getPalette(m)
      expect(p.player).toBeTruthy()
      expect(p.danger).toBeTruthy()
      expect(p.player).not.toBe(p.danger)
    }
    expect(isReducedMotionActive('auto', true)).toBe(true)
    expect(isReducedMotionActive('auto', false)).toBe(false)
    expect(isReducedMotionActive('on', false)).toBe(true)
    expect(isReducedMotionActive('off', true)).toBe(false)
    expect(effectiveMotionFx(true, 'on', false)).toBe(false)
    expect(effectiveMotionFx(true, 'off', true)).toBe(true)
    expect(normalizeUiScale(1.14)).toBe(1.15)
    expect(normalizeUiScale(99)).toBe(1.3)
  })
})

describe('auto quality & render pass gating', () => {
  it('resolves sensible low/medium/high presets (never ultra) and preserves manual overrides', () => {
    expect(resolveAutoQuality({ coarsePointer: true, deviceMemory: 2, hardwareConcurrency: 4 })).toBe('low')
    expect(resolveAutoQuality({ coarsePointer: true, deviceMemory: 6, hardwareConcurrency: 8 })).toBe('medium')
    expect(resolveAutoQuality({ coarsePointer: false, deviceMemory: 16, hardwareConcurrency: 12, maxTextureSize: 8192 })).toBe('high')
    expect(resolveAutoQuality({})).toBe('medium')
    expect(resolveEffectiveQuality('ultra', { deviceMemory: 2 })).toBe('ultra')
    expect(normalizeSettings({}).quality).toBe('auto')
    expect(normalizeSettings({ quality: 'low' }).quality).toBe('low')
  })

  it('disables EffectComposer & reflections on Low/Medium or bloom-off', () => {
    expect(shouldEnableComposer(QUALITY_PRESETS.low, true)).toBe(false)
    expect(shouldEnableComposer(QUALITY_PRESETS.medium, true)).toBe(false)
    expect(shouldEnableComposer(QUALITY_PRESETS.high, false)).toBe(false)
    expect(shouldEnableComposer(QUALITY_PRESETS.high, true)).toBe(true)
    expect(getComposerSamples('low', 8)).toBe(0)
    expect(getComposerSamples('high', 8)).toBe(2)
    expect(getComposerSamples('ultra', 8)).toBe(4)
    expect(getCubeUpdateInterval('medium')).toBe(0)
    expect(getCubeUpdateInterval('high')).toBe(6)
    expect(getCubeUpdateInterval('ultra')).toBe(3)
    expect(getWaterTargetSize('medium')).toBe(0)
    expect(getWaterTargetSize('high')).toBe(256)
    expect(getWaterTargetSize('ultra')).toBe(512)
    expect(getShadowHalfExtent('high')).toBeLessThan(120)
  })
})
