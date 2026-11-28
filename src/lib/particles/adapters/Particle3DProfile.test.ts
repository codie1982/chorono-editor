import { describe, expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '@/lib/defaults'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { ResourceBudget } from '@/lib/resources/budget'
import { ParticleSceneEnvironment } from './ParticleSceneEnvironment'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import { ParticleSimulationRuntime } from '../simulation/ParticleSimulationRuntime'
import type { ParticleSimulationSource, ParticleColliderBinding } from '../simulation/ParticleSimulationSource'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'

import { particle3DFixture } from '../__tests__/particle3DFixture'

describe('limited world3d particle profile', () => {
  for (const profile of ['sphere3d', 'box3d', 'plane3d'] as const) it(`uses a real ${profile} proxy and XYZ SI hit measurements`, async () => {
    const scene = particle3DFixture(profile), source = scene.layers[0].particleEmitter!.simulation!, budget = new ResourceBudget({ maxBytes: 32 * 1024 ** 2 })
    const env = new ParticleSceneEnvironment(scene, 'emitter', source, budget)
    await env.prepare()
    const runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(source), env, budget)
    const frames = Array.from({ length: 10 }, () => runtime.step()), hit = frames.flatMap(frame => frame.hits)[0]
    expect(hit.timeSeconds).toBeCloseTo(profile === 'plane3d' ? .95 : .7, 7)
    expect(hit.normal).toEqual([-1, 0, 0]); expect(hit.targetObjectId).toBe('model')
    expect(hit.incomingRelativeVelocity).toEqual([2, 0, 0]); expect(hit.outgoingRelativeVelocity).toEqual([-1, 0, 0])
    expect(frames[9].particles[0].position[0]).toBeCloseTo(profile === 'plane3d' ? -.151 : -.901, 6)
    runtime.dispose(); env.dispose(); expect(budget.getSnapshot().chargedBytes).toBe(0)
  })
})
