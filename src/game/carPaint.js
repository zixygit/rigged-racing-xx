import * as THREE from 'three'

/**
 * Automotive two-layer clearcoat metallic flake paint shader + procedural
 * micro-flake normal map. The basecoat carries randomly tilted micro-flakes
 * that sparkle under sunlight and shift hue at grazing angles, while the
 * outer clearcoat stays glass-smooth for razor-sharp dynamic reflections.
 */

let flakeNormalCache = null

export function getFlakeNormalMap() {
  if (flakeNormalCache) return flakeNormalCache
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size, size)
  const d = img.data

  // Seeded PRNG so flake pattern is deterministic and silky smooth across reloads
  let seed = 0x51a7c0de
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }

  for (let i = 0; i < size * size; i++) {
    // Mostly upright basecoat normal with fine metallic micro-flake tilts
    let nx = 0
    let ny = 0
    const nz = 1.0
    if (rand() < 0.72) {
      const ang = rand() * Math.PI * 2
      const tilt = 0.08 + Math.pow(rand(), 1.4) * 0.34
      nx = Math.cos(ang) * tilt
      ny = Math.sin(ang) * tilt
    } else {
      nx = (rand() - 0.5) * 0.08
      ny = (rand() - 0.5) * 0.08
    }
    const len = Math.hypot(nx, ny, nz)
    const o = i * 4
    d[o] = Math.round(((nx / len) * 0.5 + 0.5) * 255)
    d[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255)
    d[o + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
    d[o + 3] = 255
  }

  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(9, 9)
  tex.anisotropy = 4
  tex.userData.shared = true
  flakeNormalCache = tex
  return tex
}

// Per-car body paint & glass material names (matches exported GLBs in public/models/cars/)
const PAINT_SPECS = {
  agera: {
    match: (n) => n === 'Car Texture',
    metalness: 0.78,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    flakeStrength: 0.95,
    flakeTint: 0x9ec8ff,
    flopColor: 0x2a4f8a,
    iridescence: 0.42,
  },
  senna: {
    match: (n) => n === 'BodyPaint' || n === 'OrangeBody',
    metalness: 0.62,
    roughness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    flakeStrength: 1.0,
    flakeTint: 0xffd08a,
    flopColor: 0xff2f00,
    iridescence: 0.38,
  },
  testarossa: {
    match: (n) => n === 'Body',
    metalness: 0.48,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    flakeStrength: 0.8,
    flakeTint: 0xff9b78,
    flopColor: 0x9e050c,
    iridescence: 0.28,
  },
  challenger: {
    match: (n) => n === 'Material',
    metalness: 0.66,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    flakeStrength: 0.95,
    flakeTint: 0xff8ea0,
    flopColor: 0x5c0615,
    iridescence: 0.36,
  },
  mustang: {
    match: (n) => n === 'Gloss Red',
    metalness: 0.54,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.038,
    flakeStrength: 0.88,
    flakeTint: 0xffb38a,
    flopColor: 0x8f0814,
    iridescence: 0.32,
  },
  gls580: {
    match: (n) => n === 'Polar_White',
    metalness: 0.32,
    roughness: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    flakeStrength: 0.68,
    flakeTint: 0xeaf4ff,
    flopColor: 0xc2d8ee,
    iridescence: 0.34,
  },
}

const GLASS_NAMES = /^(Window Glass|Windows|WindowsTint|Windows\.001|Glass|Glass\.001|Glass\.002|Translucent|Lights_Glass|Cam|Material\.009)$/
const CHROME_NAMES = /^(Mirror|Material\.002|Material\.003|Material\.006|Material\.007|Color_M01|Color_M02|Shining|material)$/

/**
 * Applies the two-layer clearcoat metallic flake shader to a car's paint
 * materials. Keeps the original base color and adds view-angle flake sparkle
 * + pearlescent Fresnel flop directly inside Three.js's PBR lighting pass.
 */
