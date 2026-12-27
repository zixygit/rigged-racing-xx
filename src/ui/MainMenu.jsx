import React from 'react'
import { BUGGIES, TRACKS, DIFFICULTIES, getBuggy, getDriver } from '../game/data.js'
import { BuggyIcon, StatBars, hex } from './common.jsx'
import { formatTime, kmh } from '../game/math.js'
import { getActionHint } from '../game/controls.js'
import { formatCountdown } from '../game/daily.js'

const NAV = [
  { id: 'garage', label: 'Garage', icon: '🔧' },
  { id: 'drivers', label: 'Drivers', icon: '👤' },
  { id: 'cups', label: 'Cups', icon: '🏅' },
  { id: 'tracks', label: 'Tracks', icon: '🗺️' },
  { id: 'leaderboard', label: 'Records', icon: '🏆' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
]

export default function MainMenu({
  profile,
  device = 'keyboard',
  daily,
  dailyBest,
  dailyResetMs = 0,
  onPlay,
  onTimeTrial,
  onPlayDaily,
  onRookieRun,
  onNav,
  onToggleMusic,
  onToggleSfx,
  onChangeDifficulty,
  best,
}) {
  const buggy = getBuggy(profile.buggy) || BUGGIES[0]
  const driver = getDriver(profile.driver)
  const track = TRACKS.find((t) => t.id === profile.track) || TRACKS[0]
  const diff = DIFFICULTIES[profile.difficulty] || DIFFICULTIES.normal
  const hint = (a) => getActionHint(a, device, profile.controls)

  return (
    <div className="menuRoot">
      <div className="menuTop">
        <div className="brand small">
          <span className="brandMark" aria-hidden="true">TR</span>
          <div className="brandText">
            <strong>Tide Rush</strong>
            <span>Island Kart</span>
          </div>
        </div>
        <div className="audioBtns">
          <button
            className={`iconBtn ${profile.music > 0 ? 'on' : ''}`}
            onClick={onToggleMusic}
            aria-label={profile.music > 0 ? 'Mute music' : 'Unmute music'}
            aria-pressed={profile.music > 0}
          >
            <span aria-hidden="true">{profile.music > 0 ? '♫' : '♪̸'}</span>
          </button>
          <button
            className={`iconBtn ${profile.sfx > 0 ? 'on' : ''}`}
            onClick={onToggleSfx}
            aria-label={profile.sfx > 0 ? 'Mute sound effects' : 'Unmute sound effects'}
            aria-pressed={profile.sfx > 0}
          >
            <span aria-hidden="true">{profile.sfx > 0 ? '🔊' : '🔇'}</span>
          </button>
        </div>
      </div>

      <div className="menuMain">
        <div className="logo">
          <div className="logoSun" aria-hidden="true" />
          <h1>
            TIDE<span>RUSH</span>
          </h1>
          <div className="logoSub">ISLAND KART</div>
        </div>

        <div className="menuActions">
          <div className="playRow">
            <button className="playBtn" onClick={onPlay}>
              <span className="playIcon" aria-hidden="true">▶</span>
              <span>
                <strong>Race</strong>
                <em>{track.name} · {profile.laps} laps · {diff.label} AI</em>
              </span>
            </button>
            {onTimeTrial && (
              <button className="ttBtn" onClick={onTimeTrial} title="Solo Time Trial vs Personal-Best Ghost">
                <span aria-hidden="true">⏱</span>
                <strong>Time Trial</strong>
                <small>Ghost</small>
              </button>
            )}
          </div>

          <div className="aiPicker" role="group" aria-label="AI Difficulty Level">
            {Object.entries(DIFFICULTIES).map(([id, d]) => (
              <button
                key={id}
                className={`aiPill ${profile.difficulty === id ? 'on' : ''}`}
                onClick={() => onChangeDifficulty?.(id)}
                title={d.desc}
                aria-pressed={profile.difficulty === id}
              >
                Lv.{d.level} {d.label}
              </button>
            ))}
          </div>

          <div className="navGrid navGrid6">
            {NAV.map((n) => (
              <button key={n.id} className="navBtn" onClick={() => onNav(n.id)}>
                <span className="navIcon" aria-hidden="true">{n.icon}</span>
                {n.label}
              </button>
            ))}
          </div>

          {onRookieRun && (
            <button className="rookieLinkBtn" onClick={onRookieRun}>
              <span aria-hidden="true">🎓</span> Learn to drive — Rookie Run (Sunset Cove · 1 lap)
            </button>
          )}

          {daily && (
            <div className="dailyCard" role="region" aria-label={`Daily Challenge ${daily.dateKey}`}>
              <div className="dailyHead">
                <span className="kicker">Daily Challenge · UTC {daily.dateKey} · v{daily.rulesVersion}</span>
                <span className="dailyTimer">Resets in {formatCountdown(dailyResetMs)}</span>
              </div>
              <div className="dailyBody">
                <div>
                  <strong>{daily.trackName}</strong>
                  <div className="dailyMeta">
                    {daily.buggyName} · {daily.driverName} · {daily.laps}L · {DIFFICULTIES[daily.difficulty]?.label || daily.difficulty} · {daily.weather}/{daily.timeOfDay}
                  </div>
                  <div className="dailyNote">
                    Local only — no online leaderboard · Best: <b>{dailyBest ? formatTime(dailyBest.bestTime) : '—'}</b>
                  </div>
                </div>
                <button className="primaryBtn smallBtn" onClick={onPlayDaily}>Play Daily</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="menuBottom">
        <div className="pickedCard">
          <BuggyIcon buggy={buggy} size={116} />
          <div>
            <div className="kicker">Your ride · #{buggy.rank} {buggy.tier}-Tier · {driver.name}</div>
            <div className="pickedName" style={{ color: hex(buggy.color) }}>{buggy.name}</div>
            <div className="pickedDriver">{buggy.rating} OVR · {kmh(buggy.stats.maxSpeed)} km/h · {driver.perk}</div>
            <StatBars stats={buggy.stats} compact />
          </div>
        </div>
        <div className="menuMeta">
          <div className="metaRow">
            <span>Best on {track.name}</span>
            <strong>{best ? formatTime(best) : '—'}</strong>
          </div>
          <div className="keyHints">
            <span><kbd>{hint('accel')}</kbd> gas</span>
            <span><kbd>{hint('brake')}</kbd> brake</span>
            {device === 'gamepad' ? (
              <span><kbd>Left Stick</kbd> steer</span>
            ) : (
              <span><kbd>{hint('left')}</kbd><kbd>{hint('right')}</kbd> steer</span>
            )}
            <span><kbd>{hint('drift')}</kbd> drift</span>
            <span><kbd>{hint('item')}</kbd> item</span>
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
  'DRIFT MINI-TURBO',
  'TIME TRIAL GHOST',
  'DAILY CHALLENGE',
  'CUP CHAMPIONSHIPS',
  'RACE · DRIFT · TIME TRIAL',
]
