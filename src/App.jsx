import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Game } from './game/engine.js'
import { normalizeSettings } from './game/settings.js'
import { ITEMS } from './game/data.js'
import { formatTime } from './game/utils.js'
import { loadBests, saveTime } from './ui/common.jsx'
import MainMenu from './ui/MainMenu.jsx'
import Garage from './ui/Garage.jsx'
import TrackSelect from './ui/TrackSelect.jsx'
import Settings from './ui/Settings.jsx'
import Leaderboard from './ui/Leaderboard.jsx'
import HUD from './ui/HUD.jsx'
import PauseMenu from './ui/PauseMenu.jsx'
import Results from './ui/Results.jsx'
import VantaBackdrop from './ui/VantaBackdrop.jsx'
import TouchControls from './ui/TouchControls.jsx'

const STORAGE_KEY = 'tiderush.profile.v2'
const MENU_SCREENS = ['menu', 'garage', 'tracks', 'settings', 'leaderboard']

const DEFAULT_PROFILE = {
  ...normalizeSettings(),
  buggy: 'agera',
  driver: 'kai',
  track: 'cove',
  laps: 3,
  difficulty: 'normal',
}

function loadProfile() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    // Old saves get every new setting at its default value.
    return { ...DEFAULT_PROFILE, ...stored, ...normalizeSettings(stored) }
  } catch {
    return { ...DEFAULT_PROFILE }
  }
}

