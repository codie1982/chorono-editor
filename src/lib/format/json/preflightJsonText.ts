/**
 * Conservative allocation preflight before JSON.parse. Counts strings (including
 * keys), containers and primitive tokens without allocating a token array.
 * Bounds structural depth/node count; it is not a syntax parser. JSON.parse
 * remains authoritative for grammar/escapes. Caller bounds input text bytes
 * before decoding and owns the estimated object/string working set.
 */
export function preflightJsonText(text: string, maxNodes: number, maxDepth = 64): void {
  let nodes = 0, depth = 0, quoted = false, escaped = false, primitive = false
  const node = () => { if (++nodes > maxNodes) throw new RangeError('JSON text allocation limit exceeded') }
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') { node(); quoted = true; primitive = false }
    else if (char === '[' || char === '{') { node(); primitive = false; if (++depth > maxDepth) throw new RangeError('JSON text depth limit exceeded') }
    else if (char === ']' || char === '}') { depth--; primitive = false }
    else if (char === ',' || char === ':' || char === ' ' || char === '\n' || char === '\r' || char === '\t') primitive = false
    else if (!primitive) { node(); primitive = true }
  }
}
