{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),ss=(a,b,x)=>{x=cl((x-a)/(b-a));return x*x*(3-2*x)};
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
// 一个区块滚动到哪里：0 刚钉住，1 即将离开
const prog=el=>{const r=el.getBoundingClientRect();return cl(-r.top/(r.height-innerHeight))};

/* ---------- 圆窗、大片、云层（WebGL 网点） ---------- */
const FS=`precision highp float;
uniform vec2 R,M,T;uniform float t,px,zoom,rv,cov,gap,open;uniform sampler2D tex;
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float bay(vec2 a){return b2(a*.25)/16.+b2(a*.5)/4.+b2(a)+.0078;}
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+vec2(17.,9.);a*=.5;}return s;}
vec3 ramp(float v,float d){v=floor(clamp(v,0.,1.)*4.+d);
 if(v<1.)return vec3(.48,.53,.59);if(v<2.)return vec3(.66,.71,.76);if(v<3.)return vec3(.82,.85,.88);if(v<4.)return vec3(.92,.935,.95);return vec3(.98,.98,.976);}
void main(){
 vec2 f=gl_FragCoord.xy,c=floor(f/px),q=(c+.5)*px;float d=bay(c);
 float mn=min(R.x,R.y),S=exp(zoom*2.6),W=R.x;
 vec2 p=(q-.5*R)/mn/S;float r=length(p);vec2 dir=p/max(r,1e-4);
 float R0=.29*open*(R.x<R.y?1.15:1.);
 vec3 col;
 // 珍珠白褶壳
 float a=atan(p.y,p.x),e=max(r-R0-.07,0.);
 vec2 L=normalize(vec2(-.55,.85));
 float fl=sin(a*36.+sin(r*9.)*.6),side=cos(a*36.+sin(r*9.)*.6);
 float lum=.79+.17*dot(dir,L)*.6+.15*side*dot(vec2(-dir.y,dir.x),L)+.07*fl;
 lum-=.42*exp(-e*13.);lum+=.13*smoothstep(.35,1.,r);
 float sc=abs(fract((r-R0)*3.4)-.5);lum-=.12*smoothstep(.06,.0,sc)*step(.1,r-R0);
 // 窗框
 float k=(r-R0)/.07;
 if(k<1.){float u=k*2.-1.;lum=.72+.42*u*dot(dir,L)+.2*(1.-u*u);lum=mix(lum,.3,smoothstep(.12,0.,k));}
 col=ramp(lum,d);
 // 窗里的大片
 if(r<R0){
  float dia=.58*(R.x<R.y?1.15:1.)*mn,s1=min(1.,W/R.y*T.y/T.x),sp=max(s1,.86*W/(dia*S));
  float z=smoothstep(0.,1.,zoom);
  vec2 fo=mix(vec2(.52,.655),vec2(.5,R.x>R.y?.66:.5),z)+(abs(M.x)>2.?vec2(0.):M*vec2(.012,.008));
  vec2 g=vec2(1.,T.x/T.y)*sp/W;
  vec2 u1=(q-.5*R)*g+fo,u2=(f-.5*R)*g+fo;
  u1=clamp(u1,.002,.998);u2=clamp(u2,.002,.998);
  vec3 lo=texture2D(tex,u1).rgb,hi=texture2D(tex,u2).rgb;
  lo=pow(lo,vec3(.86));lo=floor(lo*5.+d)/5.;
  float m=length(q-.5*R-M*.5*R)/mn,loc=rv+.95*smoothstep(.17,.04,m);
  col=mix(lo,hi,step(d,loc));
  if(r>R0-.012/S)col*=.8;
 }
 // 云
 if(cov>0.){
  vec2 v=(q-.5*R)/R.y;float asp=R.x/R.y,x=abs(v.x)/asp*2.;
  vec2 w=vec2(v.x*sign(v.x)*1.3-t*.018,v.y*2.3+v.x*.9);
  float o=fbm(w*1.7+fbm(w*1.3+t*.02)*1.4+sign(v.x)*7.);
  float den=smoothstep(.28,.72,o+(x-gap)*.75);
  float sh=fbm(w*1.7+fbm(w*1.3+t*.02)*1.4+sign(v.x)*7.+vec2(-.12,.2));
  float lu=1.-den*(.32+1.9*clamp(o-sh+.14,0.,.42));
  vec3 cc=ramp(lu,d);
  if(h(c)>.9985)cc=vec3(.66,.71,.76);
  col=mix(col,cc,step(d,cov*1.5-(1.-x)*.5*(1.-cov)));
 }
 gl_FragColor=vec4(col,1.);}`;
