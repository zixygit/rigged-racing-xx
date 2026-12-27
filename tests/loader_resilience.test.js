import { describe, it, expect } from 'vitest'
import {
  createCancelToken,
  withTimeout,
  createTaskTracker,
  createAsyncCache,
} from '../src/game/loader.js'

describe('loader tracking, cancellation, timeout & cache deduplication', () => {
  it('tracks real completed/total tasks and failed items accurately', () => {
    const tr = createTaskTracker(3, 'Start')
    expect(tr.getSnapshot()).toMatchObject({ done: 0, total: 3, label: 'Start', determinate: true })
    tr.complete('Step 2')
    tr.complete('Step 3', 'missing-model')
    const snap = tr.getSnapshot()
    expect(snap.done).toBe(2)
    expect(snap.total).toBe(3)
    expect(snap.failed).toEqual(['missing-model'])
  })

  it('supports cancellation tokens and bounded timeouts with fallback', async () => {
    const tok = createCancelToken()
    expect(tok.isCancelled()).toBe(false)
    tok.cancel()
    expect(tok.isCancelled()).toBe(true)

    const slow = new Promise(() => {})
    const timed = await withTimeout(slow, 25, 'fallback')
    expect(timed).toEqual({ ok: false, timedOut: true, value: 'fallback' })

    const fast = await withTimeout(Promise.resolve('ok-val'), 200, 'fallback')
    expect(fast).toEqual({ ok: true, timedOut: false, value: 'ok-val' })
  })

  it('deduplicates in-flight cache requests and recovers from failures cleanly', async () => {
    const cache = createAsyncCache(null)
    let calls = 0
    const fetcher = async () => {
      calls++
      await new Promise((r) => setTimeout(r, 10))
      return 'mesh'
    }
    const [a, b] = await Promise.all([cache.load('car1', fetcher), cache.load('car1', fetcher)])
    expect(calls).toBe(1)
    expect(a).toBe('mesh')
    expect(b).toBe('mesh')

    // Failed fetch resolves to null and evicts so retry can succeed
    const failVal = await cache.load('bad', async () => { throw new Error('404') })
    expect(failVal).toBeNull()
    expect(cache.has('bad')).toBe(false)
  })
})
