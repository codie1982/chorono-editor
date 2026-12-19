import { editorResourceBudget } from '../../resources/budget'
import { cancelledJobError } from '../../resources/jobs'
import { modelLimits } from '../../resources/modelLimits'

/** Content names only. A URL cannot name another project or an arbitrary
 * path. File association and hash verification belong to the desktop broker. */
export const projectModelPattern=/^chorono-model:([a-f0-9]{64})$/

/** Allocate the high-detail input ticket before IPC. One active project can
 * supply one bounded GLB per request. A late response
 * is discarded on cancellation and its ticket released after settlement. */
export async function projectModelInput(url:string,signal:AbortSignal) {
  const digest=projectModelPattern.exec(url)?.[1]
  const broker=(globalThis as {choronoProjects?:{readProjectModel?(digest:string):Promise<Uint8Array>}}).choronoProjects
  if(!digest || !broker?.readProjectModel)throw Error('Open the Desktop project folder to read this model.')
  if(signal.aborted)throw cancelledJobError()
  const max=modelLimits.folderInput
  const ticket=editorResourceBudget.reserve('input',max)
  if(!ticket)throw Error('Free unused editor resources before loading the project model.')
  try {
    const data=await broker.readProjectModel(digest)
    if(signal.aborted)throw cancelledJobError()
    if(!ArrayBuffer.isView(data) || !(data.buffer instanceof ArrayBuffer) ||
      data.byteOffset!==0 || data.buffer.byteLength!==data.byteLength || !data.byteLength || data.byteLength>max)
      throw Error('Invalid project model bytes.')
    if (!ticket.resize(data.byteLength)) throw Error('Insufficient memory for project model.')
    ticket.commit()
    return {buffer:data.buffer, release:()=>ticket.release()}
  } catch(error){ticket.release();throw error}
}
