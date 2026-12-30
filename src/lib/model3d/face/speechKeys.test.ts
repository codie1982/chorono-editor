import { expect, it } from 'vitest'
import { speechShape, suggestSpeechKeys, type SpeechShape } from './speechKeys'
import { speechNoteTimes } from '../../editor/detail/speechPoseCommand'
import { newMarker, newTimeline } from '../../defaults'

const shapes: Record<SpeechShape,{jawOpen:number}> = {
  closed:{jawOpen:0},open:{jawOpen:1},rounded:{jawOpen:.5},rest:{jawOpen:.1},dotted:{jawOpen:.2},dotless:{jawOpen:.4},
}

it('uses Turkish casing and prioritizes closures when short marks share a frame',()=>{
  expect(Array.from('Iıİi').map(speechShape)).toEqual(['dotless','dotless','dotted','dotted'])
  const keys = suggestSpeechKeys([{letter:'B',startMs:0,endMs:81},{letter:'i',startMs:81,endMs:139},
    {letter:'P',startMs:139,endMs:151},{letter:'a',startMs:151,endMs:230}],shapes,24,56)
  expect(keys.map(k=>[k.frame,k.pose.jawOpen])).toEqual([[56,0],[57,0],[59,0],[61,1]])
  expect(()=>suggestSpeechKeys([{letter:'e',startMs:50,endMs:42}],shapes,24,0)).toThrow()
  expect(()=>suggestSpeechKeys([] ,shapes,0,0)).toThrow()
})

it('keeps notes on the user clock, deduplicates coincident closures and ignores longer labels',()=>{
  const clip = {...newTimeline(),markers:[newMarker(340,'P'),newMarker(240,'m'),newMarker(500,'mouth'),
    newMarker(240,'b'),newMarker(413,'İ'),newMarker(451,'I'),newMarker(100,'!')]}
  expect(speechNoteTimes(clip,'B')).toEqual([240,340])
  expect(speechNoteTimes(clip,'i')).toEqual([413])
  expect(speechNoteTimes(clip,'ı')).toEqual([451])
  expect(speechNoteTimes(clip,'-')).toEqual([])
})
