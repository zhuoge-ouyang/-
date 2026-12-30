// 假人的姿势：把「坐着、跷腿、左手托腮、看镜头」这样的说法换成甲方假人的关节。关节怎么解算都在她的 rig.js 里，这里只定手脚落在哪。
// 说法有哪些由 core.js 的 CP_KIND、CP_LEGS、CP_HANDS 规定，这里每一个都要有对应的摆法。
// 她的假人高 1.8 米，单位厘米，面朝 +z，自己的左边是 +x；骨盆低于 43 厘米她的算法不让放，坐地上、蹲着就把整个假人往下沉，脚在假人里相应抬高。
import {Vector3 as V} from 'three'
import {initial,solve} from './rig.js'
import {cpTurn,cpAz,cpDir} from './core.js'
const rad=Math.PI/180,TALL=1.8,Y=new V(0,1,0),clamp=(v,l,h)=>Math.max(l,Math.min(h,v)),LOW=44

// ---------- 腿和重心 ----------
// hip 是骨盆离地多高、前后偏多少；g 是脚下的地面在假人里有多高（沉下去的时候大于 0）
const foot=(f,a,x,y,z,o={})=>Object.assign(f[a+'F'],{x,y,z,spin:0,yaw:0,pitch:0,...o})
const LEGS={
stand:{hip:98,easy(){},
apart(f){foot(f,'l',26,8,2,{yaw:20});foot(f,'r',-25,8,-3,{yaw:-20});f.hip.x=0},
cross(f){foot(f,'l',-4,8,14,{yaw:6});foot(f,'r',5,8,-4,{yaw:-20});f.hip.x=-2}},
walk:{hip:95,easy(){}},
lean:{hip:92,chest:-6,
easy(f){foot(f,'l',13,8,33,{yaw:12});foot(f,'r',-11,8,24,{yaw:-14})},
cross(f){foot(f,'l',-9,8,38,{yaw:-2});foot(f,'r',7,8,25,{yaw:-20})}},
sit:{chest:4,
down(f){foot(f,'l',14,8,47,{yaw:10});foot(f,'r',-12,8,41,{yaw:-10})},
cross(f){foot(f,'l',4,8,45,{yaw:4});foot(f,'r',16,33,60,{yaw:14,pitch:22});return {r:[.12,1,.2]}},
out(f){foot(f,'l',-3,8,72,{yaw:4,pitch:-22});foot(f,'r',6,8,64,{yaw:-8,pitch:-18});return {l:[.05,1,0],r:[-.05,1,0]}},
apart(f){foot(f,'l',34,8,38,{yaw:32});foot(f,'r',-34,8,36,{yaw:-32});return {l:[.7,.5,.5],r:[-.7,.5,.5]}}},
crouch:{hip:31,back:-9,chest:19,
squat(f,g){foot(f,'l',14,g+8,5,{yaw:18});foot(f,'r',-13,g+12,-4,{yaw:-18,pitch:24})},
kneel(f,g){foot(f,'l',13,g+8,35,{yaw:8});foot(f,'r',-12,g+13,-14,{yaw:-4,pitch:62});return {r:[-.1,-1,.6]}}},
floor:{hip:13,chest:6,
cross(f,g){foot(f,'l',-15,g+8,29,{yaw:-55,pitch:14});foot(f,'r',15,g+8,40,{yaw:55,pitch:14});return {l:[1,.32,.3],r:[-1,.32,.3]}},
side(f,g){foot(f,'l',-31,g+8,16,{yaw:-70,pitch:30});foot(f,'r',-44,g+8,-4,{yaw:-78,pitch:30});return {l:[.35,.3,1],r:[-.2,.24,1]}},
hug(f,g){foot(f,'l',11,g+8,43,{yaw:6});foot(f,'r',-9,g+8,38,{yaw:-6});return {l:[.2,1,0],r:[-.2,1,0]}},
out(f,g){foot(f,'l',7,g+8,84,{yaw:12,pitch:-36});foot(f,'r',-6,g+8,79,{yaw:-10,pitch:-32});return {l:[.12,1,0],r:[-.12,1,0]}}}}
LEGS.crouch.kneel.hip=43
// 膝盖朝哪个方向（假人自己的左右、上下、前后），换成她那个「膝盖朝向」的度数
function knee(f,a,dir){f[a+'F'].spin=0;const c=solve(f).chains[a+'F'],want=new V(...dir).projectOnPlane(c.dir).normalize()
f[a+'F'].spin=Math.atan2(c.pole.clone().cross(want).dot(c.dir),c.pole.dot(want))/rad}

