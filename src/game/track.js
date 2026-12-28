import * as THREE from 'three'
import { THEMES, getTrack } from './data.js'
import { Water } from 'three/examples/jsm/objects/Water.js'
import { clamp, mulberry32, makeRoadTexture, makeGroundTexture, makeBannerTexture, makeChevronTexture } from './utils.js'
import { groundTextures, waterNormals } from './textures.js'
import { loadPBRSet } from './assets.js'
import { CURB_WIDTH } from './surface.js'
import { resolveTrackFeatures, evaluateHazardState } from './trackFeatures.js'
import { Nature } from './nature.js'

const UP = new THREE.Vector3(0, 1, 0)
const N_SAMPLES = 1000

/**
 * Procedural closed-circuit race track.
 * Shows a road ribbon, terrain, tropical props, start gate, item boxes,
 * boost pads and dynamic hazards.
 */
export class Track {
  constructor(trackId, quality = null) {
    this.quality = quality || { particles: 1, reflections: true }
    this.def = getTrack(trackId)
    this.theme = THEMES[this.def.theme]
    this.width = this.def.width
    this.halfWidth = this.def.width / 2
    this.N = N_SAMPLES

    const pts = this.def.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5)
    this.curve.arcLengthDivisions = 2000
    this.length = this.curve.getLength()

    this.centers = []
    this.tangents = []
    this.rights = []
    this.curvature = new Float32Array(this.N)

    for (let i = 0; i < this.N; i++) {
      const u = i / this.N
      const p = this.curve.getPointAt(u)
      const t = this.curve.getTangentAt(u).normalize()
      const r = new THREE.Vector3().crossVectors(UP, t).normalize()
      this.centers.push(p)
      this.tangents.push(t)
      this.rights.push(r)
    }
    // Curvature measure (radians per metre) smoothed over a short window.
    const step = 8
    for (let i = 0; i < this.N; i++) {
      const a = this.tangents[i]
      const b = this.tangents[(i + step) % this.N]
      const ang = Math.acos(clamp(a.dot(b), -1, 1))
      const dist = (this.length * step) / this.N
      this.curvature[i] = clamp((ang / Math.max(0.001, dist)) * 26, 0, 1)
    }

