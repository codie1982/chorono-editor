import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import ColorInput from '@/components/inputs/ColorInput'
import ScrubInput from '@/components/inputs/ScrubInput'
import { emptyScene, newTimeline } from '@/lib/defaults'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { makeAddPhysicsFluidCmd, makeApplyPhysicsFluidBakeCmd, makeUpdatePhysicsFluidCmd } from '@/lib/editor/physics/fluidCommands'
import { makeEditPhysicsWorldCmd } from '@/lib/editor/physics/worldCommands'
import { compilePhysicsFluidBake, createPhysicsFluidBakeAsset, isPhysicsFluidBakeCurrent, preparePhysicsFluidBake } from '@/lib/simulation/fluid/PhysicsFluidBake'
import type { ChronoScene, Layer } from '@/lib/types'
import { PhysicsFluidAppearance } from './PhysicsFluidAppearance'
import { PhysicsFluidPanel } from './PhysicsFluidPanel'
import { PhysicsFluidPreview } from './PhysicsFluidPreview'

const controller = { targetId: undefined, snapshot: undefined, getSnapshot: () => undefined, start: vi.fn(), cancel: vi.fn(),
  discard: vi.fn(), apply: vi.fn(async () => {}), clear: vi.fn() }

/** New composition, explicit world and one user-authored liquid. */
function fixture() {
  const source: ChronoScene = { ...emptyScene(), composition: { ...emptyScene().composition, width: 320, height: 220 },
    timelines: [{ ...newTimeline(), id: 'main', durationMs: 200 }] }
  const world = makeEditPhysicsWorldCmd({ kind: 'create', timelineId: 'main' }).execute(source)
  const registered = makeAddPhysicsFluidCmd('test-liquid').execute(world)
  const fluid = registered.physics!.world!.fluids![0]
  return { source, world, registered, fluid }
}

it('requires an explicit world and publishes a corrected multi-region draft together', () => {
  const { source, world, registered, fluid } = fixture()
  const editWorld = vi.fn(), add = vi.fn(), update = vi.fn(), updateLayer = vi.fn()
  const body = (scene: ChronoScene) => <PhysicsFluidPanel scene={scene} selectedLayerId={null} disabled={false}
    controller={controller} onEditWorld={editWorld} onAddFluid={add} onUpdateFluid={update} onRemoveFluid={vi.fn()} onUpdateLayer={updateLayer} />
  let view!: ReactTestRenderer
  act(() => { view = create(body(source)) })
  try {
    const button = (label: string) => view.root.findAllByType('button').find(item => item.children.includes(label))!
    const field = (label: string) => view.root.findAllByType(ScrubInput).find(item => item.props.fieldLabel === label)!
    act(() => button('Create Physics Scene').props.onClick())
    expect(editWorld).toHaveBeenCalledExactlyOnceWith({ kind: 'create' })
    act(() => view.update(body(world)))
    act(() => button('Add Liquid').props.onClick())
    expect(add).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^liquid_/))
    act(() => view.update(body(registered)))
    expect(button('Preview Liquid').props.disabled).toBe(false)
    act(() => view.root.findByType(ColorInput).props.onChange('#ff8800'))
    expect(updateLayer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: fluid.layerId, style: expect.objectContaining({ fill: expect.objectContaining({ type: 'solid', color: '#ff8800' }) }),
    }))
    expect(update).not.toHaveBeenCalled()
    const newX = fluid.boundsPx.x + 16
    act(() => field('Container X').props.onChange(newX))
    expect(update).not.toHaveBeenCalled()
    expect(view.root.findByProps({ role: 'alert' }).children.join('')).toContain('inside the Liquid container')
    expect(button('Preview Liquid').props.disabled).toBe(true)
    expect(button('Apply Liquid Bake').props.disabled).toBe(true)
    act(() => field('Emitter X').props.onChange(newX + 8))
    expect(update).toHaveBeenCalledExactlyOnceWith({
      ...fluid, boundsPx: { ...fluid.boundsPx, x: newX }, emitterPx: { ...fluid.emitterPx, x: newX + 8 },
    })
    expect(button('Preview Liquid').props.disabled).toBe(false)
    const drain = view.root.findAllByType('label').find(item => item.children.includes('Enable drain'))!
    const enabled = drain.findByType('input')
    act(() => enabled.props.onChange({ target: { checked: true } }))
    expect(update.mock.lastCall?.[0].drainPx).toEqual(expect.objectContaining({
      width: fluid.boundsPx.width / 3, height: fluid.boundsPx.height / 5,
    }))
  } finally { act(() => view.unmount()) }
})

