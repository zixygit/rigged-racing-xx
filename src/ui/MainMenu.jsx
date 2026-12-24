import React from 'react'
import { BUGGIES, TRACKS, getBuggy } from '../game/data.js'
import { BuggyIcon, StatBars, hex } from './common.jsx'
import { formatTime, kmh } from '../game/utils.js'

const NAV = [
  { id: 'garage', label: 'Garage', icon: '🔧' },
  { id: 'tracks', label: 'Tracks', icon: '🗺️' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
  { id: 'leaderboard', label: 'Records', icon: '🏆' },
]

export default function MainMenu({ profile, onPlay, onNav, onToggleMusic, onToggleSfx, best }) {
  const buggy = getBuggy(profile.buggy) || BUGGIES[0]
  const track = TRACKS.find((t) => t.id === profile.track) || TRACKS[0]

  return (
    <div className="menuRoot">
      <div className="menuTop">
        <div className="brand small">
          <span className="brandMark">TR</span>
          <div className="brandText">
            <strong>Tide Rush</strong>
            <span>Island Kart</span>
          </div>
        </div>
        <div className="audioBtns">
          <button className={`iconBtn ${profile.music > 0 ? 'on' : ''}`} onClick={onToggleMusic} title="Music">
            {profile.music > 0 ? '♫' : '♪̸'}
          </button>
          <button className={`iconBtn ${profile.sfx > 0 ? 'on' : ''}`} onClick={onToggleSfx} title="Sound">
            {profile.sfx > 0 ? '🔊' : '🔇'}
          </button>
        </div>
      </div>

      <div className="menuMain">
        <div className="logo">
          <div className="logoSun" />
          <h1>
            TIDE<span>RUSH</span>
          </h1>
          <div className="logoSub">ISLAND KART</div>
        </div>

        <div className="menuActions">
          <button className="playBtn" onClick={onPlay}>
            <span className="playIcon">▶</span>
            <span>
              <strong>Race</strong>
              <em>{track.name} · {profile.laps} laps</em>
            </span>
          </button>
          <div className="navGrid">
            {NAV.map((n) => (
              <button key={n.id} className="navBtn" onClick={() => onNav(n.id)}>
                <span className="navIcon">{n.icon}</span>
                {n.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="menuBottom">
        <div className="pickedCard">
          <BuggyIcon buggy={buggy} size={116} />
          <div>
            <div className="kicker">Your ride · #{buggy.rank} {buggy.tier}-Tier</div>
            <div className="pickedName" style={{ color: hex(buggy.color) }}>{buggy.name}</div>
            <div className="pickedDriver">{buggy.rating} OVR · Top {kmh(buggy.stats.maxSpeed)} km/h</div>
            <StatBars stats={buggy.stats} compact />
          </div>
        </div>
        <div className="menuMeta">
          <div className="metaRow">
            <span>Best on {track.name}</span>
            <strong>{best ? formatTime(best) : '—'}</strong>
          </div>
          <div className="keyHints">
            <span><kbd>W</kbd> gas</span>
            <span><kbd>S</kbd> brake</span>
            <span><kbd>A</kbd><kbd>D</kbd> steer</span>
            <span><kbd>Shift</kbd> drift</span>
            <span><kbd>Space</kbd> item</span>
          </div>
        </div>
      </div>

      <div className="ticker" aria-hidden="true">
        <div className="tickerInner">
          {[...TICKER, ...TICKER].map((item, i) => (
            <span key={i}>{item}</span>
          ))}
        </div>
      </div>
    </div>
  )
}

const TICKER = [
  'SUNSET COVE',
  'MANGO GULLY',
  'EMBER RIDGE',
  'DUNE SERPENT',
  'LAGOON LOOP',
  'CANOPY SPRINT',
  'FROST PEAK',
  'SHIFT TO DRIFT',
  'TURBO',
  'ROCKET',
  'OIL SLICK',
  'BUBBLE SHIELD',
  'MINE',
  'SHOCKWAVE',
  'THREE LAPS TO GLORY',
]
