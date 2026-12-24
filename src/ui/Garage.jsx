import React from 'react'
import { BUGGIES, getBuggy } from '../game/data.js'
import { BuggyIcon, Panel, StatBars, hex } from './common.jsx'
import { kmh } from '../game/utils.js'

export default function Garage({ profile, onSelect, onBack }) {
  const activeId = getBuggy(profile.buggy).id
  const sorted = [...BUGGIES].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
  return (
    <Panel title="Garage" kicker="Ranked fastest to heaviest" onBack={onBack} wide>
      <div className="cardGrid garageGrid">
        {sorted.map((b) => {
          const selected = b.id === activeId
          return (
            <button
              key={b.id}
              className={`buggyCard ${selected ? 'selected' : ''}`}
              onClick={() => onSelect(b.id)}
              style={{ '--accent': hex(b.color) }}
            >
              <div className="cardTop">
                <span className={`rankPill tier-${(b.tier || 'c').toLowerCase()}`}>
                  #{b.rank} · {b.tier} · {b.rating}
                </span>
                <BuggyIcon buggy={b} size={148} />
                {selected && <span className="badge">Selected</span>}
              </div>
              <div className="cardTitle">
                <h3 style={{ color: hex(b.color) }}>{b.name}</h3>
                <span className="tagline">{b.tagline}</span>
              </div>
              <p className="cardDesc">{b.desc}</p>
              <div className="carMetaRow">
                <span>Top Speed</span>
                <strong>{kmh(b.stats.maxSpeed)} km/h</strong>
              </div>
              <StatBars stats={b.stats} showValues />
            </button>
          )
        })}
      </div>
    </Panel>
  )
}
