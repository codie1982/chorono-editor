/** The editor loads the Render bridge at startup, even without a render job.
 * Only for the CI smoke package. Never claim support for an offline format
 * or use this fixture for release, native rendering or converter acceptance. */
if (!process.env.CHORONO_DESKTOP_SMOKE_PORT) throw Error('This package is for isolated editor tests only.')
module.exports = {
  importFormats: async () => [],
  exportFormats: async () => [],
}
