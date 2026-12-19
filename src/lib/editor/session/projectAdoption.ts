import type { ChronoScene } from '../../types'
import { readSessionProject } from './SessionProject'
import { activateProject2DScene, project2DPlayhead } from './Project2DWorkspace'

/** Resolve an optional viewport before replacing editor identity or selection.
 * Validate the requested 3D ID even when opening from an older recent list.
 * Switching 2D scenes preserves the outgoing timeline bookmark and Undo graph.
 * Image and ordinary opens leave the saved composition selection intact. */
export function prepareProjectAdoption(parsed: ChronoScene, target?: { kind: string, sceneId?: string }) {
  const loaded = readSessionProject(parsed)
  const history = target?.kind === '2d' && target.sceneId
    ? activateProject2DScene(loaded.history, target.sceneId, { playhead: project2DPlayhead(loaded.history) })
    : loaded.history
  if (target?.kind === '3d' && target.sceneId && !history.present.projectModelScenes?.some(item => item.id === target.sceneId))
    throw new Error('The selected 3D viewport is no longer in this project.')
  return { history, sessionId: loaded.sessionId, timelineId: project2DPlayhead(history).timelineId }
}
