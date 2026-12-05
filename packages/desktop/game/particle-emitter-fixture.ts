import { emptyScene, newParticleEmitterLayer } from '../../../src/lib/defaults'
import { initHistory } from '../../../src/lib/editor/history'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { DEFAULT_GAME_INPUT_MAP } from '../../../src/lib/game/input/gameInputMap'
import { DEFAULT_GAME_SETTINGS } from '../../../src/lib/game/setup/gameSettings'
import type { GameProjectSourceV1 } from '../../../src/lib/game/types'
import type { Layer } from '../../../src/lib/types'

/** Author a deterministic Simple-mode point burst with a flat life opacity.
 * The companion amber layer verifies linked actors keep the full composition. */
function simpleBurst(id: string, name: string, x: number, y: number, color: { r: number; g: number; b: number; a: number }): Layer {
  const layer = newParticleEmitterLayer()
  return {
    ...layer, id, name, transform: { ...layer.transform, x, y },
    particleEmitter: {
      mode: 'simple',
      emitter: { mode: 'burst', shape: 'point', burstCount: 1, maxParticles: 1, durationMs: 3000, loop: false },
      particle: { shape: 'circle', size: { min: 20, max: 20 }, colorMode: 'single', color },
      animation: {
        lifetimeMs: { min: 1600, max: 1600 },
        positionOffset: { x: { min: 80, max: 80 }, y: { min: 0, max: 0 }, easing: 'linear' },
        opacityOverLife: { stops: [{ t: 0, value: 1 }, { t: 1, value: 1 }] },
      },
      random: { seed: 42, positionRandomness: 0, sizeRandomness: 0, rotationRandomness: 0,
        delayRandomness: 0, lifetimeRandomness: 0, colorRandomness: 0 },
      rendering: { blendMode: 'normal', softEdges: false, quality: 'medium' },
    },
  }
}

/** Seed only ordinary 2D source layers and an empty Game. The app creates
 * both linked Actors. The booklet v1.1 pp. 26–27 provides the fixed-step
 * time/age contract. This existing analytical profile uses legacy
 * ParticleSpawner and ParticleEvaluator in milliseconds. Age starts at zero,
 * normalized progress is age/1600, and x = 120 + 80 * progress. At ticks 24
 * and 60 the expected centres are (140,60) and (170,60). Lifetime is inclusive
 * at tick 96. The burst is absent at tick 97. */
export function makeParticleEmitterFixture() {
  const ids = { composition: 'particle-art', layer: 'cyan-emitter', companionLayer: 'amber-emitter', game: 'particle-game', level: 'particle-level' }
  const name = 'Analytical spark source'
  const scene = emptyScene()
  const source = {
    ...scene, composition: { ...scene.composition, id: name, width: 240, height: 120, durationMs: 4000 },
    layers: [
      simpleBurst(ids.layer, 'Cyan analytical burst', 120, 60, { r: 42, g: 245, b: 180, a: 255 }),
      simpleBurst(ids.companionLayer, 'Amber companion burst', 65, 30, { r: 247, g: 103, b: 28, a: 255 }),
    ],
  }
  const display = { width: 640, height: 360, scaling: 'fit' } as const
  const project: GameProjectSourceV1 = {
    version: 1, definitions: [],
    games: [{ id: ids.game, name: 'Particle acceptance', entryLevelId: ids.level,
      levelIds: [ids.level], settings: { ...DEFAULT_GAME_SETTINGS, display, input: DEFAULT_GAME_INPUT_MAP } }],
    levels: [{ id: ids.level, name: 'Particle test stage', width: 640, height: 360,
      profile: '2d', entities: [], spawns: [], exits: [] }],
  }
  const history = {
    ...initHistory(source),
    workspace2D: { activeId: ids.composition, scenes: [{ id: ids.composition }] },
    gameWorkspace: { activeGameId: ids.game, activeLevelId: ids.level, present: project, past: [], future: [] },
  }
  return { portable: makeSessionProject(history, 'particle-acceptance'), ids, name }
}