export function makeClearcoatFlakeMaterial(srcMat, spec) {
  const baseColor = srcMat.color ? srcMat.color.clone() : new THREE.Color(0xffffff)
  const flakeColor = new THREE.Color(spec.flakeTint ?? 0xffffff)
  const flopColor = new THREE.Color(spec.flopColor ?? baseColor)

  const mat = new THREE.MeshPhysicalMaterial({
    name: srcMat.name,
    color: baseColor,
    metalness: spec.metalness ?? 0.6,
    roughness: spec.roughness ?? 0.24,
    clearcoat: spec.clearcoat ?? 1.0,
    clearcoatRoughness: spec.clearcoatRoughness ?? 0.04,
    ior: 1.52,
    reflectivity: 1.0,
    iridescence: spec.iridescence ?? 0.35,
    iridescenceIOR: 1.38,
    iridescenceThicknessRange: [180, 480],
    envMapIntensity: 1.4,
    normalMap: getFlakeNormalMap(),
    normalScale: new THREE.Vector2(0.16, 0.16),
    clearcoatNormalScale: new THREE.Vector2(0, 0),
    side: srcMat.side ?? THREE.FrontSide,
  })

  mat.userData.reflective = true
  mat.userData.isCarPaint = true
  mat.userData.baseEnvIntensity = 1.4
  mat.userData.flakeUniforms = {
    uFlakeColor: { value: flakeColor },
    uFlakeStrength: { value: spec.flakeStrength ?? 0.85 },
    uFlopColor: { value: flopColor },
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlakeColor = mat.userData.flakeUniforms.uFlakeColor
    shader.uniforms.uFlakeStrength = mat.userData.flakeUniforms.uFlakeStrength
    shader.uniforms.uFlopColor = mat.userData.flakeUniforms.uFlopColor

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPaintObjPos;
        varying vec3 vPaintWorldPos;
        varying vec3 vPaintWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPaintObjPos = position;
        vPaintWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vPaintWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uFlakeColor;
        uniform float uFlakeStrength;
        uniform vec3 uFlopColor;
        varying vec3 vPaintObjPos;
        varying vec3 vPaintWorldPos;
        varying vec3 vPaintWorldNormal;

        float trFlakeHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        vec3 trFlakeNormal(vec3 p) {
          float h1 = trFlakeHash(floor(p));
          float h2 = trFlakeHash(floor(p) + vec3(19.19, 7.31, 41.73));
          float h3 = trFlakeHash(floor(p) + vec3(5.7, 29.3, 13.1));
          return normalize(vec3(h1 - 0.5, h2 - 0.5, h3 - 0.5));
        }`
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          vec3 N = normalize(vPaintWorldNormal);
          vec3 Vw = normalize(cameraPosition - vPaintWorldPos);
          float ndv = clamp(dot(N, Vw), 0.0, 1.0);
          float fresnelFlop = pow(1.0 - ndv, 2.6);

          // Pearlescent two-tone color flop across curved fenders & hood
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.55 + uFlopColor * 0.65, fresnelFlop * 0.42);

          // Dual-scale procedural metallic micro-flakes in car object space (zero UV seams!)
          vec3 fp1 = vPaintObjPos * 92.0;
          vec3 fp2 = vPaintObjPos * 165.0 + vec3(11.3, 4.7, 7.9);
          vec3 fn1 = trFlakeNormal(fp1);
          vec3 fn2 = trFlakeNormal(fp2);
          float spark1 = pow(max(dot(normalize(N + fn1 * 0.85), normalize(Vw + vec3(0.35, 0.72, 0.25))), 0.0), 42.0);
          float spark2 = pow(max(dot(normalize(N + fn2 * 0.9), normalize(Vw + vec3(-0.3, 0.82, 0.4))), 0.0), 64.0);
          float glintMask = smoothstep(0.54, 0.96, trFlakeHash(floor(fp1) + vec3(3.1)));
          float glint = (spark1 * 0.72 + spark2 * 0.95) * glintMask * (0.35 + 0.65 * (1.0 - fresnelFlop));

          vec3 sparkCol = mix(uFlakeColor, vec3(1.0, 0.98, 0.94), 0.45);
          gl_FragColor.rgb += sparkCol * glint * uFlakeStrength * 0.58;
        }
        #include <dithering_fragment>`
      )
  }
  mat.customProgramCacheKey = () => 'clearcoat-flake-v1'
  return mat
}

/**
 * Upgrades cloned car meshes: paint -> clearcoat metallic flake shader,
 * glass -> mirror-tinted clearcoat glass, chrome/rims -> high-reflection metal.
 * Returns the list of reflective materials so CubeCamera can drive live reflections.
 */
export function upgradeCarMaterials(carId, clone) {
  const spec = PAINT_SPECS[carId]
  const matMap = new Map()
  const reflectiveMats = []

  clone.traverse((o) => {
    if (!o.isMesh || !o.material) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    const next = mats.map((m) => {
      if (!m) return m
      if (matMap.has(m)) return matMap.get(m)
      let out = m
      const name = m.name || ''

      if (spec && spec.match(name)) {
        out = makeClearcoatFlakeMaterial(m, spec)
        out.userData.shared = false
        reflectiveMats.push(out)
      } else if (GLASS_NAMES.test(name) || (m.transparent && m.opacity < 0.85)) {
        out = new THREE.MeshPhysicalMaterial({
          name,
          color: m.color ? m.color.clone() : new THREE.Color(0x0b1118),
          metalness: 0.12,
          roughness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.5,
          reflectivity: 1.0,
          transparent: true,
          opacity: Math.min(0.68, m.opacity ?? 0.6),
          depthWrite: false,
          envMapIntensity: 1.65,
        })
        out.userData.reflective = true
        out.userData.baseEnvIntensity = 1.65
        reflectiveMats.push(out)
      } else if (CHROME_NAMES.test(name) || (m.metalness ?? 0) > 0.72) {
        out = m.clone()
        if ('envMapIntensity' in out) out.envMapIntensity = 1.45
        out.userData.reflective = true
        out.userData.baseEnvIntensity = 1.45
        reflectiveMats.push(out)
      } else {
        if ('envMapIntensity' in out) out.envMapIntensity = 1.0
      }

      matMap.set(m, out)
      return out
    })
    o.material = Array.isArray(o.material) ? next : next[0]
  })

  return reflectiveMats
}
