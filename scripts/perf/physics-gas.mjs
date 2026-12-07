import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/gas/browser-physics-gas.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-physics-gas'),
  name: 'physics-gas',
  title: 'Chorono Smoke physics acceptance',
  gasPreview: true,
}))
