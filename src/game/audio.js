import { createDrivetrainState, stepDrivetrain } from './drivetrain.js'

/**
 * Audio engine with:
 * - Real CC0 multi-band RPM WAV loops driven by the pure drivetrain model
 * - Full Web Audio fallback synthesizer when WAV loading fails (never silent)
 * - Persistent continuous layers: tyre squeal, road/wind noise, curb/off-road rumble,
 *   boost roar, shift blip / overrun burble, and nearby rival proximity pan
 * - Injectable loader for headless tests
 */
const ENGINE_LOOP_URLS = [
  './audio/engine/loop_0.wav',
  './audio/engine/loop_1_0.wav',
  './audio/engine/loop_2_0.wav',
  './audio/engine/loop_3_0.wav',
  './audio/engine/loop_4_0.wav',
  './audio/engine/loop_5_0.wav',
]

export class AudioEngine {
  constructor({ loader } = {}) {
    this.ctx = null
    this.loader = loader || null
    this.sfxVol = 0.8
    this.musicVol = 0.5
    this.masterVol = 1
    this.muted = false
    this.ambientOn = false
    this.engineLoops = []
    this.engineLoading = false
    this.engineLoaded = false
    this.useFallbackSynth = false
    this.drivetrain = createDrivetrainState('agera')
    this.musicTimer = null
    this.step = 0
    this.nextNoteTime = 0
    this.musicPlaying = false
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume()
      return
    }
    const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null
    if (!AC) return
    this.ctx = new AC()

    this.master = this.ctx.createGain()
    this.master.gain.value = this.muted ? 0 : this.masterVol * 0.9
    this.master.connect(this.ctx.destination)

    this.sfxBus = this.ctx.createGain()
    this.sfxBus.gain.value = this.sfxVol
    this.sfxBus.connect(this.master)

    this.musicBus = this.ctx.createGain()
    this.musicBus.gain.value = this.musicVol * 0.16
    this.musicBus.connect(this.master)

