import React from 'react'

export const hex = (n) => '#' + n.toString(16).padStart(6, '0')

export function StatBars({ stats, compact = false, showValues = false }) {
  const speedPct = Math.round(Math.min(100, (stats.maxSpeed / 45) * 100))
  const accelPct = Math.round(Math.min(100, (stats.accel / 12) * 100))
  const gripPct = Math.round(Math.min(100, (stats.handling / 1.25) * 100))
  const brakePct = Math.round(Math.min(100, (stats.brake / 1.25) * 100))
  const rows = [
    ['Speed', speedPct],
    ['Accel', accelPct],
    ['Grip', gripPct],
    ['Brakes', brakePct],
  ]
  return (
    <div className={`statbars ${compact ? 'compact' : ''}`}>
      {rows.map(([label, pct]) => (
        <div className="statrow" key={label}>
          <span className="statlabel">{label}</span>
          <div className="statTrack">
            <div className="statFill" style={{ width: `${pct}%` }} />
          </div>
          {showValues && <span className="statNum">{pct}</span>}
        </div>
      ))}
    </div>
  )
}

const BODY_PATHS = {
  formula: 'M18 78 L30 68 L72 62 L122 62 Q150 64 168 71 L174 78 Z',
  monster: 'M28 76 L30 48 Q44 32 100 32 L152 38 Q170 48 172 64 L172 76 Z',
  prototype: 'M20 76 L28 62 L70 54 L120 52 Q150 52 166 60 L174 72 L170 78 Z',
  classic: 'M32 70 L34 48 Q40 38 60 36 L134 34 Q156 36 164 46 L170 66 L164 76 L40 78 Z',
  wedge: 'M26 74 L34 56 L78 44 L150 40 Q164 48 172 62 L172 74 Z',
  rally: 'M30 72 L32 54 Q42 42 66 40 L140 38 Q160 40 168 54 L170 72 Z',
  buggy: 'M38 72 L44 52 L86 46 L150 46 Q166 52 168 66 L168 74 Z',
  muscle: 'M24 74 L28 52 Q40 42 70 42 L138 40 Q158 44 168 56 L172 74 Z',
}

export function BuggyIcon({ buggy, size = 150, className = '' }) {
  if (buggy.thumb) {
    return (
      <img
        className={`buggyIcon buggyThumb ${className}`}
        src={buggy.thumb}
        alt={buggy.name}
        width={size}
        height={Math.round(size * 0.59)}
        draggable={false}
      />
    )
  }
  const color = hex(buggy.color)
  const accent = hex(buggy.accent)
  const trim = hex(buggy.trim)
  const body = BODY_PATHS[buggy.bodyStyle] || BODY_PATHS.classic
  return (
    <svg className={`buggyIcon ${className}`} viewBox="0 0 200 118" width={size} height={size * 0.59}>
      <ellipse cx="100" cy="104" rx="74" ry="7" fill="rgba(0,0,0,0.28)" />
      <path d={body} fill={color} stroke="rgba(0,0,0,0.3)" strokeWidth="3" strokeLinejoin="round" />
      <path d="M72 58 L128 56 L132 44 L68 46 Z" fill={trim} opacity="0.85" />
      <path d="M40 66 L168 62 L168 72 L40 76 Z" fill={accent} opacity="0.85" />
      {buggy.bodyStyle === 'prototype' ? (
        <>
          <path d="M66 56 Q100 40 128 56" fill={trim} stroke="rgba(0,0,0,0.25)" strokeWidth="3" />
          <path d="M58 58 L92 52 L92 58 L58 64 Z" fill="#c7ecff" opacity="0.8" />
          <path d="M152 52 L172 52 L172 60 L152 60 Z" fill={accent} />
          <path d="M100 56 L100 40 L146 42 L150 56" fill="none" stroke={accent} strokeWidth="6" strokeLinecap="round" />
          <circle cx="104" cy="66" r="11" fill="#fff" stroke="rgba(0,0,0,.3)" strokeWidth="2" />
          <text x="104" y="71" textAnchor="middle" fontSize="14" fontWeight="900" fontFamily="Arial" fill="#15151c">3</text>
        </>
      ) : (
        <>
          <path d="M96 45 L96 24 L142 26 L146 44" fill="none" stroke={trim} strokeWidth="6" strokeLinecap="round" />
          <circle cx="146" cy="50" r="9" fill={hex(0xffe0a8)} stroke="rgba(0,0,0,.35)" strokeWidth="2" />
        </>
      )}
      <g>
        <circle cx="54" cy="84" r="22" fill="#1b1b22" />
        <circle cx="54" cy="84" r="11" fill="#e4e8f2" />
        <circle cx="54" cy="84" r="4" fill="#1b1b22" />
        <circle cx="146" cy="84" r="22" fill="#1b1b22" />
        <circle cx="146" cy="84" r="11" fill="#e4e8f2" />
        <circle cx="146" cy="84" r="4" fill="#1b1b22" />
      </g>
      <rect x="54" y="64" width="100" height="4" fill={trim} opacity="0.5" />
    </svg>
  )
}

export function Panel({ title, kicker, children, onBack, wide = false }) {
  return (
    <div className={`panel ${wide ? 'wide' : ''}`}>
      <div className="panelHead">
        {onBack && (
          <button className="iconBtn back" onClick={onBack} aria-label="Back">
            ←
          </button>
        )}
        <div>
          {kicker && <div className="kicker">{kicker}</div>}
          <h2>{title}</h2>
        </div>
      </div>
      <div className="panelBody">{children}</div>
    </div>
  )
}

export function loadBests() {
  try {
    return JSON.parse(localStorage.getItem('tiderush.times.v2') || '{}')
  } catch {
    return {}
  }
}

export function saveTime(trackId, entry) {
  const all = loadBests()
  const list = all[trackId] || []
  list.push(entry)
  list.sort((a, b) => a.time - b.time)
  all[trackId] = list.slice(0, 8)
  localStorage.setItem('tiderush.times.v2', JSON.stringify(all))
  return all
}
