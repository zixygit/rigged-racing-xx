import React, { useCallback, useEffect, useRef, useState } from 'react'
import { resolveTouchPatch, steerActionFromX } from '../game/mobile.js'

/**
 * Multi-touch on-screen controls for phones & tablets.
 * - Uses per-pointer tracking so lifting one finger never cancels another.
 * - Supports thumb-slide steering across the Left/Right pad without lifting.
 * - Stacks utility buttons (Reset / Drift / Item) above Brake / Gas so narrow
 *   portrait phones never overflow horizontally.
 */
export default function TouchControls({ settings, onInput, onItem, onReset, hasItem, resetReady = true }) {
  const pointersRef = useRef(new Map())
  const steerPadRef = useRef(null)
  const onInputRef = useRef(onInput)
  onInputRef.current = onInput
  const [held, setHeld] = useState({ left: false, right: false, gas: false, brake: false, drift: false })

  const sync = useCallback(() => {
    const next = resolveTouchPatch(pointersRef.current)
    onInputRef.current?.({
      steer: next.steer,
      throttle: next.throttle,
      brake: next.brake,
      drift: next.drift,
    })
    setHeld((prev) =>
      prev.left === next.held.left &&
      prev.right === next.held.right &&
      prev.gas === next.held.gas &&
      prev.brake === next.held.brake &&
      prev.drift === next.held.drift
        ? prev
        : next.held
    )
  }, [])

  const clearAll = useCallback(() => {
    if (pointersRef.current.size === 0) return
    pointersRef.current.clear()
    sync()
  }, [sync])

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) clearAll()
    }
    window.addEventListener('blur', clearAll)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('blur', clearAll)
      document.removeEventListener('visibilitychange', onVis)
      pointersRef.current.clear()
      onInputRef.current?.({ steer: 0, throttle: 0, brake: 0, drift: false })
    }
  }, [clearAll])

  const bindAction = (action) => ({
    onPointerDown: (e) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      pointersRef.current.set(e.pointerId, action)
      sync()
    },
    onPointerUp: (e) => {
      e.preventDefault()
      if (pointersRef.current.delete(e.pointerId)) sync()
    },
    onPointerCancel: (e) => {
      if (pointersRef.current.delete(e.pointerId)) sync()
    },
    onLostPointerCapture: (e) => {
      if (pointersRef.current.delete(e.pointerId)) sync()
    },
    onContextMenu: (e) => e.preventDefault(),
  })

  // Unified steering pad: tap left/right OR slide your thumb smoothly across the pad.
  const handleSteerDown = (e) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const act = steerActionFromX(e.clientX, steerPadRef.current?.getBoundingClientRect())
    pointersRef.current.set(e.pointerId, act)
    sync()
  }

  const handleSteerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return
    const cur = pointersRef.current.get(e.pointerId)
    if (cur !== 'left' && cur !== 'right') return
    const next = steerActionFromX(e.clientX, steerPadRef.current?.getBoundingClientRect())
    if (next !== cur) {
      pointersRef.current.set(e.pointerId, next)
      sync()
    }
  }

  const handleSteerUp = (e) => {
    if (pointersRef.current.delete(e.pointerId)) sync()
  }

  return (
    <div
      className={`touchLayer layout-${settings.touchLayout}`}
      style={{ '--ts': settings.touchSize, '--to': settings.touchOpacity }}
    >
      <div
        ref={steerPadRef}
        className="touchGroup touchSteer"
        onPointerDown={handleSteerDown}
        onPointerMove={handleSteerMove}
        onPointerUp={handleSteerUp}
        onPointerCancel={handleSteerUp}
        onLostPointerCapture={handleSteerUp}
        onContextMenu={(e) => e.preventDefault()}
        role="group"
        aria-label="Steering controls"
      >
        <div className={`touchBtn steerBtn ${held.left ? 'held' : ''}`} role="button" aria-label="Steer left">
          ◀
        </div>
        <div className={`touchBtn steerBtn ${held.right ? 'held' : ''}`} role="button" aria-label="Steer right">
          ▶
        </div>
      </div>

      <div className="touchGroup touchPedals">
        <div className="touchActionRow">
          {settings.touchReset !== false && (
            <button
              className={`touchBtn small reset ${resetReady ? '' : 'cooling'}`}
              disabled={!resetReady}
              onPointerDown={(e) => {
                e.preventDefault()
                if (resetReady) {
                  clearAll()
                  onReset?.()
                }
              }}
              onContextMenu={(e) => e.preventDefault()}
              aria-label="Reset car to track"
            >
              RESET
            </button>
          )}
          {settings.touchDrift && (
            <button className={`touchBtn small drift ${held.drift ? 'held' : ''}`} {...bindAction('drift')} aria-label="Drift">
              DRIFT
            </button>
          )}
          {settings.touchItem && (
            <button
              className={`touchBtn small item ${hasItem ? 'ready' : ''}`}
              onPointerDown={(e) => {
                e.preventDefault()
                onItem()
              }}
              onContextMenu={(e) => e.preventDefault()}
              aria-label="Use item"
            >
              ITEM
            </button>
          )}
        </div>
        <div className="touchPedalRow">
          <button className={`touchBtn brake ${held.brake ? 'held' : ''}`} {...bindAction('brake')} aria-label="Brake">
            BRAKE
          </button>
          <button className={`touchBtn gas ${held.gas ? 'held' : ''}`} {...bindAction('gas')} aria-label="Accelerate">
            GAS
          </button>
        </div>
      </div>
    </div>
  )
}
