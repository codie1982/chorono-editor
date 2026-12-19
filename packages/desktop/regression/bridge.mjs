import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { exerciseDesktopMCP } from '../mcp-smoke.mjs'
import { decodeRgbaPng } from '../../../scripts/qa/png-rgba.mjs'
import { chooseCommand, fixture, open } from './project.mjs'

/** Pair only the synthetic profile. Read the current document before each mutation. */
async function paired(ctx, test) {
  const scene = fixture()
  scene.layers[0].style.fill.color = '#ff0000'
  const row = await open(ctx, scene)
  await exerciseDesktopMCP(ctx.page, ctx.profile, ctx.output, ctx.port, async call => {
    const read = () => call('get_scene')
    const write = async (name, params, source) => {
      const { revision, readToken } = source ?? await read()
      return call(name, { ...params, expectedRevision: revision, readToken })
    }
    await test({ row, read, write, call })
  })
}

/** Measure the centre of red pixels in composition pixels without the editor's evaluator. */
function redCenter(frame) {
  assert.equal(frame.mimeType, 'image/png')
  const { width, height, data } = decodeRgbaPng(Buffer.from(frame.data, 'base64'))
  assert.equal(width * 9, height * 16)
  let sum = 0, count = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 245 && data[i+1] < 10 && data[i+2] < 10 && data[i+3] === 255) {
      sum += (i / 4) % width + 0.5
      count++
    }
  }
  assert(count > 0)
  return sum * 960 / width / count
}

export const bridge = {
  '19': async function rejectStaleAgent(ctx) {
    await paired(ctx, async ({ read, write, row }) => {
      const stale = await read()
      await row.dblclick()
      const box = ctx.page.getByRole('textbox', { name: 'Rename layer' })
      await box.fill('Manual edit')
      await box.press('Enter')
      const layerId = 'tile0'
      await assert.rejects(write('patch_object', { layerId, patch: { name: 'Lost' } }, stale), /revision conflict|SOURCE_REVISION_CONFLICT/i)
      const manual = await read()
      assert.equal(manual.scene.layers[0].name, 'Manual edit')
      await write('patch_object', { layerId, patch: { opacity: 0.5 } }, manual)
      assert.equal((await read()).scene.layers[0].opacity, 0.5)
      await chooseCommand(ctx.page, 'Edit', 'Undo')
      assert.deepEqual((await read()).scene.layers, manual.scene.layers)
    })
  },
  '20': async function applyPlanOnce(ctx) {
    await paired(ctx, async ({ read, write, call }) => {
      const before = await read()
      const code = "scene.layers[0].set({name:'Preview'});scene.clone(scene.layers[0],1)"
      const plan = await write('run_script', { code, dryRun: true }, before)
      assert.deepEqual((await read()).scene, before.scene)
      await call('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
      const applied = await read()
      assert.equal(applied.scene.layers.length, 2)
      assert(applied.scene.layers.some(l => l.name === 'Preview'))
      await write('undo', {}, applied)
      assert.deepEqual((await read()).scene, before.scene)
    })
  },
  '21': async function previewMotion(ctx) {
    await paired(ctx, async ({ read, call }) => {
      const before = await read()
      const centers = []
      for (const timeMs of [0, 100]) {
        const frame = await call('render_preview', { timelineIds: ['Primary'], timeMs })
        centers.push(redCenter(frame))
      }
      ctx.result.centers = centers
      assert(Math.abs(centers[0] - 100) <= 1 && Math.abs(centers[1] - 150) <= 1)
      assert(Math.abs(centers[1] - centers[0] - 50) <= 1, JSON.stringify(centers))
      assert.deepEqual((await read()).scene, before.scene)
    })
  },
  '29': async function portableAgentExport(ctx) {
    await paired(ctx, async ({ read, call, write }) => {
      const before = await read()
      const svg = await call('export_svg', { name: 'motion', timeMs: 100 })
      const text = await readFile(svg.path, 'utf8')
      assert.match(text, /<svg\b/)
      assert.match(text, /#ff0000/i)
      const saved = await call('save_project', { name: 'motion', expectedRevision: before.revision })
      const source = JSON.parse(await readFile(saved.path, 'utf8'))
      assert.deepEqual(source.timelines, before.scene.timelines)
      await write('delete_layer', { layerId: 'tile0' })
      assert.equal((await read()).scene.layers.length, 0)
      await write('load_project', { name: 'motion' })
      const reopened = await read()
      assert.deepEqual(reopened.scene.layers, before.scene.layers)
      assert.deepEqual(reopened.scene.timelines, source.timelines)
    })
  },
}
