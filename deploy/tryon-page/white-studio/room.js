// 假人站在哪：纯白的棚里，或者还原出来的主图场景里。甲方的三维画面 scene.js 原样引用，这里只往她的场景里添东西、挪假人的位置。
// s 是她那套取景参数，另外多了几项：where 在哪拍（white / room）、x y 人在房间里的位置、lift 假人往下沉多少、px pz 相机绕着转的点偏离人多少（跟着人转）、
// kind seat lean on 是什么姿势、座面多高、靠在哪一侧、坐的靠的是什么（on 是空的，就临时放一只方凳或一个台子）。
import * as T from 'three'
import {Reflector} from 'three/examples/jsm/objects/Reflector.js'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {scene,camera,renderer,render,stage} from './scene.js'
import {describe} from './prompt.js'
import {cpParts,cpBackdrop,cpRGB,cpDir,cpGlass} from './core.js'
const rad=Math.PI/180,Y=new T.Vector3(0,1,0)
const who=scene.children.find(o=>o.isGroup),inv={value:new T.Matrix4()}
let room=null

// ---------- 房间 ----------
// 站在全景的位置看得见的表面，直接取全景上那一点的颜色；看不见的墙和地用抠掉家具的底图补，家具背面用它的平均颜色
const VERT=`varying vec3 vP,vN;uniform mat4 inv;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=(inv*w).xyz;vN=normalize(mat3(inv)*mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}`
const FRAG=`precision highp float;precision highp sampler2D;
uniform sampler2D pano,deep,mask,fill;uniform vec3 C,tint,L;uniform float tall;uniform bool item;uniform vec2 ds;varying vec3 vP,vN;
void main(){vec3 d=vP-C;float l=length(d),lon=fract(.5+atan(d.x,-d.z)/6.283185307),lat=.5-asin(clamp(d.y/l,-1.,1.))/tall;
vec2 b=floor(vec2(lon,lat)*ds-.5);float m=0.;
for(int j=0;j<2;j++)for(int i=0;i<2;i++){vec2 c=b+vec2(float(i),float(j));c.x=mod(c.x+ds.x,ds.x);c.y=clamp(c.y,0.,ds.y-1.);m=max(m,texelFetch(deep,ivec2(c),0).r);}
bool hid=l>m*1.03+.05;vec3 col;
if(!item){bool k=texelFetch(mask,ivec2(clamp(vec2(lon,lat)*ds,vec2(0.),ds-1.)),0).r>.5;col=hid||k?textureLod(fill,vec2(lon,lat),0.).rgb:textureLod(pano,vec2(lon,lat),0.).rgb;}
else if(!hid)col=textureLod(pano,vec2(lon,lat),0.).rgb;
else col=tint*(.7+.34*max(0.,dot(normalize(vN),L)));
col=mix(pow(col*.9478672986+.0521327014,vec3(2.4)),col*.0773993808,vec3(lessThanEqual(col,vec3(.04045))));
gl_FragColor=vec4(col,1.);
#include <colorspace_fragment>
}`
const data=(a,w,h,format,type,filter)=>{let t=new T.DataTexture(a,w,h,format,type);t.minFilter=t.magFilter=filter;t.wrapS=T.RepeatWrapping;t.wrapT=T.ClampToEdgeWrapping;t.needsUpdate=true;return t}
const drop=g=>{scene.remove(g);g.traverse(o=>{o.geometry?.dispose();if(o.material){for(let u of Object.values(o.material.uniforms||{}))u.value?.isTexture&&u.value.dispose();o.material.dispose()}o.dispose?.()})}
// set 是核对过的房间，pano 是全景的像素。实景还没画好时先拿白模全景顶上，房间照样能看
export function build(set,pano){
if(room)drop(room)
room=null;if(!set)return
const {x0,x1,y0,y1,h}=set.room,back=cpBackdrop(set,pano),[lx,ly]=cpDir(set.light.az),le=set.light.el*rad,W=x1-x0,D=y1-y0,mx=(x0+x1)/2,my=(y0+y1)/2,q=Math.PI/2
const base={pano:{value:data(new Uint8Array(pano.data.buffer),pano.w,pano.h,T.RGBAFormat,T.UnsignedByteType,T.LinearFilter)},deep:{value:data(back.depth,back.w,back.h,T.RedFormat,T.FloatType,T.NearestFilter)},
mask:{value:data(back.mask.map(v=>v*255),back.w,back.h,T.RedFormat,T.UnsignedByteType,T.NearestFilter)},ds:{value:new T.Vector2(back.w,back.h)},C:{value:new T.Vector3(pano.center[0],pano.center[2],-pano.center[1])},
tall:{value:2*Math.PI*pano.h/pano.w},L:{value:new T.Vector3(lx*Math.cos(le),Math.sin(le),-ly*Math.cos(le))},inv}
const paint=o=>new T.ShaderMaterial({uniforms:{...base,fill:{value:null},tint:{value:new T.Vector3()},item:{value:false},...o},vertexShader:VERT,fragmentShader:FRAG,side:T.DoubleSide})
const mirror=(p,w,h,x,y,z)=>{let m=new Reflector(new T.PlaneGeometry(w,h),{color:new T.Color(.5,.5,.5),textureWidth:Math.round(900*Math.min(1,w/h)),textureHeight:Math.round(900*Math.min(1,h/w)),clipBias:.002});m.position.set(x,y,z);p.add(m);return m}
room=new T.Group();scene.add(room)
const sides={floor:[W,D,[mx,0,-my],[-q,0,0]],ceiling:[W,D,[mx,h,-my],[q,0,0]],back:[W,h,[mx,h/2,-y1],[0,0,0]],front:[W,h,[mx,h/2,-y0],[0,2*q,0]],left:[D,h,[x0,h/2,-my],[0,q,0]],right:[D,h,[x1,h/2,-my],[0,-q,0]]}
for(const [k,[w,d,pos,rot]] of Object.entries(sides)){
const f=back.walls[k],m=new T.Mesh(new T.PlaneGeometry(w,d),paint({fill:{value:data(Uint8Array.from(f.data,(v,i)=>i%4===3?255:v),f.w,f.h,T.RGBAFormat,T.UnsignedByteType,T.LinearFilter)}}))
m.position.set(...pos);m.rotation.set(...rot);room.add(m)
// 镶在墙上的镜子
for(const o of set.openings)if(o.wall===k&&cpGlass(o))mirror(m,o.w-.06,o.h-.06,k==='back'?o.at-mx:k==='front'?mx-o.at:k==='left'?o.at-my:my-o.at,o.z+o.h/2-h/2,.01)}
for(const o of set.items){
const g=new T.Group(),m=paint({item:{value:true},tint:{value:new T.Vector3(...(back.tint[o.name]||cpRGB(o.color))).multiplyScalar(1/255)}})
g.position.set(o.x,o.z,-o.y);g.rotation.y=o.rot*rad;room.add(g)
for(const [x,y,z,w,d,high,shape] of cpParts(o)){
const p=new T.Mesh(shape==='ball'?new T.SphereGeometry(.5,40,28).scale(w,high,d):shape==='round'?new T.CylinderGeometry(w/2,w/2,high,48):new T.BoxGeometry(w,high,d),m)
p.position.set(x,z+high/2,-y);g.add(p)}
if(cpGlass(o))mirror(g,o.w-.06,o.h-.06,0,o.h/2,o.d/2+.004)}}

