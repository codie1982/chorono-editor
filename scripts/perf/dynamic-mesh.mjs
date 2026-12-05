import path from 'node:path'
import { prepareNativeCheck } from './native-check.mjs'

const output = path.resolve(process.argv[2] ?? '/tmp/chorono-dynamic-mesh')
const name = 'dynamic-mesh'
const result = await prepareNativeCheck({
  entry: 'src/components/editorGeometry/__tests__/browser-dynamic-mesh.tsx',
  output, name, title: 'Dynamic Mesh contact map acceptance', format: 'esm',
})
console.log(JSON.stringify({ output, html: path.join(output, name + '.html'), sources: result.sources.length }))