// ---------- 手 ----------
// 跟着上身走的位置：相对肩线，厘米，x 往身体外侧为正，连同手掌朝向
const NEAR={
down:{x:22,y:-54,z:8,twist:-20,curl:10},pocket:{x:19,y:-46,z:7,twist:-60,curl:55},waist:{x:19,y:-34,z:8,twist:-46,curl:26},
fold:{x:-9,y:-19,z:20,twist:-42,spin:8,curl:10},chest:{x:1,y:-11,z:17,twist:-50,curl:18},button:{x:3,y:-25,z:21,twist:-70,curl:38},
collar:{x:6,y:-6,z:15,twist:-30,curl:42},neck:{x:9,y:4,z:9,twist:-20,curl:30},cheek:{x:11,y:4,z:12,twist:-10,curl:42},hair:{x:11,y:15,z:7,spin:-5,pitch:45,twist:30,bend:-31,curl:8},
head:{x:12,y:38,z:5,spin:-7,bend:-25,curl:14},back:{x:7,y:-39,z:-15,twist:40,curl:30},hold:{x:15,y:-20,z:36,twist:-80,curl:48}}
function place(f,a,P){const r=solve(f),v=P.clone().sub(r.top).applyQuaternion(r.q.clone().invert()),k=a==='l'?1:-1,far=v.distanceTo(new V(k*.163,-.012,0));Object.assign(f[a+'W'],{x:v.x*100,y:v.y*100,z:v.z*100});return far}
// 撑着、搭着的位置跟着腿和地面走。够不着的话上身往前俯一点，俯到头还够不着就尽量伸过去
function hand(f,a,where,{g=0,reach,hug}){
const k=a==='l'?1:-1,w=f[a+'W'];Object.assign(w,{spin:0,pitch:0,bend:0,twist:-k*20,curl:14,fan:6})
if(NEAR[where]){const n=NEAR[where];Object.assign(w,n);for(const p of ['x','twist','spin','bend'])if(n[p]!==undefined)w[p]=k*n[p];return}
const spot=()=>{const r=solve(f),K=r.pts[a+'K'],h=r.hip
if(where==='knee'&&hug)return K.clone().lerp(r.pts[a+'F'],.3).add(new V(-k*.1,0,.085))
return where==='knee'?K.clone().lerp(h,.2).add(new V(-k*.01,.07,0)):where==='thigh'?K.clone().lerp(h.clone().add(new V(k*.09,0,0)),.42).add(new V(0,.095,0)):where==='seat'?h.clone().add(new V(k*.27,-.03,-.05)):where==='ground'?new V(h.x+k*.33,g/100+.06,h.z-.2):reach}
let far=place(f,a,spot());const top=f.chest.x+16
while(far>.53&&f.chest.x<top&&!/seat|ground/.test(where)){f.chest.x+=4;far=place(f,a,spot())}
if(where==='ground')Object.assign(w,{twist:-k*70,pitch:-38,curl:4,fan:40})
if(where==='seat')Object.assign(w,{twist:-k*60,pitch:-20,curl:20})}

// ---------- 整个人 ----------
// m：{ pose, legs, left, right, bend, lean }。seat 是座面离地多高（米），yaw、nod 是脸相对身体转多少、低多少，reach 是手要够的点（假人自己的坐标）
export function pose(m,{scale=1,yaw=0,nod=4,reach={}}={}){
const K=LEGS[m.pose],how=K[m.legs]?m.legs:Object.keys(K).find(k=>typeof K[k]==='function'),f=initial(m.pose==='walk'?1:0)
f.pants=true
const hip=m.pose==='sit'?((m.seat||.45)+.085)*100/scale:K[how].hip??K.hip,g=Math.max(0,LOW-hip)
f.hip.y=Math.max(LOW,hip);if(!/stand|walk/.test(m.pose))f.hip.x=0;f.hip.z=K.back||0
const bent=K[how](f,g)||{}
f.chest={x:(K.chest||0)+(m.bend||0),y:m.pose==='walk'?f.chest.y:0,z:0}
if(m.legs==='hug'&&m.pose==='floor')f.chest.x+=12
if(m.legs==='out'&&m.pose==='floor'&&!m.bend)f.chest.x=-9
if(m.pose==='floor'&&m.legs==='side')f.chest.z=m.right==='ground'?7:m.left==='ground'?-7:0
if(m.lean==='l'||m.lean==='r'){const k=m.lean==='l'?1:-1;f.chest.x=m.bend||0;f.chest.z=-k*7;f.hip.x=-k*2;foot(f,'l',9-k*5,8,k>0?6:14,{yaw:14});foot(f,'r',-9-k*5,8,k>0?14:6,{yaw:-14})}
for(const a in bent)knee(f,a,bent[a])
const tw=clamp(yaw*.28,-26,26);f.chest.y+=tw
f.head={x:clamp(nod-f.chest.x*Math.cos((yaw-tw)*rad)*.9,-38,38),y:clamp(yaw-f.chest.y,-76,76),z:0}
for(const a of ['l','r'])hand(f,a,a==='l'?m.left:m.right,{g,reach:reach[a],hug:m.pose==='floor'&&m.legs==='hug'})
if(m.left==='fold'&&m.right==='fold'){Object.assign(f.lW,{x:-8,y:-19,z:20,twist:-38,spin:8});Object.assign(f.rW,{x:9,y:-12,z:17,twist:50,spin:-8})}
if(m.pose==='walk')for(const [a,b] of [['l','left'],['r','right']])if(m[b]==='down')f[a+'W']={...initial(1)[a+'W']}
return {rig:f,lift:-g/100*scale}}

