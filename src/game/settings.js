import { normalizeControls, cloneDefaultControls } from './controls.js'
import { normalizeColorblindMode, normalizeReducedMotion, normalizeUiScale } from './accessibility.js'

/**
 * Quality presets and player settings.
 * Every value here is used by the engine or the UI, so no setting is decorative.
 */

export const QUALITY_PRESETS = {
  low: {
    label: 'Low',
    note: 'Old laptops and phones',
    renderScale: 0.6,
    shadows: false,
    shadowSize: 1024,
    bloom: false,
    env: false,
    reflections: false,
    particles: 0.45,
  },
  medium: {
    label: 'Medium',
    note: 'Balanced speed and light',
    renderScale: 0.82,
    shadows: true,
    shadowSize: 1024,
    bloom: false,
    env: true,
    reflections: false,
    particles: 0.8,
  },
  high: {
    label: 'High',
    note: 'Recommended',
    renderScale: 1,
    shadows: true,
    shadowSize: 2048,
    bloom: true,
    env: true,
    reflections: true,
    particles: 1,
  },
  ultra: {
    label: 'Ultra',
    note: 'Powerful desktop GPUs',
    renderScale: 1.35,
    shadows: true,
    shadowSize: 4096,
    bloom: true,
    env: true,
    reflections: true,
    particles: 1.4,
  },
}

export const FPS_OPTIONS = [0, 30, 60, 90, 120] // 0 = Display (uncapped)

const num = (v, lo, hi, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(hi, Math.max(lo, n))
}

export const DEFAULT_SETTINGS = {
  // Graphics
  quality: 'auto',
  resolution: 100,
  fpsCap: 60,
  shadows: true,
  bloom: true,
  motionFx: true,
  timeOfDay: 'auto',
  weather: 'clear',
  windStrength: 1,
  // Audio
  master: 1,
  music: 0.5,
  sfx: 0.8,
  muted: false,
  // Controls
  cameraMode: 'chase',
  steerSensitivity: 1,
  cameraSensitivity: 1,
  invertCamera: false,
  mouseSteer: false,
  vibration: true,
  touchMode: 'auto',
  touchLayout: 'split',
  touchSize: 1,
  touchOpacity: 0.65,
  touchDrift: true,
  touchItem: true,
  touchReset: true,
  // Assists & Onboarding
  steerAssist: 'off',
  brakeAssist: false,
  autoThrottle: false,
  racingLine: false,
  tutorialDone: false,
  // Accessibility
  colorblindMode: 'off',
  highContrast: false,
  uiScale: 1,
  reducedMotion: 'auto',
  // Cosmetics
  paintId: 'stock',
  // Remappable Controls
  controls: cloneDefaultControls(),
}

export function normalizeSettings(raw = {}) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) }
  if (s.quality !== 'auto' && !QUALITY_PRESETS[s.quality]) s.quality = 'auto'
  s.resolution = num(s.resolution, 50, 150, 100)
  s.fpsCap = FPS_OPTIONS.includes(Number(s.fpsCap)) ? Number(s.fpsCap) : 60
  s.master = num(s.master, 0, 1, 1)
  s.music = num(s.music, 0, 1, 0.5)
  s.sfx = num(s.sfx, 0, 1, 0.8)
  s.steerSensitivity = num(s.steerSensitivity, 0.4, 2, 1)
  s.cameraSensitivity = num(s.cameraSensitivity, 0.4, 2, 1)
  s.touchSize = num(s.touchSize, 0.7, 1.5, 1)
  s.touchOpacity = num(s.touchOpacity, 0.15, 1, 0.65)
  s.windStrength = num(s.windStrength, 0, 2, 1)
  if (!['auto', 'day', 'sunset', 'night'].includes(s.timeOfDay)) s.timeOfDay = 'auto'
  if (!['clear', 'rain', 'storm'].includes(s.weather)) s.weather = 'clear'
  if (!['chase', 'far', 'bumper'].includes(s.cameraMode)) s.cameraMode = 'chase'
  s.shadows = !!s.shadows
  s.bloom = !!s.bloom
  s.motionFx = !!s.motionFx
  s.muted = !!s.muted
  s.invertCamera = !!s.invertCamera
  s.mouseSteer = !!s.mouseSteer
  s.vibration = !!s.vibration
  s.touchDrift = !!s.touchDrift
  s.touchItem = !!s.touchItem
  s.touchReset = s.touchReset !== false
  s.steerAssist = ['off', 'standard', 'high'].includes(s.steerAssist) ? s.steerAssist : 'off'
  s.brakeAssist = !!s.brakeAssist
  s.autoThrottle = !!s.autoThrottle
  s.racingLine = !!s.racingLine
  s.tutorialDone = !!s.tutorialDone
  s.colorblindMode = normalizeColorblindMode(s.colorblindMode)
  s.highContrast = !!s.highContrast
  s.uiScale = normalizeUiScale(s.uiScale)
  s.reducedMotion = normalizeReducedMotion(s.reducedMotion)
  s.paintId = typeof s.paintId === 'string' && s.paintId ? s.paintId : 'stock'
  s.controls = normalizeControls(s.controls)
  if (!['auto', 'on', 'off'].includes(s.touchMode)) s.touchMode = 'auto'
  if (!['split', 'left', 'right'].includes(s.touchLayout)) s.touchLayout = 'split'
  return s
}
