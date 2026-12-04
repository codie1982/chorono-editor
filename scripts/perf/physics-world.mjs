import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

const output = path.resolve(process.argv[2] ?? '/tmp/chorono-physics-world')
console.log(await prepareFullEditorCheck({
  entry: 'src/components/physics/__tests__/browser-physics-world.tsx',
  output,
  name: 'physics-world',
  title: 'Chorono Physics Scene and native Bake acceptance',
  rigidPreview: true,
}))
