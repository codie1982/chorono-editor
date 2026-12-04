import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-physics.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-physics'),
  name: 'destruction-physics',
  title: 'Chorono applied Destruction physics acceptance',
  rigidPreview: true,
  fracturePreview: true,
}))
