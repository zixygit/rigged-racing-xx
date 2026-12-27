import React from 'react'
import { TRACKS, THEMES, getBuggy } from '../game/data.js'
import { getConditionProfile } from '../game/conditions.js'
import { queryRecords } from '../game/records.js'
import { Panel, hex } from './common.jsx'
import { formatTime } from '../game/math.js'

function MiniMapOutline({ points }) {
  if (!points || !points.length) return null
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const [x, , z] of points) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  const pad = 10
  const w = 96
  const h = 64
  const scale = Math.min((w - pad * 2) / Math.max(1, maxX - minX), (h - pad * 2) / Math.max(1, maxZ - minZ))
  const ox = (w - (maxX - minX) * scale) / 2 - minX * scale
  const oz = (h - (maxZ - minZ) * scale) / 2 - minZ * scale
  const d = points
    .map(([x, , z], i) => `${i === 0 ? 'M' : 'L'}${(x * scale + ox).toFixed(1)},${(z * scale + oz).toFixed(1)}`)
    .join(' ') + ' Z'
  const s = points[0]
  return (
    <svg className="trackMiniSvg" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      <path d={d} fill="none" stroke="rgba(0,0,0,0.65)" strokeWidth="7" strokeLinejoin="round" />
      <path d={d} fill="none" stroke="#fff6df" strokeWidth="3.2" strokeLinejoin="round" />
      <circle cx={s[0] * scale + ox} cy={s[2] * scale + oz} r="3.6" fill="#ffd166" stroke="#10202c" strokeWidth="1.2" />
    </svg>
  )
}

export default function TrackSelect({ profile, bests, onSelect, onBack }) {
  return (
    <Panel title="Tracks" kicker="Choose a circuit" onBack={onBack} wide>
      <div className="cardGrid trackGrid">
        {TRACKS.map((t) => {
          const theme = THEMES[t.theme]
          const selected = t.id === profile.track
          const cond = getConditionProfile(t.theme, profile.weather || 'clear')
          const list = queryRecords(bests, {
            trackId: t.id,
            laps: profile.laps,
            difficulty: profile.difficulty,
            carClass: getBuggy(profile.buggy).tier,
            weather: profile.weather || 'clear',
          })
          return (
            <button
              key={t.id}
              className={`trackCard ${selected ? 'selected' : ''} theme-${t.theme}`}
              onClick={() => onSelect(t.id)}
              style={{
                '--sky1': hex(theme.skyTop),
                '--sky2': hex(theme.skyBottom),
                '--ground': hex(theme.ground),
              }}
            >
              <div className="trackArt">
                {t.thumb && <img src={t.thumb} alt={t.name} className="trackImg" draggable={false} />}
                <div className="trackArtShade" />
                <MiniMapOutline points={t.points} />
                <span className="trackBadge">{t.theme}</span>
              </div>
              <div className="cardTitle">
                <h3>{t.name}</h3>
                <span className="tagline">{t.lengthLabel} · {t.laps} laps</span>
              </div>
              <p className="cardDesc">{t.desc}</p>
              <div className="trackFoot">
                <span className="pill">Difficulty {'★'.repeat(t.difficulty)}</span>
                {t.identityTag && <span className="pill idPill">{t.identityTag}</span>}
                <span className="pill condPill">{cond.themeTag} · {cond.themeLabel}</span>
                <span className="pill timePill">
                  Best {list[0] ? formatTime(list[0].time) : '—'}
                </span>
              </div>
            </button>
          )
        })}
      </div>
    </Panel>
  )
}
