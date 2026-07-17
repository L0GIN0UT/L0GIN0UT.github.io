// One-off (rerunnable) tool: decimates the raw Meshy GLBs in meshy-source/
// down to a lighter triangle count and writes the result to public/models/.
// These models are shown fully shaded (via <Stage>), not as a wireframe, so
// — unlike the earlier wireframe-extraction script — we keep normals/shading
// intact and only reduce polycount, aiming for a size that's reasonable to
// ship to mobile.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { weld, simplify, prune, dedup } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)

await MeshoptSimplifier.ready

const srcDir = path.resolve(__dirname, '../meshy-source')
const outDir = path.resolve(__dirname, '../public/models')
fs.mkdirSync(outDir, { recursive: true })

async function decimate(name, ratio) {
  const inPath = path.join(srcDir, `${name}.glb`)
  const outPath = path.join(outDir, `${name}.glb`)
  const beforeBytes = fs.statSync(inPath).size

  const doc = await io.read(inPath)
  await doc.transform(
    weld({ tolerance: 0.0001 }),
    simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01, lockBorder: true }),
    prune(),
    dedup(),
  )
  const bytes = await io.writeBinary(doc)
  fs.writeFileSync(outPath, bytes)

  const afterBytes = bytes.byteLength
  console.log(
    `${name}: ${(beforeBytes / 1024 / 1024).toFixed(1)}MB -> ${(afterBytes / 1024 / 1024).toFixed(1)}MB ` +
      `(ratio ${ratio}, ${((1 - afterBytes / beforeBytes) * 100).toFixed(0)}% smaller)`,
  )
}

await decimate('brain', 0.08)
await decimate('hand', 0.12)
await decimate('shield', 0.25)
