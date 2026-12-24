import React from 'react'
import { DRIVERS } from '../game/data.js'
import { Panel, hex } from './common.jsx'

function Avatar({ driver }) {
  return (
    <div className="avatar" style={{ '--suit': hex(driver.suit), '--helm': hex(driver.color) }}>
      <div className="avatarHead" />
      <div className="avatarBody" />
    </div>
  )
}

export default function CharacterSelect({ profile, onSelect, onBack }) {
  return (
    <Panel title="Drivers" kicker="Who is behind the wheel?" onBack={onBack} wide>
      <div className="cardGrid driverGrid">
        {DRIVERS.map((d) => {
          const selected = d.id === profile.driver
          return (
            <button
              key={d.id}
              className={`driverCard ${selected ? 'selected' : ''}`}
              onClick={() => onSelect(d.id)}
              style={{ '--helm': hex(d.color), '--suit': hex(d.suit) }}
            >
              <Avatar driver={d} />
              <h3>{d.name}</h3>
              <p>{d.perk}</p>
              {selected && <span className="badge">Selected</span>}
            </button>
          )
        })}
      </div>
    </Panel>
  )
}
