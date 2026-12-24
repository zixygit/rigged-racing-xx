import React from 'react'

export default function PauseMenu({ profile, onChange, onResume, onRestart, onQuit }) {
  return (
    <div className="modalScrim">
      <div className="modal pauseModal">
        <div className="kicker">Race paused</div>
        <h2>Take a breath</h2>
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
            <button className="ghostBtn mutedBtn" onClick={() => onChange({ muted: !profile.muted })}>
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
          <span><kbd>W</kbd> gas</span>
          <span><kbd>S</kbd> brake</span>
          <span><kbd>A</kbd><kbd>D</kbd> steer</span>
          <span><kbd>Shift</kbd> drift</span>
          <span><kbd>Space</kbd> item</span>
          <span><kbd>R</kbd> reset</span>
        </div>
      </div>
    </div>
  )
}
