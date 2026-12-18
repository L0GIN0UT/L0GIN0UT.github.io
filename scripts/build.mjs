import { cpSync, rmSync } from 'node:fs'

const three = 'node_modules/three'
const vendor = 'dist/vendor/three'

rmSync('dist', { recursive: true, force: true })
cpSync('site', 'dist', { recursive: true })
cpSync(`${three}/build/three.module.min.js`, `${vendor}/three.module.min.js`)
cpSync(`${three}/build/three.core.min.js`, `${vendor}/three.core.min.js`)
cpSync(`${three}/examples/jsm/geometries/RoundedBoxGeometry.js`, `${vendor}/addons/geometries/RoundedBoxGeometry.js`)
cpSync(`${three}/LICENSE`, `${vendor}/LICENSE`)
