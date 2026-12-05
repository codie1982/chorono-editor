import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useLayoutEffect, useState } from 'react'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { rigidBakeFixture } from '@/lib/bake/__tests__/RigidBodyBakeFixture'
import { makeEditPhysicsWorldCmd } from '@/lib/editor/physics/worldCommands'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import type { ChronoScene } from '@/lib/types'
import PhysicsSimulationsPanel from '../PhysicsSimulationsPanel'
import { DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS } from '../PhysicsViewportOverlayState'
import { usePhysicsBakeController, type PhysicsBakeController } from '../usePhysicsBakeController'

let editor: EditorStateReturn | undefined
let previewOwner: PhysicsBakeController | undefined
const initial: ChronoScene = { ...rigidBakeFixture().scene, editorGuides: {
  version: 1, guides: [], helpers: [
    { id: 'ground-qa', kind: 'ground', points: [{ x: 50, y: 400 }, { x: 850, y: 440 }] },
    { id: 'gravity-qa', kind: 'gravity', points: [{ x: 400, y: 50 }, { x: 400, y: 100 }], physics: { magnitude: 9.81 } },
  ],
} }

/** The actual dock panel and command/history owner, with isolated artwork. */
function Subject() {
  const state = useEditorState(initial)
  const controller = usePhysicsBakeController(state)
  const [selected, setSelected] = useState('box')
  useLayoutEffect(() => { editor = state; previewOwner = controller })
  return <><nav>
    <button onClick={() => setSelected('box')}>Select box</button>
    <button onClick={() => setSelected('floor')}>Select floor</button>
    <button onClick={state.undo}>Undo world</button>
    <button onClick={state.redo}>Redo world</button>
  </nav><div style={{ height: 700, width: 450 }}>
    <PhysicsSimulationsPanel scene={state.scene} selectedLayerId={selected} selectedTimelineId="main"
      controller={controller} onOpenParticles={() => {}} viewportOverlay={DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS}
      onViewportOverlayChange={() => {}} onEditWorld={edit => state.dispatchCommand(makeEditPhysicsWorldCmd(edit))} />
  </div></>
}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

function source(): ChronoScene {
  assert(editor, 'The physics owner is not mounted')
  return editor.getScene()
}

async function frames() {
  await new Promise(requestAnimationFrame)
  await new Promise(requestAnimationFrame)
}

function button(label: string) {
  const control = Array.from(document.querySelectorAll('button')).find(item => (
    item.getAttribute('aria-label') ?? item.textContent?.trim()
  ) === label)
  assert(control, `Missing button ${label}`)
  return control
}

async function press(label: string) {
  const control = button(label)
  assert(!control.disabled, `Disabled button ${label}`)
  flushSync(() => control.click())
  await frames()
}

