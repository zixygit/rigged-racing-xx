/**
 * Pure Cup Championship definitions, seeded AI rosters, scoring, tie-breaks,
 * Gold/Silver/Bronze medals, cosmetic paint unlock evaluator, and safe storage.
 */
import { mulberry32 } from './math.js'
import { BUGGIES, DRIVERS, AI_NAMES, DIFFICULTIES } from './data.js'

export const CUPS_STORAGE_KEY = 'tiderush.cups.v1'
export const CUP_POINTS = [10, 7, 5, 3, 2, 1]

export const CUPS = [
  {
    id: 'coastal_cup',
    name: 'Coastal Rookie Cup',
    tier: 'Bronze Series',
    seed: 10101,
    difficulty: 'easy',
    desc: 'Warm-up beach & dune series across Sunset Cove, Lagoon Loop and Dune Serpent.',
    rounds: [
      { trackId: 'cove', laps: 3, weather: 'clear', difficulty: 'easy' },
      { trackId: 'lagoon', laps: 3, weather: 'clear', difficulty: 'easy' },
      { trackId: 'serpent', laps: 3, weather: 'clear', difficulty: 'normal' },
    ],
  },
  {
    id: 'jungle_cup',
    name: 'Island Challenger Cup',
    tier: 'Silver Series',
    seed: 20202,
    difficulty: 'normal',
    desc: 'Twisting jungle & rain stages testing hairpins and braking landmarks.',
    rounds: [
      { trackId: 'gully', laps: 3, weather: 'clear', difficulty: 'normal' },
      { trackId: 'canopy', laps: 3, weather: 'rain', difficulty: 'normal' },
      { trackId: 'cove', laps: 3, weather: 'rain', difficulty: 'hard' },
    ],
  },
  {
    id: 'ember_cup',
    name: 'Volcanic Apex Cup',
    tier: 'Gold Series',
    seed: 30303,
    difficulty: 'hard',
    desc: 'Ash vents, black ice, and steep switchbacks under punishing conditions.',
    rounds: [
      { trackId: 'ridge', laps: 3, weather: 'clear', difficulty: 'hard' },
      { trackId: 'frost', laps: 3, weather: 'rain', difficulty: 'hard' },
      { trackId: 'serpent', laps: 3, weather: 'storm', difficulty: 'hard' },
    ],
  },
  {
    id: 'grand_cup',
    name: 'Grand Master Cup',
    tier: 'Legend Series',
    seed: 40404,
    difficulty: 'legend',
    desc: 'The ultimate 3-round storm championship across the toughest circuits.',
    rounds: [
      { trackId: 'canopy', laps: 3, weather: 'storm', difficulty: 'legend' },
      { trackId: 'ridge', laps: 3, weather: 'rain', difficulty: 'legend' },
      { trackId: 'frost', laps: 5, weather: 'storm', difficulty: 'extreme' },
    ],
  },
]

export function getCup(cupId) {
  return CUPS.find((c) => c.id === cupId) || CUPS[0]
}

/**
 * Points for finishing position (1-indexed).
 * P1..P6 -> 10/7/5/3/2/1; positions beyond P6 score 1 point minimum for completing.
 */
export function scoreForPosition(pos) {
  const p = Math.max(1, Math.floor(Number(pos) || 1))
  return p <= CUP_POINTS.length ? CUP_POINTS[p - 1] : 1
}

export function roundMedalForPosition(pos) {
  if (pos === 1) return 'gold'
  if (pos === 2) return 'silver'
  if (pos === 3) return 'bronze'
  return null
}

export function cupMedalForStanding(pos, completedAll) {
  if (!completedAll) return null
  if (pos === 1) return 'gold'
  if (pos <= 3) return 'silver'
  return 'bronze'
}

export function medalRank(m) {
  return m === 'gold' ? 3 : m === 'silver' ? 2 : m === 'bronze' ? 1 : 0
}

/**
 * Deterministic AI roster shared across all rounds of a cup.
 */
export function buildCupRoster(cup, playerCarId, playerDriverId) {
  const rng = mulberry32((cup.seed || 10101) >>> 0)
  const diff = DIFFICULTIES[cup.difficulty] || DIFFICULTIES.normal
  const aiCount = Math.max(3, diff.aiCount || 5)
  const aiCars = BUGGIES.filter((b) => b.id !== playerCarId)
  const playerDriver = DRIVERS.find((d) => d.id === playerDriverId)
  const namePool = AI_NAMES.filter((n) => n !== playerDriver?.name)
  for (let i = namePool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[namePool[i], namePool[j]] = [namePool[j], namePool[i]]
  }
  const roster = []
  for (let i = 0; i < aiCount; i++) {
    const car = aiCars[i % aiCars.length]
    const name = namePool[i % namePool.length]
    const drv = DRIVERS.find((d) => d.name === name) || DRIVERS[(i + 2) % DRIVERS.length]
    roster.push({
      id: `ai_${i}`,
      name,
      buggyId: car.id,
      driverId: drv.id,
      color: '#' + car.color.toString(16).padStart(6, '0'),
      skillJitter: 0.97 + rng() * 0.06,
      lane: (i % 2 === 0 ? -1 : 1) * (1.5 + rng() * 3),
    })
  }
  return roster
}

/**
 * Computes sorted cup standings with tie-breaks:
 * 1) Total points (desc)
 * 2) Wins (desc)
 * 3) Best single finish (asc)
 * 4) Deterministic name order (asc)
 */
