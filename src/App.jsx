import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { normalizeSettings } from './game/settings.js'
import { ITEMS, getBuggy, getPaint } from './game/data.js'
import { formatTime } from './game/math.js'
import { loadBests, saveTime, clearBests } from './ui/common.jsx'
import { queryRecords, saveTimeTrialRecord } from './game/records.js'
import { getActionHint } from './game/controls.js'
import { isReducedMotionActive, readPrefersReducedMotion, effectiveMotionFx } from './game/accessibility.js'
import { getDefaultDevice, shouldShowTouchControls } from './game/mobile.js'

function readSystemSignals() {
  if (typeof window === 'undefined') {
    return { w: 1280, h: 720, coarsePointer: false, hoverNone: false, userAgent: '', platform: '', maxTouchPoints: 0 }
  }
  const vv = window.visualViewport
  return {
    w: Math.round(vv?.width || window.innerWidth),
    h: Math.round(vv?.height || window.innerHeight),
    coarsePointer: !!window.matchMedia?.('(pointer: coarse)')?.matches,
    hoverNone: !!window.matchMedia?.('(hover: none)')?.matches,
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
  }
}
import {
  getUtcDateKey,
  getMsUntilUtcMidnight,
  buildDailyChallenge,
  loadDailyState,
  getDailyBest,
  saveDailyResult,
} from './game/daily.js'
import {
  loadCupData,
  saveCupData,
  startNewCup,
  recordCupRoundResult,
  getCup,
} from './game/cups.js'
import MainMenu from './ui/MainMenu.jsx'
import HUD from './ui/HUD.jsx'
import TouchControls from './ui/TouchControls.jsx'
import AccessibleModal from './ui/AccessibleModal.jsx'
import ErrorBoundary from './ui/ErrorBoundary.jsx'

// Secondary screens and heavy Three.js Game engine are lazily code-split
const Garage = lazy(() => import('./ui/Garage.jsx'))
const CharacterSelect = lazy(() => import('./ui/CharacterSelect.jsx'))
const Cups = lazy(() => import('./ui/Cups.jsx'))
const TrackSelect = lazy(() => import('./ui/TrackSelect.jsx'))
const Settings = lazy(() => import('./ui/Settings.jsx'))
const Leaderboard = lazy(() => import('./ui/Leaderboard.jsx'))
const PauseMenu = lazy(() => import('./ui/PauseMenu.jsx'))
const Results = lazy(() => import('./ui/Results.jsx'))
const VantaBackdrop = lazy(() => import('./ui/VantaBackdrop.jsx'))

const STORAGE_KEY = 'tiderush.profile.v2'
const MENU_SCREENS = ['menu', 'garage', 'drivers', 'cups', 'tracks', 'settings', 'leaderboard']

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
    return { ...DEFAULT_PROFILE, ...stored, ...normalizeSettings(stored) }
  } catch {
    return { ...DEFAULT_PROFILE }
  }
}

function saveProfileSafe(p) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p))
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

