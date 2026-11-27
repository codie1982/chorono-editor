import { describe, it, expect, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { pollEditor, callEditorTool } from '../broker'
import { fakeEditor } from './support/fakeEditor'
import { emptyScene, newAudioLayer, newImageLayer } from '../../defaults'
import { acquireSceneText, acquireTextDownload } from '../../export/text'

describe('live editor broker', () => {
  it('keeps empty history unchanged and clears redo after a new scene edit', async () => {
    const editor = fakeEditor()
    try {
      expect((await editor.call('undo')).revision).toBe(0)
      expect((await editor.call('redo')).revision).toBe(0)
      const created = await editor.call('create_object', { kind: 'rect' })
      const layerId = created.addedLayerIds[0]
      await editor.call('undo')
      const redone = await editor.call('redo')
      expect(redone.layers.map((layer: any) => layer.id)).toEqual([layerId])
      await editor.call('undo')
      const replacement = await editor.call('create_object', { kind: 'circle' })
      const noRedo = await editor.call('redo')
      expect(noRedo.revision).toBe(replacement.revision)
      expect(noRedo.layers).toEqual(replacement.layers)
    } finally { await editor.close() }
  })
  it('reuses a completed retry token and rejects changed arguments in the same session', async () => {
    const editor = fakeEditor()
    try {
      const args = { kind: 'rect', requestId: 'create-hero', expectedRevision: 0 }
      const first = await editor.call('create_object', args)
      expect(await editor.call('create_object', args)).toEqual(first)
      await expect(editor.call('create_object', { ...args, kind: 'circle' })).rejects.toThrow('different arguments')
      expect(editor.host.editor.getScene().layers).toHaveLength(1)
    } finally { await editor.close() }
  })

  it('routes preferred aliases and legacy calls through identical retry, revision and atomic command gates', async () => {
    const editor = fakeEditor()
    try {
      const created = await editor.call('create_layer', { kind: 'rect', patch: { name: 'Human clock at 09:05' }, requestId: 'canonical-create' })
      const repeated = await editor.call('create_layer', { kind: 'rect', patch: { name: 'Human clock at 09:05' }, requestId: 'canonical-create' })
      expect(repeated).toEqual(created)
      const id = created.addedLayerIds[0]
      await expect(editor.call('create_object', { kind: 'rect', patch: { name: 'Human clock at 09:05' }, requestId: 'canonical-create' })).rejects.toThrow('different arguments')
      await expect(editor.call('replace_layer_fields', { layerId: id, patch: { opacity: .2 }, expectedRevision: 0 })).rejects.toThrow('revision conflict')
      expect(await editor.call('get_layer', { layerId: id })).toEqual(await editor.call('describe_layer', { layerId: id }))
      const before = structuredClone(editor.host.editor.getScene())
      await editor.call('batch_actions', { actions: [
        { name: 'create_timeline', arguments: { id: 'intro', durationMs: 1000 } },
        { name: 'upsert_keyframes', arguments: { timelineId: 'intro', layerId: id, property: 'opacity', keyframes: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value: 1 }] } },
      ] })
      expect(editor.host.editor.getScene().layers[0].name).toBe('Human clock at 09:05')
      expect(editor.host.editor.getScene().timelines[0].tracks[0].keyframes).toHaveLength(2)
      expect(await editor.call('get_timeline', { timelineId: 'intro' })).toEqual(await editor.call('describe_timeline', { timelineId: 'intro' }))
      expect(await editor.call('evaluate_timeline_values', { timeMs: 500 })).toEqual(await editor.call('evaluate_at_time', { timeMs: 500 }))
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(before)
      await expect(editor.call('batch_actions', { actions: [
        { name: 'create_layer', arguments: { kind: 'circle' } },
        { name: 'replace_layer_fields', arguments: { layerId: 'missing', patch: { opacity: 0 } } },
      ] })).rejects.toThrow('not found')
      expect(editor.host.editor.getScene()).toEqual(before)
      await expect(editor.call('batch_actions', { actions: [
        { name: 'get_layer', arguments: { layerId: id } },
      ] })).rejects.toThrow('cannot be used in a native batch')
    } finally { await editor.close() }
  })
  it('edits timeline-owned audio through the native tools with one undo per clip operation', async () => {
    const editor = fakeEditor()
    try {
      await editor.call('create_timeline', { id: 'sound', durationMs: 1000 })
      await editor.call('update_timeline', { timelineId: 'sound', patch: { layerIds: [] } })
      const source = { id: 'sound_asset', name: 'voice.wav', type: 'audio' as const, url: 'data:audio/wav;base64,AA==', durationMs: 4000 }
      editor.host.editor.dispatchCommand({ label: 'Fixture source', execute: scene => ({ ...scene, assets: [source] }), undo: scene => scene })
      await editor.call('add_audio_clip', { assetId: source.id, timelineId: 'sound', layerId: 'voice', startMs: 500 })
      const scene = editor.host.editor.getScene()
      expect(scene.timelines[0].layerIds).toContain('voice')
      expect(scene.composition.durationMs).toBe(4500)
      await editor.call('set_audio_gain', { layerId: 'voice', gainDb: -6.020599913279624 })
      await editor.call('set_audio_fades', { layerId: 'voice', fadeInMs: 1000, fadeOutMs: 500 })
      await editor.call('trim_audio_clip', { layerId: 'voice', startMs: 1500, endMs: 4000 })
      const trimmed = structuredClone(editor.host.editor.getScene())
      expect(trimmed.layers[0]).toMatchObject({ startMs: 1500, endMs: 4000, audio: { startOffsetMs: 1000, volume: .5 } })
      await editor.call('split_audio_clip', { layerId: 'voice', timeMs: 2500, rightLayerId: 'voice_right' })
      expect(editor.host.editor.getScene().layers[1]).toMatchObject({ id: 'voice_right', startMs: 2500, audio: { startOffsetMs: 2000, assetId: source.id } })
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(trimmed)
      await editor.call('redo')
      expect(editor.host.editor.getScene().layers[1].id).toBe('voice_right')
      await editor.call('move_audio_clip', { layerId: 'voice_right', startMs: 0 })
      expect(editor.host.editor.getScene().layers[1]).toMatchObject({ startMs: 0, endMs: 1500, audio: { startOffsetMs: 2000 } })
      await expect(editor.call('patch_audio_clip', { layerId: 'voice', patch: { inventedProperty: true } })).rejects.toThrow(/Unknown audio/)
      await expect(editor.call('set_audio_gain', { layerId: 'voice', gainDb: 99 })).rejects.toThrow('Invalid arguments')
      await editor.call('set_audio_master', { gainDb: -6.020599913279624, muted: true })
      expect(editor.host.editor.getScene().composition).toMatchObject({ audioVolume: .5, audioMuted: true })
      await editor.call('set_keyframes', { timelineId: 'sound', layerId: 'voice', property: 'audio.volume', keyframes: [{ timeMs: 0, value: .2 }, { timeMs: 4000, value: .8 }] })
      await expect(editor.call('set_audio_gain', { layerId: 'voice', gainDb: 0 })).rejects.toThrow('supply timeMs')
      await editor.call('set_audio_gain', { layerId: 'voice', gainDb: 0, timeMs: 2000 })
      expect(editor.host.editor.getScene().timelines[0].tracks.find(track => track.target === 'layers.voice.audio.volume')?.keyframes.find(key => key.timeMs === 2000)?.value).toBe(1)
    } finally { await editor.close() }
  })
  it('applies scripts exactly once and preserves ids used by subsequent tools', async () => {
    const editor = fakeEditor()
    try {
      const first = await editor.call('run_script', { code: `scene.add('circle').set({name:'Hero'})`, requestId: 'once' })
      const again = await editor.call('run_script', { code: `scene.add('circle').set({name:'Hero'})`, requestId: 'once' })
      expect(again.revision).toBe(first.revision)
      expect(editor.host.editor.getScene().layers).toHaveLength(1)
      const id = first.layers[0].id
      await editor.call('batch_actions', { expectedRevision: first.revision, actions: [
        { name: 'create_timeline', arguments: { id: 'intro', durationMs: 2000 } },
        { name: 'set_keyframes', arguments: { timelineId: 'intro', layerId: id, property: 'opacity', keyframes: [{timeMs:0,value:0},{timeMs:2000,value:1}] } },
      ] })
      expect(editor.host.editor.getScene().timelines[0].tracks[0].target).toBe(`layers.${id}.opacity`)
      await editor.call('undo')
      expect(editor.host.editor.getScene().timelines).toHaveLength(0)
      expect(editor.host.editor.getScene().layers).toHaveLength(1)
    } finally { await editor.close() }
  })
  it('prepares a plan without edits and commits without replaying code', async () => {
    const editor = fakeEditor()
    try {
      const plan = await editor.call('run_script', { code: `scene.add('rect')`, dryRun: true })
      expect(editor.host.editor.getScene().layers).toHaveLength(0)
      const applied = await editor.call('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
      expect(applied.layers[0].id).toBe(plan.layers[0].id)
      await expect(editor.call('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })).rejects.toMatchObject({ code: 'SOURCE_REVISION_CONFLICT' })
    } finally { await editor.close() }
  })
  it('rejects stale revisions and rolls back failed batches', async () => {
    const editor = fakeEditor()
    try {
      await editor.call('create_object', { kind: 'rect' })
      await expect(editor.call('create_object', { kind: 'circle', expectedRevision: 0 })).rejects.toThrow('revision conflict')
      await expect(editor.call('batch_actions', { actions: [
        { name: 'create_object', arguments: {kind:'circle'} },
        { name: 'patch_object', arguments: {layerId:'missing',patch:{opacity:0}} },
      ] })).rejects.toThrow('not found')
      expect(editor.host.editor.getScene().layers).toHaveLength(1)
    } finally { await editor.close() }
  })
  it('rejects ambiguous sessions and invalid tokens', async () => {
    const a = fakeEditor(), b = fakeEditor()
    try {
      await expect(callEditorTool('get_scene', {})).rejects.toThrow('Multiple editors')
      await expect(pollEditor(a.paired.id, 'wrong')).rejects.toThrow('not authorized')
    } finally { await a.close(); await b.close() }
  })
  it('deletes animated objects without leaving orphan tracks and supports undo', async () => {
    const editor = fakeEditor()
    try {
      const created = await editor.call('run_script', {code:`const g=scene.add('group'),c=scene.add('circle');c.parent(g);c.key('opacity',0,0).key('opacity',1000,1);`})
      const groupId = created.layers.find((l: any)=>l.type==='group').id
      await editor.call('delete_layer',{layerId:groupId})
      expect(editor.host.editor.getScene().layers).toHaveLength(0)
      expect(editor.host.editor.getScene().timelines[0].tracks).toHaveLength(0)
      await editor.call('undo')
      expect(editor.host.editor.getScene().layers).toHaveLength(2)
      expect(editor.host.editor.getScene().timelines[0].tracks).toHaveLength(1)
    } finally {await editor.close()}
  })
  it('captures live runtime overrides instead of resetting a state machine', async () => {
    const editor = fakeEditor()
    try {
      await editor.call('run_script',{code:`scene.createTimeline({id:'intro'});const sm=scene.addStateMachine('test');sm.addState('intro','intro');`})
      editor.host.getLiveFrame = () => ({overrides:new Map([['layers.hero.opacity',0.7]]),paramValues:new Map([['energy',1]])})
      const result = await editor.call('evaluate_frame')
      expect(result.values['layers.hero.opacity']).toBe(0.7)
      await expect(editor.call('evaluate_frame',{timeMs:1000})).rejects.toThrow('specify timelineIds')
    } finally {await editor.close()}
  })
  it('exports a complete player scene while excluding physics ownership', async () => {
    const editor = fakeEditor()
    const root = await mkdtemp(path.join(os.tmpdir(), 'chorono-runtime-export-'))
    const imageUrl = URL.createObjectURL(new Blob([new Uint8Array([1, 2])], { type: 'image/png' }))
    vi.stubEnv('CHORONO_MCP_PROJECT_DIR', root)
    try {
      const source = emptyScene(), image = { ...newImageLayer('poster'), id: 'poster-layer', hidden: true, locked: true }
      const audio = newAudioLayer('sound')
      const fixture = {
        ...source,
        assets: [{ id: 'poster', name: 'Poster', type: 'image' as const, url: imageUrl },
          { id: 'sound', name: 'Sound', type: 'audio' as const, url: 'blob:unneeded-audio' }],
        layers: [image, audio],
        timelines: [{ id: 'main', durationMs: 1000, loop: false, autoplay: false, layerIds: [image.id], tracks: [{
          target: `layers.${image.id}.opacity`,
          keyframes: [{ id: 'visible', timeMs: 0, value: 1, easing: { type: 'linear' as const } }],
        }] }],
        parameterWires: [{
          id: 'wire', enabled: true, source: { propertyPath: 'strength', valueType: 'number' },
          target: { layerId: image.id, propertyPath: 'opacity', valueType: 'number' },
          expression: 'source', blendMode: 'override', createdAt: 1, updatedAt: 1,
        }] as NonNullable<typeof source.parameterWires>,
        initialState: { variant: 'hero' },
        physics: { schemaVersion: 1 as const, rigidBakes: [], fractureGenerations: [] },
      }
      editor.replaceDocument(fixture)

      const output = await editor.call('export_runtime', { name: 'runtime-parity' })
      const savedText = await readFile(output.path, 'utf8')
      const preview = await acquireSceneText(fixture, 'runtime-json')
      try { expect(preview.value.text).toBe(savedText) } finally { preview.release() }
      const download = await acquireTextDownload(fixture, 'runtime-json')
      try { expect(await download.value.blob.text()).toBe(savedText) } finally { download.release() }
      const packaged = JSON.parse(savedText)

      expect(packaged.runtime.assets).toEqual([{ id: 'poster', name: 'Poster', type: 'image', url: 'data:image/png;base64,AQI=', storage: { mode: 'embedded' } }])
      expect(packaged.dependencies).toEqual({ audio: 'separate', assets: [{ id: 'poster', type: 'image', storage: 'embedded' }] })
      expect(packaged.warnings).toContainEqual(expect.objectContaining({ code: 'AUDIO_SEPARATE_OUTPUT' }))
      expect(packaged.runtime.layers[0]).toMatchObject({ id: image.id, hidden: true })
      expect(packaged.runtime.layers[0]).not.toHaveProperty('locked')
      expect(packaged.runtime.parameterWires).toHaveLength(1)
      expect(packaged.runtime.initialState).toEqual({ variant: 'hero' })
      expect(packaged.runtime).not.toHaveProperty('physics')
    } finally {
      URL.revokeObjectURL(imageUrl)
      vi.unstubAllEnvs()
      await editor.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