export function computeCupStandings(activeCup) {
  if (!activeCup) return []
  const map = new Map()
  const addEntry = (key, name, color, isPlayer) => {
    if (!map.has(key)) {
      map.set(key, { key, name, color, isPlayer, points: 0, wins: 0, bestFinish: 99, finishes: 0 })
    }
    return map.get(key)
  }

  const pCar = BUGGIES.find((b) => b.id === activeCup.playerCarId) || BUGGIES[0]
  addEntry('player', 'You', '#' + pCar.color.toString(16).padStart(6, '0'), true)
  for (const ai of activeCup.roster || []) {
    addEntry(ai.name, ai.name, ai.color, false)
  }

  for (const roundRes of Object.values(activeCup.roundResults || {})) {
    if (!roundRes || !Array.isArray(roundRes.racers)) continue
    for (const r of roundRes.racers) {
      const k = r.isPlayer ? 'player' : r.name
      const row = addEntry(k, r.isPlayer ? 'You' : r.name, r.color, !!r.isPlayer)
      row.points += scoreForPosition(r.position)
      if (r.position === 1) row.wins++
      if (r.position < row.bestFinish) row.bestFinish = r.position
      row.finishes++
    }
  }

  return [...map.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points
    if (b.wins !== a.wins) return b.wins - a.wins
    if (a.bestFinish !== b.bestFinish) return a.bestFinish - b.bestFinish
    return a.name.localeCompare(b.name)
  })
}

export function startNewCup(cupId, playerCarId, playerDriverId) {
  const cup = getCup(cupId)
  return {
    cupId: cup.id,
    playerCarId,
    playerDriverId,
    roster: buildCupRoster(cup, playerCarId, playerDriverId),
    roundResults: {}, // roundIdx -> { position, medal, racers, time, assisted }
    finished: false,
    finalMedal: null,
  }
}

/**
 * Records/replaces a single round result (never double-awards on retry!).
 */
export function recordCupRoundResult(cupState, cupProgress, roundIdx, results) {
  const cup = getCup(cupState.cupId)
  const next = {
    ...cupState,
    roundResults: {
      ...(cupState.roundResults || {}),
      [roundIdx]: {
        roundIdx,
        position: results.position,
        medal: roundMedalForPosition(results.position),
        time: results.time,
        bestLap: results.bestLap,
        assisted: !!results.assisted,
        racers: results.racers,
      },
    },
  }
  const doneCount = Object.keys(next.roundResults).length
  const standings = computeCupStandings(next)
  const playerRow = standings.find((s) => s.isPlayer)
  const playerStanding = standings.indexOf(playerRow) + 1
  const completedAll = doneCount >= cup.rounds.length
  const progress = {
    bestCupMedals: { ...(cupProgress?.bestCupMedals || {}) },
    bestRoundMedals: { ...(cupProgress?.bestRoundMedals || {}) },
    completedCups: cupProgress?.completedCups || 0,
    totalMedals: cupProgress?.totalMedals || 0,
  }

  const rKey = `${cup.id}:${roundIdx}`
  const rMedal = roundMedalForPosition(results.position)
  if (medalRank(rMedal) > medalRank(progress.bestRoundMedals[rKey])) {
    progress.bestRoundMedals[rKey] = rMedal
  }

  if (completedAll) {
    next.finished = true
    next.finalMedal = cupMedalForStanding(playerStanding, true)
    if (medalRank(next.finalMedal) > medalRank(progress.bestCupMedals[cup.id])) {
      progress.bestCupMedals[cup.id] = next.finalMedal
    }
  }
  progress.completedCups = Object.keys(progress.bestCupMedals).length
  progress.totalMedals =
    Object.values(progress.bestCupMedals).filter(Boolean).length +
    Object.values(progress.bestRoundMedals).filter(Boolean).length

  return { cupState: next, progress, standings, playerStanding }
}

function getStorage(storage) {
  if (storage) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function loadCupData(storage) {
  const store = getStorage(storage)
  const empty = { active: null, progress: { bestCupMedals: {}, bestRoundMedals: {}, completedCups: 0, totalMedals: 0 } }
  if (!store) return empty
  try {
    const raw = store.getItem(CUPS_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return empty
    return {
      active: parsed.active || null,
      progress: {
        bestCupMedals: parsed.progress?.bestCupMedals || {},
        bestRoundMedals: parsed.progress?.bestRoundMedals || {},
        completedCups: Number(parsed.progress?.completedCups) || 0,
        totalMedals: Number(parsed.progress?.totalMedals) || 0,
      },
    }
  } catch {
    return empty
  }
}

export function saveCupData(data, storage) {
  const store = getStorage(storage)
  if (!store) return
  try {
    store.setItem(CUPS_STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Ignore quota errors
  }
}

/**
 * Pure cosmetic paint unlock evaluation from cup/medal progress.
 */
export function evaluatePaintUnlocks(paints, cupProgress) {
  const medals = cupProgress?.bestCupMedals || {}
  const totalMedals = cupProgress?.totalMedals || 0
  const goldCount = Object.values(medals).filter((m) => m === 'gold').length
  return (paints || []).map((p) => {
    let unlocked = !p.unlock
    if (p.unlock?.type === 'cup_complete') {
      unlocked = !!medals[p.unlock.cupId]
    } else if (p.unlock?.type === 'cup_gold') {
      unlocked = medals[p.unlock.cupId] === 'gold'
    } else if (p.unlock?.type === 'total_medals') {
      unlocked = totalMedals >= p.unlock.count
    } else if (p.unlock?.type === 'gold_cups') {
      unlocked = goldCount >= p.unlock.count
    }
    return { ...p, unlocked }
  })
}
