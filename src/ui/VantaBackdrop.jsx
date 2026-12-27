import React, { useEffect, useRef } from 'react'
import * as THREE from 'three'

/**
 * Vanta.js "Halo" glow layer for the menu screens.
 * The effect renders black, and CSS screen blending removes the black,
 * so the glow sits over the 3D island without hiding it.
 * If Vanta fails to start, the CSS aurora fallback stays visible.
 */
export default function VantaBackdrop({ reducedMotion = false }) {
  const ref = useRef(null)

  useEffect(() => {
    if (reducedMotion) return
    let effect = null
    let cancelled = false
    const el = ref.current

    const start = async () => {
      try {
        window.THREE = THREE
        const mod = await import('vanta/dist/vanta.halo.min')
        const HALO = mod.default || mod._vantaEffect || window._vantaEffect
        if (!HALO || cancelled || !el) return
        effect = HALO({
          el,
          THREE,
          mouseControls: true,
          touchControls: false,
          gyroControls: false,
          minHeight: 200,
          minWidth: 200,
          scale: 1,
          scaleMobile: 1,
          backgroundColor: 0x000000,
          baseColor: 0x27d8c2,
          color2: 0xff8a3d,
          size: 1.3,
          speed: 1.15,
        })
      } catch {
        // The CSS fallback below is enough if Vanta cannot start.
      }
    }
    start()

    return () => {
      cancelled = true
      try {
        effect?.destroy()
      } catch {
        // ignore teardown errors
      }
    }
  }, [reducedMotion])

  return <div className="fxLayer" ref={ref} aria-hidden="true" />
}
