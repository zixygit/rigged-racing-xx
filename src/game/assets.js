import * as THREE from 'three'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * CC0 image-based lighting from Poly Haven.
 * The maps are used as scene environment (reflections and soft light),
 * never as a background, so the stylised skies stay in control.
 */
export const ENV_MAPS = {
  day: '/env/clear_1k.hdr',
  sunset: '/env/sunset_1k.hdr',
}

const cache = new Map()
const carCache = new Map()
const gltfLoader = new GLTFLoader()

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
 * Loads and caches a GLB car model once. Callers clone the returned scene
 * and mark cloned nodes with userData.sharedAsset = true so disposeObject()
 * never frees shared geometries/materials.
 */
export function loadCarModel(url) {
  if (!carCache.has(url)) {
    const promise = new Promise((resolve) => {
      gltfLoader.load(
        url,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => {
          console.warn('Failed to load car model:', url, err)
          resolve(null)
        }
      )
    })
    carCache.set(url, promise)
  }
  return carCache.get(url)
}
