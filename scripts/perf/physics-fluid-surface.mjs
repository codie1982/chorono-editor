import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/fluid/browser-physics-fluid-surface.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-physics-fluid-surface'),
  name: 'physics-fluid-surface',
  title: 'Chorono Liquid Metaball acceptance',
  fluidPreview: true,
}))
