/**
 * Fully synthesised audio: engine, skids, pickups, beeps and a tiny
 * tropical music loop. No external sound files required.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null
    this.sfxVol = 0.8
    this.musicVol = 0.5
    this.masterVol = 1
    this.muted = false
    this.ambientOn = false
    this.engineOn = false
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
    const AC = window.AudioContext || window.webkitAudioContext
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

    // engine: two detuned saws through a lowpass
    this.engineGain = this.ctx.createGain()
    this.engineGain.gain.value = 0
    this.engineFilter = this.ctx.createBiquadFilter()
    this.engineFilter.type = 'lowpass'
    this.engineFilter.frequency.value = 900
    this.engineGain.connect(this.engineFilter)
    this.engineFilter.connect(this.sfxBus)

    this.engineOsc = this.ctx.createOscillator()
    this.engineOsc.type = 'sawtooth'
    this.engineOsc.frequency.value = 60
    this.engineOsc.connect(this.engineGain)
    this.engineOsc.start()

    this.engineOsc2 = this.ctx.createOscillator()
    this.engineOsc2.type = 'square'
    this.engineOsc2.frequency.value = 90
    const g2 = this.ctx.createGain()
    g2.gain.value = 0.25
    this.engineOsc2.connect(g2)
    g2.connect(this.engineGain)
    this.engineOsc2.start()

    this.noiseBuffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.5, this.ctx.sampleRate)
    const data = this.noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    this.startMusic()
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

  setEngine(ratio, throttle) {
    if (!this.ctx || !this.engineOsc) return
    const freq = 48 + ratio * 150
    this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.06)
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.51, this.ctx.currentTime, 0.06)
    this.engineFilter.frequency.setTargetAtTime(500 + ratio * 1800, this.ctx.currentTime, 0.1)
    const target = 0.012 + throttle * 0.05 + ratio * 0.02
    this.engineGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08)
  }

  engineOff() {
    if (!this.ctx || !this.engineGain) return
    this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1)
  }

  // Tyre squeal used while drifting.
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
    gain.gain.linearRampToValueAtTime(0.05 * level, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.sfxBus)
    src.start(t)
    src.stop(t + 0.24)
  }

  // Low wind bed for the race. It sits under the music.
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
    gain.gain.setTargetAtTime(0.05, this.ctx.currentTime, 0.6)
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
    // Am - F - C - G island progression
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
      // soft shaker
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
