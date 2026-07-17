import {
  useRef,
  useEffect,
  useState,
  type ComponentType,
  type ElementType,
  type ReactNode,
  type ComponentPropsWithoutRef,
} from 'react'
import { motion, useMotionValue, useSpring } from 'motion/react'

interface MagneticOwnProps {
  children: ReactNode
  as?: ElementType
  strength?: number
  className?: string
}

type MagneticProps = MagneticOwnProps & Omit<ComponentPropsWithoutRef<'a'>, 'as' | 'className' | 'children'>

const spring = { stiffness: 200, damping: 16, mass: 0.4 }

export function Magnetic({ children, as = 'button', strength = 0.35, className, ...rest }: MagneticProps) {
  const ref = useRef<HTMLElement>(null)
  const [finePointer, setFinePointer] = useState(false)

  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const springX = useSpring(x, spring)
  const springY = useSpring(y, spring)

  useEffect(() => {
    setFinePointer(window.matchMedia('(hover: hover) and (pointer: fine)').matches)
  }, [])

  function handlePointerMove(e: React.PointerEvent) {
    if (!finePointer || !ref.current) return
    const rect = ref.current.getBoundingClientRect()
    const relX = e.clientX - (rect.left + rect.width / 2)
    const relY = e.clientY - (rect.top + rect.height / 2)
    x.set(relX * strength)
    y.set(relY * strength)
  }

  function handlePointerLeave() {
    x.set(0)
    y.set(0)
  }

  const MotionTag = (motion as unknown as Record<string, ComponentType<Record<string, unknown>>>)[as as string]

  return (
    <MotionTag
      ref={ref}
      className={className}
      style={{ x: springX, y: springY }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      {...rest}
    >
      {children}
    </MotionTag>
  )
}
