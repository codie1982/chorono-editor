import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

// Drive actual Set Key, canvas pose editing and native deletion in private QA.
console.log(JSON.stringify(await prepareFullEditorCheck({ entry: 'src/components/splineEdit/__tests__/browser-spline-point-animation.tsx',
  output: path.resolve(process.argv[2] ?? 'artifacts/spline-point-animation'), name: 'spline-point-animation', title: 'Chorono spline point animation acceptance' })))
