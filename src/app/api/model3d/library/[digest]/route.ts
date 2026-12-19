import { constants } from 'node:fs'
import { open, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { desktopMCPEnabled } from '@/lib/mcp/desktopHost'
import { modelLimits } from '@/lib/resources/modelLimits'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Private, read-only, content-addressed GLB library. Never accept paths,
 * redirect to a file URL or assemble project-size base64 strings. */
export async function GET(request: Request, { params }: { params: { digest: string } }): Promise<Response> {
  const missing = () => new Response(null, { status: 404 })
  if (!modelLimits.large || !desktopMCPEnabled()
    || request.headers.get('x-chorono-desktop-session') !== process.env.CHORONO_DESKTOP_SESSION
    || !/^[a-f0-9]{64}$/.test(params.digest)) return missing()
  const dir = join(process.env.CHORONO_MCP_STATE_DIR!, 'model-library')
  let file
  try {
    if (!(await lstat(dir)).isDirectory()) return missing()
    file = await open(join(dir, params.digest + '.glb'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const info = await file.stat()
    if (!info.isFile() || !info.size || info.size > modelLimits.input) return missing()
    const stream = file.createReadStream({ end: info.size - 1, autoClose: true })
    // Byte-sized high water mark, including the Web stream adapter.
    const body = Readable.toWeb(stream, { strategy: { highWaterMark: 262144, size: chunk => chunk.byteLength } })
    const response = new Response(body as ReadableStream<Uint8Array>, { headers: {
      'Content-Type': 'model/gltf-binary', 'Cache-Control': 'private, no-store',
      'Content-Length': String(info.size), 'X-Content-Type-Options': 'nosniff',
    } })
    file = undefined // the stream now owns the descriptor through completion or cancel
    return response
  } catch { return missing() }
  finally { await file?.close() }
}
