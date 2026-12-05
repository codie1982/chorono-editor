import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

// Drive production point handles and workers in a disposable editor fixture.
console.log(JSON.stringify(await prepareFullEditorCheck({ entry: 'src/components/splineEdit/__tests__/browser-spline-corner-drag.tsx',
  output: path.resolve(process.argv[2] ?? 'artifacts/spline-corner-drag'), name: 'spline-corner-drag', title: 'Chorono spline corner drag acceptance' })))
