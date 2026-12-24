import * as THREE from 'three'

let blobTexture = null

function getBlobTexture() {
  if (blobTexture) return blobTexture
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
  grad.addColorStop(0, 'rgba(0,0,0,0.55)')
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  blobTexture = new THREE.CanvasTexture(canvas)
  blobTexture.colorSpace = THREE.SRGBColorSpace
  return blobTexture
}
import { clamp, lerp, wrapAngle } from './utils.js'
import { loadCarModel } from './assets.js'

const UP = new THREE.Vector3(0, 1, 0)

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

function boxMesh(w, h, d, mat, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z)
}

function tube(a, b, radius, mat) {
  const start = new THREE.Vector3(...a)
  const end = new THREE.Vector3(...b)
  const dir = new THREE.Vector3().subVectors(end, start)
  const len = dir.length()
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), mat)
  m.position.copy(start).add(end).multiplyScalar(0.5)
  m.quaternion.setFromUnitVectors(UP, dir.normalize())
  m.castShadow = true
  return m
}

function makeNumberTexture(num) {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const g = c.getContext('2d')
  g.clearRect(0, 0, 128, 128)
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(64, 64, 56, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#15151c'
  g.font = 'bold 92px Arial Black, Arial'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(String(num), 64, 72)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function makeWheel(radius, width) {
  const g = new THREE.Group()
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x191920, roughness: 0.95 })
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe4e8f2, metalness: 0.65, roughness: 0.3 })
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 16), tireMat)
  tire.rotation.z = Math.PI / 2
  tire.castShadow = true
  g.add(tire)
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width * 1.04, 10), rimMat)
  rim.rotation.z = Math.PI / 2
  g.add(rim)
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width * 1.1, 8), tireMat)
  hub.rotation.z = Math.PI / 2
  g.add(hub)
  for (let i = 0; i < 5; i++) {
    const lug = new THREE.Mesh(new THREE.BoxGeometry(width * 1.06, radius * 0.12, radius * 0.12), rimMat)
    lug.rotation.x = (i / 5) * Math.PI * 2
    lug.position.y = Math.cos((i / 5) * Math.PI * 2) * radius * 0.32
    lug.position.z = Math.sin((i / 5) * Math.PI * 2) * radius * 0.32
    g.add(lug)
  }
  return g
}

/**
 * Builds an original buggy from parametric parts.
 */
