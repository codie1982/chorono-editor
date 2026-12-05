import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-spline.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-spline'),
  name: 'destruction-spline',
  title: 'Chorono Destruction Spline guide acceptance',
  fracturePreview: true,
}))
