import React, { useEffect, useState } from 'react'
import { Panel } from './common.jsx'
import { DIFFICULTIES } from '../game/data.js'
import { QUALITY_PRESETS, FPS_OPTIONS } from '../game/settings.js'
import {
  KEYBOARD_ACTIONS,
  GAMEPAD_ACTIONS,
  ACTION_LABELS,
  PAD_PAUSE_BUTTON,
  cloneDefaultControls,
  rebindAction,
  resetActionBinding,
  formatKeyCode,
  formatPadButton,
  getActionHint,
} from '../game/controls.js'

import {
  COLORBLIND_MODES,
  REDUCED_MOTION_MODES,
  UI_SCALES,
} from '../game/accessibility.js'

const TABS = [
  { id: 'graphics', label: 'Graphics' },
  { id: 'audio', label: 'Audio' },
  { id: 'controls', label: 'Controls' },
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'accessibility', label: 'Accessibility' },
]

function Slider({ label, value, min, max, step, onChange, format = (v) => Math.round(v * 100) + '%' }) {
  return (
    <label className="settingRow">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <b>{format(value)}</b>
    </label>
  )
}

function Choice({ label, value, options, onChange }) {
  return (
    <div className="settingRow">
      <span>{label}</span>
      <div className="segmented">
        {options.map((o) => (
          <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Toggle({ label, hint, value, onChange }) {
  return (
    <div className="settingRow toggleRow">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <button className={`toggleSwitch ${value ? 'on' : ''}`} onClick={() => onChange(!value)} role="switch" aria-checked={value}>
        <i />
      </button>
    </div>
  )
}

export default function Settings({ profile, effectiveQuality = 'medium', device = 'keyboard', onChange, onBack, onCapturingChange, onReplayTutorial }) {
  const [tab, setTab] = useState('graphics')
  const [capturing, setCapturing] = useState(null) // { device: 'keyboard'|'gamepad', action }
  const [bindMsg, setBindMsg] = useState('')
  const q = QUALITY_PRESETS[effectiveQuality] || QUALITY_PRESETS.medium
  const controls = profile.controls || cloneDefaultControls()
  const hint = (a) => getActionHint(a, device, controls)

  useEffect(() => {
    onCapturingChange?.(!!capturing)
    return () => onCapturingChange?.(false)
  }, [capturing, onCapturingChange])

  useEffect(() => {
    if (!capturing || capturing.device !== 'keyboard') return
    const onKey = (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.code === 'Escape') {
        setBindMsg('Cancelled.')
        setCapturing(null)
        return
      }
      const res = rebindAction(controls, 'keyboard', capturing.action, e.code, { swap: true })
      if (res.ok) onChange({ controls: res.controls })
      setBindMsg(res.reason || `Bound ${ACTION_LABELS[capturing.action]} to ${formatKeyCode(e.code)}.`)
      setCapturing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturing, controls, onChange])

  useEffect(() => {
    if (!capturing || capturing.device !== 'gamepad') return
    let raf = 0
    const poll = () => {
      if (navigator.getGamepads) {
        for (const gp of navigator.getGamepads()) {
          if (!gp || !gp.connected) continue
          for (let i = 0; i < gp.buttons.length; i++) {
            if (gp.buttons[i]?.pressed) {
              if (i === PAD_PAUSE_BUTTON) {
                setBindMsg('Menu button is reserved for Pause.')
              } else {
                const res = rebindAction(controls, 'gamepad', capturing.action, i, { swap: true })
                if (res.ok) onChange({ controls: res.controls })
                setBindMsg(res.reason || `Bound ${ACTION_LABELS[capturing.action]} to ${formatPadButton(i)}.`)
              }
              setCapturing(null)
              return
            }
          }
        }
      }
      raf = requestAnimationFrame(poll)
    }
    raf = requestAnimationFrame(poll)
    const onEsc = (e) => {
      if (e.code === 'Escape') {
        e.preventDefault()
        setBindMsg('Cancelled.')
        setCapturing(null)
      }
    }
    window.addEventListener('keydown', onEsc, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onEsc, true)
    }
  }, [capturing, controls, onChange])

  const onTabKeyDown = (e) => {
    const idx = TABS.findIndex((t) => t.id === tab)
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      setTab(TABS[(idx + 1) % TABS.length].id)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setTab(TABS[(idx - 1 + TABS.length) % TABS.length].id)
    } else if (e.key === 'Home') {
      e.preventDefault()
      setTab(TABS[0].id)
    } else if (e.key === 'End') {
      e.preventDefault()
      setTab(TABS[TABS.length - 1].id)
    }
  }

  return (
    <Panel title="Settings" kicker="Your game, your rules" onBack={onBack}>
      <div className="tabs settingsTabs" role="tablist" aria-label="Settings sections" onKeyDown={onTabKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? 'on' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'graphics' && (
        <div className="settingsList" role="tabpanel" id="panel-graphics" aria-labelledby="tab-graphics">
          <Choice
            label="Quality"
            value={profile.quality}
            options={[
              { value: 'auto', label: 'Auto' },
              ...Object.entries(QUALITY_PRESETS).map(([id, p]) => ({ value: id, label: p.label })),
            ]}
            onChange={(quality) => onChange({ quality })}
          />
          <p className="settingsNote">
            {profile.quality === 'auto'
              ? `Auto resolved to ${q.label} (${q.note}) and adapts render scale/preset smoothly during racing. Manual presets always override Auto.`
              : `${q.label}: ${q.note}.`} Low disables shadows, bloom and reflections. Medium keeps shadows ON without bloom or reflections. High and Ultra enable shadows, lazy bloom composer, CubeCamera car reflections and planar water reflections. Resolution multiplies the preset render scale.
          </p>
          <Slider
            label="Resolution"
            value={profile.resolution}
            min={50}
            max={150}
            step={5}
            onChange={(resolution) => onChange({ resolution })}
            format={(v) => v + '%'}
          />
          <Choice
            label="Frame rate cap"
            value={profile.fpsCap}
            options={FPS_OPTIONS.map((n) => ({ value: n, label: n === 0 ? 'Display' : `${n} FPS` }))}
            onChange={(fpsCap) => onChange({ fpsCap })}
          />
          <p className="settingsNote">
            Display presents every refresh without a software cap. Caps above your monitor refresh cannot exceed it. Simulation speed stays identical across all caps.
          </p>
          <Toggle label="Shadows" hint="Sun shadows on cars and trees" value={profile.shadows} onChange={(shadows) => onChange({ shadows })} />
          <Toggle label="Glow effects" hint="Bloom on boost, lights and the sun" value={profile.bloom} onChange={(bloom) => onChange({ bloom })} />
          <Toggle label="Motion effects" hint="Speed lines, camera shake and head bob" value={profile.motionFx} onChange={(motionFx) => onChange({ motionFx })} />
          <Choice
            label="Time of day"
            value={profile.timeOfDay}
            options={[
              { value: 'auto', label: 'Cycle' },
              { value: 'day', label: 'Day' },
              { value: 'sunset', label: 'Sunset' },
              { value: 'night', label: 'Night' },
            ]}
            onChange={(timeOfDay) => onChange({ timeOfDay })}
          />
          <Choice
            label="Weather"
            value={profile.weather}
            options={[
              { value: 'clear', label: 'Clear' },
              { value: 'rain', label: 'Rain' },
              { value: 'storm', label: 'Storm' },
            ]}
            onChange={(weather) => onChange({ weather })}
          />
          <Slider
            label="Wind"
            value={profile.windStrength}
            min={0}
            max={2}
            step={0.1}
            onChange={(windStrength) => onChange({ windStrength })}
            format={(v) => Math.round(v * 100) + '%'}
          />
          <p className="settingsNote">
            Time of day and wind are visual-only. Weather (Clear / Rain / Storm) and track surface zones
            affect grip, braking and top speed equally for both player and AI, and keep separate leaderboard records.
          </p>
          <p className="settingsNote">Low disables shadows and glow. Medium keeps sun shadows enabled with glow and reflections turned off.</p>
        </div>
      )}

      {tab === 'audio' && (
        <div className="settingsList">
          <Slider label="Master volume" value={profile.master} min={0} max={1} step={0.05} onChange={(master) => onChange({ master })} />
          <Slider label="Music" value={profile.music} min={0} max={1} step={0.05} onChange={(music) => onChange({ music })} />
          <Slider label="Sound effects" value={profile.sfx} min={0} max={1} step={0.05} onChange={(sfx) => onChange({ sfx })} />
          <Toggle label="Mute all audio" hint="Stops music, engine and effects" value={profile.muted} onChange={(muted) => onChange({ muted })} />
          <p className="settingsNote">
            Car engine uses real CC0 multi-band racing engine RPM audio loops driven by a 5–6 gear
            drivetrain model (with automatic Web Audio synth fallback if audio files fail to load),
            plus continuous tyre squeal, wind, rumble, boost and nearby rival pass-by layers.
          </p>
        </div>
      )}

      {tab === 'controls' && (
        <div className="settingsList">
          <Choice
            label="Camera view"
            value={profile.cameraMode || 'chase'}
            options={[
              { value: 'chase', label: 'Chase' },
              { value: 'far', label: 'Far' },
              { value: 'bumper', label: 'Bumper' },
            ]}
            onChange={(cameraMode) => onChange({ cameraMode })}
          />
          <Slider label="Steering sensitivity" value={profile.steerSensitivity} min={0.4} max={2} step={0.05} onChange={(steerSensitivity) => onChange({ steerSensitivity })} />
          <Slider label="Camera sensitivity" value={profile.cameraSensitivity} min={0.4} max={2} step={0.05} onChange={(cameraSensitivity) => onChange({ cameraSensitivity })} />
          <Toggle label="Invert camera tilt" hint="Low camera that looks up at the car" value={profile.invertCamera} onChange={(invertCamera) => onChange({ invertCamera })} />
          <Toggle label="Steer with mouse" hint="Hold the left button and move the mouse" value={profile.mouseSteer} onChange={(mouseSteer) => onChange({ mouseSteer })} />
          <Toggle label="Vibration" hint="Gamepad dual-rumble when supported, touch vibration fallback" value={profile.vibration} onChange={(vibration) => onChange({ vibration })} />
          <Choice
            label="Touch buttons"
            value={profile.touchMode}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
            onChange={(touchMode) => onChange({ touchMode })}
          />
          <Choice
            label="Touch layout"
            value={profile.touchLayout}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'split', label: 'Split' },
              { value: 'right', label: 'Right' },
            ]}
            onChange={(touchLayout) => onChange({ touchLayout })}
          />
          <Slider label="Button size" value={profile.touchSize} min={0.7} max={1.5} step={0.05} onChange={(touchSize) => onChange({ touchSize })} />
          <Slider label="Button opacity" value={profile.touchOpacity} min={0.15} max={1} step={0.05} onChange={(touchOpacity) => onChange({ touchOpacity })} />
          <Toggle label="Drift button" value={profile.touchDrift} onChange={(touchDrift) => onChange({ touchDrift })} />
          <Toggle label="Item button" value={profile.touchItem} onChange={(touchItem) => onChange({ touchItem })} />
          <Toggle label="Reset button" hint="On-screen reset to last checkpoint" value={profile.touchReset !== false} onChange={(touchReset) => onChange({ touchReset })} />

          <div className="bindSection">
            <div className="bindHead">
              <strong>Keyboard & Gamepad Bindings</strong>
              <button
                className="ghostBtn small"
                onClick={() => {
                  onChange({ controls: cloneDefaultControls() })
                  setCapturing(null)
                  setBindMsg('Reset all bindings to defaults.')
                }}
              >
                Reset all
              </button>
            </div>
            {bindMsg && <div className="bindMsg" role="status">{bindMsg}</div>}
            {KEYBOARD_ACTIONS.map((action) => {
              const isCapKb = capturing?.device === 'keyboard' && capturing?.action === action
              const isCapGp = capturing?.device === 'gamepad' && capturing?.action === action
              const kbLabel = (controls.keyboard[action] || []).map(formatKeyCode).join(' / ') || '—'
              const gpAllowed = GAMEPAD_ACTIONS.includes(action)
              const gpLabel = gpAllowed
                ? (controls.gamepad[action] || []).map(formatPadButton).join(' / ') || '—'
                : 'Left Stick'
              return (
                <div className="bindRow" key={action}>
                  <span className="bindAction">{ACTION_LABELS[action]}</span>
                  <button
                    className={`bindBtn ${isCapKb ? 'on' : ''}`}
                    onClick={() => {
                      setBindMsg('Press a key (Esc to cancel)…')
                      setCapturing({ device: 'keyboard', action })
                    }}
                  >
                    {isCapKb ? 'Press key…' : kbLabel}
                  </button>
                  {gpAllowed ? (
                    <button
                      className={`bindBtn ${isCapGp ? 'on' : ''}`}
                      onClick={() => {
                        setBindMsg('Press a gamepad button (Esc to cancel)…')
                        setCapturing({ device: 'gamepad', action })
                      }}
                    >
                      {isCapGp ? 'Press btn…' : gpLabel}
                    </button>
                  ) : (
                    <span className="bindFixed">{gpLabel}</span>
                  )}
                  <button
                    className="bindReset"
                    title="Reset action"
                    onClick={() => {
                      let next = resetActionBinding(controls, 'keyboard', action)
                      if (gpAllowed) next = resetActionBinding(next, 'gamepad', action)
                      onChange({ controls: next })
                      setBindMsg(`Reset ${ACTION_LABELS[action]}.`)
                    }}
                  >
                    ↺
                  </button>
                </div>
              )
            })}
          </div>

          <div className="keyHints settingsKeys">
            <span><kbd>{hint('accel')}</kbd> gas</span>
            <span><kbd>{hint('brake')}</kbd> brake</span>
            {device === 'gamepad' ? (
              <span><kbd>Left Stick</kbd> steer</span>
            ) : (
              <span><kbd>{hint('left')}</kbd><kbd>{hint('right')}</kbd> steer</span>
            )}
            <span><kbd>{hint('drift')}</kbd> drift</span>
            <span><kbd>{hint('item')}</kbd> item</span>
            <span><kbd>{hint('reset')}</kbd> reset</span>
            <span><kbd>{hint('pause')}</kbd> pause</span>
          </div>
          <p className="settingsNote">
            Escape (or gamepad Menu button) is reserved for Pause. Mouse steering works while you hold the left button.
          </p>
        </div>
      )}

      {tab === 'gameplay' && (
        <div className="settingsList">
          <Choice
            label="Laps"
            value={profile.laps}
            options={[1, 3, 5].map((n) => ({ value: n, label: String(n) }))}
            onChange={(laps) => onChange({ laps })}
          />
          <Choice
            label="Opponents"
            value={profile.difficulty}
            options={Object.entries(DIFFICULTIES).map(([id, d]) => ({ value: id, label: d.label }))}
            onChange={(difficulty) => onChange({ difficulty })}
          />
          <Choice
            label="Steering assist"
            value={profile.steerAssist || 'off'}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'standard', label: 'Standard' },
              { value: 'high', label: 'High' },
            ]}
            onChange={(steerAssist) => onChange({ steerAssist })}
          />
          <Toggle label="Brake assist" hint="Eases into sharp turns automatically (tags records Assisted)" value={!!profile.brakeAssist} onChange={(brakeAssist) => onChange({ brakeAssist })} />
          <Toggle label="Auto-throttle" hint="Accelerates automatically after GO (tags records Assisted)" value={!!profile.autoThrottle} onChange={(autoThrottle) => onChange({ autoThrottle })} />
          <Toggle label="Racing line" hint="Visual-only corner & brake guide (keeps records Clean)" value={!!profile.racingLine} onChange={(racingLine) => onChange({ racingLine })} />
          {onReplayTutorial && (
            <div className="settingRow">
              <span>Rookie Run tutorial</span>
              <button className="ghostBtn small" onClick={onReplayTutorial}>
                Replay Rookie Run
              </button>
            </div>
          )}
          <p className="settingsNote">
            Driving assists (Steering, Brake, Auto-Throttle) are off by default so unassisted records stay separate on the leaderboard.
          </p>
          <p className="settingsNote">
            Photoscanned PBR textures and HDRI lighting: Poly Haven (CC0). Car paint uses a
            two-layer clearcoat metallic flake shader with live CubeCamera reflections.
          </p>
        </div>
      )}

      {tab === 'accessibility' && (
        <div className="settingsList" role="tabpanel" id="panel-accessibility" aria-labelledby="tab-accessibility">
          <Choice
            label="Colorblind palette"
            value={profile.colorblindMode || 'off'}
            options={COLORBLIND_MODES.map((m) => ({
              value: m,
              label: m === 'off' ? 'Off' : m[0].toUpperCase() + m.slice(1, 7),
            }))}
            onChange={(colorblindMode) => onChange({ colorblindMode })}
          />
          <Toggle
            label="High contrast UI"
            hint="Stronger panel backgrounds, borders, and focus rings"
            value={!!profile.highContrast}
            onChange={(highContrast) => onChange({ highContrast })}
          />
          <Choice
            label="UI scale"
            value={profile.uiScale || 1}
            options={UI_SCALES.map((v) => ({ value: v, label: `${Math.round(v * 100)}%` }))}
            onChange={(uiScale) => onChange({ uiScale })}
          />
          <Choice
            label="Reduced motion"
            value={profile.reducedMotion || 'auto'}
            options={REDUCED_MOTION_MODES.map((m) => ({
              value: m,
              label: m === 'auto' ? 'Auto' : m === 'on' ? 'On' : 'Off',
            }))}
            onChange={(reducedMotion) => onChange({ reducedMotion })}
          />
          <p className="settingsNote">
            Reduced motion disables Vanta menu animation, ticker scrolling, speed lines, pulses,
            and camera shake/rumble while keeping camera tracking intact. Colorblind palettes pair
            with labels, shapes, and tier numbers so color is never the only signal.
          </p>
        </div>
      )}
    </Panel>
  )
}
