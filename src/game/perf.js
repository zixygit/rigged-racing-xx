/**
 * Pure monotonic PresentationLimiter (FPS cap decoupled from fixed-step sim)
 * and adaptive QualityGovernor for Auto quality mode.
 */

export const MAX_SIM_FRAME_MS = 250
export const RENDER_SCALE_STEPS = [1.0, 0.85, 0.72, 0.6]
const PRESET_ORDER = ['low', 'medium', 'high']

/**
 * Schedules presentation frames monotonically using rAF timestamps.
 * - cap === 0 means Display / uncapped (present every rAF).
 * - Never presents faster than target cap; if cap > refresh, presents at refresh.
 * - Simulation elapsed dt is ALWAYS returned accurately (clamped to 250 ms) even
 *   when a presentation frame is skipped, keeping game speed independent of FPS cap.
 */
export class PresentationLimiter {
  constructor(cap = 60) {
    this.setCap(cap)
    this.lastTimestamp = null
    this.nextPresentAt = null
    this.emaInterval = 16.67
    this.presentedFrames = 0
  }

  setCap(cap) {
    const n = Number(cap)
    this.cap = Number.isFinite(n) && n > 0 ? n : 0
    this.intervalMs = this.cap > 0 ? 1000 / this.cap : 0
    this.nextPresentAt = null
  }

  reset() {
    this.lastTimestamp = null
    this.nextPresentAt = null
  }

  tick(timestampMs) {
    if (this.lastTimestamp == null) {
      this.lastTimestamp = timestampMs
      this.nextPresentAt = this.intervalMs > 0 ? timestampMs + this.intervalMs : timestampMs
      this.presentedFrames++
      return { simDtMs: 0, shouldPresent: true, frameIntervalMs: 16.67, stalled: false }
    }

    const rawDelta = timestampMs - this.lastTimestamp
    this.lastTimestamp = timestampMs

    // Clamp stalls/tab switches & reset target schedule without catch-up burst
    if (rawDelta < 0 || rawDelta > MAX_SIM_FRAME_MS) {
      this.nextPresentAt = this.intervalMs > 0 ? timestampMs + this.intervalMs : timestampMs
      return { simDtMs: Math.min(MAX_SIM_FRAME_MS, Math.max(0, rawDelta)), shouldPresent: true, frameIntervalMs: 16.67, stalled: true }
    }

    this.emaInterval = this.emaInterval * 0.9 + Math.max(1, rawDelta) * 0.1

    if (this.cap === 0) {
      this.presentedFrames++
      return { simDtMs: rawDelta, shouldPresent: true, frameIntervalMs: rawDelta, stalled: false }
    }

    // Small tolerance (0.5 ms) so 60 Hz display ticks cleanly meet 60 FPS target
    const tol = 0.5
    if (this.nextPresentAt == null || timestampMs + tol >= this.nextPresentAt) {
      // Advance schedule monotonically; if far behind, rebase to avoid catch-up bursts
      if (this.nextPresentAt == null || timestampMs - this.nextPresentAt > this.intervalMs) {
        this.nextPresentAt = timestampMs + this.intervalMs
      } else {
        this.nextPresentAt += this.intervalMs
      }
      this.presentedFrames++
      return { simDtMs: rawDelta, shouldPresent: true, frameIntervalMs: rawDelta, stalled: false }
    }

    return { simDtMs: rawDelta, shouldPresent: false, frameIntervalMs: rawDelta, stalled: false }
  }

  getMeasuredFps() {
    return this.emaInterval > 0 ? Math.round(1000 / this.emaInterval) : 0
  }
}

/**
 * Adaptive quality governor for Auto mode ONLY.
 * Steps renderScale first, then effective preset toward 'low'; never upgrades
 * above the Auto ceiling ('high' max, never 'ultra') and never mutates user settings.
 */
export class QualityGovernor {
  constructor({ ceiling = 'high', initialPreset = 'medium' } = {}) {
    this.ceiling = PRESET_ORDER.includes(ceiling) ? ceiling : 'high'
    this.preset = PRESET_ORDER.includes(initialPreset) ? initialPreset : 'medium'
    this.scaleIdx = 0 // index into RENDER_SCALE_STEPS
    this.emaMs = 16.67
    this.warmupLeft = 90
    this.overBudgetSec = 0
    this.underBudgetSec = 0
    this.cooldownSec = 0
    this.lastReason = 'warmup'
  }

