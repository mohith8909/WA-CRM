'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * A number that tweens from its previous value to the new one (400ms,
 * the app's easing curve) when the data changes, e.g. switching the
 * dashboard range. The first render shows the value as is, so the page
 * doesn't animate on load. Under "reduce motion" it switches instantly.
 */
export function CountUp({
  value,
  format,
  durationMs = 400,
}: {
  value: number
  format: (n: number) => string
  durationMs?: number
}) {
  const [shown, setShown] = useState(value)
  const shownRef = useRef(value)

  useEffect(() => {
    const from = shownRef.current
    if (from === value) return
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    const start = performance.now()
    // cubic-bezier(0.22, 1, 0.36, 1) is close to an ease-out quint.
    const ease = (t: number) => 1 - Math.pow(1 - t, 5)
    const step = (now: number) => {
      const t = reduce ? 1 : Math.min(1, (now - start) / durationMs)
      const next = from + (value - from) * ease(t)
      shownRef.current = t === 1 ? value : next
      setShown(shownRef.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, durationMs])

  return <>{format(shown)}</>
}
