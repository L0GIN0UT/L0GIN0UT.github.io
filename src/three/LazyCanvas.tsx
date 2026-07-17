import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: (isNearViewport: boolean) => ReactNode
  className?: string
}

// Mounts the WebGL canvas lazily, the first time it nears the viewport —
// and never unmounts it again afterwards (an earlier version toggled
// mount/unmount on every scroll-away, which caused a worse bug: tearing
// down and recreating the WebGL context faster than browsers reliably
// clean up the old one, so the model would intermittently come back
// blank).
//
// Staying mounted forever has its own cost: React Three Fiber's default
// frameloop renders every canvas continuously at ~60fps for as long as
// it's mounted, whether it's on screen or not. With three of these alive
// at once that's real, ongoing main-thread/GPU work competing with
// smooth-scroll — felt as scroll jank on completely unrelated sections
// once you'd scrolled past all three at least once. isNearViewport (unlike
// hasAppeared, this one un-latches) lets the caller flip R3F's `frameloop`
// to "never" while a mounted-but-far-away canvas just sits idle, without
// tearing anything down.
export function LazyCanvas({ children, className, ...rest }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [hasAppeared, setHasAppeared] = useState(false)
  const [isNearViewport, setIsNearViewport] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsNearViewport(entry.isIntersecting)
        if (entry.isIntersecting) setHasAppeared(true)
      },
      // Small lead-in so rendering has resumed by the time the canvas is
      // actually visible (the model is already preloaded and Stage's fit
      // is near-instant, so there's nothing to "warm up"). Kept tight on
      // purpose: with three canvases in the Projects section back to
      // back, a wide margin here kept one or more of them rendering well
      // past their own section — bleeding scroll jank into whichever
      // section was actually on screen, above or below.
      { rootMargin: '100px 0px', threshold: 0.01 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className={className} {...rest}>
      {hasAppeared && children(isNearViewport)}
    </div>
  )
}
