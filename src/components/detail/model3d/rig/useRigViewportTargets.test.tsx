import { act, create } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import { useRigViewportTargets } from './useRigViewportTargets'

it('retains Rig framing on deselect and forgets removed targets and previous tabs', () => {
  const box = { instanceId: '@primitive', nodeId: 'box' }
  const sphere = { instanceId: '@primitive', nodeId: 'sphere' }
  const live = new Set([modelSelectionKey(box), modelSelectionKey(sphere)])
  let targets: readonly ModelSelection[] = []
  function Probe({ scope, selected, available = live }: {
    scope?: string; selected: readonly ModelSelection[]; available?: ReadonlySet<string>
  }) {
    targets = useRigViewportTargets(scope, selected, available)
    return null
  }

  const tree = create(<Probe scope="skeleton" selected={[box, sphere]} />)
  try {
    act(() => tree.update(<Probe scope="skeleton" selected={[]} />))
    expect(targets).toEqual([box, sphere])
    act(() => tree.update(<Probe scope="skeleton" selected={[]} available={new Set([modelSelectionKey(sphere)])} />))
    expect(targets).toEqual([sphere])
    act(() => tree.update(<Probe scope="skeleton" selected={[box]} />))
    expect(targets).toEqual([box])
    act(() => tree.update(<Probe scope="pose" selected={[]} />))
    expect(targets).toEqual([])
    act(() => tree.update(<Probe scope="skeleton" selected={[]} />))
    expect(targets).toEqual([])
  } finally {
    act(() => tree.unmount())
  }
})
