import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const areas = ['src/components/timeline', 'src/app/hooks', 'src/lib/timeline', 'src/lib/format',
  'src/lib/editor/persistence', 'src/lib/editor', 'src/lib/geometry', 'src/lib/path', 'src/lib/registry']
const owner = path => areas.find(area => path.startsWith(area + '/'))
const source = path => /\.tsx?$/.test(path) && !/\.(test|spec)\.tsx?$|\/__tests__\//.test(path)

/** Count branches once. Persistence must take precedence over its parent editor directory.
 * Empty or truncated reports cannot stand in for a complete Vitest run. */
export function aggregate(summary) {
  const rows = Object.fromEntries(areas.map(name => [name, { covered: 0, total: 0 }]))
  for (const [file, coverage] of Object.entries(summary)) {
    if (file === 'total') continue
    const path = relative(root, file).split(sep).join('/')
    const area = owner(path)
    if (!area || !source(path)) throw Error('Unexpected file in coverage report: ' + path)
    const { covered, total } = coverage.branches
    if (![covered, total].every(Number.isSafeInteger) || covered < 0 || covered > total) throw Error('Invalid branch count for ' + path)
    rows[area].covered += covered
    rows[area].total += total
  }
  for (const [name, row] of Object.entries(rows)) if (!row.total) throw Error('No branches measured in ' + name)
  for (const field of ['covered', 'total']) {
    if (Object.values(rows).reduce((sum, row) => sum + row[field], 0) !== summary.total.branches[field]) throw Error('Incomplete coverage report')
  }
  return rows
}

/** Compare exact fractions only in changed domains. A test or config change can affect all areas. */
export function regressions(rows, baseline, paths) {
  const all = !paths || paths.some(path => /^(vitest\.config\.ts|package(-lock)?\.json)$|\.(spec|test)\.tsx?$|\/__tests__\//.test(path))
  const changed = new Set(paths?.filter(source).map(owner))
  return Object.keys(rows).filter(area => {
    const previous = baseline[area]
    if (!previous || !Number.isSafeInteger(previous.total) || !Number.isSafeInteger(previous.covered) ||
      previous.total <= 0 || previous.covered < 0 || previous.covered > previous.total) throw Error('Missing or invalid baseline for ' + area)
    return (all || changed.has(area)) && rows[area].covered * previous.total < previous.covered * rows[area].total
  })
}

/** A first push or unavailable ancestor runs every check. Only Git object IDs are accepted. */
function changedPaths(base) {
  if (!base || /^0+$/.test(base)) return null
  if (!/^[a-f0-9]{40}$/.test(base)) throw Error('Expected the base commit SHA')
  try {
    return execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', base, 'HEAD', '--'], { cwd: root, encoding: 'utf8' }).split('\0')
  } catch {
    console.warn('Comparison commit unavailable. Checking every measured area.')
    return null
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? 'coverage/coverage-summary.json'
  const summary = JSON.parse(readFileSync(path, 'utf8'))
  const rows = aggregate(summary)
  const baseline = JSON.parse(readFileSync(new URL('./editor-coverage-baseline.json', import.meta.url), 'utf8'))
  const failed = regressions(rows, baseline, changedPaths(process.env.COVERAGE_BASE_SHA))
  const percent = row => (100 * row.covered / row.total).toFixed(2) + '%'
  const lines = ['| Editor module | Branches | Measured | Baseline |', '|---|---:|---:|---:|']
  for (const [name, row] of Object.entries(rows)) {
    lines.push(['', name, row.covered + '/' + row.total, percent(row), percent(baseline[name]), ''].join(' | '))
  }
  const table = lines.join('\n') + '\n'
  console.log(table)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table)
  writeFileSync(join(dirname(path), 'editor-branches.json'), JSON.stringify({ rows, failed }, null, 2) + '\n')
  if (failed.length) throw Error('Branch coverage decreased in ' + failed.join(', '))
}