export function buildBuggy(def, driver) {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  const paint = new THREE.MeshPhysicalMaterial({
    color: def.color,
    roughness: 0.3,
    metalness: 0.25,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  })
  const accent = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.5, metalness: 0.2 })
  const trim = new THREE.MeshStandardMaterial({ color: def.trim, roughness: 0.5, metalness: 0.15 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x26262e, roughness: 0.75 })
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, metalness: 0.85, roughness: 0.25 })
  const glass = new THREE.MeshStandardMaterial({ color: 0xc7ecff, transparent: true, opacity: 0.5, roughness: 0.08, metalness: 0.4 })

  const style = def.bodyStyle
  const wheelRadius =
    style === 'monster' ? 0.8 : style === 'buggy' ? 0.62 : style === 'muscle' ? 0.56 : style === 'prototype' || style === 'formula' ? 0.5 : 0.52
  const wheelWidth = style === 'monster' ? 0.64 : style === 'muscle' || style === 'prototype' || style === 'formula' ? 0.54 : 0.42

  if (style !== 'monster') body.add(boxMesh(2.0, 0.2, 3.25, dark, 0, 0.72, 0))

  if (style === 'classic') {
    body.add(boxMesh(1.9, 0.52, 2.5, paint, 0, 1.0, -0.15))
    body.add(boxMesh(1.62, 0.36, 1.1, paint, 0, 0.96, 1.4))
    body.add(boxMesh(1.96, 0.46, 0.9, accent, 0, 1.04, -1.5))
    body.add(boxMesh(0.5, 0.08, 1.4, trim, 0, 1.03, 0.9))
    body.add(tube([-0.78, 1.16, -0.55], [-0.78, 1.9, -0.4], 0.06, trim))
    body.add(tube([0.78, 1.16, -0.55], [0.78, 1.9, -0.4], 0.06, trim))
    body.add(tube([-0.78, 1.9, -0.4], [0.78, 1.9, -0.4], 0.06, trim))
    body.add(tube([-0.78, 1.9, -0.4], [-0.6, 1.76, 0.75], 0.06, trim))
    body.add(tube([0.78, 1.9, -0.4], [0.6, 1.76, 0.75], 0.06, trim))
    body.add(tube([-0.6, 1.76, 0.75], [0.6, 1.76, 0.75], 0.06, trim))
  } else if (style === 'wedge') {
    body.add(boxMesh(1.95, 0.42, 2.1, paint, 0, 0.98, -0.35))
    const nose = boxMesh(1.66, 0.26, 1.6, paint, 0, 0.9, 1.35)
    nose.rotation.x = 0.14
    body.add(nose)
    body.add(boxMesh(2.1, 0.1, 1.1, accent, 0, 1.5, -1.55))
    body.add(boxMesh(0.1, 0.42, 0.5, dark, -0.85, 1.3, -1.5))
    body.add(boxMesh(0.1, 0.42, 0.5, dark, 0.85, 1.3, -1.5))
    body.add(boxMesh(1.5, 0.08, 0.5, trim, 0, 0.82, 1.85))
  } else if (style === 'rally') {
    body.add(boxMesh(1.88, 0.55, 2.95, paint, 0, 1.02, -0.05))
    body.add(boxMesh(1.7, 0.5, 1.1, paint, 0, 1.0, 1.35))
    body.add(boxMesh(1.5, 0.34, 1.2, glass, 0, 1.4, 0.35))
    body.add(boxMesh(1.94, 0.12, 1.0, accent, 0, 1.56, -1.3))
    for (let i = -1; i <= 1; i++) {
      const lamp = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0xfff4c2, emissive: 0xffd166, emissiveIntensity: 0.9 }), i * 0.45, 1.72, 0.75)
      lamp.rotation.x = Math.PI / 2
      body.add(lamp)
    }
  } else if (style === 'buggy') {
    body.add(boxMesh(1.72, 0.34, 2.1, paint, 0, 0.98, -0.15))
    body.add(boxMesh(1.5, 0.2, 0.9, accent, 0, 0.9, 1.35))
    body.add(boxMesh(0.5, 0.5, 0.55, dark, 0, 1.24, -0.9))
    // exposed roll cage
    body.add(tube([-0.85, 1.05, -0.95], [-0.85, 1.9, -0.75], 0.07, trim))
    body.add(tube([0.85, 1.05, -0.95], [0.85, 1.9, -0.75], 0.07, trim))
    body.add(tube([-0.85, 1.9, -0.75], [0.85, 1.9, -0.75], 0.07, trim))
    body.add(tube([-0.85, 1.9, -0.75], [-0.6, 1.7, 0.9], 0.07, trim))
    body.add(tube([0.85, 1.9, -0.75], [0.6, 1.7, 0.9], 0.07, trim))
    body.add(tube([-0.6, 1.7, 0.9], [0.6, 1.7, 0.9], 0.07, trim))
  } else if (style === 'formula') {
    // Open-wheel single seater with big wings.
    body.add(boxMesh(1.5, 0.16, 3.35, paint, 0, 0.66, 0.05))
    body.add(boxMesh(0.74, 0.26, 1.5, paint, 0, 0.68, 1.55))
    body.add(boxMesh(0.95, 0.34, 0.95, paint, 0, 0.82, -0.15))
    body.add(boxMesh(0.5, 0.26, 1.25, accent, -0.72, 0.66, -0.1))
    body.add(boxMesh(0.5, 0.26, 1.25, accent, 0.72, 0.66, -0.1))
    body.add(boxMesh(2.15, 0.06, 0.55, accent, 0, 0.46, 2.05))
    body.add(boxMesh(0.06, 0.36, 0.7, trim, -1.05, 0.6, 2.05))
    body.add(boxMesh(0.06, 0.36, 0.7, trim, 1.05, 0.6, 2.05))
    body.add(boxMesh(1.0, 0.26, 0.5, dark, 0, 0.9, -1.35))
    body.add(boxMesh(1.85, 0.06, 0.55, accent, 0, 1.3, -1.6))
    body.add(boxMesh(0.08, 0.44, 0.5, accent, -0.6, 1.06, -1.55))
    body.add(boxMesh(0.08, 0.44, 0.5, accent, 0.6, 1.06, -1.55))
    body.add(tube([-0.35, 0.95, -0.55], [0.35, 0.95, -0.55], 0.06, trim))
    body.add(tube([0, 0.95, -0.55], [0, 1.24, 0.32], 0.05, trim))
  } else if (style === 'monster') {
    // Lifted truck on huge wheels.
    body.add(boxMesh(2.2, 0.22, 3.4, dark, 0, 1.12, 0))
    body.add(boxMesh(2.14, 0.66, 2.9, paint, 0, 1.55, 0))
    body.add(boxMesh(2.26, 0.3, 0.7, accent, 0, 1.24, 1.6))
    body.add(boxMesh(2.26, 0.3, 0.7, accent, 0, 1.24, -1.6))
    body.add(boxMesh(1.5, 0.5, 1.0, paint, 0, 1.98, -0.35))
    body.add(boxMesh(1.52, 0.28, 0.9, glass, 0, 2.1, 0.35))
    body.add(tube([-0.95, 1.25, 1.2], [-0.95, 2.1, 1.0], 0.07, trim))
    body.add(tube([0.95, 1.25, 1.2], [0.95, 2.1, 1.0], 0.07, trim))
    body.add(tube([-0.95, 2.1, 1.0], [0.95, 2.1, 1.0], 0.07, trim))
    body.add(tube([-0.95, 2.1, 1.0], [-0.95, 2.1, -1.0], 0.07, trim))
    body.add(tube([0.95, 2.1, 1.0], [0.95, 2.1, -1.0], 0.07, trim))
    body.add(tube([-0.45, 1.2, -1.7], [-0.45, 2.25, -1.9], 0.1, chrome))
    body.add(tube([-0.15, 1.2, -1.7], [-0.15, 2.25, -1.9], 0.1, chrome))
    const bar = new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 1.2 })
    body.add(boxMesh(1.5, 0.16, 0.16, bar, 0, 1.98, 1.32))
  } else if (style === 'prototype') {
    // Low, wide closed-cockpit endurance prototype.
    body.add(boxMesh(2.05, 0.3, 3.0, paint, 0, 0.86, -0.05))
    body.add(boxMesh(1.7, 0.26, 1.5, paint, 0, 0.72, 1.55))
    body.add(boxMesh(2.28, 0.08, 0.85, accent, 0, 0.52, 2.0))
    body.add(boxMesh(0.44, 0.035, 1.25, trim, 0, 0.88, 1.75))
    body.add(boxMesh(0.44, 0.035, 0.85, trim, 0, 1.03, -1.25))
    // side pods
    body.add(boxMesh(0.34, 0.36, 1.9, accent, -0.98, 0.74, 0.15))
    body.add(boxMesh(0.34, 0.36, 1.9, accent, 0.98, 0.74, 0.15))
    // canopy
    const canopy = mesh(new THREE.SphereGeometry(0.62, 12, 8), glass, 0, 0.98, 0.05)
    canopy.scale.set(1.0, 0.52, 1.55)
    body.add(canopy)
    body.add(boxMesh(0.42, 0.2, 0.55, accent, 0, 1.28, -0.35))
    body.add(boxMesh(0.16, 0.5, 0.16, accent, -0.55, 1.0, -1.0))
    body.add(boxMesh(0.16, 0.5, 0.16, accent, 0.55, 1.0, -1.0))
    // rear wing
    body.add(boxMesh(2.3, 0.09, 0.62, accent, 0, 1.42, -1.92))
    body.add(boxMesh(0.1, 0.44, 0.5, accent, -0.86, 1.2, -1.9))
    body.add(boxMesh(0.1, 0.44, 0.5, accent, 0.86, 1.2, -1.9))
    body.add(boxMesh(2.02, 0.16, 0.6, dark, 0, 0.58, -1.98))
    // lights
    for (const s of [-1, 1]) {
      const lamp = boxMesh(0.46, 0.09, 0.08, new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 1.6 }), s * 0.68, 0.7, 2.28)
      body.add(lamp)
      body.add(boxMesh(0.5, 0.08, 0.06, new THREE.MeshStandardMaterial({ color: 0xff3b4a, emissive: 0xff2233, emissiveIntensity: 1.4 }), s * 0.7, 1.02, -2.22))
    }
    // racing number on both doors
    const decalTex = makeNumberTexture(def.raceNumber ?? '3')
    for (const s of [-1, 1]) {
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(0.82, 0.82),
        new THREE.MeshStandardMaterial({ map: decalTex, transparent: true, roughness: 0.6, side: THREE.DoubleSide })
      )
      decal.position.set(s * 1.157, 0.88, 0.05)
      decal.rotation.y = s * (Math.PI / 2)
      body.add(decal)
    }
  } else {
    // muscle
    body.add(boxMesh(2.2, 0.62, 2.7, paint, 0, 1.06, -0.2))
    body.add(boxMesh(1.9, 0.42, 1.2, paint, 0, 1.02, 1.3))
    body.add(boxMesh(1.0, 0.42, 0.7, dark, 0, 1.42, -0.9))
    body.add(boxMesh(1.02, 0.18, 0.5, chrome, 0, 1.6, -0.9))
    body.add(boxMesh(2.3, 0.1, 1.1, accent, 0, 1.5, -1.65))
    body.add(boxMesh(0.1, 0.4, 0.55, dark, -0.95, 1.3, -1.6))
    body.add(boxMesh(0.1, 0.4, 0.55, dark, 0.95, 1.3, -1.6))
    const pipe1 = tube([-0.45, 0.78, -1.7], [-0.45, 0.95, -2.25], 0.09, chrome)
    const pipe2 = tube([-0.2, 0.78, -1.7], [-0.2, 0.95, -2.25], 0.09, chrome)
    body.add(pipe1, pipe2)
  }

  // Seat and driver (the prototype is closed-cockpit)
  const driverDy = style === 'formula' ? -0.55 : style === 'monster' ? 0.5 : 0
  if (style !== 'prototype') {
    const driverGroup = new THREE.Group()
    driverGroup.position.y = driverDy
    body.add(driverGroup)

    const seat = boxMesh(0.62, 0.5, 0.2, dark, 0, 1.3, -0.55)
    seat.rotation.x = -0.15
    driverGroup.add(seat)

    const suitMat = new THREE.MeshStandardMaterial({ color: driver.suit, roughness: 0.7 })
    const torso = mesh(new THREE.CapsuleGeometry(0.2, 0.32, 4, 8), suitMat, 0, 1.3, -0.35)
    driverGroup.add(torso)
    const helmetMat = new THREE.MeshStandardMaterial({ color: driver.color, roughness: 0.35, metalness: 0.15 })
    const helmet = mesh(new THREE.SphereGeometry(0.26, 14, 12), helmetMat, 0, 1.72, -0.32)
    driverGroup.add(helmet)
    const visor = mesh(new THREE.BoxGeometry(0.34, 0.12, 0.12), dark, 0, 1.73, -0.12)
    driverGroup.add(visor)
    for (const s of [-1, 1]) {
      const arm = tube([s * 0.22, 1.4, -0.25], [s * 0.34, 1.12, 0.3], 0.07, suitMat)
      driverGroup.add(arm)
    }
    const steering = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 12), dark)
    steering.position.set(0, 1.2, 0.35)
    steering.rotation.x = -1.1
    driverGroup.add(steering)
  } else {
    const roll = tube([-0.4, 0.95, -0.6], [0.4, 0.95, -0.6], 0.07, dark)
    body.add(roll)
  }

  // Headlights
  if (style !== 'prototype') {
    for (const s of [-1, 1]) {
      const lamp = mesh(
        new THREE.SphereGeometry(0.11, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xfff0b0, emissiveIntensity: 1.2 }),
        s * 0.58,
        1.0,
        1.7
      )
      body.add(lamp)
    }
  }

  // Wheels
  const wheels = []
  const steerGroups = []
  const wheelZ = style === 'prototype' ? 1.28 : style === 'formula' ? 1.35 : style === 'monster' ? 1.25 : 1.15
  const wheelX = style === 'prototype' ? 1.06 : style === 'monster' ? 1.12 : style === 'formula' ? 0.98 : 1.0
  const wheelOffsets = [
    [-wheelX, wheelZ, true],
    [wheelX, wheelZ, true],
    [-wheelX, -wheelZ, false],
    [wheelX, -wheelZ, false],
  ]
  for (const [x, z, isFront] of wheelOffsets) {
    const mount = new THREE.Group()
    mount.position.set(x, wheelRadius, z)
    const steerGroup = new THREE.Group()
    mount.add(steerGroup)
    const wheel = makeWheel(wheelRadius, wheelWidth)
    steerGroup.add(wheel)
    root.add(mount)
    wheels.push(wheel)
    if (isFront) steerGroups.push(steerGroup)
  }

  // Boost flames
  const ex = def.exhaust || { x: 0.5, y: 0.85, z: -1.9 }
  const flames = new THREE.Group()
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9a2f, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
  const innerFlameMat = new THREE.MeshBasicMaterial({ color: 0xfff6b0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
  for (const s of [-1, 1]) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.05, 8), flameMat)
    flame.position.set(s * ex.x, ex.y, ex.z)
    flame.rotation.x = -Math.PI / 2
    flames.add(flame)
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.65, 8), innerFlameMat)
    inner.position.set(s * ex.x, ex.y, ex.z + 0.05)
    inner.rotation.x = -Math.PI / 2
    flames.add(inner)
  }
  flames.visible = false
  body.add(flames)

  const shield = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.55, 1),
    new THREE.MeshBasicMaterial({ color: 0x37c9ff, wireframe: true, transparent: true, opacity: 0.4 })
  )
  shield.position.y = 0.9
  shield.visible = false
  root.add(shield)

  root.traverse((o) => {
    if (o.isMesh && o.material && o.material.emissiveIntensity === undefined) {
      o.material.needsUpdate = true
    }
  })

  // Soft contact shadow. It keeps the car grounded even on the Low preset.
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(4.9, 2.8),
    new THREE.MeshBasicMaterial({
      map: getBlobTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  )
  blob.rotation.x = -Math.PI / 2
  blob.position.y = 0.045
  blob.renderOrder = 1
  root.add(blob)

  const wheelMounts = []
  for (const w of wheels) {
    let p = w.parent
    while (p && p.parent !== root) p = p.parent
    if (p && !wheelMounts.includes(p)) wheelMounts.push(p)
  }

  return { root, body, wheels, steerGroups, wheelMounts, flames, shield, wheelOffsets, wheelRadius, blob, exhaust: ex }
}

