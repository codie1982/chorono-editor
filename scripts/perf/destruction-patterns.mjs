import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(await prepareFullEditorCheck({
  entry: 'src/components/destruction/browser-destruction-patterns.tsx',
  output: path.resolve(process.argv[2] ?? '/tmp/chorono-destruction-patterns'),
  name: 'destruction-patterns',
  title: 'Chorono Destruction pattern acceptance',
  fracturePreview: true,
}))
