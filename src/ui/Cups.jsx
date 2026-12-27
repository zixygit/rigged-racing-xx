import React from 'react'
import { CUPS, getCup, computeCupStandings } from '../game/cups.js'
import { getTrack, getBuggy, getDriver } from '../game/data.js'
import { Panel } from './common.jsx'

const medalIcon = (m) => (m === 'gold' ? '🥇' : m === 'silver' ? '🥈' : m === 'bronze' ? '🥉' : '—')

export default function Cups({ cupData, onStartCup, onPlayRound, onAbandon, onBack }) {
  const active = cupData?.active
  const progress = cupData?.progress || {}

  if (active) {
    const cup = getCup(active.cupId)
    const standings = computeCupStandings(active)
    const nextIdx = cup.rounds.findIndex((_, i) => !active.roundResults?.[i])
    const car = getBuggy(active.playerCarId)
    const drv = getDriver(active.playerDriverId)

    return (
      <Panel title={cup.name} kicker={`${cup.tier} · ${car.name} · ${drv.name}`} onBack={onBack} wide>
        <div className="cupRounds">
          {cup.rounds.map((r, i) => {
            const trk = getTrack(r.trackId)
            const res = active.roundResults?.[i]
            return (
              <div key={i} className={`cupRoundCard ${res ? 'done' : i === nextIdx ? 'next' : ''}`}>
                <div className="cupRoundTitle">
                  <strong>Round {i + 1}: {trk.name}</strong>
                  <span>{r.laps} laps · {r.weather} · {r.difficulty}</span>
                </div>
                <div className="cupRoundMeta">
                  {res ? (
                    <>
                      <span>{medalIcon(res.medal)} P{res.position}{res.assisted ? ' (Assisted)' : ''}</span>
                      <button className="ghostBtn small" onClick={() => onPlayRound(i)}>Retry</button>
                    </>
                  ) : i === nextIdx ? (
                    <button className="primaryBtn smallBtn" onClick={() => onPlayRound(i)}>Race Round {i + 1}</button>
                  ) : (
                    <span className="pill">Upcoming</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="standings" style={{ marginTop: 14 }}>
          <div className="standingsHead">
            <span className="placeCell">#</span>
            <span className="dot" />
            <span className="nameCell">Racer</span>
            <span className="timeCell">Pts</span>
            <span className="lapCell">Wins</span>
          </div>
          {standings.map((s, i) => (
            <div key={s.key} className={`standingRow ${s.isPlayer ? 'me' : ''}`}>
              <span className="placeCell">{i + 1}</span>
              <span className="dot" style={{ background: s.color }} />
              <span className="nameCell">{s.name}{s.isPlayer ? ' (you)' : ''}</span>
              <span className="timeCell">{s.points}</span>
              <span className="lapCell">{s.wins}</span>
            </div>
          ))}
        </div>

        {active.finished && (
          <div className="cupDoneBanner" role="status">
            {medalIcon(active.finalMedal)} Championship Complete — Final Medal: <b>{(active.finalMedal || 'none').toUpperCase()}</b>
          </div>
        )}

        <div className="btnRow">
          {nextIdx >= 0 && (
            <button className="primaryBtn" onClick={() => onPlayRound(nextIdx)}>
              Continue Cup (Round {nextIdx + 1})
            </button>
          )}
          <button className="ghostBtn" onClick={() => onStartCup(cup.id)}>Restart Cup</button>
          <button className="ghostBtn" onClick={onAbandon}>Leave Cup</button>
        </div>
      </Panel>
    )
  }

  return (
    <Panel title="Cups" kicker={`Medals earned: ${progress.totalMedals || 0}`} onBack={onBack} wide>
      <div className="cardGrid trackGrid">
        {CUPS.map((cup) => {
          const bestMedal = progress.bestCupMedals?.[cup.id]
          return (
            <div key={cup.id} className="trackCard cupCard">
              <div className="cardTitle">
                <h3>{cup.name}</h3>
                <span className="tagline">{cup.tier} · 3 rounds</span>
              </div>
              <p className="cardDesc">{cup.desc}</p>
              <div className="trackFoot">
                <span className="pill">Best {medalIcon(bestMedal)}</span>
                <button className="primaryBtn smallBtn" onClick={() => onStartCup(cup.id)}>
                  Start Cup
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <p className="settingsNote" style={{ marginTop: 12 }}>
        Scoring: P1=10, P2=7, P3=5, P4=3, P5=2, P6=1. Ties break by wins, best single finish, then name.
      </p>
    </Panel>
  )
}
