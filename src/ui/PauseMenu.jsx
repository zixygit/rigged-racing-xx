import React from 'react'
import { getActionHint } from '../game/controls.js'
import AccessibleModal from './AccessibleModal.jsx'

export default function PauseMenu({ profile, device = 'keyboard', onChange, onResume, onRestart, onQuit }) {
  const controls = profile?.controls
  const hint = (a) => getActionHint(a, device, controls)
  return (
    <AccessibleModal titleId="pause-title" className="pauseModal" onClose={onResume}>
      <div className="kicker">Race paused</div>
      <h2 id="pause-title">Take a breath</h2>
      <p>The island is not going anywhere.</p>

      {profile && (
        <div className="pauseSettings">
          <label className="pauseRow">
            <span>Music</span>
            <input type="range" min="0" max="1" step="0.05" value={profile.music} onChange={(e) => onChange({ music: parseFloat(e.target.value) })} />
          </label>
          <label className="pauseRow">
            <span>Sound</span>
            <input type="range" min="0" max="1" step="0.05" value={profile.sfx} onChange={(e) => onChange({ sfx: parseFloat(e.target.value) })} />
          </label>
          <button className="ghostBtn mutedBtn" aria-pressed={!!profile.muted} onClick={() => onChange({ muted: !profile.muted })}>
            {profile.muted ? '🔇 Muted' : '🔊 Sound on'}
          </button>
        </div>
      )}

      <div className="btnCol">
        <button className="primaryBtn" onClick={onResume}>Resume race</button>
        <button className="ghostBtn" onClick={onRestart}>Restart</button>
        <button className="ghostBtn" onClick={onQuit}>Quit to menu</button>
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
        <span><kbd>{hint('reset')}</kbd> reset</span>
        <span><kbd>{hint('pause')}</kbd> pause</span>
      </div>
    </AccessibleModal>
  )
}
