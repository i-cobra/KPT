import { useCallback, useRef } from 'react'

/** Batch rapid stream tokens to reduce React re-renders (major UI speedup). */
export function useThrottledStream(delayMs = 32) {
  const pendingRef = useRef<Map<string, string>>(new Map())
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = useCallback(
    (onFlush: (updates: Map<string, string>) => void) => {
      if (pendingRef.current.size === 0) return
      const batch = new Map(pendingRef.current)
      pendingRef.current.clear()
      onFlush(batch)
    },
    []
  )

  const push = useCallback(
    (messageId: string, delta: string, onFlush: (updates: Map<string, string>) => void) => {
      pendingRef.current.set(messageId, (pendingRef.current.get(messageId) ?? '') + delta)
      if (timerRef.current) return
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        flush(onFlush)
      }, delayMs)
    },
    [delayMs, flush]
  )

  const flushNow = useCallback(
    (onFlush: (updates: Map<string, string>) => void) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      flush(onFlush)
    },
    [flush]
  )

  return { push, flushNow }
}
