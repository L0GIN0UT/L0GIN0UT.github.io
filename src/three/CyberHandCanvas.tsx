import { RawModelViewer } from './RawModelViewer'

export function CyberHandCanvas({ className }: { className?: string }) {
  return <RawModelViewer url="/models/hand.glb" className={className} />
}
