import { useGLTF } from '@react-three/drei'
import { Cache } from 'three'

// three.js loaders don't cache by URL unless this is on — enabling it lets
// GLTFLoader/RGBELoader reuse already-fetched bytes across the three
// independent <Canvas> instances (e.g. Stage's shared "city" environment
// preset) instead of re-requesting the same resource per card.
Cache.enabled = true

export const MODEL_URLS = ['/models/brain.glb', '/models/hand.glb', '/models/shield.glb'] as const

// Kicks off the GLTF fetch+parse immediately, ahead of any card actually
// scrolling into view, so by the time LazyCanvas mounts one, useGLTF()
// resolves instantly from drei's cache instead of blocking on Suspense.
export function preloadModels() {
  for (const url of MODEL_URLS) useGLTF.preload(url)
}
