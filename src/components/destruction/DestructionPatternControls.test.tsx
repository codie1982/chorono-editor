import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { DestructionPanel } from './DestructionPanel'
import { useDestructionPreview, type DestructionPreviewController } from './useDestructionPreview'

const noAction = () => {}

/** Mount real draft ownership and controls without starting a worker. */
function mountDestruction() {
  const layer = newRectLayer()
  const scene = {
    ...emptyScene(),
    layers: [layer],
    assets: [
      { id: 'published-mask', name: 'Published mask', type: 'image' as const, url: 'data:image/png;base64,iVBORw0KGgo=', width: 60, height: 40 },
      { id: 'oversize-mask', name: 'Oversized mask', type: 'image' as const, url: 'data:image/png;base64,iVBORw0KGgo=', width: 2048, height: 1024 },
      { id: 'not-an-image', name: 'Clip', type: 'video' as const, url: 'data:video/mp4;base64,AAAA' },
    ],
    editorGuides: { version: 1 as const, guides: [],
      helpers: [{ id: 'existing-point', kind: 'point' as const, points: [{ x: 40, y: 20 }] }] },
  }
  let controller!: DestructionPreviewController
  let view!: ReactTestRenderer
  function Host() {
    const editor = useEditorState(scene)
    controller = useDestructionPreview(editor, editor.scene, layer.id, 0, true)
    return <DestructionPanel controller={controller} splineGuideDrawing={false}
      onAddGuidePoint={noAction} onAddGlassCenter={noAction} onDrawSplineGuide={noAction}
      onFinishSplineGuide={noAction} onCancelSplineGuide={noAction} />
  }
  act(() => { view = create(<Host />) })
  return {
    controller: () => controller,
    select: (label: string, value: string) => act(() => {
      view.root.findAllByType('select').find(item => item.props['aria-label'] === label)!.props.onChange({ target: { value } })
    }),
    controls: () => [...view.root.findAllByType('input'), ...view.root.findAllByType('select')]
      .map(item => item.props['aria-label']),
    options: (label: string) => view.root.findAllByType('select').find(item => item.props['aria-label'] === label)!
      .findAllByType('option').map(item => item.props.value),
    previewEnabled: () => !view.root.findAllByType('button').find(item => item.children.includes('Preview'))!.props.disabled,
    dispose: () => act(() => view.unmount()),
  }
}

it('retains Voronoi and each contextual profile draft while sending only active settings', () => {
  const panel = mountDestruction()
  try {
    const state = panel.controller
    expect(state().settings.pattern).toBeUndefined()
    expect(panel.controls()).toEqual(expect.arrayContaining(['Fragment size distribution', 'Seed', 'Fragment count', 'Fracture spline guide']))
    act(() => {
      state().update({ fragmentCount: 15, seed: 29, sizingMode: 'variable' })
      state().addGuide('existing-point')
    })
    const pendingPoint = state().canPlaceGuidePoint
    expect(pendingPoint()).toBe(true)

    panel.select('Fracture pattern', 'grid')
    expect(state().settings.pattern).toEqual({ schemaVersion: 1, kind: 'grid', columns: 4, rows: 2, angleDeg: 0 })
    expect(state().settings.distribution).toBeUndefined()
    expect(state().viewportGuides).toEqual([])
    expect(pendingPoint()).toBe(false)
    expect(panel.controls()).toEqual(expect.arrayContaining(['Pattern columns', 'Pattern rows', 'Pattern angle']))
    for (const label of ['Seed', 'Fragment count', 'Fragment size distribution', 'Bind existing Point', 'Fracture spline guide']) {
      expect(panel.controls()).not.toContain(label)
    }
    act(() => state().updatePattern({ schemaVersion: 1, kind: 'grid', columns: 5, rows: 2, angleDeg: 20 }))

    panel.select('Fracture pattern', 'brick')
    expect(state().settings.pattern).toMatchObject({ kind: 'brick', columns: 4, rows: 2, angleDeg: 0 })
    panel.select('Fracture pattern', 'angled')
    expect(state().settings.pattern).toMatchObject({ kind: 'angled', bands: 6, angleDeg: 45 })
    expect(panel.controls()).toContain('Pattern bands')
    expect(panel.controls()).not.toContain('Pattern columns')

    panel.select('Fracture pattern', 'wood')
    expect(state().settings.pattern).toMatchObject({ kind: 'wood', count: 12, angleDeg: 0, stretch: 4 })
    expect(panel.controls()).toEqual(expect.arrayContaining(['Pattern count', 'Pattern stretch', 'Seed']))
    act(() => state().setWoodSeed(41))
    panel.select('Fracture pattern', 'grid')
    expect(state().settings.pattern).toMatchObject({ kind: 'grid', columns: 5, rows: 2, angleDeg: 20 })
    panel.select('Fracture pattern', 'wood')
    expect(state().settings.seed).toBe(41)

    panel.select('Fracture pattern', 'voronoi')
    expect(state().settings).toMatchObject({ seed: 29, fragmentCount: 15, distribution: { kind: 'variable' } })
    expect(state().settings.pattern).toBeUndefined()
    expect(state().viewportGuides[0].helperId).toBe('existing-point')
  } finally { panel.dispose() }
})

