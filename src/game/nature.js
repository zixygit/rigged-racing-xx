import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { mulberry32, clamp } from './utils.js'
import * as TEX from './textures.js'
import { loadPBRSet } from './assets.js'

const Y = new THREE.Vector3(0, 1, 0)
const _col = new THREE.Color()

/** Wind sway shared by every plant material. */
function addWind(material, uniforms, mode = 'leaf') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime
    shader.uniforms.uWind = uniforms.uWind
    shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + shader.vertexShader
    const body =
      mode === 'grass'
        ? `float hh = clamp(position.y, 0.0, 1.0);
           transformed.x += gust * uWind * 0.17 * hh * hh;
           transformed.z += gust * uWind * 0.11 * hh * hh;`
        : `transformed.x += gust * uWind * 0.075;
           transformed.z += gust * uWind * 0.055;`
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 wPos = vec3(0.0);
      #endif
      float phase = wPos.x * 0.21 + wPos.z * 0.17;
      float gust = sin(uTime * 1.35 + phase) * 0.6 + sin(uTime * 2.7 + phase * 1.6) * 0.4;
      ${body}`
    )
  }
  material.customProgramCacheKey = () => 'nature-wind-' + mode
  return material
}

function mat(pos, quat, scale) {
  return new THREE.Matrix4().compose(pos, quat, scale)
}

function eulerM(pos, rx, ry, rz, sx, sy, sz) {
  return mat(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz))
}

function dirM(pos, dir, sx, sy, sz) {
  const q = new THREE.Quaternion().setFromUnitVectors(Y, dir.clone().normalize())
  return mat(pos, q, new THREE.Vector3(sx, sy, sz))
}

/** Trunk with a slight natural curve and root flare. */
function trunkGeometry() {
  const geo = new THREE.CylinderGeometry(0.42, 0.78, 1, 10, 8, false)
  geo.translate(0, 0.5, 0)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    const bend = Math.sin(y * Math.PI * 0.9) * 0.06 + y * y * 0.05
    pos.setX(i, pos.getX(i) + bend)
    // Root flare at the bottom.
    if (y < 0.06) {
      const f = 1 + (0.06 - y) * 3.2
      pos.setX(i, pos.getX(i) * f)
      pos.setZ(i, pos.getZ(i) * f)
    }
  }
  geo.computeVertexNormals()
  return geo
}

function upNormals(geo) {
  const n = geo.attributes.normal
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0)
  n.needsUpdate = true
  return geo
}

function crossedPlanes(w = 1, h = 1) {
  const a = new THREE.PlaneGeometry(w, h)
  const b = a.clone()
  b.rotateY(Math.PI / 2)
  return upNormals(mergeGeometries([a, b]))
}

/** A round clump of leaf cards: reads as foliage, not as a flat sprite. */
function leafPuffGeometry(count = 9, radius = 0.5) {
  const parts = []
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  for (let i = 0; i < count; i++) {
    const p = new THREE.PlaneGeometry(0.78, 0.78)
    e.set(Math.random() * Math.PI, Math.random() * Math.PI * 2, Math.random() * Math.PI)
    q.setFromEuler(e)
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(
        (Math.random() - 0.5) * radius * 2.2,
        (Math.random() - 0.5) * radius * 1.6 + radius * 0.35,
        (Math.random() - 0.5) * radius * 2.2
      ),
      q,
      new THREE.Vector3(1, 1, 1)
    )
    p.applyMatrix4(m)
    parts.push(p)
  }
  return upNormals(mergeGeometries(parts))
}

function grassTuft() {
  const parts = []
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(0.7, 1)
    p.translate(0, 0.5, 0)
    p.rotateY((i / 3) * Math.PI)
    parts.push(p)
  }
  return upNormals(mergeGeometries(parts))
}

/** A single palm frond, curved downward. */
function frondGeometry() {
  const geo = new THREE.PlaneGeometry(0.55, 1, 1, 6)
  geo.translate(0, 0.5, 0)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    pos.setZ(i, pos.getZ(i) - y * y * 0.45)
    pos.setX(i, pos.getX(i) * (1 - y * 0.5))
  }
  geo.computeVertexNormals()
  return upNormals(geo)
}

function rockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 2)
  const pos = geo.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const n =
      Math.sin(v.x * 3.1 + 1.2) * Math.cos(v.y * 2.7) * 0.16 +
      Math.sin(v.z * 4.3) * 0.1 +
      Math.cos(v.y * 5.1 + v.x * 2.2) * 0.06
    v.multiplyScalar(1 + n)
    v.y *= 0.78
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  return geo
}

export class Nature {
  constructor(track, theme, quality) {
    this.track = track
    this.theme = theme
    this.q = quality || { particles: 1 }
    this.group = new THREE.Group()
    this.group.name = 'nature'
    this.groundY = -0.32
    this.wind = { uTime: { value: 0 }, uWind: { value: 1 } }
    this.birds = []
    this.butterflies = []
    this.density = clamp(this.q.particles ?? 1, 0.35, 1.5)
    this.rng = mulberry32(9001 + String(track.def.id).length * 613 + (theme.prop || '').length * 97)
  }

  build() {
    this.buildTrees()
    this.buildGroundCover()
    this.buildBirdsAndButterflies()
    return this.group
  }

  /* ---------------------------------------------------------------- props */

  clearOfRoad(p, margin = 6) {
    const idx = this.track.nearestIndex(p)
    const c = this.track.centers[idx]
    return Math.hypot(p.x - c.x, p.z - c.z) > this.track.halfWidth + margin
  }

  scatter(count, { minR = 20, maxR = 480, margin = 7 } = {}) {
    const rng = this.rng
    const out = []
    let guard = 0
    while (out.length < count && guard++ < count * 10) {
      const a = rng() * Math.PI * 2
      const r = minR + Math.sqrt(rng()) * (maxR - minR)
      const p = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)
      if (Math.abs(p.x) > 540 || Math.abs(p.z) > 540) continue
      if (!this.clearOfRoad(p, margin)) continue
      p.y = this.groundY + (rng() - 0.5) * 0.12
      out.push(p)
    }
    return out
  }

  corridor(step, latMin, latMax, chance = 0.6) {
    const rng = this.rng
    const out = []
    const margin = Math.max(0.5, Math.min(latMin, 3.0))
    for (let i = 0; i < this.track.N; i += step) {
      for (const side of [-1, 1]) {
        if (rng() > chance) continue
        const lat = side * (this.track.halfWidth + latMin + rng() * (latMax - latMin))
        const p = this.track.samplePos(i, lat)
        if (Math.abs(p.x) > 540 || Math.abs(p.z) > 540) continue
        if (!this.clearOfRoad(p, margin)) continue
        p.y = this.groundY + (rng() - 0.5) * 0.15
        out.push(p)
      }
    }
    return out
  }

  leafColor(rng, palette, sat = 0.14, lig = 0.14) {
    const c = new THREE.Color(palette[Math.floor(rng() * palette.length)] ?? 0x3f8a3a)
    c.offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * sat, (rng() - 0.5) * lig)
    return c.getHex()
  }

  /* ---------------------------------------------------------------- trees */

  buildTrees() {
    const theme = this.theme
    const rng = this.rng
    const L = { trunk: [], branch: [], broad: [], needle: [], frond: [], nut: [], shadow: [] }
    const palette = theme.foliage
    const trunkTint = theme.trunk

    const kindForProp = {
      palm: ['palm', 'palm', 'broad', 'palm'],
      pine: ['fir', 'fir', 'fir', 'birch'],
      jungle: ['jungle', 'jungle', 'broad', 'palm'],
      cactus: ['cactus', 'cactus', 'acacia', 'cactus'],
      dead: ['snag', 'snag', 'snag', 'acacia'],
    }
    const kinds = kindForProp[theme.prop] || ['broad', 'broad', 'fir', 'birch']

    const near = this.corridor(6, 2.5, 30, 0.75)
    const far = this.scatter(Math.round(210 * this.density), { minR: 30, maxR: 520, margin: 9 })
    const spots = near.concat(far)
    // Keep a natural mix: dense at the edges, thinner in the open.
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[spots[i], spots[j]] = [spots[j], spots[i]]
    }

    for (const p of spots) {
      const kind = kinds[Math.floor(rng() * kinds.length)]
      const scale = 0.75 + rng() * 0.75
      this.plant(kind, p, scale, rng, L, palette, trunkTint)
      const shade = 2.6 + rng() * 2.6 * scale
      L.shadow.push({
        m: eulerM(new THREE.Vector3(p.x, this.groundY + 0.03, p.z), -Math.PI / 2, 0, 0, shade, shade, 1),
      })
    }

    // ------------------------------------------------------------ materials
    const bark = TEX.barkTextures(trunkTint)
    const barkMat = new THREE.MeshStandardMaterial({
      map: bark.map,
      normalMap: bark.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.94,
      metalness: 0,
    })
    loadPBRSet('bark', [1, 2]).then((set) => {
      if (!set || this.track.disposed) return
      if (set.map) barkMat.map = set.map
      if (set.normalMap) {
        barkMat.normalMap = set.normalMap
        barkMat.normalScale.set(1.0, 1.0)
      }
      if (set.roughnessMap) barkMat.roughnessMap = set.roughnessMap
      barkMat.needsUpdate = true
    })

    const broadTex = TEX.leafAtlas('broad')
    const broadMat = addWind(
      new THREE.MeshStandardMaterial({
        map: broadTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.72,
        metalness: 0,
      }),
      this.wind,
      'leaf'
    )
    const needleTex = TEX.leafAtlas('needle')
    const needleMat = addWind(
      new THREE.MeshStandardMaterial({
        map: needleTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.8,
        metalness: 0,
      }),
      this.wind,
      'leaf'
    )
    const frondTex = TEX.leafAtlas('frond')
    const frondMat = addWind(
      new THREE.MeshStandardMaterial({
        map: frondTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.7,
        metalness: 0,
      }),
      this.wind,
      'leaf'
    )

    const leafDepth = (tex) =>
      new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.45 })

    this.addInstanced(
      L.shadow,
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: TEX.softShadowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      { cast: false, receive: false }
    )
    this.addInstanced(L.trunk, trunkGeometry(), barkMat, { depth: null })
    this.addInstanced(L.branch, (() => {
      const g = new THREE.CylinderGeometry(0.045, 0.11, 1, 6)
      g.translate(0, 0.5, 0)
      return g
    })(), barkMat)
    this.addInstanced(L.broad, leafPuffGeometry(9, 0.5), broadMat, { depth: leafDepth(broadTex) })
    this.addInstanced(L.needle, leafPuffGeometry(7, 0.5), needleMat, { depth: leafDepth(needleTex) })
    this.addInstanced(L.frond, frondGeometry(), frondMat, { depth: leafDepth(frondTex) })
    this.addInstanced(
      L.nut,
      new THREE.SphereGeometry(0.16, 8, 6),
      new THREE.MeshStandardMaterial({ color: theme.prop === 'palm' ? 0x5a4023 : 0x8a6a2a, roughness: 0.8 })
    )
  }

  plant(kind, p, s, rng, L, palette, trunkTint) {
    const base = new THREE.Vector3(p.x, p.y, p.z)
    const leaf = () => this.leafColor(rng, palette)
    const bark = () => {
      const c = new THREE.Color(trunkTint)
      if (kind === 'birch') c.set(0xd8d6c8)
      if (kind === 'cactus') c.set(0x4f7a3a)
      if (kind === 'snag') c.set(0x2a2420)
      c.offsetHSL(0, (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.09)
      return c.getHex()
    }

    if (kind === 'broad' || kind === 'jungle' || kind === 'birch') {
      const tall = kind === 'jungle' ? 1.5 : 1
      const h = (5.4 + rng() * 4.6) * s * tall
      const r = (0.3 + h * 0.028) * (kind === 'jungle' ? 1.2 : 1)
      const lean = (rng() - 0.5) * 0.1
      L.trunk.push({ m: eulerM(base, lean, rng() * 6.28, lean * 0.6, r / 0.6, h, r / 0.6), c: bark() })
      const crownY = h * (kind === 'jungle' ? 0.64 : 0.6)
      const crownR = h * (kind === 'jungle' ? 0.4 : 0.44)
      const branches = 3 + Math.floor(rng() * 3)
      for (let i = 0; i < branches; i++) {
        const a = rng() * 6.28
        const y0 = h * (0.45 + rng() * 0.28)
        const len = crownR * (1 + rng() * 0.6)
        const tilt = 0.6 + rng() * 0.45
        const dir = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt))
        L.branch.push({
          m: dirM(new THREE.Vector3(base.x, base.y + y0, base.z), dir, r * 0.55, len, r * 0.55),
          c: bark(),
        })
        if (kind === 'jungle') {
          // Hanging vines.
          const vlen = 1.4 + rng() * 3.2
          const end = new THREE.Vector3(base.x, base.y + y0, base.z).addScaledVector(dir, len)
          L.branch.push({
            m: dirM(end, new THREE.Vector3((rng() - 0.5) * 0.3, -1, (rng() - 0.5) * 0.3), 0.06, vlen, 0.06),
            c: 0x3c5a2c,
          })
        }
      }
      const clusters = Math.round((kind === 'jungle' ? 26 : 20) + rng() * 14)
      for (let i = 0; i < clusters; i++) {
        const a = rng() * 6.28
        const rr = Math.sqrt(rng()) * crownR
        const y = crownY + (rng() - 0.45) * crownR * (kind === 'jungle' ? 1.15 : 0.95)
        const size = (1.8 + rng() * 1.5) * s * (kind === 'jungle' ? 1.35 : 1.05)
        L.broad.push({
          m: eulerM(
            new THREE.Vector3(base.x + Math.cos(a) * rr, base.y + y, base.z + Math.sin(a) * rr),
            (rng() - 0.5) * 0.7,
            rng() * 6.28,
            (rng() - 0.5) * 0.5,
            size,
            size * (0.85 + rng() * 0.3),
            size
          ),
          c: leaf(),
        })
      }
      return
    }

    if (kind === 'fir') {
      const h = (6 + rng() * 5.5) * s
      const r = (0.24 + h * 0.02) * 1.1
      L.trunk.push({ m: eulerM(base, (rng() - 0.5) * 0.04, rng() * 6.28, 0, r / 0.6, h, r / 0.6), c: bark() })
      const whorls = 7 + Math.floor(rng() * 3)
      const top = h * 0.98
      const bottom = h * 0.18
      for (let w = 0; w < whorls; w++) {
        const t = w / (whorls - 1)
        const y = bottom + (top - bottom) * t
        const rad = (1 - t) * h * 0.3 + 0.4
        const n = 3 + Math.floor(rng() * 3)
        for (let i = 0; i < n; i++) {
          const a = rng() * 6.28 + w
          const size = (1.15 + rng() * 0.9) * s * (1 - t * 0.45) * 1.5
          L.needle.push({
            m: eulerM(
              new THREE.Vector3(base.x + Math.cos(a) * rad, base.y + y, base.z + Math.sin(a) * rad),
              (rng() - 0.5) * 0.6,
              rng() * 6.28,
              (rng() - 0.5) * 0.4,
              size,
              size,
              size
            ),
            c: this.leafColor(rng, palette, 0.1, 0.12),
          })
        }
      }
      // Tip.
      const tipSize = 1.3 * s
      L.needle.push({
        m: eulerM(new THREE.Vector3(base.x, base.y + h, base.z), 0, rng() * 6.28, 0, tipSize, tipSize * 1.3, tipSize),
        c: this.leafColor(rng, palette),
      })
      return
    }

    if (kind === 'palm') {
      const h = (3.9 + rng() * 3.4) * s
      const r = (0.27 + h * 0.018) * 1.2
      const lean = (rng() - 0.5) * 0.4
      L.trunk.push({ m: eulerM(base, lean * 0.7, rng() * 6.28, lean, r / 0.6, h, r / 0.6), c: bark() })
      const topX = base.x + Math.sin(lean) * h * 0.5
      const topZ = base.z + Math.cos(lean) * h * 0.06
      const top = new THREE.Vector3(topX, base.y + h, topZ)
      const n = 13 + Math.floor(rng() * 5)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng() * 0.35
        const tilt = 1.25 + rng() * 0.85
        const q = new THREE.Quaternion()
          .setFromEuler(new THREE.Euler(tilt, 0, 0))
          .premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)))
        L.frond.push({
          m: mat(top, q, new THREE.Vector3(1.9 + rng() * 0.9, 3.1 + rng() * 1.6, 1)),
          c: this.leafColor(rng, palette, 0.12, 0.16),
        })
      }
      // Crown clump hides the join between fronds.
      for (let k = 0; k < 3; k++) {
        L.broad.push({
          m: eulerM(
            new THREE.Vector3(top.x + (rng() - 0.5) * 0.3, top.y + 0.05, top.z + (rng() - 0.5) * 0.3),
          0,
          rng() * 6.28,
          0,
          0.9 + rng() * 0.5,
          0.7,
          0.9 + rng() * 0.5
        ),
          c: this.leafColor(rng, palette),
        })
      }
      const nuts = 3 + Math.floor(rng() * 4)
      for (let i = 0; i < nuts; i++) {
        const a = rng() * 6.28
        L.nut.push({
          m: mat(
            new THREE.Vector3(top.x + Math.cos(a) * 0.2, top.y - 0.25, top.z + Math.sin(a) * 0.2),
            new THREE.Quaternion(),
            new THREE.Vector3(1, 1, 1)
          ),
        })
      }
      return
    }

    if (kind === 'cactus') {
      const h = (2.2 + rng() * 2.6) * s
      const r = 0.4 + rng() * 0.16
      L.trunk.push({ m: eulerM(base, 0, rng() * 6.28, 0, r / 0.6, h, r / 0.6), c: bark() })
      const arms = 1 + Math.floor(rng() * 3)
      for (let i = 0; i < arms; i++) {
        const a = rng() * 6.28
        const y0 = h * (0.35 + rng() * 0.4)
        const len = 0.8 + rng() * 1.2
        const dir = new THREE.Vector3(Math.cos(a), 0.35, Math.sin(a))
        L.branch.push({
          m: dirM(new THREE.Vector3(base.x, base.y + y0, base.z), dir, r * 0.7, len, r * 0.7),
          c: bark(),
        })
        const tip = new THREE.Vector3(base.x, base.y + y0, base.z).addScaledVector(dir.clone().normalize(), len)
        L.branch.push({ m: dirM(tip, new THREE.Vector3(0, 1, 0), r * 0.7, 0.9, r * 0.7), c: bark() })
      }
      return
    }

    if (kind === 'acacia') {
      const h = (2.6 + rng() * 2.2) * s
      const r = 0.26 + h * 0.03
      L.trunk.push({ m: eulerM(base, 0, rng() * 6.28, (rng() - 0.5) * 0.2, r / 0.6, h, r / 0.6), c: bark() })
      const clusters = 8 + Math.floor(rng() * 6)
      for (let i = 0; i < clusters; i++) {
        const a = rng() * 6.28
        const rr = Math.sqrt(rng()) * h * 0.85
        const size = (1.4 + rng() * 1.1) * s
        L.broad.push({
          m: eulerM(
            new THREE.Vector3(base.x + Math.cos(a) * rr, base.y + h + (rng() - 0.7) * 0.5, base.z + Math.sin(a) * rr),
            (rng() - 0.5) * 0.25,
            rng() * 6.28,
            0,
            size,
            size * 0.55,
            size
          ),
          c: this.leafColor(rng, palette),
        })
      }
      return
    }

    // Dead snag: bare, charred trunk with broken branches.
    const h = (4.5 + rng() * 5) * s
    const r = (0.24 + h * 0.02) * 1.1
    L.trunk.push({ m: eulerM(base, (rng() - 0.5) * 0.16, rng() * 6.28, (rng() - 0.5) * 0.16, r / 0.6, h, r / 0.6), c: bark() })
    const branches = 3 + Math.floor(rng() * 4)
    for (let i = 0; i < branches; i++) {
      const a = rng() * 6.28
      const y0 = h * (0.35 + rng() * 0.55)
      const len = h * (0.18 + rng() * 0.25)
      const tilt = 0.7 + rng() * 0.7
      const dir = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt))
      L.branch.push({
        m: dirM(new THREE.Vector3(base.x, base.y + y0, base.z), dir, r * 0.5, len, r * 0.5),
        c: bark(),
      })
    }
  }

  /* ------------------------------------------------------------ ground */

  buildGroundCover() {
    const theme = this.theme
    const rng = this.rng
    const palette = theme.foliage
    const grassTex = TEX.grassTexture()
    const grassMat = addWind(
      new THREE.MeshStandardMaterial({
        map: grassTex,
        alphaTest: 0.33,
        side: THREE.DoubleSide,
        roughness: 0.88,
        metalness: 0,
      }),
      this.wind,
      'grass'
    )
    const flowerTex = TEX.flowerTexture()
    const flowerMat = addWind(
      new THREE.MeshStandardMaterial({
        map: flowerTex,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.75,
      }),
      this.wind,
      'grass'
    )
    this.flowerMat = flowerMat
    const broadTex = TEX.leafAtlas('broad')
    const bushMat = addWind(
      new THREE.MeshStandardMaterial({
        map: broadTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.8,
      }),
      this.wind,
      'leaf'
    )

    // Grass tufts: dense near the road, thinner further out.
    const grass = []
    const nearGrass = this.corridor(2, 0.6, 22, 0.85)
    const perPoint = Math.max(2, Math.round(4 * this.density))
    for (const p of nearGrass) {
      for (let i = 0; i < perPoint; i++) {
        const a = rng() * 6.28
        const rr = rng() * 2.6
        const size = 0.45 + rng() * 0.85
        grass.push({
          m: eulerM(
            new THREE.Vector3(p.x + Math.cos(a) * rr, this.groundY, p.z + Math.sin(a) * rr),
            0,
            rng() * 6.28,
            0,
            size * (0.8 + rng() * 0.5),
            size * (1.1 + rng() * 0.7),
            size * (0.8 + rng() * 0.5)
          ),
          c: this.leafColor(rng, palette, 0.16, 0.2),
        })
      }
    }
    const farGrass = this.scatter(Math.round(2200 * this.density), { minR: 20, maxR: 320, margin: 4 })
    for (const p of farGrass) {
      const size = 0.4 + rng() * 0.6
      grass.push({
        m: eulerM(p, 0, rng() * 6.28, 0, size, size * (1 + rng() * 0.5), size),
        c: this.leafColor(rng, palette, 0.16, 0.2),
      })
    }
    this.addInstanced(grass, grassTuft(), grassMat, { cast: false, receive: false })

    // Ferns and low plants.
    const frondTex = TEX.leafAtlas('frond')
    const fernMat = addWind(
      new THREE.MeshStandardMaterial({
        map: frondTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.8,
      }),
      this.wind,
      'leaf'
    )
    const ferns = []
    const fernSpots = this.scatter(Math.round(260 * this.density), { minR: 18, maxR: 320, margin: 5 })
    for (const p of fernSpots) {
      const n = 4 + Math.floor(rng() * 5)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + rng() * 0.5
        const tilt = 0.55 + rng() * 0.5
        const q = new THREE.Quaternion()
          .setFromEuler(new THREE.Euler(tilt, 0, 0))
          .premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)))
        ferns.push({
          m: mat(new THREE.Vector3(p.x, this.groundY, p.z), q, new THREE.Vector3(0.6 + rng() * 0.5, 0.7 + rng() * 0.8, 1)),
          c: this.leafColor(rng, palette, 0.1, 0.16),
        })
      }
    }
    this.addInstanced(ferns, frondGeometry(), fernMat, { cast: false })

    // Flowers.
    const flowers = []
    const flowerSpots = this.scatter(Math.round(220 * this.density), { minR: 12, maxR: 240, margin: 4 })
    for (const p of flowerSpots) {
      const n = 2 + Math.floor(rng() * 4)
      for (let i = 0; i < n; i++) {
        const a = rng() * 6.28
        const rr = rng() * 2.4
        const size = 0.3 + rng() * 0.3
        flowers.push({
          m: eulerM(
            new THREE.Vector3(p.x + Math.cos(a) * rr, this.groundY, p.z + Math.sin(a) * rr),
            0,
            rng() * 6.28,
            0,
            size,
            size * (1.2 + rng() * 0.6),
            size
          ),
          c: new THREE.Color().setHSL(rng() < 0.55 ? 0.11 : 0.85, 0.7, 0.72).getHex(),
        })
      }
    }
    this.addInstanced(flowers, crossedPlanes(1, 1), flowerMat, { cast: false })

    // Bushes: layered leaf clusters on the ground.
    const bushes = []
    const bushSpots = this.corridor(4, 1.5, 16, 0.7)
    const outerBush = this.scatter(Math.round(150 * this.density), { minR: 20, maxR: 380, margin: 5 })
    for (const p of bushSpots.concat(outerBush)) {
      const lobes = 2 + Math.floor(rng() * 4)
      const size0 = (0.8 + rng() * 1.1) * this.density * 0.8 + 0.5
      for (let k = 0; k < lobes; k++) {
        const a = rng() * 6.28
        const rr = rng() * 0.9
        const size = size0 * (0.7 + rng() * 0.6)
        bushes.push({
          m: eulerM(
            new THREE.Vector3(p.x + Math.cos(a) * rr, this.groundY + size * 0.35, p.z + Math.sin(a) * rr),
            (rng() - 0.5) * 0.4,
            rng() * 6.28,
            (rng() - 0.5) * 0.3,
            size,
            size * 0.8,
            size
          ),
          c: this.leafColor(rng, palette, 0.12, 0.12),
        })
      }
    }
    this.addInstanced(bushes, leafPuffGeometry(7, 0.45), bushMat, { cast: true })

    // Rocks and boulders.
    const rock = TEX.rockTextures(theme.rock)
    const rockMat = new THREE.MeshStandardMaterial({
      map: rock.map,
      normalMap: rock.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.95,
      metalness: 0,
    })
    loadPBRSet('rock', [2, 2]).then((set) => {
      if (!set || this.track.disposed) return
      if (set.map) rockMat.map = set.map
      if (set.normalMap) {
        rockMat.normalMap = set.normalMap
        rockMat.normalScale.set(1.05, 1.05)
      }
      if (set.roughnessMap) rockMat.roughnessMap = set.roughnessMap
      rockMat.needsUpdate = true
    })
    const rocks = []
    for (const p of this.scatter(Math.round(70 * this.density), { minR: 12, maxR: 420, margin: 4 })) {
      const s = 0.5 + Math.pow(rng(), 2) * 3.4
      rocks.push({
        m: eulerM(
          new THREE.Vector3(p.x, this.groundY + s * 0.25, p.z),
          rng() * 0.5,
          rng() * 6.28,
          rng() * 0.5,
          s,
          s * (0.6 + rng() * 0.5),
          s * (0.8 + rng() * 0.4)
        ),
        c: new THREE.Color(theme.rock).offsetHSL(0, 0, (rng() - 0.5) * 0.16).getHex(),
      })
    }
    this.addInstanced(rocks, rockGeometry(), rockMat, { cast: true })

    // Fallen leaves on the ground.
    const leafLitter = []
    for (const p of this.scatter(Math.round(600 * this.density), { minR: 12, maxR: 260, margin: 3 })) {
      const s = 0.25 + rng() * 0.4
      leafLitter.push({
        m: eulerM(
          new THREE.Vector3(p.x, this.groundY + 0.03, p.z),
          -Math.PI / 2 + (rng() - 0.5) * 0.15,
          rng() * 6.28,
          0,
          s,
          s,
          s
        ),
        c: new THREE.Color().setHSL(0.09 + rng() * 0.04, 0.6, 0.3 + rng() * 0.2).getHex(),
      })
    }
    this.addInstanced(
      leafLitter,
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({
        map: TEX.leafAtlas('broad'),
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.9,
      }),
      { cast: false }
    )
  }

  addInstanced(list, geometry, material, { cast = true, receive = true, depth = null } = {}) {
    if (!list.length) return null
    const mesh = new THREE.InstancedMesh(geometry, material, list.length)
    for (let i = 0; i < list.length; i++) {
      mesh.setMatrixAt(i, list[i].m)
      if (list[i].c != null) mesh.setColorAt(i, _col.set(list[i].c))
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.instanceMatrix.needsUpdate = true
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    if (depth && cast) mesh.customDepthMaterial = depth
    mesh.computeBoundingSphere?.()
    this.group.add(mesh)
    return mesh
  }

  /* --------------------------------------------------------- wildlife */

  buildBirdsAndButterflies() {
    const rng = this.rng
    const birdMat = new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.8, side: THREE.DoubleSide })
    const bodyGeo = new THREE.ConeGeometry(0.16, 0.9, 5)
    bodyGeo.rotateX(Math.PI / 2)
    const wingGeo = new THREE.PlaneGeometry(1.0, 0.34)
    wingGeo.translate(0.5, 0, 0)

    const birds = 5 + Math.floor(rng() * 3)
    for (let i = 0; i < birds; i++) {
      const g = new THREE.Group()
      const body = new THREE.Mesh(bodyGeo, birdMat)
      g.add(body)
      const wingL = new THREE.Mesh(wingGeo, birdMat)
      wingL.rotation.y = Math.PI
      const wingR = new THREE.Mesh(wingGeo, birdMat)
      g.add(wingL, wingR)
      g.scale.setScalar(1.1)
      const radius = 60 + rng() * 130
      const height = 34 + rng() * 42
      this.group.add(g)
      this.birds.push({
        mesh: g,
        wingL,
        wingR,
        radius,
        height,
        speed: 0.1 + rng() * 0.12,
        phase: rng() * 6.28,
        center: new THREE.Vector3((rng() - 0.5) * 220, 0, (rng() - 0.5) * 220),
        flap: 7 + rng() * 4,
      })
    }

    const flutterMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0x442200,
      emissiveIntensity: 0.4,
      roughness: 0.6,
      side: THREE.DoubleSide,
    })
    const wing = new THREE.PlaneGeometry(0.22, 0.16)
    wing.translate(0.11, 0, 0)
    const count = 10 + Math.floor(rng() * 8)
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group()
      const wl = new THREE.Mesh(wing, flutterMat)
      wl.rotation.y = Math.PI
      const wr = new THREE.Mesh(wing, flutterMat)
      g.add(wl, wr)
      const a = rng() * 6.28
      const r = 20 + rng() * 90
      this.group.add(g)
      this.butterflies.push({
        mesh: g,
        wl,
        wr,
        base: new THREE.Vector3(Math.cos(a) * r, this.groundY + 0.8 + rng() * 1.6, Math.sin(a) * r),
        phase: rng() * 6.28,
        speed: 0.5 + rng() * 0.9,
        radiusX: 2 + rng() * 4,
        radiusZ: 2 + rng() * 4,
        color: rng() < 0.5 ? 0xffd166 : rng() < 0.5 ? 0xff8ad1 : 0x9be0ff,
      })
    }
  }

  update(dt, time, windStrength = 1) {
    this.wind.uTime.value = time
    this.wind.uWind.value = clamp(windStrength, 0, 2.2)
    for (const b of this.birds) {
      const a = time * b.speed + b.phase
      const x = b.center.x + Math.cos(a) * b.radius
      const z = b.center.z + Math.sin(a * 0.85) * b.radius
      const y = b.height + Math.sin(time * 0.6 + b.phase) * 3
      b.mesh.position.set(x, y, z)
      b.mesh.rotation.y = -a + Math.PI / 2
      const flap = Math.sin(time * b.flap + b.phase)
      b.wingL.rotation.z = flap * 0.85
      b.wingR.rotation.z = -flap * 0.85
    }
    for (const f of this.butterflies) {
      const t = time * f.speed + f.phase
      f.mesh.position.set(
        f.base.x + Math.cos(t) * f.radiusX,
        f.base.y + Math.sin(t * 1.7) * 1.1,
        f.base.z + Math.sin(t * 0.8) * f.radiusZ
      )
      f.mesh.rotation.y = t
      const flap = Math.sin(time * 18 + f.phase)
      f.wl.rotation.z = flap * 1.1
      f.wr.rotation.z = -flap * 1.1
    }
  }
}
