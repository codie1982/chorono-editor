import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/cloth/browser-physics-cloth.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-physics-cloth'),
  name: 'physics-cloth',
  title: 'Chorono Cloth physics acceptance',
  clothPreview: true,
}))
