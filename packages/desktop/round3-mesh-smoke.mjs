import assert from 'node:assert/strict'
import { join } from 'node:path'

/** E6 desktop acceptance. Start with a fresh 2D composition. Exercise the
 * real canvas/dock and leave the authored stack open for visual inspection. */
export async function exerciseMesh(page, chooseCommand, output) {
  const viewport = page.getByTestId('canvas-viewport')
  const edit = page.locator('[data-panel="geometry-edit"]:visible')
  const button = name => edit.getByRole('button',{name,exact:true})
  const checkWidth = async () => assert.ok(await edit.evaluate(el => el.scrollWidth <= el.clientWidth + 1),
    'Unexpected horizontal dock overflow')
  const number = async (name,value) => {
    const field = edit.getByRole('textbox',{name,exact:true})
    await field.fill(String(value))
    await field.press('Enter')
  }
  const add = async name => {
    await button('Add Mesh modifiers').click()
    await page.getByRole('menuitem',{name,exact:true}).click()
  }
  await chooseCommand(page,'Create','Structured Grid')
  const bounds = await viewport.boundingBox()
  assert.ok(bounds)
  const x=bounds.x+bounds.width*.34,y=bounds.y+bounds.height*.32
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+bounds.width*.28,y+bounds.height*.32,{steps:8})
  await page.mouse.up()
  await page.keyboard.press('Escape')
  const tab=page.getByRole('tab',{name:'Edit & Modifiers',exact:true})
  if (!(await tab.isVisible())) await chooseCommand(page,'Window','Show Edit & Modifiers')
  await tab.click()
  const edge = button('Mesh edge mode')
  if (await edge.getAttribute('aria-pressed')!=='true') await edge.click()
  const quad=await viewport.locator('[data-mesh-vertices]').boundingBox()
  assert.ok(quad && quad.width>32 && quad.height>32,'Expected the four grid corners.')
  await page.mouse.click(quad.x+quad.width*.35,quad.y+3)
  await page.keyboard.down('Shift')
  try {await page.mouse.click(quad.x+quad.width*.35,quad.y+quad.height-3)}
  finally {await page.keyboard.up('Shift')}
  await button('Connect Edges').click()
  await number('Segments',3)
  await edit.getByRole('group',{name:'Connect Edges preview'}).getByText(/10 vertices · 4 faces/).waitFor()
  await button('Apply Connect Edges').scrollIntoViewIfNeeded()
  await checkWidth()
  if (output) await page.screenshot({path:join(output,'e6-connect.png')})
  await button('Apply Connect Edges').click()
  if (!(await button('Mesh object mode').isVisible())) await button('Edit Mesh · Source').click()
  await button('Mesh object mode').click()
  await add('UV Map')
  await button('Edit UV').waitFor()
  await checkWidth()
  await add('FFD / Lattice')
  await edit.getByText(/9 points · 1 selected/).waitFor()
  assert.equal(await button('Edit UV').count(),0)
  await button('Select all points').click()
  const cage=viewport.getByRole('group',{name:'FFD lattice'})
  await cage.waitFor()
  assert.equal(await cage.getByRole('button').count(),9)
  assert.equal(await page.getByRole('complementary',{name:'Quick appearance'}).isVisible(),false)
  await number('Lattice X offset',12)
  await number('Lattice Y offset',-8)
  if (output) await page.screenshot({path:join(output,'e6-lattice.png')})
  await button('Apply Lattice').click()
  await edit.getByText('Lattice applied.',{exact:true}).waitFor()
  assert.equal(await button('6×6').isDisabled(),true)
  assert.equal(await edit.locator('[data-modifier-id]').count(),3)
  await checkWidth()
  console.log('E6 Connect 3, UV Map, FFD and a single modifier inspector passed.')
}
