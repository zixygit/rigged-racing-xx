import * as THREE from 'three'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'

/**
 * CC0 image-based lighting from Poly Haven.
 * The maps are used as scene environment (reflections and soft light),
 * never as a background, so the stylised skies stay in control.
 */
export const ENV_MAPS = {
  day: './env/clear_1k.hdr',
  sunset: './env/sunset_1k.hdr',
}

import { createAsyncCache } from './loader.js'

const cache = new Map()
const carAsyncCache = createAsyncCache(null)
const pbrCache = new Map()
const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('./draco/')
gltfLoader.setDRACOLoader(dracoLoader)
const texLoader = new THREE.TextureLoader()

/**
 * CC0 photoscanned PBR texture sets downloaded from Poly Haven (1K JPG).
 */
export const PBR_SETS = {
  asphalt: './textures/pbr/asphalt',
  beach: './textures/pbr/beach',
  desert: './textures/pbr/desert',
  jungle: './textures/pbr/jungle',
  alpine: './textures/pbr/alpine',
  rock: './textures/pbr/rock',
  bark: './textures/pbr/bark',
}

function loadTex(url, srgb = false) {
  return new Promise((resolve) => {
    texLoader.load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping
        tex.anisotropy = 8
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
        tex.userData.shared = true
        resolve(tex)
      },
      undefined,
      () => resolve(null)
    )
  })
}

export function loadPBRSet(name, repeat = [1, 1]) {
  const base = PBR_SETS[name]
  if (!base) return Promise.resolve(null)
  if (!pbrCache.has(name)) {
    const promise = Promise.all([
      loadTex(`${base}/diff.jpg`, true),
      loadTex(`${base}/nor.jpg`, false),
      loadTex(`${base}/rough.jpg`, false),
    ]).then(([map, normalMap, roughnessMap]) => {
      if (!map && !normalMap && !roughnessMap) return null
      return { map, normalMap, roughnessMap }
    })
    pbrCache.set(name, promise)
  }
  return pbrCache.get(name).then((set) => {
    if (!set) return null
    const cloneWithRepeat = (t) => {
      if (!t) return null
      const c = t.clone()
      c.needsUpdate = true
      c.wrapS = c.wrapT = THREE.RepeatWrapping
      c.repeat.set(repeat[0], repeat[1])
      c.anisotropy = 8
      c.colorSpace = t.colorSpace
      c.userData.shared = true
      return c
    }
    return {
      map: cloneWithRepeat(set.map),
      normalMap: cloneWithRepeat(set.normalMap),
      roughnessMap: cloneWithRepeat(set.roughnessMap),
    }
  })
}

export function loadEnvMap(url) {
  if (!cache.has(url)) {
    const promise = new Promise((resolve) => {
      new RGBELoader().load(
        url,
        (tex) => {
          tex.mapping = THREE.EquirectangularReflectionMapping
          resolve(tex)
        },
        undefined,
        () => resolve(null)
      )
    })
    cache.set(url, promise)
  }
  return cache.get(url)
}

/**
 * Loads and caches a GLB car model once with in-flight deduplication and safe
 * null fallback (never rejects unhandled; failed requests may be retried).
 */
export function loadCarModel(url) {
  if (!url) return Promise.resolve(null)
  return carAsyncCache.load(url, () => new Promise((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      () => resolve(null)
    )
  }))
}
