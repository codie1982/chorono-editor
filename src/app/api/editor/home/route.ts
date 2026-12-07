import { getHomeFeed } from '@/server/editorHome/homeFeed'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Serve public editorial metadata to the authenticated desktop renderer
 * through its same-origin host. No profile, source or installer is returned. */
export async function GET(request: Request): Promise<Response> {
  if (!process.env.CHORONO_DESKTOP_SESSION) return new Response(null, { status: 404 })
  const feed = await getHomeFeed(new URL(request.url).searchParams.get('refresh') === '1')
  return Response.json(feed, { headers: { 'Cache-Control': 'no-store' } })
}