const cv=$('#gl'),gl=cv.getContext('webgl',{antialias:false,preserveDrawingBuffer:true});let draw=()=>{},ready=false;
if(gl){
 const mk=(ty,s)=>{const o=gl.createShader(ty);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))console.error(gl.getShaderInfoLog(o));return o};
 const P=gl.createProgram();gl.attachShader(P,mk(gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));gl.attachShader(P,mk(gl.FRAGMENT_SHADER,FS));gl.linkProgram(P);gl.useProgram(P);
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.bindAttribLocation(P,0,'p');gl.vertexAttribPointer(gl.getAttribLocation(P,'p'),2,gl.FLOAT,false,0,0);
 const U={};for(const k of['R','M','T','t','px','zoom','rv','cov','gap','open'])U[k]=gl.getUniformLocation(P,k);
 const im=new Image;im.onload=()=>{gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,im);
  for(const[a,b]of[[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_MIN_FILTER,gl.LINEAR]])gl.texParameteri(gl.TEXTURE_2D,a,b);gl.uniform2f(U.T,im.width,im.height);ready=true;t0=performance.now()};im.src=window.HERO;
 draw=s=>{const dp=Math.min(devicePixelRatio||1,1.5),w=Math.round(cv.clientWidth*dp),h=Math.round(cv.clientHeight*dp);if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
  gl.viewport(0,0,w,h);gl.uniform2f(U.R,w,h);gl.uniform2f(U.M,s.mx,s.my);for(const k of['t','zoom','rv','cov','gap','open'])gl.uniform1f(U[k],s[k]);gl.uniform1f(U.px,Math.round((innerWidth<760?2:3)*dp));gl.drawArrays(gl.TRIANGLES,0,3)};
}else{$('#stage .pin').style.background='url(i/hero.jpg) center/cover'}
let t0=performance.now(),tx=9,ty=9,mx=9,my=9,sp=null;
addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;tx=e.clientX/innerWidth*2-1;ty=1-e.clientY/innerHeight*2;if(mx===9){mx=tx;my=ty}});

/* ---------- 课程卡片扇形 ---------- */
const cards=$$('.card'),N=cards.length,WK=['第一周 2.15–2.21','第二周 2.22–2.28','第三周 3.1–3.7','第四周 3.8–3.14'],wi=[0,0,0,1,1,2,2,3,3];
let cur=-1;const course=$('#course');
const goto=i=>{const r=course.getBoundingClientRect();scrollTo({top:scrollY+r.top+(r.height-innerHeight)*(cl(i,0,N-1)+.5)/N,behavior:calm?'auto':'smooth'})};
function fan(){const p=prog(course)*N-.5,i=cl(Math.floor(p),0,N-1),a=cl(i+ss(.25,.75,p-i),0,N-1);if(p<0&&i===0)a;
 const w=cards[0].offsetWidth,st=Math.min(w*1.12,innerWidth*.3);
 cards.forEach((c,k)=>{const d=k-a,s=1-Math.min(Math.abs(d),1)*.26,ad=Math.abs(d);c.style.transform=`translate(${d*st+Math.sign(d)*Math.min(ad,1)*w*.1}px,${ad*ad*w*.1+Math.min(ad,1)*w*.1}px) rotate(${d*9}deg) scale(${s})`;c.style.zIndex=20-Math.round(ad*2);c.style.visibility=ad>3.6?'hidden':''});
 const n=Math.round(a);if(n!==cur){cur=n;cards.forEach((c,k)=>c.classList.toggle('on',k===n));$('#wk').textContent=WK[wi[n]]}}
