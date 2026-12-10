const { spawn } = require('node:child_process')
const { pipeline } = require('node:stream/promises')

/** Feed verified bytes to the package installer over stdin. The deadline
 * bounds the transfer. Once dpkg starts, wait for its native transaction to
 * finish without trying to terminate a privileged install midway. */
async function streamInstaller(command, args, input, signal) {
  signal.throwIfAborted()
  const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'] })
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => resolve(code))
  })
  const [result, transfer] = await Promise.allSettled([closed, pipeline(input, child.stdin, { signal })])
  if (result.status === 'rejected') throw result.reason
  if (result.value === 0 && transfer.status === 'rejected') throw transfer.reason
  return result.value
}

module.exports = { streamInstaller }