    this.features = resolveTrackFeatures(this.def, this.N, this.halfWidth)
    this.surfaceZones = this.features.surfaceZones
    this.itemBoxes = []
    this.boostPads = []
    this.hazards = []
    this.smokePlumes = []
    this.shoreMat = null
    this.roadMat = null
    this.curbMat = null
    this._wetness = -1
    this.group = new THREE.Group()
    this.group.name = 'track'
    this.time = 0
    this.isOceanTheme = this.theme.prop === 'palm' || this.theme.prop === 'dead'
    // Coarse track center cache for fast deterministic terrainHeightAt queries.
    this._coarsePts = []
    for (let i = 0; i < this.N; i += 5) {
      const c = this.centers[i]
      this._coarsePts.push(c.x, c.z)
    }
    this._terrainSeed = 17 + this.def.id.split('').reduce((s, ch) => s + ch.charCodeAt(0) * 13, 0)
  }

  /**
   * Pure deterministic height field for the sculpted visual terrain.
   * Stays strictly flat at -0.35 across the driveable fall-off corridor
   * (<= halfWidth + 13 m) so physics ground collisions never clip.
   */
  terrainHeightAt(x, z) {
    const pts = this._coarsePts
    let minD2 = Infinity
    for (let i = 0; i < pts.length; i += 2) {
      const dx = x - pts[i]
      const dz = z - pts[i + 1]
      const d2 = dx * dx + dz * dz
      if (d2 < minD2) minD2 = d2
    }
    const dist = Math.sqrt(minD2)
    const flatEdge = this.halfWidth + 13.5
    if (dist <= flatEdge) return -0.35

    const t = Math.min(1, Math.max(0, (dist - flatEdge) / 68))
    const blend = t * t * (3 - 2 * t)
    const s = this._terrainSeed * 0.031
    const r = Math.hypot(x, z)

    const ridge =
      Math.sin(x * 0.014 + s) * Math.cos(z * 0.012 - s * 0.7) * 0.55 +
      Math.sin((x + z) * 0.023 + s * 1.4) * 0.28 +
      Math.cos((x - z) * 0.041 - s) * 0.14
    const absRidge = Math.abs(Math.sin(x * 0.011 - z * 0.013 + s * 0.5))

    let h = -0.35
    const th = this.def.theme
    if (th === 'alpine') {
      h = -0.35 + blend * (12 + Math.max(0, ridge + 0.35) * 28 + absRidge * 18)
    } else if (th === 'desert') {
      const dune = Math.sin(x * 0.022 + Math.sin(z * 0.011 + s) * 2.1) * 0.5 + 0.5
      h = -0.35 + blend * (2.5 + dune * 13 + Math.max(0, ridge) * 7)
    } else if (th === 'jungle') {
      h = -0.35 + blend * (6 + Math.max(0, ridge + 0.4) * 16 + absRidge * 9)
    } else if (th === 'volcano') {
      h = -0.35 + blend * (5 + absRidge * 22 + Math.max(0, ridge) * 14)
    } else {
      // beach / coastal dunes
      h = -0.35 + blend * (1.8 + Math.max(0, ridge + 0.45) * 6.8)
    }

    // Slope ocean & volcanic islands gracefully below sea/lava level (-1.6).
    if (this.isOceanTheme) {
      const shoreStart = th === 'volcano' ? 235 : 225
      const shoreEnd = th === 'volcano' ? 375 : 345
      const wobble = Math.sin(Math.atan2(z, x) * 5 + s) * 24 + Math.cos(Math.atan2(z, x) * 3 - s) * 18
      const st = Math.min(1, Math.max(0, (r - (shoreStart + wobble)) / (shoreEnd - shoreStart)))
      const sb = st * st * (3 - 2 * st)
      const safeKeep = Math.min(1, Math.max(0, (dist - flatEdge) / 28))
      h = h * (1 - sb * safeKeep) + -5.8 * (sb * safeKeep)
    }
    return h
  }

  nearestIndex(pos, hint) {
    let best = 0
    let bestD = Infinity
    if (hint != null) {
      for (let k = -50; k <= 50; k++) {
        const i = (hint + k + this.N) % this.N
        const c = this.centers[i]
        const dx = c.x - pos.x
        const dz = c.z - pos.z
        const d = dx * dx + dz * dz
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      return best
    }
    for (let i = 0; i < this.N; i += 2) {
      const c = this.centers[i]
      const dx = c.x - pos.x
      const dz = c.z - pos.z
      const d = dx * dx + dz * dz
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  lateral(pos, idx) {
    const r = this.rights[idx]
    return (pos.x - this.centers[idx].x) * r.x + (pos.z - this.centers[idx].z) * r.z
  }

  /** Ground/road surface height at track index & lateral offset. */
  groundYAt(idx, lateral) {
    const i = ((idx % this.N) + this.N) % this.N
    if (Math.abs(lateral) <= this.halfWidth + CURB_WIDTH) {
      return this.centers[i].y
    }
    return -0.35
  }

  samplePos(idx, lateral, out = new THREE.Vector3()) {
    const i = ((idx % this.N) + this.N) % this.N
    const c = this.centers[i]
    const r = this.rights[i]
    return out.set(c.x + r.x * lateral, c.y, c.z + r.z * lateral)
  }

  headingAt(idx) {
    const t = this.tangents[((idx % this.N) + this.N) % this.N]
    return Math.atan2(t.x, t.z)
  }

  curvatureAt(idx) {
    return this.curvature[((idx % this.N) + this.N) % this.N]
  }

  minimapPoints(count = 120) {
    const arr = []
    for (let i = 0; i < count; i++) {
      const c = this.centers[Math.floor((i / count) * this.N)]
      arr.push([c.x, c.z])
    }
    return arr
  }

  build() {
    this.buildTerrain()
    this.buildRoad()
    this.buildRacingLine()
    this.buildSurfaceZones()
    this.buildGate()
    this.buildSignage()
    this.buildProps()
    this.buildItems()
    this.buildBoosts()
    this.buildHazards()
    this.buildDistant()
    return this.group
  }

  buildTerrain() {
    const theme = this.theme
    const visual = new THREE.Group()
    const ground = groundTextures(theme.ground, theme.ground2)

    const groundGeo = new THREE.PlaneGeometry(1400, 1400, 112, 112)
    groundGeo.rotateX(-Math.PI / 2)
    const pos = groundGeo.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const baseTint = new THREE.Color(0xffffff)
    const lowTint = new THREE.Color(theme.ground2).lerp(new THREE.Color(0x555248), 0.25)
    const wetTint = new THREE.Color(theme.prop === 'dead' ? 0x3b2420 : 0x8f7c5c)
    const ridgeTint = new THREE.Color(
      this.def.theme === 'alpine' ? 0xeef5fc : this.def.theme === 'volcano' ? 0x2e2423 : theme.ground
    )
    const col = new THREE.Color()
    const s = this._terrainSeed * 0.05
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i)
      const vz = pos.getZ(i)
      const vy = this.terrainHeightAt(vx, vz)
      pos.setY(i, vy)
      // Macro anti-tiling color variation + shoreline wet band + ridge shading
      const macro = 0.9 + 0.1 * Math.sin(vx * 0.017 + s) * Math.cos(vz * 0.015 - s)
      col.copy(baseTint)
      if (this.isOceanTheme && vy < -0.55) {
        const w = clamp((-0.55 - vy) / 1.4, 0, 1)
        col.lerp(wetTint, w * 0.55)
      } else if (vy > 3.5) {
        const up = clamp((vy - 3.5) / 26, 0, 1)
        col.lerp(this.def.theme === 'alpine' ? ridgeTint : lowTint, up * 0.45)
      } else {
        col.lerp(lowTint, clamp((Math.sin(vx * 0.025 - vz * 0.02 + s) * 0.5 + 0.5) * 0.18, 0, 0.22))
      }
      col.multiplyScalar(macro)
      colors[i * 3] = col.r
      colors[i * 3 + 1] = col.g
      colors[i * 3 + 2] = col.b
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    groundGeo.computeVertexNormals()

    this.ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({
        map: ground.map,
        normalMap: ground.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        vertexColors: true,
        roughness: 0.97,
        metalness: 0,
      })
    )
    this.ground.receiveShadow = true
    visual.add(this.ground)

    // Upgrade ground to genuine CC0 Poly Haven photoscanned PBR set
    const pbrMap = { beach: 'beach', desert: 'desert', jungle: 'jungle', alpine: 'alpine', volcano: 'rock' }
    const pbrName = pbrMap[this.def.theme] || 'beach'
    const groundMat = this.ground.material
    loadPBRSet(pbrName, [120, 120]).then((set) => {
      if (!set || this.disposed) return
      if (set.map) groundMat.map = set.map
      if (set.normalMap) {
        groundMat.normalMap = set.normalMap
        groundMat.normalScale.set(1.15, 1.15)
      }
      if (set.roughnessMap) {
        groundMat.roughnessMap = set.roughnessMap
        groundMat.roughness = 0.95
      }
      if (this.def.theme === 'volcano') groundMat.color.setHex(0x6e5450)
      else if (this.def.theme === 'jungle') groundMat.color.setHex(0xb8d49c)
      else groundMat.color.setHex(0xffffff)
      groundMat.needsUpdate = true
    })

    this.waters = []
    if (this.isOceanTheme) {
      this.water = this.makeWater(6000, 0, -1.6, theme.water, theme.prop === 'dead' ? 2 : 1, theme)
      visual.add(this.water)
      // Animated coastal surf foam / volcanic magma rim where the island meets the sea.
      const foamPts = 96
      const shorePos = []
      const shoreUv = []
      const shoreIdx = []
      const shoreBase = this.def.theme === 'volcano' ? 268 : 254
      const sr = this._terrainSeed * 0.031
      for (let i = 0; i <= foamPts; i++) {
        const a = (i / foamPts) * Math.PI * 2
        const wobble = Math.sin(a * 5 + sr) * 24 + Math.cos(a * 3 - sr) * 18
        const rIn = shoreBase + wobble - 18
        const rOut = shoreBase + wobble + 26
        shorePos.push(Math.cos(a) * rIn, -1.48, Math.sin(a) * rIn)
        shorePos.push(Math.cos(a) * rOut, -1.5, Math.sin(a) * rOut)
        shoreUv.push(i / 8, 0, i / 8, 1)
      }
      for (let i = 0; i < foamPts; i++) {
        const k = i * 2
        shoreIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
      }
      const shoreGeo = new THREE.BufferGeometry()
      shoreGeo.setAttribute('position', new THREE.Float32BufferAttribute(shorePos, 3))
      shoreGeo.setAttribute('uv', new THREE.Float32BufferAttribute(shoreUv, 2))
      shoreGeo.setIndex(shoreIdx)
      const isLava = this.def.theme === 'volcano'
      this.shoreMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(isLava ? 0xff7b22 : 0xeffeff) },
          uIsLava: { value: isLava ? 1 : 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: isLava ? THREE.AdditiveBlending : THREE.NormalBlending,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uIsLava;
          varying vec2 vUv;
          void main() {
            float wave1 = sin(vUv.y * 16.0 - uTime * 2.2 + sin(vUv.x * 4.0) * 1.4);
            float wave2 = sin(vUv.y * 10.0 - uTime * 1.3 + vUv.x * 2.5);
            float edge = sin(vUv.y * 3.14159);
            float band = smoothstep(0.25, 0.85, wave1 * 0.6 + wave2 * 0.4) * edge;
            float alpha = uIsLava > 0.5 ? band * 0.55 + edge * 0.16 : band * 0.48 + pow(1.0 - vUv.y, 3.0) * 0.18 * edge;
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      })
      const shoreMesh = new THREE.Mesh(shoreGeo, this.shoreMat)
      visual.add(shoreMesh)
    } else {
      // A lake set back from the circuit.
      const spot = this.findLakeSpot()
      if (spot) {
        const lakeY = Math.max(-0.26, this.terrainHeightAt(spot.x, spot.z) + 0.15)
        const shore = new THREE.Mesh(
          new THREE.CircleGeometry(150, 44),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(theme.ground2).multiplyScalar(0.66),
            roughness: 1,
          })
        )
        shore.rotation.x = -Math.PI / 2
        shore.position.set(spot.x, lakeY - 0.08, spot.z)
        shore.receiveShadow = true
        visual.add(shore)
        this.water = this.makeWater(240, spot.x, lakeY, theme.water, 1, theme)
        this.water.position.z = spot.z
        visual.add(this.water)
      }
    }

    this.group.add(visual)
  }

  /** A point far enough from the road for a lake. */
  findLakeSpot() {
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2 + 0.4
      const x = Math.cos(a) * 350
      const z = Math.sin(a) * 350
      const p = new THREE.Vector3(x, 0, z)
      const idx = this.nearestIndex(p)
      const c = this.centers[idx]
      if (Math.hypot(x - c.x, z - c.z) > 165) return { x, z }
    }
    return null
  }

  /**
   * Reflective water when the GPU can pay for the second pass,
   * a cheap animated surface on Low and Medium.
   */
  makeWater(size, x, y, color, glow, theme) {
    const waterSize = this.quality?.waterTargetSize || (this.quality?.reflections ? 256 : 0)
    if (waterSize > 0 && this.waters.every((existing) => !existing.reflect)) {
      try {
        const w = new Water(new THREE.PlaneGeometry(size, size), {
          textureWidth: waterSize,
          textureHeight: waterSize,
          waterNormals: waterNormals(),
          sunDirection: new THREE.Vector3(0.4, 0.8, 0.3).normalize(),
          sunColor: 0xffffff,
          waterColor: color,
          distortionScale: 2.6,
          fog: true,
        })
        w.rotation.x = -Math.PI / 2
        w.position.set(x, y, 0)
        w.material.uniforms.size.value = size
        w.receiveShadow = true
        this.waters.push({ mesh: w, reflect: true, speed: 0.55 })
        return w
      } catch {
        // Fall through to the cheap surface.
      }
    }
    const mat = new THREE.MeshStandardMaterial({
      color,
      transparent: theme.waterOpacity < 1,
      opacity: theme.waterOpacity,
      roughness: 0.12,
      metalness: 0.35,
      map: makeGroundTexture('#' + color.toString(16).padStart(6, '0'), '#ffffff'),
      normalMap: waterNormals(),
      normalScale: new THREE.Vector2(0.7, 0.7),
      envMapIntensity: 1.5,
      emissive: glow > 1 ? 0xff4a10 : 0x000000,
      emissiveIntensity: glow > 1 ? 0.8 : 0,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(x, y, 0)
    this.waters.push({ mesh, reflect: false, speed: 1 })
    return mesh
  }

  buildRoad() {
    const N = this.N
    const half = this.halfWidth
    const pos = []
    const uv = []
    const idx = []
    const roadTex = makeRoadTexture(this.theme)
    roadTex.repeat.set(1, this.length / 13)

    for (let i = 0; i <= N; i++) {
      const j = i % N
      const c = this.centers[j]
      const r = this.rights[j]
      const edge = i === N ? 0.001 : 0
      pos.push(c.x + r.x * half, c.y + 0.05 + edge, c.z + r.z * half)
      pos.push(c.x - r.x * half, c.y + 0.05 + edge, c.z - r.z * half)
      const v = i / N
      uv.push(0, v, 1, v)
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.92, metalness: 0.04 })
    this.roadMat = roadMat
    const road = new THREE.Mesh(geo, roadMat)
    road.receiveShadow = true
    this.group.add(road)

    // Upgrade road with genuine CC0 Poly Haven photoscanned asphalt_02 PBR maps
    const repY = this.length / 13
    loadPBRSet('asphalt', [1, repY]).then((set) => {
      if (!set || this.disposed) return
      if (set.map?.image) {
        const c = document.createElement('canvas')
        c.width = 256
        c.height = 512
        const g = c.getContext('2d')
        g.drawImage(set.map.image, 0, 0, 256, 512)
        // Subtle darkening so painted lane markings pop under bright daylight
        g.fillStyle = 'rgba(20, 22, 26, 0.24)'
        g.fillRect(0, 0, 256, 512)
        g.fillStyle = this.theme.roadLine
        g.fillRect(8, 0, 9, 512)
        g.fillRect(239, 0, 9, 512)
        for (let y = 0; y < 512; y += 74) {
          g.fillRect(121, y + 16, 14, 38)
        }
        const tex = new THREE.CanvasTexture(c)
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping
        tex.repeat.set(1, repY)
        tex.anisotropy = 8
        tex.colorSpace = THREE.SRGBColorSpace
        roadMat.map = tex
      }
      if (set.normalMap) {
        roadMat.normalMap = set.normalMap
        roadMat.normalScale = new THREE.Vector2(1.1, 1.1)
      }
      if (set.roughnessMap) {
        roadMat.roughnessMap = set.roughnessMap
        roadMat.roughness = 0.92
      }
      roadMat.needsUpdate = true
    })

    // Embankment skirts under the road edges.
    const skirtPos = []
    const skirtIdx = []
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 1 : -1
      const base = skirtPos.length / 3
      for (let i = 0; i < N; i++) {
        const j = i % N
        const c = this.centers[j]
        const r = this.rights[j]
        const x = c.x + r.x * half * sign
        const z = c.z + r.z * half * sign
        skirtPos.push(x, c.y + 0.05, z)
        skirtPos.push(x, -1.2, z)
      }
      for (let i = 0; i < N; i++) {
        const a = base + i * 2
        const b = base + ((i + 1) % N) * 2
        if (sign > 0) skirtIdx.push(a, b, a + 1, a + 1, b, b + 1)
        else skirtIdx.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
    const skirtGeo = new THREE.BufferGeometry()
    skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3))
    skirtGeo.setIndex(skirtIdx)
    skirtGeo.computeVertexNormals()
    const skirt = new THREE.Mesh(
      skirtGeo,
      new THREE.MeshStandardMaterial({ color: this.theme.ground2, roughness: 1, side: THREE.DoubleSide })
    )
    skirt.receiveShadow = true
    this.group.add(skirt)

    // Visible red-and-white racing edge curbs along both sides of the asphalt.
    const curbPos = []
    const curbCol = []
    const curbIdx = []
    const cRed = new THREE.Color(0xd9382e)
    const cWhite = new THREE.Color(0xf6f3ea)
    const curbW = CURB_WIDTH
    for (const sign of [1, -1]) {
      const base = curbPos.length / 3
      for (let i = 0; i < N; i++) {
        const c = this.centers[i]
        const r = this.rights[i]
        const col = Math.floor(i / 4) % 2 === 0 ? cRed : cWhite
        const inner = half * sign
        const outer = (half + curbW) * sign
        curbPos.push(c.x + r.x * inner, c.y + 0.06, c.z + r.z * inner)
        curbPos.push(c.x + r.x * outer, c.y + 0.055, c.z + r.z * outer)
        curbCol.push(col.r, col.g, col.b, col.r, col.g, col.b)
      }
      for (let i = 0; i < N; i++) {
        const a = base + i * 2
        const b = base + ((i + 1) % N) * 2
        if (sign > 0) curbIdx.push(a, a + 1, b, a + 1, b + 1, b)
        else curbIdx.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    const curbGeo = new THREE.BufferGeometry()
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3))
    curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbCol, 3))
    curbGeo.setIndex(curbIdx)
    curbGeo.computeVertexNormals()
    const curbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })
    this.curbMat = curbMat
    const curbs = new THREE.Mesh(curbGeo, curbMat)
    curbs.receiveShadow = true
    this.group.add(curbs)

    // Guardrail posts, continuous steel W-beam rails, and concrete viaduct piers on elevated spans.
    const postMatrices = []
    const railMatrices = []
    const pierMatrices = []
    const dummy = new THREE.Object3D()
    const pA = new THREE.Vector3()
    const pB = new THREE.Vector3()
    const mid = new THREE.Vector3()
    const step = 8
    for (let i = 0; i < N; i += step) {
      const c = this.centers[i]
      if (c.y < 0.7) continue
      const nextIdx = (i + step) % N
      const cNext = this.centers[nextIdx]
      const r = this.rights[i]
      const rNext = this.rights[nextIdx]
      const h = this.headingAt(i)
      for (const sign of [1, -1]) {
        const edge = (half + curbW + 0.1) * sign
        pA.set(c.x + r.x * edge, c.y + 0.45, c.z + r.z * edge)
        dummy.position.copy(pA)
        dummy.rotation.set(0, h, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        postMatrices.push(dummy.matrix.clone())

        if (cNext.y >= 0.7) {
          pB.set(cNext.x + rNext.x * edge, cNext.y + 0.45, cNext.z + rNext.z * edge)
          const len = pA.distanceTo(pB)
          mid.copy(pA).add(pB).multiplyScalar(0.5)
          dummy.position.set(mid.x, mid.y + 0.24, mid.z)
          dummy.lookAt(pB.x, pB.y + 0.24, pB.z)
          dummy.scale.set(0.14, 0.26, len + 0.08)
          dummy.updateMatrix()
          railMatrices.push(dummy.matrix.clone())
        }
      }
      // Viaduct concrete support piers under tall elevated climbs (top tucked cleanly below asphalt).
      if (c.y >= 2.6 && i % (step * 4) === 0) {
        const pierH = c.y + 0.5
        for (const sign of [-0.52, 0.52]) {
          dummy.position.set(c.x + r.x * half * sign, pierH * 0.5 - 0.62, c.z + r.z * half * sign)
          dummy.rotation.set(0, h, 0)
          dummy.scale.set(1.25, pierH, 1.85)
          dummy.updateMatrix()
          pierMatrices.push(dummy.matrix.clone())
        }
      }
    }
    if (postMatrices.length) {
      const postMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.18, 0.9, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.65, metalness: 0.35 }),
        postMatrices.length
      )
      postMatrices.forEach((m, i) => postMesh.setMatrixAt(i, m))
      postMesh.instanceMatrix.needsUpdate = true
      postMesh.castShadow = true
      this.group.add(postMesh)
    }
    if (railMatrices.length) {
      const railMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.42, metalness: 0.65 }),
        railMatrices.length
      )
      railMatrices.forEach((m, i) => railMesh.setMatrixAt(i, m))
      railMesh.instanceMatrix.needsUpdate = true
      railMesh.receiveShadow = true
      this.group.add(railMesh)
    }
    if (pierMatrices.length) {
      const pierMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: this.theme.prop === 'dead' ? 0x453b3b : 0x8e9298, roughness: 0.92, metalness: 0.05 }),
        pierMatrices.length
      )
      pierMatrices.forEach((m, i) => pierMesh.setMatrixAt(i, m))
      pierMesh.instanceMatrix.needsUpdate = true
      pierMesh.castShadow = true
      pierMesh.receiveShadow = true
      this.group.add(pierMesh)
    }
  }

  /** Smoothly transition road and curb roughness/albedo for rain & storm wetness. */
  setWetness(rainF) {
    const w = clamp(rainF || 0, 0, 1)
    if (Math.abs(w - this._wetness) < 0.015) return
    this._wetness = w
    if (this.roadMat) {
      this.roadMat.roughness = 0.92 - w * 0.64
      this.roadMat.metalness = 0.04 + w * 0.16
      const shade = 1 - w * 0.22
      this.roadMat.color.setRGB(shade, shade * (1 + w * 0.02), shade * (1 + w * 0.05))
    }
    if (this.curbMat) {
      this.curbMat.roughness = 0.82 - w * 0.5
      this.curbMat.metalness = w * 0.08
    }
  }

  buildGate() {
    const c = this.centers[0]
    const r = this.rights[0]
    const t = this.tangents[0]
    const gate = new THREE.Group()
    gate.position.set(c.x, c.y, c.z)
    gate.rotation.y = Math.atan2(t.x, t.z)

    const postMat = new THREE.MeshStandardMaterial({ color: 0xef5a2a, roughness: 0.6 })
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b2b3a, roughness: 0.6 })
    const half = this.halfWidth + 2.2
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 8.5, 10), postMat)
      post.position.set(s * half, 4.25, 0)
      post.castShadow = true
      gate.add(post)
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), darkMat)
      cap.position.set(s * half, 8.6, 0)
      gate.add(cap)
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(half * 2 + 1.4, 2.6, 0.5),
      new THREE.MeshStandardMaterial({ map: makeBannerTexture('TIDE RUSH'), roughness: 0.7, emissive: 0x331100, emissiveIntensity: 0.25 })
    )
    banner.position.set(0, 7.7, 0)
    banner.castShadow = true
    gate.add(banner)

    // Checkered start line across the road.
    const lineCanvas = document.createElement('canvas')
    lineCanvas.width = 128
    lineCanvas.height = 32
    const lg = lineCanvas.getContext('2d')
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 16; x++) {
        lg.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#20202a'
        lg.fillRect(x * 8, y * 16, 8, 16)
      }
    }
    const lineTex = new THREE.CanvasTexture(lineCanvas)
    lineTex.colorSpace = THREE.SRGBColorSpace
    lineTex.wrapS = THREE.RepeatWrapping
    lineTex.repeat.set(4, 1)
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfWidth * 2, 3),
      new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })
    )
    line.rotation.x = -Math.PI / 2
    line.position.set(0, 0.09, 0)
    gate.add(line)

    this.group.add(gate)
  }

  _legacyProps() {
    const theme = this.theme
    const rng = mulberry32(1337 + this.def.id.length * 977)
    const dummy = new THREE.Object3D()
    const trunks = []
    const canopies = []
    const fronds = []
    const pines = []
    const bushes = []
    const rocks = []

    const colors = theme.foliage

    for (let i = 0; i < this.N; i += 7) {
      for (const side of [-1, 1]) {
        if (rng() > 0.7) continue
        const lat = side * (this.halfWidth + 5 + rng() * 22)
        const p = this.samplePos(i, lat)
        if (p.y < -0.5) continue
        const roll = rng()
        if (roll < 0.16) {
          rocks.push({ p, s: 0.7 + rng() * 2.6, rot: rng() * Math.PI * 2 })
        } else if (theme.prop === 'palm') {
          const h = 4.2 + rng() * 3.4
          const lean = (rng() - 0.5) * 0.2
          const baseRot = rng() * Math.PI * 2
          trunks.push({ p, h, lean, rot: baseRot, s: 0.85 + rng() * 0.4, color: theme.trunk })
          const n = 6
          for (let k = 0; k < n; k++) {
            fronds.push({
              p,
              h,
              rot: baseRot + (k / n) * Math.PI * 2 + rng() * 0.22,
              droop: 1.3 + rng() * 0.5,
              len: 2.3 + rng() * 1.2,
              color: colors[Math.floor(rng() * colors.length)],
            })
          }
          canopies.push({ p, h, scale: 1.0 + rng() * 0.3, rot: baseRot, color: colors[0], ox: 0, oz: 0, yOff: 0 })
        } else if (theme.prop === 'pine') {
          const h = 3.6 + rng() * 4.2
          trunks.push({ p, h, lean: 0, rot: 0, s: 0.65, color: theme.trunk })
          const color = colors[Math.floor(rng() * colors.length)]
          for (let k = 0; k < 3; k++) {
            pines.push({
              p,
              h: h + k * 1.35,
              scale: 2.3 - k * 0.55,
              rot: rng() * Math.PI * 2,
              color,
            })
          }
        } else {
          const h = (theme.prop === 'cactus' ? 2.6 : 3.4) + rng() * 2.6
          const lean = (rng() - 0.5) * 0.12
          trunks.push({
            p,
            h,
            lean,
            rot: rng() * Math.PI * 2,
            s: 0.9,
            color: theme.prop === 'cactus' ? colors[0] : theme.trunk,
          })
          if (theme.prop === 'jungle') {
            for (let k = 0; k < 3; k++) {
              canopies.push({
                p,
                h,
                scale: 1.9 + rng() * 1.9,
                rot: rng() * Math.PI * 2,
                color: colors[Math.floor(rng() * colors.length)],
                ox: (rng() - 0.5) * 2.4,
                oz: (rng() - 0.5) * 2.4,
                yOff: -0.4 - rng() * 1.4,
              })
            }
          } else if (theme.prop === 'cactus') {
            canopies.push({ p, h, scale: 1.05 + rng() * 0.4, rot: 0, color: colors[0], ox: 0, oz: 0, yOff: -0.2 })
          } else if (theme.prop === 'dead') {
            for (let k = 0; k < 2; k++) {
              canopies.push({
                p,
                h,
                scale: 1.1 + rng() * 0.9,
                rot: rng() * Math.PI * 2,
                color: colors[Math.floor(rng() * colors.length)],
                ox: (rng() - 0.5) * 1.8,
                oz: (rng() - 0.5) * 1.8,
                yOff: -0.2 - rng() * 0.6,
              })
            }
          }
        }
      }
    }

    // Low bushes line the track edge on every theme.
    for (let i = 0; i < this.N; i += 3) {
      for (const side of [-1, 1]) {
        if (rng() > 0.48) continue
        const lat = side * (this.halfWidth + 5.6 + rng() * 7)
        const p = this.samplePos(i, lat)
        if (p.y < -0.4) continue
        const lobes = 1 + Math.floor(rng() * 3)
        for (let k = 0; k < lobes; k++) {
          bushes.push({
            p,
            s: 0.7 + rng() * 0.85,
            rot: rng() * Math.PI * 2,
            ox: (rng() - 0.5) * 1.8,
            oz: (rng() - 0.5) * 1.8,
            color: colors[Math.floor(rng() * colors.length)],
          })
        }
      }
    }

    if (bushes.length) {
      const bushMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true }),
        bushes.length
      )
      const bcol = new THREE.Color()
      bushes.forEach((b, i) => {
        dummy.position.set(b.p.x + b.ox, b.p.y + b.s * 0.55, b.p.z + b.oz)
        dummy.rotation.set(0, b.rot, 0)
        dummy.scale.set(b.s, b.s * 0.72, b.s)
        dummy.updateMatrix()
        bushMesh.setMatrixAt(i, dummy.matrix)
        bushMesh.setColorAt(i, bcol.setHex(b.color))
      })
      bushMesh.castShadow = true
      bushMesh.receiveShadow = true
      if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true
      this.group.add(bushMesh)
      this.bushCount = bushes.length
    }

    if (trunks.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.22, 0.4, 1, 6)
      trunkGeo.translate(0, 0.5, 0)
      const trunkMesh = new THREE.InstancedMesh(
        trunkGeo,
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
        trunks.length
      )
      const tcol = new THREE.Color()
      trunks.forEach((t, i) => {
        dummy.position.copy(t.p)
        dummy.rotation.set(0, t.rot, t.lean)
        dummy.scale.set(t.s, t.h, t.s)
        dummy.updateMatrix()
        trunkMesh.setMatrixAt(i, dummy.matrix)
        trunkMesh.setColorAt(i, tcol.setHex(t.color))
      })
      trunkMesh.castShadow = true
      trunkMesh.receiveShadow = true
      if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true
      this.group.add(trunkMesh)
    }

    if (canopies.length) {
      const leafMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }),
        canopies.length
      )
      const col = new THREE.Color()
      canopies.forEach((t, i) => {
        dummy.position.set(t.p.x + (t.ox || 0), t.p.y + t.h + (t.yOff || 0), t.p.z + (t.oz || 0))
        dummy.rotation.set(0, t.rot, 0)
        dummy.scale.set(t.scale, t.scale * 0.85, t.scale)
        dummy.updateMatrix()
        leafMesh.setMatrixAt(i, dummy.matrix)
        leafMesh.setColorAt(i, col.setHex(t.color))
      })
      leafMesh.castShadow = true
      if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true
      this.group.add(leafMesh)
    }

    if (pines.length) {
      const pineMesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1, 1, 7),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
        pines.length
      )
      const col = new THREE.Color()
      pines.forEach((t, i) => {
        dummy.position.set(t.p.x, t.p.y + t.h, t.p.z)
        dummy.rotation.set(0, t.rot, 0)
        dummy.scale.set(t.scale, t.scale * 1.5, t.scale)
        dummy.updateMatrix()
        pineMesh.setMatrixAt(i, dummy.matrix)
        pineMesh.setColorAt(i, col.setHex(t.color))
      })
      pineMesh.castShadow = true
      pineMesh.receiveShadow = true
      if (pineMesh.instanceColor) pineMesh.instanceColor.needsUpdate = true
      this.group.add(pineMesh)
    }

    if (fronds.length) {
      const frondGeo = new THREE.ConeGeometry(0.55, 1, 5, 1)
      frondGeo.translate(0, 0.5, 0)
      const frondMesh = new THREE.InstancedMesh(
        frondGeo,
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true, side: THREE.DoubleSide }),
        fronds.length
      )
      const col = new THREE.Color()
      fronds.forEach((f, i) => {
        dummy.position.set(f.p.x, f.p.y + f.h, f.p.z)
        dummy.rotation.set(0, 0, 0)
        dummy.rotateY(f.rot)
        dummy.rotateX(f.droop)
        dummy.scale.set(1.0, f.len, 0.42)
        dummy.updateMatrix()
        frondMesh.setMatrixAt(i, dummy.matrix)
        frondMesh.setColorAt(i, col.setHex(f.color))
      })
      frondMesh.castShadow = true
      if (frondMesh.instanceColor) frondMesh.instanceColor.needsUpdate = true
      this.group.add(frondMesh)
    }

    if (rocks.length) {
      const rockMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 0),
        new THREE.MeshStandardMaterial({ color: theme.rock, roughness: 1, flatShading: true }),
        rocks.length
      )
      rocks.forEach((r, i) => {
        dummy.position.set(r.p.x, r.p.y + r.s * 0.3, r.p.z)
        dummy.rotation.set(r.rot * 0.3, r.rot, r.rot * 0.2)
        dummy.scale.set(r.s, r.s * 0.8, r.s)
        dummy.updateMatrix()
        rockMesh.setMatrixAt(i, dummy.matrix)
      })
      rockMesh.castShadow = true
      rockMesh.receiveShadow = true
      this.group.add(rockMesh)
    }
  }

  buildProps() {
    this.nature = new Nature(this, this.theme, this.quality)
    this.nature.build()
    this.group.add(this.nature.group)
    this.bushCount = 0
  }

  buildItems() {
    const count = this.def.items || 8
    const geo = new THREE.BoxGeometry(1.5, 1.5, 1.5)
    const mat = new THREE.MeshStandardMaterial({
      color: 0x39e0ff,
      emissive: 0x1a9bd4,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.9,
      roughness: 0.2,
      metalness: 0.2,
    })
    const wireMat = new THREE.MeshBasicMaterial({ color: 0xfff6df, wireframe: true })
    for (let k = 0; k < count; k++) {
      const idx = Math.floor(this.N * (0.1 + (k * 0.78) / count)) % this.N
      const lat = k % 3 === 1 ? -4.5 : k % 3 === 2 ? 4.5 : 0
      const holder = new THREE.Group()
      const box = new THREE.Mesh(geo, mat)
      const wire = new THREE.Mesh(geo, wireMat)
      wire.scale.setScalar(1.03)
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(1.25, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0x39e0ff, transparent: true, opacity: 0.15 })
      )
      holder.add(box, wire, glow)
      const p = this.samplePos(idx, lat)
      holder.position.set(p.x, p.y + 1.6, p.z)
      this.group.add(holder)
      this.itemBoxes.push({ mesh: holder, idx, lat, active: true, respawn: 0 })
    }
  }

  buildRacingLine() {
    const N = this.N
    const pos = []
    const col = []
    const idx = []
    const halfW = 0.65
    const cGreen = new THREE.Color(0x30e37a)
    const cAmber = new THREE.Color(0xffc43d)
    const cRed = new THREE.Color(0xff384c)
    const cTmp = new THREE.Color()

    for (let i = 0; i <= N; i++) {
      const j = i % N
      const c = this.centers[j]
      const r = this.rights[j]
      const curv = this.curvatureAt((j + 6) % N)
      if (curv > 0.52) cTmp.copy(cRed)
      else if (curv > 0.3) cTmp.copy(cAmber)
      else cTmp.copy(cGreen)
      pos.push(c.x + r.x * halfW, c.y + 0.11, c.z + r.z * halfW)
      pos.push(c.x - r.x * halfW, c.y + 0.11, c.z - r.z * halfW)
      col.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b)
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    geo.setIndex(idx)
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
    this.racingLineMesh = new THREE.Mesh(geo, mat)
    this.racingLineMesh.visible = false
    this.group.add(this.racingLineMesh)
  }

  setRacingLineVisible(visible) {
    if (this.racingLineMesh) this.racingLineMesh.visible = !!visible
  }

  makeZoneTexture(pattern, hexColor) {
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 128
    const g = c.getContext('2d')
    const base = '#' + hexColor.toString(16).padStart(6, '0')
    g.fillStyle = base
    g.globalAlpha = 0.52
    g.fillRect(0, 0, 128, 128)
    g.globalAlpha = 0.9
    if (pattern === 'wave') {
      g.strokeStyle = '#e6fbff'
      g.lineWidth = 4
      for (let y = 16; y < 128; y += 26) {
        g.beginPath()
        for (let x = 0; x <= 128; x += 8) g.lineTo(x, y + Math.sin((x / 128) * Math.PI * 4) * 5)
        g.stroke()
      }
    } else if (pattern === 'speck') {
      for (let i = 0; i < 65; i++) {
        g.fillStyle = i % 2 === 0 ? '#7a4510' : '#d68a28'
        g.beginPath()
        g.ellipse((i * 37) % 128, (i * 53) % 128, 6, 3, (i % 6) * 0.5, 0, Math.PI * 2)
        g.fill()
      }
    } else if (pattern === 'ripple') {
      g.strokeStyle = '#a67432'
      g.lineWidth = 4
      for (let y = 12; y < 128; y += 20) {
        g.beginPath()
        g.moveTo(0, y)
        g.quadraticCurveTo(64, y + 7, 128, y)
        g.stroke()
      }
    } else {
      g.strokeStyle = '#ffffff'
      g.lineWidth = 3
      for (let i = -32; i < 160; i += 28) {
        g.beginPath()
        g.moveTo(i, 0)
        g.lineTo(i + 48, 128)
        g.stroke()
      }
    }
    const tex = new THREE.CanvasTexture(c)
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }

  buildSurfaceZones() {
    const texCache = new Map()
    for (const z of this.surfaceZones) {
      const key = `${z.pattern}:${z.color}`
      let tex = texCache.get(key)
      if (!tex) {
        tex = this.makeZoneTexture(z.pattern, z.color)
        texCache.set(key, tex)
      }
      const pos = []
      const uv = []
      const idx = []
      const steps = z.span
      for (let k = 0; k <= steps; k++) {
        const ti = (z.startIdx + k) % this.N
        const c = this.centers[ti]
        const r = this.rights[ti]
        const l0 = z.latCenter - z.halfSpanLat
        const l1 = z.latCenter + z.halfSpanLat
        pos.push(c.x + r.x * l0, c.y + 0.085, c.z + r.z * l0)
        pos.push(c.x + r.x * l1, c.y + 0.085, c.z + r.z * l1)
        const v = (k / steps) * 3
        uv.push(0, v, 1, v)
      }
      for (let k = 0; k < steps; k++) {
        const a = k * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setIndex(idx)
      geo.computeVertexNormals()
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: z.type === 'ice_patch' ? 0.85 : 0.82,
        roughness: z.type === 'ice_patch' ? 0.14 : z.type === 'tide_wash' ? 0.22 : 0.92,
        metalness: z.type === 'ice_patch' ? 0.3 : 0.05,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.receiveShadow = true
      this.group.add(mesh)
    }
  }

  makeSignTexture(text, bgHex = '#ffbe3b', fgHex = '#1a1204') {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 96
    const g = c.getContext('2d')
    g.fillStyle = bgHex
    g.fillRect(0, 0, 256, 96)
    g.strokeStyle = fgHex
    g.lineWidth = 8
    g.strokeRect(5, 5, 246, 86)
    g.fillStyle = fgHex
    g.font = 'bold 34px Arial Black, Arial'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 128, 50, 224)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }

  buildSignage() {
    const postGeo = new THREE.CylinderGeometry(0.09, 0.11, 2.5, 6)
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3a404a, roughness: 0.7 })
    const boardGeo = new THREE.BoxGeometry(2.6, 1.3, 0.16)
    const texCache = new Map()
    const getBoardMat = (label, bg, fg = '#181410') => {
      const k = `${label}:${bg}:${fg}`
      if (!texCache.has(k)) {
        texCache.set(k, new THREE.MeshStandardMaterial({ map: this.makeSignTexture(label, bg, fg), roughness: 0.5 }))
      }
      return texCache.get(k)
    }

    const addPost = (idx, side, label, bg, fg) => {
      const p = this.samplePos(idx, side * (this.halfWidth + 1.6))
      const g = new THREE.Group()
      const post = new THREE.Mesh(postGeo, postMat)
      post.position.y = 1.25
      const board = new THREE.Mesh(boardGeo, getBoardMat(label, bg, fg))
      board.position.y = 2.65
      g.add(post, board)
      g.position.copy(p)
      g.rotation.y = this.headingAt(idx)
      this.group.add(g)
    }

    // Feature warning signs (ahead of zones and hazards)
    for (const s of this.features.signage) {
      const bg = '#' + s.color.toString(16).padStart(6, '0')
      addPost(s.idx, s.side, s.label, bg, s.color === 0xff5a2a ? '#fff6df' : '#181410')
    }

    // High-contrast braking boards on sharp corner approaches
    const brakeStep = this.def.features?.strongBraking ? 14 : 26
    const thresh = this.def.features?.strongBraking ? 0.48 : 0.6
    let lastIdx = -99
    for (let i = 0; i < this.N; i += brakeStep) {
      const c = this.curvatureAt((i + 12) % this.N)
      if (c >= thresh && i - lastIdx >= brakeStep) {
        addPost(i, 1, 'BRAKE <<<', '#e02f35', '#ffffff')
        addPost(i, -1, '>>> BRAKE', '#e02f35', '#ffffff')
        lastIdx = i
      }
    }
  }

  buildBoosts() {
    const chev = makeChevronTexture()
    const mat = new THREE.MeshBasicMaterial({
      map: chev,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
    const geo = new THREE.PlaneGeometry(5, 7)
    for (const pad of this.features.boostPads) {
      const mesh = new THREE.Mesh(geo, mat)
      const p = this.samplePos(pad.idx, pad.lat)
      mesh.position.set(p.x, p.y + 0.12, p.z)
      mesh.rotation.x = -Math.PI / 2
      mesh.rotation.z = -this.headingAt(pad.idx)
      this.group.add(mesh)
      pad.mesh = mesh
      this.boostPads.push(pad)
    }
  }

  buildHazards() {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.9 })
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f8a3a, roughness: 0.9 })
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95 })
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.6 })
    const ventMat = new THREE.MeshStandardMaterial({ color: 0x3b2c2a, roughness: 0.95 })
    const rockGeo = new THREE.SphereGeometry(0.85, 12, 10)
    const leafGeo = new THREE.ConeGeometry(0.35, 1.4, 4)
    const logGeo = new THREE.CylinderGeometry(0.75, 0.75, 3.6, 10)
    const bandGeo = new THREE.TorusGeometry(0.78, 0.08, 6, 14)

    for (const h of this.features.hazards) {
      const g = new THREE.Group()
      let warnRing = null

      if (h.kind === 'ash_vent') {
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xff9f1c,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
        warnRing = new THREE.Mesh(new THREE.RingGeometry(h.radius * 0.68, h.radius * 1.02, 24), ringMat)
        warnRing.rotation.x = -Math.PI / 2
        warnRing.position.y = 0.14
        const vent = new THREE.Mesh(new THREE.CylinderGeometry(h.radius * 0.45, h.radius * 0.65, 0.32, 12), ventMat)
        vent.position.y = 0.16
        const plume = new THREE.Mesh(
          new THREE.ConeGeometry(h.radius * 0.55, 4.2, 10),
          new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
        )
        plume.position.y = 2.1
        plume.visible = false
        g.add(warnRing, vent, plume)
        h.plume = plume
      } else if (h.kind === 'rolling_log') {
        const log = new THREE.Mesh(logGeo, barkMat)
        log.rotation.z = Math.PI / 2
        log.castShadow = true
        for (const sx of [-1.2, 1.2]) {
          const band = new THREE.Mesh(bandGeo, bandMat)
          band.rotation.y = Math.PI / 2
          band.position.x = sx
          g.add(band)
        }
        g.add(log)
      } else {
        const nut = new THREE.Mesh(rockGeo, rockMat)
        nut.castShadow = true
        g.add(nut)
        for (let i = 0; i < 3; i++) {
          const leaf = new THREE.Mesh(leafGeo, leafMat)
          leaf.position.set(Math.cos(i * 2.1) * 0.7, 0.5, Math.sin(i * 2.1) * 0.7)
          leaf.rotation.z = 0.7
          leaf.rotation.y = i * 2.1
          g.add(leaf)
        }
      }

      const p = this.samplePos(h.idx, h.baseLat)
      g.position.set(p.x, h.kind === 'ash_vent' ? p.y : p.y + 0.9, p.z)
      if (h.kind === 'rolling_log') g.rotation.y = this.headingAt(h.idx)
      this.group.add(g)
      h.mesh = g
      h.warnRing = warnRing
      this.hazards.push(h)
    }
  }

  buildClouds() {
    if (!['beach', 'desert', 'alpine'].includes(this.def.theme)) return
    const rng = mulberry32(9001 + this.def.id.length)
    const dummy = new THREE.Object3D()
    const puffs = []
    for (let c = 0; c < 12; c++) {
      const ang = rng() * Math.PI * 2
      const dist = 240 + rng() * 360
      const cx = Math.cos(ang) * dist
      const cz = Math.sin(ang) * dist
      const cy = 68 + rng() * 62
      const count = 4 + Math.floor(rng() * 4)
      for (let i = 0; i < count; i++) {
        puffs.push({
          x: cx + (rng() - 0.5) * 64,
          y: cy + (rng() - 0.5) * 16,
          z: cz + (rng() - 0.5) * 44,
          s: 11 + rng() * 17,
        })
      }
    }
    const mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.94 }),
      puffs.length
    )
    puffs.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(p.x * 0.01, p.z * 0.01, 0)
      dummy.scale.set(p.s, p.s * 0.5, p.s * 0.75)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    this.group.add(mesh)
  }

  buildDistant() {
    const theme = this.theme
    const rng = mulberry32(6464 + this.def.id.length * 37)
    const group = new THREE.Group()
    group.name = 'distant'
    this.smokePlumes = []

    const profiles = {
      volcano: { rock: 0x35292a, snow: null, count: 6, min: 170, max: 320, kind: 'caldera' },
      mesas: { rock: 0xb5794a, snow: null, count: 10, min: 95, max: 185, kind: 'mesa' },
      islands: { rock: 0x2f6b45, snow: null, count: 8, min: 95, max: 210, kind: 'island' },
      peaks: { rock: 0x5c6674, snow: 0xf4f9ff, count: 14, min: 210, max: 390, kind: 'peak' },
      trees: { rock: 0x3e543f, snow: null, count: 11, min: 135, max: 260, kind: 'ridge' },
    }
    const prof = profiles[theme.distance] || profiles.trees

    // Low perimeter foothills (skipped on open-sea beach islands so the ocean horizon stays clean).
    if (prof.kind !== 'island') {
      const hillGeo = new THREE.ConeGeometry(1, 1, 14, 3)
      const hPos = hillGeo.attributes.position
      for (let i = 0; i < hPos.count; i++) {
        const x = hPos.getX(i)
        const y = hPos.getY(i)
        const z = hPos.getZ(i)
        const radNoise = 1 + Math.sin(Math.atan2(z, x) * 5) * 0.14 + Math.cos(y * 3 + x * 2) * 0.08
        hPos.setX(i, x * radNoise)
        hPos.setZ(i, z * radNoise)
      }
      hillGeo.computeVertexNormals()
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + (rng() - 0.5) * 0.25
        const dist = 540 + rng() * 240
        const s = 110 + rng() * 140
        const hill = new THREE.Mesh(
          hillGeo,
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(prof.rock).lerp(new THREE.Color(theme.ground2), 0.45).offsetHSL(0, -0.05, (rng() - 0.5) * 0.08),
            roughness: 1,
          })
        )
        hill.position.set(Math.cos(a) * dist, s * 0.06 - 24, Math.sin(a) * dist)
        hill.scale.set(s * (1.25 + rng() * 0.7), s * (0.36 + rng() * 0.22), s * (1.25 + rng() * 0.7))
        hill.rotation.y = rng() * Math.PI * 2
        group.add(hill)
      }
    }

    for (let i = 0; i < prof.count; i++) {
      const a = (i / prof.count) * Math.PI * 2 + rng() * 0.35
      const dist = prof.kind === 'island' ? 880 + rng() * 440 : 800 + rng() * 440
      const height = prof.min + rng() * (prof.max - prof.min)
      const radius = height * (prof.kind === 'mesa' ? 1.45 : prof.kind === 'island' ? 1.85 : 1.15 + rng() * 0.55)
      const m = this.makeMountain(rng, radius, height, prof.rock, prof.snow, prof.kind)
      m.position.set(Math.cos(a) * dist, prof.kind === 'island' ? -8 : -44, Math.sin(a) * dist)
      m.rotation.y = rng() * Math.PI * 2
      group.add(m)

      if (prof.kind === 'caldera' && i < 3) {
        const glow = new THREE.Mesh(
          new THREE.CircleGeometry(radius * 0.16, 16),
          new THREE.MeshBasicMaterial({ color: 0xff6b24 })
        )
        glow.rotation.x = -Math.PI / 2
        glow.position.set(m.position.x, height * 0.84 - 16, m.position.z)
        group.add(glow)

        // Drifting dark volcanic smoke plume rising out of the caldera.
        for (let k = 0; k < 4; k++) {
          const puff = new THREE.Mesh(
            new THREE.IcosahedronGeometry(radius * (0.1 + k * 0.04), 1),
            new THREE.MeshStandardMaterial({
              color: 0x3b3032,
              roughness: 1,
              transparent: true,
              opacity: 0.42 - k * 0.08,
              depthWrite: false,
            })
          )
          puff.position.set(m.position.x, height * 0.9 + k * 34, m.position.z)
          group.add(puff)
          this.smokePlumes.push({
            mesh: puff,
            baseX: m.position.x,
            baseY: height * 0.9 - 10,
            baseZ: m.position.z,
            phase: i * 1.9 + k * 0.25,
            span: 170,
          })
        }
      }
    }

    this.group.add(group)
  }

  /** Sculpted distant landmark: sharp ridged peak, stratified mesa, caldera, or coastal island. */
  makeMountain(rng, radius, height, rockColor, snowColor, kind = 'peak') {
    const geo = new THREE.CylinderGeometry(
      kind === 'mesa' ? 0.56 : kind === 'caldera' ? 0.2 : kind === 'island' ? 0.34 : 0.05,
      1.0,
      1.0,
      36,
      14,
      false
    )
    geo.translate(0, 0.5, 0)
    const pos = geo.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const rock = new THREE.Color(rockColor)
    const strata = new THREE.Color(rockColor).offsetHSL(0.015, 0.08, 0.14)
    const beachCol = new THREE.Color(0xe6cf93)
    const snow = snowColor != null ? new THREE.Color(snowColor) : null
    const c = new THREE.Color()
    const seed = rng() * 12

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const ang = Math.atan2(z, x)
      const ridge =
        1 +
        Math.sin(ang * 4 + seed) * 0.18 +
        Math.cos(ang * 7 - seed * 1.3 + y * 3.1) * 0.11 +
        Math.abs(Math.sin(ang * 5 - y * 2.2)) * 0.12
      const flare = 1 + Math.pow(1 - y, 2.2) * (kind === 'island' ? 0.55 : 0.32)
      const yOffset =
        kind === 'caldera' && y > 0.92 && Math.hypot(x, z) < 0.16
          ? -0.08
          : kind === 'mesa'
          ? 0
          : Math.sin(ang * 6 + seed) * 0.03 * y
      pos.setXYZ(i, x * radius * ridge * flare, (y + yOffset) * height, z * radius * ridge * flare)

      c.copy(rock)
      if (kind === 'mesa') {
        const band = Math.sin(y * 28 + seed) * 0.5 + 0.5
        c.lerp(strata, band * 0.65)
      } else if (kind === 'island') {
        if (y < 0.16) c.copy(beachCol)
        else c.lerp(strata, y * 0.25)
      } else if (kind === 'caldera') {
        c.offsetHSL(0, 0, Math.sin(y * 14 + seed) * 0.05)
        if (y > 0.86) c.lerp(new THREE.Color(0xff5a1f), clamp((y - 0.86) / 0.14, 0, 1) * 0.55)
      } else {
        c.offsetHSL((rng() - 0.5) * 0.02, 0, Math.sin(y * 16 + seed) * 0.06)
        if (snow) {
          const snowLine = 0.52 + Math.sin(ang * 5 + seed) * 0.09
          c.lerp(snow, clamp((y - snowLine) / 0.14, 0, 1))
        }
      }
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.02 }))
  }

  _legacyDistant() {
    const theme = this.theme
    const rng = mulberry32(4242)
    const dummy = new THREE.Object3D()
    const items = []

    if (theme.distance === 'volcano') {
      for (let i = 0; i < 3; i++) {
        const ang = rng() * Math.PI * 2
        const dist = 420 + rng() * 260
        const s = 90 + rng() * 70
        items.push({
          geo: 'cone',
          x: Math.cos(ang) * dist,
          z: Math.sin(ang) * dist,
          s,
          color: 0x4a3230,
          top: 0xff5a1f,
        })
      }
    } else if (theme.distance === 'mesas') {
      for (let i = 0; i < 7; i++) {
        const ang = rng() * Math.PI * 2
        const dist = 380 + rng() * 320
        const h = 40 + rng() * 60
        items.push({ geo: 'cyl', x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, s: h, color: 0xb5794a })
      }
    } else if (theme.distance === 'islands') {
      for (let i = 0; i < 5; i++) {
        const ang = rng() * Math.PI * 2
        const dist = 480 + rng() * 420
        items.push({ geo: 'cone', x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, s: 50 + rng() * 50, color: 0x2f8f5a })
      }
    } else if (theme.distance === 'peaks') {
      for (let i = 0; i < 8; i++) {
        const ang = rng() * Math.PI * 2
        const dist = 430 + rng() * 360
        items.push({
          geo: 'cone',
          x: Math.cos(ang) * dist,
          z: Math.sin(ang) * dist,
          s: 90 + rng() * 130,
          color: i % 2 === 0 ? 0xe8f3ff : 0xc3d6e8,
        })
      }
    } else {
      for (let i = 0; i < 40; i++) {
        const ang = rng() * Math.PI * 2
        const dist = 260 + rng() * 160
        items.push({ geo: 'cone', x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, s: 16 + rng() * 18, color: 0x1f5a2c })
      }
    }

    for (const it of items) {
      let mesh
      if (it.geo === 'cone') {
        mesh = new THREE.Mesh(
          new THREE.ConeGeometry(1, 1, 7),
          new THREE.MeshStandardMaterial({ color: it.color, roughness: 1, flatShading: true })
        )
        mesh.scale.set(it.s * 1.6, it.s, it.s * 1.6)
      } else {
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(1, 1, 1, 8, 1, false),
          new THREE.MeshStandardMaterial({ color: it.color, roughness: 1, flatShading: true })
        )
        mesh.scale.set(it.s * 1.5, it.s, it.s * 1.5)
      }
      mesh.position.set(it.x, it.geo === 'cone' ? it.s * 0.45 : it.s * 0.45, it.z)
      if (it.top) {
        const glow = new THREE.Mesh(
          new THREE.ConeGeometry(it.s * 0.22, it.s * 0.28, 7),
          new THREE.MeshBasicMaterial({ color: it.top })
        )
        glow.position.set(it.x, it.s * 0.9, it.z)
        this.group.add(glow)
      }
      this.group.add(mesh)
    }
  }

  update(dt, time, sunDir, simTime = null) {
    this.time += dt
    const hTime = simTime != null ? simTime : this.time
    if (this.shoreMat) {
      this.shoreMat.uniforms.uTime.value = time
    }
    if (this.smokePlumes && this.smokePlumes.length) {
      for (const sp of this.smokePlumes) {
        const cycle = (time * 0.06 + sp.phase) % 1
        sp.mesh.position.set(
          sp.baseX + cycle * 65 + Math.sin(time * 0.35 + sp.phase * 4) * 14,
          sp.baseY + cycle * sp.span,
          sp.baseZ + cycle * 28
        )
        const sc = 0.8 + cycle * 1.9
        sp.mesh.scale.setScalar(sc)
        sp.mesh.material.opacity = Math.sin(cycle * Math.PI) * 0.4
      }
    }
    if (this.waters) {
      for (const w of this.waters) {
        const m = w.mesh.material
        if (w.reflect) {
          m.uniforms.time.value += dt * w.speed
          if (sunDir) m.uniforms.sunDirection.value.copy(sunDir)
        } else {
          if (m.map) {
            m.map.offset.x = time * 0.006
            m.map.offset.y = time * 0.004
          }
          if (m.normalMap) {
            m.normalMap.offset.x = time * 0.02
            m.normalMap.offset.y = time * 0.014
          }
        }
      }
    }
    for (const box of this.itemBoxes) {
      if (box.active) {
        box.mesh.rotation.y += dt * 1.6
        box.mesh.rotation.x = Math.sin(time * 1.4 + box.idx) * 0.25
        box.mesh.position.y = this.centers[box.idx].y + 1.6 + Math.sin(time * 2 + box.idx) * 0.22
      }
    }
    for (const pad of this.boostPads) {
      pad.mesh.material.opacity = 0.65 + Math.sin(time * 4 + pad.idx) * 0.25
    }
    for (const h of this.hazards) {
      const st = evaluateHazardState(h, hTime)
      h.lat = st.lat
      const p = this.samplePos(h.idx, st.lat)
      if (h.kind === 'ash_vent') {
        h.mesh.position.set(p.x, p.y, p.z)
        if (h.warnRing) {
          h.warnRing.material.color.setHex(st.active ? 0xff2200 : st.telegraphed ? 0xffbb22 : 0x6b5a4e)
          h.warnRing.material.opacity = st.active ? 0.95 : st.telegraphed ? 0.45 + Math.sin(hTime * 18) * 0.35 : 0.25
        }
        if (h.plume) {
          h.plume.visible = st.active
          if (st.active) h.plume.scale.set(1, 0.8 + Math.sin(hTime * 24) * 0.28, 1)
        }
      } else if (h.kind === 'rolling_log') {
        h.mesh.position.set(p.x, p.y + 0.78, p.z)
        h.mesh.rotation.x += dt * 4.2
      } else {
        h.mesh.position.set(p.x, p.y + 1 + Math.abs(Math.sin(this.time * 3 + h.phase)) * 0.5, p.z)
        h.mesh.rotation.y += dt * 1.2
        h.mesh.rotation.z += dt * 0.8
      }
    }
  }
}

