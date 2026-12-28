import { describe, it, expect } from 'vitest'
import { TRACKS, THEMES } from '../src/game/data.js'
import { Track, buildSky } from '../src/game/track.js'

describe('environment terrain and sky', () => {
  it('keeps terrainHeightAt strictly flat at -0.35 inside the driveable corridor for every track', () => {
    for (const def of TRACKS) {
      const track = new Track(def.id, { particles: 1, reflections: false })
      for (let i = 0; i < track.N; i += 40) {
        const c = track.centers[i]
        expect(track.terrainHeightAt(c.x, c.z)).toBe(-0.35)
        const edge = track.samplePos(i, track.halfWidth + 10)
        expect(track.terrainHeightAt(edge.x, edge.z)).toBe(-0.35)
      }
      // Determinism
      const h1 = track.terrainHeightAt(420, -390)
      const h2 = track.terrainHeightAt(420, -390)
      expect(Number.isFinite(h1)).toBe(true)
      expect(h1).toBe(h2)
    }
  })

  it('slopes ocean and volcano islands below water level far from shore', () => {
    const cove = new Track('cove', { particles: 1, reflections: false })
    const ridge = new Track('ridge', { particles: 1, reflections: false })
    expect(cove.isOceanTheme).toBe(true)
    expect(ridge.isOceanTheme).toBe(true)
    expect(cove.terrainHeightAt(550, 550)).toBeLessThan(-1.6)
    expect(ridge.terrainHeightAt(-550, 550)).toBeLessThan(-1.6)
  })

  it('exposes procedural cloud/flash uniforms on sky and supports road wetness transitions', () => {
    const sky = buildSky(THEMES.beach, true)
    const u = sky.material.uniforms
    expect(u.uCloudTime).toBeDefined()
    expect(u.uCloudCover).toBeDefined()
    expect(u.uFlash).toBeDefined()
    expect(u.fogColor).toBeDefined()
    expect(u.encodeGamma.value).toBe(1)

    const track = new Track('cove', { particles: 1, reflections: false })
    track.roadMat = { roughness: 0.92, metalness: 0.04, color: { setRGB() {} } }
    track.curbMat = { roughness: 0.82, metalness: 0 }
    track.setWetness(1)
    expect(track.roadMat.roughness).toBeLessThan(0.35)
    expect(track.curbMat.roughness).toBeLessThan(0.4)
  })
})
