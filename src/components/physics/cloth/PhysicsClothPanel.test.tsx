import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '@/lib/defaults'
import { makeAddPhysicsClothCmd } from '@/lib/editor/physics/clothCommands'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { compilePhysicsClothBake, preparePhysicsClothBake } from '@/lib/simulation/cloth/PhysicsClothBake'
import type { ChronoScene } from '@/lib/types'
import { PhysicsMeshDeformationPreview } from '../PhysicsMeshDeformationPreview'
import { PhysicsClothPanel } from './PhysicsClothPanel'

/** Use an existing genuine Mesh2D, ordinary root anchor and explicit world. */
function fixture() {
  const mesh = { ...newStructuredGridMesh2DLayer(), id: 'mesh' }
  const anchor = { ...newRectLayer(), id: 'anchor', name: 'Anchor' }
  const nested = { ...newRectLayer(), id: 'nested', parentId: anchor.id }
  const base: ChronoScene = { ...emptyScene(), layers: [mesh, anchor, nested], timelines: [{ ...newTimeline(), id: 'main', durationMs: 200 }],
    physics: { schemaVersion: 1, rigidBakes: [], world: {
      schemaVersion: 1, id: 'world', bodies: [], settings: {
        timelineId: 'main', startTimeMs: 0, durationMs: 200, stepHz: 120, sampleFps: 30,
        pixelsPerMeter: 100, gravityX: 0, gravityY: 9.81,
      },
    } } }
  return { base, registered: makeAddPhysicsClothCmd(mesh.id, 'cloth').execute(base), mesh }
}

it('registers only the chosen Mesh2D and exposes preset and independent anchor commands', () => {
  const { base, registered, mesh } = fixture()
  const onAddCloth = vi.fn(), onSetPins = vi.fn(), onUpdateCloth = vi.fn(), onOpenMeshEdit = vi.fn()
  const controller = { targetId: undefined, snapshot: undefined, getSnapshot: () => undefined, start: vi.fn(), cancel: vi.fn(),
    discard: vi.fn(), apply: vi.fn(async () => {}), clear: vi.fn() }
  const body = (scene: ChronoScene, selectedLayerId: string) => <PhysicsClothPanel scene={scene} selectedLayerId={selectedLayerId}
    disabled={false} controller={controller} onCreateWorld={vi.fn()} onAddCloth={onAddCloth} onUpdateCloth={onUpdateCloth}
    onRemoveCloth={vi.fn()} onSetPins={onSetPins} onOpenMeshEdit={onOpenMeshEdit} />
  let view!: ReactTestRenderer
  act(() => { view = create(body(base, 'anchor')) })
  try {
    const button = (label: string) => view.root.findAllByType('button').find(item => item.children.includes(label))!
    const select = (label: string) => view.root.findAllByType('select').find(item => item.props['aria-label'] === label)!
    expect(button('Add Selected Mesh').props.disabled).toBe(true)
    act(() => view.update(body(base, mesh.id)))
    act(() => button('Add Selected Mesh').props.onClick())
    expect(onAddCloth).toHaveBeenCalledExactlyOnceWith(mesh.id)

    act(() => view.update(body(registered, mesh.id)))
    expect(button('Add Selected Mesh').props.disabled).toBe(true)
    expect(view.root.findByProps({ 'data-cloth-pin-count': 2 }).children.join('')).toBe('2 pinned vertices')
    act(() => select('Cloth pin preset').props.onChange({ target: { value: 'none' } }))
    expect(onSetPins).toHaveBeenCalledExactlyOnceWith('cloth', 'none')
    const pinTarget = select('Cloth pin target')
    expect(pinTarget.findAllByType('option').map(item => item.props.value)).toEqual(['', 'anchor'])
    act(() => pinTarget.props.onChange({ target: { value: 'anchor' } }))
    expect(onUpdateCloth).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloth', pinTargetLayerId: 'anchor' }))
    act(() => button('Open Mesh Edit').props.onClick())
    expect(onOpenMeshEdit).toHaveBeenCalledWith(mesh.id)
  } finally { act(() => view.unmount()) }
})

it('shows real deformed triangles and the original stable pin IDs in the shared preview', async () => {
  const { registered } = fixture()
  const layer = registered.layers[0]
  const recipe = compilePhysicsClothBake(registered, 'cloth')
  const preview = await preparePhysicsClothBake(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  try {
    const html = renderToStaticMarkup(<PhysicsMeshDeformationPreview family="Cloth" scene={registered} layer={layer} preview={preview} />)
    expect(html).toContain('aria-label="Cloth preview time"')
    expect(html).toContain('data-cloth-preview-outline=""')
    const triangles = html.match(/data-cloth-preview-triangles="" d="([^"]+)"/)?.[1]
    expect(triangles?.match(/M/g)).toHaveLength(layer.mesh2d!.geometry.topology.triangleIndices.length / 3)
    for (const id of layer.mesh2d!.pins!.vertexIds) expect(html).toContain(`data-cloth-preview-pin="${id}"`)
    expect(html).not.toContain('data-rope-preview-outline')
  } finally { preview.release() }
})
