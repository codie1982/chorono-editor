/** Versioned FX63 rows. Coordinates and ellipse radii are fractions of the
 * full composition. Pixel parameters are scaled at the raster boundary. */
export const filmDefaults = {
  filmOutline: { widthPx:2, placement:'outer', opacity:1, color:'#241b30' },
  filmLines: { channel:'luma', lineMode:'overlay', lineWidth:1, edgeThreshold:.15, edgeSoftness:.05, opacity:1, color:'#241b30' },
  filmGrade: { ev:0, warmth:0, saturation:1, hue:0, gamma:1, gainR:1, gainG:1, gainB:1, liftR:0, liftG:0, liftB:0, strength:1 },
  filmLight: { sourceId:'', lightMode:'glow', centerX:.5, centerY:.5, spanX:.15, spanY:.15,
    offsetX:0, offsetY:0, groundY:.8, falloff:2, sigma:3, gain:1, color:'#ffcf74' },
  filmVignette: { centerX:.5, centerY:.5, spanX:.5, spanY:.5, innerStop:.5, strength:.6, color:'#000000' },
} as const
export type FilmType = keyof typeof filmDefaults
export const filmChoices:Readonly<Record<string, readonly string[]>> = {
  placement:['outer','inner','center'], channel:['luma','alpha','both'], lineMode:['overlay','lines'],
  lightMode:['glow','contact'],
}
export const filmLimits:Readonly<Record<string,readonly [number,number]>> = {
  widthPx:[0,16], lineWidth:[1,16], edgeThreshold:[0,1], edgeSoftness:[0,1],
  ev:[-8,8], warmth:[-1,1], saturation:[0,3], hue:[-180,180], gamma:[.1,10],
  gainR:[0,4],gainG:[0,4],gainB:[0,4],liftR:[-1,1],liftG:[-1,1],liftB:[-1,1],
  centerX:[0,1],centerY:[0,1],spanX:[.05,2],spanY:[.05,2],groundY:[0,1],falloff:[.1,16],sigma:[0,16],gain:[0,8],
}

/** Stable identifiers, shared by the registry, scripting and the picker. */
export const filmTypes=Object.keys(filmDefaults) as FilmType[]
