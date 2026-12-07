const defaultUpdateSite = 'https://www.chorono.com/'

/** Normalize a configured HTTPS download page on a Chorono-owned website or
 * the official Editor release path. Used in the renderer and again by Electron. */
function normalizeUpdateSite(value) {
  if (typeof value !== 'string' || value.length > 512) return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined
    if (url.hostname === 'www.chorono.com' || url.hostname === 'chorono.com') return url.href
    if (url.hostname === 'github.com' && /^\/codie1982\/chorono-editor\/releases(?:\/tag\/v[0-9][a-z0-9.+-]{0,80})?\/?$/i.test(url.pathname))
      return url.href
  } catch { /* Invalid or unsupported destinations cannot lock the editor. */ }
}

module.exports = { defaultUpdateSite, normalizeUpdateSite }
