import test from 'node:test';import assert from 'node:assert/strict';
import {DEFAULT_OUTRO,drawOutro} from '../src/outro';
import {overlayStrip} from '../src/overlay';

type M=readonly [number,number,number,number,number,number];
const times=(a:M,b:M):M=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
const move=(x:number,y:number):M=>[1,0,0,1,x,y],turn=(r:number):M=>[Math.cos(r),Math.sin(r),-Math.sin(r),Math.cos(r),0,0],size=(x:number,y=x):M=>[x,0,0,y,0,0],put=(m:M,[x,y]:number[])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
class Matrix{constructor(readonly m:M=move(0,0)){}translate(x:number,y:number){return new Matrix(times(this.m,move(x,y)));}rotate(degrees:number){return new Matrix(times(this.m,turn(degrees*Math.PI/180)));}}
class Shape{corners:number[][]=[];roundRect(x:number,y:number,w:number,h:number){this.corners.push([x,y],[x+w,y],[x,y+h],[x+w,y+h]);}addPath(path:Shape,matrix=new Matrix()){this.corners.push(...path.corners.map(at=>put(matrix.m,at)));}}
/** A drawing that only measures: how low the hand reaches at this time, or null without a hand. */
function handAt(width:number,height:number,t:number):number|null{
  const stack:M[]=[],fields:Record<string,unknown>={},gradient={addColorStop(){}};let now:M=move(0,0),low:number|null=null;
  const does:Record<string,unknown>={save(){stack.push(now);},restore(){now=stack.pop()!;},translate(x:number,y:number){now=times(now,move(x,y));},rotate(r:number){now=times(now,turn(r));},scale(x:number,y:number){now=times(now,size(x,y));},
    measureText:(text:string)=>({width:text.length*20}),createLinearGradient:()=>gradient,fill(path?:Shape){if(path?.corners.length)low=Math.max(low??0,...path.corners.map(at=>put(now,at)[1]));}};
  const context=new Proxy(does,{get:(target,key:string)=>target[key]??fields[key]??(()=>{}),set:(_target,key:string,value)=>{fields[key]=value;return true;}});
  drawOutro(context as never,width,height,DEFAULT_OUTRO,t);return low;
}
test('the pointing hand is never cut off by the lower edge of its layer',()=>{
  const old={Path2D:globalThis.Path2D,DOMMatrix:globalThis.DOMMatrix};Object.assign(globalThis,{Path2D:Shape,DOMMatrix:Matrix});
  try{
    for(const [width,height] of [[1080,1920],[720,1280],[1080,1350],[1080,1080],[1920,1080],[1280,720]]){
      const layer=overlayStrip({outro:{from:10,look:DEFAULT_OUTRO}},width,height),reach=Array.from({length:145},(_,i)=>handAt(width,height,i/60)).filter(low=>low!==null),low=Math.max(...reach);
      assert.ok(reach.length>30,'it comes, presses and leaves');
      assert.ok(low<layer.y+layer.height,`${width}×${height}: ${Math.round(low)} of ${layer.height}`);
      assert.ok(layer.y+layer.height<height*.72,'and the layer still leaves the lower part of the picture alone');
    }
  }finally{Object.assign(globalThis,old);}
});
