import * as THREE from 'three'

/**
 * Procedural PBR-ish texture factory.
 * Bark, leaves, grass, ground, rock and water normal maps are drawn on a
 * canvas at load time, so the game needs no image files and stays free.
 */

const cache = new Map()

function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')]
}

function toTexture(canvas, { srgb = true, repeat = [1, 1], aniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat[0], repeat[1])
  tex.anisotropy = aniso
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Height (luminance) to tangent-space normal map. */
function normalMapFrom(canvas, strength = 2) {
  const w = canvas.width
  const h = canvas.height
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data
  const [out, g] = makeCanvas(w, h)
  const img = g.createImageData(w, h)
  const lum = (x, y) => {
    const xx = ((x % w) + w) % w
    const yy = ((y % h) + h) % h
    const i = (yy * w + xx) * 4
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength
      let nx = -dx
      let ny = -dy
      const nz = 1
      const len = Math.hypot(nx, ny, nz)
      nx /= len
      ny /= len
      const i = (y * w + x) * 4
      img.data[i] = (nx * 0.5 + 0.5) * 255
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255
      img.data[i + 2] = (nz / len * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return out
}

function shade(hex, dl = 0, ds = 0, dh = 0) {
  return '#' + new THREE.Color(hex).offsetHSL(dh, ds, dl).getHexString()
}

function speckle(g, w, h, count, colors, min = 1, max = 4, alpha = 1) {
  for (let i = 0; i < count; i++) {
    g.globalAlpha = alpha * (0.35 + Math.random() * 0.65)
    g.fillStyle = colors[Math.floor(Math.random() * colors.length)]
    const s = min + Math.random() * (max - min)
    g.beginPath()
    g.arc(Math.random() * w, Math.random() * h, s, 0, Math.PI * 2)
    g.fill()
  }
  g.globalAlpha = 1
}

/** Bark: vertical ridges, cracks and moss. */
export function barkTextures(base = 0x6b4a30) {
  const key = 'bark' + base
  if (cache.has(key)) return cache.get(key)
  const w = 256
  const h = 512
  const [c, g] = makeCanvas(w, h)
  g.fillStyle = shade(base, 0)
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 300; i++) {
    g.globalAlpha = 0.25 + Math.random() * 0.4
    g.fillStyle = shade(base, (Math.random() - 0.5) * 0.35, 0, (Math.random() - 0.5) * 0.03)
    const x = Math.random() * w
    const y = Math.random() * h
    const bw = 1 + Math.random() * 6
    const bh = 20 + Math.random() * 180
    g.fillRect(x, y, bw, bh)
  }
  // Deep cracks.
  g.strokeStyle = shade(base, -0.22, 0, 0)
  for (let i = 0; i < 26; i++) {
    g.lineWidth = 1 + Math.random() * 2
    g.globalAlpha = 0.5
    g.beginPath()
    let x = Math.random() * w
    let y = Math.random() * h
    g.moveTo(x, y)
    for (let k = 0; k < 7; k++) {
      x += (Math.random() - 0.5) * 16
      y += 14 + Math.random() * 22
      g.lineTo(x, y)
    }
    g.stroke()
  }
  speckle(g, w, h, 500, [shade(base, 0.18), shade(base, -0.16)], 1, 3, 0.5)
  const map = toTexture(c, { repeat: [1, 1] })
  const normalMap = toTexture(normalMapFrom(c, 1.6), { srgb: false })
  const out = { map, normalMap }
  cache.set(key, out)
  return out
}

/** Rock faces: grain, cracks and light flecks. */
export function rockTextures(base = 0x7a8a70) {
  const key = 'rock' + base
  if (cache.has(key)) return cache.get(key)
  const w = 256
  const h = 256
  const [c, g] = makeCanvas(w, h)
  g.fillStyle = shade(base, 0)
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 900; i++) {
    g.globalAlpha = 0.3 + Math.random() * 0.5
    g.fillStyle = shade(base, (Math.random() - 0.5) * 0.4)
    const s = 2 + Math.random() * 14
    g.beginPath()
    g.ellipse(Math.random() * w, Math.random() * h, s, s * (0.5 + Math.random()), Math.random() * 3, 0, Math.PI * 2)
    g.fill()
  }
  speckle(g, w, h, 400, [shade(base, 0.3), shade(base, -0.3)], 0.6, 2, 0.6)
  const out = {
    map: toTexture(c, { repeat: [2, 2] }),
    normalMap: toTexture(normalMapFrom(c, 1.2), { srgb: false }),
  }
  cache.set(key, out)
  return out
}

/** Ground: grass, soil, mud, stones and fallen leaves. */
export function groundTextures(ground = 0x4f8a3a, ground2 = 0x3f7230) {
  const key = 'ground' + ground + '_' + ground2
  if (cache.has(key)) return cache.get(key)
  const w = 512
  const h = 512
  const [c, g] = makeCanvas(w, h)
  g.fillStyle = shade(ground, 0)
  g.fillRect(0, 0, w, h)
  // Grass clumps.
  for (let i = 0; i < 9000; i++) {
    g.globalAlpha = 0.25 + Math.random() * 0.55
    const tone = Math.random()
    g.fillStyle = tone < 0.5 ? shade(ground, 0.1 + Math.random() * 0.16, 0.05, 0.02) : shade(ground2, -0.05 + Math.random() * 0.16)
    const x = Math.random() * w
    const y = Math.random() * h
    g.save()
    g.translate(x, y)
    g.rotate((Math.random() - 0.5) * 0.8)
    g.fillRect(0, 0, 1 + Math.random() * 2, 4 + Math.random() * 12)
    g.restore()
  }
  // Bare soil and small damp patches.
  for (let i = 0; i < 16; i++) {
    g.globalAlpha = 0.25 + Math.random() * 0.2
    g.fillStyle = shade(0x6f5236, -0.1 + Math.random() * 0.24, 0.05)
    const rx = 5 + Math.random() * 16
    g.beginPath()
    g.ellipse(Math.random() * w, Math.random() * h, rx, rx * (0.5 + Math.random() * 0.6), Math.random() * 3, 0, Math.PI * 2)
    g.fill()
  }
  for (let i = 0; i < 10; i++) {
    g.globalAlpha = 0.18
    g.fillStyle = shade(0x3b2f22, 0.02, 0.1)
    g.beginPath()
    g.ellipse(Math.random() * w, Math.random() * h, 6 + Math.random() * 12, 4 + Math.random() * 8, Math.random() * 3, 0, Math.PI * 2)
    g.fill()
  }
  // Stones.
  for (let i = 0; i < 130; i++) {
    const s = 1.5 + Math.random() * 5
    g.globalAlpha = 0.55 + Math.random() * 0.4
    g.fillStyle = shade(0x8f8f8a, (Math.random() - 0.5) * 0.4)
    g.beginPath()
    g.ellipse(Math.random() * w, Math.random() * h, s, s * 0.8, Math.random() * 3, 0, Math.PI * 2)
    g.fill()
  }
  // Fallen leaves.
  for (let i = 0; i < 240; i++) {
    g.globalAlpha = 0.45 + Math.random() * 0.45
    g.fillStyle = Math.random() < 0.5 ? '#8a5a2a' : '#a9822f'
    g.save()
    g.translate(Math.random() * w, Math.random() * h)
    g.rotate(Math.random() * 6.28)
    g.beginPath()
    g.ellipse(0, 0, 2 + Math.random() * 3.5, 1 + Math.random() * 2, 0, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }
  g.globalAlpha = 1
  const out = {
    map: toTexture(c, { repeat: [240, 240] }),
    normalMap: toTexture(normalMapFrom(c, 0.8), { srgb: false }),
  }
  cache.set(key, out)
  return out
}

/** Leaf card atlas. Near white so instance color tints it. */
export function leafAtlas(kind = 'broad') {
  const key = 'leaf' + kind
  if (cache.has(key)) return cache.get(key)
  const w = 256
  const h = 256
  const [c, g] = makeCanvas(w, h)
  g.clearRect(0, 0, w, h)
  const tones = ['#eaf3dd', '#d7e6c6', '#f4f8e8', '#c9ddb6', '#bfd8ab']
  if (kind === 'needle') {
    // Lush fir boughs: thick overlapping pine sprays so mipmaps never vanish at distance.
    for (let b = 0; b < 5; b++) {
      const bx = 28 + b * 50
      g.strokeStyle = '#c5d6b2'
      g.lineWidth = 6
      g.beginPath()
      g.moveTo(bx, 250)
      g.quadraticCurveTo(bx + 8, 145, bx + 2, 16)
      g.stroke()
      for (let i = 0; i < 20; i++) {
        const t = i / 20
        const y = 242 - t * 212
        const len = 36 * (1 - t * 0.48)
        g.fillStyle = tones[i % tones.length]
        for (const s of [-1, 1]) {
          g.beginPath()
          g.moveTo(bx + 3, y + 6)
          g.lineTo(bx + 3 + s * len, y - 10)
          g.lineTo(bx + 3, y - 12)
          g.closePath()
          g.fill()
        }
      }
    }
  } else if (kind === 'frond') {
    // Full tropical palm frond: solid central rib with broad curved leaflets.
    g.strokeStyle = '#c8dba9'
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(128, 254)
    g.lineTo(128, 6)
    g.stroke()
    for (let i = 0; i < 30; i++) {
      const t = i / 30
      const y = 246 - t * 230
      const len = 48 + 64 * Math.sin(t * Math.PI)
      g.fillStyle = tones[i % tones.length]
      for (const s of [-1, 1]) {
        g.beginPath()
        g.moveTo(128, y + 5)
        g.quadraticCurveTo(128 + s * len * 0.55, y - 9, 128 + s * len, y + 18)
        g.quadraticCurveTo(128 + s * len * 0.55, y + 7, 128, y - 3)
        g.closePath()
        g.fill()
      }
    }
  } else {
    // Broad leaves in a natural cluster with gaps.
    for (let i = 0; i < 150; i++) {
      const x = 128 + (Math.random() - 0.5) * 200
      const y = 128 + (Math.random() - 0.5) * 200
      if (Math.hypot(x - 128, y - 128) > 118) continue
      if (Math.random() < 0.16) continue
      g.save()
      g.translate(x, y)
      g.rotate(Math.random() * 6.28)
      g.fillStyle = tones[Math.floor(Math.random() * tones.length)]
      g.globalAlpha = 0.85 + Math.random() * 0.15
      const s = 9 + Math.random() * 17
      g.beginPath()
      g.ellipse(0, 0, s, s * 0.52, 0, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = 'rgba(90,110,70,0.55)'
      g.lineWidth = 1.2
      g.beginPath()
      g.moveTo(-s, 0)
      g.lineTo(s, 0)
      g.stroke()
      g.restore()
    }
  }
  g.globalAlpha = 1
  const tex = toTexture(c, { repeat: [1, 1] })
  cache.set(key, tex)
  return tex
}

/** Grass tuft card, alpha-cut. */
export function grassTexture() {
  const key = 'grassBlade'
  if (cache.has(key)) return cache.get(key)
  const w = 128
  const h = 256
  const [c, g] = makeCanvas(w, h)
  g.clearRect(0, 0, w, h)
  const tones = ['#dfeccc', '#c8dbb4', '#ecf5da', '#b9d0a4']
  for (let i = 0; i < 16; i++) {
    const x = 8 + Math.random() * (w - 16)
    const bw = 3 + Math.random() * 6
    const bh = 90 + Math.random() * 150
    const lean = (Math.random() - 0.5) * 60
    g.fillStyle = tones[i % tones.length]
    g.beginPath()
    g.moveTo(x, h)
    g.quadraticCurveTo(x + lean * 0.5, h - bh * 0.55, x + lean, h - bh)
    g.quadraticCurveTo(x + lean * 0.5 + bw, h - bh * 0.55, x + bw, h)
    g.closePath()
    g.fill()
  }
  const tex = toTexture(c, { repeat: [1, 1] })
  cache.set(key, tex)
  return tex
}

/** Flower head card. */
export function flowerTexture() {
  const key = 'flower'
  if (cache.has(key)) return cache.get(key)
  const w = 128
  const h = 128
  const [c, g] = makeCanvas(w, h)
  g.clearRect(0, 0, w, h)
  // Stem and leaves.
  g.strokeStyle = '#7fa04a'
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(64, 128)
  g.lineTo(64, 70)
  g.stroke()
  g.fillStyle = '#8ab556'
  g.beginPath()
  g.ellipse(48, 100, 16, 7, -0.4, 0, 6.28)
  g.fill()
  g.fillStyle = '#f7f4e6'
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    g.beginPath()
    g.ellipse(64 + Math.cos(a) * 16, 58 + Math.sin(a) * 16, 14, 10, a, 0, 6.28)
    g.fill()
  }
  g.fillStyle = '#f4c63d'
  g.beginPath()
  g.arc(64, 58, 9, 0, 6.28)
  g.fill()
  const tex = toTexture(c)
  cache.set(key, tex)
  return tex
}

/** Water surface normal map from summed sine waves. */
export function waterNormals() {
  const key = 'waterNormal'
  if (cache.has(key)) return cache.get(key)
  const w = 256
  const h = 256
  const [c, g] = makeCanvas(w, h)
  const img = g.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x / w) * Math.PI * 2
      const v = (y / h) * Math.PI * 2
      const dx =
        Math.cos(u * 3 + v * 0.7) * 0.6 +
        Math.cos(u * 7 - v * 2 + 1.2) * 0.3 +
        Math.cos(u * 11 + v * 5 + 2.1) * 0.16
      const dy =
        Math.sin(v * 3 - u * 0.5) * 0.6 +
        Math.sin(v * 6 + u * 3 + 0.4) * 0.3 +
        Math.sin(v * 13 - u * 4 + 1.7) * 0.16
      let nx = -dx * 0.55
      let ny = -dy * 0.55
      const nz = 1
      const len = Math.hypot(nx, ny, nz)
      const i = (y * w + x) * 4
      img.data[i] = (nx / len * 0.5 + 0.5) * 255
      img.data[i + 1] = (ny / len * 0.5 + 0.5) * 255
      img.data[i + 2] = (nz / len * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const tex = toTexture(c, { srgb: false, repeat: [4, 4] })
  cache.set(key, tex)
  return tex
}

/** Small soft blob used for fake contact shading under distant props. */
export function softShadowTexture() {
  const key = 'softShadow'
  if (cache.has(key)) return cache.get(key)
  const [c, g] = makeCanvas(128, 128)
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62)
  grd.addColorStop(0, 'rgba(0,0,0,0.55)')
  grd.addColorStop(0.55, 'rgba(0,0,0,0.25)')
  grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  cache.set(key, tex)
  return tex
}
