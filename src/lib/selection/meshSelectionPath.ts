/** Follow both possible directions of a simple mesh strip. The topology
 * adapter stops at poles, invalid sides and boundaries. No walk revisits IDs. */
export function meshStripRoutes(from: string, to: string, neighbours: (id: string) => readonly string[]): string[][] {
  const routes: string[][] = []
  for (const first of neighbours(from)) {
    const path = [from], visited = new Set(path)
    let current = first
    while (!visited.has(current)) {
      path.push(current)
      if (current === to) { routes.push(path); break }
      visited.add(current)
      const next = neighbours(current).filter(id => !visited.has(id))
      if (next.length !== 1) break
      current = next[0]
    }
  }
  return routes
}
