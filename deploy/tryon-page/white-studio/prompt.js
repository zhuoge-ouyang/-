import {action} from './rig.js'
import {visible} from './scene.js'
export const ratios={'3:4':.75,'4:5':.8,'1:1':1,'3:2':1.5,'9:16':.5625}
export const ratioName=s=>Object.keys(ratios).find(k=>ratios[k]===s.ratio)
const pct=n=>Math.round(n*100)+'%',pos=v=>(v.x<.4?'左':v.x>.6?'右':'中')+(v.y<.34?'上':v.y>.66?'下':'部')
export function describe(s) {
let v=visible(s),m=v.人,head=v.头部,legs=v.长裙,feet=v.鞋履,hand=v.手部
let pitch=Math.round(Math.atan2(s.high-s.aim,s.dist)*180/Math.PI),angle=Math.abs(pitch)<4?'接近平拍':(pitch<0?'仰拍':'俯拍')+Math.abs(pitch)+'°'
let shot=!m?'人物未入画':head&&feet&&!head.top&&!feet.bottom?(m.height<.64?'环境远景':'全身照'):head&&legs?'中景人像':head?(head.height>.65?'面部特写':'头肩近景'):feet?'鞋履细节':legs?'下装细节':'局部特写'
let rel=((s.angle-s.turn+540)%360)-180,q=Math.abs(rel),side=q<12?'正面':q>165?'背面':(rel>0?'模特左':'模特右')+(q>108?'后方':q>=72?'侧面':'前方')
let pose=['重心放在一条腿上，另一脚向前探出，肩线微倾，手臂自然下垂','抓住迈步瞬间，右脚在前，双臂随步伐反向摆动','左臂弯曲，手指轻搭在腰侧，另一只手自然垂下，下巴微抬','右手轻触鬓角，头向手指方向微倾，另一侧肩膀放松'][s.pose]
let subject=m?'人物可见部分占画高约 '+pct(m.height)+'，人物轮廓中心距左边约 '+pct(m.x)+'。'+(head?'头部在画面'+pos(head)+'。':'头部不入画。')+'可见'+['头部','颈部','上衣','手部','长裙','腿部','鞋履'].filter(n=>v[n]&&(n!=='腿部'||v.鞋履)).map(n=>n==='长裙'?'下装':n).join('、')+'，按图二保留边缘裁切。':'仅拍摄白色无缝背景。'
let act=m?(head||v.上衣?pose+'。':feet?(s.pose===1?'双脚前后迈开。':'双脚自然错开。'):''):''
if(s.rig&&m) act=action(s,v)
const prefix='沿用图一主视觉中的模特身份、发型、整套服装、面料与配饰。图二是三维取景草图，只参考人物位置、姿态、透视和裁切。生成一张真实的时装棚拍照片，保留自然肤质和布料纹理。'
const view=ratioName(s)+' 画幅，'+shot+'，从'+side+'拍摄。全画幅等效 '+s.mm+'mm，机高 '+s.high.toFixed(2)+' 米，距站位中心水平 '+s.dist.toFixed(2)+' 米，镜头'+angle+'。'
let az=((s.light??-51)-s.angle+540)%360-180
let light=Math.abs(az)<18?'正面':Math.abs(az)>163?'后方':('画面'+(az<0?'左':'右')+(Math.abs(az)<72?'前方':Math.abs(az)>108?'后方':'侧'))
const c=prefix+'\n\n'+view+'\n'+subject+act+'\n\n白色无缝影棚，柔和的大面积主光从'+light+'斜上方打来，'+(feet?'脚下保留轻柔接触阴影，':'')+'背景干净，无道具、文字或相框。'
let variations
if(head&&q<102)variations=!s.rig&&s.pose===3?['指尖从鬓角轻轻滑向耳后，眼睛看向画面外。','手指停在发梢，下巴稍微收回，眼睛轻闭。']:!s.rig&&s.pose===1?['步幅不变，眼睛先转向镜头，肩膀稍稍跟着回转。','视线落向前方地面，衣摆因惯性轻微扬起。']:['视线从镜头移向画外，下巴略抬，肩膀随呼气自然下沉。','低头轻笑，发梢垂向额前，肩线略微倾斜。']
else if(head)variations=['保持身体朝向，头稍微往肩侧偏转，露出一点侧脸。','轻轻低头，后颈自然舒展，肩线放松。']
else if(feet)variations=['一只脚跟将将离地，衣摆产生轻微摆动。','前脚掌轻轻向外转，鞋面反射一小片柔光。']
else if(hand)variations=['手腕稍稍内旋，指尖放松，衣料自然起褶。','手指轻触衣料，在接触处留下一道浅褶。']
else variations=['身体微转，衣料随重心变化出现自然斜褶。','身体轻微前倾，让侧光显出面料纹理。']
return {shot,angle,side,prompts:[c,...variations.map(t=>c+'\n\n保持机位、景别和服装不变，拍下一瞬间。'+t)],v}
}