export function buildSky(theme, manualGamma = false) {
  const uniforms = {
    topColor: { value: new THREE.Color(theme.skyTop) },
    bottomColor: { value: new THREE.Color(theme.skyBottom) },
    fogColor: { value: new THREE.Color(theme.fog) },
    offset: { value: 40 },
    exponent: { value: 0.38 },
    sunDir: { value: new THREE.Vector3(0.42, 0.52, 0.74).normalize() },
    sunColor: { value: new THREE.Color(theme.sun) },
    sunPower: { value: theme.prop === 'dead' ? 0.55 : 1 },
    encodeGamma: { value: manualGamma ? 1 : 0 },
    starOpacity: { value: 0 },
    moonDir: { value: new THREE.Vector3(-0.4, 0.6, -0.5).normalize() },
    uCloudTime: { value: 0 },
    uCloudCover: { value: theme.prop === 'dead' ? 0.58 : 0.42 },
    uCloudLit: { value: new THREE.Color(0xffffff) },
    uCloudShadow: { value: new THREE.Color(0x7c97b8) },
    uFlash: { value: 0 },
    uTime: { value: 0 },
  }
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(2000, 40, 24),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 fogColor;
        uniform float offset;
        uniform float exponent;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        uniform float sunPower;
        uniform float encodeGamma;
        uniform float starOpacity;
        uniform vec3 moonDir;
        uniform float uCloudTime;
        uniform float uCloudCover;
        uniform vec3 uCloudLit;
        uniform vec3 uCloudShadow;
        uniform float uFlash;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p = m * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y + 0.02, 0.0, 1.0);
          float t = pow(h, exponent);
          vec3 col = mix(bottomColor, topColor, t);

          // Rayleigh/Mie horizon haze band
          float horizonGlow = exp(-abs(d.y) * 9.0);
          col = mix(col, mix(bottomColor, fogColor, 0.45), horizonGlow * 0.55);

          // Sun disc + warm atmospheric forward scattering
          float sd = max(dot(d, sunDir), 0.0);
          float disc = pow(sd, 1600.0) * 2.4;
          float halo = pow(sd, 24.0) * 0.28 + pow(sd, 5.0) * 0.09;
          col += sunColor * (disc + halo) * sunPower * (1.0 - starOpacity * 0.8);

          // Single haloed moon at night
          float md = max(dot(d, normalize(vec3(moonDir.x, max(moonDir.y, 0.22), moonDir.z))), 0.0);
          float moonDisc = smoothstep(0.9990, 0.9994, md) * 1.45;
          float moonHalo = pow(md, 90.0) * 0.16;
          col += vec3(0.86, 0.92, 1.0) * (moonDisc + moonHalo) * starOpacity * (1.0 - smoothstep(0.55, 0.95, uCloudCover) * 0.8);

          // Procedural dual-layer FBM volumetric-style clouds (zero extra draw calls)
          if (d.y > 0.008) {
            vec2 uv1 = d.xz / (d.y + 0.12);
            vec2 drift1 = vec2(uCloudTime * 0.022, uCloudTime * 0.01);
            float base1 = fbm(uv1 * 0.85 + drift1);
            float shape1 = fbm(uv1 * 2.0 - drift1 * 0.45 + vec2(3.1, 1.7));
            float field = base1 * 0.7 + shape1 * 0.3;
            float lo = 0.49 - (uCloudCover - 0.4) * 0.28;
            float hi = lo + 0.17;
            float density = smoothstep(lo, hi, field);

            // Sample offset toward sun for crisp sunlit tops & distinct cool cloud undersides
            vec2 sunStep = sunDir.xz * 0.13;
            float baseLit = fbm(uv1 * 0.85 + drift1 + sunStep);
            float lit = clamp(0.38 + (base1 - baseLit) * 4.2 + pow(sd, 6.0) * 0.42, 0.0, 1.0);
            vec3 cCol = mix(uCloudShadow, uCloudLit, lit);
            cCol += sunColor * pow(sd, 10.0) * 0.35 * (1.0 - density * 0.45) * sunPower;

            // High wispy cirrus layer
            vec2 uv2 = d.xz / (d.y + 0.24);
            float cirrus = smoothstep(0.47, 0.72, fbm(uv2 * 1.45 + vec2(uCloudTime * 0.008, -uCloudTime * 0.006)));
            float horizonFade = smoothstep(0.008, 0.09, d.y);
            col = mix(col, mix(uCloudLit, bottomColor, 0.12), cirrus * 0.34 * horizonFade * (1.0 - starOpacity * 0.65));
            col = mix(col, cCol, density * 0.96 * horizonFade);
          }

          // Storm lightning flash illumination
          col += vec3(0.75, 0.85, 1.0) * uFlash * 0.65;

          // Blend lowest horizon band into fog to eliminate terrain-sky seam
          col = mix(fogColor, col, smoothstep(-0.04, 0.07, d.y));

          vec3 outc = max(col, 0.0);
          outc = mix(outc, pow(min(outc, vec3(1.0)), vec3(0.4545)), encodeGamma);
          gl_FragColor = vec4(outc, 1.0);
        }
      `,
    })
  )
  sky.frustumCulled = false
  return sky
}