// ---------- 假人 ----------
// 她的假人藏起来的头发：在房间里把后脑勺涂深，AI 才分得清脸朝哪边
const wig=[];who.traverse(o=>{if(o.isMesh&&o.name==='头部'&&o.geometry.attributes.position.count===161*47)wig.push(o)})
const dark=new T.MeshStandardMaterial({color:0x4a3e37,roughness:.8,side:T.DoubleSide})
const feet=[];who.traverse(g=>{if(g.isGroup&&g.children.length===3&&g.children.every(m=>m.name==='shadow'))feet.push(g)})
// 整个假人往下沉的时候影子要留在地面上，脚下那一小块按离地高度重算
function ground(low,rig){
who.children.forEach(c=>{if(c.name==='shadow')c.position.y=.003-low})
feet.forEach((g,n)=>{g.position.y=-low;const f=rig?.[n?'rF':'lF'];if(low&&f)g.children.forEach((m,i)=>m.material.opacity=(i?.86:.8)*Math.exp(-Math.max(0,f.y/100+low-.08)*15))})}      // 她先建左脚、后建右脚
// 白色方凳和台子：白棚里坐着、靠着用的，和地面接触的地方有一圈影子
const white=new T.MeshStandardMaterial({color:0xf3f1ee,roughness:.7}),smoke=who.children.find(c=>c.name==='shadow').material.map
const thing=(w,h,d)=>{let g=new T.Group(),m=new T.Mesh(new RoundedBoxGeometry(w,h,d,3,.012),white),f=new T.Mesh(new T.PlaneGeometry(w*1.7,d*1.8),new T.MeshBasicMaterial({map:smoke,transparent:true,opacity:.5,depthWrite:false}));m.position.y=h/2;f.rotation.x=-Math.PI/2;f.position.y=.002;g.add(m,f);g.visible=false;who.parent.add(g);return g}
const stool=thing(.42,.45,.42),block=thing(1.3,.9,.5)
// 现场没有、要临时添的那件：给提示词用的叫法
export const prop=s=>s.on&&s.where!=='white'?'':s.kind==='sit'?'白色方凳':s.kind==='lean'&&s.where==='white'?'白色高台':''

