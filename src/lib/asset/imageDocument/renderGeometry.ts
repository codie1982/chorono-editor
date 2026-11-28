/** Clip an existing Canvas context to a source-local polygon. The caller owns
 * save/restore and supplies validated points. No path is changed when omitted. */
export function clipImagePolygon(ctx:CanvasRenderingContext2D,points?:readonly {x:number;y:number}[]):void{
  if(!points)return
  ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.clip()
}