export default function App() {
  const canvasRef = useRef(null)
  const gameRef = useRef(null)
  const toastTimer = useRef(null)
  const screenRef = useRef('menu')

  const [profile, setProfile] = useState(loadProfile)
  const profileRef = useRef(profile)
  profileRef.current = profile

  const [screen, setScreen] = useState('menu')
  screenRef.current = screen

  const [hud, setHud] = useState(null)
  const [config, setConfig] = useState(null)
  const [results, setResults] = useState(null)
  const [pauseOpen, setPauseOpen] = useState(false)
  const [bests, setBests] = useState(loadBests)
  const [toast, setToast] = useState(null)

  const showToast = useCallback((msg) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2100)
  }, [])

  useEffect(() => {
    const onEvent = (ev) => {
      if (ev.type === 'raceConfig') {
        setConfig(ev.config)
      } else if (ev.type === 'finish') {
        setResults(ev.results)
        setPauseOpen(false)
        setScreen('results')
        const me = ev.results.racers.find((r) => r.isPlayer)
        const entry = {
          time: ev.results.time,
          name: me ? me.name : 'Racer',
          buggy: profileRef.current.buggy,
          position: ev.results.position,
          difficulty: ev.results.difficulty,
          date: Date.now(),
        }
        setBests(saveTime(ev.results.trackId, entry))
      } else if (ev.type === 'lap') {
        showToast(`Lap ${ev.lap}/${ev.laps}${ev.lastLap ? ' · ' + formatTime(ev.lastLap) : ''}`)
      } else if (ev.type === 'pickup') {
        showToast(`${ITEMS[ev.item].icon} ${ITEMS[ev.item].name} ready — press SPACE`)
      } else if (ev.type === 'hit') {
        showToast(`You hit ${ev.name}!`)
      } else if (ev.type === 'respawn') {
        showToast('Back on track!')
      } else if (ev.type === 'useItem' && ev.item === 'rocket') {
        showToast(ev.targetName ? `Rocket locked on ${ev.targetName}!` : 'Rocket launched!')
      } else if (ev.type === 'go') {
        showToast('GO!')
      }
    }

    const game = new Game(canvasRef.current, { onHud: setHud, onEvent })
    gameRef.current = game
    game.applySettings(profileRef.current)
    game.showAttract(profileRef.current.buggy, profileRef.current.driver)

    const unlockAudio = () => game.initAudio()
    window.addEventListener('pointerdown', unlockAudio, { once: true })
    window.addEventListener('keydown', unlockAudio, { once: true })

    return () => {
      window.removeEventListener('pointerdown', unlockAudio)
      window.removeEventListener('keydown', unlockAudio)
      clearTimeout(toastTimer.current)
      game.dispose()
      gameRef.current = null
    }
  }, [showToast])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile))
    gameRef.current?.applySettings(profile)
  }, [profile])

  useEffect(() => {
    if (MENU_SCREENS.includes(screen)) {
      gameRef.current?.showAttract(profile.buggy, profile.driver)
    }
  }, [screen, profile.buggy, profile.driver])

  const startRace = useCallback(() => {
    const p = profileRef.current
    const game = gameRef.current
    if (!game) return
    game.initAudio()
    setResults(null)
    setHud({
      speed: 0,
      lap: 1,
      laps: p.laps,
      position: 1,
      total: 1,
      item: null,
      boost: 0,
      shield: false,
      countdown: 0,
      phase: 'countdown',
      raceTime: 0,
      bestLap: null,
      racers: [],
    })
    setPauseOpen(false)
    setScreen('race')
    game.startRace({
      trackId: p.track,
      buggyId: p.buggy,
      driverId: p.driver,
      laps: p.laps,
      difficulty: p.difficulty,
    })
  }, [])

  const togglePause = useCallback(() => {
    if (screenRef.current !== 'race') return
    setPauseOpen((prev) => {
      const next = !prev
      if (next) gameRef.current?.pause()
      else gameRef.current?.resume()
      return next
    })
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Escape') togglePause()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePause])

  const quitToMenu = useCallback(() => {
    gameRef.current?.stopRace()
    setPauseOpen(false)
    setHud(null)
    setScreen('menu')
  }, [])

  const toggleMusic = () => {
    const next = profile.music > 0 ? 0 : 0.5
    if (next > 0) gameRef.current?.initAudio()
    setProfile((p) => ({ ...p, music: next }))
  }

  const toggleSfx = () => {
    const next = profile.sfx > 0 ? 0 : 0.8
    if (next > 0) gameRef.current?.initAudio()
    setProfile((p) => ({ ...p, sfx: next }))
  }

  const updateProfile = (patch) => setProfile((p) => ({ ...p, ...patch }))

  const bestForTrack = bests[profile.track]?.[0]?.time
  const coarsePointer =
    typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches
  const touchVisible = profile.touchMode === 'on' || (profile.touchMode === 'auto' && coarsePointer)

  return (
    <div className="app">
      <canvas ref={canvasRef} className="sceneCanvas" />
      <div className={`sceneScrim ${MENU_SCREENS.includes(screen) ? 'show' : ''}`} />
      {MENU_SCREENS.includes(screen) && <VantaBackdrop />}

      {screen === 'menu' && (
        <MainMenu
          profile={profile}
          onPlay={startRace}
          onNav={setScreen}
          onToggleMusic={toggleMusic}
          onToggleSfx={toggleSfx}
          best={bestForTrack}
        />
      )}

      {screen === 'garage' && (
        <div className="screenWrap">
          <Garage profile={profile} onSelect={(buggy) => updateProfile({ buggy })} onBack={() => setScreen('menu')} />
        </div>
      )}

      {screen === 'tracks' && (
        <div className="screenWrap">
          <TrackSelect
            profile={profile}
            bests={bests}
            onSelect={(track) => updateProfile({ track })}
            onBack={() => setScreen('menu')}
          />
        </div>
      )}

      {screen === 'settings' && (
        <div className="screenWrap">
          <Settings profile={profile} onChange={updateProfile} onBack={() => setScreen('menu')} />
        </div>
      )}

      {screen === 'leaderboard' && (
        <div className="screenWrap">
          <Leaderboard
            bests={bests}
            activeTrack={profile.track}
            onBack={() => setScreen('menu')}
            onClear={() => {
              localStorage.removeItem('tiderush.times.v2')
              setBests({})
            }}
          />
        </div>
      )}

      {screen === 'race' && (
        <>
          <HUD
            hud={hud}
            config={config}
            motionFx={profile.motionFx}
            onPause={togglePause}
            onUseItem={() => gameRef.current?.useItem()}
          />
          {touchVisible && (
            <TouchControls
              settings={profile}
              onInput={(patch) => gameRef.current?.setTouchInput(patch)}
              onItem={() => gameRef.current?.useItem()}
              hasItem={!!hud?.item}
            />
          )}
          {pauseOpen && (
            <PauseMenu
              profile={profile}
              onChange={updateProfile}
              onResume={togglePause}
              onRestart={startRace}
              onQuit={quitToMenu}
            />
          )}
        </>
      )}

      {screen === 'results' && (
        <Results
          results={results}
          onRestart={startRace}
          onTracks={() => {
            setScreen('tracks')
          }}
          onMenu={quitToMenu}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
