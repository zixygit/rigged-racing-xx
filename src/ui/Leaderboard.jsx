import React, { useState } from 'react'
import { TRACKS, getBuggy } from '../game/data.js'
import { Panel, hex } from './common.jsx'
import { formatTime } from '../game/utils.js'

export default function Leaderboard({ bests, activeTrack, onClear, onBack }) {
  const [tab, setTab] = useState(activeTrack || TRACKS[0].id)
  const list = bests[tab] || []

  return (
    <Panel title="Records" kicker="Island hall of fame" onBack={onBack} wide>
      <div className="tabs">
        {TRACKS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.name}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="emptyBoard">
          <div className="trophy">🏆</div>
          <p>No times yet on this track. Win a race and set the first record.</p>
        </div>
      ) : (
        <div className="board">
          <div className="boardHead">
            <span>#</span>
            <span>Driver</span>
            <span>Buggy</span>
            <span>Time</span>
          </div>
          {list.map((e, i) => {
            const buggy = getBuggy(e.buggy)
            return (
              <div key={e.date + '-' + i} className={`boardRow place-${i + 1}`}>
                <span className="boardPlace">{i + 1}</span>
                <span>{e.name || 'Racer'}</span>
                <span className="buggyCell">
                  <i style={{ background: hex(buggy.color) }} />
                  {buggy.name}
                </span>
                <span className="boardTime">{formatTime(e.time)}</span>
              </div>
            )
          })}
        </div>
      )}
      <div className="boardFoot">
        <span>Times are stored on this device.</span>
        <button className="ghostBtn small" onClick={onClear}>Clear records</button>
      </div>
    </Panel>
  )
}
