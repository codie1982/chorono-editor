import { describe, expect, it } from 'vitest'
import { modelDefaults } from '../source/modelDefaults'
import { inspectionPointerMode, modelViewPreset, modelViewPresetForKey } from './viewPresets'
import { cameraGesture } from '../source/cameraGesture'
import type { ModelViewCamera } from './types'
import { model3dShortcutDefinitions } from './viewShortcuts'
import { modelPrimaryNavigation, modelViewportToolForKey } from './viewportTools'
import { shortcutRegistry } from '../../shortcuts'
import { modelGridModes, nextModelGridMode } from '../measurement/gridSpacing'

const camera = (): ModelViewCamera => ({ ...modelDefaults().camera, projection: 'perspective', orthoHeight: 2.8 })

describe('3D viewport shortcuts and projection presets', () => {
  it('keeps axis views in the current projection and makes isometric truly orthographic', () => {
    const input = camera(), before = structuredClone(input)
    expect(modelViewPreset(input, 'top')).toMatchObject({ pitch: 90, projection: 'perspective' })
    expect(modelViewPreset(input, 'bottom')).toMatchObject({ pitch: -90, projection: 'perspective' })
    expect(modelViewPreset(input, 'left')).toMatchObject({ yaw: -90, projection: 'perspective' })
    expect(modelViewPreset(input, 'right')).toMatchObject({ yaw: 90, pitch: 0, projection: 'perspective' })
    expect(modelViewPreset(input, 'back')).toMatchObject({ yaw: 180, pitch: 0, projection: 'perspective' })
    expect(modelViewPreset(input, 'isometric')).toMatchObject({ projection: 'orthographic', targetX: 0, distance: 3.5 })
    expect(modelViewPreset(modelViewPreset(input, 'isometric'), 'perspective').projection).toBe('perspective')
    expect(input).toEqual(before)
  })
  it('maps only focused viewport keys and tilts without changing yaw or source', () => {
    expect(['F', 'T', 'L', 'R', 'B', 'P', 'U', 'Z', 'I'].map(modelViewPresetForKey)).toEqual(['front', 'top', 'left', undefined, 'bottom', 'perspective', 'orthographic', 'frame', 'isometric'])
    expect(modelViewPresetForKey('x')).toBeUndefined()
    expect([inspectionPointerMode(0, false, false), inspectionPointerMode(0, true, false), inspectionPointerMode(1, false, false),
      inspectionPointerMode(1, false, true), inspectionPointerMode(1, false, true, true),
      inspectionPointerMode(0, false, true), inspectionPointerMode(2, false, false), inspectionPointerMode(2, true, false)]).toEqual(['orbit', 'pan', 'pan', 'orbit', 'dolly', 'tilt', 'tilt', 'roll'])
    for (const def of model3dShortcutDefinitions) {
      if (def.binding.type === 'keyboard' && !def.id.startsWith('model3d.selection.')) {
        const { key, shift } = def.binding
        if (def.id.startsWith('model3d.tool.')) expect(modelViewportToolForKey(key, shift)).toBe(def.id.slice('model3d.tool.'.length))
        else if (def.id.startsWith('model3d.view.')) expect(modelViewPresetForKey(key)).toBeDefined()
        else if (def.id === 'model3d.nav.safeFrame') expect(def.binding).toEqual({ type: 'keyboard', key: 'f', shift: true })
        else if (def.id === 'model3d.nav.cycleGrid') expect(def.binding).toEqual({ type: 'keyboard', key: 'g' })
        else expect([' ', 'c']).toContain(key)
      }
      expect(def.contexts).toEqual(['model3d'])
    }
    expect(model3dShortcutDefinitions.filter(def => def.id.startsWith('model3d.selection.')).map(def => def.binding)).toEqual([
      { type: 'keyboard', key: 'a', meta: true },
      { type: 'keyboard', key: 'delete' },
      { type: 'keyboard', key: 'backspace' },
      { type: 'keyboard', key: 'f10', shift: true },
    ])
    expect(['V', 'W', 'E', 'S', 'H', 'O'].map(key => modelViewportToolForKey(key))).toEqual(['select', 'move', 'rotate', 'scale', 'pan', 'orbit'])
    expect(modelViewportToolForKey('g')).toBeUndefined()
    expect(modelViewportToolForKey('p')).toBeUndefined()
    expect(modelViewportToolForKey('r')).toBeUndefined()
    expect(modelViewportToolForKey('z')).toBeUndefined()
    expect(modelViewportToolForKey('Z', true)).toBe('dolly')
    const dolly = cameraGesture(sourceCamera(), 0, 20, 'dolly').camera
    expect(dolly.distance).toBeGreaterThan(camera().distance)
    expect('orthoHeight' in dolly && typeof dolly.orthoHeight === 'number' && dolly.orthoHeight > camera().orthoHeight).toBe(true)
    const source = modelDefaults(), before = structuredClone(source)
    const tilted = cameraGesture(source, 1000, 50, 'tilt')
    expect(tilted.camera.yaw).toBe(source.camera.yaw)
    expect(tilted.camera.pitch).toBe(35)
    expect(cameraGesture(source, 100, 50, 'roll').camera).toMatchObject({ yaw: source.camera.yaw, pitch: source.camera.pitch, roll: 40 })
    expect(source).toEqual(before)
  })

  it('cycles the 3D grid without changing the 2D Move shortcut', () => {
    expect(modelGridModes.map(nextModelGridMode)).toEqual(['finite', 'hidden', 'infinite'])
    const key = (value: string) => ({ key: value, metaKey: false, altKey: false, ctrlKey: false, shiftKey: false } as KeyboardEvent)
    expect(shortcutRegistry.resolve(key('g'), 'model3d')).toBe('model3d.nav.cycleGrid')
    expect(shortcutRegistry.resolve(key('w'), 'model3d')).toBe('model3d.tool.move')
    expect(shortcutRegistry.resolve(key('g'), 'canvas')).toBe('canvas.tool.move')
  })

  it('prioritizes temporary primary drags while retaining independent camera modes and other mouse buttons', () => {
    const pointer = { button: 0, metaKey: false, shiftKey: false }
    expect(modelPrimaryNavigation(pointer, 'select', false)).toBeUndefined()
    expect(modelPrimaryNavigation({ ...pointer, metaKey: true }, 'rotate', false)).toBe('orbit')
    expect(modelPrimaryNavigation({ ...pointer, shiftKey: true }, 'orbit', false)).toBe('pan')
    expect(modelPrimaryNavigation({ ...pointer, metaKey: true, shiftKey: true }, 'select', true)).toBe('dolly')
    expect(modelPrimaryNavigation({ ...pointer, shiftKey: true }, 'dolly', false)).toBe('pan')
    expect(modelPrimaryNavigation(pointer, 'dolly', false)).toBe('dolly')
    expect(modelPrimaryNavigation({ ...pointer, button: 1, metaKey: true }, 'dolly', true)).toBeUndefined()
  })
})

function sourceCamera() { return { ...modelDefaults(), camera: camera() } }
