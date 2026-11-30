/** Invert alpha within a finite canvas-pixel rectangle. XOR preserves the mask
 * contract for transparent pixels; caller owns context save/restore/transform. */
export function invertMaskAlpha(ctx:CanvasRenderingContext2D,width:number,height:number):void {
  ctx.globalCompositeOperation='xor';ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,width,height)
}
