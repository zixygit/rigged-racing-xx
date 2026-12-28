import * as THREE from 'three'
import { clamp, mulberry32 } from './math.js'

/**
 * Sun, sky FBM clouds, fog, stars, storm lightning, rain streaks, and road splashes.
 * Time of day can follow a slow cycle or stay fixed.
 */

const C = {
  duskTop: new THREE.Color(0x282b62),
  duskBottom: new THREE.Color(0xff9452),
  nightTop: new THREE.Color(0x040814),
  nightBottom: new THREE.Color(0x0e1830),
  nightSun: new THREE.Color(0xa8c4ff),
  duskSun: new THREE.Color(0xff8440),
  rainFog: new THREE.Color(0x63707c),
  rainSky: new THREE.Color(0x4f5d69),
  stormSky: new THREE.Color(0x2b3642),
  cloudLitDay: new THREE.Color(0xffffff),
  cloudShadowDay: new THREE.Color(0x6386b3),
  cloudLitDusk: new THREE.Color(0xffbc88),
  cloudShadowDusk: new THREE.Color(0x52416a),
  cloudLitNight: new THREE.Color(0x2f4162),
  cloudShadowNight: new THREE.Color(0x0d1528),
  cloudRain: new THREE.Color(0x5a6875),
}

export class Atmosphere {
  constructor({ scene, theme, sun, hemi, amb, sky, quality }) {
    this.scene = scene
    this.theme = theme
    this.sun = sun
    this.hemi = hemi
    this.amb = amb
    this.sky = sky
    this.q = quality || { particles: 1 }
    this.dayLength = 420
    this.tod = 10.5
    this.clock = 0
    this.cloudTime = 0
    this.mode = 'auto'
    this.weather = 'clear'
    this.windStrength = 1
    this.windValue = 1
    this.rainAmount = 0
    this.stormAmount = 0
    this.flashLevel = 0
    this.flashTimer = 4.5
    this.focus = new THREE.Vector3()
    this.sunDir = new THREE.Vector3(0.4, 0.8, 0.5).normalize()
    this.lightDir = this.sunDir.clone()
    this.dayFactor = 1
    this.nightFactor = 0
    this.duskFactor = 0
    this._top = new THREE.Color()
    this._bottom = new THREE.Color()
    this._fog = new THREE.Color()
    this._sunColor = new THREE.Color()
    this._cloudLit = new THREE.Color()
    this._cloudShadow = new THREE.Color()
    this._rainRng = mulberry32(8123)

    this.buildStars()
    this.buildRain()
    this.buildRainSplashes()
  }

