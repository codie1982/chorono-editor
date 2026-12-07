import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-secondary.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-secondary'),
  name: 'destruction-secondary',
  title: 'Chorono Destruction secondary fracture acceptance',
  fracturePreview: true,
}))