function isPerfOverlayEnabled() {
  try {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('perf') === '1'
  } catch {
    return false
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
  const [srAnnounce, setSrAnnounce] = useState('')
  const [rotateDismissed, setRotateDismissed] = useState(false)
  const [viewport, setViewport] = useState(() => readSystemSignals())

  useEffect(() => {
    const update = () => setViewport(readSystemSignals())
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    window.visualViewport?.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      window.visualViewport?.removeEventListener('resize', update)
    }
  }, [])
  const [device, setDevice] = useState(() => getDefaultDevice(readSystemSignals()))
  const [rookiePrompt, setRookiePrompt] = useState(false)
  const [loading, setLoading] = useState({ done: 0, total: 2, label: 'Starting 3D engine…', determinate: true })
  const [webglError, setWebglError] = useState(null)
  const [contextLost, setContextLost] = useState(false)
  const [perfStats, setPerfStats] = useState(null)
  const [cupData, setCupData] = useState(loadCupData)
  const cupDataRef = useRef(cupData)
  cupDataRef.current = cupData

  const [utcDateKey, setUtcDateKey] = useState(() => getUtcDateKey())
  const [dailyResetMs, setDailyResetMs] = useState(() => getMsUntilUtcMidnight())
  const [dailyState, setDailyState] = useState(loadDailyState)
  const dailyChallenge = buildDailyChallenge(utcDateKey)
  const dailyBest = getDailyBest(dailyState, utcDateKey)

  const deviceRef = useRef(device)
  deviceRef.current = device
  const lastLaunchRef = useRef({ mode: 'race' })
  const showPerf = isPerfOverlayEnabled()
  const effectiveQuality = gameRef.current?.effectiveQualityId || (profile.quality === 'auto' ? 'medium' : profile.quality)
  const reducedMotion = isReducedMotionActive(profile.reducedMotion, readPrefersReducedMotion())
  const motionAllowed = effectiveMotionFx(profile.motionFx, profile.reducedMotion, readPrefersReducedMotion())

  const showToast = useCallback((msg) => {
    setToast(msg)
    setSrAnnounce(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])

  // Optional ?perf=1 diagnostic overlay (sampled at 2 Hz, hidden by default)
  useEffect(() => {
    if (!showPerf) return
    const id = setInterval(() => {
      if (gameRef.current?.getPerfStats) setPerfStats(gameRef.current.getPerfStats())
    }, 500)
    return () => clearInterval(id)
  }, [showPerf])

  // UTC Daily rollover & countdown timer
  useEffect(() => {
    const syncUtc = () => {
      const k = getUtcDateKey()
      setUtcDateKey((prev) => (prev !== k ? k : prev))
      setDailyResetMs(getMsUntilUtcMidnight())
    }
    const id = setInterval(syncUtc, 1000)
    window.addEventListener('focus', syncUtc)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', syncUtc)
    }
  }, [])

  // Apply root accessibility attributes & UI scale
  useEffect(() => {
    const root = document.documentElement
    root.dataset.highContrast = profile.highContrast ? 'true' : 'false'
    root.dataset.reducedMotion = reducedMotion ? 'true' : 'false'
    root.style.setProperty('--ui-scale', String(profile.uiScale || 1))
  }, [profile.highContrast, profile.uiScale, reducedMotion])

  // Dynamically import heavy Three.js Game engine after shell mounts
  useEffect(() => {
    let cancelled = false
    let game = null
    let unlockAudio = null

    const onEvent = (ev) => {
      if (ev.type === 'raceConfig') {
        setConfig(ev.config)
      } else if (ev.type === 'finish') {
        const res = ev.results
        if (res.rookieRun) {
          setProfile((p) => ({ ...p, tutorialDone: true }))
          setResults(res)
          setPauseOpen(false)
          setScreen('results')
          showToast("You're ready to race!")
          return
        }
        if (res.mode === 'timeTrial') {
          const tt = saveTimeTrialRecord({
            trackId: res.trackId,
            buggyId: res.buggyId,
            driverId: res.driverId,
            laps: res.laps,
            weather: res.weather,
            assisted: res.assisted,
            time: res.time,
            bestLap: res.bestLap,
          })
          setResults({
            ...res,
            ttImprovedTotal: tt.improvedTotal,
            ttImprovedLap: tt.improvedLap,
            ttDeltaTotal: tt.deltaTotal,
          })
          setPauseOpen(false)
          setScreen('results')
          if (tt.improvedTotal) showToast('New Time Trial Personal Best!')
          return
        }
        if (res.mode === 'daily') {
          const d = saveDailyResult(res.dailyDateKey || getUtcDateKey(), res)
          setDailyState(d.state)
          setResults({
            ...res,
            dailyBestTime: d.best?.bestTime ?? res.time,
            dailyImproved: d.improved,
          })
          setPauseOpen(false)
          setScreen('results')
          showToast(d.improved ? 'New Daily Challenge best!' : 'Daily Challenge finished!')
          return
        }
        if (res.mode === 'cup' && res.cupId && res.roundIdx != null && cupDataRef.current.active) {
          const updated = recordCupRoundResult(
            cupDataRef.current.active,
            cupDataRef.current.progress,
            res.roundIdx,
            res
          )
          const nextData = { active: updated.cupState, progress: updated.progress }
          saveCupData(nextData)
          setCupData(nextData)
          setResults(res)
          setPauseOpen(false)
          setScreen('results')
          showToast(`Cup Round ${res.roundIdx + 1} complete — P${res.position}!`)
          return
        }
        const me = res.racers.find((r) => r.isPlayer)
        const carDef = getBuggy(res.buggyId || profileRef.current.buggy)
        const entry = {
          time: res.time,
          bestLap: res.bestLap,
          name: me ? me.name : 'You',
          buggy: carDef.id,
          driverId: res.driverId || profileRef.current.driver,
          carClass: carDef.tier,
          laps: res.laps,
          position: res.position,
          difficulty: res.difficulty,
          weather: res.weather || profileRef.current.weather || 'clear',
          assisted: !!res.assisted,
          date: Date.now(),
        }
        const { all, isPersonalBest } = saveTime(res.trackId, entry)
        setBests(all)
        setResults({ ...res, isPersonalBest })
        setPauseOpen(false)
        setScreen('results')
        showToast(isPersonalBest ? (entry.assisted ? 'New assisted personal best!' : 'New personal best!') : `Finished P${res.position}!`)
      } else if (ev.type === 'lap') {
        const msg = ev.lap === ev.laps ? `Final lap!${ev.lastLap ? ' · ' + formatTime(ev.lastLap) : ''}` : `Lap ${ev.lap}/${ev.laps}${ev.lastLap ? ' · ' + formatTime(ev.lastLap) : ''}`
        showToast(msg)
      } else if (ev.type === 'pickup') {
        const keyLabel = getActionHint('item', deviceRef.current, profileRef.current.controls)
        showToast(`${ITEMS[ev.item].icon} ${ITEMS[ev.item].name} ready — ${keyLabel}`)
      } else if (ev.type === 'hit') {
        showToast(`You hit ${ev.name}!`)
      } else if (ev.type === 'cutDetected') {
        showToast('Missed checkpoints — back to last sector!')
      } else if (ev.type === 'respawn') {
        showToast('Back on track!')
      } else if (ev.type === 'useItem' && ev.item === 'rocket') {
        showToast(ev.targetName ? `Rocket locked on ${ev.targetName}!` : 'Rocket launched!')
      } else if (ev.type === 'incomingRocket') {
        showToast(`⚠ ${ev.attacker} fired a rocket at you!`)
      } else if (ev.type === 'rocketDodged') {
        showToast('Rocket lock broken!')
      } else if (ev.type === 'shieldBlock') {
        showToast(`Shield blocked ${ev.source}!`)
      } else if (ev.type === 'shieldBlockOther') {
        showToast(`${ev.name}'s shield blocked your rocket!`)
      } else if (ev.type === 'launchBoost') {
        showToast('PERFECT START! LAUNCH BOOST!')
      } else if (ev.type === 'go') {
        showToast('GO!')
      }
    }

    const boot = async () => {
      try {
        const mod = await import('./game/engine.js')
        if (cancelled || !canvasRef.current) return
        setLoading({ done: 1, total: 2, label: 'Loading island showcase…', determinate: true })
        game = new mod.Game(canvasRef.current, {
          onHud: setHud,
          onEvent,
          onPauseRequest: () => {
            if (screenRef.current === 'race') {
              setPauseOpen((prev) => {
                const next = !prev
                if (next) gameRef.current?.pause()
                else gameRef.current?.resume()
                return next
              })
            }
          },
          onDeviceChange: (dev) => setDevice(dev),
          onLoading: (snap) => {
            if (!cancelled) setLoading(snap)
          },
          onContextState: (st) => {
            if (cancelled) return
            setContextLost(st === 'lost')
            if (st === 'lost') setPauseOpen(true)
          },
        })
        gameRef.current = game
        game.applySettings(profileRef.current)
        game.showAttract(profileRef.current.buggy, profileRef.current.driver)
        setLoading(null)

        unlockAudio = () => game?.initAudio()
        window.addEventListener('pointerdown', unlockAudio, { once: true })
        window.addEventListener('touchstart', unlockAudio, { once: true, passive: true })
        window.addEventListener('touchend', unlockAudio, { once: true, passive: true })
        window.addEventListener('keydown', unlockAudio, { once: true })
      } catch (err) {
        if (!cancelled) {
          setLoading(null)
          setWebglError(err?.message || 'WebGL is unavailable or failed to initialize on this device.')
        }
      }
    }
    boot()

    return () => {
      cancelled = true
      if (unlockAudio) {
        window.removeEventListener('pointerdown', unlockAudio)
        window.removeEventListener('touchstart', unlockAudio)
        window.removeEventListener('touchend', unlockAudio)
        window.removeEventListener('keydown', unlockAudio)
      }
      clearTimeout(toastTimer.current)
      game?.dispose()
      gameRef.current = null
    }
  }, [showToast])

  useEffect(() => {
    saveProfileSafe(profile)
    gameRef.current?.applySettings(profile)
  }, [profile])

  useEffect(() => {
    if (MENU_SCREENS.includes(screen)) {
      gameRef.current?.showAttract(profile.buggy, profile.driver)
    }
  }, [screen, profile.buggy, profile.driver])

  const startRace = useCallback((opts = {}) => {
    const p = profileRef.current
    const game = gameRef.current
    if (!game || game.isLoadingRace) return
    lastLaunchRef.current = opts
    const rookieRun = !!opts.rookieRun
    const isTT = opts.mode === 'timeTrial'
    setRookiePrompt(false)
    game.initAudio()
    setResults(null)
    setHud({
      speed: 0,
      lap: 1,
      laps: opts.laps ?? (rookieRun ? 1 : p.laps),
      position: 1,
      total: 1,
      item: null,
      boost: 0,
      shield: false,
      countdown: 0,
      phase: 'countdown',
      raceTime: 0,
      currentLapTime: 0,
      bestLap: null,
      racers: [],
      rookieRun,
      timeTrial: isTT,
      resetReady: true,
    })
    setPauseOpen(false)
    setScreen('race')
    game.startRace({
      mode: opts.mode || 'race',
      trackId: opts.trackId || (rookieRun ? 'cove' : p.track),
      buggyId: opts.buggyId || p.buggy,
      driverId: opts.driverId || p.driver,
      laps: opts.laps ?? (rookieRun ? 1 : p.laps),
      difficulty: opts.difficulty || p.difficulty,
      weather: opts.weather || (rookieRun ? 'clear' : p.weather),
      seed: opts.seed,
      rookieRun,
      dailyDateKey: opts.dailyDateKey || null,
      cupId: opts.cupId || null,
      roundIdx: opts.roundIdx ?? null,
      cupRoster: opts.cupRoster || null,
      paintOverride: getPaint(p.paintId),
    })
  }, [])

  const handleCancelLoading = useCallback(() => {
    gameRef.current?.cancelLoading()
    gameRef.current?.stopRace()
    setPauseOpen(false)
    setHud(null)
    setScreen('menu')
  }, [])

  const handlePlayClick = useCallback(() => {
    if (!profileRef.current.tutorialDone) {
      setRookiePrompt(true)
      return
    }
    startRace({ mode: 'race' })
  }, [startRace])

  const handlePlayDaily = useCallback(() => {
    const d = buildDailyChallenge(getUtcDateKey())
    startRace({
      mode: 'daily',
      trackId: d.trackId,
      buggyId: d.buggyId,
      driverId: d.driverId,
      laps: d.laps,
      difficulty: d.difficulty,
      weather: d.weather,
      seed: d.seed,
      dailyDateKey: d.dateKey,
    })
  }, [startRace])

  const handleStartCup = useCallback((cupId) => {
    const p = profileRef.current
    const active = startNewCup(cupId, p.buggy, p.driver)
    const next = { ...cupDataRef.current, active }
    saveCupData(next)
    setCupData(next)
  }, [])

  const handlePlayCupRound = useCallback((roundIdx) => {
    const active = cupDataRef.current.active
    if (!active) return
    const cup = getCup(active.cupId)
    const r = cup.rounds[roundIdx]
    if (!r) return
    startRace({
      mode: 'cup',
      trackId: r.trackId,
      buggyId: active.playerCarId,
      driverId: active.playerDriverId,
      laps: r.laps,
      difficulty: r.difficulty,
      weather: r.weather,
      seed: (cup.seed + roundIdx * 997) >>> 0,
      cupId: cup.id,
      roundIdx,
      cupRoster: active.roster,
    })
  }, [startRace])

  const handleAbandonCup = useCallback(() => {
    const next = { ...cupDataRef.current, active: null }
    saveCupData(next)
    setCupData(next)
  }, [])

  const skipTutorialToMenu = useCallback(() => {
    gameRef.current?.stopRace()
    setProfile((p) => ({ ...p, tutorialDone: true }))
    setRookiePrompt(false)
    setPauseOpen(false)
    setHud(null)
    setScreen('menu')
    showToast("You're ready to race!")
  }, [showToast])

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
      if (e.code === 'Escape' && !gameRef.current?.capturingBinding) togglePause()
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

  const bestForTrack = queryRecords(bests, {
    trackId: profile.track,
    laps: profile.laps,
    difficulty: profile.difficulty,
    carClass: getBuggy(profile.buggy).tier,
    weather: profile.weather || 'clear',
    assisted: false,
  })[0]?.time
  const touchVisible = shouldShowTouchControls(profile.touchMode, viewport)
  const showRotateHint = screen === 'race' && touchVisible && viewport.h > viewport.w && !rotateDismissed

  return (
    <ErrorBoundary onReset={quitToMenu}>
      <div className={`app ${touchVisible && screen === 'race' ? 'touchActive' : ''}`}>
        <canvas
          ref={canvasRef}
          className="sceneCanvas"
          role="img"
          aria-label="3D racing game view for Tide Rush"
        />
        <div className={`sceneScrim ${MENU_SCREENS.includes(screen) ? 'show' : ''}`} aria-hidden="true" />
        <Suspense fallback={null}>
          {MENU_SCREENS.includes(screen) && <VantaBackdrop reducedMotion={reducedMotion} />}
        </Suspense>

        {webglError && (
          <div className="modalScrim">
            <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="webgl-err-title">
              <div className="kicker">Graphics unavailable</div>
              <h2 id="webgl-err-title">WebGL could not start</h2>
              <p>{webglError}</p>
              <button className="primaryBtn" onClick={() => window.location.reload()}>
                Reload Page
              </button>
            </div>
          </div>
        )}

        {contextLost && (
          <div className="modalScrim">
            <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="ctx-lost-title">
              <div className="kicker">Graphics paused</div>
              <h2 id="ctx-lost-title">WebGL context lost</h2>
              <p>Waiting for the GPU to restore… or reload if it stays blank.</p>
              <button className="primaryBtn" onClick={() => window.location.reload()}>
                Reload Game
              </button>
            </div>
          </div>
        )}

        {loading && (
          <div className="loadingOverlay" role="status" aria-live="polite">
            <div className="loadingCard">
              <div className="kicker">Tide Rush</div>
              <strong>{loading.label}</strong>
              <div
                className="loadingTrack"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={loading.total}
                aria-valuenow={loading.done}
              >
                <div
                  className="loadingFill"
                  style={{ width: `${Math.round((loading.done / Math.max(1, loading.total)) * 100)}%` }}
                />
              </div>
              <div className="loadingMeta">{loading.done} / {loading.total} steps</div>
              {screen === 'race' && (
                <button className="ghostBtn small" onClick={handleCancelLoading}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {screen === 'menu' && (
          <MainMenu
            profile={profile}
            device={device}
            daily={dailyChallenge}
            dailyBest={dailyBest}
            dailyResetMs={dailyResetMs}
            onPlay={handlePlayClick}
            onTimeTrial={() => startRace({ mode: 'timeTrial' })}
            onPlayDaily={handlePlayDaily}
            onRookieRun={() => startRace({ rookieRun: true })}
            onNav={setScreen}
            onToggleMusic={toggleMusic}
            onToggleSfx={toggleSfx}
            onChangeDifficulty={(difficulty) => updateProfile({ difficulty })}
            best={bestForTrack}
          />
        )}

        {rookiePrompt && (
          <AccessibleModal titleId="rookie-title" className="rookieModal" onClose={() => setRookiePrompt(false)}>
            <div className="kicker">First-time driver</div>
            <h2 id="rookie-title">Try the Rookie Run?</h2>
            <p>
              Take one relaxed warm-up lap on <b>Sunset Cove</b> with no AI rivals or items to learn launch boost, braking, drifting, and track recovery.
            </p>
            <div className="btnCol">
              <button className="primaryBtn" onClick={() => startRace({ rookieRun: true })}>
                Start Rookie Run
              </button>
              <button
                className="ghostBtn"
                onClick={() => {
                  setProfile((p) => ({ ...p, tutorialDone: true }))
                  setRookiePrompt(false)
                  startRace({ mode: 'race' })
                }}
              >
                Skip & Race Now
              </button>
            </div>
          </AccessibleModal>
        )}

        <Suspense fallback={<div className="screenWrap"><div className="loadingCard">Loading view…</div></div>}>
          {screen === 'garage' && (
            <div className="screenWrap">
              <Garage
                profile={profile}
                cupProgress={cupData.progress}
                onSelect={(buggy) => updateProfile({ buggy })}
                onSelectPaint={(paintId) => updateProfile({ paintId })}
                onOpenDrivers={() => setScreen('drivers')}
                onBack={() => setScreen('menu')}
              />
            </div>
          )}

          {screen === 'drivers' && (
            <div className="screenWrap">
              <CharacterSelect
                profile={profile}
                onSelect={(driver) => updateProfile({ driver })}
                onBack={() => setScreen('menu')}
              />
            </div>
          )}

          {screen === 'cups' && (
            <div className="screenWrap">
              <Cups
                cupData={cupData}
                onStartCup={handleStartCup}
                onPlayRound={handlePlayCupRound}
                onAbandon={handleAbandonCup}
                onBack={() => setScreen('menu')}
              />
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
              <Settings
                profile={profile}
                effectiveQuality={effectiveQuality}
                device={device}
                onChange={updateProfile}
                onCapturingChange={(flag) => {
                  if (gameRef.current) gameRef.current.capturingBinding = flag
                }}
                onReplayTutorial={() => startRace({ rookieRun: true })}
                onBack={() => setScreen('menu')}
              />
            </div>
          )}

          {screen === 'leaderboard' && (
            <div className="screenWrap">
              <Leaderboard
                bests={bests}
                activeTrack={profile.track}
                defaultLaps={profile.laps}
                defaultDifficulty={profile.difficulty}
                defaultWeather={profile.weather || 'clear'}
                onBack={() => setScreen('menu')}
                onClear={() => {
                  setBests(clearBests())
                }}
              />
            </div>
          )}
        </Suspense>

        {screen === 'race' && (
          <>
            {showRotateHint && (
              <div className="rotateHint" role="status">
                <span>↻ Rotate phone for a wider view</span>
                <button onClick={() => setRotateDismissed(true)} aria-label="Dismiss rotate tip">
                  ✕
                </button>
              </div>
            )}
            <HUD
              hud={hud}
              config={config}
              motionFx={motionAllowed}
              device={device}
              controls={profile.controls}
              colorblindMode={profile.colorblindMode}
              onPause={togglePause}
              onUseItem={() => gameRef.current?.useItem()}
              onSkipTutorial={skipTutorialToMenu}
            />
            {touchVisible && (
              <TouchControls
                settings={profile}
                onInput={(patch) => gameRef.current?.setTouchInput(patch)}
                onItem={() => gameRef.current?.useItem()}
                onReset={() => gameRef.current?.requestReset()}
                hasItem={!!hud?.item}
                resetReady={hud?.resetReady !== false}
              />
            )}
            <Suspense fallback={null}>
              {pauseOpen && (
                <PauseMenu
                  profile={profile}
                  device={device}
                  onChange={updateProfile}
                  onResume={togglePause}
                  onRestart={() => startRace(lastLaunchRef.current)}
                  onQuit={quitToMenu}
                />
              )}
            </Suspense>
          </>
        )}

        <Suspense fallback={null}>
          {screen === 'results' && (
            <Results
              results={results}
              onRestart={() => startRace(lastLaunchRef.current)}
              onTracks={() => setScreen('tracks')}
              onContinueCup={() => {
                gameRef.current?.stopRace()
                setScreen('cups')
              }}
              onMenu={quitToMenu}
            />
          )}
        </Suspense>

        {showPerf && perfStats && (
          <div className="perfHud" aria-hidden="true">
            FPS {perfStats.fps} / {perfStats.cap === 0 ? 'Display' : perfStats.cap} · {perfStats.effectiveQuality.toUpperCase()} ({perfStats.renderScale}x) · {perfStats.reason}
          </div>
        )}

        {toast && (
          <div className="toast" role="status" aria-live="polite">
            {toast}
          </div>
        )}
        <div className="sr-only" role="status" aria-live="polite">
          {srAnnounce}
        </div>
      </div>
    </ErrorBoundary>
  )
}
