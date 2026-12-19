const { stat } = require('node:fs/promises')
const { measure } = require('../project/capacity.cjs')

/** Serialize queue admission and staging writes per broker. The renderer
 * remains independent. Completed frames are already reflected in statfs.
 * Pending jobs only compete on the volume holding the requested directory. */
class RenderAdmission {
  #pending = Promise.resolve()
  #volume
  #measure

  constructor(volume = async root => (await stat(root)).dev, capacity = measure) {
    this.#volume = volume
    this.#measure = capacity
  }

  /** Publish the reservation before another submitter can measure free bytes.
   * Rejections must not block later jobs or retries. */
  run(action) {
    const result = this.#pending.then(action)
    this.#pending = result.then(() => undefined, () => undefined)
    return result
  }

  /** A snapshot for the UI. Only a serialized run can rely on the result. */
  async capacity(root, project, active, remaining) {
    const device = await this.#volume(root)
    let pending = 0
    for (const job of active.values()) {
      if (job.volume === device) pending += remaining(job.state)
    }
    return { ...await this.#measure(root, project, pending), device }
  }
}
module.exports = { RenderAdmission }
