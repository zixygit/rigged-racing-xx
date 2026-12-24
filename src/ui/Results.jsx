import React from 'react'
import { formatTime } from '../game/utils.js'

const placeWord = (p) => (p === 1 ? 'Victory!' : p === 2 ? 'So close!' : p === 3 ? 'On the podium!' : 'Keep pushing!')

export default function Results({ results, onRestart, onTracks, onMenu }) {
  if (!results) return null
  return (
    <div className="modalScrim">
      <div className="modal resultsModal">
        <div className="resultsHead">
          <div>
            <div className="kicker">{results.trackName} · {results.laps} laps</div>
            <h2>{placeWord(results.position)}</h2>
            <div className="placeLine">
              You finished <b>P{results.position}</b> of {results.total}
            </div>
          </div>
          <div className="placeBubble">
            <span>P</span>
            <strong>{results.position}</strong>
          </div>
        </div>

        <div className="resultStats">
          <div>
            <span>Race time</span>
            <strong>{formatTime(results.time)}</strong>
          </div>
          <div>
            <span>Best lap</span>
            <strong>{formatTime(results.bestLap)}</strong>
          </div>
          <div>
            <span>Difficulty</span>
            <strong style={{ textTransform: 'capitalize' }}>{results.difficulty}</strong>
          </div>
        </div>

        <div className="standings">
          <div className="standingsHead">
            <span className="placeCell">#</span>
            <span className="dot" />
            <span className="nameCell">Car</span>
            <span className="timeCell">Total</span>
            <span className="lapCell">Best lap</span>
          </div>
          {results.racers.map((r) => (
            <div key={r.name + r.position} className={`standingRow ${r.isPlayer ? 'me' : ''}`}>
              <span className="placeCell">{r.position}</span>
              <span className="dot" style={{ background: r.color }} />
              <span className="nameCell">{r.name}{r.isPlayer ? ' (you)' : ''}</span>
              <span className="timeCell">{r.time ? formatTime(r.time) : '—'}</span>
              <span className="lapCell">{r.bestLap ? formatTime(r.bestLap) : '—'}</span>
            </div>
          ))}
        </div>

        <div className="btnRow">
          <button className="primaryBtn" onClick={onRestart}>Race again</button>
          <button className="ghostBtn" onClick={onTracks}>Tracks</button>
          <button className="ghostBtn" onClick={onMenu}>Menu</button>
        </div>
      </div>
    </div>
  )
}
