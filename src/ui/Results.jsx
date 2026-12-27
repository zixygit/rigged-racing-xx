import React from 'react'
import { formatTime } from '../game/math.js'
import AccessibleModal from './AccessibleModal.jsx'

const placeWord = (p) => (p === 1 ? 'Victory!' : p === 2 ? 'So close!' : p === 3 ? 'On the podium!' : 'Keep pushing!')

export default function Results({ results, onRestart, onTracks, onContinueCup, onMenu }) {
  if (!results) return null

  if (results.rookieRun) {
    return (
      <AccessibleModal titleId="results-title" className="resultsModal" onClose={onMenu}>
        <div className="resultsHead">
          <div>
            <div className="kicker">Rookie Run Complete · No record saved</div>
            <h2 id="results-title">You're ready!</h2>
            <div className="placeLine">
              You completed your warm-up lap on <b>{results.trackName}</b> in {formatTime(results.time)}.
            </div>
          </div>
          <div className="placeBubble">
            <span aria-hidden="true">✓</span>
            <strong>GO</strong>
          </div>
        </div>
        <p className="cardDesc" style={{ marginBottom: 14 }}>
          You can replay Rookie Run or adjust driving assists anytime in <b>Settings → Gameplay</b>.
        </p>
        <div className="btnRow">
          <button className="primaryBtn" onClick={onMenu}>Back to Menu</button>
          <button className="ghostBtn" onClick={onRestart}>Replay Rookie Run</button>
        </div>
      </AccessibleModal>
    )
  }

  if (results.mode === 'timeTrial') {
    return (
      <AccessibleModal titleId="results-title" className="resultsModal" onClose={onMenu}>
        <div className="resultsHead">
          <div>
            <div className="kicker">
              Time Trial · {results.trackName} · {results.laps} lap{results.laps > 1 ? 's' : ''}
              {results.assisted ? ' · ASSISTED' : ''}
            </div>
            <h2 id="results-title">{results.ttImprovedTotal ? 'New Personal Best!' : 'Run Complete'}</h2>
            <div className="placeLine">
              {results.ttImprovedTotal && <span className="pbBadge">NEW PB</span>}
              {results.assisted && <span className="assistTag">ASSISTED</span>}
              {results.ttDeltaTotal != null && results.ttDeltaTotal !== 0 && (
                <span> Delta vs previous PB: <b>{results.ttDeltaTotal > 0 ? `+${results.ttDeltaTotal.toFixed(2)}s` : `${results.ttDeltaTotal.toFixed(2)}s`}</b></span>
              )}
            </div>
          </div>
          <div className="placeBubble">
            <span aria-hidden="true">⏱</span>
            <strong>TT</strong>
          </div>
        </div>
        <div className="resultStats">
          <div>
            <span>Total time</span>
            <strong>{formatTime(results.time)}</strong>
          </div>
          <div>
            <span>Best lap</span>
            <strong>{formatTime(results.bestLap)}</strong>
          </div>
          <div>
            <span>Condition</span>
            <strong>{results.conditionLabel || results.weather}</strong>
          </div>
        </div>
        <div className="btnRow">
          <button className="primaryBtn" onClick={onRestart}>Retry vs Ghost</button>
          <button className="ghostBtn" onClick={onTracks}>Tracks</button>
          <button className="ghostBtn" onClick={onMenu}>Menu</button>
        </div>
      </AccessibleModal>
    )
  }

  return (
    <AccessibleModal titleId="results-title" className="resultsModal" onClose={onMenu}>
      <div className="resultsHead">
        <div>
          <div className="kicker">
            {results.mode === 'daily' ? `Daily Challenge (${results.dailyDateKey}) · ` : ''}
            {results.mode === 'cup' ? 'Cup Round · ' : ''}
            {results.trackName} · {results.laps} laps
            {results.conditionLabel ? ` · ${results.conditionLabel}` : ''}
          </div>
          <h2 id="results-title">{placeWord(results.position)}</h2>
          <div className="placeLine">
            You finished <b>P{results.position}</b> of {results.total}
            {(results.isPersonalBest || results.dailyImproved) && <span className="pbBadge">NEW BEST</span>}
            {results.assisted && <span className="assistTag">ASSISTED</span>}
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

      {results.mode === 'daily' && results.dailyBestTime != null && (
        <div className="cupDoneBanner" role="status">
          Today's local best: <b>{formatTime(results.dailyBestTime)}</b> ({results.dailyImproved ? 'Improved!' : 'Keep pushing'})
        </div>
      )}

      <div className="standings">
        <div className="standingsHead">
          <span className="placeCell">#</span>
          <span className="dot" />
          <span className="nameCell">Car</span>
          <span className="timeCell">Total</span>
          <span className="gapCell">Gap</span>
          <span className="lapCell">Best lap</span>
        </div>
        {results.racers.map((r) => (
          <div key={r.name + r.position} className={`standingRow ${r.isPlayer ? 'me' : ''}`}>
            <span className="placeCell">{r.position}</span>
            <span className="dot" style={{ background: r.color }} aria-hidden="true" />
            <span className="nameCell">{r.name}{r.isPlayer ? ' (you)' : ''}</span>
            <span className="timeCell">{formatTime(r.time)}</span>
            <span className="gapCell">{r.position === 1 || !r.gap ? 'Leader' : `+${r.gap.toFixed(2)}s`}</span>
            <span className={`lapCell ${r.isFastestLap ? 'fastestLap' : ''}`}>
              {r.isFastestLap ? '⚡ ' : ''}{formatTime(r.bestLap)}
            </span>
          </div>
        ))}
      </div>

      <div className="btnRow">
        {results.mode === 'cup' && onContinueCup && (
          <button className="primaryBtn" onClick={onContinueCup}>Cup Standings</button>
        )}
        <button className={results.mode === 'cup' ? 'ghostBtn' : 'primaryBtn'} onClick={onRestart}>Race again</button>
        <button className="ghostBtn" onClick={onTracks}>Tracks</button>
        <button className="ghostBtn" onClick={onMenu}>Menu</button>
      </div>
    </AccessibleModal>
  )
}
