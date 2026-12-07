import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import ColorInput from '@/components/inputs/ColorInput'
import ScrubInput from '@/components/inputs/ScrubInput'
import { emptyScene } from '@/lib/defaults'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { makeAddPhysicsGasCmd, makeApplyPhysicsGasBakeCmd, makeUpdatePhysicsGasCmd } from '@/lib/editor/physics/gasCommands'
import { compilePhysicsGasBake, createPhysicsGasBakeAsset, isPhysicsGasBakeCurrent, preparePhysicsGasBake } from '@/lib/simulation/gas/PhysicsGasBake'
import type { ChronoScene } from '@/lib/types'
import { PhysicsGasPanel } from './PhysicsGasPanel'
import { paintSmokeDiagnosticPixels, PhysicsGasPreview } from './PhysicsGasPreview'

const controller = { targetId: undefined, snapshot: undefined, getSnapshot: () => undefined, start: vi.fn(), cancel: vi.fn(),
  discard: vi.fn(), apply: vi.fn(async () => {}), clear: vi.fn() }

/** A 4×4 domain with a 1m² inlet and an independent linear injection expectation. */
function fixture() {
  const world: ChronoScene = { ...emptyScene(), timelines: [
    { id: 'main', durationMs: 400, tracks: [], loop: false, autoplay: false, layerIds: [] },
  ], physics: { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'room', bodies: [],
    settings: { timelineId: 'main', startTimeMs: 200, durationMs: 200, stepHz: 120, sampleFps: 30,
      pixelsPerMeter: 20, gravityX: 0, gravityY: 0 } } } }
  const added = makeAddPhysicsGasCmd('test-smoke').execute(world)
  const gas = { ...added.physics!.world!.gases![0], domainPx: { x: 10, y: 20, width: 80, height: 80 },
    emitterPx: { x: 30, y: 60, width: 20, height: 20 }, cellSizePx: 20, smokePerSecond: 2, heatPerSecond: 5,
    emitterVelocityX: 0, emitterVelocityY: 0, smokeDecay: 0, cooling: 0, thermalLift: 0, smokeWeight: 0,
    ambientK: 300, openTop: false }
  return { world, gas, registered: makeUpdatePhysicsGasCmd(gas).execute(added) }
}

it('keeps invalid gas bounds in the editor and commits the corrected domain and emitter as one edit', () => {
  const { world, registered, gas } = fixture()
  const edit = vi.fn(), add = vi.fn(), update = vi.fn()
  const body = (scene: ChronoScene) => <PhysicsGasPanel scene={scene} selectedLayerId={null} disabled={false}
    controller={controller} onEditWorld={edit} onAddGas={add} onUpdateGas={update}
    onRemoveGas={vi.fn()} onUpdateLayer={vi.fn()} />
  let view!: ReactTestRenderer
  act(() => { view = create(body({ ...world, physics: undefined })) })
  try {
    const button = (label: string) => view.root.findAllByType('button').find(item => item.children.includes(label))!
    const field = (label: string) => view.root.findAllByType(ScrubInput).find(item => item.props.fieldLabel === label)!
    act(() => button('Create Physics Scene').props.onClick())
    expect(edit).toHaveBeenCalledExactlyOnceWith({ kind: 'create' })
    act(() => view.update(body(world)))
    act(() => button('Add Smoke').props.onClick())
    expect(add).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^smoke_/))
    act(() => view.update(body(registered)))
    expect(button('Preview Smoke').props.disabled).toBe(false)
    act(() => field('Domain X').props.onChange(45))
    expect(button('Preview Smoke').props.disabled).toBe(true)
    expect(view.root.findByProps({ role: 'alert' }).children.join('')).toContain('inside a valid gas domain')
    expect(update).not.toHaveBeenCalled()
    act(() => field('Emitter X').props.onChange(50))
    expect(update).toHaveBeenCalledExactlyOnceWith({
      ...gas, domainPx: { ...gas.domainPx, x: 45 }, emitterPx: { ...gas.emitterPx, x: 50 },
    })
    expect(button('Preview Smoke').props.disabled).toBe(false)
  } finally { act(() => view.unmount()) }
})

