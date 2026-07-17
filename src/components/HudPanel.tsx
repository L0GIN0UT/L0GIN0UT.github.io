import type { ReactNode } from 'react'

export function HudPanel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative border border-[var(--color-border)] bg-[var(--color-bg-raised)]/70 ${className}`}>
      <span className="absolute -left-px -top-px h-3 w-3 border-l border-t border-[var(--color-accent)]" aria-hidden="true" />
      <span className="absolute -right-px -top-px h-3 w-3 border-r border-t border-[var(--color-accent)]" aria-hidden="true" />
      <span className="absolute -left-px -bottom-px h-3 w-3 border-l border-b border-[var(--color-accent)]" aria-hidden="true" />
      <span className="absolute -right-px -bottom-px h-3 w-3 border-r border-b border-[var(--color-accent)]" aria-hidden="true" />
      {children}
    </div>
  )
}
