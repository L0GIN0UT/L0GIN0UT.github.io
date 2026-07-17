import { RawModelViewer } from './RawModelViewer'

export function CyberBrainCanvas({ className }: { className?: string }) {
  return <RawModelViewer url="/models/brain.glb" className={className} />
}
