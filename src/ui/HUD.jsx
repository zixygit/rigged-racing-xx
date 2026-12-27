import React, { useEffect, useRef } from 'react'
import { ITEMS } from '../game/data.js'
import { formatTime } from '../game/math.js'
import { getActionHint } from '../game/controls.js'
import { TUTORIAL_STAGES } from '../game/assists.js'
import { getPalette } from '../game/accessibility.js'

function drawMinimap(canvas, config, hud, palette) {
  if (!canvas || !config) return
  const ctx = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  const pts = config.minimap
  if (!pts || !pts.length) return

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const [x, z] of pts) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }
  const pad = 14
  const scale = Math.min((w - pad * 2) / Math.max(1, maxX - minX), (h - pad * 2) / Math.max(1, maxZ - minZ))
  const ox = (w - (maxX - minX) * scale) / 2 - minX * scale
  const oz = (h - (maxZ - minZ) * scale) / 2 - minZ * scale
  const toX = (x) => x * scale + ox
  const toZ = (z) => z * scale + oz

  ctx.lineJoin = 'round'
  ctx.beginPath()
  pts.forEach(([x, z], i) => {
    const px = toX(x)
    const py = toZ(z)
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.closePath()
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'
  ctx.lineWidth = 10
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255,246,223,0.92)'
  ctx.lineWidth = 5
  ctx.stroke()

  const s = pts[0]
  ctx.fillStyle = '#ffd166'
  ctx.beginPath()
  ctx.arc(toX(s[0]), toZ(s[1]), 3.5, 0, Math.PI * 2)
  ctx.fill()

  for (const r of hud?.racers || []) {
    ctx.fillStyle = r.isPlayer ? palette.player : r.color || palette.rival
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    ctx.lineWidth = r.isPlayer ? 3 : 1.5
    ctx.beginPath()
    ctx.arc(toX(r.x), toZ(r.z), r.isPlayer ? 6 : 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  const p = (hud?.racers || []).find((r) => r.isPlayer)
  if (p) {
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.arc(toX(p.x), toZ(p.z), 10, 0, Math.PI * 2)
    ctx.stroke()
  }
}

export default function HUD({
  hud,
  config,
  motionFx = true,
  device = 'keyboard',
  controls = null,
  colorblindMode = 'off',
  onPause,
  onUseItem,
  onSkipTutorial,
}) {
  const miniRef = useRef(null)
  const palette = getPalette(colorblindMode)

  useEffect(() => {
    drawMinimap(miniRef.current, config, hud, palette)
  }, [hud, config, palette])

  if (!hud) return null
  const isTT = !!hud.timeTrial
  const item = hud.item ? ITEMS[hud.item] : null
  const gasHint = getActionHint('accel', device, controls)
  const brakeHint = getActionHint('brake', device, controls)
  const driftHint = getActionHint('drift', device, controls)
  const itemHint = getActionHint('item', device, controls)
  const resetHint = getActionHint('reset', device, controls)
  const tut = hud.tutorial
  const tutStage = tut?.active && !tut.done ? TUTORIAL_STAGES[tut.stageIdx] : null
  const tutCopy = tutStage
    ? {
        launch: `Hold ${gasHint} near GO for a Launch Boost`,
        brake: `Tap ${brakeHint} before a sharp bend`,
        drift: `Hold ${driftHint} while turning, then release for mini-turbo`,
        reset: `Press ${resetHint} to recover to your last sector`,
        finish: `Hold ${gasHint} and complete the lap!`,
      }[tutStage.id]
    : ''

  const miniLabel = isTT
    ? `Track minimap for ${config?.trackName || 'track'}, Lap ${hud.lap} of ${hud.laps}`
    : `Track minimap for ${config?.trackName || 'track'}, Position ${hud.position} of ${hud.total}, Lap ${hud.lap} of ${hud.laps}`

  const driftBarColor =
    hud.boost <= 0 && hud.driftTier >= 3
      ? palette.drift3
      : hud.boost <= 0 && hud.driftTier >= 2
        ? palette.drift2
        : hud.boost <= 0 && hud.driftTier >= 1
          ? palette.drift1
          : null

  return (
    <div className="hud">
      <div className="raceVignette" />
      {motionFx && (hud.boost > 0 || (hud.draft || 0) > 0.45) && <div className="speedLines" />}
      {hud.incomingRocket && (
        <div className="rocketAlert" role="alert">
          ⚠ INCOMING ROCKET — {hud.shield ? 'SHIELD READY' : 'DODGE!'}
        </div>
      )}
      {hud.brakeAlert > 0.15 && (
        <div className="brakeAlert" style={{ opacity: Math.min(1, 0.55 + hud.brakeAlert * 0.45) }}>
          BRAKE
        </div>
      )}
      <div className="hudTop">
        <div className="lapBox">
          <span className="hudLabel">LAP</span>
          <strong>
            {hud.lap}
            <small>/{hud.laps}</small>
          </strong>
        </div>
        {!isTT && (
          <div className="posBox">
            <span className="hudLabel">POS</span>
            <strong>
              {hud.position}
              <small>/{hud.total}</small>
            </strong>
          </div>
        )}
        {isTT && hud.ghostDelta != null && (
          <div className={`posBox deltaBox ${hud.ghostDelta <= 0 ? 'ahead' : 'behind'}`}>
            <span className="hudLabel">DELTA</span>
            <strong>{hud.ghostDelta <= 0 ? `${hud.ghostDelta.toFixed(2)}s` : `+${hud.ghostDelta.toFixed(2)}s`}</strong>
          </div>
        )}
        <div className="miniWrap">
          <canvas ref={miniRef} width={190} height={190} className="minimap" role="img" aria-label={miniLabel} />
          <div className="miniTrack">{config?.trackName}</div>
          {(hud.conditionLabel || config?.conditionLabel) && (
            <div className="conditionPill">{hud.conditionLabel || config?.conditionLabel}</div>
          )}
        </div>
        <div className="hudRight">
          <div className="raceClock">{formatTime(isTT ? hud.currentLapTime : hud.raceTime)}</div>
          <div className="bestLap">Best lap {formatTime(hud.bestLap)}</div>
          <button className="pauseBtn" onClick={onPause} aria-label="Pause race">
            <span aria-hidden="true">❙❙</span>
          </button>
        </div>
      </div>

      {tutStage && (
        <div className="coachOverlay" role="status" aria-live="polite">
          <div className="coachTag">ROOKIE RUN · {tut.stageIdx + 1}/{TUTORIAL_STAGES.length}</div>
          <strong>{tutStage.title}</strong>
          <span>{tutCopy}</span>
          {onSkipTutorial && (
            <button className="coachSkip" onClick={onSkipTutorial}>
              Skip tutorial
            </button>
          )}
        </div>
      )}

      {hud.countdown > 0 && (
        <div className="countdown">
          <div className="countNum" key={hud.countdown}>
            {hud.countdown}
          </div>
          <div className="countHint">Hold {gasHint} near GO for Launch Boost</div>
          <div className="launchBar">
            <div className="launchZone" />
            <div
              className={`launchFill ${(hud.launchCharge || 0) >= 0.54 && (hud.launchCharge || 0) <= 1 ? 'sweet' : ''}`}
              style={{ width: `${Math.round((hud.launchCharge || 0) * 100)}%` }}
            />
          </div>
        </div>
      )}

      <div className="hudBottom">
        <div className={`speedo ${hud.drafting ? 'drafting' : ''}`}>
          {hud.drafting && <div className="draftBadge">SLIPSTREAM</div>}
          <div className="speedRow">
            <span className="speedVal">{hud.speed}</span>
            <span className="speedUnit">km/h</span>
          </div>
          <div className="boostBar">
            <div
              className={`boostFill ${hud.boost <= 0 && hud.driftTier > 0 ? `drift-t${hud.driftTier}` : ''}`}
              style={{
                width: `${Math.round((hud.boost > 0 ? hud.boost : hud.driftCharge || 0) * 100)}%`,
                ...(driftBarColor ? { background: driftBarColor } : {}),
              }}
            />
          </div>
          <div className="boostLabel">
            {hud.boost > 0
              ? 'TURBO'
              : hud.driftTier >= 3
                ? 'T3 SUPER DRIFT'
                : hud.driftTier >= 2
                  ? 'T2 ORANGE DRIFT'
                  : hud.driftTier >= 1
                    ? 'T1 BLUE DRIFT'
                    : hud.shield
                      ? 'SHIELDED'
                      : hud.activeZone
                        ? hud.activeZone
                        : hud.surface === 'offroad'
                          ? 'OFF-ROAD'
                          : hud.surface === 'shoulder'
                            ? 'SHOULDER'
                            : hud.surface === 'curb'
                              ? 'CURB'
                              : 'BOOST / DRIFT'}
          </div>
        </div>

        {!isTT && (
          <button
            className={`itemSlot ${item ? 'has' : ''} ${item ? 'pulse' : ''}`}
            onClick={onUseItem}
            style={{ '--itemColor': item?.color || '#2b2b3a' }}
            aria-label={item ? `${item.name} ready. Activate with ${itemHint}` : 'Empty item slot'}
          >
            <div className="itemIcon" aria-hidden="true">{item ? item.icon : '?'}</div>
            <div className="itemText">
              <strong>{item ? item.name : 'Empty'}</strong>
              <span>{item ? `Use ${itemHint}` : 'Grab an item box'}</span>
            </div>
          </button>
        )}
      </div>
    </div>
  )
}