  buildStars() {
    const count = 1800
    const rng = mulberry32(4711)
    const pos = new Float32Array(count * 3)
    const size = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const u = rng() * Math.PI * 2
      const v = Math.acos(0.12 + rng() * 0.88)
      const r = 1500
      pos[i * 3] = Math.sin(v) * Math.cos(u) * r
      pos[i * 3 + 1] = Math.cos(v) * r
      pos[i * 3 + 2] = Math.sin(v) * Math.sin(u) * r
      size[i] = 1.2 + rng() * 2.8
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('psize', new THREE.BufferAttribute(size, 1))
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float psize;
        uniform float uTime;
        varying float vTwinkle;
        void main() {
          vTwinkle = 0.65 + 0.35 * sin(uTime * 1.8 + position.x * 0.013 + position.z * 0.017);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.05, d) * uOpacity * vTwinkle;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a);
        }
      `,
    })
    this.stars = new THREE.Points(geo, mat)
    this.stars.frustumCulled = false
    this.scene.add(this.stars)
  }

  buildRain() {
    this.rainMax = Math.round(3200 * clamp(this.q.particles ?? 1, 0.35, 1.4))
    const count = this.rainMax
    const positions = new Float32Array(count * 6)
    const rng = this._rainRng
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * 180
      const y = rng() * 70 - 10
      const z = (rng() - 0.5) * 180
      positions[i * 6] = x
      positions[i * 6 + 1] = y
      positions[i * 6 + 2] = z
      positions[i * 6 + 3] = x + 0.14
      positions[i * 6 + 4] = y - 1.25
      positions[i * 6 + 5] = z + 0.04
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.LineBasicMaterial({
      color: 0xc2dced,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    this.rain = new THREE.LineSegments(geo, mat)
    this.rain.frustumCulled = false
    this.rain.visible = false
    this.scene.add(this.rain)
    this.rainPositions = positions
  }

  buildRainSplashes() {
    const count = Math.round(120 * clamp(this.q.particles ?? 1, 0.35, 1.2))
    const geo = new THREE.RingGeometry(0.18, 0.28, 12)
    geo.rotateX(-Math.PI / 2)
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd9f0ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.InstancedMesh(geo, mat, count)
    mesh.frustumCulled = false
    mesh.visible = false
    this.splashes = mesh
    this.splashMat = mat
    this.splashData = []
    this._splashDummy = new THREE.Object3D()
    const rng = mulberry32(9917)
    for (let i = 0; i < count; i++) {
      this.splashData.push({
        x: (rng() - 0.5) * 60,
        z: (rng() - 0.5) * 60,
        phase: rng(),
        rate: 1.5 + rng() * 1.4,
      })
    }
    this.scene.add(mesh)
  }

  setMode(mode, weather) {
    if (mode) {
      this.mode = mode
      if (mode === 'day') this.tod = 11.5
      else if (mode === 'sunset') this.tod = 18.2
      else if (mode === 'night') this.tod = 22.8
      else if (mode === 'dawn') this.tod = 6.3
    }
    if (weather) this.weather = weather
  }

  /** Immediately snap rain & storm amounts to match the configured weather on frame 1. */
  snap() {
    const rainy = this.weather === 'rain' || this.weather === 'storm'
    this.rainAmount = rainy ? 1 : 0
    this.stormAmount = this.weather === 'storm' ? 1 : 0
    this.flashLevel = 0
  }

  applyQuality(q) {
    this.q = q
  }

  update(dt, focus, opts = {}) {
    const allowFlash = opts.allowFlash !== false
    if (focus) this.focus.copy(focus)
    this.clock += dt
    if (this.mode === 'auto') this.tod = (this.tod + (dt / this.dayLength) * 24) % 24

    const t = this.tod
    const el = Math.sin(((t - 6) / 12) * Math.PI)
    const az = ((t - 6) / 12) * Math.PI + 0.35
    const elevation = el * 1.15
    const dir = this.sunDir
    dir.set(Math.cos(az) * Math.cos(elevation), Math.sin(elevation), Math.sin(az) * Math.cos(elevation) * 0.9 + 0.22)
    dir.normalize()

    const dayF = clamp((el + 0.06) / 0.4, 0, 1)
    const nightF = clamp(-el * 3.2, 0, 1)
    const duskF = Math.pow(1 - clamp(Math.abs(el) / 0.34, 0, 1), 1.5)
    this.dayFactor = dayF
    this.nightFactor = nightF
    this.duskFactor = duskF

    const rainy = this.weather === 'rain' || this.weather === 'storm'
    const stormy = this.weather === 'storm'
    this.rainAmount += ((rainy ? 1 : 0) - this.rainAmount) * Math.min(1, dt * 1.2)
    this.stormAmount += ((stormy ? 1 : 0) - this.stormAmount) * Math.min(1, dt * 1.0)
    const rainF = this.rainAmount
    const stormF = this.stormAmount

    // Subtle visual-only lightning flashes in storms (disabled under reduced motion).
    if (stormF > 0.4 && allowFlash) {
      this.flashTimer -= dt
      if (this.flashTimer <= 0) {
        this.flashLevel = 1.0
        this.flashTimer = 3.5 + this._rainRng() * 5.5
      }
    }
    this.flashLevel = Math.max(0, this.flashLevel - dt * 3.8)
    const flash = allowFlash ? this.flashLevel * this.flashLevel : 0

    // Wind drives cloud drift & rain slant smoothly (never wraps/teleports).
    this.windValue =
      clamp(this.windStrength, 0, 2) *
      (0.75 + 0.25 * Math.sin(this.clock * 0.32)) *
      (stormy ? 1.85 : 1 + rainF * 0.65)
    this.cloudTime += dt * (0.45 + this.windValue * 0.85)

    // Sky gradient & procedural clouds.
    const theme = this.theme
    this._top.setHex(theme.skyTop).lerp(C.duskTop, duskF * 0.85).lerp(C.nightTop, nightF * 0.95)
    this._bottom.setHex(theme.skyBottom).lerp(C.duskBottom, duskF * 0.9).lerp(C.nightBottom, nightF * 0.95)
    this._top.lerp(C.rainSky, rainF * 0.68).lerp(C.stormSky, stormF * 0.42)
    this._bottom.lerp(C.rainSky, rainF * 0.46).lerp(C.stormSky, stormF * 0.35)

    this._cloudLit
      .copy(C.cloudLitDay)
      .lerp(C.cloudLitDusk, duskF * 0.88)
      .lerp(C.cloudLitNight, nightF * 0.92)
      .lerp(C.cloudRain, rainF * 0.72)
    this._cloudShadow
      .copy(C.cloudShadowDay)
      .lerp(C.cloudShadowDusk, duskF * 0.85)
      .lerp(C.cloudShadowNight, nightF * 0.94)
      .lerp(C.stormSky, rainF * 0.55 + stormF * 0.3)

    // Sun / moon colour.
    this._sunColor
      .setHex(theme.sun)
      .lerp(C.duskSun, duskF * 0.9)
      .lerp(C.nightSun, nightF * 0.9)

    // Fog with aerial perspective matching the horizon.
    const fog = this.scene.fog
    if (fog) {
      this._fog.setHex(theme.fog).lerp(C.duskBottom, duskF * 0.52).lerp(C.nightBottom, nightF * 0.95)
      this._fog.lerp(C.rainFog, rainF * 0.58).lerp(C.stormSky, stormF * 0.32)
      this._fog.lerp(this._bottom, 0.44 - nightF * 0.25)
      fog.color.copy(this._fog)
      const vis = 1 - nightF * 0.32 - rainF * 0.38 - stormF * 0.14
      fog.near = theme.fogNear * 1.55 * clamp(vis, 0.36, 1)
      fog.far = theme.fogFar * 2.25 * clamp(vis, 0.36, 1)
    }

    const uniforms = this.sky?.material?.uniforms
    if (uniforms) {
      uniforms.topColor.value.copy(this._top)
      uniforms.bottomColor.value.copy(this._bottom)
      if (uniforms.fogColor && fog) uniforms.fogColor.value.copy(fog.color)
      uniforms.sunDir.value.copy(dir)
      uniforms.sunColor.value.copy(this._sunColor)
      uniforms.sunPower.value = (theme.prop === 'dead' ? 0.58 : 1) * (0.35 + 0.65 * dayF) * (1 - rainF * 0.68)
      uniforms.starOpacity.value = nightF * (1 - rainF * 0.9)
      uniforms.moonDir.value.set(-dir.x, Math.max(0.24, Math.abs(dir.y) * 0.85), -dir.z).normalize()
      if (uniforms.uCloudTime) uniforms.uCloudTime.value = this.cloudTime
      if (uniforms.uCloudCover) {
        const baseCover = theme.prop === 'dead' ? 0.56 : theme.prop === 'palm' ? 0.40 : 0.44
        uniforms.uCloudCover.value = clamp(baseCover + rainF * 0.32 + stormF * 0.16, 0.22, 0.92)
      }
      if (uniforms.uCloudLit) uniforms.uCloudLit.value.copy(this._cloudLit)
      if (uniforms.uCloudShadow) uniforms.uCloudShadow.value.copy(this._cloudShadow)
      if (uniforms.uFlash) uniforms.uFlash.value = flash
      uniforms.uTime.value = this.clock
    }

    if (this.sky) this.sky.position.copy(this.focus)

    // Lights — follow actual sun/moon direction around the camera focus.
    const sunPower = nightF > 0.5 ? 0.3 : theme.sunIntensity * (0.18 + 0.82 * dayF) * 1.32
    this.sun.color.copy(this._sunColor)
    this.sun.intensity = sunPower * (1 - rainF * 0.52) + flash * 2.2
    const lightDir = this.lightDir
    if (nightF > dayF) {
      lightDir.set(-dir.x, Math.max(0.38, Math.abs(dir.y) * 0.72), -dir.z).normalize()
    } else {
      lightDir.copy(dir)
      if (lightDir.y < 0.22) lightDir.y = 0.22
      lightDir.normalize()
    }
    if (this.focus) {
      this.sun.target.position.copy(this.focus)
      this.sun.position.copy(this.focus).addScaledVector(lightDir, 150)
      this.sun.target.updateMatrixWorld()
    }

    this.hemi.color.copy(this._bottom)
    this.hemi.groundColor.setHex(theme.ground).multiplyScalar(0.35 + 0.65 * dayF)
    this.hemi.intensity = theme.ambientIntensity * (0.2 + 0.5 * dayF) * (1 - rainF * 0.22) + 0.08 + flash * 0.9
    this.amb.color.setHex(theme.ambient).lerp(C.nightBottom, nightF * 0.75)
    this.amb.intensity = 0.16 * (0.3 + 0.7 * dayF) + 0.04

    // Stars (centered on focus so sky never separates).
    if (this.stars) {
      this.stars.material.uniforms.uOpacity.value = nightF * (1 - rainF * 0.95)
      this.stars.material.uniforms.uTime.value = this.clock
      this.stars.position.copy(this.focus)
      this.stars.rotation.y = (t / 24) * Math.PI * 0.7
    }

    // Wind-slanted rain streaks.
    if (this.rain) {
      const visible = rainF > 0.02
      this.rain.visible = visible
      this.rain.material.opacity = (0.42 + stormF * 0.22) * rainF
      if (visible) {
        this.rain.position.copy(this.focus)
        const arr = this.rainPositions
        const speed = 28 + stormF * 10
        const windDx = this.windValue * 5.2
        const streakX = windDx * 0.045
        const streakZ = 0.04
        const rng = this._rainRng
        for (let i = 0; i < this.rainMax; i++) {
          const o = i * 6
          arr[o + 1] -= speed * dt
          arr[o] += windDx * dt
          arr[o + 3] = arr[o] + streakX
          arr[o + 4] = arr[o + 1] - (1.2 + stormF * 0.55)
          arr[o + 5] = arr[o + 2] + streakZ
          if (arr[o + 1] < -12) {
            arr[o + 1] = 56 + rng() * 14
            arr[o + 4] = arr[o + 1] - (1.2 + stormF * 0.55)
            arr[o] = (rng() - 0.5) * 180
            arr[o + 3] = arr[o] + streakX
            arr[o + 2] = (rng() - 0.5) * 180
            arr[o + 5] = arr[o + 2] + streakZ
          }
        }
        this.rain.geometry.attributes.position.needsUpdate = true
      }
    }

    // Road/ground rain splash ripples near the player.
    if (this.splashes) {
      const show = rainF > 0.15
      this.splashes.visible = show
      if (show) {
        this.splashMat.opacity = 0.36 * rainF
        const d = this._splashDummy
        const baseY = this.focus.y + 0.09
        for (let i = 0; i < this.splashData.length; i++) {
          const sp = this.splashData[i]
          sp.phase = (sp.phase + dt * sp.rate) % 1
          const sc = 0.25 + sp.phase * 1.4
          d.position.set(this.focus.x + sp.x, baseY, this.focus.z + sp.z)
          d.scale.set(sc, 1, sc)
          d.updateMatrix()
          this.splashes.setMatrixAt(i, d.matrix)
        }
        this.splashes.instanceMatrix.needsUpdate = true
      }
    }
  }
}
