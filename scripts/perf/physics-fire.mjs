import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/gas/browser-physics-fire.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-physics-fire'),
  name: 'physics-fire',
  title: 'Chorono Fire playback acceptance',
  gasPreview: true,
}))
