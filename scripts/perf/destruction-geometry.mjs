import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-geometry.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-geometry'),
  name: 'destruction-geometry',
  title: 'Chorono Destruction geometry acceptance',
  fracturePreview: true,
  rigidPreview: true,
}))