it('scrubs real packed density and temperature and switches the raster channel', async () => {
  const { registered, gas } = fixture()
  const recipe = compilePhysicsGasBake(registered, gas.id)
  const preview = await preparePhysicsGasBake(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  try {
    let view!: ReactTestRenderer
    act(() => { view = create(<PhysicsGasPreview preview={preview} startTimeMs={recipe.world.startTimeMs} ambientK={gas.ambientK} />) })
    try {
      const grid = () => view.root.findByType('canvas')
      const time = () => view.root.findByProps({ 'aria-label': 'Smoke preview time' })
      const value = (dataName: string) => view.root.findAllByType('p').find(item => dataName in item.props)!.props[dataName]
      expect(grid().props.width).toBe(4)
      expect(grid().props.height).toBe(4)
      expect(view.root.findAllByType('option').map(item => item.props.value)).toEqual(['density', 'temperature'])
      expect(value('data-smoke-preview-density')).toBe(0)
      expect(value('data-smoke-preview-temperature')).toBe(300)
      act(() => time().props.onChange({ target: { value: '200' } }))
      expect(time().props['aria-valuetext']).toBe('400 ms')
      expect(value('data-smoke-preview-density')).toBeCloseTo(.4, 6)
      expect(value('data-smoke-preview-temperature')).toBeCloseTo(301, 3)
      const channels = view.root.findByType('select')
      act(() => channels.props.onChange({ target: { value: 'temperature' } }))
      expect(grid().props['data-smoke-preview-grid']).toBe('temperature')
    } finally { act(() => view.unmount()) }
  } finally { preview.release() }
})

it('uses a fixed diagnostic transfer for empty, ambient and heated cells', () => {
  const pixels = new Uint8ClampedArray(8)
  paintSmokeDiagnosticPixels(new Float32Array([0, 1]), 'density', 300, pixels)
  expect([pixels[3], pixels[7]]).toEqual([0, 161])
  paintSmokeDiagnosticPixels(new Float32Array([300, 425]), 'temperature', 300, pixels)
  expect([pixels[3], pixels[7]]).toEqual([0, 128])
})

it('keeps combustion optional while the accepted flame retains independent Undoable optics', async () => {
  const { registered, gas } = fixture()
  let scene = registered
  let appearanceEdit: ReturnType<typeof makeUpdateLayerCmd> | undefined
  let view!: ReactTestRenderer
  const body = () => <PhysicsGasPanel scene={scene} selectedLayerId={gas.layerId} disabled={false}
    controller={controller} onEditWorld={vi.fn()} onAddGas={vi.fn()} onRemoveGas={vi.fn()} onUpdateGas={next => {
      scene = makeUpdatePhysicsGasCmd(next).execute(scene)
      view.update(body())
    }} onUpdateLayer={next => {
      const previous = scene.layers.find(layer => layer.id === next.id)!
      appearanceEdit = makeUpdateLayerCmd(next.id, next, previous)
      scene = appearanceEdit.execute(scene)
      view.update(body())
    }} />
  act(() => { view = create(body()) })
  const checkbox = () => view.root.findAllByType('label').find(item => item.children.includes('Enable flame'))!.findByType('input')
  const field = (label: string) => view.root.findAllByType(ScrubInput).find(item => item.props.fieldLabel === label)
  const enable = (checked: boolean) => act(() => checkbox().props.onChange({ target: { checked } }))
  try {
    expect(checkbox().props.checked).toBe(false)
    expect(field('Ignition temperature')).toBeUndefined()
    enable(true)
    act(() => field('Ignition temperature')!.props.onChange(300))
    expect(scene.physics?.world?.gases?.[0].combustion?.ignitionK).toBe(300)
    enable(false)
    expect(compilePhysicsGasBake(scene, gas.id).solverVersion).toBe(1)
    expect(field('Flame gain')).toBeUndefined()
    enable(true)
    expect(field('Ignition temperature')?.props.value).toBe(300)
    const recipe = compilePhysicsGasBake(scene, gas.id)
    const preview = await preparePhysicsGasBake(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
    const publication = createPhysicsGasBakeAsset(preview, { assetId: 'fire', name: 'Flame' })
    try {
      scene = makeApplyPhysicsGasBakeCmd(recipe, publication.asset).execute(scene)
      act(() => view.update(body()))
      const accepted = scene.layers[0].gasPlayback
      const smokeFill = scene.layers[0].style?.fill
      act(() => field('Flame gain')!.props.onChange(2.5))
      const color = view.root.findAllByType(ColorInput).find(item => item.props.fieldLabel === 'Flame color')!
      act(() => color.props.onChange('#ee5500'))
      expect(scene.layers[0].gasLook?.flame).toEqual({ gain: 2.5, color: '#ee5500' })
      expect(scene.layers[0].style?.fill).toBe(smokeFill)
      expect(scene.layers[0].gasPlayback).toBe(accepted)
      expect(scene.assets).toEqual([publication.asset])
      expect(isPhysicsGasBakeCurrent(scene, recipe)).toBe(true)
      scene = appearanceEdit!.undo(scene)
      act(() => view.update(body()))
      expect(scene.layers[0].gasLook?.flame?.color).toBe('#fb923c')
      expect(scene.layers[0].gasPlayback).toBe(accepted)
      scene = appearanceEdit!.execute(scene)
      act(() => view.update(body()))
      expect(scene.layers[0].gasLook?.flame?.color).toBe('#ee5500')
      enable(false)
      expect(field('Flame gain')?.props.value).toBe(2.5)
      expect(scene.layers[0].gasPlayback).toBe(accepted)
    } finally {
      publication.release()
      preview.release()
    }
  } finally { act(() => view.unmount()) }
})

it('presents the optional real fuel and flame emission channels at the held v2 sample', async () => {
  const { registered, gas } = fixture()
  const combustion = { fuelPerSecond: .5, ignitionK: 300, burnRate: 4, heatReleaseK: 400, smokeYield: .25 }
  const scene = makeUpdatePhysicsGasCmd({ ...gas, smokePerSecond: 0, heatPerSecond: 0, combustion }).execute(registered)
  const recipe = compilePhysicsGasBake(scene, gas.id)
  const preview = await preparePhysicsGasBake(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  try {
    let view!: ReactTestRenderer
    act(() => { view = create(<PhysicsGasPreview preview={preview} startTimeMs={recipe.world.startTimeMs} ambientK={gas.ambientK} />) })
    try {
      const select = view.root.findByType('select')
      expect(select.findAllByType('option').map(item => item.props.value)).toEqual(['density', 'temperature', 'fuel', 'emission'])
      act(() => view.root.findByProps({ 'aria-label': 'Smoke preview time' }).props.onChange({ target: { value: '200' } }))
      act(() => select.props.onChange({ target: { value: 'emission' } }))
      expect(view.root.findByType('canvas').props['data-smoke-preview-grid']).toBe('emission')
      const dt = 1 / 120, retention = Math.exp(-4 * dt)
      const fuelAtFinalTick = .5 * dt * retention * (1 - retention ** 24) / (1 - retention)
      const burnedLastTick = fuelAtFinalTick * (1 / retention - 1)
      const value = (dataName: string) => view.root.findAllByType('p').find(item => dataName in item.props)!.props[dataName]
      expect(value('data-smoke-preview-fuel')).toBeCloseTo(fuelAtFinalTick, 6)
      expect(value('data-smoke-preview-emission')).toBeCloseTo(burnedLastTick / dt, 6)
    } finally { act(() => view.unmount()) }
  } finally { preview.release() }
})
