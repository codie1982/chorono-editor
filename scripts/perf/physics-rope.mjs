import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/rope/browser-physics-rope.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-physics-rope'),
  name: 'physics-rope',
  title: 'Chorono Rope physics acceptance',
  ropePreview: true,
}))
