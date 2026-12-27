import { describe, it, expect } from 'vitest'
import { DRIVERS, PAINTS } from '../src/game/data.js'
import {
  CUPS,
  scoreForPosition,
  roundMedalForPosition,
  cupMedalForStanding,
  buildCupRoster,
  startNewCup,
  recordCupRoundResult,
  computeCupStandings,
  evaluatePaintUnlocks,
} from '../src/game/cups.js'

describe('drivers, cups, medals & cosmetic paints', () => {
  it('gives all 10 drivers valid modest perks with no empty descriptions', () => {
    expect(DRIVERS).toHaveLength(10)
    for (const d of DRIVERS) {
      expect(d.perk.length).toBeGreaterThan(0)
      const keys = Object.keys(d.bonus)
      expect(keys.length).toBe(1)
      const val = d.bonus[keys[0]]
      if (keys[0].endsWith('Mul')) {
        expect(val).toBeGreaterThanOrEqual(1.03)
        expect(val).toBeLessThanOrEqual(1.07)
      } else {
        expect(val).toBeGreaterThan(0)
        expect(val).toBeLessThanOrEqual(0.1)
      }
    }
  })

  it('produces deterministic cup rosters, prevents double-awarding on retry, and awards medals & paints', () => {
    const cup = CUPS[0]
    expect(buildCupRoster(cup, 'agera', 'kai')).toEqual(buildCupRoster(cup, 'agera', 'kai'))
    expect(scoreForPosition(1)).toBe(10)
    expect(scoreForPosition(2)).toBe(7)
    expect(scoreForPosition(6)).toBe(1)
    expect(roundMedalForPosition(1)).toBe('gold')
    expect(cupMedalForStanding(1, true)).toBe('gold')
    expect(cupMedalForStanding(4, true)).toBe('bronze')

    let state = startNewCup(cup.id, 'agera', 'kai')
    let prog = { bestCupMedals: {}, bestRoundMedals: {}, completedCups: 0, totalMedals: 0 }
    const fakeRacers = (pPos) => [
      { name: 'You', isPlayer: true, position: pPos, color: '#fff' },
      ...state.roster.map((ai, i) => ({ name: ai.name, isPlayer: false, position: i + (i + 1 >= pPos ? 2 : 1), color: ai.color })),
    ]

    // Finish round 0 in P2, then retry round 0 in P1 -> score must replace (10), never add (17)!
    const r0a = recordCupRoundResult(state, prog, 0, { position: 2, time: 60, bestLap: 20, racers: fakeRacers(2) })
    const r0b = recordCupRoundResult(r0a.cupState, r0a.progress, 0, { position: 1, time: 58, bestLap: 19, racers: fakeRacers(1) })
    const playerPts = computeCupStandings(r0b.cupState).find((s) => s.isPlayer).points
    expect(playerPts).toBe(10)

    const r1 = recordCupRoundResult(r0b.cupState, r0b.progress, 1, { position: 1, time: 59, bestLap: 19, racers: fakeRacers(1) })
    const r2 = recordCupRoundResult(r1.cupState, r1.progress, 2, { position: 1, time: 61, bestLap: 20, racers: fakeRacers(1) })
    expect(r2.cupState.finished).toBe(true)
    expect(r2.cupState.finalMedal).toBe('gold')

    // Unlock evaluation unlocks Coastal Gold after completing Coastal Rookie Cup
    const before = evaluatePaintUnlocks(PAINTS, { bestCupMedals: {}, totalMedals: 0 })
    expect(before.filter((p) => p.unlocked).length).toBeGreaterThanOrEqual(4)
    expect(before.find((p) => p.id === 'coastal_gold').unlocked).toBe(false)

    const after = evaluatePaintUnlocks(PAINTS, r2.progress)
    expect(after.find((p) => p.id === 'coastal_gold').unlocked).toBe(true)
  })
})
