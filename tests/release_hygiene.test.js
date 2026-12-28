import { describe, it, expect } from 'vitest'
import { BUGGIES } from '../src/game/data.js'
import { FPS_OPTIONS, QUALITY_PRESETS } from '../src/game/settings.js'

const FORBIDDEN_MARQUES = /\b(Koenigsegg|Agera|McLaren|Senna|Ferrari|Testarossa|Dodge|Challenger|Ford|Mustang|Mercedes|GLS\s*580)\b/i

describe('brand safety & release hygiene', () => {
  it('uses original fictional display names with zero real marque references while preserving IDs/paths', () => {
    const ids = BUGGIES.map((b) => b.id)
    expect(ids).toEqual(['agera', 'senna', 'testarossa', 'challenger', 'mustang', 'gls580'])
    for (const b of BUGGIES) {
      expect(FORBIDDEN_MARQUES.test(b.name)).toBe(false)
      expect(FORBIDDEN_MARQUES.test(b.tagline)).toBe(false)
      expect(FORBIDDEN_MARQUES.test(b.desc)).toBe(false)
      expect(b.model).toMatch(/^\.\/models\/cars\/.+\.glb$/)
      expect(b.thumb).toMatch(/^\.\/models\/cars\/.+\.png$/)
    }
  })

  it('keeps Display (0) in FPS_OPTIONS and accurate QUALITY_PRESETS flags', () => {
    expect(FPS_OPTIONS).toContain(0)
    expect(FPS_OPTIONS).toContain(60)
    expect(QUALITY_PRESETS.low.shadows).toBe(false)
    expect(QUALITY_PRESETS.medium.shadows).toBe(true)
    expect(QUALITY_PRESETS.medium.bloom).toBe(false)
    expect(QUALITY_PRESETS.high.bloom).toBe(true)
    expect(QUALITY_PRESETS.ultra.reflections).toBe(true)
  })
})
