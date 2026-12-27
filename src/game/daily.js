/**
 * Pure UTC-seeded Daily Challenge generator and local persistence.
 * Identical across timezones and refreshes for the same UTC date; rotates at UTC midnight.
 * Local only — no online leaderboard or server integrity claims.
 */
import { mulberry32 } from './math.js'
import { TRACKS, BUGGIES, DRIVERS } from './data.js'

export const DAILY_RULES_VERSION = 1
export const DAILY_STORAGE_KEY = 'tiderush.daily.v1'
export const DAILY_MAX_HISTORY = 30

const DAILY_DIFFICULTIES = ['normal', 'normal', 'hard', 'hard', 'legend']
const DAILY_WEATHERS = ['clear', 'clear', 'rain', 'storm']
const DAILY_TIMES = ['day', 'sunset', 'night', 'day']
const DAILY_LAPS = [3, 3, 5]

function getStorage(storage) {
  if (storage) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function getUtcDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function getMsUntilUtcMidnight(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
  return Math.max(0, next - d.getTime())
}

export function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0')
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const s = String(totalSec % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function hashString(str) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function buildDailySeed(dateKey, rulesVersion = DAILY_RULES_VERSION) {
  return hashString(`tiderush-daily:v${rulesVersion}:${dateKey}`)
}

export function buildDailyChallenge(dateKey = getUtcDateKey(), rulesVersion = DAILY_RULES_VERSION) {
  const seed = buildDailySeed(dateKey, rulesVersion)
  const rng = mulberry32(seed)
  const track = TRACKS[Math.floor(rng() * TRACKS.length)]
  const buggy = BUGGIES[Math.floor(rng() * BUGGIES.length)]
  const driver = DRIVERS[Math.floor(rng() * DRIVERS.length)]
  const difficulty = DAILY_DIFFICULTIES[Math.floor(rng() * DAILY_DIFFICULTIES.length)]
  const laps = DAILY_LAPS[Math.floor(rng() * DAILY_LAPS.length)]
  const weather = DAILY_WEATHERS[Math.floor(rng() * DAILY_WEATHERS.length)]
  const timeOfDay = DAILY_TIMES[Math.floor(rng() * DAILY_TIMES.length)]
  return {
    dateKey,
    rulesVersion,
    seed,
    trackId: track.id,
    trackName: track.name,
    buggyId: buggy.id,
    buggyName: buggy.name,
    driverId: driver.id,
    driverName: driver.name,
    difficulty,
    laps,
    weather,
    timeOfDay,
  }
}

export function loadDailyState(storage) {
  const store = getStorage(storage)
  if (!store) return { version: DAILY_RULES_VERSION, history: {} }
  try {
    const raw = store.getItem(DAILY_STORAGE_KEY)
    if (!raw) return { version: DAILY_RULES_VERSION, history: {} }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { version: DAILY_RULES_VERSION, history: {} }
    }
    const hist = parsed.history && typeof parsed.history === 'object' ? parsed.history : {}
    return { version: DAILY_RULES_VERSION, history: hist }
  } catch {
    return { version: DAILY_RULES_VERSION, history: {} }
  }
}

export function getDailyBest(state, dateKey, rulesVersion = DAILY_RULES_VERSION) {
  const rec = state?.history?.[dateKey]
  if (!rec || rec.rulesVersion !== rulesVersion) return null
  if (!Number.isFinite(rec.bestTime) || rec.bestTime <= 0) return null
  return rec
}

export function saveDailyResult(dateKey, result, storage, rulesVersion = DAILY_RULES_VERSION) {
  const store = getStorage(storage)
  const state = loadDailyState(store)
  const time = Number(result?.time)
  if (!Number.isFinite(time) || time <= 0) {
    return { state, improved: false, best: getDailyBest(state, dateKey, rulesVersion) }
  }
  const prev = getDailyBest(state, dateKey, rulesVersion)
  const improved = !prev || time < prev.bestTime
  if (improved) {
    state.history[dateKey] = {
      dateKey,
      rulesVersion,
      bestTime: time,
      bestLap: Number.isFinite(result.bestLap) && result.bestLap > 0 ? Number(result.bestLap) : time,
      position: Number(result.position) || 1,
      assisted: !!result.assisted,
      driverId: result.driverId || 'kai',
      buggyId: result.buggyId || 'agera',
      updatedAt: Date.now(),
    }
  }

  // Bound history to most recent DAILY_MAX_HISTORY UTC days
  const keys = Object.keys(state.history).sort().reverse()
  for (let i = DAILY_MAX_HISTORY; i < keys.length; i++) {
    delete state.history[keys[i]]
  }

  if (store) {
    try {
      store.setItem(DAILY_STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Ignore quota errors
    }
  }
  return { state, improved, best: state.history[dateKey] || null }
}