// 相机绕着转的点，相对人的脚下，跟着人转
export function centre(s){const a=s.turn*rad,x=s.px||0,z=s.pz||0;return [x*Math.cos(a)+z*Math.sin(a),z*Math.cos(a)-x*Math.sin(a)]}
const inRoom=s=>s.where==='room'&&!!room
export function arrange(s){
const [cx,cz]=centre(s),k=s.scale||1,low=(s.lift||0)/k,here=inRoom(s)
who.position.set(-cx,s.lift||0,-cz);who.scale.setScalar(k);ground(low,s.rig)
wig.forEach(o=>{o.visible=here;o.material=dark;o.scale.set(1.06,1.05,1.05)})
const need=prop(s);stool.visible=need==='白色方凳';block.visible=need==='白色高台'
for(const [g,back] of [[stool,-.02],[block,-.4]])if(g.visible){g.rotation.y=s.turn*rad;g.position.set(back*Math.sin(s.turn*rad)-cx,0,back*Math.cos(s.turn*rad)-cz)}
if(room){room.visible=here;room.position.set(-s.x-cx,0,s.y-cz);room.updateMatrixWorld(true);inv.value.copy(room.matrixWorld).invert()}}
// 假人身上的一点（她的坐标）在三维画面里的位置：拖关节、画关节点用
export const spot=(v,s)=>v.clone().multiplyScalar(s.scale||1).applyAxisAngle(Y,s.turn*rad).add(who.position)

// ---------- 出画面 ----------
// 先让她把关节摆好，再挪位置，不然脚下的影子会被她重算一遍
export function draw(s,h){stage(s);arrange(s);render(s,h);return renderer.domElement}
// 她的取景说明只认得假人，数画面之前先把房间和凳子藏起来。她按人占画面多高分全身和远景，坐着蹲着的人本来就矮，不算远景
export function look(s){
stage(s);arrange(s);const all=[room,stool,block].filter(g=>g?.visible);all.forEach(g=>g.visible=false)
try{const d=describe(s),far='环境远景',full='全身照';return d.shot===far&&/sit|crouch|floor/.test(s.kind)&&d.v.人.height>.4?{...d,shot:full,prompts:d.prompts.map(t=>t.replace(far,full))}:d}finally{all.forEach(g=>g.visible=true)}}
// 站位剪影：人是白的，其余全黑。挡在人前面的家具照样挡着
const flat=[0,0xffffff].map(c=>new T.MeshBasicMaterial({color:c,side:T.DoubleSide}))
export function mask(s,h){
stage(s);arrange(s);const was=[],bg=scene.background;scene.background=new T.Color(0)
scene.traverseVisible(o=>{if(o.isMesh)was.push([o,o.material])})
const mine=new Set();who.traverse(o=>mine.add(o))
for(const [o] of was){if(o.name==='shadow'||o.material.transparent)o.visible=false;else o.material=flat[+mine.has(o)]}
render(s,h);for(const [o,m] of was){o.material=m;o.visible=true}scene.background=bg
return renderer.domElement}
export {camera}
