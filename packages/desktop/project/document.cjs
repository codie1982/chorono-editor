/** Shared, side-effect free source recognition used before validation by the
 * editor, catalog and Hub. Never infer the owning mode from an individual layer.
 * A missing legacy version stays missing. Unknown headers fail closed. */
function describeDocument(value) {
  const bad = reason => { throw new Error('Cannot open Chorono document: ' + reason) }
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad('invalid source')
  const info = value.choronoSource
  if (info !== undefined && (info?.version !== 1 || !['image', '2d', '3d', 'project'].includes(info.kind)))
    bad('unsupported source version or document kind')
  const documents = [], seen = new Set()
  const add = (kind, id) => {
    if (typeof id !== 'string' || !id || seen.has(kind + '/' + id)) bad('invalid or duplicate document ID')
    seen.add(kind + '/' + id)
    documents.push({ kind, id })
  }
  let reason, kind
  if (value.format === 'chorono-image') {
    if (value.version !== 1 || value.composition || !Array.isArray(value.document?.frames) || !value.document.frames.length ||
        !Array.isArray(value.document.layers) || !Array.isArray(value.assets)) bad('invalid image package or version')
    add('image', value.document.id)
    reason = 'chorono-image'
    kind = 'image'
  } else if (value.kind === '3d' && value.model3d && !value.composition) {
    if (value.version !== 1 || typeof value.name !== 'string' || typeof value.model3d !== 'object') bad('invalid model source')
    add('3d', value.id)
    reason = 'model source'
    kind = '3d'
  } else {
    if (value.kind === '2d' && value.source) {
      if (value.version !== 1 || value.composition) bad('invalid scene wrapper')
      const nested = describeDocument(value.source)
      if (nested.kind !== '2d') bad('conflicting scene wrapper')
      add('2d', value.id)
      kind = '2d'
      reason = 'scene source'
    } else {
      // Match the scene reader's 1.x compatibility range without accepting malformed versions.
      if (typeof value.formatVersion !== 'string' || !/^1\.\d+(?:\.\d+)?$/.test(value.formatVersion) ||
          !value.composition || typeof value.composition !== 'object' || Array.isArray(value.composition) ||
          !Array.isArray(value.layers) || !Array.isArray(value.timelines) || !Array.isArray(value.assets))
        bad('unsupported scene version or incomplete composition')
      const workspace = value.editorSession?.workspace2D
      if (workspace && (!Array.isArray(workspace.scenes) || !workspace.scenes.some(s => s.id === workspace.activeId))) bad('invalid scene list')
      const models = value.projectModelScenes ?? []
      if (!Array.isArray(models)) bad('invalid 3D list')
      const legacyModel = !info && !value.layers.length && !workspace && models.length > 0 &&
        (value.mode === '3d-modeling' || value.mode === '3d' || !value.mode)
      if (!legacyModel && (!value.implicitCanvas || value.layers.length || workspace?.scenes.length > 1))
        for (const entry of workspace?.scenes ?? [{ id: 'main' }]) add('2d', entry.id)
      for (const model of models) {
        if (!model?.model3d || typeof model.name !== 'string') bad('invalid model')
        add('3d', model.id)
      }
      for (const asset of value.assets) if (asset?.editableImage) add('image', asset.id)
      if (!documents.length && !value.implicitCanvas) bad('missing documents')
      kind = value.editorSession || value.implicitCanvas || info?.kind === 'project' || models.length && !legacyModel
        ? 'project' : legacyModel ? '3d' : '2d'
      reason = legacyModel ? 'legacy model project' : kind === 'project' ? 'workspace' : 'composition'
    }
  }
  if (info && info.kind !== kind) bad('document kind conflicts with content')
  if (info && (!Array.isArray(info.documents) || info.documents.length !== documents.length ||
      info.documents.some((entry, i) => entry?.kind !== documents[i].kind || entry.id !== documents[i].id)))
    bad('document list conflicts with source')
  const start = info?.start
  const selected = documents.find(item => item.kind === start?.kind && item.id === start.id)
  return { kind, reason, documents, start: selected ?? (documents.length === 1 ? documents[0] : undefined) }
}

/** Describe the actual contents on every write, dropping stale navigation. */
function withSourceInfo(value, editorVersion, preferred) {
  const { choronoSource, ...source } = value
  const item = describeDocument(source)
  const kind = source.projectModelScenes?.length && source.composition && !source.implicitCanvas ? 'project' : item.kind
  const documents = kind === 'project' && item.kind === '3d'
    ? [{ kind: '2d', id: 'main' }, ...item.documents] : item.documents
  const desired = preferred ?? choronoSource?.start
  const start = documents.find(doc => doc.kind === desired?.kind && doc.id === desired.id) ??
    (documents.length === 1 ? documents[0] : undefined)
  return { ...source, choronoSource: { version: 1, kind, editorVersion, documents, ...(start && { start: { ...start } }) } }
}
module.exports = { describeDocument, withSourceInfo }
