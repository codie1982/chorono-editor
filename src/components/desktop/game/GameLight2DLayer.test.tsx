import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import type { GameActorFrame } from '@/lib/game/runtime'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { GameLight2DLayer } from './GameLight2DLayer'

it('projects the whole radial field into the design plane and blends each enabled source', () => {
  const lamp: GameActorFrame = { id: 'lamp', name: 'Lamp', x: 100, y: 200, rotation: 30, scaleX: 4, scaleY: 2,
    isPlayer: false, light2d: { radius: 80, intensity: .8, color: '#ffffff' } }
  const other = { ...lamp, id: 'other', x: 220, light2d: { radius: 40, intensity: .5, color: '#ffc678' } }
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameLight2DLayer actors={[lamp, other, { ...lamp, id: 'hidden', hidden: true }]}
    previousActors={[{ ...lamp, x: 80, y: 180 }]} alpha={.25} worldToDesign={new Matrix2D(1, .5, -1, .5, 20, 30)}
    design={{ width: 640, height: 360 }} />) })
  try {
    const layers = renderer.root.findAllByType('svg')
    expect(layers.map(layer => layer.props['data-game-light2d'])).toEqual(['lamp', 'other'])
    expect(layers[0].props).toMatchObject({ width: 640, height: 360, 'aria-hidden': 'true', style: { mixBlendMode: 'screen' } })
    const circle = layers[0].findByType('circle')
    expect(circle.props).toMatchObject({ cx: 85, cy: 185, r: 80, transform: 'matrix(1 0.5 -1 0.5 20 30)' })
    expect(layers[0].findAllByType('stop').map(stop => stop.props.stopOpacity)).toEqual([.8, 0])
    expect(circle.props.fill).toBe(`url(#${layers[0].findByType('radialGradient').props.id})`)
    expect(layers[1].findByType('radialGradient').props.id).not.toBe(layers[0].findByType('radialGradient').props.id)
  } finally { act(() => renderer.unmount()) }
})
