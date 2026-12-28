import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { Track, buildSky } from './track.js'
import { Atmosphere } from './atmosphere.js'
import { Vehicle } from './buggy.js'
import { Particles, SkidMarks } from './effects.js'
import { AudioEngine } from './audio.js'
import { loadEnvMap, loadCarModel, ENV_MAPS } from './assets.js'
import { getBuggy, getDriver, getPaint } from './data.js'
import { createCancelToken, withTimeout, createTaskTracker } from './loader.js'
import { PresentationLimiter, QualityGovernor } from './perf.js'
import { clamp, lerp, disposeObject } from './utils.js'
import { normalizeSettings, QUALITY_PRESETS } from './settings.js'
import { surfaceRumble } from './surface.js'
import { RaceSim, FIXED_DT, MAX_SUBSTEPS } from './raceSim.js'
import { effectiveMotionFx, readPrefersReducedMotion } from './accessibility.js'
import { getDefaultDevice } from './mobile.js'
import {
  detectHardwareSignals,
  resolveEffectiveQuality,
  shouldEnableComposer,
  getComposerSamples,
  getCubeUpdateInterval,
  getWaterTargetSize,
  getShadowHalfExtent,
} from './quality.js'
import { loadGhost, saveGhost } from './ghost.js'
import { makeTimeTrialKey } from './records.js'
import { buildBuggy } from './buggy.js'
import {
  keyMatchesAction,
  readPadAction,
  PAD_PAUSE_BUTTON,
  createHapticLimiter,
} from './controls.js'

export class Game {
  constructor(canvas, { onHud, onEvent, onPauseRequest, onDeviceChange, onLoading, onContextState } = {}) {
    this.canvas = canvas
    this.onHud = onHud || (() => {})
    this.onEvent = onEvent || (() => {})
    this.onPauseRequest = onPauseRequest || (() => {})
    this.onDeviceChange = onDeviceChange || (() => {})
    this.onLoading = onLoading || (() => {})
    this.onContextState = onContextState || (() => {})
    this.audio = new AudioEngine()
    this.device = getDefaultDevice(
      typeof window !== 'undefined'
        ? {
            coarsePointer: !!window.matchMedia?.('(pointer: coarse)')?.matches,
            hoverNone: !!window.matchMedia?.('(hover: none)')?.matches,
            userAgent: navigator.userAgent || '',
            platform: navigator.platform || '',
            maxTouchPoints: navigator.maxTouchPoints || 0,
          }
        : {}
    )
    this.capturingBinding = false
    this.padPauseHeld = false
    this.surfaceHapticLimiter = createHapticLimiter(160)
    this.contextLost = false
    this.loadingToken = null
    this.isLoadingRace = false
    this.limiter = new PresentationLimiter(60)
    this.governor = new QualityGovernor({ ceiling: 'high', initialPreset: 'medium' })
    this.governorScale = 1

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NoToneMapping

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.2, 2600)
    this.camera.position.set(0, 12, 20)
    this.clock = new THREE.Clock()

    this.mode = 'idle'
    this.paused = false
    this.world = null
    this.scene = new THREE.Scene()
    this.composer = null
    this.renderPass = null
    this.bloomPass = null
    this.outputPass = null
    this.composerSamples = 0
    this.effectiveQualityId = 'medium'
    this.ghostMesh = null
    this.ghostKey = null
    this.ttPbTotal = null
    this.ttBestLap = null

    this.sim = null
    this.vehicles = []
    this.player = null
    this.race = null
    this.simAcc = 0
    this.attractCar = null
    this.attractAngle = 0
    this.cameraPos = new THREE.Vector3(0, 12, 20)
    this.cameraLook = new THREE.Vector3()
    this.shake = 0
    this.hudTimer = 0
    this.smoke = null
    this.sparks = null
    this.skidMarks = null
    this.camLagZ = 0
    this.prevPlayerSpeed = 0
    this.smokeAcc = new Map()
    this._tmp = new THREE.Vector3()
    this.keys = {}
    this.settings = normalizeSettings()
    this.touch = { throttle: 0, brake: 0, steer: 0, drift: false }
    this.mouseSteerValue = 0
    this.mouseActive = false
    this.padItemHeld = false
    this.envTexture = null
    this.cubeRT = null
    this.cubeCamera = null
    this.cubeSize = 0
    this.cubeFrame = 0
    this.lastQuality = null
    this.lastEnvEnabled = null
    this.lastShadowsEnabled = null
    this.rafDelta = 16.7
    this.rafLast = 0
    this.skipCounter = 0
    this.particlesScale = 1

    this.onResize = () => this.resize()
    window.addEventListener('resize', this.onResize)
    window.addEventListener('orientationchange', this.onResize)
    window.visualViewport?.addEventListener('resize', this.onResize)

    const isInteractiveTarget = (el) => {
      if (!el || typeof el.closest !== 'function') return false
      if (el.isContentEditable) return true
      const tag = el.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') return true
      return !!el.closest('input, textarea, select, button, a, [role="slider"], [role="button"], [role="switch"], [contenteditable="true"]')
    }

