import { expect,it,vi } from 'vitest'
import { compositionExportFormats, exportMenuItems } from '../TopToolbar/exportMenuItems'
import { addPanelToLayout,findLeafOfPanel,removePanel } from '../dock/layoutOps'
import type { DockNode } from '../dock/types'

it('keeps all ten composition destinations distinct and separates source save from delivery',()=>{
  const ids=compositionExportFormats.map(format=>format.id)
  expect(ids).toEqual(['image','svg','lottie','dotlottie','after-effects','sequence','render',
    'html','web-player-json','runtime-json'])
  expect(new Set(compositionExportFormats.map(item=>item.action)).size).toBe(ids.length)
  expect(new Set(compositionExportFormats.map(item=>item.group)).size).toBe(4)
  const callbacks={onExportSvg:vi.fn(),onExportRuntime:vi.fn()}
  const commands=exportMenuItems(callbacks)
  expect(commands).toHaveLength(2)
  expect(callbacks.onExportRuntime).not.toHaveBeenCalled()
  commands[0].onSelect()
  expect(callbacks.onExportSvg).toHaveBeenCalledOnce()
  expect(callbacks.onExportRuntime).not.toHaveBeenCalled()
})

it('focuses an existing 2D Export tab and preserves the other dock tabs on close',()=>{
  const initial:DockNode={kind:'leaf',id:'inspector',panels:['properties'],activeIndex:0}
  const once=addPanelToLayout(initial,'export2d','properties')
  const again=addPanelToLayout(once,'export2d','properties')
  expect(findLeafOfPanel(again,'export2d')).toMatchObject({id:'inspector',panels:['properties','export2d'],activeIndex:1})
  expect(findLeafOfPanel(removePanel(again,'export2d'),'properties')?.panels).toEqual(['properties'])
})