function attachCarModel(parts, gltfScene, def) {
  const clone = gltfScene.clone(true)
  clone.traverse((o) => {
    o.userData.sharedAsset = true
    if (o.isMesh) {
      o.castShadow = true
      o.receiveShadow = true
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of mats) {
        if (!m) continue
        if ('envMapIntensity' in m) m.envMapIntensity = 1.15
        if (m.transparent) m.depthWrite = false
      }
    }
  })

  // Hide procedural placeholder geometry (keep flames!)
  for (const child of [...parts.body.children]) {
    if (child !== parts.flames) child.visible = false
  }
  for (const mount of parts.wheelMounts) {
    mount.visible = false
  }

  // Extract WHEEL_FL, WHEEL_FR, WHEEL_RL, WHEEL_RR for live steering & spinning
  const wheelNodes = []
  clone.traverse((o) => {
    if (o.name === 'WHEEL_FL' || o.name === 'WHEEL_FR' || o.name === 'WHEEL_RL' || o.name === 'WHEEL_RR') {
      wheelNodes.push(o)
    }
  })

  const newWheels = []
  const newSteerGroups = []
  const newMounts = []
  for (const w of wheelNodes) {
    const isFront = w.name === 'WHEEL_FL' || w.name === 'WHEEL_FR'
    const pos = w.position.clone()
    w.parent?.remove(w)
    w.position.set(0, 0, 0)
    const mount = new THREE.Group()
    mount.position.copy(pos)
    if (isFront) {
      const steerGroup = new THREE.Group()
      steerGroup.add(w)
      mount.add(steerGroup)
      newSteerGroups.push(steerGroup)
    } else {
      mount.add(w)
    }
    parts.root.add(mount)
    newWheels.push(w)
    newMounts.push(mount)
  }

  parts.body.add(clone)
  parts.model = clone
  if (newWheels.length) {
    parts.wheels = newWheels
    parts.steerGroups = newSteerGroups
    parts.modelWheelMounts = newMounts
  } else {
    parts.wheels = []
    parts.steerGroups = []
  }

  // Keep shield & flames positioned for the real car body
  const ex = def.exhaust || { x: 0.45, y: 0.42, z: -2.25 }
  parts.exhaust = ex
  const flameChildren = parts.flames.children
  if (flameChildren.length >= 4) {
    flameChildren[0].position.set(-ex.x, ex.y, ex.z)
    flameChildren[1].position.set(-ex.x, ex.y, ex.z + 0.05)
    flameChildren[2].position.set(ex.x, ex.y, ex.z)
    flameChildren[3].position.set(ex.x, ex.y, ex.z + 0.05)
  }
}

