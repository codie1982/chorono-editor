const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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

module.exports = { key, selection }
