const scheme = 'chorono'
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const attemptId = /^[a-f0-9]{32}$/

/** Validate catalog keys independently of the URL parser and of catalog data. */
function key(value, limit) {
  return typeof value === 'string' && value.length <= limit && value === value.trim() && slug.test(value)
}

/** Revalidate IPC input and discard any fields outside the selection contract. */
function selection(value) {
  if (!value || !key(value.collection, 100) || !key(value.slug, 100) || !key(value.variant, 32)) {
    throw new Error('This animation example selection is invalid.')
  }
  return { collection: value.collection, slug: value.slug, variant: value.variant }
}

/** Parse the raw, bounded v1 URI without normalizing encoded or dotted paths.
 * Throws a user-facing error. The returned IDs never identify native paths. */
function parseExampleLink(uri) {
  const invalid = 'This Chorono example link is invalid.'
  if (typeof uri !== 'string' || uri.length > 1024) throw new Error(invalid)
  const match = /^chorono:\/\/open-example\/([a-z0-9-]+)\/([a-z0-9-]+)\?([a-z0-9=&-]+)$/.exec(uri)
  if (!match || match[0] !== uri) throw new Error(invalid)
  const [, collection, slug, query] = match
  const params = new URLSearchParams(query)
  const allowed = new Set(['v', 'variant', 'attempt'])
  for (const name of params.keys()) {
    if (!allowed.delete(name)) throw new Error(invalid)
  }
  if (!params.has('v')) throw new Error(invalid)
  if (params.get('v') !== '1') throw new Error('This Chorono example link requires a different protocol version.')
  const target = selection({ collection, slug, variant: params.get('variant') })
  const attempt = params.get('attempt')
  if (attempt !== null && !attemptId.test(attempt)) throw new Error(invalid)
  return { ...target, ...(attempt && { attempt }) }
}

/** Electron may reorder or append arguments. Reject ambiguous invocations. */
function exampleArgument(args) {
  const links = args.filter(item => typeof item === 'string' && /^chorono:/i.test(item))
  if (links.length > 1) throw new Error('Open one Chorono example link at a time.')
  return links[0]
}

module.exports = { scheme, key, selection, parseExampleLink, exampleArgument }
