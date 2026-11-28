import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = path.resolve(process.argv[2] ?? path.join(root, 'build/uv-quality/benchmark.json'))

/** Runs in a fresh Node process per case. Use disconnected UDIM grids at
 * heterogeneous texture sizes and one equally dense single-tile mesh. */
function runCase(name) {
  const tiles = name === 'single-tile' ? [[0, 0, 64]] : [[0, 0, 32], [1, 0, 32], [0, 1, 32], [1, 1, 32]]
  const resolution = [4096, 4096]
  const packing = tiles.length === 1 ? undefined : {
    version: 1, rules: [], tiles: { 1001: resolution, 1002: [2048, 2048], 1011: [2048, 1024], 1012: [1024, 1024] },
  }
  const faces = [], points = {}
  let vertex = 0, corner = 0
  for (const [u, v, grid] of tiles) {
    const side = grid + 1, vertices = []
    for (let y = 0; y <= grid; y++) for (let x = 0; x <= grid; x++) {
      const index = vertex++
      vertices.push({ vertexId: `v${index}`, position: [u + x / grid, v + y / grid, 0] })
      points[`p${index}`] = [u + x / grid, v + y / grid]
    }
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
      const a = y * side + x, b = a + 1, c = b + side, d = c - 1
      for (const indices of [[a, b, c], [a, c, d]]) faces.push({ id: `f${faces.length}`, corners: indices.map(index => ({
        id: `c${corner++}`, ...vertices[index],
      })) })
    }
  }
  const topology = buildUvTopology(faces, { id: 'uv_quality', set: 0, name: 'UV0', points }, c => `p${c.vertexId.slice(1)}`)
  const input = { topology, faceIds: [], resolution, anisotropyLimit: 4, packing }
  const layout = Array.from(topology.faces.values()).flatMap(face => uvFaceTriangles(face))
  const quality = () => inspectUvQuality(input)
  const exhaustiveOverlap = () => {
    let pairs = 0
    const complete = visitUvOverlaps(layout, [], () => { pairs++ })
    return { pairs, complete }
  }
  const measure = operation => {
    for (let i = 0; i < 4; i++) operation()
    const measurements = []
    let result
    for (let i = 0; i < 13; i++) {
      global.gc()
      const start = performance.now()
      result = operation()
      measurements.push(performance.now() - start)
    }
    measurements.sort((a, b) => a - b)
    return { result, medianMs: measurements[6], p95Ms: measurements[12] }
  }
  const overlap = measure(exhaustiveOverlap)
  const report = measure(quality)
  const { totals, anisotropy, areaDistortion } = report.result
  const checksum = createHash('sha256').update(JSON.stringify({
    totals, anisotropy, areaDistortion, faces: report.result.faces, islands: report.result.islands,
    overlap: report.result.overlap.pairs,
  })).digest('hex')
  console.log(JSON.stringify({
    name, triangles: faces.length, tiles: tiles.length, islands: topology.islands.size,
    qualityMedianMs: report.medianMs, qualityP95Ms: report.p95Ms, overlapMedianMs: overlap.medianMs,
    overlapP95Ms: overlap.p95Ms, peakRssMiB: process.resourceUsage().maxRSS / 1024,
    totals, anisotropy, areaDistortion, overlapComplete: report.result.overlap.complete,
    exhaustiveOverlap: overlap.result, qualityChecksum: checksum,
  }))
}

const scratch = await mkdtemp(path.join(tmpdir(), 'chorono-uv-quality-'))
try {
  const outfile = path.join(scratch, 'measure.cjs')
  await build({
    stdin: { resolveDir: root, loader: 'js', contents: `
      import { createHash } from 'node:crypto'
      import { buildUvTopology } from './src/lib/model3d/uv/uvTopology'
      import { uvFaceTriangles } from './src/lib/model3d/uv/uvWinding'
      import { visitUvOverlaps } from './src/lib/model3d/uv/validateUvLayout'
      import { inspectUvQuality } from './src/lib/model3d/uv/quality/inspectUvQuality'
      (${runCase.toString()})(process.argv[2])
    ` },
    bundle: true, platform: 'node', format: 'cjs', outfile,
  })
  const cases = []
  for (const name of ['single-tile', 'multi-udim']) {
    const { stdout } = await promisify(execFile)(process.execPath, ['--expose-gc', outfile, name], { timeout: 60_000 })
    cases.push(JSON.parse(stdout))
  }
  await mkdir(path.dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify({ node: process.version, arch: process.arch, platform: process.platform, cases }, null, 2) + '\n')
  console.log(JSON.stringify({ output, cases }, null, 2))
} finally {
  await rm(scratch, { recursive: true, force: true })
}
