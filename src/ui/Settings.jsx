import React, { useState } from 'react'
import { Panel } from './common.jsx'
import { DIFFICULTIES } from '../game/data.js'
import { QUALITY_PRESETS, FPS_OPTIONS } from '../game/settings.js'

const TABS = [
  { id: 'graphics', label: 'Graphics' },
  { id: 'audio', label: 'Audio' },
  { id: 'controls', label: 'Controls' },
  { id: 'gameplay', label: 'Gameplay' },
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

export default function Settings({ profile, onChange, onBack }) {
  const [tab, setTab] = useState('graphics')
  const q = QUALITY_PRESETS[profile.quality] || QUALITY_PRESETS.high

  return (
    <Panel title="Settings" kicker="Your game, your rules" onBack={onBack}>
      <div className="tabs settingsTabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'graphics' && (
        <div className="settingsList">
          <Choice
            label="Quality"
            value={profile.quality}
            options={Object.entries(QUALITY_PRESETS).map(([id, p]) => ({ value: id, label: p.label }))}
            onChange={(quality) => onChange({ quality })}
          />
          <p className="settingsNote">
            {q.label}: {q.note}. Presets set shadows, bloom, sky reflections, resolution and particle
            density.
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
            options={FPS_OPTIONS.map((n) => ({ value: n, label: n + ' FPS' }))}
            onChange={(fpsCap) => onChange({ fpsCap })}
          />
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
            Cycle moves the sun slowly through a full day. Wind moves leaves, grass and rain. High
            and Ultra add real water reflections.
          </p>
          <p className="settingsNote">Low and Medium turn shadows and glow off to keep old devices smooth.</p>
        </div>
      )}

      {tab === 'audio' && (
        <div className="settingsList">
          <Slider label="Master volume" value={profile.master} min={0} max={1} step={0.05} onChange={(master) => onChange({ master })} />
          <Slider label="Music" value={profile.music} min={0} max={1} step={0.05} onChange={(music) => onChange({ music })} />
          <Slider label="Sound effects" value={profile.sfx} min={0} max={1} step={0.05} onChange={(sfx) => onChange({ sfx })} />
          <Toggle label="Mute all audio" hint="Stops music, engine and effects" value={profile.muted} onChange={(muted) => onChange({ muted })} />
          <p className="settingsNote">
            All sound is synthesised in the browser. No sound files are loaded, so the game stays
            small and free.
          </p>
        </div>
      )}

      {tab === 'controls' && (
        <div className="settingsList">
          <Slider label="Steering sensitivity" value={profile.steerSensitivity} min={0.4} max={2} step={0.05} onChange={(steerSensitivity) => onChange({ steerSensitivity })} />
          <Slider label="Camera sensitivity" value={profile.cameraSensitivity} min={0.4} max={2} step={0.05} onChange={(cameraSensitivity) => onChange({ cameraSensitivity })} />
          <Toggle label="Invert camera tilt" hint="Low camera that looks up at the car" value={profile.invertCamera} onChange={(invertCamera) => onChange({ invertCamera })} />
          <Toggle label="Steer with mouse" hint="Hold the left button and move the mouse" value={profile.mouseSteer} onChange={(mouseSteer) => onChange({ mouseSteer })} />
          <Toggle label="Vibration" hint="On supported phones and gamepads" value={profile.vibration} onChange={(vibration) => onChange({ vibration })} />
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
          <div className="keyHints settingsKeys">
            <span><kbd>W</kbd><kbd>↑</kbd> gas</span>
            <span><kbd>S</kbd><kbd>↓</kbd> brake</span>
            <span><kbd>A</kbd><kbd>D</kbd> steer</span>
            <span><kbd>Shift</kbd> drift</span>
            <span><kbd>Space</kbd> item</span>
            <span><kbd>R</kbd> reset</span>
          </div>
          <p className="settingsNote">
            A connected controller works at once: left stick steers, RT/LT drive, bumpers drift,
            X drops an item. Mouse steering works while you hold the left button.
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
          <p className="settingsNote">
            The race saves your best lap and finish time to the Records board on this device.
          </p>
          <p className="settingsNote">
            Environment lighting: HDRI maps from Poly Haven (CC0). Cars, tracks and the rest of the
            art are generated by the game code.
          </p>
        </div>
      )}
    </Panel>
  )
}