let drag=null;const fe=$('#fan');
fe.addEventListener('pointerdown',e=>{drag={x:e.clientX,i:cur,m:0}});
addEventListener('pointerup',e=>{if(!drag)return;const d=e.clientX-drag.x;if(Math.abs(d)>40)goto(drag.i-Math.sign(d)*Math.max(1,Math.round(Math.abs(d)/220)));else{const c=e.target.closest&&e.target.closest('.card');if(c)goto(cards.indexOf(c))}drag=null});
addEventListener('pointercancel',()=>drag=null);
cards.forEach((c,k)=>{c.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();goto(k)}if(e.key==='ArrowRight')goto(cur+1);if(e.key==='ArrowLeft')goto(cur-1)});c.addEventListener('dragstart',e=>e.preventDefault())});
$('#pv').onclick=()=>goto(cur-1);$('#nt').onclick=()=>goto(cur+1);

/* ---------- 权益轨道 ---------- */
const orb=$('#orbit'),oms=$$('.om');let oa=Math.PI/4,og=oa,last=0,seen=false,OW=0;
function path(){const w=orb.clientWidth,h=orb.clientHeight;OW=w;const m=w<760;orb.R=[m?w*.36:Math.min(w*.42,700),m?h*.36:h*.36,m?0:-.12];const[x,y,t]=orb.R;let s='';for(let i=0;i<=72;i++){const a=i/72*Math.PI*2,q=pos(a);s+=(i?'L':'M')+(w/2+q[0]).toFixed(1)+' '+(h/2+q[1]).toFixed(1)}$('#op').setAttribute('d',s)}
function pos(a){const[x,y,t]=orb.R,u=Math.cos(a)*x,v=Math.sin(a)*y;return[u*Math.cos(t)-v*Math.sin(t),u*Math.sin(t)+v*Math.cos(t)]}
function orbit(now){if(orb.clientWidth!==OW)path();if(!calm&&now-last>4200){og-=Math.PI/2;last=now}oa+=(og-oa)*.045;oms.forEach((o,i)=>{const a=oa+i*Math.PI/2,q=pos(a);o.style.transform=`translate(${q[0]}px,${q[1]-orb.clientHeight*.075}px) scale(${1+.08*Math.sin(a)})`})}
function roll(){oms.forEach(o=>{const e=o.querySelector('em'),n=e.dataset.n;let k=0;const id=setInterval(()=>{e.textContent=++k>14?n:n.replace(/./g,()=>Math.floor(Math.random()*10));if(k>14)clearInterval(id)},60)})}
oms.forEach(o=>{o.classList.add('on')});

/* ---------- 案例横滑、网点显影 ---------- */
const rail=$('#rail'),mv=d=>rail.scrollBy({left:d*rail.clientWidth*.6,behavior:calm?'auto':'smooth'});$('#rl').onclick=()=>mv(-1);$('#rr').onclick=()=>mv(1);
rail.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();mv(1)}if(e.key==='ArrowLeft'){e.preventDefault();mv(-1)}});
const orbIo=new IntersectionObserver(es=>es.forEach(e=>{const v=e.isIntersecting;if(v&&!seen){last=performance.now();if(!calm)roll()}seen=v}),{threshold:.3});orbIo.observe(orb);

/* ---------- 组图与学员作品浏览 ---------- */
const vw=$('#vw'),vs=$('#vs');let vi=0,auto=0,vk='',from=null;
function vset(i){vi=i;[...vs.children].forEach((e,k)=>{e.classList.toggle('on',k===i);const near=Math.abs(k-i)<3;
  if(near&&!e.getAttribute('src'))e.src=e.dataset.s;if(e.tagName==='VIDEO'){if(k===i)e.play().catch(()=>{});else e.pause()}});
 $('#vn').textContent=(i+1)+' / '+vs.children.length;arm()}
