import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

console.log(JSON.stringify(await prepareFullEditorCheck({
  entry: 'src/components/splineEdit/__tests__/browser-spline-drawing.tsx',
  output: path.resolve(process.argv[2] ?? 'artifacts/spline-drawing'),
  name: 'spline-drawing', title: 'Chorono spline drawing acceptance',
})))
