import base from '../../vitest.config.ts'

// Loaded only by editor-sensitivity.mjs. No tracked source, fixture or production build is rewritten.
const probes = {
  preview: ['/components/timeline/CurveEditor.tsx', 'const ms = preview?.ms ?? kf.timeMs',
    'const ms = drag.preview?.kfId === kf.id ? drag.preview!.ms : kf.timeMs'],
  identity: ['/lib/timeline/legacyKeyframeIds.ts', "return typeof key.id !== 'string' || !key.id.trim()", 'return false'],
  history: ['/lib/editor/persistence/recovery/SessionCheckpointIO.ts', 'if (record.history) try', 'if (false) try'],
}
const [file, original, changed] = probes[process.env.EDITOR_QA_PROBE]
export default {
  ...base,
  plugins: [{
    name: 'isolated-editor-regression',
    enforce: 'pre',
    /** Replace a single known guard in the Vitest module graph only. */
    transform(source, id) {
      if (!id.endsWith(file)) return
      if (source.split(original).length !== 2) throw Error('Review the regression probe for ' + file)
      return source.replace(original, changed)
    },
  }],
}
