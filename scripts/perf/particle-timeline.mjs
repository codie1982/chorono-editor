import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

const output = path.resolve(process.argv[2] ?? '/tmp/chorono-particle-timeline')
console.log(await prepareFullEditorCheck({
  entry: 'src/lib/particles/__tests__/browser-particle-timeline.tsx',
  output, name: 'particle-timeline', title: 'Chorono Particle Timeline acceptance',
}))
