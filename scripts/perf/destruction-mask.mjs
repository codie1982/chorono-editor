import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-mask.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-mask'),
  name: 'destruction-mask',
  title: 'Chorono Destruction mask map acceptance',
  fracturePreview: true,
}))
