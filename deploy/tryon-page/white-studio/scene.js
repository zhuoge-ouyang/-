import {initial,solve} from './rig.js'
import * as T from "three"
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
export const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,.75,.025,50),renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
const R=renderer,S=scene,pi=Math.PI,vec=(...v)=>new T.Vector3(...v)
let seed=31
function rand(){seed=seed*16807%2147483647;return seed/2147483647}
S.background=new T.Color(0xf6f5f4)
const mat=(color,o={})=>new T.MeshStandardMaterial({color,roughness:.82,...o})
function group(p,x=0,y=0,z=0){let g=new T.Group();p.add(g);g.position.set(x,y,z);return g}
let tag='上衣'
function mesh(p,geo,m,x=0,y=0,z=0){let a=new T.Mesh(geo,m);a.position.set(x,y,z);p.add(a);a.castShadow=a.receiveShadow=true;a.name=tag;return a}
const box=(p,m,x,y,z,w,h,d,r=0)=>mesh(p,r?new RoundedBoxGeometry(w,h,d,3,r):new T.BoxGeometry(w,h,d),m,x,y,z)
const orb=(p,m,x,y,z,a,b=a,c=a)=>{let o=mesh(p,new T.SphereGeometry(1,28,20),m,x,y,z);o.scale.set(a,b,c);return o}
function rod(p,m,a,b,r,s=r){let va=vec(...a),vb=vec(...b),dir=vb.clone().sub(va),o=mesh(p,new T.CylinderGeometry(s,r,dir.length(),24),m,...va.lerp(vb,.5).toArray());o.quaternion.setFromUnitVectors(vec(0,1,0),dir.normalize());return o}
function tex(w,h,fn){let c=document.createElement('canvas');c.width=w;c.height=h;let ctx=c.getContext('2d');fn(ctx,w,h);let t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;return t}
const soft=tex(256,256,c=>{let r=c.createRadialGradient(128,128,0,128,128,128);r.addColorStop(0,'#130e0ce0');r.addColorStop(.45,'#110b0955');r.addColorStop(1,'#100a0800');c.fillStyle=r;c.fillRect(0,0,256,256)})
function shade(p,x,z,w,d,opacity=.62,y=.003){let a=mesh(p,new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map:soft,transparent:true,opacity,depthWrite:false}),x,y,z);a.rotation.x=-pi/2;a.receiveShadow=a.castShadow=false;a.name='shadow'}
S.background=tex(512,512,ctx=>{let g=ctx.createRadialGradient(220,151,0,230,182,416);g.addColorStop(0,'#fffefd');g.addColorStop(.65,'#f5f3f2');g.addColorStop(1,'#eae7e5');ctx.fillStyle=g;ctx.fillRect(0,0,512,512)})
S.add(new T.HemisphereLight(0xfffaff,0xf1e6e2,1.49))
function light(color,i,x,y,z){let l=new T.DirectionalLight(color,i);l.position.set(x,y,z);S.add(l);return l}
const keyLight=light(0xfff9f2,1.63,-4,5,3.2);light(0xe3ebff,.32,3,2,1);light(0xfff5ee,.65,1,2,-3)
const skin=mat(0xdba487),lips=mat(0xb96d64),ink=mat(0x382525),hair=mat(0x231f20,{roughness:.51}),black=mat(0x232326,{side:T.DoubleSide}),shoe=mat(0x18181a,{roughness:.29}),shirt=mat(0xe7e4e2,{side:T.DoubleSide}),warm=mat(0xc38469)
function surface(p,m,n,h,fn,wrap=false){
let pos=[],idx=[]
let stride=wrap?n:n+1
for(let j=0;j<=h;j++)for(let i=0;i<stride;i++){
pos.push(...fn(i/n,j/h))
let a=j*stride+i,b=j*stride+(i+1)%stride
if(j&&(wrap||i<n))idx.push(a-stride,b-stride,b,b,a,a-stride)}
let geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals();return mesh(p,geo,m)}
const {sin,cos,pow,abs,sqrt,exp,max,min}=Math
const mix=(a,b,t)=>a*(1-t)+b*t,cl=t=>min(1,max(0,t)),sm=t=>cl(t)**2*(3-2*cl(t)),bell=(v,w)=>exp(-((v/w)**2))
function spline(rows,t){
let v=cl(t)*(rows.length-1),i=Math.floor(v),f=v-i,get=i=>rows[max(0,min(rows.length-1,i))]
return rows[i].map((a,k)=>{let b=get(i+1)[k],d=(b-get(i-1)[k])*.5,e=(get(i+2)[k]-a)*.5;return a+f*(d+f*(3*(b-a)-2*d-e+f*(2*(a-b)+d+e)))})}
function shape(p,m,rows,edit,n=56,h=rows.length*4){
return surface(p,m,n,h,(u,v)=>{let [y,w,d,cx=0,cz=0]=spline(rows.map(([y,w,d,x=0,z=0])=>[y,w,d,x,z]),v),a=u*pi*2,x=w*sin(a),z=d*cos(a)
let [X,Y,Z]=edit?edit(x,y,z,a,v):[x,y,z];return[X+cx,Y,Z+cz]},true)}
function strand(p,m,pts,r=.001){
let c=new T.CatmullRomCurve3(pts.map(v=>vec(...v)));return mesh(p,new T.TubeGeometry(c,14,r,6,false),m)}
const pearl=mat(0xd0b895,{metalness:.35,roughness:.28})
function face(p,pose){
tag='头部'
let head=group(p,.002,.147,.018)
let rows=[[-.017,.003,.007,0,.05],[-.013,.023,.027,0,.043],[0,.042,.049,0,.021],[.023,.058,.063,0,.01],[.049,.067,.079,0,-.003],[.07,.071,.085,0,-.008],[.09,.071,.088,0,-.012],[.122,.072,.087,0,-.012],[.15,.064,.075,0,-.014],[.173,.046,.053,0,-.015],[.185,.003,.01,0,-.015]]
shape(head,skin,rows,(x,y,z,a)=>{
let k=abs(x),d=0
d+=.018*bell(x,.011)*bell(y-.052,.013)+.01*bell(x,.009)*bell(y-.066,.023)+.006*bell(x,.017)*bell(y-.046,.005)
d+=.006*bell(k-.036,.022)*bell(y-.055,.019)-.005*bell(k-.031,.017)*bell(y-.078,.01)+.005*bell(k-.031,.021)*bell(y-.092,.009)
d+=.006*bell(x,.023)*bell(y-.024,.012)+.003*bell(x,.014)*bell(y+.004,.009)
return [x,y,z+max(0,cos(a))*d]},112,92)
for(let k of [-1,1]){
orb(head,skin,k*.069,.058,-.008,.009,.022,.012)
orb(head,pearl,k*.072,.038,-.002,.0045)
let eye=group(head,k*.0305,.077,.0661);eye.rotation.y=k*.47
surface(eye,mat(0xf2e2d7,{side:T.DoubleSide}),24,6,(u,v)=>[(u-.5)*.03,(v-.45)*.0086*sin(pi*u)+k*(u-.5)*.003,.0015*sin(pi*u)-.001])
orb(eye,ink,0,0,.0009,.0043,.0041,.0013)
orb(eye,shirt,-.0015,.0014,.0022,.0007)
strand(eye,ink,[[-k*.015,-.0015,-.001],[0,.004,.001],[k*.011,.003,.0005],[k*.016,.002,-.001]],.00087)
strand(eye,ink,[[-k*.017,.014,.009],[-k*.004,.016,.008],[k*.008,.017,.004],[k*.02,.013,-.001]],.00145)
orb(head,warm,k*.007,.045,.087,.0022,.001,.0018)}
for(let k of [-1,1]){let o=orb(head,lips,k*.007,.026,.078,.012,.0027,.0027);o.rotation.z=-.15*k;o.rotation.y=.225*k}
orb(head,lips,0,.022,.078,.015,.0032,.0024)
strand(head,mat(0x8f504b),[[-.017,.024,.0755],[0,.024,.0804],[.017,.024,.0755]],.00055)
const hpoint=(u,t)=>{
let a=u*pi*2,sa=sin(a),ca=cos(a)
let line=sm((ca-.27)/.45)
let b=min(1,t/.56)*pi*.5,r=sin(b),tail=sm((t-.56)/.44)
let w=.0815+.001*sin(31*a+.8*t),dep=.103+.0007*cos(a*31-t)
let x=w*sa*r*(1+.066*tail),z=-.012+dep*r*ca-.015*tail
let y=.088+.111*cos(b)-.108*tail+.106*tail*line
let f=sm(t/.56)*line
y+=f*(.043-.005*cos(a*7))
x+=Math.tanh(6*sa)*sm((t-.25)/.75)*.018*sm((ca-.14)/.45)
z-=.016*sm((t-.42)/.58)*line
return [x,y,z]}
hair.side=T.DoubleSide
surface(head,hair,160,46,(u,t)=>hpoint(1-u,t))
for(let j=0;j<44;j++){let u=(j+.3)/44;strand(head,j%3?hair:mat(0x352c29),Array.from({length:11},(_,i)=>hpoint(u,i/10)),.00074)}
strand(head,warm,[[0,.177,-.072],[0,.199,-.012],[0,.184,.045],[0,.13,.091]],.00075)
return head}
function tube(parent,m,arm){
const N=36,H=54,mesh=surface(parent,m,N,H,()=>[0,0,0],true),geo=mesh.geometry
const radii=arm?[.002,.034,.051,.049,.044,.043,.043,.041,.033,.033,.001]:[.002,.078,.094,.083,.061,.052,.052,.059,.046,.034,.029,.002]
const ring=[]
for(let j=0;j<=H;j++){
let t=j/H,r=spline(radii.map(v=>[v]),t)[0],row=[]
for(let i=0;i<N;i++){
let u=i/N,a=u*2*pi,F=arm?1+.018*sin(19*u+14*t)+.032*sin(125*t+5*sin(u*6))*sm((t-.49)*4):1
row.push([cos(a)*r*F,sin(a)*r*F])}
ring.push(row)}
return ({A,B,C},pants=true)=>{
let d=B.clone().sub(A).normalize(),e=C.clone().sub(B).normalize()
let P=(p,v,dist)=>p.clone().addScaledVector(v,dist)
let path=arm?[P(A,d,-.046),P(A,d,-.032),A,P(A,d,.125),P(B,d,-.053),B,P(B,e,.049),P(B,e,.123),P(C,e,-.048),C,P(C,e,.006)]:[P(A,d,-.064),P(A,d,-.028),P(A,d,.051),P(A,d,.21),P(B,d,-.092),B,P(B,e,.063),P(B,e,.135),P(B,e,.245),P(C,e,-.075),C,P(C,e,.038)]
let curve=new T.CatmullRomCurve3(path),pos=geo.attributes.position
let norm=vec(1,0,0)
for(let j=0;j<=H;j++){
let t=j/H,p=curve.getPoint(t),dir=curve.getTangent(t)
norm.projectOnPlane(dir)
if(norm.length()<.01)norm=vec(0,0,1).cross(dir)
norm.normalize()
let bin=dir.clone().cross(norm)
for(let i=0;i<N;i++){
let [a,b]=ring[j][i];if(!arm&&!pants){let scale=.01+.99*sm((t-.20)/.155);a*=scale;b*=scale}
pos.setXYZ(j*N+i,p.x+a*norm.x+b*bin.x,p.y+a*norm.y+b*bin.y,p.z+a*norm.z+b*bin.z)}}
pos.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere()}
}
function arm(top,k){
tag='上衣';let sleeve=tube(top,shirt,true)
tag='手部';let hand=group(top)
shape(hand,skin,[[-.096,.011,.027],[-.075,.017,.035],[-.043,.018,.034],[-.013,.016,.026],[.013,.016,.025]])
const fingers=[]
for(let j=0;j<4;j++){let z=(j-1.5)*.016,len=[.053,.069,.077,.067][j],joint=group(hand,0,-.081,z)
orb(joint,skin,0,-len*.21,0,.008,len*.34,.008)
let tip=group(joint,0,-len*.47,0);orb(tip,skin,0,-len*.22,0,.0074,len*.31,.0076);fingers.push([joint,tip])}
let thumb=orb(hand,skin,-.013*k,-.056,.035,.011,.04,.012);thumb.rotation.x=-.41;thumb.rotation.z=-k*.29
return (ch,o)=>{
sleeve(ch);hand.position.copy(ch.C)
let e=ch.C.clone().sub(ch.B).normalize()
// Default to fingers up beside the head. Any deliberate wrist bend takes priority.
let near=(1-sm((ch.C.distanceTo(vec(0,.217,.021))-.135)/.12))*(1-sm(Math.hypot(o.pitch,o.bend)/28))
if(near>0)e.lerp(vec(-k*.10,.99,.13),near).normalize()
hand.quaternion.setFromUnitVectors(vec(0,-1,0),e)
hand.rotateX(o.pitch*pi/180);hand.rotateZ(o.bend*pi/180);hand.rotateY(o.twist*pi/180)
fingers.forEach(([j,t],i)=>{j.rotation.z=-k*(.07+o.curl*.012);j.rotation.x=(1.5-i)*(.03+o.fan*.002);t.rotation.z=-k*(.02+o.curl*.015)})
}}
function leg(g,k){
tag='腿部';let stretch=mat(0x252527,{side:T.DoubleSide}),paint=tube(g,skin,false),limb=g.children.at(-1)
tag='鞋履';let pivot=group(g),foot=group(pivot,0,-.08,0),ground=group(g)
let ff=group(foot);ff.rotation.x=pi/2
shape(ff,shoe,[[-.064,.001,.001,0,-.068],[-.054,.035,.041,0,-.071],[-.012,.04,.039,0,-.068],[.051,.04,.028,0,-.042],[.106,.049,.026,0,-.029],[.159,.046,.021,0,-.024],[.191,.035,.017,0,-.022],[.199,.005,.008,0,-.021]])
orb(foot,skin,0,.066,.044,.036,.027,.081).rotation.x=.37
box(foot,shoe,0,.021,-.028,.059,.042,.05,.007)
shade(ground,0,.068,.217,.412,.84);shade(ground,0,.128,.14,.2,.86);shade(ground,0,-.025,.12,.105,.8)
return(ch,o,pants)=>{
paint(ch,pants);limb.material=pants?stretch:skin
pivot.position.copy(ch.C);pivot.rotation.set(o.pitch*pi/180,o.yaw*pi/180,0,'YXZ')
let minY=.08*cos(pivot.rotation.x)+max(.19*sin(pivot.rotation.x),-.06*sin(pivot.rotation.x))
pivot.position.y=max(minY,pivot.position.y)
ground.position.set(ch.C.x,0,ch.C.z);ground.rotation.y=pivot.rotation.y
ground.children.forEach((m,i)=>m.material.opacity=(i===0?.8:.86)*exp(-max(0,pivot.position.y-.08)*15))
}}
function skirt(g){
tag='长裙'
const N=104,H=48,rows=[[.211,.21,.151],[.38,.206,.151],[.59,.202,.146],[.8,.195,.139],[.933,.186,.131],[1,.163,.108],[1.063,.139,.098],[1.129,.127,.088]]
const fabric=surface(g,black,N,H,()=>[0,0,0]),pos=fabric.geometry.attributes.position
const waist=shape(g,black,[[.845,.02,.025],[.874,.104,.093],[.923,.17,.123],[.973,.174,.124],[1.055,.151,.104],[1.12,.13,.093]])
const pat=[]
for(let j=0;j<=H;j++){
let [y,w,d]=spline(rows,j/H),fall=sm((.924-y)/.67),slit=sm((.829-y)/.32),row=[]
for(let i=0;i<=N;i++){
let a=-.70+.39*slit+i/N*(2*pi-.78*slit),fold=1+(.012+.055*fall)*(.55*sin(a*11+y*2)+.44*cos(a*15-y*3)+.2*sin(7*a-y*6))
row.push([sin(a)*fold,cos(a)*fold,fall*.012*sin(a*4+.6)+.035*fall*cos(a+1)])}
pat.push({y,w,d,fall,row})}
return(r,pants)=>{
waist.position.copy(r.hip);waist.position.y-=.98
waist.visible=pants;fabric.visible=!pants
if(pants)return
for(let j=0;j<=H;j++){
let {y,w,d,fall,row}=pat[j]
let f=cl((.98-y)/.9),point=({A,B,C})=>f<.5?A.clone().lerp(B,f*2):B.clone().lerp(C,(f-.5)*2)
let l=point(r.chains.rF),h=point(r.chains.lF),dx=h.x-l.x,dz=h.z-l.z,sx=(l.x+h.x)/2,sz=(l.z+h.z)/2
let drop=r.hip.y-.98
for(let i=0;i<=N;i++){
let [a,b,hem]=row[i]
let x=sx+(w+fall*.012+max(0,abs(dx)-.22)*.5)*a
let z=sz+(d+.33*abs(dz))*b+.36*dz*a
let yy=y+drop*(1-f)+hem+max(0,l.y-h.y)*max(0,-a)*f+max(0,h.y-l.y)*max(0,a)*f
pos.setXYZ(j*(N+1)+i,x,max(.02,yy),z)
}}
pos.needsUpdate=true;fabric.geometry.computeVertexNormals();fabric.geometry.computeBoundingSphere()
}}
function build(){
let g=group(S),top=group(g)
tag='上衣'
shape(top,shirt,[[-.427,.174,.133],[-.416,.173,.132],[-.365,.149,.114],[-.306,.137,.101],[-.249,.141,.102],[-.174,.16,.116],[-.121,.168,.122],[-.06,.169,.104],[-.021,.184,.089],[.011,.165,.077],[.029,.115,.067],[.037,.086,.059]],(x,y,z,a)=>{
let f=(.003*sin(a*8+3*y)+.002*sin(14*a-y*5))*sm(-y*4)+.003*sin(75*y+19*x)*bell(y+.363,.082)
return[x+f*sin(a),y+.006*cos(3*a)*sm(-y*5),z+f*cos(a)+.018*bell(y+.128,.08)*max(0,cos(a))]},86,64)
tag='颈部';shape(top,skin,[[.006,.113,.074],[.033,.09,.061],[.055,.058,.05],[.097,.046,.046],[.145,.046,.047,0,.007],[.186,.051,.048,0,.01]])
let head=face(top,0),ls=arm(top,1),rs=arm(top,-1),lf=leg(g,1),rf=leg(g,-1),dress=skirt(g)
shade(g,0,0,1.1,.87,.31);shade(g,.32,-.16,1.53,.59,.17)
const clay=mat(0xcac5bf,{side:T.DoubleSide,roughness:.88})
head.children.slice(1).forEach(c=>c.visible=false)
const cranium=head.children[0];cranium.scale.set(1.04,1.025,1.03)
g.traverse(c=>{if(c.isMesh&&c.name!=='shadow')c.material=clay})
let prev
return s=>{
let ang=(s.light??-51)*pi/180;keyLight.position.set(sin(ang)*4.6,4,cos(ang)*4.6)

g.rotation.y=s.turn*pi/180
let k=JSON.stringify(s.rig||s.pose)
if(prev===k)return
let f={...(s.rig||initial(s.pose)),pants:true},r=solve(f)
top.position.copy(r.top);top.quaternion.copy(r.q);head.quaternion.copy(r.headQ)
ls(r.chains.lW,f.lW);rs(r.chains.rW,f.rW);lf(r.chains.lF,f.lF,f.pants);rf(r.chains.rF,f.rF,f.pants);dress(r,f.pants)
g.traverse(c=>{if(c.isMesh&&c.name!=='shadow')c.material=clay});prev=k
}}
const animate=build()
export function stage(s){
animate(s)
let a=s.angle*pi/180,ar=s.ratio;camera.position.set(Math.sin(a)*s.dist,s.high,Math.cos(a)*s.dist)
camera.lookAt(0,s.aim,0);camera.aspect=ar;camera.fov=360/pi*Math.atan(18/Math.max(1,ar)/s.mm);camera.setViewOffset(ar*1000,1000,-s.shift*ar*10,0,ar*1000,1000);camera.updateProjectionMatrix();camera.updateMatrixWorld()
}
export function render(s,h){stage(s);if(R.domElement.width!==Math.round(h*s.ratio)||R.domElement.height!==h)R.setSize(Math.round(h*s.ratio),h,false);R.render(S,camera)}
// Render a flat ID pass so labels describe only unoccluded geometry.
const labels=['头部','上衣','长裙','鞋履','手部','颈部','腿部']
const colors=labels.map((n,i)=>new T.MeshBasicMaterial({side:T.DoubleSide,color:new T.Color((i+1)/255,0,0)})),rt=new T.WebGLRenderTarget(144,192)
export function visible(s){
stage(s)
const h=220,w=Math.round(h*s.ratio);rt.setSize(w,h)
let data=new Uint8Array(w*h*4),prev=[],bg=S.background;S.background=new T.Color(0)
S.traverseVisible(o=>{if(!o.isMesh)return;prev.push([o,o.material]);if(o.name==='shadow')o.visible=false;else o.material=colors[labels.indexOf(o.name)]||colors.at(-1)})
R.setRenderTarget(rt);R.render(S,camera);R.readRenderTargetPixels(rt,0,0,w,h,data);R.setRenderTarget(null)
prev.forEach(([o,m])=>{o.material=m;o.visible=true});S.background=bg
let stats={}
function add(n,x,y){let v=stats[n]||={size:0,x:0,y:0,l:w,r:0,t:h,b:0};v.size++;v.x+=x;v.y+=y;v.l=Math.min(v.l,x);v.r=Math.max(v.r,x);v.t=Math.min(v.t,y);v.b=Math.max(v.b,y)}
for(let i=0;i<w*h;i++){let id=data[4*i],x=i%w,y=h-1-Math.floor(i/w);if(!id||id>labels.length)continue
add(labels[id-1],x,y);if(id<=7)add('人',x,y)}
for(let [n,v] of Object.entries(stats)){
if(v.size<14){delete stats[n];continue}
v.x=v.x/v.size/w;v.y=v.y/v.size/h;v.p=v.size/(w*h);v.height=(v.b-v.t+1)/h;v.top=v.t===0;v.bottom=v.b===h-1;v.side=!v.l||v.r===w-1}
return stats}
