import type { VideoSample } from 'mediabunny';
import type { Grade } from './grade';
import { COLOUR, CURVE, DARK, FINE, LOCAL, RICH } from './grade';
import type { Look } from './look';
import type { Rect } from './picture';

/**
 * Enlarges the recording on the graphics card: edges stay thin and smooth where the plain canvas scaler makes them soft.
 * The enlargement along the edge and the sharpening that follows are ported from AMD FidelityFX Super Resolution 1.0 (EASU and RCAS, MIT licence, see THIRD_PARTY_NOTICES.md).
 */
type Light = Grade & Partial<Pick<Look, 'tint'>>;
export type Clarity = {
  /** Draws the part of the recording that is seen in `window`; the whole of it would lie at `place`. False when it could not: the caller then draws in the plain way. */
  draw(sample: Pick<VideoSample, 'draw'>, context: Context, width: number, height: number, place: Rect, window: Rect, grade?: Light): boolean;
  dispose(): void;
};
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
/** Below this there is nothing to win: the picture keeps its own points. */
export const ENLARGED = 1.05;
/** Points around the seen part, so that its edges are enlarged like the rest. */
const MARGIN = 4;

export type Part = { /** Which points of the recording are taken. */ x: number; y: number; width: number; height: number; /** Where the seen part lies in them. */ from: Rect; /** Whole points of the output. */ to: Rect };
/** Which points of the recording are needed for the window, and which part of them fills it. */
export function partOf(width: number, height: number, place: Rect, window: Rect): Part {
  const right = Math.ceil(window.x + window.width - 1e-6), low = Math.ceil(window.y + window.height - 1e-6), to = { x: Math.floor(window.x + 1e-6), y: Math.floor(window.y + 1e-6), width: 0, height: 0 };
  to.width = right - to.x; to.height = low - to.y;
  const across = width / place.width, down = height / place.height, x = (to.x - place.x) * across, y = (to.y - place.y) * down, w = to.width * across, h = to.height * down;
  // One size for every place of the window, so a slow move never makes a new texture.
  const wide = Math.min(width, Math.ceil(w) + 2 * MARGIN + 1), tall = Math.min(height, Math.ceil(h) + 2 * MARGIN + 1), left = Math.min(width - wide, Math.max(0, Math.floor(x) - MARGIN)), top = Math.min(height - tall, Math.max(0, Math.floor(y) - MARGIN));
  return { x: left, y: top, width: wide, height: tall, from: { x: x - left, y: y - top, width: w, height: h }, to };
}