    this.onKeyDown = (e) => {
      if (this.capturingBinding) return
      if (isInteractiveTarget(e.target)) return
      const inActiveRace = this.mode === 'race' && this.race && !this.paused
      if (!inActiveRace) return

      this.setDevice('keyboard')
      const controls = this.settings.controls
      const isNavKey = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
      const isBound =
        keyMatchesAction(e.code, 'accel', controls) ||
        keyMatchesAction(e.code, 'brake', controls) ||
        keyMatchesAction(e.code, 'left', controls) ||
        keyMatchesAction(e.code, 'right', controls) ||
        keyMatchesAction(e.code, 'drift', controls) ||
        keyMatchesAction(e.code, 'item', controls) ||
        keyMatchesAction(e.code, 'reset', controls)
      if (isNavKey || isBound) e.preventDefault()

      if (e.repeat) return
      this.keys[e.code] = true

      if (this.race.phase === 'racing') {
        if (keyMatchesAction(e.code, 'item', controls)) this.useItem()
        if (keyMatchesAction(e.code, 'reset', controls)) this.requestReset()
      }
    }
    this.onKeyUp = (e) => {
      this.keys[e.code] = false
    }
    this.onBlur = () => {
      this.clearInputs()
    }
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)

    this.onPointerMove = (e) => {
      if (e.pointerType === 'touch') return
      this.mouseSteerValue = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1
    }
    this.onPointerDown = (e) => {
      if (e.target === this.canvas && this.settings.mouseSteer) this.mouseActive = true
    }
    this.onPointerUp = () => {
      this.mouseActive = false
    }
    window.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointerup', this.onPointerUp)

    this.onContextLost = (e) => {
      e.preventDefault()
      this.contextLost = true
      this.clearInputs()
      this.stopHaptics()
      this.audio.engineOff()
      this.onContextState('lost')
    }
    this.onContextRestored = () => {
      this.contextLost = false
      this.limiter.reset()
      this.cubeFrame = -1
      this.onContextState('restored')
    }
    canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.resize()
    this.applySettings(this.settings)
    // Only the selected attract car loads on demand (no unconditional 6-car boot preload).
    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
  }

  resize() {
    const vv = window.visualViewport
    const w = Math.max(1, Math.round(vv?.width || window.innerWidth))
    const h = Math.max(1, Math.round(vv?.height || window.innerHeight))
    this.renderer.setSize(w, h)
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
    this.composer?.setSize(w, h)
  }

  setVolumes({ music, sfx, master, muted }) {
    if (music !== undefined) this.settings.music = music
    if (sfx !== undefined) this.settings.sfx = sfx
    if (master !== undefined) this.settings.master = master
    if (muted !== undefined) this.settings.muted = muted
    this.audio.setMasterVolume(this.settings.master)
    this.audio.setMuted(this.settings.muted)
    this.audio.setMusicVolume(this.settings.music)
    this.audio.setSfxVolume(this.settings.sfx)
  }

  initAudio() {
    this.audio.init()
    this.setVolumes(this.settings)
  }

  syncSkyGamma() {
    const u = this.world?.sky?.material?.uniforms?.encodeGamma
    if (u) u.value = this.composer ? 0 : 1
  }

  disposeComposer() {
    if (!this.composer) return
    try {
      this.composer.renderTarget1?.dispose?.()
      this.composer.renderTarget2?.dispose?.()
      this.bloomPass?.dispose?.()
      this.composer.dispose?.()
    } catch {}
    this.composer = null
    this.renderPass = null
    this.bloomPass = null
    this.outputPass = null
    this.composerSamples = 0
    this.syncSkyGamma()
  }

  ensureComposer(effectiveId, q, bloomEnabled) {
    if (!shouldEnableComposer(q, bloomEnabled)) {
      this.disposeComposer()
      return
    }
    const desiredSamples = getComposerSamples(effectiveId, this.renderer.capabilities.maxSamples || 0)
    if (this.composer && this.composerSamples === desiredSamples) {
      if (this.renderPass) this.renderPass.scene = this.scene
      if (this.bloomPass) this.bloomPass.enabled = true
      this.syncSkyGamma()
      return
    }
    this.disposeComposer()
    try {
      this.composer = new EffectComposer(this.renderer)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      this.composer.setPixelRatio(Math.min(dpr * (this.renderScale || 1), 1.75))
      this.renderPass = new RenderPass(this.scene, this.camera)
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth || 1280, window.innerHeight || 720), 0.5, 0.6, 1.0)
      this.outputPass = new OutputPass()
      this.composer.addPass(this.renderPass)
      this.composer.addPass(this.bloomPass)
      this.composer.addPass(this.outputPass)
      if (desiredSamples) {
        this.composer.renderTarget1.samples = desiredSamples
        this.composer.renderTarget2.samples = desiredSamples
      }
      this.composerSamples = desiredSamples
      this.syncSkyGamma()
    } catch {
      this.disposeComposer()
    }
  }

  applySettings(raw) {
    const s = normalizeSettings(raw)
    const prevQualitySetting = this.settings?.quality
    this.settings = s
    const autoBase = resolveEffectiveQuality(s.quality, detectHardwareSignals(this.renderer))
    if (s.quality === 'auto') {
      if (prevQualitySetting !== 'auto') {
        this.governor.reset({ ceiling: autoBase === 'low' ? 'low' : autoBase === 'medium' ? 'medium' : 'high', initialPreset: autoBase })
        this.governorScale = 1
      }
      this.effectiveQualityId = this.governor.preset
    } else {
      this.effectiveQualityId = autoBase
      this.governorScale = 1
    }
    this.limiter.setCap(s.fpsCap)
    const effectiveId = this.effectiveQualityId
    const q = { ...QUALITY_PRESETS[effectiveId], waterTargetSize: getWaterTargetSize(effectiveId) }

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.renderScale = clamp(((q.renderScale * s.resolution) / 100) * this.governorScale, 0.3, 2)
    const pr = clamp(dpr * this.renderScale, 0.32, 2)
    this.renderer.setPixelRatio(pr)
    this.renderer.shadowMap.enabled = !!(q.shadows && s.shadows)
    this.particlesScale = q.particles

    // Lazy composer allocation: never allocated or rendered on Low/Medium/bloom-off
    this.ensureComposer(effectiveId, q, s.bloom)
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(pr, 1.75))
    }

    if (this.world) {
      if (this.world.atmosphere) {
        this.world.atmosphere.applyQuality(q)
        this.world.atmosphere.setMode(s.timeOfDay, s.weather)
        this.world.atmosphere.windStrength = s.windStrength
      }
      const sun = this.world.sun
      if (sun) {
        sun.castShadow = this.renderer.shadowMap.enabled
        const halfBox = getShadowHalfExtent(effectiveId)
        if (sun.shadow.camera.right !== halfBox) {
          sun.shadow.camera.left = -halfBox
          sun.shadow.camera.right = halfBox
          sun.shadow.camera.top = halfBox
          sun.shadow.camera.bottom = -halfBox
          sun.shadow.camera.updateProjectionMatrix()
        }
        if (sun.shadow.mapSize.x !== q.shadowSize) {
          sun.shadow.mapSize.set(q.shadowSize, q.shadowSize)
          if (sun.shadow.map) {
            sun.shadow.map.dispose()
            sun.shadow.map = null
          }
        }
      }
      this.world.scene.environment = q.env ? this.envTexture : null
      if (q.env && this.envTexture) {
        this.world.scene.environmentIntensity = this.world.theme.prop === 'dead' ? 0.5 : 0.34
      } else if (q.env && !this.envTexture) {
        const tod = s.timeOfDay
        const key = this.world.theme.prop === 'dead' || tod === 'sunset' || tod === 'dawn' ? 'sunset' : 'day'
        loadEnvMap(ENV_MAPS[key]).then((tex) => {
          if (!tex || !this.world) return
          this.envTexture = tex
          if (!QUALITY_PRESETS[this.effectiveQualityId]?.env) return
          this.world.scene.environment = tex
          this.world.scene.environmentIntensity = this.world.theme.prop === 'dead' ? 0.5 : 0.34
        })
      }
      this.world.track?.setRacingLineVisible(!!s.racingLine)
      const envChanged = this.lastEnvEnabled !== q.env || this.lastQuality !== effectiveId
      const shadowsChanged = this.lastShadowsEnabled !== this.renderer.shadowMap.enabled
      if (envChanged || shadowsChanged) {
        this.world.scene.traverse((o) => {
          if (!o.material) return
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          mats.forEach((m) => (m.needsUpdate = true))
        })
        this.lastEnvEnabled = q.env
        this.lastShadowsEnabled = this.renderer.shadowMap.enabled
        this.lastQuality = effectiveId
      }
    }

    if (this.attractCar && s.paintId) {
      this.attractCar.applyPaintOverride(getPaint(s.paintId))
    }

    this.ensureCubeCamera(q)
    this.applyCarEnvMap()
    this.cubeFrame = -1

    this.audio.setMasterVolume(s.master)
    this.audio.setMuted(s.muted)
    this.audio.setMusicVolume(s.music)
    this.audio.setSfxVolume(s.sfx)
    this.resize()
  }

  ensureCubeCamera(q) {
    if (!q.reflections) {
      if (this.cubeRT) {
        this.cubeRT.dispose()
        this.cubeRT = null
        this.cubeCamera = null
        this.cubeSize = 0
      }
      return
    }
    const desired = this.effectiveQualityId === 'ultra' ? 256 : 128
    if (this.cubeRT && this.cubeSize === desired) return
    if (this.cubeRT) this.cubeRT.dispose()
    this.cubeRT = new THREE.WebGLCubeRenderTarget(desired, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    })
    this.cubeCamera = new THREE.CubeCamera(0.8, 2200, this.cubeRT)
    this.cubeSize = desired
    this.cubeFrame = 0
  }

  applyCarEnvMap() {
    const tex = this.cubeRT ? this.cubeRT.texture : null
    const list = []
    if (this.attractCar) list.push(this.attractCar)
    for (const v of this.vehicles) list.push(v)
    for (const car of list) {
      const mats = car?.parts?.reflectiveMats
      if (!mats) continue
      for (const m of mats) {
        if (m.envMap !== tex) {
          m.envMap = tex
          m.envMapIntensity = m.userData?.baseEnvIntensity ?? 1.35
          m.needsUpdate = true
        }
      }
    }
  }

  disposeCarMaterials(car) {
    const mats = car?.parts?.reflectiveMats
    if (!mats) return
    for (const m of mats) {
      if (m && !m.userData?.shared) {
        m.dispose()
      }
    }
    car.parts.reflectiveMats = null
  }

  updateDynamicReflections(force = false) {
    if (!this.cubeCamera || !this.cubeRT || !this.world || this.paused) return
    if (typeof document !== 'undefined' && document.hidden) return
    const interval = getCubeUpdateInterval(this.effectiveQualityId)
    if (!interval) return
    const hero = this.mode === 'attract' ? this.attractCar : this.player
    if (!hero || !hero.mesh) return
    this.applyCarEnvMap()
    this.cubeFrame++
    const shouldForce = force || this.cubeFrame === 0
    if (!shouldForce && this.cubeFrame % interval !== 0) return

    this.cubeCamera.position.set(hero.pos.x, hero.pos.y + 1.05, hero.pos.z)
    const prevVis = hero.mesh.visible
    hero.mesh.visible = false

    const waters = this.world.track?.waters || []
    const savedOnBefore = []
    for (const w of waters) {
      if (w.reflect && w.mesh) {
        savedOnBefore.push([w.mesh, w.mesh.onBeforeRender])
        w.mesh.onBeforeRender = () => {}
      }
    }

    this.cubeCamera.update(this.renderer, this.world.scene)

    for (const [mesh, fn] of savedOnBefore) {
      mesh.onBeforeRender = fn
    }
    hero.mesh.visible = prevVis
  }

  setDevice(next) {
    if (next && next !== this.device) {
      this.device = next
      this.onDeviceChange(next)
    }
  }

  vibrate(ms, { strong = 0.55, weak = 0.35 } = {}) {
    if (!this.settings.vibration || this.paused) return
    const dur = Math.max(20, Math.min(450, Number(ms) || 40))
    // Gamepad dual-rumble / pulse haptic support
    try {
      if (typeof navigator !== 'undefined' && navigator.getGamepads) {
        for (const gp of navigator.getGamepads()) {
          if (!gp || !gp.connected) continue
          const act = gp.vibrationActuator
          if (act?.playEffect) {
            act.playEffect('dual-rumble', {
              duration: dur,
              strongMagnitude: Math.min(1, Math.max(0, strong)),
              weakMagnitude: Math.min(1, Math.max(0, weak)),
            }).catch(() => {})
            return
          }
          if (act?.pulse) {
            act.pulse(Math.min(1, Math.max(strong, weak)), dur).catch(() => {})
            return
          }
        }
      }
    } catch {
      // Unsupported or blocked — fail silently
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(dur)
    } catch {
      // Ignore permission denials
    }
  }

  stopHaptics() {
    try {
      if (typeof navigator !== 'undefined' && navigator.getGamepads) {
        for (const gp of navigator.getGamepads()) {
          gp?.vibrationActuator?.reset?.().catch?.(() => {})
        }
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(0)
    } catch {
      // Ignore
    }
  }

  setTouchInput(patch) {
    if (patch && (patch.throttle > 0 || patch.brake > 0 || patch.steer !== 0 || patch.drift)) {
      this.setDevice('touch')
    }
    this.touch = { ...this.touch, ...patch }
  }

  requestReset() {
    if (this.paused || this.mode !== 'race' || !this.race || this.race.phase !== 'racing' || !this.player) return false
    return this.player.resetToTrack()
  }

  createWorld(trackId) {
    this.disposeWorld()
    const q = { ...QUALITY_PRESETS[this.effectiveQualityId], waterTargetSize: getWaterTargetSize(this.effectiveQualityId) }
    const track = new Track(trackId, q)
    const theme = track.theme
    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar * 2.4)
    const sky = buildSky(theme, !this.composer)
    scene.add(sky)
    scene.add(track.build())

    const hemi = new THREE.HemisphereLight(theme.hemi, theme.ground, theme.ambientIntensity)
    scene.add(hemi)
    const amb = new THREE.AmbientLight(theme.ambient, 0.42)
    scene.add(amb)

    const sun = new THREE.DirectionalLight(theme.sun, theme.sunIntensity * 1.2)
    sun.position.set(70, 120, 40)
    sun.castShadow = this.renderer.shadowMap.enabled
    sun.shadow.mapSize.set(q.shadowSize, q.shadowSize)
    const d = getShadowHalfExtent(this.effectiveQualityId)
    sun.shadow.camera.left = -d
    sun.shadow.camera.right = d
    sun.shadow.camera.top = d
    sun.shadow.camera.bottom = -d
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 560
    sun.shadow.bias = -0.0012
    sun.shadow.normalBias = 0.18
    sun.shadow.camera.updateProjectionMatrix()
    scene.add(sun)
    scene.add(sun.target)

    const atmosphere = new Atmosphere({ scene, theme, sun, hemi, amb, sky, quality: q })
    atmosphere.setMode(this.settings.timeOfDay, this.settings.weather)
    atmosphere.windStrength = this.settings.windStrength
    atmosphere.snap()

    this.scene = scene
    if (this.renderPass) this.renderPass.scene = scene
    this.world = {
      track,
      scene,
      theme,
      sun,
      hemi,
      amb,
      sky,
      atmosphere,
      focus: new THREE.Vector3(),
      trackId: track.def.id,
    }
    this.syncSkyGamma()

    const envToken = Symbol('env')
    this.envToken = envToken
    this.envTexture = null
    scene.environment = null
    if (q.env) {
      const tod = this.settings.timeOfDay
      const envKey = theme.prop === 'dead' || tod === 'sunset' || tod === 'dawn' ? 'sunset' : 'day'
      loadEnvMap(ENV_MAPS[envKey]).then((tex) => {
        if (!tex || this.envToken !== envToken) return
        this.envTexture = tex
        if (!QUALITY_PRESETS[this.effectiveQualityId]?.env) return
        scene.environment = tex
        scene.environmentIntensity = theme.prop === 'dead' ? 0.5 : 0.34
      })
    }

    return this.world
  }

  disposeEntityMesh(ent) {
    if (!ent?.mesh) return
    this.scene.remove(ent.mesh)
    ent.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m) => m.dispose())
      }
    })
    ent.mesh = null
  }

  disposeGhost() {
    if (!this.ghostMesh) return
    this.ghostMesh.parent?.remove(this.ghostMesh)
    this.ghostMesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m) => m.dispose())
      }
    })
    this.ghostMesh = null
  }

  disposeWorld() {
    this.disposeGhost()
    if (this.attractCar) {
      this.attractCar.disposed = true
      this.disposeCarMaterials(this.attractCar)
    }
    for (const v of this.vehicles) {
      v.disposed = true
      this.disposeCarMaterials(v)
    }
    if (this.smoke) this.smoke.dispose()
    if (this.sparks) this.sparks.dispose()
    if (this.skidMarks) this.skidMarks.dispose()
    this.smoke = null
    this.sparks = null
    this.skidMarks = null
    if (this.world) {
      this.world.track.disposed = true
      disposeObject(this.world.scene)
      this.world = null
    }
    this.sim = null
    this.vehicles = []
    this.player = null
    this.race = null
    this.attractCar = null
  }

  showAttract(buggyId, driverId) {
    this.audio.engineOff()
    if (!this.world || this.world.trackId !== 'cove') {
      this.createWorld('cove')
    }
    if (this.attractCar) {
      this.attractCar.disposed = true
      this.disposeCarMaterials(this.attractCar)
      this.world.scene.remove(this.attractCar.mesh)
      disposeObject(this.attractCar.mesh)
      this.attractCar = null
    }
    for (const v of this.vehicles) {
      v.disposed = true
      this.disposeCarMaterials(v)
      if (v.mesh) this.world.scene.remove(v.mesh)
    }
    this.sim = null
    this.vehicles = []
    this.player = null
    this.race = null

    const def = getBuggy(buggyId)
    const driver = getDriver(driverId)
    const paint = getPaint(this.settings.paintId)
    const car = new Vehicle(def, driver, this.world.track, false, driver.name, { paintOverride: paint })
    car.placeAt(34, 0)
    car.mesh.position.y += 0.02
    this.world.scene.add(car.mesh)
    this.attractCar = car
    this.attractAngle = 0
    this.mode = 'attract'
    this.paused = false
    this.cubeFrame = -1
    this.camera.fov = 48
    this.camera.updateProjectionMatrix()
  }

  handleSimVfx(ev) {
    switch (ev.type) {
      case 'boostAudio':
        this.audio.boost()
        break
      case 'pickupAudio':
        this.audio.pickup()
        break
      case 'hitAudio':
        this.audio.hit()
        break
      case 'warnAudio':
        this.audio.warn()
        break
      case 'lapAudio':
        this.audio.lap()
        break
      case 'countdownBeep':
        this.audio.countdownBeep(ev.go)
        break
      case 'tone':
        this.audio.tone(ev.freq, ev.dur, ev.wave, ev.vol, ev.slide)
        break
      case 'finishAudio':
        this.stopHaptics()
        this.audio.engineOff()
        this.audio.stopAmbience()
        this.audio.fanfare()
        break
      case 'shake':
        this.shake = Math.max(this.shake, ev.amount || 0.2)
        if (ev.vibrate) this.vibrate(ev.vibrate)
        break
      case 'explode':
        this.explode({ x: ev.x, y: ev.y, z: ev.z })
        break
      case 'shieldBurst':
        this.shieldBurst({ x: ev.x, y: ev.y, z: ev.z })
        break
      case 'clashSpark':
        this.sparks?.emit(new THREE.Vector3(ev.x, ev.y, ev.z), {
          life: 0.22,
          size: 0.6,
          color: 0xfff0b0,
          gravity: 2,
          spread: 2,
          drag: 2.5,
        })
        break
      case 'padSpark':
        if (this.sparks) {
          for (let i = 0; i < 8; i++) {
            this.sparks.emit(new THREE.Vector3(ev.x, ev.y, ev.z), {
              vx: (Math.random() - 0.5) * 6,
              vy: 2 + Math.random() * 4,
              vz: (Math.random() - 0.5) * 6,
              life: 0.5,
              size: 0.7,
              color: 0xffb347,
              gravity: 3,
              spread: 1,
            })
          }
        }
        break
      case 'spawnSlick': {
        const ent = ev.entity
        const mesh = new THREE.Mesh(
          new THREE.CircleGeometry(ent.radius, 18),
          new THREE.MeshStandardMaterial({ color: 0x1b1b26, roughness: 0.2, metalness: 0.6, transparent: true, opacity: 0.92 })
        )
        mesh.rotation.x = -Math.PI / 2
        mesh.position.set(ent.x, ent.y, ent.z)
        this.scene.add(mesh)
        ent.mesh = mesh
        break
      }
      case 'spawnProjectile': {
        const ent = ev.entity
        const group = new THREE.Group()
        const body = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.32, 1.05, 4, 8),
          new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff2244, emissiveIntensity: 1.4, roughness: 0.25 })
        )
        body.rotation.x = Math.PI / 2
        const tail = new THREE.Mesh(
          new THREE.ConeGeometry(0.42, 1.4, 8),
          new THREE.MeshBasicMaterial({ color: 0xffc04d, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
        )
        tail.rotation.x = Math.PI / 2
        tail.position.z = -1.0
        group.add(body, tail)
        group.position.set(ent.x, ent.y, ent.z)
        group.rotation.y = ent.heading
        this.scene.add(group)
        ent.mesh = group
        break
      }
      case 'spawnMine': {
        const ent = ev.entity
        const g = new THREE.Group()
        const mineBody = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 12, 8),
          new THREE.MeshStandardMaterial({ color: 0x23232c, roughness: 0.5, metalness: 0.5, emissive: 0x3a0a0a, emissiveIntensity: 1 })
        )
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.07, 6, 18), new THREE.MeshBasicMaterial({ color: 0xff4d6d }))
        ring.rotation.x = Math.PI / 2
        g.add(mineBody, ring)
        g.position.set(ent.x, ent.y, ent.z)
        this.scene.add(g)
        ent.mesh = g
        break
      }
      case 'spawnWave': {
        const ent = ev.entity
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.7, 0.95, 40),
          new THREE.MeshBasicMaterial({
            color: 0xffe066,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        )
        ring.rotation.x = -Math.PI / 2
        ring.position.set(ent.x, ent.y, ent.z)
        this.scene.add(ring)
        ent.mesh = ring
        break
      }
      case 'removeProjectile':
      case 'removeSlick':
      case 'removeMine':
      case 'removeWave':
        this.disposeEntityMesh(ev.entity)
        break
      default:
        break
    }
  }

  applyAdaptiveQuality(presetChanged) {
    const effectiveId = this.governor.preset
    this.effectiveQualityId = effectiveId
    this.governorScale = this.governor.getState().renderScale
    const q = { ...QUALITY_PRESETS[effectiveId], waterTargetSize: getWaterTargetSize(effectiveId) }
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.renderScale = clamp(((q.renderScale * this.settings.resolution) / 100) * this.governorScale, 0.3, 2)
    const pr = clamp(dpr * this.renderScale, 0.32, 2)
    this.renderer.setPixelRatio(pr)
    if (this.composer) this.composer.setPixelRatio(Math.min(pr, 1.75))
    // Avoid material recompiles on scale-only changes!
    if (presetChanged) {
      this.renderer.shadowMap.enabled = !!(q.shadows && this.settings.shadows)
      this.particlesScale = q.particles
      this.ensureComposer(effectiveId, q, this.settings.bloom)
      this.ensureCubeCamera(q)
      this.applyCarEnvMap()
      this.cubeFrame = -1
    }
    this.resize()
  }

  getPerfStats() {
    const gov = this.governor.getState()
    return {
      fps: this.limiter.getMeasuredFps(),
      cap: this.settings.fpsCap,
      qualityMode: this.settings.quality,
      effectiveQuality: this.effectiveQualityId,
      renderScale: +this.renderScale.toFixed(2),
      reason: this.settings.quality === 'auto' ? gov.reason : 'manual',
    }
  }

  cancelLoading() {
    if (this.loadingToken) {
      this.loadingToken.cancel()
      this.loadingToken = null
    }
    this.isLoadingRace = false
    this.onLoading(null)
  }

  async startRace(config) {
    if (this.isLoadingRace) return
    this.cancelLoading()
    const token = createCancelToken()
    this.loadingToken = token
    this.isLoadingRace = true

    this.initAudio()
    this.audio.startMusicIfStopped?.()
    this.audio.startAmbience?.()
    this.clearInputs()

    const trackId = config.trackId || 'cove'
    const weather = config.weather || this.settings.weather || 'clear'
    const buggyId = config.buggyId || 'agera'
    const driverId = config.driverId || 'kai'
    const tracker = createTaskTracker(3, 'Building track & world…')
    this.onLoading(tracker.getSnapshot())

    const world = this.createWorld(trackId)
    const track = world.track
    tracker.complete('Loading car model…')
    this.onLoading(tracker.getSnapshot())

    // Bounded 8s timeout + graceful procedural fallback if model fails/slows
    const playerDef = getBuggy(buggyId)
    const modelRes = playerDef.model
      ? await withTimeout(loadCarModel(playerDef.model), 8000, null)
      : { ok: true }
    if (token.isCancelled()) return
    tracker.complete('Preparing race grid…', !modelRes.ok && playerDef.model ? playerDef.name : null)
    this.onLoading(tracker.getSnapshot())

    this.smoke = new Particles(world.scene, 520, false)
    this.sparks = new Particles(world.scene, 320, true)
    this.skidMarks = new SkidMarks(world.scene, 420)
    this.camLagZ = 0
    this.prevPlayerSpeed = 0
    this.simAcc = 0
    this.limiter.reset()

    const isTimeTrial = config.mode === 'timeTrial'
    const laps = config.rookieRun ? 1 : config.laps || 3
    const assisted = (this.settings.steerAssist && this.settings.steerAssist !== 'off') || !!this.settings.brakeAssist || !!this.settings.autoThrottle
    let ghost = null
    this.ghostKey = null
    if (isTimeTrial) {
      this.ghostKey = makeTimeTrialKey({ trackId, buggyId, laps, weather, driverId, assisted })
      ghost = loadGhost(this.ghostKey)
      if (ghost) {
        const gParts = buildBuggy(getBuggy(ghost.buggyId || buggyId), getDriver(ghost.driverId || driverId))
        gParts.root.traverse((o) => {
          if (o.isMesh && o.material) {
            const gm = o.material.clone()
            gm.transparent = true
            gm.opacity = 0.38
            gm.depthWrite = false
            o.material = gm
            o.castShadow = false
            o.receiveShadow = false
          }
        })
        if (gParts.blob) gParts.blob.visible = false
        gParts.root.visible = false
        world.scene.add(gParts.root)
        this.ghostMesh = gParts.root
      }
    }

    const seed = config.seed != null ? Number(config.seed) >>> 0 : (Date.now() & 0xffffffff) >>> 0
    const paintOverride = config.paintOverride || getPaint(this.settings.paintId)
    const sim = new RaceSim({
      track,
      config: {
        ...config,
        weather,
        ghost,
        paintOverride,
        assists: {
          steerAssist: this.settings.steerAssist,
          brakeAssist: this.settings.brakeAssist,
          autoThrottle: this.settings.autoThrottle,
          racingLine: this.settings.racingLine,
        },
        rookieRun: !!config.rookieRun,
      },
      seed,
      headless: false,
      onEvent: (ev) => {
        if (ev.type === 'finish' && ev.results?.mode === 'timeTrial' && ev.results.ghostSamples?.length && this.ghostKey) {
          saveGhost(this.ghostKey, ev.results.ghostSamples, {
            buggyId: ev.results.buggyId,
            driverId: ev.results.driverId,
          })
        }
        this.onEvent(ev)
      },
      onVfx: (ev) => this.handleSimVfx(ev),
    })
    track.setRacingLineVisible(!!this.settings.racingLine || !!config.rookieRun)

    for (const v of sim.vehicles) {
      if (v.mesh) world.scene.add(v.mesh)
    }

    this.sim = sim
    this.vehicles = sim.vehicles
    this.player = sim.player
    this.race = sim.race
    this.audio.setProfile(this.player.def.id)
    this.smokeAcc.clear()
    this.shake = 0
    this.mode = 'race'
    this.paused = false
    this.cubeFrame = -1
    this.isLoadingRace = false
    this.loadingToken = null
    tracker.complete('Ready!')
    this.onLoading(null)

    const sh = Math.sin(this.player.heading)
    const ch = Math.cos(this.player.heading)
    this.cameraPos.set(this.player.pos.x - sh * 9, this.player.pos.y + 4.2, this.player.pos.z - ch * 9)
    this.cameraLook.set(this.player.pos.x, this.player.pos.y + 1.5, this.player.pos.z)
    this.camera.position.copy(this.cameraPos)
    this.camera.fov = 62
    this.camera.updateProjectionMatrix()
    this.audio.engineOff()

    this.onEvent({
      type: 'raceConfig',
      config: {
        trackId,
        trackName: track.def.name,
        theme: track.def.theme,
        weather: sim.condition.weather,
        conditionLabel: sim.condition.badgeText,
        conditionGrip: sim.condition.gripLabel,
        laps: sim.race.laps,
        difficulty: sim.race.difficulty,
        carClass: sim.player.def.tier,
        minimap: track.minimapPoints(120),
        racers: this.vehicles.map((v) => ({
          name: v.name,
          color: '#' + v.def.color.toString(16).padStart(6, '0'),
          isPlayer: v.isPlayer,
        })),
      },
    })
  }

  clearInputs() {
    this.keys = {}
    this.touch = { throttle: 0, brake: 0, steer: 0, drift: false }
    this.mouseActive = false
    this.padItemHeld = false
  }

  pause() {
    this.paused = true
    this.clearInputs()
    this.stopHaptics()
    this.audio.engineOff()
  }

  resume() {
    this.paused = false
    this.simAcc = 0
    this.clock.getDelta()
  }

  useItem() {
    if (this.paused || !this.sim || !this.player) return
    this.sim.useItemFor(this.player)
  }

  getInput() {
    const k = this.keys
    const controls = this.settings.controls
    const anyKey = (action) => (controls.keyboard[action] || []).some((code) => !!k[code])
    let throttle = anyKey('accel') ? 1 : 0
    let brake = anyKey('brake') ? 1 : 0
    let steer = (anyKey('left') ? 1 : 0) - (anyKey('right') ? 1 : 0)
    let drift = anyKey('drift')

    const t = this.touch
    if (t) {
      throttle = Math.max(throttle, t.throttle || 0)
      brake = Math.max(brake, t.brake || 0)
      steer = clamp(steer + (t.steer || 0), -1, 1)
      drift = drift || !!t.drift
    }

    const pad = this.pollGamepad()
    if (pad) {
      throttle = Math.max(throttle, pad.throttle)
      brake = Math.max(brake, pad.brake)
      steer = clamp(steer + pad.steer, -1, 1)
      drift = drift || pad.drift
    }

    if (this.settings.mouseSteer && this.mouseActive) {
      steer = clamp(steer - this.mouseSteerValue, -1, 1)
    }

    steer = clamp(steer * this.settings.steerSensitivity, -1, 1)
    return { throttle, brake, steer, drift }
  }

  pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null
    let gp = null
    for (const p of navigator.getGamepads()) {
      if (p && p.connected) {
        gp = p
        break
      }
    }
    if (!gp) {
      this.padItemHeld = false
      this.padResetHeld = false
      this.padPauseHeld = false
      return null
    }
    if (this.capturingBinding) return null

    // Gamepad Start / Menu requests pause through the same App path as Escape
    const pausePressed = !!gp.buttons[PAD_PAUSE_BUTTON]?.pressed
    if (pausePressed && !this.padPauseHeld) {
      this.padPauseHeld = true
      this.onPauseRequest()
    } else if (!pausePressed) {
      this.padPauseHeld = false
    }

    const controls = this.settings.controls
    const ax = gp.axes[0] || 0
    const steer = Math.abs(ax) > 0.14 ? -ax : 0
    const throttle = readPadAction(gp.buttons, 'accel', controls)
    const brake = readPadAction(gp.buttons, 'brake', controls)
    const drift = readPadAction(gp.buttons, 'drift', controls) > 0.5
    const item = readPadAction(gp.buttons, 'item', controls) > 0.5
    const reset = readPadAction(gp.buttons, 'reset', controls) > 0.5

    if (Math.abs(steer) > 0 || throttle > 0.15 || brake > 0.15 || drift || item || reset) {
      this.setDevice('gamepad')
    }

    if (item && !this.padItemHeld) this.useItem()
    this.padItemHeld = item
    if (reset && !this.padResetHeld) this.requestReset()
    this.padResetHeld = reset
    return { throttle, brake, steer, drift }
  }

  loop(timestamp = performance.now()) {
    this.raf = requestAnimationFrame(this.loop)
    if (this.contextLost) return

    const tick = this.limiter.tick(timestamp)
    const dt = Math.min(0.05, Math.max(0, tick.simDtMs / 1000))
    const time = this.clock.elapsedTime + dt
    this.clock.elapsedTime = time

    // Simulation ALWAYS advances by real elapsed time even when a presentation frame is skipped
    if (!this.paused) {
      if (this.mode === 'attract') this.updateAttract(dt, time)
      else if (this.mode === 'race') this.updateRace(dt, time)
    }

    // Adaptive quality governor (Auto mode only; ignores countdown/loading/pause/hidden)
    if (this.settings.quality === 'auto' && !tick.stalled) {
      const govRes = this.governor.sample(tick.frameIntervalMs, {
        enabled: true,
        cap: this.settings.fpsCap,
        paused: this.paused,
        hidden: typeof document !== 'undefined' && document.hidden,
        loading: this.isLoadingRace,
        countdown: this.race?.phase === 'countdown',
      })
      if (govRes.changed) this.applyAdaptiveQuality(govRes.presetChanged)
    }

    if (!tick.shouldPresent) return

    if (this.world) {
      const atmos = this.world.atmosphere
      const allowFlash = effectiveMotionFx(this.settings.motionFx, this.settings.reducedMotion, readPrefersReducedMotion())
      atmos?.update(dt, this.world.focus, { allowFlash })
      this.world.track.setWetness(atmos?.rainAmount ?? 0)
      this.world.track.update(dt, time, atmos?.sunDir, this.sim?.raceTime ?? null)
      this.world.track.nature?.update(dt, time, atmos?.windValue ?? 1, this.world.focus, atmos?.nightFactor ?? 0)
      if (this.smoke) this.smoke.update(dt)
      if (this.sparks) this.sparks.update(dt)
      if (this.skidMarks) this.skidMarks.update(dt)
      this.updateDynamicReflections(false)
    }
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  updateAttract(dt, time) {
    const car = this.attractCar
    if (!car || !car.mesh) return
    this.attractAngle += dt * 0.14
    const base = car.pos
    car.mesh.position.y = base.y + 0.05 + Math.sin(time * 1.4) * 0.04
    car.mesh.rotation.y += dt * 0.42
    car.parts.steerGroups.forEach((g) => (g.rotation.y = Math.sin(time * 0.9) * 0.18))
    car.parts.wheels.forEach((w) => (w.rotation.x += dt * 0.6))

    const radius = 8.4
    const a = this.attractAngle
    this.camera.position.set(base.x + Math.cos(a) * radius, base.y + 2.5, base.z + Math.sin(a) * radius)
    this.camera.lookAt(base.x, base.y + 0.78, base.z)
    if (this.world.focus) this.world.focus.copy(base)
  }

  syncSimEntities(dt) {
    const sim = this.sim
    if (!sim) return
    for (const p of sim.projectiles) {
      if (!p.mesh) continue
      p.mesh.position.set(p.x, p.y, p.z)
      p.mesh.lookAt(p.x + Math.sin(p.heading) * 5, p.aimY ?? p.y, p.z + Math.cos(p.heading) * 5)
      if (Math.random() < 0.85) {
        this.sparks?.emit({ x: p.x, y: p.y, z: p.z }, {
          life: 0.34,
          size: 0.78,
          color: 0xffa53d,
          gravity: 0,
          spread: 0.9,
          drag: 4,
        })
      }
    }
    for (const m of sim.mines) {
      if (!m.mesh) continue
      m.mesh.rotation.y += dt * 1.6
      m.mesh.position.y = m.y
    }
    for (const w of sim.waves) {
      if (!w.mesh) continue
      const t = 1 - Math.max(0, w.life / w.max)
      w.mesh.scale.setScalar(1 + t * w.radius)
      w.mesh.material.opacity = 0.85 * (1 - t)
    }
  }

  updateRace(dt, time) {
    const sim = this.sim
    if (!sim || !sim.race) return
    const track = this.world.track
    const player = sim.player
    const input = sim.race.phase === 'finished' ? { throttle: 0, brake: 0, steer: 0, drift: false } : this.getInput()

    // Fixed 60 Hz simulation accumulator with max-substep guard
    this.simAcc += dt
    let steps = 0
    while (this.simAcc >= FIXED_DT && steps < MAX_SUBSTEPS) {
      sim.step(FIXED_DT, input)
      this.simAcc -= FIXED_DT
      steps++
    }
    if (steps >= MAX_SUBSTEPS) this.simAcc = 0

    this.race = sim.race
    this.syncSimEntities(dt)
    if (this.ghostMesh && sim.timeTrial) {
      const gp = sim.getGhostPose()
      if (gp) {
        this.ghostMesh.visible = true
        this.ghostMesh.position.set(gp.x, gp.y, gp.z)
        this.ghostMesh.rotation.y = gp.heading
      } else {
        this.ghostMesh.visible = false
      }
    }
    this.emitVehicleEffects(dt, time)
    this.updateCamera(dt)
    for (const car of sim.vehicles) car.syncVisual(dt, time)

    if (this.world.focus) this.world.focus.copy(player.pos)

    // Feed full telemetry into the drivetrain audio engine (including countdown revs + rival pan)
    if (sim.race.phase !== 'finished') {
      let nearestRival = null
      let bestDist = Infinity
      const rx = Math.cos(player.heading)
      const rz = -Math.sin(player.heading)
      for (const v of sim.vehicles) {
        if (v === player) continue
        const dx = v.pos.x - player.pos.x
        const dz = v.pos.z - player.pos.z
        const d = Math.hypot(dx, dz)
        if (d < bestDist) {
          bestDist = d
          nearestRival = {
            dist: d,
            pan: clamp((dx * rx + dz * rz) / Math.max(4, d), -1, 1),
            speedRatio: clamp(Math.abs(v.speed) / Math.max(10, v.stats.maxSpeed), 0, 1.2),
          }
        }
      }
      this.audio.setDrivetrain({
        buggyId: player.def.id,
        speed: player.speed,
        maxSpeed: player.stats.maxSpeed,
        throttle: sim.race.phase === 'countdown' ? input.throttle : player.lastThrottle,
        brake: player.lastBrake || 0,
        slipNorm: clamp(Math.abs(player.slip) / 4.5 + (player.drifting ? 0.3 : 0), 0, 1),
        surface: player.surface,
        boosting: player.boost > 0,
        countdown: sim.race.phase === 'countdown',
        nearestRival,
        dt,
      })
    }

    this.hudTimer += dt
    if (this.hudTimer > 0.07) {
      this.hudTimer = 0
      const ranked = sim.rankedVehicles()
      const aheadCurve = Math.max(track.curvatureAt(player.idx + 12), track.curvatureAt(player.idx + 28) * 0.9)
      const speedNorm = clamp(Math.abs(player.speed) / Math.max(1, player.stats.maxSpeed), 0, 1.3)
      const brakeAlert = sim.race.phase === 'racing' && !player.fallingOut && aheadCurve > 0.56 && speedNorm > 0.66
        ? clamp((aheadCurve - 0.5) * speedNorm * 2, 0, 1)
        : 0
      const incomingRocket = sim.projectiles.some((pr) => pr.target === player && !pr.lockLost)
      this.onHud({
        speed: Math.round(Math.abs(player.speed) * 3.6),
        lap: Math.max(1, Math.min(player.lap, sim.race.laps)),
        laps: sim.race.laps,
        position: ranked.indexOf(player) + 1,
        total: sim.vehicles.length,
        item: player.item,
        boost: player.boost > 0 ? clamp(player.boost / 2.6, 0, 1) : 0,
        shield: player.shieldTimer > 0,
        incomingRocket,
        conditionLabel: sim.condition.badgeText,
        draft: player.draft,
        drafting: player.drafting,
        driftTier: player.driftTier,
        driftCharge: clamp(player.driftCharge / 1.5, 0, 1),
        surface: player.surface,
        activeZone: player.activeZone?.label || null,
        resetReady: (player.resetCooldown || 0) <= 0,
        tutorial: sim.tutorial ? { ...sim.tutorial } : null,
        rookieRun: sim.rookieRun,
        timeTrial: sim.timeTrial,
        currentLapTime: Math.max(0, sim.raceTime - player.lapStart),
        ghostDelta: sim.timeTrial ? sim.getGhostDelta() : null,
        launchCharge: sim.race.phase === 'countdown' ? clamp(sim.launchCharge / 1.2, 0, 1) : 0,
        brakeAlert,
        countdown: sim.race.phase === 'countdown' ? Math.max(1, Math.ceil(sim.race.timer)) : 0,
        phase: sim.race.phase,
        raceTime: sim.raceTime,
        bestLap: player.bestLap,
        lastLap: player.lastLap,
        racers: sim.vehicles.map((v) => ({
          x: v.pos.x,
          z: v.pos.z,
          isPlayer: v.isPlayer,
          color: '#' + v.def.color.toString(16).padStart(6, '0'),
        })),
      })
    }
  }

  explode(pos) {
    for (let i = 0; i < 24; i++) {
      this.sparks?.emit(pos, {
        vx: (Math.random() - 0.5) * 14,
        vy: 2 + Math.random() * 9,
        vz: (Math.random() - 0.5) * 14,
        life: 0.6,
        size: 1.3,
        color: i % 3 === 0 ? 0xfff3a0 : 0xff6a2a,
        gravity: 5,
        spread: 4,
        drag: 1.2,
      })
    }
    for (let i = 0; i < 12; i++) {
      this.smoke?.emit(pos, {
        vx: (Math.random() - 0.5) * 4,
        vy: 1.5 + Math.random() * 3,
        vz: (Math.random() - 0.5) * 4,
        life: 1.1,
        size: 2,
        sizeEnd: 4,
        color: 0x4a4440,
        gravity: 0.5,
        spread: 2,
        drag: 2,
      })
    }
  }

  shieldBurst(pos) {
    if (!this.sparks) return
    for (let i = 0; i < 18; i++) {
      this.sparks.emit(pos, {
        vx: (Math.random() - 0.5) * 12,
        vy: 1.5 + Math.random() * 6,
        vz: (Math.random() - 0.5) * 12,
        life: 0.42,
        size: 0.95,
        color: i % 2 === 0 ? 0x37c9ff : 0xdff8ff,
        gravity: 2,
        spread: 2.5,
        drag: 1.8,
      })
    }
  }

  emitVehicleEffects(dt) {
    for (const car of this.vehicles) {
      if (!car.mesh) continue
      const acc = (this.smokeAcc.get(car) || 0) + dt
      this.smokeAcc.set(car, acc)
      if (acc < 0.035 / Math.max(0.3, this.particlesScale)) continue
      this.smokeAcc.set(car, 0)
      const speed = Math.abs(car.speed)
      if (speed < 4) continue
      const dust = car.offroad
      if (car.drifting || dust) {
        car.mesh.updateMatrixWorld()
        for (const side of [-1, 1]) {
          const p = new THREE.Vector3(side * 1.02, 0.25, -1.2)
          car.mesh.localToWorld(p)
          this.smoke?.emit(p, {
            vx: (Math.random() - 0.5) * 1.6,
            vy: 0.6 + Math.random() * 1.2,
            vz: (Math.random() - 0.5) * 1.6,
            life: dust ? 0.9 : 0.65,
            size: dust ? 1.2 : 0.9,
            sizeEnd: dust ? 2.8 : 2.0,
            color: dust ? this.world.theme.ground2 : 0xb9b9b9,
            gravity: dust ? -0.2 : 0.3,
            spread: 0.6,
            drag: 2.2,
          })
        }
      }
      if (car.drifting && car.driftCharge >= 0.4) {
        car.mesh.updateMatrixWorld()
        const sparkCol = car.driftTier >= 3 ? 0xd84dff : car.driftTier >= 2 ? 0xff7b29 : 0x3ad8ff
        for (const side of [-1, 1]) {
          const p = new THREE.Vector3(side * 0.92, 0.2, -1.35)
          car.mesh.localToWorld(p)
          this.sparks?.emit(p, {
            vx: (Math.random() - 0.5) * 2.5,
            vy: 0.8 + Math.random() * 1.6,
            vz: (Math.random() - 0.5) * 2.5,
            life: car.driftTier >= 3 ? 0.3 : 0.22,
            size: car.driftTier >= 3 ? 0.85 : 0.65,
            color: sparkCol,
            gravity: 2.5,
            spread: 0.8,
            drag: 2.5,
          })
        }
      }
      if (car.isPlayer && car.draft > 0.25 && this.sparks) {
        car.mesh.updateMatrixWorld()
        const side = Math.random() < 0.5 ? -1 : 1
        const p = new THREE.Vector3(side * (1.2 + Math.random() * 0.9), 0.7 + Math.random() * 0.7, 2.5)
        car.mesh.localToWorld(p)
        this.sparks.emit(p, {
          vx: -Math.sin(car.heading) * (speed * 0.5),
          vy: 0.15,
          vz: -Math.cos(car.heading) * (speed * 0.5),
          life: 0.18,
          size: 0.42,
          color: 0xdff6ff,
          gravity: 0,
          spread: 0.3,
          drag: 1,
        })
      }
      if (this.skidMarks && !car.fallingOut && !car.airborne && (car.drifting || car.offroad || (car.lastBrake > 0.5 && speed > 14))) {
        car.mesh.updateMatrixWorld()
        const pL = new THREE.Vector3(-0.88, 0, -1.25)
        const pR = new THREE.Vector3(0.88, 0, -1.25)
        car.mesh.localToWorld(pL)
        car.mesh.localToWorld(pR)
        const rx = Math.cos(car.heading)
        const rz = -Math.sin(car.heading)
        const col = car.offroad ? this.world.theme.ground2 : 0x16161b
        const alpha = car.offroad ? 0.35 : car.drifting ? 0.52 : 0.36
        if (car.prevSkidL && car.prevSkidL.distanceToSquared(pL) < 16) {
          this.skidMarks.addSegment(car.prevSkidL.x, car.prevSkidL.y, car.prevSkidL.z, pL.x, pL.y, pL.z, rx, rz, 0.22, col, alpha)
          this.skidMarks.addSegment(car.prevSkidR.x, car.prevSkidR.y, car.prevSkidR.z, pR.x, pR.y, pR.z, rx, rz, 0.22, col, alpha)
        }
        car.prevSkidL = pL
        car.prevSkidR = pR
      } else {
        car.prevSkidL = null
        car.prevSkidR = null
      }
      if (car.boost > 0) {
        car.mesh.updateMatrixWorld()
        const ex = car.parts.exhaust || { x: 0.5, y: 0.45, z: -2.2 }
        for (const side of [-1, 1]) {
          const p = new THREE.Vector3(side * ex.x, ex.y, ex.z - 0.1)
          car.mesh.localToWorld(p)
          this.sparks?.emit(p, {
            vx: (Math.random() - 0.5) * 2,
            vy: (Math.random() - 0.5) * 1,
            vz: (Math.random() - 0.5) * 2,
            life: 0.28,
            size: 1.0,
            sizeEnd: 0.3,
            color: 0xffb347,
            gravity: 0,
            spread: 0.6,
            drag: 3,
          })
        }
      }
    }
  }

  updateCamera(dt) {
    const car = this.player
    if (!car || !this.race) return
    const sh = Math.sin(car.heading)
    const ch = Math.cos(car.heading)

    if (this.race.phase === 'finished') {
      const a = this.attractAngle + dt * 0.35
      this.attractAngle = a
      const target = this._tmp.set(car.pos.x + Math.cos(a) * 11, car.pos.y + 5, car.pos.z + Math.sin(a) * 11)
      this.cameraPos.lerp(target, 1 - Math.exp(-dt * 2))
      this.camera.position.copy(this.cameraPos)
      this.camera.lookAt(car.pos.x, car.pos.y + 1, car.pos.z)
      return
    }

    const camS = clamp(this.settings.cameraSensitivity, 0.4, 2)
    const tilt = this.settings.invertCamera ? -1 : 1
    const speedAbs = Math.abs(car.speed)
    const speedNorm = clamp(speedAbs / Math.max(1, car.stats.maxSpeed), 0, 1.35)
    const mode = this.settings.cameraMode || 'chase'

    const accelG = clamp((car.speed - this.prevPlayerSpeed) / Math.max(0.016, dt), -28, 28)
    this.prevPlayerSpeed = car.speed
    const targetLag = clamp(accelG * 0.042, -1.0, 1.4) + (car.boost > 0 ? 0.85 : 0)
    this.camLagZ = lerp(this.camLagZ, targetLag, 1 - Math.exp(-dt * 5.5))

    const track = this.world.track
    const aheadPos = track.samplePos(car.idx + 12, 0, this._tmp)
    const apexBiasX = (aheadPos.x - (car.pos.x + sh * 10)) * 0.18
    const apexBiasZ = (aheadPos.z - (car.pos.z + ch * 10)) * 0.18

    if (mode === 'bumper') {
      // Mounted clear ahead of the nose so it never clips into the car body
      const forwardDist = 2.65
      this.camera.near = 0.25
      this.cameraPos.set(
        car.pos.x + sh * forwardDist,
        car.pos.y + 1.05 + tilt * 0.08,
        car.pos.z + ch * forwardDist
      )
      this.camera.position.copy(this.cameraPos)
      const look = this._tmp.set(
        car.pos.x + sh * 22 + apexBiasX * 0.7,
        car.pos.y + 1.0 - tilt * 0.12,
        car.pos.z + ch * 22 + apexBiasZ * 0.7
      )
      this.cameraLook.lerp(look, 1 - Math.exp(-dt * 12 * camS))
    } else {
      const isFar = mode === 'far'
      const baseDist = isFar ? 14.4 : 10.6
      const baseHeight = isFar ? 6.4 : 4.75
      const dist = baseDist + speedNorm * (isFar ? 2.8 : 2.4) + this.camLagZ
      const sideOffset = Math.cos(car.heading) * (car.slip * 0.14 - car.steer * 0.95)
      const sideOffsetZ = -Math.sin(car.heading) * (car.slip * 0.14 - car.steer * 0.95)
      const desired = this._tmp.set(
        car.pos.x - sh * dist + sideOffset,
        car.pos.y + baseHeight + tilt * 0.55 - speedNorm * 0.35,
        car.pos.z - ch * dist + sideOffsetZ
      )
      this.cameraPos.lerp(desired, 1 - Math.exp(-dt * 6.5 * camS))
      this.camera.position.copy(this.cameraPos)
      const look = new THREE.Vector3(
        car.pos.x + sh * (isFar ? 11.5 : 9.5) + apexBiasX,
        car.pos.y + (isFar ? 2.0 : 1.85) - tilt * 0.45,
        car.pos.z + ch * (isFar ? 11.5 : 9.5) + apexBiasZ
      )
      this.cameraLook.lerp(look, 1 - Math.exp(-dt * 9 * camS))
    }

    const allowMotion = effectiveMotionFx(this.settings.motionFx, this.settings.reducedMotion, readPrefersReducedMotion())
    if (allowMotion) {
      const rumble = surfaceRumble(car.surface, speedAbs, car.boost > 0) * (mode === 'bumper' ? 0.55 : 1)
      if (rumble > 0) {
        this.camera.position.x += (Math.random() - 0.5) * rumble
        this.camera.position.y += (Math.random() - 0.5) * rumble
        if (this.race.phase === 'racing' && this.surfaceHapticLimiter.canFire(performance.now())) {
          this.vibrate(45, { strong: Math.min(0.28, rumble * 2.5), weak: Math.min(0.22, rumble * 2.0) })
        }
      }
      if (this.shake > 0.001) {
        this.camera.position.x += (Math.random() - 0.5) * this.shake
        this.camera.position.y += (Math.random() - 0.5) * this.shake
        this.shake *= Math.max(0, 1 - dt * 5)
      }
    }

    this.camera.lookAt(this.cameraLook)
    const baseFov = mode === 'far' ? 66 : mode === 'bumper' ? 70 : 60
    const targetFov = baseFov + clamp(speedNorm, 0, 1.15) * 14 + (car.boost > 0 ? 7 : 0) + car.draft * 4
    this.camera.fov = lerp(this.camera.fov, Math.min(88, targetFov), 1 - Math.exp(-dt * 4.5))
    this.camera.updateProjectionMatrix()
  }

  stopRace() {
    this.stopHaptics()
    this.disposeGhost()
    this.audio.engineOff()
    this.audio.stopAmbience()
    this.sim = null
    this.race = null
    this.mode = 'idle'
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('orientationchange', this.onResize)
    window.visualViewport?.removeEventListener('resize', this.onResize)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('pointerup', this.onPointerUp)
    this.canvas?.removeEventListener?.('webglcontextlost', this.onContextLost)
    this.canvas?.removeEventListener?.('webglcontextrestored', this.onContextRestored)
    this.cancelLoading()
    this.disposeWorld()
    this.disposeComposer()
    if (this.cubeRT) {
      this.cubeRT.dispose()
      this.cubeRT = null
      this.cubeCamera = null
    }
    this.audio.engineOff()
    this.audio.stopAmbience()
    this.audio.stopMusic()
    this.renderer.dispose()
  }
}
