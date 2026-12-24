import * as THREE from 'three'

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
export const lerp = (a, b, t) => a + (b - a) * t
export const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt))

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

export function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const formatTime = (s) => {
  if (s == null || !isFinite(s)) return '--:--.--'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  const cs = Math.floor((s * 100) % 100)
  return `${m}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

export const kmh = (v) => Math.round(Math.abs(v) * 3.6)

export function makeRoadTexture(theme) {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 512
  const g = c.getContext('2d')
  g.fillStyle = theme.road
  g.fillRect(0, 0, 128, 512)
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.07})`
    const s = Math.random() * 7 + 1
    g.fillRect(Math.random() * 128, Math.random() * 512, s, s)
  }
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`
    g.fillRect(Math.random() * 128, Math.random() * 512, 2, 2)
  }
  // outer edge lines
  g.fillStyle = theme.roadLine
  g.fillRect(4, 0, 5, 512)
  g.fillRect(119, 0, 5, 512)
  // dashed centre
  for (let y = 0; y < 512; y += 74) {
    g.fillRect(60, y + 16, 8, 38)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeGroundTexture(colorA, colorB) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = colorA
  g.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = i % 3 === 0 ? colorB : `rgba(0,0,0,0.06)`
    const s = Math.random() * 5 + 1
    g.fillRect(Math.random() * 256, Math.random() * 256, s, s)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(70, 70)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeWaveTexture(color) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 256, 256)
  g.strokeStyle = 'rgba(0,0,80,0.10)'
  g.lineWidth = 5
  for (let y = 0; y < 256; y += 26) {
    g.beginPath()
    for (let x = 0; x <= 256; x += 8) {
      g.lineTo(x, y + Math.sin((x / 256) * Math.PI * 4) * 5)
    }
    g.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(40, 40)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeBannerTexture(text) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 128
  const g = c.getContext('2d')
  const grd = g.createLinearGradient(0, 0, 512, 128)
  grd.addColorStop(0, '#ff8a3d')
  grd.addColorStop(1, '#ff4d6d')
  g.fillStyle = grd
  g.fillRect(0, 0, 512, 128)
  g.fillStyle = '#fff6df'
  for (let x = 0; x < 512; x += 32) {
    g.fillRect(x, 0, 16, 14)
    g.fillRect(x + 16, 114, 16, 14)
  }
  g.font = 'bold 56px Arial Black, Arial'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  g.fillText(text, 256, 68)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeChevronTexture() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = 'rgba(0,0,0,0)'
  g.clearRect(0, 0, 128, 128)
  g.fillStyle = '#ffd166'
  for (let i = 0; i < 2; i++) {
    const y = 18 + i * 58
    g.beginPath()
    g.moveTo(16, y)
    g.lineTo(64, y + 32)
    g.lineTo(112, y)
    g.lineTo(112, y + 20)
    g.lineTo(64, y + 54)
    g.lineTo(16, y + 20)
    g.closePath()
    g.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function disposeObject(root) {
  root.traverse((o) => {
    if (o.userData?.sharedAsset) return
    if (o.geometry) o.geometry.dispose()
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      mats.forEach((m) => {
        for (const key of Object.keys(m)) {
          const v = m[key]
          if (v && v.isTexture) v.dispose()
        }
        m.dispose()
      })
    }
  })
}
