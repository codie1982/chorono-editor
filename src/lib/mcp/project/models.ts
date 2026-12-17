import type { HistoryState } from '../../editor/history'
import { makeDuplicateProjectModelCmd, makeProjectModelAssetCmd, makeRemoveProjectModelCmd,
  makeRenameProjectModelCmd } from '../../editor/commands-project-model'
import { projectModelUsage } from '../../editor/session/ProjectModelUsage'
import type { ProjectModelAssetGroup } from '../../model3d/source/projectModelScenes'

type ModelEdit = { id: string } & (
  { operation: 'rename'; name: string } | { operation: 'duplicate' } |
  { operation: 'remove'; reviewedSharedBoxes?: boolean } |
  { operation: 'link' | 'unlink'; group: ProjectModelAssetGroup; assetId: string }
)

/** Resolve a schema-validated organizer operation against the committed project.
 * A folder link never replaces material bindings or deletes backing bytes. */
export function projectModelCommand(history: HistoryState, edit: ModelEdit) {
  const { id } = edit
  const model = history.present.projectModelScenes?.find(item => item.id === id)
  if (!model) throw new Error('Unknown project 3D scene.')
  switch (edit.operation) {
    case 'rename': return makeRenameProjectModelCmd(id, edit.name)
    case 'duplicate': return makeDuplicateProjectModelCmd(id, crypto.randomUUID())
    case 'remove': {
      const { boxes } = projectModelUsage(history, id)
      if (boxes.length && !edit.reviewedSharedBoxes)
        throw new Error('Review shared boxes with list_project_documents({modelId}) before removing this scene.')
      return makeRemoveProjectModelCmd(id)
    }
    case 'link': case 'unlink':
      if (!history.present.assets.some(a => a.id === edit.assetId)) throw new Error('Unknown project asset.')
      if (edit.operation === 'unlink' && !model.assetGroups?.[edit.group]?.includes(edit.assetId))
        throw new Error('Only an explicit scene folder link can be removed.')
      return makeProjectModelAssetCmd(id, edit.group, edit.assetId, edit.operation === 'link')
  }
}