/**
 * Arcade vehicle: simple, predictable, drift-friendly physics.
 */
export class Vehicle {
  constructor(def, driver, track, isPlayer = false, name = '') {
    this.def = def
    this.driver = driver
    this.track = track
    this.isPlayer = isPlayer
    this.name = name || driver.name
    this.parts = buildBuggy(def, driver)
    this.mesh = this.parts.root
    this.stats = { ...def.stats }
    this.boostPower = 1

    this.pos = new THREE.Vector3()
    this.heading = 0
    this.speed = 0
    this.vy = 0
    this.slip = 0
    this.steer = 0
    this.idx = 0
    this.prevIdx = 0
    this.lap = 1
    this.finished = false
    this.finishTime = null
    this.finishPlace = null
    this.boost = 0
    this.spin = 0
    this.shieldTimer = 0
    this.item = null
    this.drifting = false
    this.driftCharge = 0
    this.driftJustBoosted = false
    this.offroad = false
    this.airborne = false
    this.fallingOut = false
    this.justRespawned = false
    this.respawnFlash = 0
    this.lateral = 0
    this.wheelSpin = 0
    this.spinVisual = 0
    this.bobSeed = Math.random() * 10
    this.lastThrottle = 0
    this.aiLane = 0
    this.aiSkill = 1
    this.lapStart = 0
    this.lastLap = null
    this.bestLap = null
    this.justCrossed = 0
    this.totalLaps = 3
    this.awaitingStart = false
    this.disposed = false

    if (def.model) {
      loadCarModel(def.model).then((scene) => {
        if (!scene || this.disposed) return
        attachCarModel(this.parts, scene, def)
      })
    }
  }

