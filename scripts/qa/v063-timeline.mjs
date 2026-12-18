import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { expect } from 'playwright/test'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas, openExportFormat, smoke } from '../../packages/desktop/smoke.mjs'

const output = await mkdtemp(join(process.cwd(), 'build/qa-v063-timeline-'))
console.log('Evidence', output)
const timelineId = 'flight'
const range = { startTimeMs: 2000, endTimeMs: 5000, fps: 24, timelineIds: [timelineId] }

/** The script runs only in the editor's QuickJS dry run. Two independent
 * endpoints let the ZIP test catch unintentional sampling of the full scene. */
const fixture = `
scene.composition({width:320,height:180,durationMs:6000,frameRate:24,backgroundColor:'#14223b'})
const shot = scene.createTimeline({id:'flight',durationMs:6000,loop:false})
const card = scene.add('rect')
card.set({name:'Sliding tile'})
card.size = [40,40]
card.pos = [50,90]
card.fill = '#30d6bc'
card.cornerRadius = 8
shot.key(card,'transform.x',2000,50).key(card,'transform.x',5000,270)
shot.editItem({kind:'marker',operation:'add',id:'start',timeMs:2000.5,label:'Entry'})
`

/** Confirm count and codec from the real file, independent of tool metadata. */
function inspectMovie(path) {
  const info = execFileSync('ffprobe', ['-v','error','-count_frames','-show_streams','-of','json',path])
  const [stream] = JSON.parse(info).streams
  assert.equal(stream.codec_name, 'h264')
  assert.equal(Number(stream.nb_read_frames), 72)
  assert.equal(stream.r_frame_rate, '24/1')
}

/** Exercise an isolated editor, not a user document or existing MCP session. */
await smoke(async ctx => {
  await beginFolder(ctx, 'Timeline checks')
  await openGraphicsCanvas(ctx.page)
  await exerciseDesktopMCP(ctx.page, ctx.profile, output, ctx.port, async call => {
    const read = () => call('get_scene')
    const write = async (tool, args) => {
      const { revision, readToken } = await read()
      return call(tool, { ...args, expectedRevision: revision, readToken })
    }
    const plan = await write('run_script', { code: fixture, dryRun: true })
    await call('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
    const track = (await read()).scene.timelines.find(t => t.id === timelineId).tracks[0]
    const keys = track.keyframes.map(k => ({ target: track.target, keyId: k.id }))
    await write('edit_timeline_keys', { timelineId, edit: { operation: 'mirrorTiming', keys } })
    await write('undo')
    await write('edit_timeline_item', { timelineId, edit: { operation: 'update', kind: 'marker', id: 'start', label: 'In' } })
    await write('update_timeline', { timelineId, patch: { workAreaInMs: 2000, workAreaOutMs: 5000 } })
    const shot = (await read()).scene.timelines.find(t => t.id === timelineId)
    assert.equal(shot.markers[0].timeMs, 2000.5)
    assert.equal(shot.markers[0].label, 'In')
    assert.deepEqual(shot.tracks[0], track)
    const summary = await call('export_sequence', { ...range, previewOnly: true })
    assert.equal(summary.totalRawBytes, 16588800)
    assert.equal(summary.frameCount, 72)
    assert.equal(summary.path, undefined)
    await assert.rejects(call('export_sequence', { ...range, maxRawBytes: 16588799 }), /maxRawBytes/)
    await assert.rejects(call('export_sequence', { ...range, endTimeMs: 2000 }), /end must follow/)
    const zip = await call('export_sequence', { ...range, maxRawBytes: summary.totalRawBytes, name: 'frames' })
    const frames = unzipSync(await readFile(zip.path))
    assert.equal(Object.keys(frames).length, 72)
    assert.notDeepEqual(frames['frame_0001.png'], frames['frame_0072.png'])
    for (const frame of ['frame_0001.png','frame_0037.png','frame_0072.png'])
      await writeFile(join(output, frame), frames[frame])
    const args = { ...range, intent: 'video', container: 'mp4', codec: 'h264' }
    const video = await call('render_2d', { ...args, previewOnly: true })
    assert.equal(video.totalRawBytes, summary.totalRawBytes)
    const movie = await call('render_2d', { ...args, name: 'flight' })
    inspectMovie(movie.path)
    await copyFile(movie.path, join(output, 'flight.mp4'))
    const formats = []
    for (const format of ['lottie','dotlottie','after-effects','html','web-player-json']) {
      const options = ['html','web-player-json'].includes(format) ? { format } : { format, timelineId, workArea: true }
      const review = await call('export_2d', { ...options, previewOnly: true })
      assert.equal(review.supported, true, review.error)
      const delivered = await call('export_2d', { ...options, name: format })
      assert.equal(delivered.bytes, review.bytes)
      assert.deepEqual(delivered.losses, review.losses)
      await copyFile(delivered.path, join(output, format + review.extension))
      formats.push(review)
    }
    const image = await call('render_preview', { timeMs: 3500, timelineIds: [timelineId] })
    await writeFile(join(output, 'preview.png'), Buffer.from(image.data, 'base64'))
    assert.equal((await call('validate_scene')).valid, true)
    await call('save_project', { name: 'timeline', expectedRevision: (await read()).revision })
    await writeFile(join(output, 'results.json'), JSON.stringify({ summary, video, formats }, null, 2))
  })
  await ctx.page.getByRole('dialog', { name: 'Agent connections' }).getByRole('button', { name: 'Close', exact: true }).click()
  const dialog = await openExportFormat(ctx.application,ctx.page, 'Render')
  await dialog.getByRole('radio', { name: /Image Sequence/ }).press('Space')
  await dialog.getByLabel('Render timeline').selectOption(timelineId)
  await dialog.getByLabel('Work area only').check()
  await expect(dialog.getByText(/72 PNG frames/)).toBeVisible()
  await dialog.page().screenshot({ path: join(output, 'render-settings.png') })
  await dialog.page().keyboard.press('Escape')
})
