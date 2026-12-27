/**
 * Pure rendering quality & pass-budget helpers (Tasks 19).
 * Auto quality selects an initial effective preset of low/medium/high (never ultra).
 */

export const MANUAL_QUALITY_IDS = ['low', 'medium', 'high', 'ultra']

/**
 * Resolves an effective quality preset from safe hardware signals.
 * Missing or ambiguous signals default conservatively to 'medium'.
 */
export function resolveAutoQuality(signals = {}) {
  const coarse = !!signals?.coarsePointer
  const mem = Number(signals?.deviceMemory)
  const cores = Number(signals?.hardwareConcurrency)
  const maxTex = Number(signals?.maxTextureSize)

  if ((Number.isFinite(mem) && mem > 0 && mem <= 2) || (Number.isFinite(cores) && cores > 0 && cores <= 2)) {
    return 'low'
  }
  if (Number.isFinite(maxTex) && maxTex > 0 && maxTex < 4096) {
    return 'low'
  }
  if (coarse) {
    return Number.isFinite(mem) && mem >= 6 && Number.isFinite(cores) && cores >= 6 ? 'medium' : 'low'
  }
  if (
    Number.isFinite(mem) && mem >= 8 &&
    Number.isFinite(cores) && cores >= 6 &&
    (!Number.isFinite(maxTex) || maxTex >= 8192)
  ) {
    return 'high'
  }
  if (Number.isFinite(mem) && mem <= 4) return 'medium'
  if (Number.isFinite(cores) && cores <= 4) return 'medium'
  return 'medium'
}

export function detectHardwareSignals(renderer = null) {
  let coarsePointer = false
  let deviceMemory = null
  let hardwareConcurrency = null
  let maxTextureSize = null
  try {
    coarsePointer = !!window.matchMedia?.('(pointer: coarse)').matches
  } catch {}
  try {
    deviceMemory = navigator?.deviceMemory ?? null
    hardwareConcurrency = navigator?.hardwareConcurrency ?? null
  } catch {}
  try {
    maxTextureSize = renderer?.capabilities?.maxTextureSize ?? null
  } catch {}
  return { coarsePointer, deviceMemory, hardwareConcurrency, maxTextureSize }
}

export function resolveEffectiveQuality(qualitySetting, signals = {}) {
  if (MANUAL_QUALITY_IDS.includes(qualitySetting)) return qualitySetting
  return resolveAutoQuality(signals)
}

/**
 * Only allocate/render EffectComposer + MSAA targets when effective preset
 * enables bloom AND the user's bloom toggle is on.
 */
export function shouldEnableComposer(effectiveQualityPreset, bloomEnabled) {
  return !!(effectiveQualityPreset?.bloom && bloomEnabled)
}

export function getComposerSamples(effectiveQualityId, maxSamples = 0) {
  if (effectiveQualityId === 'ultra') return Math.min(4, maxSamples || 0)
  if (effectiveQualityId === 'high') return Math.min(2, maxSamples || 0)
  return 0
}

/**
 * CubeCamera update cadence in rendered frames (0 = disabled).
 */
export function getCubeUpdateInterval(effectiveQualityId) {
  if (effectiveQualityId === 'ultra') return 3
  if (effectiveQualityId === 'high') return 6
  return 0
}

/**
 * Planar water reflection texture size per preset (0 = disabled).
 */
export function getWaterTargetSize(effectiveQualityId) {
  if (effectiveQualityId === 'ultra') return 512
  if (effectiveQualityId === 'high') return 256
  return 0
}

/**
 * Tightened shadow camera half-extent around focus (previously 120 m = 240 m box).
 */
export function getShadowHalfExtent(effectiveQualityId) {
  if (effectiveQualityId === 'ultra') return 72
  if (effectiveQualityId === 'high') return 64
  return 56
}
