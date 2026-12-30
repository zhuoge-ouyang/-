import {Vector3 as V, Quaternion as Q,Euler} from 'three'
const rad=Math.PI/180,down=new V(0,-1,0),clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const rot=(a,b,c)=>new Q().setFromEuler(new Euler(a*rad,b*rad,c*rad,'YXZ'))
const toV=o=>new V(o.x,o.y,o.z).multiplyScalar(.01)
function xyz(x,y,z){return {x,y,z}}
export const keys={head:'头部',chest:'上身',hip:'骨盆',lS:'左肩',lE:'左肘',lW:'左手腕',rS:'右肩',rE:'右肘',rW:'右手腕',lK:'左膝',lF:'左脚踝',rK:'右膝',rF:'右脚踝'}
export function initial(p){
let f={head:xyz([2,1,-2,5][p],[-5,-13,20,8][p],[8,2,-5,2][p]),chest:xyz(0,p===1?-11:0,[-4,-2,3,-3][p]),hip:xyz([3,0,-3,1][p],[98,95,98,98][p],0),pants:false}
for(let a of ['l','r']){
let k=a==='l'?1:-1,b=p===2&&k===1,t=p===3&&k===-1,w=p===1
f[a+'S']={y:0,z:0}
f[a+'W']={...t?xyz(-11,15,9):b?xyz(18,-34,10):xyz(k*22,w?-51:-54,w?k*20+5:8),spin:t?5:0,pitch:t?45:0,twist:b?-40:t?-30:-k*20,bend:t?31:0,curl:8,fan:6}
f[a+'F']={...xyz(...(k<0?[[-18,8,21],[-11,8,34],[-11,8,-8],[-9,8,5]]:[[12,8,-9],[12,8,-30],[22,8,17],[5,8,26]])[p]),spin:0,yaw:k*(w?8:p===0&&k<0?45:16),pitch:0}}
return f}
export function fields(id){
if(id==='head'||id==='chest')return [['y','左右转动',id==='head'?85:55],['x',id==='head'?'抬头 / 低头':'后仰 / 前倾',id==='head'?38:50],['z','左右侧倾',id==='head'?38:42]]
if(id==='hip')return [['y','骨盆高度',100,43,'cm'],['x','左右移重心',36,undefined,'cm'],['z','前后移重心',40,undefined,'cm']]
if(id[1]==='S')return [['y','沉肩 / 提肩',4,-3,'cm'],['z','后展 / 前送',5,undefined,'cm']]
let arm='EW'.includes(id[1]),end='WF'.includes(id[1])
let loc=arm?[['x','手腕左右',73,undefined,'cm'],['y','手腕高度 · 相对肩线',54,-57,'cm'],['z','手腕前后',55,-46,'cm']]:[['x','脚踝左右',82,undefined,'cm'],['y','脚踝高度',132,8,'cm'],['z','脚踝前后',86,undefined,'cm']]
let bend=[['spin',arm?'手肘朝向':'膝盖朝向',180]]
return !end?[...bend,['flex',arm?'屈肘':'屈膝',arm?151:147,4],...loc]:[...loc,...bend,...arm?[['twist','手掌旋转',180],['bend','手腕侧弯',75],['pitch','手腕屈伸',75],['curl','手指弯曲',100,0,'%'],['fan','手指张开',100,0,'%']]:[['yaw','脚尖朝向',115],['pitch','脚尖俯仰',65,-40]]]
}
export const target=id=>id[1]==='E'?id[0]+'W':id[1]==='K'?id[0]+'F':id
export function mirror(f){
const b=structuredClone(f)
for(let h of ['head','chest']){b[h].y*=-1;b[h].z*=-1}
b.hip.x*=-1
for(let a of ['l','r'])for(let t of ['S','W','F']){
let v=b[(a==='l'?'r':'l')+t]={...f[a+t]}
for(let k of ['x','spin','yaw','twist','bend'])if(k in v)v[k]*=-1}
return b}
function ik(A,end,arm,k,o){
let l=arm?.291:.47,h=arm?.258:.46,dir=end.clone().sub(A),dist=clamp(dir.length(),arm?.14:.267,l+h-.0004)
if(dir.length()<.0001)dir.set(0,-1,0);dir.normalize()
const C=A.clone().addScaledVector(dir,dist)
let ref=arm?new V(k*.84,-1,-1+1.88*clamp((dir.y+.55)/.95,0,1)):new V(k*.1,0,1)
if(arm&&dir.y<-.865)ref.lerp(new V(k*.36,-.5,-1),clamp((-dir.y-.865)/.11,0,1))
let pole=ref.clone().projectOnPlane(dir)
if(pole.length()<.0005)pole.set(k,0,0).projectOnPlane(dir)
pole.normalize().applyAxisAngle(dir,o.spin*rad)
let d=(l*l+dist*dist-h*h)/(2*dist)
const B=A.clone().addScaledVector(dir,d).addScaledVector(pole,Math.sqrt(Math.max(0,l*l-d*d)))
return {A,B,C,dir,pole,l,h,flex:Math.acos(clamp((dist*dist-l*l-h*h)/(2*l*h),-1,1))/rad}
}
export function solve(f){
let hip=toV(f.hip)
for(const k of [1,-1]){
let p=toV(k===1?f.lF:f.rF)
let dist2=(p.x-hip.x-k*.089)**2+(p.z-hip.z)**2
if(p.y<.115&&dist2<.74)hip.y=Math.max(.43,Math.min(hip.y,p.y+Math.sqrt(.9295**2-dist2)))
}
let q=rot(f.chest.x,f.chest.y,f.chest.z),headQ=rot(f.head.x,f.head.y,f.head.z)
let base=hip.clone().add(new V(0,.102,0)),top=new V(0,.385,0).applyQuaternion(q).add(base)
let body=p=>p.clone().applyQuaternion(q).add(top)
let pts={hip,chest:body(new V(0,-.134,.036)),head:body(new V(.002,.147,.018).add(new V(0,.096,.028).applyQuaternion(headQ)))}
let chains={}
for(let a of ['l','r']){
let k=a==='l'?1:-1,sh=f[a+'S']
let A=new V(k*.163,-.012+.01*sh.y,.01*sh.z)
let arm=chains[a+'W']=ik(A,toV(f[a+'W']),true,k,f[a+'W'])
let leg=chains[a+'F']=ik(hip.clone().add(new V(k*.089,0,0)),toV(f[a+'F']),false,k,f[a+'F'])
pts[a+'S']=body(A);pts[a+'E']=body(arm.B);pts[a+'W']=body(arm.C);pts[a+'K']=leg.B;pts[a+'F']=leg.C
}
return {hip,q,headQ,top,pts,chains}
}
export function changeFlex(f,id,deg){
let t=target(id),chain=solve(f).chains[t],{l,h,dir,A}=chain
let v=A.clone().addScaledVector(dir,Math.sqrt(l*l+h*h+2*l*h*Math.cos(deg*rad)))
assign(f,t,v)}
function assign(f,t,v){
for(let [prop,,hi,lo=-hi] of fields(t))if('xyz'.includes(prop))f[t][prop]=clamp(v[prop]*100,lo,hi)}
export function move(f,id,delta,dx,dy){
let r=solve(f),t=target(id),o=f[t]
if(id==='head'||id==='chest'){
let isHead=id==='head'
o.y=clamp(o.y+dx*.6,isHead?-85:-55,isHead?85:55)
o.x=clamp(o.x+dy*.48,isHead?-38:-50,isHead?38:50)
}else if(id==='hip')assign(f,id,r.hip.clone().add(delta))
else if(id[1]==='S'){
let d=delta.applyQuaternion(r.q.invert())
o.y=clamp(o.y+d.y*100,-3,4);o.z=clamp(o.z+(Math.abs(d.z)>.003?d.z:d.x)*100,-5,5)
}else{
let arm=t[1]==='W',c=r.chains[t],{A,B,C}=c,d=arm?delta.applyQuaternion(r.q.invert()):delta
if(id===t)assign(f,t,C.clone().add(d))
else{
let u=B.clone().sub(A).normalize(),v=B.clone().add(d).sub(A).normalize()
if(v.lengthSq()<.1)return
let q=new Q().setFromUnitVectors(u,v)
let end=C.clone().sub(A).applyQuaternion(q).add(A)
assign(f,t,end)
let n=solve(f).chains[t],pole=c.pole.clone().applyQuaternion(q).projectOnPlane(n.dir).normalize()
let diff=Math.atan2(n.pole.clone().cross(pole).dot(n.dir),n.pole.dot(pole))/rad
o.spin=(o.spin+diff+540)%360-180
}
}}
export function action(s,v){
let f=s.rig,{pts,chains}=solve(f),out=[]
if(v.头部){
if(Math.abs(f.head.y)>10)out.push('头向自身'+(f.head.y>0?'左':'右')+'转约'+Math.round(Math.abs(f.head.y))+'度')
if(Math.abs(f.head.x)>4)out.push(f.head.x>0?'下巴微收':'抬起下巴')
if(Math.abs(f.head.z)>9)out.push('头向'+(f.head.z>0?'右':'左')+'肩倾斜')}
if(v.上衣){
if(Math.abs(f.chest.x)>6)out.push(f.chest.x>0?'上身前倾':'上身后仰')
if(Math.abs(f.chest.z)>6)out.push('上身向'+(f.chest.z>0?'右':'左')+'侧倾')
if(Math.abs(f.chest.y)>6)out.push('肩线向'+(f.chest.y>0?'左':'右')+'扭转')}
let crossed=chains.lW.C.x<-.03&&chains.rW.C.x>.03&&Math.abs(chains.lW.C.y-chains.rW.C.y)<.19
if(crossed&&v.上衣)out.push('双臂交叉抱在胸前，双手分别轻搭对侧上臂，手指自然舒展')
if(!crossed)for(let a of ['l','r']){
let k=a==='l'?'左':'右',w=pts[a+'W'],c=chains[a+'W'],d=c.C
if(v.手部||v.上衣&&v.上衣.p>.08){
let act=w.y>pts.head.y+.055?'举过头顶':w.distanceTo(pts.head)<.235?'靠近脸侧':d.y>-.08&&d.y<.08?'抬到肩高':d.y>=.08?'向上抬起':d.z>.245?'伸向身前':d.z<-.13?'收至身后':Math.abs(d.x)>.4?'向侧面伸展':c.flex>50&&d.y<-.25?'落在腰侧':d.y>-.31?'停在胸前':'自然下垂'
out.push(k+'臂'+(c.flex>100?'屈肘，':c.flex>42?'微屈，':'')+(c.flex<=42?'':k+'手')+act+(f[a+'W'].curl>66?'，指尖向掌心收拢':''))}
}
if(v.鞋履||v.腿部&&v.腿部.height>.38){
if(pts.hip.y<.75)out.push('重心下沉，髋部降低')
for(let a of ['l','r'])if(chains[a+'F'].flex>52||pts[a+'F'].y>.16)out.push((a==='l'?'左':'右')+'腿'+(chains[a+'F'].flex>52?'屈膝':'伸展')+(pts[a+'F'].y>.16?'，脚离地':''))
let dz=pts.lF.z-pts.rF.z
if(Math.abs(dz)>.13)out.push(dz>0?'左脚在前':'右脚在前')
if(Math.abs(pts.lF.x-pts.rF.x)>.52)out.push('双腿向两侧分开')}
return out.length?out.join('，')+'。':'按图二保持身体姿势。'}
