import { expect, it } from 'vitest'
import { movieLimit, movieBudget } from '../../../../packages/desktop/render/moviePlan.cjs'
import { sampleWindows, estimateMovie } from './MovieEstimate'

it('reports true 4K volume independently of delivery limits',()=>{
  const bytes=movieBudget(3840,2160,14400,24,0,8000)
  expect(bytes).toMatchObject({frameBytes:33177600,rawImageBytes:477757440000,targetVideoBytes:600000000})
  expect(movieLimit(3840,2160,24,14400)).toContain('1,800')
  expect(movieLimit(3840,2160,24,130)).toContain('4 GiB')
  expect(movieLimit(3840,2160,30,18000,true)).toBeUndefined()
  for(const fps of [24, 29.97, 30, 120]){
    const count = Math.ceil(720*fps)
    expect(movieLimit(3840,2160,fps,count,true)).toBeUndefined()
    expect(movieLimit(3840,2160,fps,count+1,true)).toContain('720')
  }
})

it('samples distinct source windows and scales measured volumes without scaling peak memory',()=>{
  expect(sampleWindows(14400,24)).toEqual([{index:0,count:8},{index:7196,count:8},{index:14392,count:8}])
  expect(sampleWindows(1,24)).toEqual([{index:0,count:1}])
  expect(estimateMovie([100,200].map(elapsedMs=>({frames:2,elapsedMs,composeMs:40,encodeMs:30,verifyMs:10,
    movieBytes:40,stagedBytes:10,audioBytes:4,peakBytes:500})),100)).toMatchObject({
      minSeconds:5,maxSeconds:10,movieBytes:2000,writeBytes:2700,peakBytes:500,composeMs:2000})
})
