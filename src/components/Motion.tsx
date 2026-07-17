import type { ComponentType, ElementType, ReactNode } from 'react'
import { motion, type Variants } from 'motion/react'

const EASE = [0.16, 1, 0.3, 1] as const

const revealVariants: Variants = {
  hidden: { opacity: 0, y: 28 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.7, ease: EASE } },
}

interface RevealProps {
  children: ReactNode
  as?: ElementType
  className?: string
  delay?: number
}

export function Reveal({ children, as = 'div', className, delay = 0 }: RevealProps) {
  const Tag = (motion as unknown as Record<string, ComponentType<Record<string, unknown>>>)[as as string]
  return (
    <Tag
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: '-10% 0px -10% 0px' }}
      variants={revealVariants}
      transition={{ delay, duration: 0.7, ease: EASE }}
    >
      {children}
    </Tag>
  )
}

const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.08, delayChildren: 0.05 },
  },
}

interface StaggerProps {
  children: ReactNode
  className?: string
  as?: ElementType
}

export function StaggerGroup({ children, className, as = 'div' }: StaggerProps) {
  const Tag = (motion as unknown as Record<string, ComponentType<Record<string, unknown>>>)[as as string]
  return (
    <Tag
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: '-10% 0px -10% 0px' }}
      variants={staggerContainer}
    >
      {children}
    </Tag>
  )
}

export function StaggerItem({ children, className, as = 'div' }: StaggerProps) {
  const Tag = (motion as unknown as Record<string, ComponentType<Record<string, unknown>>>)[as as string]
  return (
    <Tag className={className} variants={revealVariants}>
      {children}
    </Tag>
  )
}
