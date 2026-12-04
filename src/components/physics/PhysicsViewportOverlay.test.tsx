import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { rigidBakeFixture } from '@/lib/bake/__tests__/RigidBodyBakeFixture'
import { prepareMCPVoronoiBake } from '@/lib/mcp/bake/MCPRigidBake'
import { PhysicsViewportOverlay } from './PhysicsViewportOverlay'
import { DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS } from './PhysicsViewportOverlayState'

it('colors only the inspected legacy bake and does not inherit bonds from another bake', async () => {
  const { scene, box } = rigidBakeFixture()
  const wall = { ...box, style: { ...box.style!, cornerRadius: 0 } }
  const second = { ...wall, id: 'unbonded-wall', transform: { ...wall.transform, x: 300 } }
  const input = { ...scene, layers: [...scene.layers.map(layer => layer.id === wall.id ? wall : layer), second] }
  const common = {
    timelineId: 'main', durationMs: 1000, fractureTimeMs: 400,
    fragmentCount: 6, seed: 13, gravity: { x: 0, y: 0 },
  }
  const bonded = await prepareMCPVoronoiBake(input, {
    ...common, sourceLayerId: wall.id, generationId: 'bonded-overlay', recordId: 'bonded-record',
    cluster: { defaults: { impulseStrength: 1, damageThreshold: 2, variation: 0 } },
  })
  const unbonded = await prepareMCPVoronoiBake(bonded.scene, {
    ...common, sourceLayerId: second.id, generationId: 'unbonded-overlay', recordId: 'unbonded-record',
  })
  const settings = { ...DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS, enabled: true, clusterColors: true }
  const first = renderToStaticMarkup(<PhysicsViewportOverlay
    scene={unbonded.scene} timeMs={100} settings={{ ...settings, recordId: 'bonded-record' }} />)
  expect(first).toContain('data-record-id="bonded-record"')
  expect(first).toContain('data-overlay="bonds"')
  expect(first).toContain('data-overlay="cluster-colors"')
  expect(first).toContain('fill-rule="evenodd"')

  const other = renderToStaticMarkup(<PhysicsViewportOverlay
    scene={unbonded.scene} timeMs={100} settings={{ ...settings, recordId: 'unbonded-record' }} />)
  expect(other).toContain('data-record-id="unbonded-record"')
  expect(other).toContain('data-overlay="fragments"')
  expect(other).not.toContain('data-overlay="bonds"')
  expect(other).not.toContain('data-overlay="cluster-colors"')
})
