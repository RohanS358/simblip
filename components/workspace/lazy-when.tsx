'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type ComponentType } from 'react'

/**
 * A panel kept out of the notebook's first-load bundle. Its code is fetched
 * when `useOpen()` first returns true, or once the browser is idle after
 * start-up, whichever comes first. From then on it stays mounted exactly as if
 * it had been imported eagerly, so closed-state effects and open/close
 * animations behave as before; they just no longer compete with the first
 * paint of the canvas.
 */
export function lazyWhen(load: () => Promise<ComponentType>, useOpen: () => boolean): ComponentType {
  const Lazy = dynamic(load, { ssr: false })
  return function LazyWhen() {
    const open = useOpen()
    const [idle, setIdle] = useState(false)
    const seen = useRef(false)
    useEffect(() => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
      if (w.requestIdleCallback) {
        const id = w.requestIdleCallback(() => setIdle(true), { timeout: 5000 })
        return () => window.cancelIdleCallback?.(id)
      }
      const t = setTimeout(() => setIdle(true), 2500)
      return () => clearTimeout(t)
    }, [])
    if (open || idle) seen.current = true
    return seen.current ? <Lazy /> : null
  }
}
