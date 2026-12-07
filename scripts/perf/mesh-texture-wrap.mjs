import path from 'node:path'
import { prepareNativeCheck } from './native-check.mjs'

const output = path.resolve(process.argv[2] ?? '/tmp/chorono-mesh-texture-wrap')
const name = 'mesh-texture-wrap'
const result = await prepareNativeCheck({
  entry: 'src/lib/render/gpu/mesh2d/__tests__/browser-texture-repeat.ts',
  output, name, title: 'Mesh2D texture repeat acceptance', format: 'esm',
})
console.log(JSON.stringify({ output, html: path.join(output, name + '.html'), sources: result.sources.length }))
