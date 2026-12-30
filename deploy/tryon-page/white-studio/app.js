// 甲方的取景、摆姿和单张拍摄。接「主图场景」和「拍一套」时改过：出画面走 room.js 的 draw、look、spot（人能坐能靠、能站在房间里），成套的部分都交给 set.js 的 studio。
import {Vector3} from 'three'
import {keys,initial,fields,target,solve,move,changeFlex,mirror} from './rig.js'
import {renderer} from './scene.js'
import {presets} from './presets.js'
import {ratioName,ratios} from './prompt.js'
import {host} from './host.js'
import {camera,draw,look,spot} from './room.js'
import {studio,mount,POSE} from './set.js'
Object.assign(ratios,{'2:3':2/3,'4:3':4/3,'16:9':16/9})
const $=id=>document.getElementById(id),cv=renderer.domElement,area=$('area'),frame=$('frame'),shots=[],slider={},clamp=(n,l,h)=>Math.max(l,Math.min(n,h)),rad=Math.PI/180
let s={...presets[0]},index=0,current=null,variant=0,timer,toastTimer,raf
function notify(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,2100)}
function button(p,text,fn){let b=document.createElement('button');b.textContent=text;b.onclick=fn;p.append(b);return b}
function options(id,values,fn){values.forEach((t,i)=>button($(id),t,()=>fn(i)))}
function active(id,i){Array.from($(id).children).forEach((b,j)=>{b.classList.toggle('active',i===j);b.setAttribute('aria-pressed',i===j)})}
const lenses=[24,35,50,70,85,105]
options('lenses',lenses.map(n=>n+''),i=>{s.mm=lenses[i];update()})
options('poses',['站姿','迈步','搭腰','拂发'],i=>startPose(i))
const variants=['按构图','变化 A','变化 B']
options('variants',variants,i=>showWords(i))
for(let t of ['3:4','4:5','2:3','9:16','1:1','4:3','3:2','16:9'])$('ratio').add(new Option(t,t))
$('ratio').onchange=e=>{s.ratio=ratios[e.target.value];update()}
function setVal(k,n){let i=slider[k];i.value=n;s[k]=+i.value}
for(let [key,name,min,max,step,unit] of [
['mm','焦距',18,135,1,'mm'],['dist','拍摄距离',.3,8,.01,'m'],['high','机位高度',.08,3.5,.01,'m'],['angle','环绕角度',-180,180,1,'°'],['aim','瞄准高度',.05,1.98,.001,'m'],['shift','水平构图',-45,45,1,'%'],['turn','模特转向',-180,180,1,'°']]){
let d=document.createElement('div');d.innerHTML='<label class="row" for="i'+key+'"><span>'+name+'</span><output></output></label>'
let i=document.createElement('input');Object.assign(i,{id:'i'+key,type:'range',min,max,step,unit});slider[key]=i;d.append(i);$(key==='turn'?'turn':'sliders').append(d);i.oninput=()=>{s[key]=+i.value;update()}}
const shots3=[
['全身平视',70,4.2,1.05,.87,0],['低机位广角',30,2,.33,.74,-25],['七分身',65,2.93,1.28,1.15,16],
['胸像',85,1.84,1.55,1.49,12],['面部特写',105,1.25,1.71,1.67,-8],['正侧面',70,4.2,1.1,.89,90],
['高位俯拍',40,1.85,2.5,1.2,20],['横幅留白',49,4.06,1.1,.927,17,1.5,23],['背面',70,4.2,1.1,.89,180]]
const folded=()=>/sit|crouch|floor/.test(s.kind),sunk=()=>Math.max(0,.98-solve(form()).hip.y-(s.lift||0))
// 坐着、蹲着、坐在地上时，相机绕着身体的中心转；站着的和原来一样，绕着脚下转
function middle(){let p=folded()?Object.values(solve(form()).pts):[new Vector3()],mid=k=>(Math.min(...p.map(v=>v[k]))+Math.max(...p.map(v=>v[k])))/2*(s.scale||1);return {px:mid('x'),pz:mid('z')}}
function select(j,reset=false){
index=j
if(s.where==='room')s=studio.preset(j)
else{
let [name,mm,dist,high,aim,angle,ratio=.75,shift=0]=shots3[j]
let squat=sunk()
s={...s,mm,dist,high:high-squat*.58,aim:aim-squat*(j===3||j===4?1:.5),angle,ratio,shift,...middle()}
if(reset)s.light=-51}
edit();$('right').scrollTop=0}
shots3.forEach(([title],i)=>button($('presets'),title,()=>select(i)))
let styleIndex=0
function design(pose,turn,fn,kind='stand'){
let rig=initial(pose);rig.pants=true;if(fn)fn(rig)
return {pose,turn,rig,kind}}
const rest=(turn,m)=>[studio.wear(m,turn),m]
let styles=[
['重心单侧',design(0,0)],['单手搭腰',design(2,-14)],
['抱臂',design(0,-7,f=>{
Object.assign(f.lW,{x:-8,y:-19,z:20,twist:-38,spin:8})
Object.assign(f.rW,{x:9,y:-12,z:17,twist:50,spin:-8});f.head.y=18})],
['迈步',design(1,-36,null,'walk')],['宽步站立',design(0,5,f=>{f.lF.x=37;f.rF.x=-35;f.head.y=-22})],
['抬手拂发',design(3,8)],['回眸',design(0,-117,f=>{f.head.y=69;f.chest.y=25;f.head.z=-9})],
['俯身',design(0,23,f=>{f.chest.x=31;f.head.x=-24;f.rW.z=26;f.lW.z=26;f.lF.x=27;f.rF.x=-25;f.hip.y=92})],
['抬臂',design(2,-8,f=>{Object.assign(f.rW,{x:-12,y:39,z:7,spin:7,bend:25});f.head.y=18;f.chest.z=12})],
['屈膝',design(0,-38,f=>{f.hip.y=64;f.rF.z=31;f.lF.z=3;f.chest.x=13;f.head.x=-12;f.lW.z=31;f.rW.z=28})],
['坐着',...rest(-28,{pose:'sit',legs:'cross',left:'thigh',right:'knee'})],['倚靠',...rest(-10,{pose:'lean',legs:'cross',left:'pocket',right:'down'})],
['蹲下',...rest(-32,{pose:'crouch',legs:'squat',left:'knee',right:'cheek'})],['席地',...rest(24,{pose:'floor',legs:'side',left:'thigh',right:'ground'})]]
styles.forEach(([name,o,m],j)=>{
draw({...presets[0],...o,where:'white',dist:j===8?5.14:m&&j!==11?3.9:4.3,aim:j===8?1.04:j===9?.76:m&&j!==11?.7:.884},204)
let b=button($('strip'),'',()=>{let old=poseState(),low=sunk(),bent=folded();styleIndex=j;Object.assign(s,studio.settle(o,m));locked=true;record(old)
// 坐下、蹲下、站起来，或者在房间里换了位置，机位跟着重新找一次
if((s.where==='room'||bent||folded())&&index>=0)return select(index)
if(s.where==='room'||bent||folded())Object.assign(s,middle(),{aim:clamp(s.aim-(sunk()-low)*.5,.05,1.98)})
else if(j===8&&index===0){s.dist=5.15;s.aim=1.04}
else if(j===9&&index===0){s.dist=4.1;s.aim=.76}
else if(index===0&&[.76,1.04].includes(s.aim)){s.aim=.87;s.dist=4.2}
edit()})
let img=new Image();img.src=cv.toDataURL('image/jpeg',.92);b.append(img)
let label=document.createElement('span');label.textContent=name;b.append(label)
})
const start=()=>({...presets[0],...structuredClone(styles[0][1]),light:-51,where:'white',x:0,y:0,px:0,pz:0,lift:0,scale:1,seat:0,lean:'',on:''})
s=start()
frame.prepend(cv)
let mapKind=''
function map(){
let a=s.angle*rad,x=170+Math.sin(a)*s.dist*9,y=77+Math.cos(a)*s.dist*9,hf=Math.min(1,s.ratio)*18/s.mm,view=s.dist*9+26
let r=(s.light??-51)*rad,lx=170+Math.sin(r)*61,ly=77+Math.cos(r)*61
$('lamp').textContent='主灯 '+Math.round(s.light??-51)+'°'
$('map').innerHTML='<defs><pattern id="graph" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 9V0H9" fill="none" stroke="white" stroke-width=".85"/></pattern></defs><rect x="-360" y="0" width="1100" height="154" fill="url(#graph)"/><path d="M170 77 L'+lx+' '+ly+'" stroke="white" stroke-width="2" stroke-dasharray="4 3"/><g transform="translate('+x+' '+y+') rotate('+(-s.angle)+')"><path d="M0 0 L'+(-hf*view*(1+s.shift*.02))+' '+(-view)+' L'+(hf*view*(1-s.shift*.02))+' '+(-view)+'Z" fill="#df423438"/></g><circle cx="170" cy="77" r="5" fill="#333"/><circle cx="'+lx+'" cy="'+ly+'" r="8" fill="white" stroke="#222" stroke-width="1.6"/><text x="'+(lx+12)+'" y="'+(ly+4)+'" font-size="11">主灯</text><circle cx="'+x+'" cy="'+y+'" r="8" fill="#d92a17" stroke="white" stroke-width="1.6"/><text x="'+(x+12)+'" y="'+Math.min(150,y+4)+'" font-size="11">相机</text>'
}
function fit(){
let h=Math.min(area.clientHeight,area.clientWidth/s.ratio)
frame.style.height=h+'px';frame.style.width=h*s.ratio+'px'
draw(s,Math.max(240,Math.min(1600,Math.round(h*Math.min(2,window.devicePixelRatio*1.5)))));paintRig()}
function info(){
studio.flush();let {shot,angle,side,v}=look(s)
$('live').textContent=v.人?shot+' · '+side+' · '+angle+'。人物占画高约 '+Math.round(v.人.height*100)+'%'+(v.人.top?'，顶部裁切':'')+(v.人.bottom?'，底部裁切':'')+(v.人.side?'，侧边裁切':'')+'。':'当前画面没有模特，请调整机位。'
}
function update(){setupMode();studio.bound(s);slider.dist.max=s.where==='room'?14:8
for(let key in slider){let i=slider[key];i.value=s[key];i.style.setProperty('--n',100*(i.value-i.min)/(i.max-i.min)+'%');i.parentNode.querySelector('output').textContent=(i.unit==='m'?s[key].toFixed(2):Math.round(s[key]))+(i.unit==='°'||i.unit==='%'?'':' ')+i.unit}
active('strip',styleIndex);active('presets',index);active('lenses',lenses.indexOf(s.mm));active('poses',s.rig?-1:s.pose)
$('readout').textContent=s.mm+' mm　·　'+s.dist.toFixed(2)+' m　·　'+Math.round(s.angle)+'°'
$('ratio').value=ratioName(s);cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{fit();studio.plan()||map()});clearTimeout(timer);timer=setTimeout(info,140)}
function edit(){current=null;$('controls').hidden=false;$('review').hidden=true;document.querySelector('main').classList.remove('review');$('shoot').hidden=false;$('hint').textContent=matchMedia('(pointer:coarse)').matches?'拖动调整角度与高度，下方滑杆调整焦距和距离':'拖动环绕与升降，滚轮推拉，按住 Shift 拖动平移';$('ratio').disabled=false;$('right').scrollTop=0;update();studio.paint()}
// 换一组取景：选了别的镜头、进出主图场景。fresh 是空的就只回到取景，不动撤销记录
function load(next,fresh){s=next;if(fresh){styleIndex=fresh.style??-1;index=fresh.index??-1;history=[];future=[];locked=!!s.rig}edit()}
function drag(el,start,move){
let ref=null;el.onpointerdown=e=>{if(e.button!==0||current||dragInfo)return;el.setPointerCapture(e.pointerId);ref={...s,x:e.clientX,y:e.clientY,pan:e.shiftKey};if(start)move(e,ref)}
el.onpointermove=e=>{if(ref&&el.hasPointerCapture(e.pointerId))move(e,ref)}
el.onlostpointercapture=()=>ref=null}
drag(frame,false,(e,r)=>{let dx=e.clientX-r.x,dy=e.clientY-r.y
if(r.pan){setVal('shift',r.shift+100*dx/frame.clientWidth);setVal('aim',r.aim+dy/frame.clientHeight*36*r.dist/r.mm/Math.max(1,r.ratio))}
else {setVal('angle',((r.angle+dx*.48+540)%360)-180);setVal('high',r.high-dy*.006)}
update()})
drag($('map'),true,e=>{
let m=$('map'),pt=m.createSVGPoint();pt.x=e.clientX;pt.y=e.clientY;let p=pt.matrixTransform(m.getScreenCTM().inverse()),x=p.x-170,y=p.y-77
if(e.type==='pointerdown'){
let dl=Math.hypot(x-61*Math.sin(s.light*rad),y-61*Math.cos(s.light*rad))
let dc=Math.hypot(x-s.dist*9*Math.sin(s.angle*rad),y-s.dist*9*Math.cos(s.angle*rad))
mapKind=dl<14&&dl<dc?'lamp':'cam'}
if(mapKind==='lamp')s.light=Math.round(Math.atan2(x,y)/rad)
else{setVal('dist',Math.hypot(x,y)/9);setVal('angle',Math.atan2(x,y)/rad)}
update()})
frame.onwheel=e=>{if(current||dragInfo)return;e.preventDefault();setVal('dist',s.dist*Math.exp(clamp(e.deltaY,-130,130)*.0015));update()}
$('gridBtn').onclick=()=>{$('grid').hidden=!$('grid').hidden;$('gridBtn').setAttribute('aria-pressed',!$('grid').hidden)}
$('reset').onclick=()=>{if(index>=0)return select(index,true);Object.assign(s,studio.lens());edit()}
new ResizeObserver(fit).observe(area)
function showWords(i){variant=i;active('variants',i);$('words').textContent=current.prompts[i]}
function review(pic){
if(!pic.cell)studio.single(pic.s.where)
$('about').textContent=pic.s.where==='room'?'图1 是取景图，后面依次是主图和场景图，和这段话一起发给 AI。':'图一决定模特与服装，图二提供动作、机位和裁切。'
$('wordsBox').open=!pic.cell;$('wordsBox').classList.toggle('plain',!pic.cell)
current=pic;index=pic.index;s=clone(pic.s);styleIndex=pic.style;locked=!!s.rig;$('controls').hidden=true;$('review').hidden=false;document.querySelector('main').classList.add('review');$('shoot').hidden=true;$('ratio').disabled=true;$('hint').textContent='已记录当前取景　·　'+pic.shot+'　·　'+pic.angle;$('shotName').textContent=pic.name+(pic.cell?'':' · 裂变提示词');showWords(0);update();studio.paint();$('right').scrollTop=0;if(innerWidth<=690)document.querySelector('main').scrollIntoView({block:'start'})}
let source='',running=false,config=null,refName='',seq=0
const policy=()=>(s.where==='room'?'拍摄时发送取景图、主图和场景图至 ':'拍摄时发送两张图至 ')+(config?.to??'Gemini')+'，'+studio.cost('shot')
// 快门上的字、发什么、花多少，还有已拍几张
function shutter(){
let ai=$('ai').checked,job=studio.job,busy=ai&&(studio.cell?!!job:running)
$('shoot').disabled=busy;$('shoot').textContent=busy?(job?.state==='wait'?'排队中':'生成中'):ai?'拍摄':'试拍'
$('policy').textContent=studio.demo?'这是示例，换成自己的主图就能拍':studio.place==='room'&&!studio.painted?'场景画好以后才能拍':ai?policy():'只保存构图与提示词，不发送图片'
$('count').textContent=shots.length+studio.done().length}
function announce(){
config=host?.status()??null
if(running)return
$('status').textContent=config?.key?config.model+' 已连接':config?'还没填 API Key':'请从工作台打开'
shutter()
}
announce()
$('status').disabled=$('home').hidden=!host
$('status').onclick=()=>host.settings()
$('home').onclick=()=>host.close()
$('sourceBtn').onclick=()=>$('file').click()
function bare(){seq++;source='';refName='';$('sourceImage').hidden=true;$('sourceImage').removeAttribute('src');$('sourceBtn').classList.remove('has');$('uploadSub').hidden=false;$('plus').hidden=false;$('clear').hidden=true;$('uploadText').textContent='上传主图';$('file').value=''}
$('clear').onclick=async()=>{if(studio.demo)return studio.leave();if(!await studio.swap())return;bare();studio.setHero('')}
async function loadImage(file){
if(!file)return
if(!['image/png','image/jpeg','image/webp'].includes(file.type)){notify('请选择 JPG、PNG 或 WebP 图片');return}
if(file.size>40*1024*1024){notify('请使用小于 40 MB 的图片');return}
if(!await studio.swap()){$('file').value='';return}
if(await show(file,file.name))await studio.setHero(source,refName)}
// 把主图放上去。raw 是上次存下来的那份，原样用，不再压一遍
async function show(file,name,raw){
let id=++seq,tmp=URL.createObjectURL(file)
try{
let img=new Image();img.src=tmp;await img.decode()
if(id!==seq)return false
if(raw)source=await new Promise(r=>{let f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(file)})
else{
let ratio=Math.min(1,2560/Math.max(img.width,img.height))
let c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));let ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height)
source=c.toDataURL('image/jpeg',.96)}
refName=name
$('sourceImage').src=source;$('sourceImage').hidden=false;$('sourceBtn').classList.add('has');$('uploadSub').hidden=$('plus').hidden=true;$('clear').hidden=false;$('uploadText').textContent='更换主图';$('sourceBtn').title=name
$('resultStatus').textContent='';if(current)edit()
return true
}catch{notify('无法读取这张图片，请换一张试试');return false}finally{URL.revokeObjectURL(tmp);$('file').value=''}}
$('file').onchange=e=>loadImage(e.target.files[0])
window.addEventListener('paste',e=>{if(e.clipboardData.files.length)loadImage(e.clipboardData.files[0])})
window.addEventListener('dragover',e=>{e.preventDefault();$('sourceBtn').classList.add('over')})
window.addEventListener('dragleave',()=>$('sourceBtn').classList.remove('over'))
window.addEventListener('drop',e=>{e.preventDefault();$('sourceBtn').classList.remove('over');loadImage(e.dataTransfer.files[0])})
$('ai').onchange=shutter
// 换过主图、重新生成过场景以后，原来那间房间没有了，只剩照片和构图图
const gone=pic=>pic.s.where==='room'&&pic.scene!==studio.scene
function present(pic){
if(!pic.photo&&!gone(pic)){review(pic);return}
$('resultTitle').textContent=pic.name+(pic.photo?' · 成片':' · 构图')
$('displayPhoto').src=pic.photo||pic.img;$('fileInfo').textContent=(!pic.photo?'拍这张的场景已经换掉了':pic.saved?'已存进「我的作品」':'请下载成片后再关闭页面')+'　·　主图 '+pic.source
$('dlPhoto').onclick=()=>download(pic.file||pic.name+' 构图.png',pic.photo||pic.img);$('viewGuide').hidden=gone(pic)
$('viewGuide').onclick=()=>{$('result').close();review(pic)}
$('result').showModal()}
function strip(){
$('empty').hidden=shots.length>0;$('exportAll').hidden=!shots.length
shutter()
document.querySelectorAll('#samplebar button').forEach(b=>b.remove())
for(let pic of [...shots].reverse()){
let btn=button($('samplebar'),'',()=>present(pic));btn.className='sample'
let img=new Image();img.src=pic.photo||pic.img;btn.append(img)
let l=document.createElement('span');l.textContent=pic.name+' · '+(pic.photo?'成片':pic.pending?'生成中':'构图图');btn.append(l)
}}
$('exportAll').onclick=()=>exportWords(shots)
$('shoot').onclick=async()=>{
let ai=$('ai').checked
if(ai&&studio.cell){studio.shoot();return}      // 选中了这一套里的镜头，就拍进那一格
if(running)return
if(ai&&studio.demo){notify('这是示例，换成自己的主图就能拍');return}
if(ai&&studio.place==='room'&&!studio.painted){notify(studio.scene?'先把场景画成实景，再拍':'先生成完整场景，再拍');return}
if(ai&&!source){notify('先上传主图');$('file').click();return}
if(ai&&!config?.key){announce();if(!config?.key){notify(config?'先填好 API Key，再按快门':'请从 AI 试衣工作台里打开摄影棚');host?.settings();return}}
let d=studio.explain(s);if(!d.v.人&&s.where!=='room'){notify('人物未入画，请重调机位');return}
let img=draw(s,Math.round(1600/Math.max(1,s.ratio))).toDataURL('image/png'),name=String(shots.length+1).padStart(2,'0')+' '+d.shot
let pic={...d,s:clone(s),style:styleIndex,index,img,name,source:refName,scene:studio.scene,pending:ai}
shots.push(pic);strip();fit()
if(!ai){review(pic);return}
running=true;area.classList.add('busy');$('ai').disabled=true;shutter();$('status').textContent='正在生成 '+pic.name
$('resultStatus').textContent=''
try{
let hero={source,name:refName},r=await host.shoot({...await studio.order(pic.s,null,{name:pic.name,source}),hero})
pic.photo=r.url;pic.file=r.file;pic.saved=r.saved
$('resultStatus').textContent=r.saved?'已存进「我的作品」':'没能存进「我的作品」，请下载成片'
if(!document.querySelector('dialog[open]'))present(pic);else notify('成片已生成，可在样片中查看')
}catch(e){let msg=e.message
$('resultStatus').textContent=msg;notify(msg+' 构图已保留。')}
finally{running=false;pic.pending=false;area.classList.remove('busy');$('ai').disabled=false;announce();strip()}
}
$('back').onclick=()=>{edit();if(innerWidth<=690)window.scrollTo(0,0)}
$('copy').onclick=async()=>{let t=current.prompts[variant]
try{await navigator.clipboard.writeText(t);notify('提示词已复制')}catch{let range=document.createRange();range.selectNodeContents($('words'));let sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);let ok=document.execCommand('copy');notify(ok?'提示词已复制':'已选中文字，请手动复制')}}
function download(name,url){let a=document.createElement('a');a.download=name;a.href=url;document.body.append(a);a.click();a.remove()}
function exportWords(list){let t=list.map(p=>p.name+'\n\n'+p.prompts.map((v,i)=>variants[i]+'\n'+v).join('\n\n')).join('\n\n————————\n\n');let url=URL.createObjectURL(new Blob(['\uFEFF'+t],{type:'text/plain;charset=utf-8'}));download((list.length===1?list[0].name:'摄影棚整组')+' 提示词.txt',url);setTimeout(()=>URL.revokeObjectURL(url),10000)}
$('save').onclick=()=>download(current.name+' 构图.png',current.img)
$('text').onclick=()=>exportWords([current]);$('all').onclick=()=>exportWords([...studio.done(),...shots])
$('gallery').onclick=()=>{let album=$('album'),list=[...studio.done(),...shots];album.replaceChildren();if(!list.length)album.textContent='还没有拍摄镜头';$('all').hidden=!list.length
for(let pic of list){let b=button(album,pic.name,()=>{$('library').close();if(pic.id)studio.open(pic.id);else present(pic)});b.className='thumb';let img=new Image();img.src=pic.photo||pic.img;b.prepend(img)}
$('library').showModal()}
$('helpBtn').onclick=()=>$('help').showModal()
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close())
const clone=structuredClone,rig=$('rig'),panel=$('posePanel'),main=document.querySelector('main')
let posing=false,joint='lW',history=[],future=[],params={},nodes={},dragInfo=null,locked=true
const form=()=>s.rig||initial(s.pose)
const poseState=()=>({...clone(Object.fromEntries(POSE.map(k=>[k,s[k]]))),styleIndex})
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function record(old){
if(same(old,poseState()))return
history.push(old);if(history.length>100)history.shift()
future=[];refreshButtons()}
function setForm(f,remember=true){
if(false && (f.lF.y>33||f.rF.y>33||f.hip.y<77)&&!s.rig?.pants&&!(s.rig?.lF.y>33||s.rig?.rF.y>33||s.rig?.hip.y<77)){
f.pants=true;notify('大幅屈腿已切换长裤，可取消勾选恢复长裙')
}
let old=poseState();if(!s.rig)locked=true;s.rig=f
if(remember)record(old)
update()}
function travel(src,dest){
if(!src.length)return
dest.push(poseState());let {styleIndex:i,...previous}=src.pop();styleIndex=i;Object.assign(s,previous);locked=!!s.rig;update()}
function refreshButtons(){
$('undo').disabled=!history.length;$('redo').disabled=!future.length;$('hold').checked=locked}
function setupMode(){
let on=posing&&!current
active('mode',posing?1:0)
$('mode').hidden=$('flow').hidden=!!current
rig.hidden=panel.hidden=!on;$('cameraSection').hidden=on
main.classList.toggle('posing',on)
if(!current)$('hint').textContent=on?(innerWidth<691?'拖动关节摆姿，拖空白处环绕，拍摄时隐藏关节':'拖橙点移动手脚，拖白点调整关节，拖空白处环绕'):(innerWidth<691?'拖动调整角度与高度，下方滑杆调整焦距和距离':'拖动环绕与升降，滚轮推拉，按住 Shift 拖动平移')
if(on)syncFields()}
function showMode(yes){posing=yes;$('right').scrollTop=0;setupMode();update()}
$('poseMode').onclick=()=>showMode(true)
$('shootMode').onclick=()=>showMode(false)
$('undo').onclick=()=>travel(history,future)
$('redo').onclick=()=>travel(future,history)
document.addEventListener('keydown',e=>{
if(current||!posing||document.querySelector('dialog[open]'))return
if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
})
$('hold').onchange=e=>locked=e.target.checked
$('pants').onchange=e=>{}
$('flip').onclick=()=>{setForm(mirror(form()));if(joint.length===2)choose((joint[0]==='l'?'r':'l')+joint[1])}
$('poseReset').onclick=()=>startPose(s.pose)
$('oneReset').onclick=()=>{
let o=styles[styleIndex],f=clone(form()),init=(o?o[2]&&o[1].rig:studio.born().rig)||initial(s.pose),key=target(joint)
f[key]=init[key];setForm(f)}
function startPose(i){
let old=poseState(),o=styles[styleIndex];Object.assign(s,o?studio.settle(o[1],o[2]):studio.born());if(o&&o[2])Object.assign(s,middle());record(old);update()}
function choose(id){
joint=id;$('joint').value=id
params={};$('params').replaceChildren()
for(let [key,name,high,low=-high,unit='°'] of fields(id)){
let div=document.createElement('div'),i=document.createElement('input'),out=document.createElement('output'),l=document.createElement('label')
l.className='row';l.htmlFor='p-'+key;l.textContent=name;l.append(out)
Object.assign(i,{type:'range',id:'p-'+key,min:low,max:high,step:unit==='cm'?.5:1})
div.append(l,i);$('params').append(div)
params[key]={i,out,unit};let old
i.oninput=()=>{old??=poseState();let f=clone(form())
if(key==='flex')changeFlex(f,id,+i.value)
else f[target(id)][key]=+i.value
setForm(f,false)}
i.onchange=()=>{if(old)record(old);old=null}
}
syncFields();paintRig()}
function syncFields(){
let f=form(),t=target(joint),o=f[t]
$('poseLabel').textContent=keys[joint];$('pants').checked=f.pants
refreshButtons()
for(let [key,{i,out,unit}] of Object.entries(params)){
let v=key==='flex'?solve(f).chains[t].flex:o[key]
i.value=v;i.style.setProperty('--n',100*(i.value-i.min)/(i.max-i.min)+'%')
out.textContent=(unit==='cm'?Math.round(v*10)/10:Math.round(v))+unit
}}
const Y=new Vector3(0,1,0)
function toScreen(v){
return spot(v,s).project(camera)}
const bones=[['head','chest'],['chest','hip'],...['l','r'].flatMap(a=>[['chest',a+'S'],[a+'S',a+'E'],[a+'E',a+'W'],['hip',a+'K'],[a+'K',a+'F']])]
function paintRig(){
if(current||!posing||!nodes.head)return
let r=solve(form()),p={}
for(let [id,b] of Object.entries(nodes)){
let n=toScreen(id==='head'?r.pts.head.clone().add(new Vector3(0,.066,0).applyQuaternion(r.headQ).applyQuaternion(r.q)):r.pts[id]),x=(1+n.x)*50,y=(1-n.y)*50
p[id]=[x,y]
b.hidden=x<0||y<0||x>100||y>100||Math.abs(n.z)>1
b.classList.toggle('chosen',joint===id);b.style.left=x+'%';b.style.top=y+'%'
}
$('bones').innerHTML=bones.map(([a,b])=>{
let lit=joint===a||joint===b
return '<line x1="'+p[a][0]+'%" y1="'+p[a][1]+'%" x2="'+p[b][0]+'%" y2="'+p[b][1]+'%" stroke="'+(lit?'#f46727':'#657280')+'" stroke-width="'+(lit?2:1.25)+'" opacity="'+(lit?.88:.46)+'" stroke-dasharray="'+(lit?'none':'4 3')+'"/>'}).join('')}
for(let [id,name] of Object.entries(keys)){
$('joint').add(new Option(name,id))
let b=nodes[id]=button(rig,'',()=>choose(id))
b.id='pt'+id;b.title=name;b.setAttribute('aria-label',name);b.className='handle'+('FW'.includes(id[1])?' tip':'')
b.onpointerdown=e=>{
if(current||e.button!==0||dragInfo)return
e.stopPropagation();e.preventDefault();choose(id)
rig.setPointerCapture(e.pointerId)
let old=poseState(),r=solve(form()),z=toScreen(r.pts[id])
dragInfo={old,id,init:clone(form()),x:e.clientX,y:e.clientY,z,pid:e.pointerId,bounds:frame.getBoundingClientRect()}
}}
rig.onpointermove=e=>{
let g=dragInfo;if(!g||e.pointerId!==g.pid)return
let dx=e.clientX-g.x,dy=e.clientY-g.y
if(!dx&&!dy)return
const p=g.z.clone(),v=p.clone();v.x+=dx*2/g.bounds.width;v.y-=dy*2/g.bounds.height
const delta=v.unproject(camera).sub(p.unproject(camera)).applyAxisAngle(Y,-s.turn*rad).divideScalar(s.scale||1)
let f=clone(g.init);move(f,g.id,delta,dx,dy);if(s.rig?.pants&&!g.init.pants)f.pants=true;setForm(f,false)}
function drop(e){
if(dragInfo&&dragInfo.pid===e.pointerId){record(dragInfo.old);dragInfo=null;update()}}
rig.onpointerup=rig.onpointercancel=rig.onlostpointercapture=drop
$('joint').onchange=e=>choose(e.target.value)

