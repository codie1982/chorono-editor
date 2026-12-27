/** Build registered spot and rectangle controls from C13 NightClean.
 * Read only the frozen input, relink immutable assets, preserve the camera.
 * Both distance and aperture dimensions are in metres. */
import { mkdirSync, linkSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { jsonHash, jcs } from '../../../../chorono-render/contracts/index.ts'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import * as THREE from 'three'
const [src, destination] = process.argv.slice(2).map((v) => resolve(v))
mkdirSync(destination)
const read = (f) => JSON.parse(readFileSync(f))
for (const name of ['Spot', 'Area', 'SpotOff', 'AreaOff']) {
  const dir = destination + '/' + name
  mkdirSync(dir + '/assets', { recursive: true })
  for (const f of readdirSync(src + '/assets')) linkSync(src + '/assets/' + f, dir + '/assets/' + f)
  const req = read(src + '/request.json'),
    s = read(src + '/scene.json'),
    j = read(src + '/job.json')
  assert.equal(j.sceneHash, await jsonHash(s))
  const light = s.lights.find((x) => x.kind === 'point')
  const spot = name.startsWith('Spot')
  Object.assign(light, { kind: spot ? 'spot' : 'rectangle', castShadow: !name.endsWith('Off') })
  if (spot) Object.assign(light, { innerAngleDegrees: 27, outerAngleDegrees: 49 })
  else Object.assign(light, { width: 0.097, height: 0.067, intensity: light.intensity * Math.PI })
  // Orient the emitting -Z towards the face.
  const node = s.nodes.find((n) => n.id === light.nodeId)
  assert.ok(light && node)
  const p = new THREE.Vector3().fromArray(node.worldMatrix, 12)
  node.worldMatrix = new THREE.Matrix4()
    .lookAt(p, new THREE.Vector3(-0.56, 1.055, -0.421), new THREE.Vector3(0, 1, 0))
    .setPosition(p)
    .toArray()
  for (const cfg of [req.settings, j]) Object.assign(cfg, { width: 480, height: 270 })
  if (!spot) j.quality.lightSamples = 8
  j.sceneHash = await jsonHash(s)
  writeFileSync(dir + '/scene.json', jcs(s))
  writeFileSync(dir + '/job.json', jcs(j))
  writeFileSync(dir + '/request.json', JSON.stringify({ ...req, packageRoot: dir, output: dir + '/gpu' }))
}
