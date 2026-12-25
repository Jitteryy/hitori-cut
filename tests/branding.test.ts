import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {brandGeometry,logoOpacity,drawBrandLogo,BRAND_LOGO_PATH,BRAND_LOGO_WIDTH,BRAND_LOGO_HEIGHT,MAX_LOGO_BYTES,DEFAULT_LOGO_OPACITY} from '../src/branding';
import {buildClipCommand,buildNativeClipCommand,validateExportRequest} from '../src/render';
import {DEFAULT_SETTINGS,parseProject,serializeProject} from '../src/project';
import {createEditHistory} from '../src/edit-history';

test('the original Telegram + hsoftt artwork is bundled as a versioned RGBA PNG',()=>{
  const bytes=readFileSync(new URL('../public/'+BRAND_LOGO_PATH,import.meta.url));
  const hash=createHash('sha256').update(bytes).digest('hex');
  assert.equal(hash,'775fa2b3cfeadc2975c27a58f2578228fee6f3dd63793acec284fc9581aaba86',
    'the restored composite must match public/branding/hsoftt.png before 1b4a9d4');
  assert.equal(BRAND_LOGO_PATH,`branding/hsoftt-${hash.slice(0,12)}.png`);
  assert.ok(bytes.length<MAX_LOGO_BYTES);assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(bytes.readUInt32BE(16),BRAND_LOGO_WIDTH);assert.equal(bytes.readUInt32BE(20),BRAND_LOGO_HEIGHT);assert.equal(bytes[25],6);
});
test('portrait mark matches the compact lower-right reference; landscape is unchanged',()=>{
  for(const [w,h] of [[720,1280],[1080,1920],[1280,720],[1920,1080]]){
    const box=brandGeometry(w,h);
    if(h>w){
      assert.equal(w-box.x-box.width,Math.round(w*.15));
      assert.ok(Math.abs(box.y+box.height/2-h*.8)<=.5);
      assert.equal(box.width,Math.round(w*.165));
    }else{
      assert.equal(w-box.x-box.width,Math.round(h*.035));
      assert.equal(h-box.y-box.height,Math.round(h*.045));
      assert.equal(box.width,Math.round(w*.20));
    }
    assert.ok(box.x+box.width<w);assert.ok(box.y+box.height<h);
    assert.ok(Math.abs(box.width/box.height-BRAND_LOGO_WIDTH/BRAND_LOGO_HEIGHT)<.06);
  }
  for(const value of [NaN,Infinity,0,-1,20000])assert.throws(()=>brandGeometry(value,1080));
});
test('opacity is downward transparency, not an opaque background or invalid gain',()=>{
  assert.equal(logoOpacity(undefined),0);for(const value of [0,.55,1])assert.equal(logoOpacity(value),value);
  for(const value of [NaN,Infinity,-.1,1.1,'0.55',null])assert.throws(()=>logoOpacity(value));
  const calls:any[]=[];const stack:any[]=[];const context:any={globalAlpha:.8,filter:'blur(2px)',globalCompositeOperation:'multiply',
    save(){stack.push([this.globalAlpha,this.filter,this.globalCompositeOperation]);},restore(){[this.globalAlpha,this.filter,this.globalCompositeOperation]=stack.pop();},
    drawImage(...args:any[]){calls.push({args,alpha:this.globalAlpha,filter:this.filter,operation:this.globalCompositeOperation});}};
  drawBrandLogo(context,{} as any,1080,1920,.55);const box=brandGeometry(1080,1920);
  assert.equal(calls[0].alpha,.55);assert.equal(calls[0].operation,'source-over');assert.equal(calls[0].filter,'none');
  assert.deepEqual(calls[0].args.slice(1),[box.x,box.y,box.width,box.height]);assert.equal(context.globalAlpha,.8);assert.equal(context.filter,'blur(2px)');
  drawBrandLogo(context,{} as any,1080,1920,0);assert.equal(calls.length,1);
});
const segment={id:'full-source',sourceId:'source',start:0,duration:105.1,score:0,reason:'fallback' as const};
test('software path overlays the image for the entire video with correct silent-input numbering',()=>{
  const brandedSettings={...DEFAULT_SETTINGS,logoOpacity:DEFAULT_LOGO_OPACITY};
  for(const hasAudio of [true,false]){
    const args=buildClipCommand({inputPath:'/video',outputPath:'/out',segment,settings:brandedSettings,frames:6306,hasAudio,logoPath:'/render/hsoftt.png'});
    const filter=args[args.indexOf('-filter_complex')+1],box=brandGeometry(1080,1920);
    assert.ok(args.includes('-loop'));assert.ok(args.includes('/render/hsoftt.png'));
    assert.ok(filter.includes(`[${hasAudio?1:2}:v:0]format=rgba`));assert.ok(filter.includes(`colorchannelmixer=aa=${DEFAULT_LOGO_OPACITY}`));
    assert.ok(filter.includes(`overlay=${box.x}:${box.y}:shortest=1`));assert.ok(filter.includes('trim=end_frame=6306'));
    assert.ok(args.includes('105.1'));
    const native=buildNativeClipCommand({inputPath:'/native',outputPath:'/out',segment,settings:DEFAULT_SETTINGS,frames:6306,hasAudio});
    assert.equal(native[native.indexOf('-c:v')+1],'copy');assert.ok(!native.join(' ').includes('overlay='));
  }
  assert.throws(()=>buildClipCommand({inputPath:'/v',outputPath:'/o',segment,settings:brandedSettings,frames:6306,hasAudio:true}));
  const off=buildClipCommand({inputPath:'/v',outputPath:'/o',segment,settings:{...DEFAULT_SETTINGS,logoOpacity:0},frames:6306,hasAudio:true});
  assert.ok(!off.includes('-loop'));assert.ok(!off.join(' ').includes('[brand]'));
});
test('new projects show the logo and saved projects keep their explicit setting',()=>{
  assert.equal(DEFAULT_LOGO_OPACITY,.45);assert.equal(DEFAULT_SETTINGS.logoOpacity,DEFAULT_LOGO_OPACITY);
  for(const opacity of [0,.35,.55,1]){
    const settings={...DEFAULT_SETTINGS,logoOpacity:opacity};const project=parseProject(serializeProject([],[],settings,null));assert.equal(project.settings.logoOpacity,opacity);
    const history=createEditHistory({settings,segments:[]});history.push({settings:{...settings,gameVolume:.7},segments:[]});assert.equal(history.undo()!.settings.logoOpacity,opacity);
  }
  const legacy=JSON.parse(serializeProject([],[],DEFAULT_SETTINGS,null));delete legacy.settings.logoOpacity;
  assert.equal(parseProject(JSON.stringify(legacy)).settings.logoOpacity,DEFAULT_LOGO_OPACITY);
  legacy.settings.logoOpacity='1';assert.throws(()=>parseProject(JSON.stringify(legacy)));
  assert.throws(()=>validateExportRequest({sources:[],segments:[],music:null,settings:{...DEFAULT_SETTINGS,logoOpacity:2}}),/логотип/);
});
