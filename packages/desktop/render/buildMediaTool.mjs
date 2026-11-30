import { chmod, copyFile, mkdir, realpath, rename, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'

const run = promisify(execFile)

/** Stage a macOS FFmpeg build and its non-system dylibs. Absolute install
 * names are rewritten inside the package, leaving the input tools unchanged. */
export async function buildMediaTool(output) {
  const source = await realpath(process.env.CHORONO_PORTABLE_FFMPEG ?? '/opt/homebrew/bin/ffmpeg')
  const binary = join(output, 'native', 'ffmpeg')
  const libraries = join(output, 'media-lib')
  await mkdir(libraries, { recursive: true })
  const staged = new Map()
  const names = new Map()
  await stage(source, binary, true)
  const { stdout } = await run(binary, ['-hide_banner', '-encoders'])
  if (!['libx264', 'libvpx-vp9'].every(codec => new RegExp(`\\b${codec}\\b`).test(stdout)))
    throw new Error('The packaged FFmpeg must provide H.264 and VP9.')
  return binary

  async function stage(original, target, entry) {
    if (staged.has(original)) return staged.get(original)
    if (names.has(basename(target)) && names.get(basename(target)) !== original)
      throw new Error(`Duplicate FFmpeg dependency name: ${basename(target)}.`)
    staged.set(original, target)
    names.set(basename(target), original)
    const temporary = target + `.${randomUUID()}.tmp`
    const { stdout } = await run('otool', ['-L', original])
    const dependencies = stdout.split('\n').slice(1).map(line => line.trim().split(' (compatibility version')[0]).filter(Boolean)
    const options = entry ? [] : ['-id', `@loader_path/${basename(target)}`]
    for (const reference of entry ? dependencies : dependencies.slice(1)) {
      if (/^\/(usr\/lib|System\/Library)\//.test(reference)) continue
      const file = reference.startsWith('@loader_path/')
        ? resolve(dirname(original), reference.slice('@loader_path/'.length)) : reference
      if (!file.startsWith('/')) throw new Error(`Unsupported FFmpeg library install name: ${reference}.`)
      const actual = await realpath(file)
      const library = await stage(actual, join(libraries, basename(actual)), false)
      const relative = entry ? `../media-lib/${basename(library)}` : basename(library)
      options.push('-change', reference, `@loader_path/${relative}`)
    }
    try {
      await copyFile(original, temporary)
      await chmod(temporary, 0o755)
      if (options.length) await run('install_name_tool', [...options, temporary])
      await run('codesign', ['--force', '--sign', '-', temporary])
      await rename(temporary, target)
    } finally { await rm(temporary, { force: true }) }
    return target
  }
}
