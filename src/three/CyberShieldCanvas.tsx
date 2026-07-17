import { RawModelViewer } from './RawModelViewer'

export function CyberShieldCanvas({ className }: { className?: string }) {
  return <RawModelViewer url="/models/shield.glb" className={className} />
}
