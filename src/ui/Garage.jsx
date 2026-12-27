import React from 'react'
import { BUGGIES, PAINTS, getBuggy } from '../game/data.js'
import { evaluatePaintUnlocks } from '../game/cups.js'
import { BuggyIcon, Panel, StatBars, hex } from './common.jsx'
import { kmh } from '../game/math.js'

export default function Garage({ profile, cupProgress, onSelect, onSelectPaint, onOpenDrivers, onBack }) {
  const activeId = getBuggy(profile.buggy).id
  const sorted = [...BUGGIES].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
  const paints = evaluatePaintUnlocks(PAINTS, cupProgress)
  const activePaint = profile.paintId || 'stock'

  return (
    <Panel title="Garage" kicker="Ranked fastest to heaviest" onBack={onBack} wide>
      {onOpenDrivers && (
        <div style={{ marginBottom: 12 }}>
          <button className="ghostBtn small" onClick={onOpenDrivers}>
            👤 Change Driver & Perk
          </button>
        </div>
      )}

      <div className="paintBar" role="group" aria-label="Cosmetic Paint Presets">
        <span className="filterLabel">Paint (cosmetic only)</span>
        <div className="paintList">
          {paints.map((p) => {
            const selected = p.id === activePaint
            const swatch = p.color != null ? hex(p.color) : 'linear-gradient(135deg,#4f78a8,#d92626)'
            return (
              <button
                key={p.id}
                className={`paintChip ${selected ? 'on' : ''} ${p.unlocked ? '' : 'locked'}`}
                disabled={!p.unlocked}
                onClick={() => p.unlocked && onSelectPaint?.(p.id)}
                title={p.unlocked ? `${p.name} (${p.finish}) — ${p.desc}` : `Locked: ${p.unlock?.label}`}
                aria-pressed={selected}
              >
                <span className="paintSwatch" style={{ background: swatch }} aria-hidden="true" />
                <span>{p.name}</span>
                <small>{p.unlocked ? p.finish : '🔒'}</small>
              </button>
            )
          })}
        </div>
      </div>

      <div className="cardGrid garageGrid">
        {sorted.map((b) => {
          const selected = b.id === activeId
          return (
            <button
              key={b.id}
              className={`buggyCard ${selected ? 'selected' : ''}`}
              onClick={() => onSelect(b.id)}
              style={{ '--accent': hex(b.color) }}
              aria-pressed={selected}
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
