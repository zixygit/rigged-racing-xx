/**
 * Pure loading progress tracker, timeout helper, cancellation tokens,
 * and deduplicated async cache helper (zero DOM/WebGL dependency).
 */

export function createCancelToken() {
  let cancelled = false
  return {
    cancel() {
      cancelled = true
    },
    isCancelled() {
      return cancelled
    },
  }
}

export function withTimeout(promise, ms = 8000, fallback = null) {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        resolve({ ok: false, timedOut: true, value: fallback })
      }
    }, Math.max(1, ms))
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ ok: value != null, timedOut: false, value: value ?? fallback })
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ ok: false, timedOut: false, value: fallback })
      }
    )
  })
}

export function createTaskTracker(total, initialLabel = 'Loading…') {
  const safeTotal = Math.max(1, Math.floor(total) || 1)
  let done = 0
  let label = initialLabel
  let failed = []
  return {
    getSnapshot() {
      return {
        done,
        total: safeTotal,
        label,
        failed: [...failed],
        determinate: true,
      }
    },
    setLabel(nextLabel) {
      label = String(nextLabel || '')
      return this.getSnapshot()
    },
    complete(nextLabel = null, errLabel = null) {
      done = Math.min(safeTotal, done + 1)
      if (nextLabel != null) label = String(nextLabel)
      if (errLabel) failed.push(errLabel)
      return this.getSnapshot()
    },
  }
}

/**
 * Deduplicates in-flight promises by key and resolves failures safely to fallback
 * instead of rejecting unhandled. Failed entries can optionally be evicted for retry.
 */
export function createAsyncCache(fallback = null) {
  const cache = new Map()
  return {
    load(key, fetcher) {
      if (cache.has(key)) return cache.get(key)
      const p = Promise.resolve()
        .then(() => fetcher(key))
        .then(
          (val) => {
            if (val == null) cache.delete(key)
            return val ?? fallback
          },
          () => {
            cache.delete(key)
            return fallback
          }
        )
      cache.set(key, p)
      return p
    },
    has(key) {
      return cache.has(key)
    },
    clear() {
      cache.clear()
    },
  }
}
