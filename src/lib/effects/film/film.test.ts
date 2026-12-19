import {it,expect} from 'vitest'
import {rgba8ToFloat} from '../../asset/imageDocument/f1/color'
import {defaultEffectFor} from '../defaultPluginEffect'
import {effectRegistry} from '../index'
import {detailLines,outline,sobel} from './contours'
import {contact,emit,grade,vignette} from './lighting'
import {filmDefaults} from './fields'

const tile={x:0,y:0,w:3,h:3,width:3,height:3}
const white=[1,1,1]
const rgba=(a:number)=>[a,a,a,a]

it('C01 preserves partial alpha, ignores hidden hair RGB and resolves half widths',()=>{
  const pixels=new Float32Array([...rgba(.25),...rgba(.75)])
  outline(pixels,2,1,1,'outer',[0,0,0],.5)
  expect(Array.from(pixels.slice(0,4))).toEqual([.25,.25,.25,.5])
  const input=rgba8ToFloat(Uint8ClampedArray.from([255,0,255,0,255,255,255,255]))
  outline(input,2,1,.5,'outer',[1,0,0],1)
  expect(Array.from(input.slice(0,4))).toEqual([.5,0,0,.5])
  outline(input,2,1,1,'inner',[0,0,0],1)
  expect(Array.from(input)).toEqual([0,0,0,.5,0,0,0,1])
  const row=defaultEffectFor('filmOutline')
  expect(effectRegistry.get(row.type)!.toBacking!(row,{width:100,height:100,scaleX:.5,scaleY:.5}).params.widthPx).toBe(1)
})

it('C09 measures premultiplied luma and suppresses emission once',()=>{
  const values=Float32Array.of(0,0,1,0,0,1,0,0,1)
  expect(sobel(values,3,3,1,1)).toBe(.5)
  const p=new Float32Array(Array.from(values).flatMap(rgba)), e=new Float32Array(36).fill(1)
  detailLines(p,e,3,3,1,'both',false,.5,.2,white,1)
  expect(p[19]).toBeCloseTo(.5)
  expect(e[16]).toBeCloseTo(.5)
  expect(sobel(new Float32Array(9).fill(.3),3,3,1,1)).toBe(0)
})

it('L11 integrates a normalized kernel, applies receiver masks and preserves alpha',()=>{
  const p=new Float32Array(36).fill(.2)
  const {centerX,centerY,spanX,spanY,offsetX,offsetY}=filmDefaults.filmLight
  const options={centerX,centerY,spanX,spanY,offsetX,offsetY,falloff:0,sigma:0}
  const e=emit(p,undefined,tile,options,white,2)
  expect(e[16]).toBeCloseTo(.4)
  expect(e[19]).toBe(0)
  expect(p[19]).toBeCloseTo(.2)
  const wide={...tile,w:9,h:9,width:9,height:9}
  const wideInput=new Float32Array(9*9*4).fill(.2)
  const blur=emit(wideInput,undefined,wide,{...options,sigma:1},white,2)
  expect(blur[4*40]).toBeCloseTo(.4)
  expect(emit(p,e,tile,options,white,2,new Float32Array(9))[16]).toBeCloseTo(.4)
  contact(p,tile,{...options,groundY:.5},[0,0,0],1)
  expect(p[16]).toBe(0)
  expect(p[19]).toBeCloseTo(.2)
})

it('K03 and grading retain headroom in straight linear color until presentation',()=>{
  const p=new Float32Array(Array(9).fill([.4,.4,.4,.5]).flat())
  vignette(p,tile,{offsetX:0,offsetY:0,centerX:.5,centerY:.5,spanX:.25,spanY:.25,innerStop:.5},[0,0,0],.25)
  expect(p[16]).toBeCloseTo(.4)
  expect(p[0]/p[3]).toBeCloseTo(.6)
  grade(p,{...filmDefaults.filmGrade,ev:2})
  expect(p[16]).toBeCloseTo(1.6)
  expect(p[19]).toBe(.5)
})