it('projects real authored sample points and reports matching counts at the requested held frame', async () => {
  const { registered, fluid } = fixture()
  const oneParticle = { ...fluid, emitterPx: { ...fluid.emitterPx, initialCount: 1, rate: 0 },
    drainPx: { x: fluid.boundsPx.x, y: fluid.boundsPx.y + fluid.boundsPx.height - 8, width: 8, height: 8 } }
  const scene = makeUpdatePhysicsFluidCmd(oneParticle).execute(registered)
  const recipe = compilePhysicsFluidBake(scene, fluid.id)
  const preview = await preparePhysicsFluidBake(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  try {
    const html = renderToStaticMarkup(<PhysicsFluidPreview fluid={oneParticle} preview={preview}
      startTimeMs={recipe.world.startTimeMs} pixelsPerMeter={recipe.world.pixelsPerMeter} />)
    expect(html).toContain('aria-label="Liquid preview time"')
    expect(html).toContain('data-liquid-preview-time="0"')
    expect(html).toContain('data-active="1" data-emitted="1" data-drained="0"')
    const dot = html.match(/data-liquid-preview-particles="" d="M([^,]+),([^h]+)h/)
    expect(dot).toBeTruthy()
    const x = Number(dot?.[1]), y = Number(dot?.[2])
    expect(x).toBeGreaterThanOrEqual(fluid.emitterPx.x)
    expect(x).toBeLessThanOrEqual(fluid.emitterPx.x + fluid.emitterPx.width)
    expect(y).toBeGreaterThanOrEqual(fluid.emitterPx.y)
    expect(y).toBeLessThanOrEqual(fluid.emitterPx.y + fluid.emitterPx.height)
    for (const kind of ['container', 'emitter', 'drain']) expect(html).toContain(`data-liquid-bounds="${kind}"`)
  } finally { preview.release() }
})

it('edits the Metaball controls through layer history while the applied Liquid cache stays current', async () => {
  const { registered, fluid } = fixture()
  const recipe = compilePhysicsFluidBake(registered, fluid.id)
  const preview = await preparePhysicsFluidBake(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  const publication = createPhysicsFluidBakeAsset(preview, { assetId: 'metaball-cache', name: 'Tank' })
  try {
    let scene = makeApplyPhysicsFluidBakeCmd(recipe, publication.asset).execute(registered)
    const sourceLayer = () => scene.layers.find(layer => layer.id === fluid.layerId)!
    const playback = sourceLayer().fluidPlayback
    const fill = sourceLayer().style?.fill
    let lastCommand: ReturnType<typeof makeUpdateLayerCmd> | undefined
    let view!: ReactTestRenderer
    const onChange = (next: Layer) => {
      lastCommand = makeUpdateLayerCmd(next.id, next, sourceLayer())
      scene = lastCommand.execute(scene)
      view.update(body())
    }
    const body = () => <PhysicsFluidAppearance layer={sourceLayer()} spacingPx={fluid.spacingPx}
      disabled={false} onChange={onChange} />
    act(() => { view = create(body()) })
    try {
      const toggle = () => view.root.findAllByType('input').find(item => item.props.type === 'checkbox')!
      const field = (label: string) => view.root.findAllByType(ScrubInput).find(item => item.props.fieldLabel === label)
      const setSurface = (checked: boolean) => act(() => toggle().props.onChange({ target: { checked } }))
      expect(toggle().props.checked).toBe(false)
      expect(field('Surface radius')).toBeUndefined()
      setSurface(true)
      expect(toggle().props.checked).toBe(true)
      expect(field('Surface radius')?.props.value).toBe(fluid.spacingPx * 2)
      act(() => field('Surface radius')!.props.onChange(22))
      act(() => field('Iso threshold')!.props.onChange(.24))
      act(() => field('Viewport cell')!.props.onChange(4))
      act(() => field('Final cell')!.props.onChange(1.5))
      setSurface(false)
      expect(field('Surface radius')).toBeUndefined()
      setSurface(true)
      expect(sourceLayer().fluidSurface).toEqual({
        schemaVersion: 1, enabled: true, radiusPx: 22, threshold: .24, viewportCellPx: 4, finalCellPx: 1.5,
      })
      expect(sourceLayer().style?.fill).toBe(fill)
      expect(sourceLayer().fluidPlayback).toBe(playback)
      expect(scene.assets).toEqual([publication.asset])
      expect(isPhysicsFluidBakeCurrent(scene, recipe)).toBe(true)
      scene = lastCommand!.undo(scene)
      act(() => view.update(body()))
      expect(toggle().props.checked).toBe(false)
      expect(sourceLayer().fluidSurface?.radiusPx).toBe(22)
      expect(sourceLayer().fluidPlayback).toBe(playback)
    } finally { act(() => view.unmount()) }
  } finally {
    publication.release()
    preview.release()
  }
})