let library=[],storageKey='studio.poses.3'+(host?.user?'@'+host.user:'')
try{library=JSON.parse(localStorage.getItem(storageKey)||'[]')}catch{}
function persist(){try{localStorage.setItem(storageKey,JSON.stringify(library));return true}catch{return false}}
$('stash').onclick=()=>{
let item={...poseState(),name:'姿势 '+(library.length+1)+' · '+(styles[styleIndex]?.[0]||studio.cell?.name||'自己调的')}
draw({...presets[0],...item,where:'white',scale:1,lift:(item.lift||0)/(item.scale||1),px:0,pz:0,dist:4.9,aim:1.02,angle:item.turn},260)
item.img=cv.toDataURL('image/jpeg',.85)
library.unshift(item);fit()
notify(persist()?'已收藏到姿势库':'已收藏到当前页面，浏览器存储不可用')}
$('saved').onclick=()=>{
let box=$('storage');box.replaceChildren()
if(!library.length)box.textContent='还没有收藏，调好动作后点击「收藏姿势」。'
for(let entry of library){
let row=document.createElement('div');row.className='row';let img=new Image();img.src=entry.img;row.append(img);box.append(row)
button(row,entry.name,()=>{let old=poseState();styleIndex=entry.styleIndex??0;Object.assign(s,studio.adopt(entry));Object.assign(s,middle());locked=true;record(old);$('posesDlg').close();update()})
let del=button(row,'删除',()=>{if(del.textContent!=='确认删除'){del.textContent='确认删除';return}library.splice(library.indexOf(entry),1);persist();row.remove()})}
$('posesDlg').showModal()}
choose(joint)

edit()
const up=mount({get s(){return s},get style(){return styleIndex},get index(){return index},start,load,update,review,show,notify,announce,download,clear:bare,count:shutter,redraw:fit,source:()=>source,reviewing:()=>!!current})
host?.ready({load:async file=>{await up;return loadImage(file)},refresh:announce})
