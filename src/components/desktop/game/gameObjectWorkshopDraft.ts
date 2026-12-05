import { addGameComponents, GAME_SHAPE_2D_KIND_LABELS, GAME_TRANSFORM_FIELDS, readGameShape2D } from '@/lib/game/componentRegistry'
import type { GameCollisionShape } from '@/lib/game/collisionAuthoring'
import type { GameAssemblyMember, GameAssemblyV1 } from '@/lib/game/types'
import { validGameName, type GameCompositionOption } from './gameAuthoring'

export const emptyWorkshopAssembly: GameAssemblyV1 = { version: 1, members: [] }

/** Create one independently named visual member at the root origin. Its
 * authored IDs remain stable through subsequent draft edits and preview poses. */
export function createGameWorkshopMember(name: string): GameAssemblyMember {
  return {
    id: crypto.randomUUID(), name: validGameName(name),
    transform: {
      x: GAME_TRANSFORM_FIELDS.x.defaultValue, y: GAME_TRANSFORM_FIELDS.y.defaultValue,
      rotation: GAME_TRANSFORM_FIELDS.rotation.defaultValue,
      scaleX: GAME_TRANSFORM_FIELDS.scaleX.defaultValue, scaleY: GAME_TRANSFORM_FIELDS.scaleY.defaultValue,
    },
    components: addGameComponents([], 'shape2d', () => crypto.randomUUID()),
  }
}

/** Describe the actual art behind a hierarchy record, including missing links. */
export function gameWorkshopMemberSource(member: GameAssemblyMember, compositions: readonly GameCompositionOption[]): string {
  const shape = readGameShape2D(member.components)
  if (shape) return `${GAME_SHAPE_2D_KIND_LABELS[shape.kind]} · ${shape.width} × ${shape.height} du · ${shape.color}`
  const visual = member.components.find(component => component.type === 'visual2d')
  if (!visual) return 'No visual'
  return compositions.find(composition => composition.id === visual.compositionId)?.name ?? `Missing composition · ${visual.compositionId}`
}

interface GameWorkshopDraftChange {
  readonly key: string
  readonly target: string
  readonly field: string
  readonly saved: string
  readonly draft: string
}

/** Present authored additions, removals and changed fields by stable member
 * ID. Derived Construction poses stay in preview rather than the source diff. */
export function describeGameWorkshopDraft(saved: GameAssemblyV1, draft: GameAssemblyV1,
  compositions: readonly GameCompositionOption[]): readonly GameWorkshopDraftChange[] {
  const rows: GameWorkshopDraftChange[] = []
  const add = (key: string, target: string, field: string, before: string, after: string) => {
    if (before !== after) rows.push({ key: `${key}/${field}`, target, field, saved: before, draft: after })
  }
  const before = new Map(saved.members.map(member => [member.id, member]))
  const after = new Map(draft.members.map(member => [member.id, member]))
  const parentLabel = (members: typeof before, id?: string) => id ? `${members.get(id)?.name ?? id} · ${id}` : 'Object root'
  for (const member of saved.members) {
    if (!after.has(member.id)) add(member.id, member.name, 'Member', 'Present', 'Removed')
  }
  for (const member of draft.members) {
    const original = before.get(member.id)
    for (const role of ['boxCollider2d', 'trigger2d'] as const) {
      const previous = original?.components.find((component): component is GameCollisionShape => component.type === role)
      const current = member.components.find((component): component is GameCollisionShape => component.type === role)
      const label = role === 'boxCollider2d' ? 'Box' : 'Sensor'
      if (previous?.id !== current?.id) add(member.id, member.name, label, previous ? current ? previous.id : 'Present' : '—',
        current ? previous ? current.id : 'Added' : 'Removed')
      if (previous || current) {
        add(member.id, member.name, `${label} size`, previous ? `${previous.width} × ${previous.height} du` : '—',
          current ? `${current.width} × ${current.height} du` : '—')
        if (role === 'trigger2d') add(member.id, member.name, 'Sensor priority',
          previous?.type === 'trigger2d' ? String(previous.priority) : '—', current?.type === 'trigger2d' ? String(current.priority) : '—')
      }
    }
    if (!original) {
      add(member.id, member.name, 'Member', '—', `Added · ${gameWorkshopMemberSource(member, compositions)}`)
      continue
    }
    add(member.id, member.name, 'Name', original.name, member.name)
    if (original.parentId !== member.parentId) add(member.id, member.name, 'Parent', parentLabel(before, original.parentId), parentLabel(after, member.parentId))
    const oldArt = original.components.find(component => component.type === 'shape2d' || component.type === 'visual2d')
    const art = member.components.find(component => component.type === 'shape2d' || component.type === 'visual2d')
    if (JSON.stringify(oldArt) !== JSON.stringify(art)) {
      const oldLabel = gameWorkshopMemberSource(original, compositions)
      const newLabel = gameWorkshopMemberSource(member, compositions)
      add(member.id, member.name, 'Source', oldLabel === newLabel ? `${oldLabel} · ${oldArt?.id}` : oldLabel,
        oldLabel === newLabel ? `${newLabel} · ${art?.id}` : newLabel)
    }
    for (const key of ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const) {
      add(member.id, member.name, `Local ${GAME_TRANSFORM_FIELDS[key].label}`, String(original.transform[key]), String(member.transform[key]))
    }
  }
  const oldHinge = saved.hinge
  const newHinge = draft.hinge
  if (oldHinge?.memberId !== newHinge?.memberId) add('hinge', 'Construction', 'Hinge member',
    oldHinge ? parentLabel(before, oldHinge.memberId) : '—', newHinge ? parentLabel(after, newHinge.memberId) : '—')
  if (oldHinge || newHinge) {
    add('hinge', 'Construction', 'Local pivot', oldHinge ? `${oldHinge.pivot.x}, ${oldHinge.pivot.y} du` : '—', newHinge ? `${newHinge.pivot.x}, ${newHinge.pivot.y} du` : '—')
    add('hinge', 'Construction', 'Open angle', oldHinge ? `${oldHinge.angleDegrees}°` : '—', newHinge ? `${newHinge.angleDegrees}°` : '—')
    add('hinge', 'Construction', 'Initial pose', oldHinge?.initialPose ?? '—', newHinge?.initialPose ?? '—')
  }
  return rows
}
