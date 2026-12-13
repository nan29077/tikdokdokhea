import { useCallback, useEffect, useRef, useState } from 'react'

// A long custom description or enlarged text can have its own scroll area.
function canScroll(target: EventTarget | null, direction: number) {
  const copy = target instanceof Element && target.closest('.slide .copy')
  if (!copy) return false
  return direction > 0
    ? copy.scrollHeight - copy.clientHeight - copy.scrollTop > 1
    : copy.scrollTop > 1
}

export function useSlidePaging() {
  const root = useRef<HTMLElement>(null)
  const [active, setActive] = useState(0)
  const go = useCallback((index: number) => {
    root.current?.children[index]?.scrollIntoView({ block: 'start' })
  }, [])

  useEffect(() => {
    const el = root.current!
    const stage = el.parentElement!
    const last = el.children.length - 1
    const current = () => Math.max(0, Math.min(last, Math.round(el.scrollTop / el.clientHeight)))
    const update = () => setActive(current())
    const blocked = () => document.querySelector('dialog[open], .stage .dropdown')
    const step = (delta: number) => go(current() + Math.sign(delta))

    // One trackpad flick emits many wheel events, including its momentum tail.
    let lastWheel = -Infinity
    let previousDelta = 0
    let distance = 0
    let turned = false
    function wheel(e: WheelEvent) {
      if (blocked() || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1)
      const gap = e.timeStamp - lastWheel
      const atRest = Math.abs(el.children[current()].getBoundingClientRect().top) < 2
      const newImpulse = Math.abs(delta) > Math.max(12, 2 * Math.abs(previousDelta))
      if ((atRest && (gap > 220 || newImpulse)) || delta * previousDelta < 0) {
        distance = 0
        turned = false
      }
      lastWheel = e.timeStamp
      previousDelta = delta
      if (canScroll(e.target, e.deltaY)) {
        turned = true
        return
      }
      e.preventDefault()
      if (turned) return
      distance += delta
      if (Math.abs(distance) >= 12) {
        turned = true
        step(distance)
      }
    }

    let start: Touch | undefined
    let innerTop = 0
    const copyTop = (e: TouchEvent) =>
      e.target instanceof Element ? (e.target.closest('.slide .copy')?.scrollTop ?? 0) : 0
    function begin(e: TouchEvent) {
      start = !blocked() && e.touches.length === 1 ? e.touches[0] : undefined
      innerTop = copyTop(e)
    }
    function cancel() {
      start = undefined
    }
    function end(e: TouchEvent) {
      const from = start
      cancel()
      if (!from || blocked() || e.touches.length || (window.visualViewport?.scale ?? 1) > 1) return
      const to = e.changedTouches[0]
      const dy = from.clientY - to.clientY
      if (Math.abs(dy) < 32 || Math.abs(dy) <= Math.abs(from.clientX - to.clientX)) return
      if (copyTop(e) !== innerTop || canScroll(e.target, dy)) return
      if (e.cancelable) e.preventDefault()
      step(dy)
    }
    function key(e: KeyboardEvent) {
      if (blocked() || e.altKey || e.ctrlKey || e.metaKey) return
      const delta: Record<string, number> = {
        ArrowDown: 1,
        ArrowUp: -1,
        PageDown: 1,
        PageUp: -1,
        Home: -last,
        End: last,
      }
      const change = delta[e.key]
      if (!change || canScroll(e.target, change)) return
      e.preventDefault()
      go(Math.min(last, Math.max(0, current() + change)))
    }
    const controller = new AbortController()
    const { signal } = controller
    el.addEventListener('scroll', update, { signal })
    stage.addEventListener('wheel', wheel, { signal, passive: false })
    stage.addEventListener('touchstart', begin, { signal, passive: true })
    stage.addEventListener('touchcancel', cancel, { signal })
    stage.addEventListener('touchend', end, { signal, passive: false })
    window.addEventListener('keydown', key, { signal })
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
    update()
    return () => controller.abort()
  }, [go])
  return { root, active, go }
}
