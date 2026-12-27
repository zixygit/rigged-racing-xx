import * as THREE from 'three'

/**
 * Lightweight GPU point-sprite particle pool for tire smoke, dust,
 * boost sparks and explosion debris.
 */
export class Particles {
  constructor(scene, max = 400, additive = false) {
    this.max = max
    this.pointer = 0
    this.life = new Float32Array(max)
    this.maxLife = new Float32Array(max)
    this.vel = new Float32Array(max * 3)
    this.gravity = new Float32Array(max)
    this.size0 = new Float32Array(max)
    this.size1 = new Float32Array(max)
    this.sizes = new Float32Array(max)
    this.alphas = new Float32Array(max)
    this.positions = new Float32Array(max * 3)
    this.colors = new Float32Array(max * 3)
    this.drag = new Float32Array(max)

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1))
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1))
    geo.setAttribute('pcolor', new THREE.BufferAttribute(this.colors, 3))
    this.geometry = geo

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute float size;
        attribute float alpha;
        attribute vec3 pcolor;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vAlpha = alpha;
          vColor = pcolor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (260.0 / max(0.001, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.12, d) * vAlpha;
          if (a <= 0.003) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    })
    this.points = new THREE.Points(geo, mat)
    this.points.frustumCulled = false
    scene.add(this.points)
  }

  emit(pos, opts = {}) {
    const i = this.pointer
    this.pointer = (this.pointer + 1) % this.max
    const life = opts.life ?? 0.8
    this.life[i] = life
    this.maxLife[i] = life
    this.positions[i * 3] = pos.x
    this.positions[i * 3 + 1] = pos.y
    this.positions[i * 3 + 2] = pos.z
    const spread = opts.spread ?? 1
    this.vel[i * 3] = (opts.vx ?? 0) + (Math.random() - 0.5) * spread
    this.vel[i * 3 + 1] = (opts.vy ?? 0.6) + (Math.random() - 0.5) * spread * 0.6
    this.vel[i * 3 + 2] = (opts.vz ?? 0) + (Math.random() - 0.5) * spread
    this.gravity[i] = opts.gravity ?? 0.4
    this.size0[i] = opts.size ?? 1.2
    this.size1[i] = opts.sizeEnd ?? (opts.size ?? 1.2) * 1.8
    this.drag[i] = opts.drag ?? 1.6
    const c = opts.color ?? 0xdddddd
    const col = new THREE.Color(c)
    this.colors[i * 3] = col.r
    this.colors[i * 3 + 1] = col.g
    this.colors[i * 3 + 2] = col.b
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0
        this.sizes[i] = 0
        continue
      }
      this.life[i] -= dt
      const t = Math.max(0, this.life[i] / this.maxLife[i])
      const p = i * 3
      const d = Math.max(0, 1 - this.drag[i] * dt)
      this.vel[p] *= d
      this.vel[p + 1] = this.vel[p + 1] * d - this.gravity[i] * dt
      this.vel[p + 2] *= d
      this.positions[p] += this.vel[p] * dt
      this.positions[p + 1] += this.vel[p + 1] * dt
      this.positions[p + 2] += this.vel[p + 2] * dt
      this.alphas[i] = Math.min(1, t * 1.8) * 0.55
      this.sizes[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * (1 - t)
    }
    this.geometry.attributes.position.needsUpdate = true
    this.geometry.attributes.size.needsUpdate = true
    this.geometry.attributes.alpha.needsUpdate = true
    this.geometry.attributes.pcolor.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
    this.points.material.dispose()
    this.points.parent?.remove(this.points)
  }
}

/**
 * Pooled world-space tire skidmark / off-road track ribbon system.
 * Uses a single BufferGeometry ring buffer for zero per-frame allocations.
 */
export class SkidMarks {
  constructor(scene, max = 420) {
    this.max = max
    this.ptr = 0
    this.count = 0
    this.positions = new Float32Array(max * 6 * 3)
    this.colors = new Float32Array(max * 6 * 3)
    this.alphas = new Float32Array(max * 6)
    this.ages = new Float32Array(max)

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3))
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1))
    geo.setDrawRange(0, 0)
    this.geometry = geo

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 color;
        attribute float alpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          gl_FragColor = vec4(vColor, vAlpha);
        }
      `,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    scene.add(this.mesh)
  }

  addSegment(ax, ay, az, bx, by, bz, rightX, rightZ, halfWidth = 0.24, hexColor = 0x16161a, baseAlpha = 0.55) {
    const i = this.ptr
    this.ptr = (this.ptr + 1) % this.max
    if (this.count < this.max) this.count++

    const c = new THREE.Color(hexColor)
    const ox = rightX * halfWidth
    const oz = rightZ * halfWidth
    const y0 = ay + 0.055
    const y1 = by + 0.055

    const vBase = i * 6
    const pBase = vBase * 3

    // Triangle 1: A-L, A-R, B-R
    this.positions[pBase + 0] = ax - ox; this.positions[pBase + 1] = y0; this.positions[pBase + 2] = az - oz
    this.positions[pBase + 3] = ax + ox; this.positions[pBase + 4] = y0; this.positions[pBase + 5] = az + oz
    this.positions[pBase + 6] = bx + ox; this.positions[pBase + 7] = y1; this.positions[pBase + 8] = bz + oz
    // Triangle 2: A-L, B-R, B-L
    this.positions[pBase + 9] = ax - ox; this.positions[pBase + 10] = y0; this.positions[pBase + 11] = az - oz
    this.positions[pBase + 12] = bx + ox; this.positions[pBase + 13] = y1; this.positions[pBase + 14] = bz + oz
    this.positions[pBase + 15] = bx - ox; this.positions[pBase + 16] = y1; this.positions[pBase + 17] = bz - oz

    for (let k = 0; k < 6; k++) {
      const cb = (vBase + k) * 3
      this.colors[cb] = c.r
      this.colors[cb + 1] = c.g
      this.colors[cb + 2] = c.b
      this.alphas[vBase + k] = baseAlpha
    }
    this.ages[i] = 1.0
    this.geometry.setDrawRange(0, this.count * 6)
    this.geometry.attributes.position.needsUpdate = true
    this.geometry.attributes.color.needsUpdate = true
    this.geometry.attributes.alpha.needsUpdate = true
  }

  update(dt) {
    if (this.count === 0) return
    let dirty = false
    const fadeRate = dt * 0.085
    for (let i = 0; i < this.count; i++) {
      if (this.ages[i] <= 0) continue
      this.ages[i] = Math.max(0, this.ages[i] - fadeRate)
      const a = this.ages[i] * 0.55
      const vBase = i * 6
      for (let k = 0; k < 6; k++) this.alphas[vBase + k] = a
      dirty = true
    }
    if (dirty) this.geometry.attributes.alpha.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh.parent?.remove(this.mesh)
  }
}