function vgo(i,b){const n=vs.children.length;i=(i+n)%n;const e=vs.children[i];vset(i);vs.scrollTo({left:e.offsetLeft+e.offsetWidth/2-vs.clientWidth/2,behavior:b||calm?'instant':'smooth'})}
// 自动播放：图片停 2.6 秒，视频放完一遍再走
function arm(){clearTimeout(arm.t);const e=vs.children[vi];if(e&&e.tagName==='VIDEO'){e.loop=!auto;e.onended=()=>{if(auto)vgo(vi+1)}}else if(auto&&vw.open)arm.t=setTimeout(()=>vgo(vi+1),2600)}
function setAuto(v){auto=v;$('#vp').textContent=v?'暂停':'播放';arm()}
function vopen(k,i,pl){from=document.activeElement;vk=k;const d=GAL[k];$('#vt').textContent=d.t;vs.replaceChildren(...d.l.map(([n,w,h,v],j)=>{const e=document.createElement(v?'video':'img');e.style.setProperty('--r',(w/h).toFixed(4));e.dataset.s=n+(v?'.mp4':'.jpg');if(v){e.poster=n+'.jpg';e.muted=true;e.loop=true;e.playsInline=true;e.preload='metadata'}else e.alt=d.t+' '+(j+1);e.onclick=()=>{if(j!==vi)vgo(j)};return e}));
 vw.showModal();document.documentElement.style.overflow='hidden';setAuto(!!pl);vgo(i,1)}
let st=0;vs.addEventListener('scroll',()=>{clearTimeout(st);st=setTimeout(()=>{const c=vs.scrollLeft+vs.clientWidth/2;let b=0,m=1e9;[...vs.children].forEach((e,k)=>{const d=Math.abs(e.offsetLeft+e.offsetWidth/2-c);if(d<m){m=d;b=k}});if(b!==vi)vset(b)},90)},{passive:true});
vw.addEventListener('close',()=>{setAuto(false);vs.replaceChildren();document.documentElement.style.overflow='';if(from)from.focus({preventScroll:true})});
vw.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();vgo(vi+1)}if(e.key==='ArrowLeft'){e.preventDefault();vgo(vi-1)}});
$('#vx').onclick=()=>vw.close();$('#vl').onclick=()=>vgo(vi-1);$('#vr').onclick=()=>vgo(vi+1);$('#vp').onclick=()=>setAuto(!auto);
$$('.op').forEach(b=>b.onclick=()=>vopen(b.dataset.c,0));$$('.wl').forEach(b=>b.onclick=()=>vopen('stu',+b.dataset.i));$('#play').onclick=()=>vopen('stu',0,true);
const vio=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting&&!calm)e.target.play().catch(()=>{});else e.target.pause()}),{threshold:.2});$$('.wl video').forEach(v=>vio.observe(v));