const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D T;uniform sampler2D B;uniform vec4 R;uniform vec2 D;uniform vec4 G;uniform vec3 C;
layout(location=0) out vec4 O;
const vec3 Y=vec3(.2126,.7152,.0722);
vec3 at(ivec2 p){return texelFetch(T,clamp(p,ivec2(0),textureSize(T,0)-1),0).rgb;}
float bright(vec3 c){return c.r*.5+c.g+c.b*.5;}
`;
const VERTEX = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;
/**
 * At the size of the recording: a small step between two blocks of the compression that neither side goes on with is evened out,
 * then neighbours that differ no more than its noise are averaged. R says where in the recording this part begins.
 */
const CALM = HEAD + `
vec3 even(ivec2 p,vec3 c,ivec2 o){vec3 n=at(p+o);float step=abs(dot(n-c,Y)),own=abs(dot(c-at(p-o),Y)),far=abs(dot(at(p+o*2)-n,Y));
return c+(n-c)*.36*(1.-smoothstep(.02,.045,step))*(1.-smoothstep(.3,.9,max(own,far)/(step+.004)));}
void main(){ivec2 p=ivec2(gl_FragCoord.xy),q=(p+ivec2(R.xy))&7;vec3 c=at(p);
if(q.x==0||q.x==7)c=even(p,c,ivec2(q.x==0?-1:1,0));if(q.y==0||q.y==7)c=even(p,c,ivec2(0,q.y==0?-1:1));
vec3 sum=c;float y=dot(c,Y),all=1.;
for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){if(i==0&&j==0)continue;vec3 n=at(p+ivec2(i,j));float d=(dot(n,Y)-y)/.018,k=(i==0||j==0?1.:.5)*exp(-d*d);sum+=n*k;all+=k;}
O=vec4(sum/all,1.);}`;
/** EASU: twelve points around, weighed along the edge that runs through them. */
const ENLARGE = HEAD + `
void side(inout vec2 dir,inout float len,float w,float a,float b,float c,float d,float e){
float dc=d-c,cb=c-b,x=d-b,s=clamp(abs(x)/max(max(abs(dc),abs(cb)),1e-6),0.,1.);dir.x+=x*w;len+=s*s*w;
float ec=e-c,ca=c-a,y=e-a,t=clamp(abs(y)/max(max(abs(ec),abs(ca)),1e-6),0.,1.);dir.y+=y*w;len+=t*t*w;}
void tap(inout vec3 sum,inout float all,vec2 o,vec2 dir,vec2 len,float lob,float clp,vec3 c){
vec2 v=vec2(dot(o,dir),dot(o,vec2(-dir.y,dir.x)))*len;float d=min(dot(v,v),clp),b=.4*d-1.,a=lob*d-1.;b=1.5625*b*b-.5625;a*=a;float w=a*b;sum+=c*w;all+=w;}
void main(){vec2 q=R.xy+gl_FragCoord.xy/D*R.zw-.5,o=floor(q),f=q-o;ivec2 p=ivec2(o);
vec3 cb=at(p+ivec2(0,-1)),cc=at(p+ivec2(1,-1)),ce=at(p+ivec2(-1,0)),cf=at(p),cg=at(p+ivec2(1,0)),ch=at(p+ivec2(2,0)),ci=at(p+ivec2(-1,1)),cj=at(p+ivec2(0,1)),ck=at(p+ivec2(1,1)),cl=at(p+ivec2(2,1)),cn=at(p+ivec2(0,2)),co=at(p+ivec2(1,2));
float b=bright(cb),c=bright(cc),e=bright(ce),m=bright(cf),g=bright(cg),h=bright(ch),i=bright(ci),j=bright(cj),k=bright(ck),l=bright(cl),n=bright(cn),r=bright(co);
vec2 dir=vec2(0.);float len=0.;
side(dir,len,(1.-f.x)*(1.-f.y),b,e,m,g,j);side(dir,len,f.x*(1.-f.y),c,m,g,h,k);side(dir,len,(1.-f.x)*f.y,m,i,j,k,n);side(dir,len,f.x*f.y,g,j,k,l,r);
float s=dot(dir,dir);dir=s<1./32768.?vec2(1.,0.):dir/sqrt(s);len*=.5;len*=len;
float stretch=1./max(abs(dir.x),abs(dir.y)),lob=.5-.29*len,clp=1./lob;vec2 wide=vec2(1.+(stretch-1.)*len,1.-.5*len);vec3 sum=vec3(0.);float all=0.;
tap(sum,all,vec2(0.,-1.)-f,dir,wide,lob,clp,cb);tap(sum,all,vec2(1.,-1.)-f,dir,wide,lob,clp,cc);tap(sum,all,vec2(-1.,1.)-f,dir,wide,lob,clp,ci);tap(sum,all,vec2(0.,1.)-f,dir,wide,lob,clp,cj);
tap(sum,all,-f,dir,wide,lob,clp,cf);tap(sum,all,vec2(-1.,0.)-f,dir,wide,lob,clp,ce);tap(sum,all,vec2(1.,1.)-f,dir,wide,lob,clp,ck);tap(sum,all,vec2(2.,1.)-f,dir,wide,lob,clp,cl);
tap(sum,all,vec2(2.,0.)-f,dir,wide,lob,clp,ch);tap(sum,all,vec2(1.,0.)-f,dir,wide,lob,clp,cg);tap(sum,all,vec2(1.,2.)-f,dir,wide,lob,clp,co);tap(sum,all,vec2(0.,2.)-f,dir,wide,lob,clp,cn);
O=vec4(clamp(sum/all,min(min(cf,cg),min(cj,ck)),max(max(cf,cg),max(cj,ck))),1.);}`;
/** Eight times smaller and soft: what every place is compared with. */
const AROUND = 8;
const SMALL = HEAD + `
void main(){ivec2 p=ivec2(gl_FragCoord.xy)*${AROUND};float s=0.;for(int j=1;j<${AROUND};j+=2)for(int i=1;i<${AROUND};i+=2)s+=dot(at(p+ivec2(i,j)),Y);O=vec4(s/16.);}`;
const SOFT = HEAD + `
void main(){ivec2 p=ivec2(gl_FragCoord.xy);float s=0.,all=0.;for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){float k=exp(-float(i*i+j*j)/6.);s+=at(p+ivec2(i,j)).r*k;all+=k;}O=vec4(s/all);}`;
/**
 * RCAS for the finest edges and, a point further out, a little more of what stands out from its surroundings: the pattern of grass and cloth, but neither the
 * faint steps of the compression nor the rim of a hard edge. Then the light of the scene. A bright sky is not lifted, so its clouds stay, and strong colours,
 * the marks of the game above all, keep their brightness: a violet dot would turn pink. The first line of a canvas is the lowest one, hence the turned height.
 */
const FINISH = HEAD + `
void main(){vec2 f=vec2(gl_FragCoord.x,D.y-gl_FragCoord.y);ivec2 p=ivec2(f);
vec3 b=at(p+ivec2(0,-1)),d=at(p+ivec2(-1,0)),e=at(p),g=at(p+ivec2(1,0)),h=at(p+ivec2(0,1)),lo=min(min(b,d),min(g,h)),hi=max(max(b,d),max(g,h));
float yb=bright(b),yd=bright(d),ye=bright(e),yg=bright(g),yh=bright(h),noise=clamp(abs(.25*(yb+yd+yg+yh)-ye)/max(max(max(max(yb,yd),ye),max(yg,yh))-min(min(min(yb,yd),ye),min(yg,yh)),1e-5),0.,1.);
vec3 lobes=max(-lo/(4.*hi+1e-5),(1.-hi)/(4.*lo-4.-1e-5));float lobe=max(-.1875,min(max(lobes.r,max(lobes.g,lobes.b)),0.))*.87*(1.-.5*noise);
vec3 c=clamp((lobe*(b+d+g+h)+e)/(4.*lobe+1.),0.,1.);
if(G.w>0.){
vec4 wide=vec4(dot(at(p+ivec2(-2,-2)),Y),dot(at(p+ivec2(2,-2)),Y),dot(at(p+ivec2(-2,2)),Y),dot(at(p+ivec2(2,2)),Y));
float own=dot(e,Y),most=max(max(wide.x,wide.y),max(wide.z,wide.w)),least=min(min(wide.x,wide.y),min(wide.z,wide.w)),range=max(most,own)-min(least,own);
float detail=(own-dot(wide,vec4(.25)))*${FINE.share.toFixed(3)}*smoothstep(.012,.05,range)*(1.-.8*smoothstep(.22,.5,range));
c=clamp(c*C,0.,1.);float y=dot(c,Y);
vec2 at0=(R.xy+f/D*R.zw)/vec2(textureSize(B,0)*${AROUND}),o=4.5/vec2(textureSize(B,0));
float near=texture(B,at0).r,around=.25*(textureLod(B,at0+o*vec2(-1.,-1.),3.).r+textureLod(B,at0+o*vec2(1.,-1.),3.).r+textureLod(B,at0+o*vec2(-1.,1.),3.).r+textureLod(B,at0+o,3.).r);
float base=pow(clamp((around-G.x)/(G.y-G.x),.02,1.),G.z),lift=clamp(log(${DARK.below.toFixed(3)})/log(min(base,.99)),${DARK.most.toFixed(3)},1.);
float t=pow(clamp((y-G.x)/(G.y-G.x),0.,1.),mix(G.z*lift,1.,.8*smoothstep(.62,.9,base)));t+=${CURVE.toFixed(3)}*mix(.35,1.,smoothstep(.08,.3,base))*(t*t*(3.-2.*t)-t);
float l=clamp((y-near)*${LOCAL.share.toFixed(3)},-${LOCAL.most.toFixed(3)},${LOCAL.most.toFixed(3)})+clamp(detail,-${FINE.most.toFixed(3)},${FINE.most.toFixed(3)});
t=clamp(t+l*min(1.,4.*(l<0.?t:1.-t)),0.,1.);
float sat=max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);t=mix(t,y,.85*smoothstep(.4,.75,sat));
float green=smoothstep(0.,.12,min(c.g-c.b,c.g*1.12-c.r)),blue=smoothstep(0.,.12,min(c.b-c.r,c.b*1.1-c.g));
float rich=${COLOUR.toFixed(3)}+smoothstep(.02,.09,sat)*(1.-smoothstep(.25,.6,sat))*(${RICH.all.toFixed(3)}+${RICH.nature.toFixed(3)}*max(green,blue));
c=clamp(t+(c-y)*clamp(sqrt((t+.001)/(y+.001)),.85,1.35)*rich,0.,1.);}
O=vec4(c+(fract(52.9829189*fract(dot(floor(f),vec2(.06711056,.00583715))))-.5)/255.,1.);}`;

type Target = { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number };
const canvasOf = (width: number, height: number): OffscreenCanvas | HTMLCanvasElement => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });

/** Null when this browser has no quick WebGL2. One is enough for a whole export. */
export function openClarity(): Clarity | null {
  if (typeof WebGL2RenderingContext === 'undefined') return null;
  let gl: WebGL2RenderingContext | null = null, broken = false;
  const canvas = canvasOf(16, 16), taken = canvasOf(16, 16), sizes = new Map<string, Target>();
  const dispose = () => { broken = true; sizes.clear(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); canvas.width = canvas.height = taken.width = taken.height = 1; };
  try {
    // A caveat means that the processor would draw: far slower than the plain way.
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
    const picture = taken.getContext('2d', { alpha: false }) as Context | null;
    if (!gl || !picture) { dispose(); return null; }
    const card = gl, compile = (kind: number, text: string) => { const s = card.createShader(kind)!; card.shaderSource(s, text); card.compileShader(s); return s; };
    const vertex = compile(card.VERTEX_SHADER, VERTEX), texts = { calm: CALM, enlarge: ENLARGE, small: SMALL, soft: SOFT, finish: FINISH };
    const programs = Object.fromEntries(Object.entries(texts).map(([name, text]) => {
      const program = card.createProgram()!; card.attachShader(program, vertex); card.attachShader(program, compile(card.FRAGMENT_SHADER, text)); card.linkProgram(program);
      return [name, program];
    })) as Record<keyof typeof texts, WebGLProgram>;
    const places = Object.fromEntries(Object.entries(programs).map(([name, program]) => {
      if (!card.getProgramParameter(program, card.LINK_STATUS)) throw new Error(`Проход «${name}» не собран: ${card.getProgramInfoLog(program)}`);
      card.useProgram(program); card.uniform1i(card.getUniformLocation(program, 'T'), 0); card.uniform1i(card.getUniformLocation(program, 'B'), 1);
      return [name, { R: card.getUniformLocation(program, 'R'), D: card.getUniformLocation(program, 'D'), G: card.getUniformLocation(program, 'G'), C: card.getUniformLocation(program, 'C') }];
    })) as Record<keyof typeof texts, Record<'R' | 'D' | 'G' | 'C', WebGLUniformLocation | null>>;
    card.bindVertexArray(card.createVertexArray()); card.disable(card.BLEND); card.disable(card.DEPTH_TEST); card.disable(card.DITHER);
    const texture = (filter: number) => { const t = card.createTexture()!; card.bindTexture(card.TEXTURE_2D, t); for (const [key, value] of [[card.TEXTURE_MIN_FILTER, filter], [card.TEXTURE_MAG_FILTER, filter === card.NEAREST ? filter : card.LINEAR], [card.TEXTURE_WRAP_S, card.CLAMP_TO_EDGE], [card.TEXTURE_WRAP_T, card.CLAMP_TO_EDGE]]) card.texParameteri(card.TEXTURE_2D, key, value); return t; };
    const source = texture(card.NEAREST);
    const target = (name: string, width: number, height: number, filter: number = card.NEAREST): Target => {
      const old = sizes.get(name);
      if (old?.width === width && old.height === height) return old;
      if (old) { card.deleteTexture(old.texture); card.deleteFramebuffer(old.frame); }
      const t = texture(filter), frame = card.createFramebuffer()!;
      card.texStorage2D(card.TEXTURE_2D, filter === card.LINEAR_MIPMAP_LINEAR ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1, card.RGBA8, width, height);
      card.bindFramebuffer(card.FRAMEBUFFER, frame); card.framebufferTexture2D(card.FRAMEBUFFER, card.COLOR_ATTACHMENT0, card.TEXTURE_2D, t, 0);
      const made = { texture: t, frame, width, height }; sizes.set(name, made); return made;
    };
    const pass = (name: keyof typeof texts, from: WebGLTexture, to: Target | null, part: Rect, grade?: Light, around?: WebGLTexture) => {
      const width = to?.width ?? canvas.width, height = to?.height ?? canvas.height, place = places[name];
      card.useProgram(programs[name]);
      card.activeTexture(card.TEXTURE1); card.bindTexture(card.TEXTURE_2D, around ?? from); card.activeTexture(card.TEXTURE0); card.bindTexture(card.TEXTURE_2D, from);
      card.uniform4f(place.R, part.x, part.y, part.width, part.height); card.uniform2f(place.D, width, height);
      card.uniform4f(place.G, grade?.black ?? 0, grade?.white ?? 1, grade?.gamma ?? 1, grade ? 1 : 0); card.uniform3f(place.C, ...(grade?.tint ?? [1, 1, 1]) as [number, number, number]);
      card.bindFramebuffer(card.FRAMEBUFFER, to?.frame ?? null); card.viewport(0, 0, width, height); card.drawArrays(card.TRIANGLES, 0, 3);
    };
    const paint = ({ x, y, width, height, from, to }: Part, grade?: Light) => {
      if (canvas.width !== to.width || canvas.height !== to.height) { canvas.width = to.width; canvas.height = to.height; }
      card.activeTexture(card.TEXTURE0); card.bindTexture(card.TEXTURE_2D, source);
      card.texImage2D(card.TEXTURE_2D, 0, card.RGBA8, card.RGBA, card.UNSIGNED_BYTE, taken as TexImageSource);
      const calm = target('calm', width, height), large = target('large', to.width, to.height);
      pass('calm', source, calm, { x: x % 8, y: y % 8, width, height }); pass('enlarge', calm.texture, large, from);
      if (!grade) return pass('finish', large.texture, null, from);
      const size = [Math.ceil(width / AROUND), Math.ceil(height / AROUND)] as const, small = target('small', ...size), soft = target('soft', ...size, card.LINEAR_MIPMAP_LINEAR);
      pass('small', calm.texture, small, from); pass('soft', small.texture, soft, from); card.bindTexture(card.TEXTURE_2D, soft.texture); card.generateMipmap(card.TEXTURE_2D); pass('finish', large.texture, null, from, grade, soft.texture);
    };
    // A flat picture has to come back as it was. Whatever is wrong with the card shows here and not in the finished video.
    picture.fillStyle = 'rgb(180,90,40)'; picture.fillRect(0, 0, 16, 16);
    paint({ x: 0, y: 0, width: 16, height: 16, from: { x: 2, y: 2, width: 12, height: 12 }, to: { x: 0, y: 0, width: 36, height: 36 } });
    const point = new Uint8Array(4); card.readPixels(18, 18, 1, 1, card.RGBA, card.UNSIGNED_BYTE, point);
    if (card.getError() || [180, 90, 40].some((v, i) => Math.abs(v - point[i]) > 3)) { dispose(); return null; }
    return {
      draw(sample, context, width, height, place, window, grade) {
        if (broken || card.isContextLost()) return false;
        try {
          const part = partOf(width, height, place, window);
          if (taken.width !== part.width || taken.height !== part.height) { taken.width = part.width; taken.height = part.height; }
          // At its own size, point for point: turning, mirroring and colours are the business of the sample, exactly as in the plain way.
          sample.draw(picture, -part.x, -part.y, width, height);
          paint(part, grade);
          if (card.isContextLost()) return false;
          context.drawImage(canvas, part.to.x, part.to.y);
          return true;
        } catch (error) { console.warn('Чёткая картинка:', error); broken = true; return false; }
      },
      dispose,
    };
  } catch (error) { console.warn('Чёткая картинка:', error); dispose(); return null; }
}