  reset({ ceiling, initialPreset } = {}) {
    if (ceiling && PRESET_ORDER.includes(ceiling)) this.ceiling = ceiling
    if (initialPreset && PRESET_ORDER.includes(initialPreset)) this.preset = initialPreset
    this.scaleIdx = 0
    this.warmupLeft = 90
    this.overBudgetSec = 0
    this.underBudgetSec = 0
    this.cooldownSec = 0
    this.lastReason = 'reset'
  }

  getState() {
    return {
      preset: this.preset,
      renderScale: RENDER_SCALE_STEPS[this.scaleIdx],
      reason: this.lastReason,
      emaMs: this.emaMs,
    }
  }

  /**
   * Feeds one measured frame interval (ms). Returns { changed, preset, renderScale, reason, presetChanged }.
   */
  sample(frameMs, { enabled = true, cap = 60, paused = false, hidden = false, loading = false, countdown = false } = {}) {
    if (!enabled || paused || hidden || loading || countdown) {
      return { changed: false, presetChanged: false, ...this.getState() }
    }
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 150) {
      return { changed: false, presetChanged: false, ...this.getState() }
    }
    const dtSec = frameMs / 1000
    if (this.warmupLeft > 0) {
      this.warmupLeft--
      this.emaMs = this.emaMs * 0.85 + frameMs * 0.15
      return { changed: false, presetChanged: false, ...this.getState() }
    }

    this.emaMs = this.emaMs * 0.9 + frameMs * 0.1
    if (this.cooldownSec > 0) {
      this.cooldownSec = Math.max(0, this.cooldownSec - dtSec)
      return { changed: false, presetChanged: false, ...this.getState() }
    }

    const targetFps = cap > 0 ? cap : 60
    const targetMs = 1000 / targetFps
    if (this.emaMs > targetMs * 1.12) {
      this.overBudgetSec += dtSec
      this.underBudgetSec = 0
    } else if (this.emaMs < targetMs * 0.82) {
      this.underBudgetSec += dtSec
      this.overBudgetSec = 0
    } else {
      this.overBudgetSec = Math.max(0, this.overBudgetSec - dtSec * 0.5)
      this.underBudgetSec = Math.max(0, this.underBudgetSec - dtSec * 0.5)
    }

    // Degrade after sustained ~1.6s over budget
    if (this.overBudgetSec >= 1.6) {
      this.overBudgetSec = 0
      this.cooldownSec = 3.2
      if (this.scaleIdx < RENDER_SCALE_STEPS.length - 1) {
        this.scaleIdx++
        this.lastReason = `scale-down (${RENDER_SCALE_STEPS[this.scaleIdx]}x)`
        return { changed: true, presetChanged: false, ...this.getState() }
      }
      const pIdx = PRESET_ORDER.indexOf(this.preset)
      if (pIdx > 0) {
        this.preset = PRESET_ORDER[pIdx - 1]
        this.scaleIdx = 0
        this.lastReason = `preset-down (${this.preset})`
        return { changed: true, presetChanged: true, ...this.getState() }
      }
      this.lastReason = 'at-floor'
      return { changed: false, presetChanged: false, ...this.getState() }
    }

    // Upgrade after sustained ~6.0s under budget (never exceed ceiling!)
    if (this.underBudgetSec >= 6.0) {
      this.underBudgetSec = 0
      this.cooldownSec = 3.2
      if (this.scaleIdx > 0) {
        this.scaleIdx--
        this.lastReason = `scale-up (${RENDER_SCALE_STEPS[this.scaleIdx]}x)`
        return { changed: true, presetChanged: false, ...this.getState() }
      }
      const pIdx = PRESET_ORDER.indexOf(this.preset)
      const ceilIdx = PRESET_ORDER.indexOf(this.ceiling)
      if (pIdx < ceilIdx) {
        this.preset = PRESET_ORDER[pIdx + 1]
        this.lastReason = `preset-up (${this.preset})`
        return { changed: true, presetChanged: true, ...this.getState() }
      }
      this.lastReason = 'at-ceiling'
      return { changed: false, presetChanged: false, ...this.getState() }
    }

    return { changed: false, presetChanged: false, ...this.getState() }
  }
}
