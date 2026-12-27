/**
 * Pure Time Trial ghost recorder, encoder/decoder, interpolator, and safe
 * localStorage persistence (zero Three.js / DOM dependency).
 */

export const GHOST_VERSION = 1
export const GHOST_SAMPLE_HZ = 30
export const GHOST_SAMPLE_INTERVAL = 1 / GHOST_SAMPLE_HZ
export const GHOST_MAX_SAMPLES = 3600 // 120 seconds max lap
export const GHOST_PREFIX = 'tiderush.ghost.v1.'
export const MAX_SAVED_GHOSTS = 16

function getStorage(storage) {
  if (storage) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

export function createGhostRecorder() {
  return {
    samples: [],
    nextSampleAt: 0,
    startedAt: 0,
    invalidated: false,
  }
}

export function resetGhostRecorder(rec, simTime = 0) {
  rec.samples = []
  rec.startedAt = simTime
  rec.nextSampleAt = 0
  rec.invalidated = false
}

export function recordGhostSample(rec, lapElapsed, pos, heading) {
  if (!rec || rec.invalidated || rec.samples.length >= GHOST_MAX_SAMPLES) return false
  if (lapElapsed < rec.nextSampleAt) return false
  rec.samples.push([
    +Number(lapElapsed).toFixed(3),
    +Number(pos.x).toFixed(2),
    +Number(pos.y).toFixed(2),
    +Number(pos.z).toFixed(2),
    +Number(heading).toFixed(3),
  ])
  rec.nextSampleAt = lapElapsed + GHOST_SAMPLE_INTERVAL
  return true
}

export function encodeGhost(samples, meta = {}) {
  const safeSamples = Array.isArray(samples) ? samples.slice(0, GHOST_MAX_SAMPLES) : []
  const duration = safeSamples.length ? safeSamples[safeSamples.length - 1][0] : 0
  return JSON.stringify({
    v: GHOST_VERSION,
    hz: GHOST_SAMPLE_HZ,
    duration,
    key: String(meta.key || ''),
    buggyId: String(meta.buggyId || 'agera'),
    driverId: String(meta.driverId || 'kai'),
    savedAt: Number(meta.savedAt) || Date.now(),
    samples: safeSamples,
  })
}

export function decodeGhost(raw, expectedKey = null) {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.v !== GHOST_VERSION) return null
    if (expectedKey && parsed.key && parsed.key !== expectedKey) return null
    if (!Array.isArray(parsed.samples) || parsed.samples.length < 2) return null
    const clean = []
    for (const s of parsed.samples) {
      if (!Array.isArray(s) || s.length < 5) return null
      if (!s.every((n) => Number.isFinite(Number(n)))) return null
      clean.push([Number(s[0]), Number(s[1]), Number(s[2]), Number(s[3]), Number(s[4])])
    }
    return {
      v: parsed.v,
      hz: Number(parsed.hz) || GHOST_SAMPLE_HZ,
      duration: Number(parsed.duration) || clean[clean.length - 1][0],
      key: parsed.key || '',
      buggyId: parsed.buggyId || 'agera',
      driverId: parsed.driverId || 'kai',
      savedAt: Number(parsed.savedAt) || 0,
      samples: clean,
    }
  } catch {
    return null
  }
}

/**
 * Interpolates ghost pose at simulation lap elapsed time t.
 * Returns null if ghost is missing/invalid or past sample end.
 */
export function sampleGhostAt(ghost, t) {
  if (!ghost || !Array.isArray(ghost.samples) || ghost.samples.length < 2) return null
  const arr = ghost.samples
  if (t <= arr[0][0]) {
    const s = arr[0]
    return { x: s[1], y: s[2], z: s[3], heading: s[4] }
  }
  const last = arr[arr.length - 1]
  if (t >= last[0]) {
    return { x: last[1], y: last[2], z: last[3], heading: last[4] }
  }
  // Binary search for bracketing samples
  let lo = 0
  let hi = arr.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid][0] <= t) lo = mid
    else hi = mid
  }
  const a = arr[lo]
  const b = arr[hi]
  const span = Math.max(1e-5, b[0] - a[0])
  const u = Math.max(0, Math.min(1, (t - a[0]) / span))
  return {
    x: a[1] + (b[1] - a[1]) * u,
    y: a[2] + (b[2] - a[2]) * u,
    z: a[3] + (b[3] - a[3]) * u,
    heading: a[4] + wrapAngle(b[4] - a[4]) * u,
  }
}

export function loadGhost(key, storage) {
  const store = getStorage(storage)
  if (!store || !key) return null
  try {
    return decodeGhost(store.getItem(GHOST_PREFIX + key), key)
  } catch {
    return null
  }
}

export function pruneGhosts(storage, maxEntries = MAX_SAVED_GHOSTS) {
  const store = getStorage(storage)
  if (!store || typeof store.length !== 'number') return
  try {
    const items = []
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i)
      if (!k || !k.startsWith(GHOST_PREFIX)) continue
      const decoded = decodeGhost(store.getItem(k))
      items.push({ k, savedAt: decoded?.savedAt ?? 0 })
    }
    if (items.length <= maxEntries) return
    items.sort((a, b) => b.savedAt - a.savedAt)
    for (let i = maxEntries; i < items.length; i++) {
      store.removeItem(items[i].k)
    }
  } catch {
    // Fail silently to keep timing playable
  }
}

export function saveGhost(key, samples, meta = {}, storage) {
  const store = getStorage(storage)
  if (!store || !key || !Array.isArray(samples) || samples.length < 2) return false
  try {
    const encoded = encodeGhost(samples, { ...meta, key })
    store.setItem(GHOST_PREFIX + key, encoded)
    pruneGhosts(store)
    return true
  } catch {
    return false
  }
}