it('offers only registered images for Mask Map and restores mask placement when returning to it', () => {
  const panel = mountDestruction()
  try {
    const state = panel.controller
    panel.select('Fracture pattern', 'maskMap')
    expect(panel.options('Mask image')).toEqual(['', 'published-mask', 'oversize-mask'])
    expect(panel.controls()).toEqual(expect.arrayContaining(['Mask threshold', 'Mask gap', 'Mask offset X', 'Mask offset Y',
      'Mask scale X', 'Mask scale Y', 'Mask rotation', 'Flip mask X', 'Flip mask Y']))
    expect(panel.controls()).not.toContain('Fragment size distribution')
    expect(panel.previewEnabled()).toBe(false)
    panel.select('Mask image', 'oversize-mask')
    expect(panel.previewEnabled()).toBe(false)
    panel.select('Mask image', 'published-mask')
    expect(panel.previewEnabled()).toBe(true)
    const transform = { ...state().settings.maskMap!.transform, flipX: true, offsetX: 12 }
    act(() => state().updateMaskMap({ transform, threshold: 0.7, gapTolerancePx: 5 }))
    panel.select('Fracture pattern', 'grid')
    expect(state().settings.maskMap).toBeUndefined()
    expect(panel.controls()).not.toContain('Mask image')
    panel.select('Fracture pattern', 'maskMap')
    expect(state().settings.maskMap).toMatchObject({ assetId: 'published-mask', threshold: 0.7, gapTolerancePx: 5,
      transform: { offsetX: 12, flipX: true } })
  } finally { panel.dispose() }
})

it('binds Glass to the selected Point and invalidates its pending placement outside Glass', () => {
  const panel = mountDestruction()
  try {
    const state = panel.controller
    panel.select('Fracture pattern', 'glass')
    expect(state().settings.pattern).toEqual({ schemaVersion: 1, kind: 'glass', spokes: 8, angleDeg: 0 })
    expect(panel.controls()).toEqual(expect.arrayContaining(['Pattern spokes', 'Pattern angle', 'Glass center']))
    expect(panel.controls()).not.toContain('Seed')
    panel.select('Glass center', 'existing-point')
    expect(state().settings.pattern).toMatchObject({ center: { helperId: 'existing-point' } })
    const canPlace = state().canPlaceGlassCenter
    const bind = state().bindGlassCenter
    expect(canPlace()).toBe(true)
    panel.select('Fracture pattern', 'grid')
    expect(canPlace()).toBe(false)
    act(() => bind(''))
    panel.select('Fracture pattern', 'glass')
    expect(state().settings.pattern).toMatchObject({ center: { helperId: 'existing-point' } })
    panel.select('Glass center', '')
    expect(state().settings.pattern).toMatchObject({ center: undefined })
  } finally { panel.dispose() }
})
