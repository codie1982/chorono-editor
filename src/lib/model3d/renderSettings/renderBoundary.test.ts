import { describe, expect, it } from 'vitest'
import { defaultModelRenderSettings, modelRenderCliArgs } from './modelRenderSettings'
import { assertModelEnvironment, defaultModelEnvironment } from './modelEnvironment'
import { modelDefaults } from '../source/modelDefaults'
import { cameraFromView } from '../source/modelSceneObjects'
import { rotateSceneCamera } from '../source/modelCameraAim'

const bounds = { width: [32,2048], height: [32,2048], samples: [1,256], threads: [0,256],
  pbrExposure: [-6,6], pbrAmbient: [0,4], pbrDirectional: [0,4], pbrEnvironment: [0,4] }
for (const [field, [lo,hi]] of Object.entries(bounds)) describe(field + ' render input', () => {
  it.each([lo,hi])('accepts the inclusive boundary %d', value => {
    const defaults = defaultModelRenderSettings()
    const args = modelRenderCliArgs({ ...defaults, device: field.startsWith('pbr') ? 'gpu' : 'cpu', shader: 'pbr', [field]: value })
    const size = field === 'width' || field === 'height'
    const flag = size ? '--size' : '--' + field.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())
    expect(args).toContain(flag)
    expect(args[args.indexOf(flag) + 1]).toBe(field === 'width' ? value + 'x' + defaults.height
      : field === 'height' ? defaults.width + 'x' + value : String(value))
  })
  it.each([lo - 1, hi + 1, NaN, Infinity])('rejects %s before generating CLI arguments', value => {
    expect(() => modelRenderCliArgs({ ...defaultModelRenderSettings(), [field]: value })).toThrow(/Invalid/)
  })
})
for (const device of ['cpu','gpu'] as const) for (const shader of ['toon','pbr'] as const) {
  it.each(['png','jpeg','webp'] as const)(device + ' ' + shader + ' sends only relevant %s controls', format => {
    const argv = modelRenderCliArgs({ ...defaultModelRenderSettings(), width: 800, height: 600, device, shader, format })
    expect(argv[argv.indexOf('--format')+1]).toBe(format)
    expect(argv[argv.indexOf('--size')+1]).toBe('800x600')
    expect(argv.includes('--threads')).toBe(device === 'cpu')
    expect(argv.includes('--samples')).toBe(device === 'cpu')
    expect(argv.includes('--pbr-exposure')).toBe(device === 'gpu' && shader === 'pbr')
    expect(argv.includes('--toon-profile')).toBe(device === 'gpu' && shader === 'toon')
  })
}

it.each(Object.entries({
  negativeSky: { skyStrength: -0.01 }, exposure: { strength: 11 }, rotation: { rotationDegrees: 361 },
  visible: { visible: 'yes' }, shortHash: { hdrHash: 'a' }, badHash: { hdrHash: 'Z'.repeat(64) },
  longName: { hdrName: 'x'.repeat(201) }, alpha: { skyColor: [1,1,1,1] },
  red: { skyColor: [-1,0,0] }, blue: { skyColor: [1,1,1.01] },
}))('blocks invalid saved environment %s', (_, change) => {
  const environment = defaultModelEnvironment()
  Object.assign(environment, change)
  expect(() => assertModelEnvironment(environment)).toThrow(/environment/)
})

const poses = [
  [0,0,0,2], [5,-3,8,5], [-7,12,4,0.1], [0.01,0.5,0,0.25], [50,40,-30,20],
]
for (const [x,y,z,radius] of poses) {
  for (const [axis, degrees, a,b,c] of [['x',90,0,1,0], ['x',-90,0,-1,0], ['y',90,-1,0,0], ['y',180,0,0,1]] as const) {
    it('rotates ' + [x,y,z,radius,axis,degrees].join('/') + ' without orbiting the camera', () => {
      const view = { ...modelDefaults().camera, projection: 'perspective' as const, orthoHeight: 3 }
      const camera = { ...cameraFromView('camera', view), position: { x,y,z }, target: { x,y,z:z-radius }, roll: 0 }
      const turned = rotateSceneCamera(camera, axis, degrees)
      expect(turned.position).toEqual({ x,y,z })
      expect(turned.target.x).toBeCloseTo(x+a*radius, 10)
      expect(turned.target.y).toBeCloseTo(y+b*radius, 10)
      expect(turned.target.z).toBeCloseTo(z+c*radius, 10)
      expect(Number.isFinite(turned.roll)).toBe(true)
    })
  }
}
