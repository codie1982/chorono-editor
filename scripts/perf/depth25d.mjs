import { prepareFullEditorCheck } from './native-check.mjs'
import path from 'node:path'
const output = path.resolve(process.argv[2] ?? '/tmp/chorono-depth25d-qa')
console.log(await prepareFullEditorCheck({ entry: 'src/components/canvas/render/__tests__/browser-depth25d.tsx', output, name: 'depth25d', title: '2.5D viewport acceptance' }))
