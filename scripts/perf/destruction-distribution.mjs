import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-distribution.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-distribution'),
  name: 'destruction-distribution',
  title: 'Chorono Destruction distribution acceptance',
  fracturePreview: true,
}))