  placeAt(idx, lateral) {
    this.idx = ((idx % this.track.N) + this.track.N) % this.track.N
    this.prevIdx = this.idx
    this.track.samplePos(this.idx, lateral, this.pos)
    this.heading = this.track.headingAt(this.idx)
    this.speed = 0
    this.vy = 0
    this.slip = 0
    this.steer = 0
    this.airborne = false
    this.fallingOut = false
    this.driftCharge = 0
    this.driftJustBoosted = false
    this.justRespawned = false
    this.respawnFlash = 0
    this.lap = 1
    this.awaitingStart = this.idx > this.track.N * 0.75
    this.finished = false
    this.finishTime = null
    this.boost = 0
    this.spin = 0
    this.item = null
    this.shieldTimer = 0
    this.justCrossed = 0
    this.pos.y = this.track.centers[this.idx].y
    this.mesh.position.copy(this.pos)
    this.mesh.rotation.set(0, this.heading, 0)
  }

  applyHit(strength = 1) {
    if (this.shieldTimer > 0) {
      this.shieldTimer = 0
      return 'blocked'
    }
    this.spin = 1.15 * strength
    this.speed *= 0.42
    this.slip = 0
    return 'hit'
  }

  resetToTrack() {
    this.track.samplePos(this.idx, 0, this.pos)
    this.pos.y = this.track.centers[this.idx].y
    this.heading = this.track.headingAt(this.idx)
    this.speed = 0
    this.vy = 0
    this.slip = 0
    this.spin = 0
    this.drifting = false
    this.driftCharge = 0
    this.airborne = false
    this.fallingOut = false
    this.justRespawned = true
    this.respawnFlash = 1.2
  }

