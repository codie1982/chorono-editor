const demoNames = [
  'Amber Orbit',
  'Paper Horizon',
  'Glass Tide',
  'Quiet Bloom',
  'Neon Drift',
  'Silver Current',
  'Copper Dusk',
  'Blue Echo',
]

/** Use the entered name or the first unused demo title in the caller's
 * document collection. When the catalogue is occupied, add a numeric suffix.
 * Only generated names avoid collisions here; explicit names still use the
 * owner’s existing naming and validation rules. */
export function resolveDocumentName(value: string, occupied: Iterable<string> = []): string {
  const entered = value.trim()
  if (entered) return entered

  const taken = new Set(Array.from(occupied, name => name.normalize('NFC').trim().toLowerCase()))
  const available = demoNames.find(name => !taken.has(name.toLowerCase()))
  if (available) return available

  let suffix = 2
  while (taken.has(`${demoNames[0].toLowerCase()} ${suffix}`)) suffix++
  return `${demoNames[0]} ${suffix}`
}

/** Pick a unique copy title within the owner's length limit and namespace. */
export function resolveCopyName(value: string, occupied: Iterable<string>, limit = 80): string {
  const nameKey = (name: string) => name.normalize('NFC').trim().toLowerCase()
  const taken = new Set(Array.from(occupied, nameKey))
  const base = value.normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim() || 'Untitled'
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? ' Copy' : ` Copy ${number}`
    const prefix = base.slice(0, limit - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
    const candidate = prefix + suffix
    if (!taken.has(nameKey(candidate))) return candidate
  }
}
