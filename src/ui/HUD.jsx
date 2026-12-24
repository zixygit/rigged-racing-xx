import React, { useEffect, useRef } from 'react'
import { ITEMS } from '../game/data.js'
import { formatTime } from '../game/utils.js'

function drawMinimap(canvas, config, hud) {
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

  // start line
  const s = pts[0]
  ctx.fillStyle = '#ffd166'
  ctx.beginPath()
  ctx.arc(toX(s[0]), toZ(s[1]), 3.5, 0, Math.PI * 2)
  ctx.fill()

  for (const r of hud?.racers || []) {
    ctx.fillStyle = r.color
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'
    ctx.lineWidth = r.isPlayer ? 3 : 1.5
    ctx.beginPath()
    ctx.arc(toX(r.x), toZ(r.z), r.isPlayer ? 6 : 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  if (hud?.racers) {
    const p = hud.racers.find((r) => r.isPlayer)
    if (p) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(toX(p.x), toZ(p.z), 9, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
}

export default function HUD({ hud, config, motionFx = true, onPause, onUseItem }) {
  const miniRef = useRef(null)
  useEffect(() => {
    drawMinimap(miniRef.current, config, hud)
  }, [hud, config])

  if (!hud) return null
  const item = hud.item ? ITEMS[hud.item] : null

  return (
    <div className="hud">
      <div className="raceVignette" />
      {motionFx && hud.boost > 0 && <div className="speedLines" />}
      <div className="hudTop">
        <div className="lapBox">
          <span className="hudLabel">LAP</span>
          <strong>
            {hud.lap}
            <small>/{hud.laps}</small>
          </strong>
        </div>
        <div className="posBox">
          <span className="hudLabel">POS</span>
          <strong>
            {hud.position}
            <small>/{hud.total}</small>
          </strong>
        </div>
        <div className="miniWrap">
          <canvas ref={miniRef} width={190} height={190} className="minimap" />
          <div className="miniTrack">{config?.trackName}</div>
        </div>
        <div className="hudRight">
          <div className="raceClock">{formatTime(hud.raceTime)}</div>
          <div className="bestLap">Best lap {formatTime(hud.bestLap)}</div>
          <button className="pauseBtn" onClick={onPause} aria-label="Pause">
            ❙❙
          </button>
        </div>
      </div>

      {hud.countdown > 0 && (
        <div className="countdown">
          <div className="countNum" key={hud.countdown}>
            {hud.countdown}
          </div>
          <div className="countHint">Get ready!</div>
        </div>
      )}

      <div className="hudBottom">
        <div className="speedo">
          <div className="speedRow">
            <span className="speedVal">{hud.speed}</span>
            <span className="speedUnit">km/h</span>
          </div>
          <div className="boostBar">
            <div className="boostFill" style={{ width: `${Math.round(hud.boost * 100)}%` }} />
          </div>
          <div className="boostLabel">{hud.boost > 0 ? 'TURBO' : hud.shield ? 'SHIELDED' : 'BOOST'}</div>
        </div>

        <button
          className={`itemSlot ${item ? 'has' : ''} ${item ? 'pulse' : ''}`}
          onClick={onUseItem}
          style={{ '--itemColor': item?.color || '#2b2b3a' }}
          title={item ? item.name : 'Drive through a glowing box'}
        >
          <div className="itemIcon">{item ? item.icon : '?'}</div>
          <div className="itemText">
            <strong>{item ? item.name : 'Empty'}</strong>
            <span>{item ? 'Press SPACE' : 'Grab an item box'}</span>
          </div>
        </button>
      </div>
    </div>
  )
}
