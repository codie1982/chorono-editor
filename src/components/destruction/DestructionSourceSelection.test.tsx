import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { prepareFractureGeometry, type FractureGeometrySettings } from '@/lib/fracture/FractureGeometryAuthoring'
import { DestructionPanel } from './DestructionPanel'
import { useDestructionPreview, type DestructionPreviewController } from './useDestructionPreview'

const noAction = () => {}

/** Real nested region manifests exercise exact fragment identities and loader-compatible groups. */
function nestedFixture() {
  const original = { ...newRectLayer(), id: 'wall', name: 'Wall', size: { width: 120, height: 80 },
    style: { fill: { type: 'solid' as const, color: '#285a84' } } }
  const other = { ...newRectLayer(), id: 'other', name: 'Other' }
  const firstSettings: FractureGeometrySettings = {
    sourceLayerId: original.id, seed: 0, fragmentCount: 2,
    pattern: { kind: 'grid', schemaVersion: 1, columns: 3, rows: 1, angleDeg: 0 },
  }
  const originalScene = { ...emptyScene(), layers: [original, other] }
  const first = prepareFractureGeometry(originalScene, firstSettings)
  const applied = makeApplyFractureGeometryCmd(first, firstSettings).execute(originalScene)
  const [parent, sibling, blocked] = first.generation.fragments
  const group = applied.layers.find(layer => layer.id === parent.id)!.parentId!
  const secondSettings: FractureGeometrySettings = {
    sourceLayerId: parent.id, seed: 0, fragmentCount: 2,
    pattern: { kind: 'angled', schemaVersion: 1, bands: 2, angleDeg: 0 },
  }
  const second = prepareFractureGeometry(applied, secondSettings)
  const nested = makeApplyFractureGeometryCmd(second, secondSettings).execute(applied)
  const children = second.generation.fragments.map(fragment => fragment.id)
  const subgroup = nested.layers.find(layer => layer.id === children[0])!.parentId!
  return {
    scene: { ...nested, layers: nested.layers.map(layer => layer.id === blocked.id ? { ...layer, locked: true } : layer) },
    other: other.id, sibling: sibling.id, group, subgroup, children,
  }
}

it('follows newly selected fragments over manual source picks and limits group sources to eligible descendants', () => {
  const fixture = nestedFixture()
  let controller!: DestructionPreviewController
  let editor!: EditorStateReturn
  let selectLayer!: (id: string | null) => void
  let view!: ReactTestRenderer
  function Host() {
    editor = useEditorState(fixture.scene)
    const [selected, setSelected] = useState<string | null>(fixture.other)
    selectLayer = id => act(() => setSelected(id))
    controller = useDestructionPreview(editor, editor.scene, selected, 0, true)
    return <DestructionPanel controller={controller} splineGuideDrawing={false}
      onAddGuidePoint={noAction} onAddGlassCenter={noAction} onDrawSplineGuide={noAction}
      onFinishSplineGuide={noAction} onCancelSplineGuide={noAction} />
  }
  act(() => { view = create(<Host />) })
  try {
    const sourceControl = () => view.root.findAllByType('select').find(item => item.props['aria-label'] === 'Destruction source')!
    const setSource = (value: string) => act(() => sourceControl().props.onChange({ target: { value } }))
    const lineage = () => view.root.findByProps({ 'data-destruction-source-lineage': '' }).children.join('')

    expect(controller.directFragmentIds).toEqual(new Set([fixture.sibling, ...fixture.children]))
    setSource(fixture.other)
    selectLayer(fixture.sibling)
    expect(sourceControl().props.value).toBe(fixture.sibling)
    expect(lineage()).toBe('Generation 1 · from Wall')
    setSource(fixture.other)
    expect(sourceControl().props.value).toBe(fixture.other)
    selectLayer(fixture.children[0])
    expect(sourceControl().props.value).toBe(fixture.children[0])
    expect(lineage()).toMatch(/^Generation 2 · from Wall · Fragment /)

    selectLayer(fixture.group)
    expect(sourceControl().props.value).toBe('')
    expect(new Set(sourceControl().findAllByType('option').map(item => item.props.value)))
      .toEqual(new Set(['', fixture.sibling, ...fixture.children]))
    setSource(fixture.sibling)
    expect(sourceControl().props.value).toBe(fixture.sibling)

    selectLayer(fixture.subgroup)
    expect(sourceControl().props.value).toBe('')
    expect(controller.sources.map(layer => layer.id)).toEqual(fixture.children)
    selectLayer(fixture.group)
    expect(sourceControl().props.value).toBe('')

    selectLayer(null)
    setSource(fixture.other)
    const settings: FractureGeometrySettings = { sourceLayerId: fixture.other, fragmentCount: 2, seed: 0,
      pattern: { kind: 'grid', schemaVersion: 1, columns: 2, rows: 1, angleDeg: 0 } }
    const preview = prepareFractureGeometry(editor.getScene(), settings)
    act(() => editor.dispatchCommand(makeApplyFractureGeometryCmd(preview, settings)))
    expect(sourceControl().props.value).toBe('')
    act(() => editor.undo())
    expect(sourceControl().props.value).toBe(fixture.other)
  } finally { act(() => view.unmount()) }
})
