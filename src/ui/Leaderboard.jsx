import React, { useState } from 'react'
import { TRACKS, DIFFICULTIES, getBuggy } from '../game/data.js'
import { queryRecords } from '../game/records.js'
import { WEATHER_CONDITIONS } from '../game/conditions.js'
import { Panel, hex } from './common.jsx'
import { formatTime } from '../game/math.js'

const CLASSES = ['ALL', 'S', 'A', 'B', 'C']
const LAP_OPTIONS = [1, 3, 5]

export default function Leaderboard({ bests, activeTrack, defaultLaps = 3, defaultDifficulty = 'normal', defaultWeather = 'clear', onClear, onBack }) {
  const [trackId, setTrackId] = useState(activeTrack || TRACKS[0].id)
  const [laps, setLaps] = useState(defaultLaps)
  const [difficulty, setDifficulty] = useState(defaultDifficulty)
  const [carClass, setCarClass] = useState('ALL')
  const [weather, setWeather] = useState(defaultWeather)
  const [assistedFilter, setAssistedFilter] = useState(false)

  const list = queryRecords(bests, { trackId, laps, difficulty, carClass, weather, assisted: assistedFilter })
  const track = TRACKS.find((t) => t.id === trackId) || TRACKS[0]
  const diffLabel = DIFFICULTIES[difficulty]?.label || difficulty
  const weatherLabel = WEATHER_CONDITIONS[weather]?.label || weather

  const onTabKeyDown = (e) => {
    const idx = TRACKS.findIndex((t) => t.id === trackId)
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      setTrackId(TRACKS[(idx + 1) % TRACKS.length].id)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setTrackId(TRACKS[(idx - 1 + TRACKS.length) % TRACKS.length].id)
    } else if (e.key === 'Home') {
      e.preventDefault()
      setTrackId(TRACKS[0].id)
    } else if (e.key === 'End') {
      e.preventDefault()
      setTrackId(TRACKS[TRACKS.length - 1].id)
    }
  }

  return (
    <Panel title="Records" kicker="Island hall of fame" onBack={onBack} wide>
      <div className="tabs" role="tablist" aria-label="Track leaderboards" onKeyDown={onTabKeyDown}>
        {TRACKS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={trackId === t.id}
            tabIndex={trackId === t.id ? 0 : -1}
            className={trackId === t.id ? 'on' : ''}
            onClick={() => setTrackId(t.id)}
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="boardFilters">
        <div className="filterGroup">
          <span className="filterLabel">Laps</span>
          {LAP_OPTIONS.map((n) => (
            <button key={n} className={`filterPill ${laps === n ? 'on' : ''}`} onClick={() => setLaps(n)}>
              {n}L
            </button>
          ))}
        </div>
        <div className="filterGroup">
          <span className="filterLabel">AI</span>
          {Object.entries(DIFFICULTIES).map(([id, d]) => (
            <button key={id} className={`filterPill ${difficulty === id ? 'on' : ''}`} onClick={() => setDifficulty(id)}>
              {d.label}
            </button>
          ))}
        </div>
        <div className="filterGroup">
          <span className="filterLabel">Class</span>
          {CLASSES.map((c) => (
            <button key={c} className={`filterPill ${carClass === c ? 'on' : ''}`} onClick={() => setCarClass(c)}>
              {c === 'ALL' ? 'All' : `${c}-Tier`}
            </button>
          ))}
        </div>
        <div className="filterGroup">
          <span className="filterLabel">Weather</span>
          {Object.entries(WEATHER_CONDITIONS).map(([id, w]) => (
            <button key={id} className={`filterPill ${weather === id ? 'on' : ''}`} onClick={() => setWeather(id)}>
              {w.icon} {w.label}
            </button>
          ))}
        </div>
        <div className="filterGroup">
          <span className="filterLabel">Assists</span>
          <button className={`filterPill ${assistedFilter === false ? 'on' : ''}`} onClick={() => setAssistedFilter(false)}>
            Clean
          </button>
          <button className={`filterPill ${assistedFilter === true ? 'on' : ''}`} onClick={() => setAssistedFilter(true)}>
            Assisted
          </button>
          <button className={`filterPill ${assistedFilter === 'ALL' ? 'on' : ''}`} onClick={() => setAssistedFilter('ALL')}>
            All
          </button>
        </div>
      </div>

      <div className="boardSummary">
        Showing top 8 · <b>{track.name}</b> · {laps} lap{laps > 1 ? 's' : ''} · {diffLabel} AI · {carClass === 'ALL' ? 'All classes' : `${carClass}-Tier`} · {weatherLabel} · {assistedFilter === 'ALL' ? 'All runs' : assistedFilter ? 'Assisted' : 'Unassisted'}
      </div>

      {list.length === 0 ? (
        <div className="emptyBoard">
          <div className="trophy">🏆</div>
          <p>No times yet for this configuration. Finish a race to set the first record.</p>
        </div>
      ) : (
        <div className="board">
          <div className="boardHead boardHeadV3">
            <span>#</span>
            <span>Driver</span>
            <span>Car</span>
            <span>Condition</span>
            <span>Best lap</span>
            <span>Total</span>
          </div>
          {list.map((e, i) => {
            const buggy = getBuggy(e.buggy)
            return (
              <div key={e.date + '-' + i} className={`boardRow boardRowV3 place-${i + 1}`}>
                <span className="boardPlace">{i + 1}</span>
                <span>
                  {e.name || 'You'}
                  {e.assisted && <span className="assistTag">ASSIST</span>}
                </span>
                <span className="buggyCell">
                  <i style={{ background: hex(buggy.color) }} />
                  {buggy.name} ({e.carClass || buggy.tier})
                </span>
                <span className="condCell">{WEATHER_CONDITIONS[e.weather]?.label || 'Clear'}</span>
                <span className="boardTime">{formatTime(e.bestLap)}</span>
                <span className="boardTime">{formatTime(e.time)}</span>
              </div>
            )
          })}
        </div>
      )}
      <div className="boardFoot">
        <span>Versioned v3 records stored separately by track, laps, AI, class & weather.</span>
        <button className="ghostBtn small" onClick={onClear}>Clear records</button>
      </div>
    </Panel>
  )
}
