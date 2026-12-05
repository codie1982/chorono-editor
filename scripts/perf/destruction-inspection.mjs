import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-inspection.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-inspection'),
  name: 'destruction-inspection',
  title: 'Chorono Destruction inspection acceptance',
  fracturePreview: true,
}))
