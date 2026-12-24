import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { Track, buildSky } from './track.js'
import { Atmosphere } from './atmosphere.js'
import { Vehicle } from './buggy.js'
import { Particles } from './effects.js'
import { AudioEngine } from './audio.js'
import { loadEnvMap, loadCarModel, ENV_MAPS } from './assets.js'
import { getBuggy, getDriver, DIFFICULTIES, BUGGIES, DRIVERS, AI_NAMES } from './data.js'
import { clamp, lerp, wrapAngle, disposeObject } from './utils.js'
import { normalizeSettings, QUALITY_PRESETS } from './settings.js'

const ITEM_POOL = ['turbo', 'rocket', 'oil', 'shield', 'mine', 'shock']

export class Game {
  constructor(canvas, { onHud, onEvent } = {}) {
    this.canvas = canvas
    this.onHud = onHud || (() => {})
    this.onEvent = onEvent || (() => {})
    this.audio = new AudioEngine()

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

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2600)
    this.camera.position.set(0, 12, 20)
    this.clock = new THREE.Clock()

    this.mode = 'idle'
    this.paused = false
    this.world = null
    this.scene = new THREE.Scene()

    // Soft bloom for boost flames, lava, lights and item boxes.
    try {
      this.composer = new EffectComposer(this.renderer)
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6))
      this.renderPass = new RenderPass(this.scene, this.camera)
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.5, 0.6, 1.0)
      this.outputPass = new OutputPass()
      this.composer.addPass(this.renderPass)
      this.composer.addPass(this.bloomPass)
      this.composer.addPass(this.outputPass)
      const samples = Math.min(4, this.renderer.capabilities.maxSamples || 0)
      if (samples) {
        this.composer.renderTarget1.samples = samples
        this.composer.renderTarget2.samples = samples
      }
    } catch {
      this.composer = null
    }

    this.vehicles = []
    this.player = null
    this.race = null
    this.attractCar = null
    this.attractAngle = 0
    this.cameraPos = new THREE.Vector3(0, 12, 20)
    this.cameraLook = new THREE.Vector3()
    this.shake = 0
    this.hudTimer = 0
    this.raceTime = 0
    this.smoke = null
    this.sparks = null
    this.projectiles = []
    this.slicks = []
    this.mines = []
    this.waves = []
    this.smokeAcc = new Map()
    this._tmp = new THREE.Vector3()
    this._tmp2 = new THREE.Vector3()
    this.keys = {}
    this.settings = normalizeSettings()
    this.touch = { throttle: 0, brake: 0, steer: 0, drift: false }
    this.mouseSteerValue = 0
    this.mouseActive = false
    this.padItemHeld = false
    this.envTexture = null
    this.lastFrameAt = 0
    this.rafDelta = 16.7
    this.rafLast = 0
    this.skipCounter = 0
    this.particlesScale = 1

    this.onResize = () => this.resize()
    window.addEventListener('resize', this.onResize)
    this.onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault()
      if (e.repeat) return
      this.keys[e.code] = true
      if (e.code === 'Space') this.useItem()
      if (e.code === 'KeyR' && this.mode === 'race' && this.player && this.race?.phase === 'racing') {
        this.player.resetToTrack()
      }
    }
    this.onKeyUp = (e) => {
      this.keys[e.code] = false
    }
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', () => {
      this.keys = {}
    })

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

    this.resize()
    this.applySettings(this.settings)
    // Warm the GLB car cache in the background for instant Garage/grid swaps
    BUGGIES.forEach((b) => {
      if (b.model) loadCarModel(b.model)
    })
    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
  }

  resize() {
    const w = window.innerWidth
    const h = window.innerHeight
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

  /**
   * Applies graphics, audio and control settings. Safe to call at any time.
   */
  applySettings(raw) {
    const s = normalizeSettings(raw)
    this.settings = s
    const q = QUALITY_PRESETS[s.quality]

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.renderScale = clamp((q.renderScale * s.resolution) / 100, 0.3, 2)
    const pr = clamp(dpr * this.renderScale, 0.32, 2)
    this.renderer.setPixelRatio(pr)
    this.renderer.shadowMap.enabled = !!(q.shadows && s.shadows)
    this.particlesScale = q.particles

    if (this.composer) {
      this.composer.setPixelRatio(Math.min(pr, 1.75))
      if (this.bloomPass) this.bloomPass.enabled = !!(q.bloom && s.bloom)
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
        const key = this.world.theme.prop === 'dead' ? 'sunset' : 'day'
        loadEnvMap(ENV_MAPS[key]).then((tex) => {
          if (!tex || !this.world) return
          this.envTexture = tex
          if (!QUALITY_PRESETS[this.settings.quality].env) return
          this.world.scene.environment = tex
          this.world.scene.environmentIntensity = this.world.theme.prop === 'dead' ? 0.5 : 0.34
        })
      }
      this.world.scene.traverse((o) => {
        if (!o.material) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m) => (m.needsUpdate = true))
      })
    }

    this.audio.setMasterVolume(s.master)
    this.audio.setMuted(s.muted)
    this.audio.setMusicVolume(s.music)
    this.audio.setSfxVolume(s.sfx)
    this.resize()
  }

  vibrate(ms) {
    if (!this.settings.vibration) return
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms)
  }

  setTouchInput(patch) {
    this.touch = { ...this.touch, ...patch }
  }

  createWorld(trackId) {
    this.disposeWorld()
    const q = QUALITY_PRESETS[this.settings.quality]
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
    const d = 120
    sun.shadow.camera.left = -d
    sun.shadow.camera.right = d
    sun.shadow.camera.top = d
    sun.shadow.camera.bottom = -d
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 560
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.035
    sun.shadow.camera.updateProjectionMatrix()
    scene.add(sun)
    scene.add(sun.target)

    const atmosphere = new Atmosphere({ scene, theme, sun, hemi, amb, sky, quality: q })
    atmosphere.setMode(this.settings.timeOfDay, this.settings.weather)
    atmosphere.windStrength = this.settings.windStrength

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

    // CC0 image-based lighting (Poly Haven). Only reflections and soft light.
    const envToken = Symbol('env')
    this.envToken = envToken
    this.envTexture = null
    scene.environment = null
    if (q.env) {
      const envKey = theme.prop === 'dead' ? 'sunset' : 'day'
      loadEnvMap(ENV_MAPS[envKey]).then((tex) => {
        if (!tex || this.envToken !== envToken) return
        this.envTexture = tex
        if (!QUALITY_PRESETS[this.settings.quality].env) return
        scene.environment = tex
        scene.environmentIntensity = theme.prop === 'dead' ? 0.5 : 0.34
      })
    }

    return this.world
  }

  disposeWorld() {
    if (this.attractCar) this.attractCar.disposed = true
    for (const v of this.vehicles) v.disposed = true
    if (this.smoke) this.smoke.dispose()
    if (this.sparks) this.sparks.dispose()
    this.smoke = null
    this.sparks = null
    if (this.world) {
      disposeObject(this.world.scene)
      this.world = null
    }
    this.vehicles = []
    this.player = null
    this.attractCar = null
    this.projectiles = []
    this.slicks = []
    this.mines = []
    this.waves = []
  }

  showAttract(buggyId, driverId) {
    this.audio.engineOff()
    if (!this.world || this.world.trackId !== 'cove') {
      this.createWorld('cove')
    }
    if (this.attractCar) {
      this.attractCar.disposed = true
      this.world.scene.remove(this.attractCar.mesh)
      disposeObject(this.attractCar.mesh)
      this.attractCar = null
    }
    // Remove race cars if we came from a race.
    for (const v of this.vehicles) {
      v.disposed = true
      this.world.scene.remove(v.mesh)
    }
    this.vehicles = []
    this.player = null
    this.race = null

    const def = getBuggy(buggyId)
    const driver = getDriver(driverId)
    const car = new Vehicle(def, driver, this.world.track, false, driver.name)
    car.placeAt(34, 0)
    car.mesh.position.y += 0.02
    this.world.scene.add(car.mesh)
    this.attractCar = car
    this.attractAngle = 0
    this.mode = 'attract'
    this.paused = false
    this.camera.fov = 48
    this.camera.updateProjectionMatrix()
  }

  startRace(config) {
    this.initAudio()
    this.audio.startMusicIfStopped?.()
    this.audio.startAmbience?.()
    this.touch = { throttle: 0, brake: 0, steer: 0, drift: false }
    const trackId = config.trackId || 'cove'
    const lapCount = config.laps || 3
    const diff = DIFFICULTIES[config.difficulty] || DIFFICULTIES.normal
    const world = this.createWorld(trackId)
    const track = world.track

    this.smoke = new Particles(world.scene, 520, false)
    this.sparks = new Particles(world.scene, 320, true)

    for (const box of track.itemBoxes) {
      box.active = true
      box.respawn = 0
      box.mesh.visible = true
    }

    const playerDef = getBuggy(config.buggyId)
    const playerDriver = getDriver(config.driverId)
    const player = new Vehicle(playerDef, playerDriver, track, true, 'You')
    player.totalLaps = lapCount
    this.player = player
    this.vehicles = [player]

    const aiCount = diff.aiCount
    const aiPool = BUGGIES.filter((b) => b.id !== playerDef.id)
    const namePool = AI_NAMES.filter((n) => n !== playerDriver.name)
    for (let i = namePool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[namePool[i], namePool[j]] = [namePool[j], namePool[i]]
    }
    for (let i = 0; i < aiCount; i++) {
      const def = aiPool[i % aiPool.length]
      const name = namePool[i % namePool.length]
      const driver = DRIVERS.find((d) => d.name === name) || DRIVERS[(i + 2) % DRIVERS.length]
      const ai = new Vehicle(def, driver, track, false, name)
      ai.aiSkill = diff.aiSkill * (0.97 + Math.random() * 0.06)
      ai.aiLane = (i % 2 === 0 ? -1 : 1) * (1.5 + Math.random() * 3)
      ai.totalLaps = lapCount
      this.vehicles.push(ai)
    }

    const gridBase = track.N - 18
    let gridSlot = 0
    for (const v of this.vehicles) {
      if (v.isPlayer) continue
      v.placeAt(gridBase - gridSlot * 14, gridSlot % 2 === 0 ? -3.4 : 3.4)
      world.scene.add(v.mesh)
      gridSlot++
    }
    // Player starts behind the whole grid.
    player.placeAt(gridBase - gridSlot * 14, gridSlot % 2 === 0 ? -3.4 : 3.4)
    world.scene.add(player.mesh)

    this.race = {
      phase: 'countdown',
      timer: 3.0,
      lastCount: 4,
      laps: lapCount,
      difficulty: config.difficulty || 'normal',
      finishCount: 0,
      resultsSent: false,
      aiSkill: diff.aiSkill,
    }
    this.raceTime = 0
    this.projectiles = []
    this.slicks = []
    this.mines = []
    this.waves = []
    this.smokeAcc.clear()
    this.shake = 0
    this.mode = 'race'
    this.paused = false

    const sh = Math.sin(player.heading)
    const ch = Math.cos(player.heading)
    this.cameraPos.set(player.pos.x - sh * 9, player.pos.y + 4.2, player.pos.z - ch * 9)
    this.cameraLook.set(player.pos.x, player.pos.y + 1.5, player.pos.z)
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
        laps: lapCount,
        minimap: track.minimapPoints(120),
        racers: this.vehicles.map((v) => ({
          name: v.name,
          color: '#' + v.def.color.toString(16).padStart(6, '0'),
          isPlayer: v.isPlayer,
        })),
      },
    })
  }

  pause() {
    this.paused = true
    this.audio.engineOff()
  }

  resume() {
    this.paused = false
    this.clock.getDelta()
  }

  useItem() {
    if (this.mode !== 'race' || !this.race || this.race.phase !== 'racing' || !this.player) return
    const car = this.player
    if (!car.item || car.finished) return
    const item = car.item
    car.item = null
    const forward = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading))

    if (item === 'turbo') {
      car.boost = 2.6
      this.audio.boost()
      this.onEvent({ type: 'useItem', item })
    } else if (item === 'shield') {
      car.shieldTimer = 8
      this.audio.tone(520, 0.3, 'sine', 0.15, 260)
      this.onEvent({ type: 'useItem', item })
    } else if (item === 'oil') {
      const p = new THREE.Vector3(car.pos.x - forward.x * 3.4, car.pos.y + 0.08, car.pos.z - forward.z * 3.4)
      const mesh = new THREE.Mesh(
        new THREE.CircleGeometry(2.1, 18),
        new THREE.MeshStandardMaterial({ color: 0x1b1b26, roughness: 0.2, metalness: 0.6, transparent: true, opacity: 0.92 })
      )
      mesh.rotation.x = -Math.PI / 2
      mesh.position.copy(p)
      this.scene.add(mesh)
      this.slicks.push({ mesh, life: 14, radius: 2.1, owner: car, armed: 0.4 })
      this.audio.tone(160, 0.25, 'sine', 0.12, -60)
      this.onEvent({ type: 'useItem', item })
    } else if (item === 'rocket') {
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
      const startPos = new THREE.Vector3(car.pos.x + forward.x * 2.8, car.pos.y + 0.95, car.pos.z + forward.z * 2.8)
      group.position.copy(startPos)
      group.rotation.y = car.heading
      this.scene.add(group)

      // Pick best rival ahead of the shooter for homing lock
      const N = this.world.track.N
      const myProg = car.lap * N + car.idx
      let target = null
      let bestScore = Infinity
      for (const other of this.vehicles) {
        if (other === car || other.finished || other.fallingOut) continue
        const d = other.pos.distanceTo(car.pos)
        if (d > 170) continue
        const otherProg = other.lap * N + other.idx
        const ahead = otherProg >= myProg
        const dx = other.pos.x - car.pos.x
        const dz = other.pos.z - car.pos.z
        const dot = (dx * forward.x + dz * forward.z) / Math.max(0.01, Math.hypot(dx, dz))
        if (!ahead && dot < 0.2) continue
        const score = d + (ahead ? 0 : 80) + (1 - dot) * 20
        if (score < bestScore) {
          bestScore = score
          target = other
        }
      }

      this.projectiles.push({
        mesh: group,
        pos: startPos.clone(),
        prevPos: startPos.clone(),
        heading: car.heading,
        speed: 74,
        life: 5.5,
        owner: car,
        target,
        trackIdx: car.idx,
      })
      this.audio.boost()
      this.onEvent({ type: 'useItem', item, targetName: target ? target.name : null })
    } else if (item === 'mine') {
      const g = new THREE.Group()
      const mineBody = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 12, 8),
        new THREE.MeshStandardMaterial({ color: 0x23232c, roughness: 0.5, metalness: 0.5, emissive: 0x3a0a0a, emissiveIntensity: 1 })
      )
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.07, 6, 18), new THREE.MeshBasicMaterial({ color: 0xff4d6d }))
      ring.rotation.x = Math.PI / 2
      g.add(mineBody, ring)
      const p = new THREE.Vector3(car.pos.x - forward.x * 3.2, car.pos.y + 0.45, car.pos.z - forward.z * 3.2)
      g.position.copy(p)
      this.scene.add(g)
      this.mines.push({ mesh: g, baseY: p.y, life: 25, radius: 1.9, owner: car, arm: 0.8 })
      this.audio.tone(190, 0.25, 'square', 0.12, -70)
      this.onEvent({ type: 'useItem', item })
    } else if (item === 'shock') {
      for (const other of this.vehicles) {
        if (other === car) continue
        if (other.pos.distanceToSquared(car.pos) < 18 * 18) {
          const res = other.applyHit(1)
          if (res === 'hit') {
            this.explode(other.pos)
            this.audio.hit()
            if (other.isPlayer) this.shake = Math.max(this.shake, 0.45)
          }
        }
      }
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
      ring.position.set(car.pos.x, car.pos.y + 0.25, car.pos.z)
      this.scene.add(ring)
      this.waves.push({ mesh: ring, life: 0.7, max: 0.7, radius: 17 })
      this.audio.boost()
      this.onEvent({ type: 'useItem', item })
    }
  }

  getInput() {
    const k = this.keys
    let throttle = k.KeyW || k.ArrowUp ? 1 : 0
    let brake = k.KeyS || k.ArrowDown ? 1 : 0
    // Positive steer increases heading, which is screen-left in the chase view.
    let steer = (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0)
    let drift = !!(k.ShiftLeft || k.ShiftRight || k.KeyX)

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
      return null
    }
    const ax = gp.axes[0] || 0
    // A right push on the stick must steer right, which is negative heading.
    const steer = Math.abs(ax) > 0.14 ? -ax : 0
    const throttle = Math.max(gp.buttons[7]?.value || 0, gp.buttons[0]?.pressed ? 1 : 0)
    const brake = Math.max(gp.buttons[6]?.value || 0, gp.buttons[1]?.pressed ? 1 : 0)
    const drift = !!(gp.buttons[5]?.pressed || gp.buttons[4]?.pressed)
    const item = !!gp.buttons[2]?.pressed
    if (item && !this.padItemHeld) this.useItem()
    this.padItemHeld = item
    return { throttle, brake, steer, drift }
  }

  aiInput(car) {
    const track = this.world.track
    const N = track.N
    const laneTarget = clamp(car.aiLane + Math.sin(this.raceTime * 0.6 + car.bobSeed) * 2, -track.halfWidth + 2.2, track.halfWidth - 2.2)
    const look = Math.round(14 + Math.abs(car.speed) * 1.5)
    const target = track.samplePos(car.idx + look, laneTarget, this._tmp2)
    const desired = Math.atan2(target.x - car.pos.x, target.z - car.pos.z)
    const diff = wrapAngle(desired - car.heading)
    const steer = clamp(diff * 2.6, -1, 1)

    const curve = Math.max(track.curvatureAt(car.idx + 8), track.curvatureAt(car.idx + 34) * 0.9)
    const playerProgress = this.player.lap * N + this.player.idx
    const carProgress = car.lap * N + car.idx
    const gap = carProgress - playerProgress
    const rubber = 1 + clamp(-gap / (N * 0.9), -0.07, 0.1)
    let targetSpeed = car.stats.maxSpeed * car.aiSkill * rubber * (1 - curve * 0.68)
    if (this.race.phase === 'countdown') targetSpeed = 0
    else targetSpeed = Math.max(8, targetSpeed)

    const throttle = car.speed < targetSpeed ? 1 : 0.1
    const brake = car.speed > targetSpeed * 1.12 ? 0.75 : 0
    return { throttle, brake, steer, drift: curve > 0.5 && car.speed > 14 }
  }

  loop() {
    this.raf = requestAnimationFrame(this.loop)

    // Frame-rate cap. We skip display frames, never game time.
    const now = performance.now()
    if (this.rafLast) {
      const gap = now - this.rafLast
      if (gap > 1 && gap < 100) this.rafDelta = this.rafDelta * 0.9 + gap * 0.1
    }
    this.rafLast = now
    const cap = this.settings.fpsCap
    if (cap) {
      const target = 1000 / cap
      const step = Math.max(1, Math.min(8, Math.round(target / Math.max(4, this.rafDelta))))
      if (this.skipCounter > 0) {
        this.skipCounter--
        return
      }
      this.skipCounter = step - 1
    }
    this.lastFrameAt = now

    const dt = Math.min(0.05, Math.max(0, this.clock.getDelta()))
    const time = this.clock.elapsedTime
    if (!this.paused) {
      if (this.mode === 'attract') this.updateAttract(dt, time)
      else if (this.mode === 'race') this.updateRace(dt, time)
    }
    if (this.world) {
      const atmos = this.world.atmosphere
      atmos?.update(dt, this.world.focus)
      this.world.track.update(dt, time, atmos?.sunDir)
      this.world.track.nature?.update(dt, time, atmos?.windValue ?? 1)
      if (this.smoke) this.smoke.update(dt)
      if (this.sparks) this.sparks.update(dt)
    }
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  updateAttract(dt, time) {
    const car = this.attractCar
    if (!car) return
    this.attractAngle += dt * 0.14
    const base = car.pos
    car.mesh.position.y = base.y + 0.05 + Math.sin(time * 1.4) * 0.04
    car.mesh.rotation.y += dt * 0.42
    car.parts.steerGroups.forEach((g) => (g.rotation.y = Math.sin(time * 0.9) * 0.18))
    car.parts.wheels.forEach((w) => (w.rotation.x += dt * 0.6))

    const radius = 8.4
    const a = this.attractAngle
    const targetY = base.y + 2.5
    this.camera.position.set(base.x + Math.cos(a) * radius, targetY, base.z + Math.sin(a) * radius)
    this.camera.lookAt(base.x, base.y + 0.78, base.z)

    if (this.world.focus) this.world.focus.copy(base)
  }

  updateRace(dt, time) {
    const race = this.race
    if (!race) return
    const track = this.world.track
    const player = this.player
    const N = track.N

    if (race.phase === 'countdown') {
      race.timer -= dt
      const count = Math.ceil(race.timer)
      if (count < race.lastCount) {
        race.lastCount = count
        if (count > 0) this.audio.countdownBeep(false)
      }
      if (race.timer <= 0) {
        race.phase = 'racing'
        race.timer = 0
        this.audio.countdownBeep(true)
        this.onEvent({ type: 'go' })
      }
    }
    if (race.phase === 'racing') this.raceTime += dt

    const racing = race.phase === 'racing'
    const playerInput = racing ? this.getInput() : { throttle: 0, brake: 0, steer: 0, drift: false }

    player.update(dt, playerInput)
    if (player.justRespawned) {
      this.audio.warn()
      this.onEvent({ type: 'respawn' })
    }
    if (player.driftJustBoosted) {
      this.audio.boost()
      this.vibrate(25)
    }
    for (const car of this.vehicles) {
      if (car.isPlayer) continue
      car.update(dt, this.aiInput(car))
      if (!car.finished && race.phase !== 'countdown') {
        if (car.speed < 2) car.aiStuck = (car.aiStuck || 0) + dt
        else car.aiStuck = 0
        if (car.aiStuck > 3) {
          car.resetToTrack()
          car.aiStuck = 0
        }
      }
    }

    this.resolveCarCollisions()
    this.updatePickups(dt)
    this.updateProjectiles(dt)
    this.updateSlicks(dt)
    this.updateMines(dt)
    this.updateWaves(dt)
    this.updateHazards(dt)
    this.updateLapTimes()
    this.emitVehicleEffects(dt, time)
    this.updateCamera(dt)

    for (const car of this.vehicles) car.syncVisual(dt, time)

    // Finish detection
    for (const car of this.vehicles) {
      if (car.finished && car.finishTime == null) {
        car.finishTime = this.raceTime
        car.finishPlace = ++race.finishCount
        if (car.isPlayer && !race.resultsSent) this.finishRace()
      }
    }

    if (this.world.focus) this.world.focus.copy(player.pos)

    if (race.phase === 'racing') {
      this.audio.setEngine(clamp(Math.abs(player.speed) / player.stats.maxSpeed, 0, 1), playerInput.throttle)
    }

    this.hudTimer += dt
    if (this.hudTimer > 0.07) {
      this.hudTimer = 0
      const ranked = this.rankedVehicles()
      this.onHud({
        speed: Math.round(Math.abs(player.speed) * 3.6),
        lap: Math.min(player.lap, race.laps),
        laps: race.laps,
        position: ranked.indexOf(player) + 1,
        total: this.vehicles.length,
        item: player.item,
        boost: player.boost > 0 ? clamp(player.boost / 2.6, 0, 1) : 0,
        shield: player.shieldTimer > 0,
        countdown: race.phase === 'countdown' ? Math.max(1, Math.ceil(race.timer)) : 0,
        phase: race.phase,
        raceTime: this.raceTime,
        bestLap: player.bestLap,
        lastLap: player.lastLap,
        racers: this.vehicles.map((v) => ({
          x: v.pos.x,
          z: v.pos.z,
          isPlayer: v.isPlayer,
          color: '#' + v.def.color.toString(16).padStart(6, '0'),
        })),
      })
    }
  }

  rankedVehicles() {
    const N = this.world.track.N
    return [...this.vehicles].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime
      if (a.finished) return -1
      if (b.finished) return 1
      return b.lap * N + b.idx - (a.lap * N + a.idx)
    })
  }

  resolveCarCollisions() {
    const cars = this.vehicles
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i]
        const b = cars[j]
        const dx = b.pos.x - a.pos.x
        const dz = b.pos.z - a.pos.z
        const d2 = dx * dx + dz * dz
        const minD = 3.1
        if (d2 > minD * minD || d2 < 1e-5) continue
        const d = Math.sqrt(d2)
        const nx = dx / d
        const nz = dz / d
        const overlap = minD - d
        a.pos.x -= nx * overlap * 0.5
        a.pos.z -= nz * overlap * 0.5
        b.pos.x += nx * overlap * 0.5
        b.pos.z += nz * overlap * 0.5
        a.speed *= 0.97
        b.speed *= 0.97
        if ((a.isPlayer || b.isPlayer) && overlap > 0.25) {
          this.shake = Math.max(this.shake, 0.12)
          this.vibrate(20)
        }
        if (overlap > 0.5 && this.sparks && Math.random() < 0.5) {
          this.sparks.emit(new THREE.Vector3(a.pos.x + nx * 1.4, a.pos.y + 0.7, a.pos.z + nz * 1.4), {
            life: 0.22,
            size: 0.6,
            color: 0xfff0b0,
            gravity: 2,
            spread: 2,
            drag: 2.5,
          })
        }
      }
    }
  }

  updatePickups(dt) {
    const track = this.world.track
    const player = this.player
    for (const box of track.itemBoxes) {
      if (!box.active) {
        box.respawn -= dt
        if (box.respawn <= 0) {
          box.active = true
          box.mesh.visible = true
        }
        continue
      }
      if (this.race.phase !== 'racing' || player.finished) continue
      const dx = box.mesh.position.x - player.pos.x
      const dz = box.mesh.position.z - player.pos.z
      if (dx * dx + dz * dz < 3.2 * 3.2 && !player.item) {
        box.active = false
        box.respawn = 7
        box.mesh.visible = false
        player.item = ITEM_POOL[Math.floor(Math.random() * ITEM_POOL.length)]
        this.audio.pickup()
        this.onEvent({ type: 'pickup', item: player.item })
      }
    }

    for (const pad of track.boostPads) {
      if (this.race.phase !== 'racing') break
      const p = track.samplePos(pad.idx, pad.lat, this._tmp)
      const d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z)
      if (d < pad.radius && Math.abs(player.speed) > 2 && (player.padCooldown || 0) <= 0) {
        player.boost = Math.max(player.boost, 1.5)
        player.padCooldown = 2
        this.audio.boost()
        for (let i = 0; i < 8; i++) {
          this.sparks.emit(new THREE.Vector3(p.x, p.y + 0.4, p.z), {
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
    }
    if (player.padCooldown > 0) player.padCooldown -= dt
  }

  updateProjectiles(dt) {
    const track = this.world.track
    const disposeProjectile = (p) => {
      this.scene.remove(p.mesh)
      p.mesh.traverse((o) => {
        if (o.geometry) o.geometry.dispose()
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          mats.forEach((m) => m.dispose())
        }
      })
    }

    const segDistSq = (ax, ay, az, bx, by, bz, px, py, pz) => {
      const abx = bx - ax
      const aby = by - ay
      const abz = bz - az
      const abLenSq = abx * abx + aby * aby + abz * abz
      const t = abLenSq > 1e-6 ? clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq, 0, 1) : 0
      const cx = ax + abx * t - px
      const cy = ay + aby * t - py
      const cz = az + abz * t - pz
      return cx * cx + cy * cy + cz * cz
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]
      p.life -= dt
      p.prevPos.copy(p.pos)

      // Steer smoothly toward locked rival or follow the road contour ahead
      let aimPos = null
      if (p.target && !p.target.finished && !p.target.fallingOut) {
        aimPos = this._tmp.set(p.target.pos.x, p.target.pos.y + 0.95, p.target.pos.z)
      } else {
        p.trackIdx = track.nearestIndex(p.pos, p.trackIdx)
        aimPos = track.samplePos(p.trackIdx + 16, 0, this._tmp)
        aimPos.y += 0.95
      }

      const desiredHeading = Math.atan2(aimPos.x - p.pos.x, aimPos.z - p.pos.z)
      const turn = wrapAngle(desiredHeading - p.heading)
      p.heading += clamp(turn, -6.5 * dt, 6.5 * dt)

      const step = p.speed * dt
      p.pos.x += Math.sin(p.heading) * step
      p.pos.z += Math.cos(p.heading) * step
      p.pos.y = lerp(p.pos.y, aimPos.y, clamp(dt * 8, 0, 1))
      p.mesh.position.copy(p.pos)
      p.mesh.lookAt(p.pos.x + Math.sin(p.heading) * 5, aimPos.y, p.pos.z + Math.cos(p.heading) * 5)

      if (Math.random() < 0.85) {
        this.sparks.emit(p.pos, {
          life: 0.34,
          size: 0.78,
          color: 0xffa53d,
          gravity: 0,
          spread: 0.9,
          drag: 4,
        })
      }

      // Swept segment-to-sphere hit check so fast rockets never tunnel through cars
      let hitSomething = false
      const hitRadSq = 3.4 * 3.4
      for (const car of this.vehicles) {
        if (car === p.owner) continue
        const d2 = segDistSq(
          p.prevPos.x, p.prevPos.y, p.prevPos.z,
          p.pos.x, p.pos.y, p.pos.z,
          car.pos.x, car.pos.y + 0.9, car.pos.z
        )
        if (d2 < hitRadSq) {
          const res = car.applyHit(1)
          if (res === 'hit') {
            this.audio.hit()
            this.shake = Math.max(this.shake, 0.35)
            if (car.isPlayer) this.vibrate(50)
            this.explode(car.pos)
            if (p.owner.isPlayer) this.onEvent({ type: 'hit', name: car.name })
          } else {
            this.audio.tone(760, 0.2, 'sine', 0.15, 200)
          }
          hitSomething = true
          break
        }
      }

      if (hitSomething || p.life <= 0) {
        this.explode(p.pos)
        disposeProjectile(p)
        this.projectiles.splice(i, 1)
      }
    }
  }

  explode(pos) {
    for (let i = 0; i < 24; i++) {
      this.sparks.emit(pos, {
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
      this.smoke.emit(pos, {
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

  updateSlicks(dt) {
    for (let i = this.slicks.length - 1; i >= 0; i--) {
      const s = this.slicks[i]
      s.life -= dt
      s.armed -= dt
      if (s.life <= 0) {
        this.scene.remove(s.mesh)
        s.mesh.geometry.dispose()
        s.mesh.material.dispose()
        this.slicks.splice(i, 1)
        continue
      }
      if (s.armed > 0) continue
      for (const car of this.vehicles) {
        if (car === s.owner) continue
        const dx = car.pos.x - s.mesh.position.x
        const dz = car.pos.z - s.mesh.position.z
        if (dx * dx + dz * dz < (s.radius + 1) ** 2 && car.spin <= 0) {
          const res = car.applyHit(0.8)
          if (res === 'hit') {
            this.audio.hit()
            if (car.isPlayer) this.shake = Math.max(this.shake, 0.4)
          }
          s.life = 0
        }
      }
    }
  }

  updateMines(dt) {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i]
      m.life -= dt
      m.arm -= dt
      m.mesh.rotation.y += dt * 1.6
      m.mesh.position.y = m.baseY + Math.sin(m.life * 4) * 0.06

      if (m.life <= 0) {
        this.scene.remove(m.mesh)
        m.mesh.traverse((o) => {
          if (o.geometry) o.geometry.dispose()
          if (o.material) o.material.dispose()
        })
        this.mines.splice(i, 1)
        continue
      }
      if (m.arm > 0) continue

      for (const car of this.vehicles) {
        if (car === m.owner || car.spin > 0) continue
        const dx = car.pos.x - m.mesh.position.x
        const dz = car.pos.z - m.mesh.position.z
        if (dx * dx + dz * dz < (m.radius + 1.1) ** 2) {
          const res = car.applyHit(1)
          if (res === 'hit') {
            this.explode(car.pos)
            this.audio.hit()
            if (car.isPlayer) {
              this.shake = Math.max(this.shake, 0.4)
              this.vibrate(45)
            }
          }
          this.scene.remove(m.mesh)
          this.mines.splice(i, 1)
          break
        }
      }
    }
  }

  updateWaves(dt) {
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]
      w.life -= dt
      const t = 1 - Math.max(0, w.life / w.max)
      w.mesh.scale.setScalar(1 + t * w.radius)
      w.mesh.material.opacity = 0.85 * (1 - t)
      if (w.life <= 0) {
        this.scene.remove(w.mesh)
        w.mesh.geometry.dispose()
        w.mesh.material.dispose()
        this.waves.splice(i, 1)
      }
    }
  }

  updateHazards(dt) {
    const track = this.world.track
    for (const h of track.hazards) {
      for (const car of this.vehicles) {
        if (car.spin > 0) continue
        const dx = car.pos.x - h.mesh.position.x
        const dz = car.pos.z - h.mesh.position.z
        if (dx * dx + dz * dz < (h.radius + 1.1) ** 2) {
          const res = car.applyHit(1)
          if (res === 'hit') {
            this.explode(car.pos)
            this.audio.hit()
            if (car.isPlayer) {
              this.shake = Math.max(this.shake, 0.4)
              this.vibrate(45)
            }
          }
        }
      }
    }
  }

  updateLapTimes() {
    for (const car of this.vehicles) {
      if (car.justCrossed > 0) {
        const lapTime = this.raceTime - car.lapStart
        if (lapTime > 4) {
          car.lastLap = lapTime
          car.bestLap = car.bestLap == null ? lapTime : Math.min(car.bestLap, lapTime)
        }
        car.lapStart = this.raceTime
        if (car.isPlayer && this.race.phase === 'racing') {
          this.audio.lap()
          this.onEvent({ type: 'lap', lap: Math.min(car.lap, this.race.laps), laps: this.race.laps, lastLap: car.lastLap })
        }
      }
    }
  }

  emitVehicleEffects(dt, time) {
    for (const car of this.vehicles) {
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
          this.smoke.emit(p, {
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
      if (car.isPlayer && (car.drifting || dust) && speed > 8) {
        this.skidAcc = (this.skidAcc || 0) + dt
        if (this.skidAcc > 0.17) {
          this.skidAcc = 0
          this.audio.skid?.(clamp(speed / 26, 0.35, 1))
        }
      }
      if (car.drifting && car.driftCharge > 0.35) {
        car.mesh.updateMatrixWorld()
        const sparkCol = car.driftCharge >= 1.45 ? 0xff7b29 : 0x3ad8ff
        for (const side of [-1, 1]) {
          const p = new THREE.Vector3(side * 0.92, 0.2, -1.35)
          car.mesh.localToWorld(p)
          this.sparks.emit(p, {
            vx: (Math.random() - 0.5) * 2.5,
            vy: 0.8 + Math.random() * 1.6,
            vz: (Math.random() - 0.5) * 2.5,
            life: 0.22,
            size: 0.65,
            color: sparkCol,
            gravity: 2.5,
            spread: 0.8,
            drag: 2.5,
          })
        }
      }
      if (car.boost > 0) {
        car.mesh.updateMatrixWorld()
        const ex = car.parts.exhaust || { x: 0.5, y: 0.45, z: -2.2 }
        for (const side of [-1, 1]) {
          const p = new THREE.Vector3(side * ex.x, ex.y, ex.z - 0.1)
          car.mesh.localToWorld(p)
          this.sparks.emit(p, {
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
    if (!car) return
    const race = this.race
    const sh = Math.sin(car.heading)
    const ch = Math.cos(car.heading)

    if (race.phase === 'finished') {
      const a = this.attractAngle + dt * 0.35
      this.attractAngle = a
      const target = this.cameraPos.set(car.pos.x + Math.cos(a) * 11, car.pos.y + 5, car.pos.z + Math.sin(a) * 11)
      this.camera.position.lerp(target, 1 - Math.exp(-dt * 2))
      this.camera.lookAt(car.pos.x, car.pos.y + 1, car.pos.z)
      return
    }

    const camS = clamp(this.settings.cameraSensitivity, 0.4, 2)
    const tilt = this.settings.invertCamera ? -1 : 1
    const dist = 11.2 + clamp(Math.abs(car.speed) * 0.06, 0, 2.6)
    const desired = new THREE.Vector3(
      car.pos.x - sh * dist + Math.cos(car.heading) * car.slip * 0.1,
      car.pos.y + 4.9 + tilt * 0.6,
      car.pos.z - ch * dist - Math.sin(car.heading) * car.slip * 0.1
    )
    this.cameraPos.lerp(desired, 1 - Math.exp(-dt * 6 * camS))
    this.camera.position.copy(this.cameraPos)

    if (this.shake > 0.001 && this.settings.motionFx) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake
      this.camera.position.y += (Math.random() - 0.5) * this.shake
      this.shake *= Math.max(0, 1 - dt * 5)
    }

    const look = new THREE.Vector3(car.pos.x + sh * 9, car.pos.y + 1.9 - tilt * 0.5, car.pos.z + ch * 9)
    this.cameraLook.lerp(look, 1 - Math.exp(-dt * 9 * camS))
    this.camera.lookAt(this.cameraLook)
    this.camera.fov = lerp(this.camera.fov, car.boost > 0 ? 72 : 62, 1 - Math.exp(-dt * 4))
    this.camera.updateProjectionMatrix()
  }

  finishRace() {
    const race = this.race
    if (!race || race.resultsSent) return
    race.resultsSent = true
    race.phase = 'finished'
    this.attractAngle = 0
    const ranked = this.rankedVehicles()
    const results = {
      trackId: this.world.track.def.id,
      trackName: this.world.track.def.name,
      laps: race.laps,
      difficulty: race.difficulty,
      position: ranked.indexOf(this.player) + 1,
      total: this.vehicles.length,
      time: this.player.finishTime,
      bestLap: this.player.bestLap,
      racers: ranked.map((v, i) => ({
        position: i + 1,
        name: v.name,
        color: '#' + v.def.color.toString(16).padStart(6, '0'),
        isPlayer: v.isPlayer,
        time: v.finishTime,
        bestLap: v.bestLap,
      })),
    }
    this.audio.engineOff()
    this.audio.stopAmbience()
    this.audio.fanfare()
    this.onEvent({ type: 'finish', results })
  }

  stopRace() {
    this.audio.engineOff()
    this.audio.stopAmbience()
    this.race = null
    this.mode = 'idle'
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('pointerup', this.onPointerUp)
    this.disposeWorld()
    this.audio.stopAmbience()
    this.audio.stopMusic()
    this.renderer.dispose()
  }
}