// 关节在人体坐标里的位置（米，面朝 -y），core.js 推机位、写提示词都从这里读
export function bones(rig,lift=0,scale=1){
const r=solve(rig),out=v=>[v.x*scale,-v.z*scale,v.y*scale+lift],two=k=>[out(r.pts['r'+k]),out(r.pts['l'+k])],tip=k=>[k('r'),k('l')]
const skull=(x,y,z)=>new V(x,y,z).applyQuaternion(r.headQ).add(new V(.002,.147,.018)).applyQuaternion(r.q).add(r.top),face=new V(0,0,1).applyQuaternion(r.headQ).applyQuaternion(r.q)
return {H:out(skull(0,.088,.008)),T:out(skull(0,.2,-.015)),C:out(skull(0,-.012,.036)),F:[face.x,-face.z,face.y],
S:two('S'),E:two('E'),W:two('W'),G:tip(a=>{const w=r.pts[a+'W'],e=r.pts[a+'E'];return out(w.clone().add(w.clone().sub(e).normalize().multiplyScalar(.08)))}),
P:tip(a=>out(r.hip.clone().add(new V(a==='l'?.089:-.089,0,0)))),K:two('K'),A:two('F')}}

// 手要碰的东西：离肩膀最近的那一点，落在表面上
function touch(scene,name,S){
const o=scene.items.find(o=>o.name===name),{x0,x1,y0,y1}=scene.room
if(!o){const q=scene.openings.find(o=>o.name===name);if(!q)return null;const at=clamp(q.wall==='left'||q.wall==='right'?S[1]:S[0],q.at-q.w/2+.05,q.at+q.w/2-.05),z=clamp(S[2]-.15,q.z+.1,q.z+q.h-.05);return q.wall==='back'?[at,y1-.04,z]:q.wall==='front'?[at,y0+.04,z]:q.wall==='left'?[x0+.04,at,z]:[x1-.04,at,z]}
const c=Math.cos(o.rot*rad),s=Math.sin(o.rot*rad),dx=S[0]-o.x,dy=S[1]-o.y,hu=o.w/2,hv=(o.shape==='round'?o.w:o.d)/2,u=clamp(dx*c+dy*s,.04-hu,hu-.04),v=clamp(dy*c-dx*s,.04-hv,hv-.04),z=clamp(S[2]-.25,o.z+.05,o.z+o.h+.02)
return [o.x+u*c-v*s,o.y+u*s+v*c,z]}

// 把一个姿势穿到假人身上。eye 是相机的位置，看镜头的脸按它转；还没定相机时先朝 az 那个方向看
export function dress(scene,m,eye=null,az=0){
const scale=(scene.subject.height||TALL)/TALL,opt={scale,yaw:0,nod:m.nod??4,reach:{}},c=Math.cos(m.turn*rad),s=Math.sin(m.turn*rad)
const held=()=>Object.fromEntries([['left','l'],['right','r']].map(([k,a])=>[k,m[k]?.[0]==='@'&&!opt.reach[a]?'down':m[k]]))      // 要碰东西的手，不知道碰哪、够不着的，先垂着
let {rig,lift}=pose({...m,...held()},opt),b=bones(rig,lift,scale)
const world=v=>[m.x+v[0]*c-v[1]*s,m.y+v[0]*s+v[1]*c,v[2]],H=world(b.H)
let to=m.look==='camera'?(eye?[eye.x,eye.y,eye.z]:[H[0]+cpDir(az)[0]*3,H[1]+cpDir(az)[1]*3,H[2]]):typeof m.look==='number'?m.look:null
if(typeof m.look==='string'&&m.look[0]==='@'){const o=[...scene.items,...scene.openings].find(o=>o.name===m.look.slice(1));to=o&&o.x!==undefined?[o.x,o.y,o.z+o.h*.6]:o?touch(scene,o.name,H):null}
if(Array.isArray(to)){const dx=to[0]-H[0],dy=to[1]-H[1],l=Math.hypot(dx,dy);to=l>.05?cpAz(dx,dy):null;if(m.look==='camera'||m.nod===null||m.nod===undefined)opt.nod=clamp(Math.atan2(H[2]-(m.look==='camera'?eye?eye.z:H[2]:H[2]-.2*l),l)/rad,-26,30)}
if(to!==null){const yaw=cpTurn(to-m.turn);opt.yaw=clamp(yaw,-102,102)}
for(const [a,k,i] of [['l','left',1],['r','right',0]])if(m[k]&&m[k][0]==='@'){
const P=touch(scene,m[k].slice(1),world(b.S[i]));if(!P)continue
const x=P[0]-m.x,y=P[1]-m.y,p=new V((x*c+y*s)/scale,(P[2]-lift)/scale,-(y*c-x*s)/scale)
if(Math.hypot(...P.map((n,j)=>n-world(b.S[i])[j]))<.95)opt.reach[a]=p}
;({rig,lift}=pose({...m,...held()},opt));b=bones(rig,lift,scale)
return {...m,rig,lift,scale,bones:b}}