async function choose(label: string, value: string) {
  const control = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(control, `Missing control ${label}`)
  flushSync(() => {
    control.value = value
    control.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await frames()
}

async function numberField(label: string, value: string) {
  const control = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
  assert(control, `Missing control ${label}`)
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  flushSync(() => {
    control.focus()
    set.call(control, value)
    control.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await frames()
  flushSync(() => control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  await frames()
}

async function until(test: () => boolean, diagnostic: string) {
  const deadline = performance.now() + 12000
  while (!test() && performance.now() < deadline) await frames()
  assert(test(), diagnostic)
}

async function run() {
  const checks: string[] = []
  const status = document.getElementById('status')!, report = document.getElementById('report')!
  status.textContent = 'Running'
  try {
    assert(button('Preview').disabled && !source().physics, 'Artwork implicitly became a body before creation')
    await press('Create Physics Scene')
    assert(source().physics?.world?.bodies.length === 0 && button('Preview').disabled, 'Creation populated implicit bodies')
    await press('Select floor')
    assert(source().physics?.world?.bodies.length === 0, 'Canvas selection changed membership')
    checks.push('Two prepared shapes and changing selection leave explicit Physics Scene membership empty')

    await choose('New physics body role', 'static')
    await press('Add Body')
    assert(source().physics?.world?.bodies[0]?.motionType === 'static' && button('Preview').disabled, 'Ground is not a static member')
    await press('Select box')
    await choose('New physics body role', 'dynamic')
    await press('Add Body')
    const world = structuredClone(source().physics!.world)
    assert(world?.bodies.length === 2 && world.bodies[1].layerId === 'box' && !button('Preview').disabled, 'Dynamic body did not enable Preview')
    assert(JSON.stringify(source().layers) === JSON.stringify(initial.layers), 'Membership changed artwork')
    checks.push('Explicit Ground and Dynamic bodies enable Preview without changing artwork')

    const box = initial.layers[0]
    await choose(`Role for ${box.name}`, 'kinematic')
    assert(source().physics?.world?.bodies[1]?.motionType === 'kinematic', 'Role did not update the requested body')
    await press('Undo world')
    assert(JSON.stringify(source().physics?.world) === JSON.stringify(world), 'Role Undo changed other fields')
    await press(`Remove physics body ${box.name}`)
    assert(source().physics?.world?.bodies.length === 1 && button('Preview').disabled, 'Removing Dynamic body left stale preview eligibility')
    await press('Undo world')
    await press('Redo world')
    assert(source().physics?.world?.bodies.length === 1, 'Redo did not remove the same member')
    await press('Undo world')
    const reopened = parseSceneJson(JSON.stringify(source()), true)
    assert(JSON.stringify(reopened.physics?.world) === JSON.stringify(world), 'Portable reopen changed Physics Scene')
    assert(reopened.timelines[0].tracks.length === 0, 'Body membership created Timeline keys')
    checks.push('Role, remove, one Undo/Redo and portable reopen preserve membership without generating tracks')

    await press(`Edit physics body ${box.name}`)
    await choose('Mass source', 'mass')
    await numberField('Mass (kg)', '8')
    await choose('Initial activation', 'onImpact')
    const filter = document.querySelector<HTMLInputElement>('input[aria-label="Collide with group 2"]')
    assert(filter?.checked, 'Expected the default mask to include group 2')
    flushSync(() => filter.click()); await frames()
    const edited = source().physics!.world!.bodies[1]
    assert(edited.massKg === 8 && edited.initialActivation === 'onImpact'
      && edited.collisionFilter?.mask === 65533, 'Body settings did not preserve authored mass, activation and groups')
    assert(JSON.stringify(source().layers) === JSON.stringify(initial.layers), 'Physics body settings changed artwork')
    checks.push('Body-specific numeric fields, activation and collision mask write independent authored settings')

    await choose('Initial activation', 'immediately')
    await numberField('Duration (ms)', '2800')
    const beforeBake = structuredClone(source())
    assert(beforeBake.physics?.world?.settings?.durationMs === 2800, 'World timing did not persist the selected range')
    await press('Preview')
    await until(() => !button('Apply bake').disabled, 'Native rigid worker preview did not become ready')
    assert(JSON.stringify(source()) === JSON.stringify(beforeBake), 'Preparing a Preview wrote document source or Timeline')
    assert(previewOwner?.snapshot?.preview?.report.execution === 'worker', 'Preview did not use the production Worker protocol')
    assert(document.querySelector('[data-physics-body-id="rigid:floor"]'), 'Ground body is missing from preview')
    await press('Apply bake')
    await until(() => source().physics?.rigidBakes.length === 1, 'Bake failed to publish')
    const baked = parseSceneJson(JSON.stringify(source()), true)
    const view = evaluateSceneFrame(baked, 2500).overrides
    const resting = view.get('layers.box.transform.y')
    assert(typeof resting === 'number' && Math.abs(resting - 300) < 2, `Baked Y did not settle at floor: ${resting}`)
    assert(!baked.timelines[0].tracks.some(track => track.target.includes('layers.floor.')), 'Static floor generated motion tracks')
    assert(baked.physics?.rigidBakes[0].recipe.bodies[1].material.densityKgPerSquareMeter === 8, 'Resolved material mass differs from the source')
    assert(baked.physics?.rigidBakes[0].recipe.durationMs === 2800
      && baked.physics.world?.settings?.durationMs === 2800, 'Applied bake or portable reopen changed the world time range')
    await press('Undo world')
    assert(JSON.stringify(source()) === JSON.stringify(beforeBake), 'Bake did not restore exact source in one Undo')
    checks.push(`Native Worker Preview left source unchanged, applied one bake and reopened at Y=${resting.toFixed(3)} px`)

    await press('Edit Source')
    await press(`Remove physics body ${initial.layers[1].name}`)
    const ground = Array.from(document.querySelectorAll('label')).find(label => label.textContent?.includes('Ground · 50, 400 px'))
      ?.querySelector('input')
    const gravity = Array.from(document.querySelectorAll('label')).find(label => label.textContent?.includes('Gravity · 400, 50 px'))
      ?.querySelector('input')
    assert(ground && gravity, 'Ground and Gravity are missing from the shared helper list')
    flushSync(() => ground.click()); await frames()
    flushSync(() => gravity.click()); await frames()
    const linked = structuredClone(source())
    assert(linked.physics?.world?.helperIds?.join(',') === 'ground-qa,gravity-qa', 'Linking did not persist stable helper IDs')
    flushSync(() => button('Preview').click())
    flushSync(() => button('Cancel').click()); await frames()
    assert(JSON.stringify(source()) === JSON.stringify(linked) && button('Apply bake').disabled,
      'Cancel changed linked source or enabled publication')

    await press('Preview')
    await until(() => !button('Apply bake').disabled, 'Linked Physics Helper preview did not become ready')
    assert(document.querySelector('[data-physics-body-id="rigid:physics-helper:ground-qa"]'), 'Linked Ground did not become a Static collider')
    const recipe = previewOwner?.snapshot?.preview?.recipe
    assert(recipe?.environment?.helperIds.join(',') === 'ground-qa,gravity-qa'
      && recipe.environment.accelerations[0].acceleration.y === 9.81, 'Physics Helper force did not reach the native recipe')
    assert(!source().layers.some(layer => layer.id.startsWith('physics-helper:')), 'Virtual Ground leaked into rendered artwork')
    await press('Undo world')
    await until(() => button('Apply bake').disabled, 'Changed Physics Helper membership did not invalidate old Preview')
    await press('Redo world')
    await press('Preview')
    await until(() => !button('Apply bake').disabled, 'Linked Physics Scene did not recover from stale preview')
    await press('Discard')
    assert(JSON.stringify(source()) === JSON.stringify(linked) && button('Apply bake').disabled,
      'Discard changed scene or left a publishable result')
    checks.push('Linked Ground and Gravity reach the native recipe. Cancel, stale Undo, rerun and Discard preserve source')
    status.textContent = `PASS · ${checks.length} checks`
    report.textContent = JSON.stringify({ passed: true, checks }, null, 2)
  } catch (error) {
    status.textContent = 'FAIL'
    report.textContent = JSON.stringify({ passed: false, checks, error: String(error) }, null, 2)
  }
}

document.body.innerHTML = '<button id="run">Run Physics Scene checks</button><p id="status">Ready</p><section id="host"></section><pre id="report"></pre>'
createRoot(document.getElementById('host')!).render(<Subject />)
document.getElementById('run')!.onclick = () => { void run() }
