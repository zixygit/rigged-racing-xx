import * as THREE from 'three'
import { clamp, mulberry32 } from './utils.js'

/**
 * Sun, sky, fog, clouds, stars, moon and rain for one track.
 * Time of day can follow a slow cycle or stay fixed.
 */

const C = {
  duskTop: new THREE.Color(0x2b2f63),
  duskBottom: new THREE.Color(0xff9d5c),
  nightTop: new THREE.Color(0x040814),
  nightBottom: new THREE.Color(0x0f1830),
  nightSun: new THREE.Color(0xa8c0ff),
  duskSun: new THREE.Color(0xff8a4a),
  rainFog: new THREE.Color(0x6a7681),
  rainSky: new THREE.Color(0x5c6a75),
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
    this.mode = 'auto'
    this.weather = 'clear'
    this.windStrength = 1
    this.windValue = 1
    this.rainAmount = 0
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
    this._cloudColor = new THREE.Color()

    this.buildStars()
    this.buildMoon()
    this.buildClouds()
    this.buildRain()
  }

  buildStars() {
    const count = 1400
    const rng = mulberry32(4711)
    const pos = new Float32Array(count * 3)
    const size = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const u = rng() * Math.PI * 2
      const v = Math.acos(0.15 + rng() * 0.85)
      const r = 1500
      pos[i * 3] = Math.sin(v) * Math.cos(u) * r
      pos[i * 3 + 1] = Math.cos(v) * r
      pos[i * 3 + 2] = Math.sin(v) * Math.sin(u) * r
      size[i] = 1.2 + rng() * 2.6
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
          vTwinkle = 0.65 + 0.35 * sin(uTime * 2.0 + position.x * 0.01 + position.z * 0.013);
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
          gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), a);
        }
      `,
    })
    this.stars = new THREE.Points(geo, mat)
    this.stars.frustumCulled = false
    this.scene.add(this.stars)
  }

  buildMoon() {
    const geo = new THREE.SphereGeometry(22, 24, 16)
    const mat = new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0, depthWrite: false })
    this.moon = new THREE.Mesh(geo, mat)
    this.moon.visible = false
    this.scene.add(this.moon)
  }

  buildClouds() {
    const theme = this.theme
    const rng = mulberry32(3131 + String(theme.prop).length * 71)
    const puffs = []
    const clusters = Math.round(20 * clamp(this.q.particles ?? 1, 0.5, 1.4))
    for (let c = 0; c < clusters; c++) {
      const ang = rng() * Math.PI * 2
      const dist = 320 + rng() * 620
      const cx = Math.cos(ang) * dist
      const cz = Math.sin(ang) * dist
      const cy = 130 + rng() * 90
      const n = 7 + Math.floor(rng() * 6)
      for (let i = 0; i < n; i++) {
        puffs.push({
          x: cx + (rng() - 0.5) * 110,
          y: cy + (rng() - 0.5) * 22,
          z: cz + (rng() - 0.5) * 90,
          s: 10 + rng() * 18,
        })
      }
    }
    const geo = new THREE.IcosahedronGeometry(1, 1)
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
    const mesh = new THREE.InstancedMesh(geo, mat, puffs.length)
    const dummy = new THREE.Object3D()
    puffs.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(p.x * 0.01, p.z * 0.01, 0)
      dummy.scale.set(p.s, p.s * 0.5, p.s * 0.8)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.frustumCulled = false
    this.cloudMesh = mesh
    this.cloudMat = mat
    this.scene.add(mesh)
  }

  buildRain() {
    this.rainMax = Math.round(3200 * clamp(this.q.particles ?? 1, 0.35, 1.4))
    const count = this.rainMax
    const positions = new Float32Array(count * 6)
    this.rainSeed = new Float32Array(count * 3)
    const rng = mulberry32(8123)
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * 180
      const y = rng() * 70 - 10
      const z = (rng() - 0.5) * 180
      this.rainSeed[i * 3] = x
      this.rainSeed[i * 3 + 1] = y
      this.rainSeed[i * 3 + 2] = z
      positions[i * 6] = x
      positions[i * 6 + 1] = y
      positions[i * 6 + 2] = z
      positions[i * 6 + 3] = x + 0.12
      positions[i * 6 + 4] = y - 1.1
      positions[i * 6 + 5] = z
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.LineBasicMaterial({
      color: 0xbdd6ea,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    this.rain = new THREE.LineSegments(geo, mat)
    this.rain.frustumCulled = false
    this.rain.visible = false
    this.scene.add(this.rain)
    this.rainPositions = positions
    this.rainOffset = 0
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

  applyQuality(q) {
    this.q = q
    if (this.cloudMesh) this.cloudMesh.visible = (q.particles ?? 1) > 0.5
  }

  update(dt, focus) {
    if (focus) this.focus.copy(focus)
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
    this.rainAmount += ((rainy ? 1 : 0) - this.rainAmount) * Math.min(1, dt * 0.8)
    const rainF = this.rainAmount

    // Sky gradient.
    const theme = this.theme
    this._top.setHex(theme.skyTop).lerp(C.duskTop, duskF * 0.85).lerp(C.nightTop, nightF * 0.95)
    this._bottom.setHex(theme.skyBottom).lerp(C.duskBottom, duskF * 0.9).lerp(C.nightBottom, nightF * 0.95)
    this._top.lerp(C.rainSky, rainF * 0.72)
    this._bottom.lerp(C.rainSky, rainF * 0.5)

    // Sun / moon colour.
    this._sunColor
      .setHex(theme.sun)
      .lerp(C.duskSun, duskF * 0.9)
      .lerp(C.nightSun, nightF * 0.9)

    const uniforms = this.sky?.material?.uniforms
    if (uniforms) {
      uniforms.topColor.value.copy(this._top)
      uniforms.bottomColor.value.copy(this._bottom)
      uniforms.sunDir.value.copy(dir)
      uniforms.sunColor.value.copy(this._sunColor)
      uniforms.sunPower.value = (theme.prop === 'dead' ? 0.55 : 1) * (0.35 + 0.65 * dayF) * (1 - rainF * 0.7)
      uniforms.starOpacity.value = nightF * (1 - rainF)
      uniforms.moonDir.value.copy(dir).multiplyScalar(-1)
      uniforms.uTime.value = t
    }

    // Lights.
    const sunPower = nightF > 0.5 ? 0.24 : theme.sunIntensity * (0.16 + 0.84 * dayF) * 1.35
    this.sun.color.copy(this._sunColor)
    this.sun.intensity = sunPower * (1 - rainF * 0.55)
    const lightDir = this.lightDir
    if (nightF > dayF) {
      lightDir.set(-dir.x, Math.max(0.35, Math.abs(dir.y) * 0.6), -dir.z).normalize()
    } else {
      lightDir.copy(dir)
      if (lightDir.y < 0.15) lightDir.y = 0.15
      lightDir.normalize()
    }
    if (this.focus) {
      this.sun.target.position.copy(this.focus)
      this.sun.position.copy(this.focus).addScaledVector(lightDir, 170)
      this.sun.target.updateMatrixWorld()
    }

    this.hemi.color.copy(this._bottom)
    this.hemi.groundColor.setHex(theme.ground).multiplyScalar(0.35 + 0.65 * dayF)
    this.hemi.intensity = theme.ambientIntensity * (0.18 + 0.52 * dayF) * (1 - rainF * 0.25) + 0.06
    this.amb.color.setHex(theme.ambient).lerp(C.nightBottom, nightF * 0.75)
    this.amb.intensity = 0.16 * (0.3 + 0.7 * dayF) + 0.04

    // Fog.
    const fog = this.scene.fog
    if (fog) {
      this._fog.setHex(theme.fog).lerp(C.duskBottom, duskF * 0.55).lerp(C.nightBottom, nightF * 0.95)
      this._fog.lerp(C.rainFog, rainF * 0.6)
      // Aerial perspective: distant haze takes some sky colour.
      this._fog.lerp(this._bottom, 0.45 - nightF * 0.25)
      fog.color.copy(this._fog)
      const vis = 1 - nightF * 0.35 - rainF * 0.45
      fog.near = theme.fogNear * 1.7 * clamp(vis, 0.35, 1)
      fog.far = theme.fogFar * 2.4 * clamp(vis, 0.35, 1)
    }

    // Stars and moon.
    if (this.stars) {
      this.stars.material.uniforms.uOpacity.value = nightF * (1 - rainF * 0.9)
      this.stars.material.uniforms.uTime.value = t * 60
      this.stars.position.copy(this.focus)
      this.stars.rotation.y = (t / 24) * Math.PI * 0.7
    }
    if (this.moon) {
      this.moon.position.copy(this.focus).addScaledVector(dir, -1450)
      this.moon.position.y = Math.abs(this.moon.position.y) + 120
      this.moon.visible = nightF > 0.02
      this.moon.material.opacity = clamp(nightF * 0.95, 0, 1)
    }

    // Clouds: tint and drift.
    if (this.cloudMesh) {
      this._cloudColor.setHex(0xffffff).lerp(C.duskBottom, duskF * 0.6).lerp(C.nightBottom, nightF * 0.92)
      this._cloudColor.lerp(C.rainSky, rainF * 0.7)
      this.cloudMat.color.copy(this._cloudColor)
      this.cloudMat.opacity = 0.95
      this.cloudMesh.position.x = ((this.tod / 24) * 300) % 300 + this.focus.x
      this.cloudMesh.position.z = this.focus.z
      this.cloudMesh.position.y = this.focus.y
    }

    // Rain.
    this.windValue =
      clamp(this.windStrength, 0, 2) *
      (0.75 + 0.25 * Math.sin(this.tod * 0.7)) *
      (this.weather === 'storm' ? 1.8 : 1 + rainF * 0.7)
    if (this.rain) {
      const visible = rainF > 0.02
      this.rain.visible = visible
      this.rain.material.opacity = 0.5 * rainF
      if (visible) {
        this.rain.position.copy(this.focus)
        const arr = this.rainPositions
        const speed = 26
        for (let i = 0; i < this.rainMax; i++) {
          const o = i * 6
          arr[o + 1] -= speed * dt
          arr[o + 4] = arr[o + 1] - 1.2
          arr[o] += this.windValue * 5 * dt
          arr[o + 3] = arr[o] + 0.15
          if (arr[o + 1] < -12) {
            arr[o + 1] = 58 + Math.random() * 12
            arr[o + 4] = arr[o + 1] - 1.2
            arr[o] = (Math.random() - 0.5) * 180
            arr[o + 3] = arr[o] + 0.15
            arr[o + 2] = (Math.random() - 0.5) * 180
            arr[o + 5] = arr[o + 2]
          }
        }
        this.rain.geometry.attributes.position.needsUpdate = true
      }
    }
  }
}