    // Reusable noise buffer
    this.noiseBuffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.6, this.ctx.sampleRate)
    const data = this.noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    // Engine bus
    this.engineGain = this.ctx.createGain()
    this.engineGain.gain.value = 0
    this.engineFilter = this.ctx.createBiquadFilter()
    this.engineFilter.type = 'lowpass'
    this.engineFilter.frequency.value = 950
    this.engineFilter.Q.value = 0.85
    this.engineGain.connect(this.engineFilter)
    this.engineFilter.connect(this.sfxBus)

    // Persistent fallback synth nodes (only turned up when WAV loops unavailable)
    this.fallbackGain = this.ctx.createGain()
    this.fallbackGain.gain.value = 0
    this.fallbackOsc1 = this.ctx.createOscillator()
    this.fallbackOsc1.type = 'sawtooth'
    this.fallbackOsc1.frequency.value = 65
    this.fallbackOsc2 = this.ctx.createOscillator()
    this.fallbackOsc2.type = 'triangle'
    this.fallbackOsc2.frequency.value = 130
    const g2 = this.ctx.createGain()
    g2.gain.value = 0.35
    this.fallbackOsc1.connect(this.fallbackGain)
    this.fallbackOsc2.connect(g2)
    g2.connect(this.fallbackGain)
    this.fallbackGain.connect(this.engineGain)
    this.fallbackOsc1.start()
    this.fallbackOsc2.start()

    // Persistent continuous tyre squeal layer
    this.tyreSrc = this.ctx.createBufferSource()
    this.tyreSrc.buffer = this.noiseBuffer
    this.tyreSrc.loop = true
    this.tyreFilter = this.ctx.createBiquadFilter()
    this.tyreFilter.type = 'bandpass'
    this.tyreFilter.frequency.value = 1750
    this.tyreFilter.Q.value = 7
    this.tyreGain = this.ctx.createGain()
    this.tyreGain.gain.value = 0
    this.tyreSrc.connect(this.tyreFilter)
    this.tyreFilter.connect(this.tyreGain)
    this.tyreGain.connect(this.sfxBus)
    this.tyreSrc.start()

    // Persistent road / wind speed layer
    this.roadSrc = this.ctx.createBufferSource()
    this.roadSrc.buffer = this.noiseBuffer
    this.roadSrc.loop = true
    this.roadFilter = this.ctx.createBiquadFilter()
    this.roadFilter.type = 'bandpass'
    this.roadFilter.frequency.value = 420
    this.roadFilter.Q.value = 0.9
    this.roadGain = this.ctx.createGain()
    this.roadGain.gain.value = 0
    this.roadSrc.connect(this.roadFilter)
    this.roadFilter.connect(this.roadGain)
    this.roadGain.connect(this.sfxBus)
    this.roadSrc.start()

    // Persistent curb / off-road rumble layer
    this.rumbleOsc = this.ctx.createOscillator()
    this.rumbleOsc.type = 'triangle'
    this.rumbleOsc.frequency.value = 46
    this.rumbleGain = this.ctx.createGain()
    this.rumbleGain.gain.value = 0
    this.rumbleOsc.connect(this.rumbleGain)
    this.rumbleGain.connect(this.sfxBus)
    this.rumbleOsc.start()

    // Persistent boost jet layer
    this.boostSrc = this.ctx.createBufferSource()
    this.boostSrc.buffer = this.noiseBuffer
    this.boostSrc.loop = true
    this.boostFilter = this.ctx.createBiquadFilter()
    this.boostFilter.type = 'bandpass'
    this.boostFilter.frequency.value = 900
    this.boostFilter.Q.value = 1.6
    this.boostGain = this.ctx.createGain()
    this.boostGain.gain.value = 0
    this.boostSrc.connect(this.boostFilter)
    this.boostFilter.connect(this.boostGain)
    this.boostGain.connect(this.sfxBus)
    this.boostSrc.start()

    // Persistent nearby rival pass-by engine hum with stereo panning
    this.rivalOsc = this.ctx.createOscillator()
    this.rivalOsc.type = 'sawtooth'
    this.rivalOsc.frequency.value = 90
    this.rivalFilter = this.ctx.createBiquadFilter()
    this.rivalFilter.type = 'lowpass'
    this.rivalFilter.frequency.value = 480
    this.rivalPan = this.ctx.createStereoPanner()
    this.rivalGain = this.ctx.createGain()
    this.rivalGain.gain.value = 0
    this.rivalOsc.connect(this.rivalFilter)
    this.rivalFilter.connect(this.rivalPan)
    this.rivalPan.connect(this.rivalGain)
    this.rivalGain.connect(this.sfxBus)
    this.rivalOsc.start()

    this.loadEngineLoops()
    this.startMusic()
  }

  async loadEngineLoops() {
    if (!this.ctx || this.engineLoaded || this.engineLoading) return
    this.engineLoading = true
    try {
      const fetchLoop = this.loader
        ? this.loader
        : async (url) => {
            const res = await fetch(url)
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            return res.arrayBuffer()
          }
      const buffers = await Promise.all(
        ENGINE_LOOP_URLS.map(async (url) => {
          const arr = await fetchLoop(url)
          return this.ctx.decodeAudioData(arr)
        })
      )
      if (!this.ctx) return
      this.engineLoops = buffers.map((buffer) => {
        const src = this.ctx.createBufferSource()
        src.buffer = buffer
        src.loop = true
        const gain = this.ctx.createGain()
        gain.gain.value = 0
        src.connect(gain)
        gain.connect(this.engineGain)
        src.start()
        return { src, gain }
      })
      this.engineLoaded = true
      this.useFallbackSynth = false
    } catch {
      // Quietly activate fallback synthesizer so missing/blocked WAVs never silence the engine
      this.useFallbackSynth = true
    } finally {
      this.engineLoading = false
    }
  }

  setProfile(buggyId) {
    if (this.drivetrain?.buggyId !== buggyId) {
      this.drivetrain = createDrivetrainState(buggyId)
    }
  }

  applyMaster() {
    if (!this.master || !this.ctx) return
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVol * 0.9, this.ctx.currentTime, 0.04)
  }

  setMasterVolume(v) {
    this.masterVol = Math.min(1, Math.max(0, v))
    this.applyMaster()
  }

  setMuted(muted) {
    this.muted = !!muted
    this.applyMaster()
  }

  setSfxVolume(v) {
    this.sfxVol = v
    if (this.sfxBus) this.sfxBus.gain.value = v
  }

  setMusicVolume(v) {
    this.musicVol = v
    if (this.musicBus) this.musicBus.gain.value = v * 0.16
  }

  /**
   * Backward-compatible wrapper around setDrivetrain().
   */
  setEngine(ratio, throttle) {
    this.setDrivetrain({
      buggyId: this.drivetrain.buggyId,
      speed: ratio * 50,
      maxSpeed: 50,
      throttle,
      brake: 0,
      slipNorm: 0,
      surface: 'road',
      boosting: false,
      countdown: false,
      dt: 0.016,
    })
  }

  /**
   * Updates all persistent vehicle audio layers from pure simulation telemetry.
   */
  setDrivetrain(tel) {
    if (!this.ctx || !this.engineGain) return
    if (tel.buggyId) this.setProfile(tel.buggyId)

    const out = stepDrivetrain(this.drivetrain, tel, tel.dt ?? 0.016)
    const p = this.drivetrain.profile
    const now = this.ctx.currentTime
    const r = Math.min(1, Math.max(0, out.rpmNorm))
    const th = Math.min(1, Math.max(0, tel.throttle || 0))
    const speedNorm = Math.min(1.2, Math.abs(tel.speed || 0) / Math.max(10, tel.maxSpeed || 50))

    // Engine master gain & filter respond sharply to throttle and load
    const baseGain = th > 0.05 ? 0.16 + th * 0.28 + r * 0.14 : 0.04 + r * 0.03 + out.overrun * 0.04
    const targetMaster = baseGain * (p.volume || 1)
    const targetFreq = (th > 0.05 ? 1600 + th * 2800 + r * 2600 : 620 + r * 680) * (p.tone || 1)
    this.engineGain.gain.setTargetAtTime(targetMaster, now, 0.06)
    this.engineFilter.frequency.setTargetAtTime(Math.min(7200, Math.max(320, targetFreq)), now, 0.06)

    // Either crossfade real CC0 WAV loops OR drive the fallback synth with identical RPM/gear
    if (this.engineLoaded && !this.useFallbackSynth && this.engineLoops.length) {
      this.fallbackGain.gain.setTargetAtTime(0, now, 0.04)
      const count = this.engineLoops.length
      const pos = Math.min(count - 1, r * (count - 1))
      for (let i = 0; i < count; i++) {
        const loop = this.engineLoops[i]
        const dist = Math.abs(pos - i)
        const weight = Math.max(0, 1 - dist * 0.92)
        const rate = (0.86 + (pos - i) * 0.22 + (th > 0.05 ? 0.05 : -0.04)) * (p.tone || 1)
        loop.gain.gain.setTargetAtTime(weight * weight, now, 0.05)
        loop.src.playbackRate.setTargetAtTime(Math.min(1.65, Math.max(0.62, rate)), now, 0.045)
      }
    } else {
      const fBase = (48 + r * 155) * (p.tone || 1)
      this.fallbackOsc1.frequency.setTargetAtTime(fBase, now, 0.045)
      this.fallbackOsc2.frequency.setTargetAtTime(fBase * (p.bassBoost > 1.1 ? 1.5 : 2.0), now, 0.045)
      this.fallbackGain.gain.setTargetAtTime(0.32, now, 0.05)
    }

    // Shift blip / overrun pop
    if (out.shiftEvent === 'up') {
      this.noise(0.08, 0.14)
      this.tone(180 * (p.tone || 1), 0.09, 'triangle', 0.09, -60)
    } else if (out.shiftEvent === 'down') {
      this.tone(240 * (p.tone || 1), 0.11, 'sawtooth', 0.07, 140)
    }

    // Continuous tyre squeal following drift/slip
    const slip = Math.min(1, Math.max(0, tel.slipNorm || 0))
    const tyreLvl = tel.surface === 'air' ? 0 : Math.min(0.16, slip * 0.14 * Math.min(1, speedNorm * 1.4))
    this.tyreGain.gain.setTargetAtTime(tyreLvl, now, 0.06)
    this.tyreFilter.frequency.setTargetAtTime(1500 + slip * 750 + speedNorm * 260, now, 0.08)

    // Continuous road / wind noise by speed
    const roadLvl = Math.min(0.11, speedNorm * speedNorm * 0.09)
    this.roadGain.gain.setTargetAtTime(roadLvl, now, 0.08)
    this.roadFilter.frequency.setTargetAtTime(280 + speedNorm * 720, now, 0.08)

    // Curb / off-road rumble
    const surf = tel.surface || 'road'
    const rumbleLvl = surf === 'curb' ? Math.min(0.14, speedNorm * 0.13) : surf === 'offroad' || surf === 'shoulder' ? Math.min(0.1, speedNorm * 0.09) : 0
    this.rumbleGain.gain.setTargetAtTime(rumbleLvl, now, 0.05)
    this.rumbleOsc.frequency.setTargetAtTime(surf === 'curb' ? 54 + speedNorm * 22 : 34 + speedNorm * 12, now, 0.06)

    // Continuous boost roar
    const boostLvl = tel.boosting ? 0.14 : 0
    this.boostGain.gain.setTargetAtTime(boostLvl, now, 0.06)
    this.boostFilter.frequency.setTargetAtTime(tel.boosting ? 1150 + r * 650 : 600, now, 0.08)

    // Nearby rival proximity pass-by
    const rival = tel.nearestRival
    if (rival && rival.dist < 32 && speedNorm > 0.15) {
      const prox = Math.max(0, 1 - rival.dist / 32)
      this.rivalGain.gain.setTargetAtTime(prox * prox * 0.16, now, 0.06)
      this.rivalOsc.frequency.setTargetAtTime(75 + (rival.speedRatio || 0.7) * 145, now, 0.07)
      this.rivalPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, rival.pan || 0)), now, 0.05)
    } else {
      this.rivalGain.gain.setTargetAtTime(0, now, 0.09)
    }
  }

  engineOff() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.08)
    if (this.tyreGain) this.tyreGain.gain.setTargetAtTime(0, now, 0.08)
    if (this.roadGain) this.roadGain.gain.setTargetAtTime(0, now, 0.08)
    if (this.rumbleGain) this.rumbleGain.gain.setTargetAtTime(0, now, 0.08)
    if (this.boostGain) this.boostGain.gain.setTargetAtTime(0, now, 0.08)
    if (this.rivalGain) this.rivalGain.gain.setTargetAtTime(0, now, 0.08)
  }

  skid(level = 1) {
    if (!this.ctx || !this.noiseBuffer) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 1600 + Math.random() * 500
    filter.Q.value = 6
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(0.035 * level, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.sfxBus)
    src.start(t)
    src.stop(t + 0.2)
  }

  startAmbience() {
    if (!this.ctx || this.ambientOn) return
    this.ambientOn = true
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 340
    const gain = this.ctx.createGain()
    gain.gain.value = 0.0001
    gain.gain.setTargetAtTime(0.045, this.ctx.currentTime, 0.6)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    src.start()
    this.ambient = { src, gain }
  }

  stopAmbience() {
    if (!this.ambient) return
    const { src, gain } = this.ambient
    gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25)
    setTimeout(() => {
      try {
        src.stop()
      } catch {
        /* already stopped */
      }
    }, 500)
    this.ambient = null
    this.ambientOn = false
  }

  fanfare() {
    const notes = [523, 659, 784, 1046]
    notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.26, 'triangle', 0.18), i * 110))
  }

  warn() {
    this.tone(300, 0.12, 'square', 0.1, -80)
    setTimeout(() => this.tone(240, 0.14, 'square', 0.09, -60), 130)
  }

  tone(freq, duration = 0.15, type = 'square', vol = 0.15, slide = 0) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + duration)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    osc.connect(gain)
    gain.connect(this.sfxBus)
    osc.start(t)
    osc.stop(t + duration + 0.02)
  }

  noise(duration = 0.3, vol = 0.3) {
    if (!this.ctx || !this.noiseBuffer) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(vol, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(1800, t)
    filter.frequency.exponentialRampToValueAtTime(300, t + duration)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.sfxBus)
    src.start(t)
    src.stop(t + duration)
  }

  countdownBeep(go = false) {
    this.tone(go ? 880 : 440, go ? 0.5 : 0.18, 'square', 0.16)
  }

  pickup() {
    this.tone(660, 0.1, 'triangle', 0.2, 200)
    setTimeout(() => this.tone(990, 0.12, 'triangle', 0.16, 120), 90)
  }

  boost() {
    this.tone(220, 0.55, 'sawtooth', 0.14, 660)
    this.noise(0.5, 0.16)
  }

  hit() {
    this.noise(0.35, 0.38)
    this.tone(120, 0.28, 'square', 0.12, -60)
  }

  lap() {
    this.tone(784, 0.12, 'triangle', 0.2)
    setTimeout(() => this.tone(1046, 0.22, 'triangle', 0.2), 120)
  }

  startMusic() {
    if (!this.ctx) return
    this.stopMusic()
    this.musicPlaying = true
    this.step = 0
    this.nextNoteTime = this.ctx.currentTime + 0.1
    const bpm = 132
    this.stepDur = 60 / bpm / 2
    this.musicTimer = setInterval(() => this.scheduleMusic(), 90)
  }

  stopMusic() {
    this.musicPlaying = false
    if (this.musicTimer) clearInterval(this.musicTimer)
    this.musicTimer = null
  }

  startMusicIfStopped() {
    if (this.ctx && !this.musicPlaying) this.startMusic()
  }

  scheduleMusic() {
    if (!this.ctx || !this.musicPlaying) return
    const whileAhead = 0.35
    while (this.nextNoteTime < this.ctx.currentTime + whileAhead) {
      this.playStep(this.step, this.nextNoteTime)
      this.nextNoteTime += this.stepDur
      this.step = (this.step + 1) % 64
    }
  }

  playStep(step, time) {
    const ctx = this.ctx
    const roots = [57, 53, 48, 55]
    const chord = Math.floor(step / 16) % 4
    const root = roots[chord]
    const scale = [0, 3, 5, 7, 10, 12, 15, 14, 12, 10, 7, 5]
    const bassNote = root - 12

    const play = (midi, dur, type, vol, pan = 0) => {
      const freq = 440 * Math.pow(2, (midi - 69) / 12)
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const panner = ctx.createStereoPanner()
      panner.pan.value = pan
      osc.type = type
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, time)
      gain.gain.linearRampToValueAtTime(vol, time + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, time + dur)
      osc.connect(gain)
      gain.connect(panner)
      panner.connect(this.musicBus)
      osc.start(time)
      osc.stop(time + dur + 0.02)
    }

    if (step % 8 === 0) play(bassNote, 0.42, 'triangle', 0.5)
    if (step % 8 === 4) play(bassNote + 7, 0.3, 'triangle', 0.35)
    if (step % 2 === 0) {
      const n = scale[(step / 2 + chord * 3) % scale.length] + root + 12
      play(n, 0.22, 'square', 0.09, step % 4 === 0 ? -0.3 : 0.3)
    }
    if (step % 16 === 0) play(root + 12, 0.8, 'sine', 0.12)
    if (step % 4 === 2) {
      const src = ctx.createBufferSource()
      src.buffer = this.noiseBuffer
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.05, time)
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06)
      const f = ctx.createBiquadFilter()
      f.type = 'highpass'
      f.frequency.value = 5000
      src.connect(f)
      f.connect(g)
      g.connect(this.musicBus)
      src.start(time)
      src.stop(time + 0.08)
    }
  }
}
