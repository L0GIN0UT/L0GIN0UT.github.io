import { Suspense, useCallback, useMemo, useRef, type ComponentType, type PointerEvent as ReactPointerEvent } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { useGLTF, Stage, type StageProps } from '@react-three/drei'
import { Box3, MathUtils, Vector3, type Group } from 'three'
import { LazyCanvas } from './LazyCanvas'

// Stage forwards unknown props straight through to its internal <Bounds>
// at runtime (incl. maxDuration), but its TS type only declares <group>
// props — this local cast just tells TypeScript about the one extra prop
// we rely on, instead of scattering `as any` at the call site.
const StageEl = Stage as ComponentType<StageProps & { maxDuration?: number }>

// Kept deliberately modest: a flat/asymmetric model (the shield especially)
// visibly narrows as it yaws — foreshortening from perspective, not a bug —
// and that narrowing reads as "zooming" once the swing gets much past this.
const MAX_TILT = Math.PI / 10
// Touch drags tend to cover more relative distance than a mouse hover ever
// does, so the touch max is cut further on top of that.
const MAX_TILT_TOUCH = Math.PI / 18
// Higher = snappier follow while dragging/hovering and quicker return to neutral.
const DAMPING = 6

function CenteredModel({ url, targetRotationRef }: { url: string; targetRotationRef: { current: number } }) {
  const { scene } = useGLTF(url)
  const groupRef = useRef<Group>(null)

  // Recenter on the model's own bounding box so it tilts around its
  // visual center, not whatever arbitrary pivot the source export used.
  const center = useMemo(() => {
    const box = new Box3().setFromObject(scene)
    return box.getCenter(new Vector3())
  }, [scene])

  useFrame((_, delta) => {
    if (!groupRef.current) return
    groupRef.current.rotation.y = MathUtils.damp(groupRef.current.rotation.y, targetRotationRef.current, DAMPING, delta)
  })

  return (
    <group ref={groupRef}>
      {/* dispose={null}: belt-and-suspenders — R3F already excludes
          <primitive> from its auto-dispose-on-unmount walk by default
          (its object may be "kept outside of React"), but this is the
          documented way to be explicit that this cached/shared scene
          must never be torn down under us. */}
      <primitive object={scene} dispose={null} position={[-center.x, -center.y, -center.z]} />
    </group>
  )
}

interface RawModelViewerProps {
  url: string
  className?: string
}

export function RawModelViewer({ url, className }: RawModelViewerProps) {
  const targetRotation = useRef(0)

  // Cursor/touch right of center rotates the model clockwise (and left of
  // center, counter-clockwise) — like nudging a coin balanced on edge.
  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = ((e.clientX - rect.left) / rect.width) * 2 - 1
    const maxTilt = e.pointerType === 'touch' ? MAX_TILT_TOUCH : MAX_TILT
    targetRotation.current = relX * maxTilt
  }, [])

  const handleReset = useCallback(() => {
    targetRotation.current = 0
  }, [])

  return (
    <LazyCanvas
      className={className}
      // touch-action: pan-y lets the browser keep handling vertical swipes
      // as normal page scroll, while freeing up horizontal touch movement
      // over this element for our own pointermove handling below — without
      // it, mobile browsers treat the whole gesture as an ambiguous scroll
      // attempt and our drag effect never gets a reliable stream of events.
      style={{ touchAction: 'pan-y' }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handleReset}
      onPointerCancel={handleReset}
    >
      {(isNearViewport) => (
        <Canvas
          camera={{ position: [0, 0, 3.2], fov: 42 }}
          dpr={[1, 1.75]}
          // Pause the render loop entirely while scrolled far away instead
          // of continuously rendering an off-screen canvas 60x/sec forever
          // — with three of these staying mounted for the rest of the
          // session (see LazyCanvas), that background cost was competing
          // with Lenis' smooth-scroll everywhere on the page, well beyond
          // this section.
          frameloop={isNearViewport ? 'always' : 'never'}
        >
          <Suspense fallback={null}>
            {/* maxDuration: Stage's auto-fit (Bounds) animates the camera
                from wherever it starts (our fixed [0,0,3.2] default above)
                to the correctly-fitted distance over ~1s by default, which
                reads as a visible "pops in, then snaps to size" flicker.
                Near-zero duration skips straight to the correct framing. */}
            <StageEl environment="city" intensity={0.6} adjustCamera={1.2} maxDuration={0.001}>
              <CenteredModel url={url} targetRotationRef={targetRotation} />
            </StageEl>
          </Suspense>
        </Canvas>
      )}
    </LazyCanvas>
  )
}