/* ---------- 图片随滑动显影：粗像素 → 彩色点阵 → 清晰原图 ---------- */
// 64 级网点遮罩，第 k 级挖掉 k/64 的格子
const BY=(()=>{let m=[[0]];while(m.length<8){const n=m.length,q=[];for(let y=0;y<n*2;y++){q.push([]);for(let x=0;x<n*2;x++)q[y].push(4*m[y%n][x%n]+[[0,2],[3,1]][y/n|0][x/n|0])}m=q}return m})();
const mk8=()=>{const c=document.createElement('canvas');c.width=c.height=8;return c},masks=Array.from({length:65},(_,k)=>{const c=mk8(),g=c.getContext('2d');BY.forEach((r,y)=>r.forEach((v,x)=>{if(v<k)g.fillRect(x,y,1,1)}));return c});
const pics=calm?[]:$$('#two .df img,#rail .df img,#orbit .df img,#bench>img,#wall .wl>img,#wall .wl>video,#me>img').map(m=>{
 const c=document.createElement('canvas');c.className='px';c.width=c.height=1;c.setAttribute('aria-hidden','true');m.after(c);
 return{m,c,free:m.parentElement.matches('#bench,#me'),sec:m.closest('#orbit'),li:m.closest('#rail li'),box:m.closest('.df,.wl')||m,src:'d/'+(m.getAttribute('poster')||m.getAttribute('src')).replace(/\//g,'-').replace(/\.\w+$/,'.png'),p:null,k:''}});
function load(o){o.im=new Image;o.im.onload=()=>{const w=o.c.width=o.im.width,h=o.c.height=o.im.height,s=o.lo=document.createElement('canvas');s.width=Math.max(1,Math.round(w/4));s.height=Math.max(1,Math.round(h/4));s.getContext('2d').drawImage(o.im,0,0,s.width,s.height);o.k=''};o.im.src=o.src}
function dots(o,p){const a=Math.round(ss(0,.45,p)*64),b=Math.round(ss(.3,1,p)*64),key=a+'_'+b;if(key===o.k||!o.lo)return;o.k=key;
 const{c}=o,g=c.getContext('2d'),w=c.width,h=c.height,cut=k=>{g.globalCompositeOperation='destination-out';g.fillStyle=g.createPattern(masks[k],'repeat');g.fillRect(0,0,w,h)};
 c.style.visibility=b>63?'hidden':'';if(b>63)return;
 g.globalCompositeOperation='source-over';g.clearRect(0,0,w,h);g.imageSmoothingEnabled=false;
 if(a<64){g.drawImage(o.lo,0,0,w,h);if(a)cut(a)}
 g.globalCompositeOperation='destination-over';g.drawImage(o.im,0,0);if(b)cut(b)}
let rt=0;
function reveal(now){const H=innerHeight,W=innerWidth,ez=1-Math.exp(-Math.min(now-rt,200)/75);rt=now;for(const o of pics){const r=(o.sec||o.box).getBoundingClientRect();
 if(r.top>H*2.5||r.bottom<-H)continue;if(!o.im)load(o);
 // 刚从屏幕底部露出是点阵，滑到屏幕中间时完全清晰；案例还要横向拖进画面才清晰
 const s=H*.94,e=Math.max((H-r.height)/2,H*.1);let q=cl((s-r.top)/Math.max(s-e,H*.3));
 if(o.li)q=Math.min(q,cl((W-r.left)/Math.min(r.width,W*.8)));
 o.p=o.p===null?q:Math.abs(q-o.p)<.002?q:o.p+(q-o.p)*ez;
 if(o.free){const t=o.c.style,m=o.m,z=[m.offsetLeft,m.offsetTop,m.offsetWidth,m.offsetHeight].join();if(z!==o.z){o.z=z;t.inset='auto';t.left=m.offsetLeft+'px';t.top=m.offsetTop+'px';t.width=m.offsetWidth+'px';t.height=m.offsetHeight+'px'}}
 dots(o,o.p)}}

/* ---------- 主循环 ---------- */
const stage=$('#stage'),A=['#a1','#a2','#a3'].map($),hd=$('header');let ly=scrollY;
const vis=(e,o)=>{e.style.opacity=o;e.style.visibility=o<.01?'hidden':'visible'};
function frame(now){
 const sr=stage.getBoundingClientRect(),cr=course.getBoundingClientRect(),or=orb.getBoundingClientRect(),H=innerHeight;
 if(sr.bottom>0){const p=prog(stage);sp=sp===null||calm?p:sp+(p-sp)*.12;mx+=(tx-mx)*.1;my+=(ty-my)*.1;
  const z=ss(.02,.4,sp),cov=ss(.52,.68,sp);
  if(ready)draw({t:calm?0:(now-t0)/1000,mx:Math.abs(mx)>2?9e3:mx,my:Math.abs(my)>2?9e3:my,zoom:z,rv:Math.max(0,ss(.2,.42,sp)*1.02),cov,gap:.78-.4*(1-ss(.62,.84,sp)),open:calm?1:1-Math.pow(1-cl((now-t0)/1500),4)});
  vis(A[0],1-ss(.03,.13,sp));vis(A[1],ss(.36,.43,sp)*(1-ss(.5,.56,sp)));vis(A[2],ss(.68,.78,sp));A[2].style.transform=`translateY(${(1-ss(.68,.8,sp))*30}px)`;
 }
 if(cr.top<H&&cr.bottom>0)fan();
 if(or.top<H&&or.bottom>0)orbit(now);
 reveal(now);
 const y=scrollY;if(Math.abs(y-ly)>6){hd.classList.toggle('up',y>ly&&y>H*.4);ly=y}hd.classList.toggle('solid',cr.bottom<76);
 requestAnimationFrame(frame)}
fan();path();requestAnimationFrame(frame);
}
