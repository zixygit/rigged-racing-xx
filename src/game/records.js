/**
 * Versioned race record storage & querying (v3).
 * Buckets records by track + laps + difficulty + carClass + weather so
 * incompatible runs are never ranked together. Legacy v2 data is ignored
 * without mutating it; Clear removes both v3 and v2 safely.
 */

export const RECORDS_KEY = 'tiderush.times.v3'
export const LEGACY_RECORDS_KEY = 'tiderush.times.v2'
export const TT_RECORDS_KEY = 'tiderush.tt.v1'
export const TT_RULES_VERSION = 1
export const MAX_RECORDS_PER_BUCKET = 8

function getStorage(storage) {
  if (storage) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function normalizeWeather(weather) {
  return ['clear', 'rain', 'storm'].includes(weather) ? weather : 'clear'
}

export function makeRecordKey({ trackId, laps, difficulty, carClass, weather = 'clear', assisted = false }) {
  const t = String(trackId || 'cove')
  const l = Number(laps) || 3
  const d = String(difficulty || 'normal')
  const c = String(carClass || 'S').toUpperCase()
  const w = normalizeWeather(weather)
  const a = assisted ? 'A' : 'U'
  return `${t}|${l}|${d}|${c}|${w}|${a}`
}

export function parseRecordKey(key) {
  const parts = String(key || '').split('|')
  if (parts.length !== 5 && parts.length !== 6) return null
  return {
    trackId: parts[0],
    laps: Number(parts[1]) || 3,
    difficulty: parts[2],
    carClass: parts[3],
    weather: normalizeWeather(parts[4]),
    assisted: parts[5] === 'A',
  }
}

function isValidEntry(e) {
  return (
    e &&
    typeof e === 'object' &&
    Number.isFinite(e.time) &&
    e.time > 0 &&
    typeof e.buggy === 'string'
  )
}

export function loadRecords(storage) {
  const store = getStorage(storage)
  if (!store) return {}
  try {
    const raw = store.getItem(RECORDS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const clean = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (!parseRecordKey(k) || !Array.isArray(v)) continue
      clean[k] = v.filter(isValidEntry).sort((a, b) => a.time - b.time).slice(0, MAX_RECORDS_PER_BUCKET)
    }
    return clean
  } catch {
    return {}
  }
}

export function saveRecord(entry, storage) {
  const store = getStorage(storage)
  const weather = normalizeWeather(entry?.weather)
  const assisted = !!entry?.assisted
  const key = makeRecordKey({
    trackId: entry.trackId,
    laps: entry.laps,
    difficulty: entry.difficulty,
    carClass: entry.carClass,
    weather,
    assisted,
  })
  const all = loadRecords(store)
  const prevBest = all[key]?.[0]?.time ?? Infinity
  const sanitized = {
    name: String(entry.name || 'You'),
    buggy: String(entry.buggy || 'agera'),
    driverId: String(entry.driverId || 'kai'),
    carClass: String(entry.carClass || 'S').toUpperCase(),
    trackId: String(entry.trackId || 'cove'),
    laps: Number(entry.laps) || 3,
    difficulty: String(entry.difficulty || 'normal'),
    weather,
    assisted,
    position: Number(entry.position) || 1,
    time: Number(entry.time),
    bestLap: Number.isFinite(entry.bestLap) && entry.bestLap > 0 ? Number(entry.bestLap) : Number(entry.time) / Math.max(1, Number(entry.laps) || 1),
    date: Number(entry.date) || Date.now(),
  }
  const list = [...(all[key] || []), sanitized]
  list.sort((a, b) => a.time - b.time)
  all[key] = list.slice(0, MAX_RECORDS_PER_BUCKET)
  const isPersonalBest = sanitized.time < prevBest
  if (store) {
    try {
      store.setItem(RECORDS_KEY, JSON.stringify(all))
    } catch {
      // Ignore quota errors safely
    }
  }
  return { all, isPersonalBest, key }
}

export function clearAllRecords(storage) {
  const store = getStorage(storage)
  if (!store) return {}
  try {
    store.removeItem(RECORDS_KEY)
    store.removeItem(LEGACY_RECORDS_KEY)
    store.removeItem(TT_RECORDS_KEY)
  } catch {
    // Ignore storage access errors
  }
  return {}
}

/**
 * Separate Time Trial record store keyed by:
 * track + car + laps + weather + driver + assisted + rulesVersion.
 */
export function makeTimeTrialKey({ trackId, buggyId, laps, weather = 'clear', driverId = 'kai', assisted = false, rulesVersion = TT_RULES_VERSION }) {
  return [
    String(trackId || 'cove'),
    String(buggyId || 'agera'),
    Number(laps) || 3,
    normalizeWeather(weather),
    String(driverId || 'kai'),
    assisted ? 'A' : 'U',
    `r${rulesVersion}`,
  ].join('|')
}

export function loadTimeTrialRecords(storage) {
  const store = getStorage(storage)
  if (!store) return {}
  try {
    const raw = store.getItem(TT_RECORDS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed
  } catch {
    return {}
  }
}

export function saveTimeTrialRecord(entry, storage) {
  const store = getStorage(storage)
  const key = makeTimeTrialKey({
    trackId: entry.trackId,
    buggyId: entry.buggyId || entry.buggy,
    laps: entry.laps,
    weather: entry.weather,
    driverId: entry.driverId,
    assisted: entry.assisted,
  })
  const all = loadTimeTrialRecords(store)
  const prev = all[key] || null
  const time = Number(entry.time)
  const bestLap = Number.isFinite(entry.bestLap) && entry.bestLap > 0 ? Number(entry.bestLap) : time
  const improvedTotal = !prev || !Number.isFinite(prev.bestTotal) || time < prev.bestTotal
  const improvedLap = !prev || !Number.isFinite(prev.bestLap) || bestLap < prev.bestLap
  const prevTotal = prev?.bestTotal ?? null
  const prevLap = prev?.bestLap ?? null

  all[key] = {
    key,
    trackId: entry.trackId,
    buggyId: entry.buggyId || entry.buggy,
    driverId: entry.driverId || 'kai',
    laps: Number(entry.laps) || 3,
    weather: normalizeWeather(entry.weather),
    assisted: !!entry.assisted,
    rulesVersion: TT_RULES_VERSION,
    bestTotal: improvedTotal ? time : prev.bestTotal,
    bestLap: improvedLap ? bestLap : prev.bestLap,
    updatedAt: Date.now(),
  }
  if (store) {
    try {
      store.setItem(TT_RECORDS_KEY, JSON.stringify(all))
    } catch {
      // Fail silently
    }
  }
  return {
    all,
    key,
    record: all[key],
    improvedTotal,
    improvedLap,
    prevTotal,
    prevLap,
    deltaTotal: prevTotal != null ? time - prevTotal : 0,
  }
}

export function queryRecords(all, { trackId, laps, difficulty, carClass = 'ALL', weather = 'clear', assisted = false }) {
  if (!all || typeof all !== 'object') return []
  const w = normalizeWeather(weather)
  const cls = String(carClass || 'ALL').toUpperCase()
  const assistFilter = assisted === 'ALL' ? 'ALL' : !!assisted
  if (cls !== 'ALL' && assistFilter !== 'ALL') {
    const key = makeRecordKey({ trackId, laps, difficulty, carClass: cls, weather: w, assisted: assistFilter })
    return all[key] || []
  }
  const rows = []
  for (const [k, list] of Object.entries(all)) {
    const meta = parseRecordKey(k)
    if (!meta) continue
    if (
      meta.trackId === trackId &&
      meta.laps === Number(laps) &&
      meta.difficulty === difficulty &&
      meta.weather === w &&
      (cls === 'ALL' || meta.carClass === cls) &&
      (assistFilter === 'ALL' || meta.assisted === assistFilter)
    ) {
      rows.push(...list)
    }
  }
  rows.sort((a, b) => a.time - b.time)
  return rows.slice(0, MAX_RECORDS_PER_BUCKET)
}
