import React, { useCallback } from 'react'

/**
 * On-screen buttons for touch devices. They feed the same input path as the keyboard.
 */
export default function TouchControls({ settings, onInput, onItem, onReset, hasItem, resetReady = true }) {
  const press = useCallback(
    (patch) => (e) => {
      e.preventDefault()
      onInput(patch)
    },
    [onInput]
  )

  const release = useCallback(
    (patch) => (e) => {
      e.preventDefault()
      onInput(patch)
    },
    [onInput]
  )

  const setup = (down, up) => ({
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture?.(e.pointerId)
      down(e)
    },
    onPointerUp: up,
    onPointerCancel: up,
    onPointerLeave: up,
    onLostPointerCapture: up,
    onContextMenu: (e) => e.preventDefault(),
  })

  return (
    <div
      className={`touchLayer layout-${settings.touchLayout}`}
      style={{ '--ts': settings.touchSize, '--to': settings.touchOpacity }}
    >
      <div className="touchGroup touchSteer">
        <button className="touchBtn" {...setup(press({ steer: 1 }), release({ steer: 0 }))} aria-label="Steer left">
          ◀
        </button>
        <button className="touchBtn" {...setup(press({ steer: -1 }), release({ steer: 0 }))} aria-label="Steer right">
          ▶
        </button>
      </div>
      <div className="touchGroup touchPedals">
        {settings.touchReset !== false && (
          <button
            className={`touchBtn small reset ${resetReady ? '' : 'cooling'}`}
            disabled={!resetReady}
            onPointerDown={(e) => {
              e.preventDefault()
              if (resetReady) onReset?.()
            }}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Reset car to track"
          >
            RESET
          </button>
        )}
        {settings.touchDrift && (
          <button className="touchBtn small" {...setup(press({ drift: true }), release({ drift: false }))} aria-label="Drift">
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
        <button className="touchBtn brake" {...setup(press({ brake: 1 }), release({ brake: 0 }))} aria-label="Brake">
          BRAKE
        </button>
        <button className="touchBtn gas" {...setup(press({ throttle: 1 }), release({ throttle: 0 }))} aria-label="Accelerate">
          GAS
        </button>
      </div>
    </div>
  )
}