  update(dt, input) {
    const track = this.track
    const throttle = this.finished ? 0 : input.throttle
    const brake = this.finished ? 1 : input.brake
    const steerInput = this.finished ? 0 : input.steer
    const drift = !!input.drift

    this.idx = track.nearestIndex(this.pos, this.idx)
    this.lateral = track.lateral(this.pos, this.idx)
    const roadEdge = track.halfWidth + 0.65
    this.offroad = Math.abs(this.lateral) > track.halfWidth - 0.3
    this.justCrossed = 0
    this.justRespawned = false
    this.driftJustBoosted = false
    if (this.respawnFlash > 0) this.respawnFlash = Math.max(0, this.respawnFlash - dt)

    const N = track.N
    if (!this.finished && !this.fallingOut) {
      if (this.prevIdx > N * 0.82 && this.idx < N * 0.18) {
        if (this.awaitingStart) {
          this.awaitingStart = false
        } else {
          this.lap++
          this.justCrossed = 1
          if (this.lap > this.totalLaps) {
            this.finished = true
          }
        }
      } else if (this.prevIdx < N * 0.18 && this.idx > N * 0.82) {
        this.lap--
        this.justCrossed = -1
      }
    }
    this.prevIdx = this.idx

    if (this.boost > 0) this.boost = Math.max(0, this.boost - dt)
    if (this.shieldTimer > 0) this.shieldTimer = Math.max(0, this.shieldTimer - dt)

    const boosting = this.boost > 0
    let maxSpeed = this.stats.maxSpeed * (boosting ? 1.32 * this.boostPower : 1)
    if (this.offroad && !this.fallingOut) maxSpeed *= 0.68

    if (this.fallingOut) {
      // Falling off an elevated track edge — minimal air control until hitting below & respawning
      this.drifting = false
      this.driftCharge = 0
      this.speed *= Math.max(0, 1 - 0.4 * dt)
      this.slip *= Math.max(0, 1 - 1.5 * dt)
    } else if (this.spin > 0) {
      this.spin = Math.max(0, this.spin - dt)
      this.speed *= Math.max(0, 1 - 2.6 * dt)
      this.slip *= Math.max(0, 1 - 4.5 * dt)
      this.drifting = false
      this.driftCharge = 0
    } else {
      if (throttle > 0) {
        const speedRatio = clamp(Math.abs(this.speed) / this.stats.maxSpeed, 0, 1)
        const launch = 1.35 - speedRatio * 0.45
        const gripMul = this.offroad ? 0.68 : 1
        this.speed += this.stats.accel * throttle * dt * launch * (boosting ? 1.85 : 1) * gripMul
      }
      if (brake > 0) {
        if (this.speed > 0.3) this.speed -= this.stats.brake * 28 * brake * dt
        else this.speed = Math.max(-9, this.speed - 10 * dt * brake)
      }
      if (throttle === 0 && brake === 0) this.speed *= Math.max(0, 1 - (this.offroad ? 1.25 : 0.72) * dt)
      if (this.speed > maxSpeed) this.speed = lerp(this.speed, maxSpeed, clamp(dt * 3.6, 0, 1))
      this.speed = Math.max(this.speed, -9)
    }

    // Crisp, speed-sensitive arcade steering with proper reverse sign
    const speedAbs = Math.abs(this.speed)
    const speedNorm = clamp(speedAbs / Math.max(1, this.stats.maxSpeed), 0, 1.2)
    const lowSpeedGrip = clamp(speedAbs / 4.0, 0, 1)
    const highSpeedPoise = lerp(1.08, 0.74, clamp(speedNorm, 0, 1))
    const steerRate = Math.abs(steerInput) > Math.abs(this.steer) ? 20 : 26
    this.steer = lerp(this.steer, steerInput, 1 - Math.exp(-dt * steerRate))
    const dirSign = this.speed >= -0.2 ? 1 : -1
    const turn = this.steer * this.stats.handling * 1.95 * lowSpeedGrip * highSpeedPoise * dirSign
    if (!this.fallingOut) {
      this.heading += turn * dt
    }

    // Controlled drift with mini-turbo charge & release boost
    const wasDrifting = this.drifting
    this.drifting = drift && speedAbs > 10 && !this.fallingOut && !this.airborne && this.spin <= 0
    if (this.drifting) {
      const steerMag = Math.abs(this.steer)
      this.driftCharge = Math.min(2.0, this.driftCharge + dt * (0.4 + steerMag * 0.9))
      this.slip += this.steer * speedAbs * 1.05 * dt
      this.heading += this.steer * this.stats.handling * 0.52 * dirSign * dt
      this.speed *= Math.max(0, 1 - 0.16 * dt)
    } else {
      if (wasDrifting && this.driftCharge >= 0.75 && this.spin <= 0 && !this.fallingOut) {
        const miniDur = this.driftCharge >= 1.45 ? 1.2 : 0.75
        this.boost = Math.max(this.boost, miniDur)
        this.driftJustBoosted = true
      }
      this.driftCharge = 0
    }
    const slipDamp = this.drifting ? 2.8 : 7.0
    this.slip *= Math.exp(-slipDamp * dt)
    this.slip = clamp(this.slip, -6.5, 6.5)

    // Move horizontally
    const sh = Math.sin(this.heading)
    const ch = Math.cos(this.heading)
    this.pos.x += (sh * this.speed + ch * -this.slip) * dt
    this.pos.z += (ch * this.speed - sh * -this.slip) * dt

    // Real track surface & edge drop-off gravity physics (fixes invisible floating road!)
    this.idx = track.nearestIndex(this.pos, this.idx)
    const lat = track.lateral(this.pos, this.idx)
    const roadY = track.centers[this.idx].y
    const groundY = -0.35

    if (Math.abs(lat) <= roadEdge && !this.fallingOut) {
      // On asphalt or visible curb
      if (this.pos.y > roadY + 0.15) {
        this.vy -= 30 * dt
        this.pos.y += this.vy * dt
        this.airborne = true
        if (this.pos.y <= roadY) {
          this.pos.y = roadY
          this.vy = 0
          this.airborne = false
        }
      } else {
        this.pos.y = lerp(this.pos.y, roadY, clamp(dt * 18, 0, 1))
        this.vy = 0
        this.airborne = false
      }
    } else {
      // Off the visible road edge!
      const dropHeight = roadY - groundY
      if (dropHeight > 0.75 && !this.fallingOut) {
        // Elevated road edge: actually fall off under real gravity!
        this.fallingOut = true
        this.airborne = true
        this.vy = Math.min(this.vy, 0)
      }
      if (this.fallingOut) {
        this.vy -= 30 * dt
        this.pos.y += this.vy * dt
        if (this.pos.y <= groundY - 0.15 || Math.abs(lat) > track.halfWidth + 10) {
          this.resetToTrack()
        }
      } else {
        // Flat track shoulder: step smoothly down onto actual terrain (no floating shelf!)
        if (this.pos.y > groundY + 0.08) {
          this.vy -= 26 * dt
          this.pos.y += this.vy * dt
          if (this.pos.y <= groundY + 0.05) {
            this.pos.y = groundY + 0.05
            this.vy = 0
          }
        } else {
          this.pos.y = groundY + 0.05
          this.vy = 0
        }
        this.airborne = false
        // Soft map boundary on flat ground so cars don't wander into the void
        const outerLimit = track.halfWidth + 6.5
        if (Math.abs(lat) > outerLimit) {
          const c = track.centers[this.idx]
          const r = track.rights[this.idx]
          const cl = clamp(lat, -outerLimit, outerLimit)
          this.pos.x = c.x + r.x * cl
          this.pos.z = c.z + r.z * cl
          const tangentHeading = track.headingAt(this.idx)
          this.heading += wrapAngle(tangentHeading - this.heading) * Math.min(1, dt * 4.5)
          this.speed *= Math.max(0.6, 1 - dt * 1.1)
          this.slip *= 0.65
        }
      }
    }
    this.lateral = track.lateral(this.pos, this.idx)

    this.lastThrottle = throttle
    this.lastBrake = brake
  }

