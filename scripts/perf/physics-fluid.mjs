import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/fluid/browser-physics-fluid.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-physics-fluid'),
  name: 'physics-fluid',
  title: 'Chorono Liquid physics acceptance',
  fluidPreview: true,
}))