  syncVisual(dt, time) {
    const p = this.parts
    this.mesh.position.copy(this.pos)
    if (this.spin > 0) this.spinVisual += dt * 14

    const yaw = this.heading + (this.drifting ? this.steer * 0.28 : 0) + (this.spin > 0 ? this.spinVisual : 0)
    this.mesh.rotation.y = yaw

    this.wheelSpin += this.speed * dt * 2.4
    for (const w of p.wheels) w.rotation.x = this.wheelSpin
    for (const g of p.steerGroups) g.rotation.y = this.steer * 0.42

    const speedRatio = clamp(Math.abs(this.speed) / this.stats.maxSpeed, 0, 1)
    const bob = this.airborne ? 0 : Math.sin(time * 13 + this.bobSeed) * 0.02 * speedRatio
    const fallPitch = this.fallingOut ? clamp(-this.vy * 0.035, 0, 0.55) : 0
    p.body.position.y = bob
    p.body.rotation.x = lerp(p.body.rotation.x, fallPitch - (this.lastThrottle || 0) * 0.022 + (this.lastBrake || 0) * 0.03, 0.16)
    p.body.rotation.z = lerp(p.body.rotation.z, -this.steer * speedRatio * 0.09 - this.slip * 0.012, 0.14)

    // Brief respawn blink feedback
    if (this.respawnFlash > 0) {
      p.body.visible = Math.floor(time * 18) % 2 === 0
    } else {
      p.body.visible = true
    }

    p.flames.visible = this.boost > 0
    if (p.flames.visible) {
      const s = 0.8 + Math.random() * 0.5
      p.flames.scale.set(1, s, 1)
    }
    p.shield.visible = this.shieldTimer > 0
    if (p.shield.visible) {
      p.shield.rotation.y += dt * 2
      p.shield.rotation.x += dt * 1.2
    }
  }
}
