// 离线测试，运行 node --test tests/studio-core.test.mjs。只测摄影棚的计算部分 white-studio/core.js，不开页面、不发请求、不用三维引擎。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../white-studio/core.js';

// 假人的关节平时由 body.js 算，它要用三维引擎。这里用一张固定的关节表代替：单位是身高的倍数，面朝 -y，两个一组的依次是 [自己的右边, 自己的左边]
const pair = (x, y, z) => [[-x, y, z], [x, y, z]];
const stand = { H: [0, -.01, .93], S: pair(.108, 0, .815), E: pair(.142, .012, .64), W: pair(.148, -.03, .495), P: pair(.05, 0, .52), K: pair(.056, -.006, .285), A: pair(.056, .012, .042) };
const JOINTS = {
  stand, walk: { ...stand, K: [[-.05, -.085, .292], [.05, .035, .288]], A: [[-.046, -.15, .042], [.046, .16, .08]] }, lean: { ...stand, H: [0, .045, .912], S: pair(.108, .065, .8), P: pair(.05, .03, .512) },
  sit: { H: [0, -.005, .705], S: pair(.108, .02, .588), E: [[-.135, -.03, .425], [.132, -.05, .42]], W: [[-.07, -.17, .335], [.085, -.19, .33]], P: pair(.052, .01, .29), K: [[-.07, -.235, .292], [.055, -.245, .3]], A: [[-.07, -.225, .042], [.09, -.29, .05]] },
  crouch: { H: [0, -.075, .61], S: pair(.108, -.045, .495), E: [[-.15, -.13, .345], [.15, -.14, .34]], W: [[-.055, -.21, .3], [.06, -.215, .295]], P: pair(.056, .055, .165), K: [[-.095, -.155, .275], [.095, -.17, .225]], A: [[-.07, -.05, .042], [.07, .01, .06]] },
  floor: { H: [0, .1, .5], S: pair(.108, .115, .385), E: [[-.155, .19, .225], [.14, .02, .235]], W: [[-.165, .235, .045], [.1, -.13, .18]], P: pair(.054, .02, .07), K: [[-.075, -.18, .175], [.075, -.235, .075]], A: [[-.03, -.29, .042], [.1, -.45, .05]] }
};
const HAND = { button: [.02, -.13, .68], collar: [.03, -.1, .79] };                      // 手放在扣子、领口上时离身体的位置
const dress = (scene, m) => {
  const j = JOINTS[m.pose], tall = scene.subject.height, lift = m.pose === 'sit' ? Math.max(0, (m.seat || .45) - .262 * tall) : 0, out = v => [v[0] * tall, v[1] * tall, v[2] * tall + lift], up = (v, z) => [v[0], v[1], v[2] + z];
  const W = j.W.map((w, i) => { const h = HAND[i ? m.left : m.right]; return h ? [h[0] * (i ? 1 : -1), h[1], h[2]] : w; });
  return { ...m, bones: { H: out(j.H), T: out(up(j.H, .062)), C: out(up(j.H, -.056)), F: [0, -1, 0], ...Object.fromEntries(['S', 'E', 'P', 'K', 'A'].map(k => [k, j[k].map(out)])), W: W.map(out), G: W.map(w => out(up(w, -.035))) } };
};

// 一间 6×7 米的影棚：人站在原点，背景墙在 1.5 米外，光从画面右边来
const survey = (more = {}) => ({
  title: '白色影棚。', kind: 'studio', room: { width: 6, depth: 7, height: 3, toLeft: 3, toBack: 1.5 },
  floor: { name: '水泥地', color: '#8a8a88' }, ceiling: { name: '白顶', color: '#f0f0f0' },
  walls: { back: { name: '白墙', color: '#e8e6e1' }, front: { name: '灰砖墙', color: '#7a7672' }, left: { name: '木板墙', color: '#a07850' }, right: { name: '白墙', color: '#e0ded8' } },
  openings: [{ wall: 'right', kind: 'window', name: '大窗', center: 0, width: 2, height: 2, bottom: .6, light: true, color: '#ffffff' }],
  items: [{ name: '木凳', look: '实木圆凳', shape: 'round', x: 1.6, y: .8, width: .4, depth: .4, height: .45, bottom: 0, rotate: 0, color: '#996633', seen: true },
    { name: '布沙发', look: '灰色双人沙发', shape: 'box', x: -2, y: -4, width: 1.8, depth: .9, height: .8, bottom: 0, rotate: 0, color: '#999999', seen: false }],
  light: { azimuth: 90, elevation: 30, quality: 'soft', name: '右侧大窗的漫射天光。' },
  camera: { distance: 3, height: 1.3, lens: 50, azimuth: 0 },
  subject: { person: '二十多岁女性，黑色短发', height: 1.72, facing: 0, pose: '站立', garments: [{ name: '灰色西装', detail: '双排六粒扣，' }, { name: '黑皮鞋', detail: '' }], props: '' },
  look: { mood: '安静', grade: '低对比', palette: ['#111111', 'bad', '#eeeeee'] }, boxes: { face: [100, 450, 200, 550], person: [80, 300, 950, 700] }, guess: '凭影子推的', ...more
});
const shot = (more = {}) => ({ name: '站姿', idea: '看版型', size: 'full', from: 0, height: 1.3, lens: 50, aim: 'body', place: 0, item: '', model: { x: 0, y: 0, turn: 0, pose: 'stand' }, frame: '留白', action: '两手插兜站着', mood: '平静', touch: '呢料', show: '版型', ...more });
const make = (rows, ratio = '3:4', scene = C.cpScene(survey())) => ({ scene, ...C.cpShots({ concept: '安静的午后', shots: rows }, scene, { count: rows.length, ratio, dress }) });
const inside = (scene, x, y) => x > scene.room.x0 && x < scene.room.x1 && y > scene.room.y0 && y < scene.room.y1;
const clean = t => assert.doesNotMatch(t, /undefined|NaN|\[object|Infinity|。。|，，/);

// ---------- 推算出来的房间 ----------
test('房间：缺了必需的数字就报错，不拿默认房间冒充', () => {
  assert.throws(() => C.cpScene(null), /没有推算出场景/);
  for (const [cut, what] of [[{ room: { width: 6, height: 3, toLeft: 3, toBack: 1.5 } }, '房间深度'], [{ light: { name: '天光' } }, '光的方向'], [{ camera: { height: 1.3 } }, '主图相机的距离'], [{ subject: { person: '女', garments: [] } }, '人物的穿着']])
    assert.throws(() => C.cpScene(survey(cut)), new RegExp(what));
});

test('房间：离谱的数字收回到合理范围，坏的门窗和家具丢掉，重名的家具补序号，句尾标点去掉', () => {
  const s = C.cpScene(survey({
    room: { width: 500, depth: '7', height: 99, toLeft: 3, toBack: 1.5 }, openings: [{ wall: 'top', width: 1, height: 1, center: 0 }, { wall: 'back', kind: 'door', width: 1, height: 2.1, center: 99, bottom: 0 }],
    items: [{ name: '椅子', x: 1, y: 0, width: .5, height: .8 }, { name: '椅子', x: -1, y: 0, width: .5, height: .8 }, { name: '', x: 0, y: 0, width: 1, height: 1 }, { name: '没尺寸', x: 0, y: 0 }]
  }));
  assert.ok(s.room.x1 - s.room.x0 <= 63 && s.room.h === 20);
  assert.deepEqual(s.openings.map(o => [o.wall, o.at + o.w / 2 <= s.room.x1]), [['back', true]]);
  assert.deepEqual(s.items.map(o => o.name), ['椅子', '椅子2']);
  assert.deepEqual([s.title, s.light.name, s.subject.garments[0].detail], ['白色影棚', '右侧大窗的漫射天光', '双排六粒扣']);
  assert.deepEqual(s.look.palette, ['#111111', '#eeeeee']);
});

test('房间：主图相机一定在里面，哪怕房间估得比拍摄距离还浅', () => {
  const s = C.cpScene(survey({ camera: { distance: 9, height: 1.3, lens: 85, azimuth: 40 } })), [x, y] = C.cpDir(s.hero.side).map(v => v * s.hero.dist);
  assert.ok(inside(s, x, y));
});

test('房间：背景纸报成一整块大方块时，只留人身后那一面，人还站在原地；真家具不动', () => {
  const paper = { name: '无缝背景纸', look: '米白色，垂地平铺', shape: 'box', x: 0, y: 1.5, width: 3.2, depth: 3, height: 3.2, bottom: 0, color: '#f6f2ec', seen: true };
  for (const rotate of [0, 180]) {
    const scene = C.cpScene(survey({ room: { width: 7, depth: 8, height: 3.8, toLeft: 3.5, toBack: 2.5 }, items: [{ ...paper, rotate }] })), [o] = scene.items;
    assert.ok(o.d < .1 && Math.abs(o.y - 2.97) < .01, JSON.stringify(o));
    const { shots: [s] } = make([shot()], '3:4', scene); assert.deepEqual([s.model.x, s.model.y], [0, 0]);
  }
  for (const name of ['书柜', '背景墙柜']) assert.equal(C.cpScene(survey({ items: [{ name, shape: 'box', x: 0, y: 1, width: 1.6, depth: .5, height: 2.2, rotate: 0 }] })).items[0].d, .5);
});

test('房间：背靠左右墙放的家具，朝向超过 180° 也要转对，宽深填反了能换回来，不会插进墙里', () => {
  const item = more => ({ name: '边柜', shape: 'box', x: 2.9, y: 0, width: 1.6, depth: .4, height: .9, bottom: 0, color: '#996633', seen: false, ...more });
  const list = [item({ rotate: 270 }), item({ rotate: -90 }), item({ rotate: 270, width: .4, depth: 1.6 })].map(o => C.cpScene(survey({ items: [o] })));
  for (const s of list) {
    const [o] = s.items;
    assert.deepEqual([o.rot, o.w, o.d], [-90, 1.6, .4]); assert.ok(o.x + .2 <= s.room.x1 + 1e-9, '柜子插进右墙了');
    assert.equal(C.cpGap(o, o.x, .75), 0); assert.ok(C.cpGap(o, o.x - .75, 0) > .5);
  }
});

test('房间贴图：给显卡用的深度、补洞底图和家具颜色一样不能少', () => {
  const scene = C.cpScene(survey()), center = C.cpCenter(scene), w = 192, h = 82, back = C.cpBackdrop(scene, { data: C.cpWhite(scene, center, w, h), w, h, center });
  assert.equal(back.depth.length, back.w * back.h, '少了深度，房间会变成一片片纯色'); assert.ok(back.depth.every(v => v > 0 && v < 20)); assert.ok(back.mask.some(Boolean));
  assert.deepEqual(Object.keys(back.walls).sort(), ['back', 'ceiling', 'floor', 'front', 'left', 'right']); for (const f of Object.values(back.walls)) assert.ok(f.data.every(Number.isFinite) && f.data[3] === 1, '洞没补上');
  assert.ok(back.tint['木凳'].every(v => v > 0));
});

// ---------- 站位和姿势 ----------
test('站位：坐着的落到座位上，靠着的贴住身后那一面；附近没有能坐能靠的就留在原地', () => {
  const scene = C.cpScene(survey()), at = (m, far) => C.cpStand(scene, { x: 0, y: 0, turn: 0, ...m }, far);
  const sit = at({ pose: 'sit', x: 1.2, y: .4 }); assert.equal(sit.on, '木凳'); assert.equal(sit.seat, .45); assert.ok(Math.hypot(sit.x - 1.6, sit.y - .8) < .25);
  const lean = at({ pose: 'lean', y: 1 }); assert.deepEqual([lean.on, lean.lean], ['背景墙', 'back']); assert.ok(scene.room.y1 - lean.y < .2);
  assert.deepEqual([at({ pose: 'sit', x: 0, y: -1.5 }).on, at({ pose: 'lean', y: -1 }).pose], ['', 'stand']);
  const white = C.cpBlank(); assert.deepEqual([C.cpStand(white, { x: 0, y: 0, turn: 0, pose: 'sit' }).on, C.cpStand(white, { x: 0, y: 0, turn: 0, pose: 'lean' }).on], ['白色方凳', '白色高台']);
});

test('姿势：AI 填错、没填的手脚换成最自然的，够不着的不硬摆；现场的东西前面加记号', () => {
  const scene = C.cpScene(survey()), act = m => C.cpAct(m, scene);
  assert.deepEqual(act({}), { pose: 'stand', legs: 'easy', left: 'down', right: 'down', bend: 0, look: '', nod: null });
  assert.deepEqual([act({ pose: 'sit', left: 'fly', legs: 'fly' }).left, act({ pose: 'sit', legs: 'fly' }).legs], ['thigh', 'down']);
  assert.deepEqual([act({ pose: 'stand', left: 'seat' }).left, act({ pose: 'crouch', left: 'ground' }).left, act({ pose: 'floor', left: 'ground' }).left], ['down', 'knee', 'ground'], '蹲着的人手够不到地');
  assert.deepEqual([act({ left: '木凳', look: '大窗' }).left, act({ look: '大窗' }).look, act({ look: '45' }).look, act({ bend: 200, nod: -90 }).bend, act({ nod: -90 }).nod], ['@木凳', '@大窗', 45, 40, -25]);
  for (const k of Object.keys(C.CP_KIND)) assert.ok(Object.keys(C.CP_LEGS[k]).length && JOINTS[k], k);
});

// ---------- 机位 ----------
test('分镜：张数不够、缺机位或动作都要报错，不自己补', () => {
  const scene = C.cpScene(survey()), go = (rows, count = 1) => C.cpShots({ shots: rows }, scene, { count, ratio: '3:4', dress });
  assert.throws(() => go([shot()], 2), /只排出 1 个镜头/); assert.throws(() => C.cpShots({}, scene, { count: 1, ratio: '3:4', dress }), /只排出 0 个/);
  for (const cut of [{ size: 'huge' }, { from: null }, { action: '' }, { lens: 'x' }]) assert.throws(() => go([shot(cut)]), /第 1 个镜头缺了/);
});

test('机位：每一圈、每种景别，相机都在房间里、不插进家具，人也不站在家具里', () => {
  const rows = [];
  for (const size of Object.keys(C.CP_SIZE)) for (let from = 0; from < 360; from += 45) rows.push(shot({ size, from, aim: C.CP_SIZE[size].aim, model: { x: -2, y: -4, turn: 90, pose: 'walk' } }));
  const { scene, shots } = make(rows);
  for (const s of shots) {
    assert.ok(inside(scene, s.cam.x, s.cam.y) && s.cam.z > 0 && s.cam.z < scene.room.h, s.name);
    assert.ok(!scene.items.some(o => C.cpInItem(o, s.cam.x, s.cam.y, s.cam.z, 0)), '相机插进家具');
    assert.ok(!scene.items.some(o => C.cpUnder(o, s.model, 0)), '人站在家具里'); assert.ok(C.CP_LENS.includes(s.cam.lens));
  }
});

test('机位：地方够的时候，方向和景别照要求来，白棚里也一样', () => {
  for (const scene of [C.cpScene(survey()), C.cpBlank()]) {
    const { shots } = make(['full', 'mid', 'half', 'close', 'detail'].map(size => shot({ size, from: 330, aim: C.CP_SIZE[size].aim, lens: 50 })), '3:4', scene);
    for (const s of shots) { const f = C.cpFacts(scene, s); assert.equal(f.size, s.want.size); assert.ok(Math.abs(C.cpTurn(C.cpAz(s.cam.x - f.T[0], s.cam.y - f.T[1]) - 330)) < 3); }   // 从对准的那一点量：特写对准的是手，不是人的中心
  }
});

test('机位：人坐着靠着的东西填进 item，还是对准人；只有静物镜头才对准东西', () => {
  const { scene, shots } = make([shot({ size: 'close', aim: 'chest', item: '木凳', lens: 85 }), shot({ size: 'close', aim: 'item', item: '木凳', lens: 85 }), shot({ size: 'close', aim: 'item', item: '没有这件', lens: 85 })]);
  assert.deepEqual(shots.map(s => s.item), ['', '木凳', '']); assert.equal(C.cpFacts(scene, shots[0]).size, 'close');
});

test('机位：站着的人脚前横着一只木箱，拍鞋的相机要绕开它', () => {
  const box = { name: '木箱', shape: 'box', x: 0, y: -.34, width: .6, depth: .3, height: .35, bottom: 0, rotate: 0, color: '#c8a070', seen: true }, scene = C.cpScene(survey({ items: [box] }));
  const { shots: [s] } = make([shot({ size: 'close', aim: 'feet', height: .3, lens: 85 })], '3:4', scene);
  assert.equal(C.cpBlocked(scene, s), ''); assert.equal(C.cpBlocked(scene, { ...s, model: { ...s.model, turn: 0 }, cam: { x: 0, y: -1.3, z: .3, lens: 85 } }), '「木箱」挡在正中间');
});

test('机位：白棚里靠着台子的人不从背后拍，台子会挡住；站着的照样能拍背影', () => {
  const white = C.cpBlank(), side = (pose, from) => { const { shots: [s] } = make([shot({ from, size: 'mid', aim: 'waist', model: { turn: 0, pose } })], '3:4', white); return Math.abs(C.cpFacts(white, s).side); };
  for (const from of [175, 185, 130, 230]) assert.ok(side('lean', from) < 95, `从 ${from}° 拍`);
  assert.ok(side('lean', 60) < 65 && side('stand', 180) > 175);
  assert.match(C.cpStudioPrompt({ count: 6, ratio: '3:4' }), /从背后拍会被台子挡住/);
});

test('机位：特写写的是手捏着扣子，对准腰时手在画面边上，就改成对准手；手本来就在画面里的不动', () => {
  const white = C.cpBlank(), { shots } = make([shot({ size: 'detail', aim: 'waist', lens: 105, height: 1, model: { turn: 0, pose: 'stand', left: 'button', right: 'pocket' } }), shot({ size: 'detail', aim: 'waist', lens: 105, height: 1, model: { turn: 0, pose: 'stand', left: 'down', right: 'pocket' } })], '3:4', white);
  assert.deepEqual(shots.map(s => s.aim), ['hand', 'waist']);
  const v = C.cpEye(C.cpView(white, shots[0])).onto(C.cpAt(shots[0].model)(shots[0].model.bones.G[1])); assert.ok(Math.max(...v.map(Math.abs)) < .3, '捏扣子的手要在画面中间');
});

// 一面落地镜立在右墙前，正面朝左
const mirror = { name: '落地穿衣镜', look: '细黑边框', shape: 'box', x: 2.7, y: -1.5, width: .8, depth: .08, height: 1.9, bottom: 0, rotate: 270, color: '#202020', seen: false };
test('镜子：人背对相机、面朝镜子，镜子里照见的是正面；站得不对就照不见人', () => {
  const scene = C.cpScene(survey({ items: [mirror] })), who = m => dress(scene, m), base = { ...shot(), ratio: '3:4', item: '', aim: 'chest', place: 0 };
  const good = { ...base, model: who({ x: 1.7, y: -1.1, turn: 90, pose: 'stand' }), cam: { x: -.9, y: -2.1, z: 1.3, lens: 35 } }, m = C.cpMirror(scene, good);
  assert.equal(m.name, '落地穿衣镜'); assert.match(m.side, /正面|前侧面/); assert.match(C.cpFacts(scene, good).angle, /背/);
  assert.equal(C.cpMirror(scene, { ...good, model: who({ x: -1.5, y: 1, turn: 90, pose: 'stand' }), aim: 'item', item: '落地穿衣镜' }).side, '');
  assert.equal(C.cpMirror(C.cpScene(survey()), good), null); assert.equal(C.cpLoose(scene, good), false);
  const t = C.cpShotPrompt(scene, good, ['view', 'hero', 'face', 'pano']); assert.match(t, /【镜子】落地穿衣镜里照出的是这个人的(正|前侧)面.*左右不对调/); assert.doesNotMatch(t, /她/);
});

test('镜子：穿衣镜连底座报成半米深，也当一片镜子；镜柜不算', () => {
  const one = more => C.cpScene(survey({ items: [{ ...mirror, ...more }] })).items[0];
  const o = one({ name: '全身移动穿衣镜', depth: .5 }); assert.ok(o.d < .1 && Math.abs(o.x - 2.7) < .01 && C.cpGlass(o), JSON.stringify(o));
  const box = one({ name: '浴室镜柜', depth: .5 }); assert.ok(box.d > .4 && !C.cpGlass(box), JSON.stringify(box));
});

test('镜子：说了要照镜子，就把人和相机摆到照得见的位置；墨镜、镜头不算', () => {
  const scene = C.cpScene(survey({ items: [mirror] })), wild = { x: 2.6, y: -1.3, turn: 80, pose: 'stand' };
  const { shots: [a, b] } = make([shot({ size: 'half', aim: 'neck', from: 260, lens: 85, action: '面朝镜子站着，双手背在腰后', model: wild }), shot({ action: '戴着墨镜看向镜头', model: { x: 0, y: -1, turn: 0, pose: 'stand' } })], '3:4', scene);
  assert.match(C.cpMirror(scene, a).side, /正面|前侧面/); assert.match(C.cpFacts(scene, a).angle, /背/); assert.match(a.note, /镜子里照得见/);
  assert.ok(inside(scene, a.cam.x, a.cam.y) && inside(scene, a.model.x, a.model.y)); assert.deepEqual([b.model.x, b.model.y, /镜子/.test(b.note)], [0, -1, false]);
  assert.match(C.cpShotsPrompt(scene, { count: 6, ratio: '3:4' }), /最多 1 张拍人照镜子/); assert.doesNotMatch(C.cpShotsPrompt(C.cpScene(survey()), { count: 6, ratio: '3:4' }), /镜子/);
});

test('从机位倒算：正面、侧面、背面，光从哪边来，转到人背后左右要反过来', () => {
  const at = (from, turn = 0) => { const { scene, shots } = make([shot({ from, model: { x: 0, y: -1.5, turn, pose: 'stand' }, size: 'mid', aim: 'waist' })]); return C.cpFacts(scene, shots[0]); };
  assert.equal(at(0).angle, '正面'); assert.equal(at(90).angle, '正侧面'); assert.equal(at(180).angle, '背面');
  assert.match(at(0).light, /^右侧光/); assert.match(at(180).light, /^左侧光/); assert.match(at(90).light, /^顺光/); assert.match(at(270).light, /^逆光/);
  assert.equal(at(0).back, false); assert.equal(at(180).back, true);
});

test('取景：要求人压在哪一边，算出来就在哪一边；近景和静物不送站位剪影', () => {
  for (const place of [-.5, 0, .5]) { const { scene, shots } = make([shot({ place })]), f = C.cpFacts(scene, shots[0]); assert.equal(Math.sign(Math.round((f.spot[0] - .5) * 10)), Math.sign(place)); }
  const { scene, shots } = make([shot(), shot({ size: 'close', aim: 'neck' }), shot({ aim: 'item', item: '木凳', size: 'half' })]); assert.deepEqual(shots.map(s => C.cpLoose(scene, s)), [true, false, false]);
});

test('挡住提醒：相机挪进家具、家具挡在正中间都要说', () => {
  const { scene, shots } = make([shot({ size: 'mid', aim: 'waist' })]), s = shots[0];
  assert.equal(C.cpBlocked(scene, s), ''); assert.match(C.cpBlocked(scene, { ...s, cam: { ...s.cam, x: -2, y: -4, z: .4 } }), /撞进「布沙发」/);
  const tall = C.cpScene(survey({ items: [{ name: '立柜', shape: 'box', x: 0, y: -1.5, width: 1, depth: .4, height: 2.2, bottom: 0, color: '#333333', seen: false }] }));
  assert.match(C.cpBlocked(tall, { ...s, cam: { x: 0, y: -3, z: 1.2, lens: 50 } }), /「立柜」挡在正中间/);
});

// ---------- 发出去的文字 ----------
test('左右：动作里写的是模特自己的左右，发出去换成画面上的；从背后看反过来，侧着身按离镜头远近说', () => {
  const white = C.cpBlank(), say = '左手捏着领口，右手插进右侧裤袋，左腿搭在右膝上', at = (from, text = say) => { const { shots: [s] } = make([shot({ from, model: { turn: 0, pose: 'stand' } })], '3:4', white); return C.cpOnScreen(white, s, text); };
  assert.equal(at(0), '画面右侧的手捏着领口，画面左侧的手插进画面左侧的裤袋，画面右侧的腿搭在画面左侧的膝上');
  assert.equal(at(180), '画面左侧的手捏着领口，画面右侧的手插进画面右侧的裤袋，画面左侧的腿搭在画面右侧的膝上');
  assert.equal(at(90), '靠近镜头的手捏着领口，离镜头远的手插进离镜头远的裤袋，靠近镜头的腿搭在离镜头远的膝上'); assert.match(at(270), /^离镜头远的手捏着领口/);
  for (const t of ['左右手交叠放在膝上', '双手插兜，看向一侧', '头向自身左转约30度', '']) assert.equal(at(0, t), t);
});

test('画面外的手脚和家具不写进近景里，不然模型会退远把它们拍全；拍得到的一句不少', () => {
  const say = '立在木凳旁，左手自然垂下，右手轻捏领口，左腿微曲', pose = { x: 0, y: -1.5, turn: 0, pose: 'stand', right: 'collar' };
  const { scene, shots: [far, near] } = make([shot({ model: pose }), shot({ size: 'close', aim: 'neck', lens: 85, model: pose })]), f = C.cpFacts(scene, near);
  assert.equal(C.cpInFrame(scene, far, say), say); assert.equal(C.cpInFrame(scene, near, say), '右手轻捏领口'); assert.equal(f.size, 'close');
  for (const t of ['微微低头，眼睛看向一侧', '手工锁边的扣眼']) assert.equal(C.cpInFrame(scene, near, t), t); assert.equal(C.cpInFrame(scene, near, '唱臂在旋转'), '唱臂在旋转', '右手在画面里，手边的唱臂可以提');
  const low = make([shot({ size: 'close', aim: 'neck', lens: 85, action: '左手搭在木凳上，右腿微曲', model: { ...pose, right: 'down' } })]).shots[0], t = C.cpShotPrompt(scene, low, ['view', 'hero', 'face', 'pano']);
  assert.match(t, /【动作】照假人的姿势/, '整句都在画外，就只说照假人'); assert.match(t, /手、胯、膝盖、脚在画面外/); clean(t);
});

test('主图手里拿的东西：动作里提到才写，没提到就说这张不要画；家具名字里碰巧有同一个词不算', () => {
  const rack = { name: '唱片架', shape: 'box', x: 0, y: 1.2, width: 2, depth: .4, height: 2, bottom: 0, rotate: 0, color: '#8a5a3a', seen: true };
  const scene = C.cpScene(survey({ items: [rack], subject: { ...survey().subject, props: '右手拿着一张黑色黑胶唱片' } })), line = action => C.cpShotPrompt(scene, make([shot({ action, model: { x: 0, y: -1.5, turn: 0, pose: 'stand' } })], '3:4', scene).shots[0], ['view', 'hero', 'pano']).split('\n').find(l => l.includes('道具'));
  assert.equal(line('双手捧着唱片低头看'), '- 道具：一张黑色黑胶唱片'); assert.match(line('背对唱片架站着'), /一张黑色黑胶唱片）这张用不到，不要画出来/); assert.match(line('两手插兜站着'), /不要画出来/);
  const uses = (props, text) => C.cpUses({ ...scene, subject: { ...scene.subject, props } }, text);
  assert.ok(uses('左肩挎着棕色皮包', '右手拎着包')); assert.ok(!uses('手持纸杯', '手搭在腰上')); assert.ok(!uses('', '手搭在腰上'));
});

test('近景拍脖子拍脸，AI 让人扭头看远处：扭回来一点留住侧脸；本来拍背影的不动', () => {
  const scene = C.cpScene(survey()), turned = (s, m) => { const d = dress(s, m), a = typeof m.look === 'number' ? Math.max(-100, Math.min(100, C.cpTurn(m.look - m.turn))) : 0, [x, y] = C.cpDir(a); d.bones.F = [x, y, 0]; return d; };
  const go = (model, size = 'close', from = 45) => { const { shots: [s] } = C.cpShots({ shots: [shot({ size, aim: 'neck', from, lens: 85, model })] }, scene, { count: 1, ratio: '3:4', dress: turned }); return C.cpFacts(scene, s).looks; };
  assert.equal(go({ x: 0, y: -1.5, turn: 90, pose: 'stand', look: 180 }), '侧脸'); assert.equal(go({ x: 0, y: -1.5, turn: 90, pose: 'stand', look: 60 }), '脸正对镜头'); assert.equal(go({ x: 0, y: -1.5, turn: 200, pose: 'stand', look: 200 }), '脸背着镜头');
});

test('角度：低机位和俯拍说清楚看上去什么样，平视、近景不说；特写写明画面有多高', () => {
  const white = C.cpBlank(), { shots } = make([shot({ height: .35, lens: 35 }), shot({ height: 2.7, lens: 35 }), shot({ height: 1.2 }), shot({ size: 'detail', aim: 'neck', lens: 105 }), shot({ size: 'close', aim: 'neck', lens: 85 })], '3:4', white), tilt = shots.map(s => C.cpTiltText(white, s));
  assert.match(tilt[0], /只有小腿那么高.*头在高处/); assert.match(tilt[1], /高过头顶往下看/); assert.deepEqual(tilt.slice(2), ['', '', '']);
  const near = shots.map(s => C.cpNearText(s, C.cpFacts(white, s))); assert.match(near[3], /^特写，画面从上到下只有 (2|3)\d 厘米，被肩颈/); assert.match(near[4], /^近景，画面从上到下只有 5\d 厘米/); assert.deepEqual(near.slice(0, 3), ['', '', '']);
  const { scene, shots: [low] } = make([shot({ height: .35, lens: 28 })]); assert.match(C.cpShotPrompt(scene, low, ['view', 'hero', 'face', 'pano']), /【机位】.*从低处往上看/);
});

test('出图要求：参考图编号对得上，衣服逐件写到，没有空洞；拍到背面要提醒按常规结构', () => {
  const { scene, shots } = make([shot(), shot({ from: 180, model: { x: 0, y: -1.5, turn: 0, pose: 'stand' } }), shot({ size: 'close', aim: 'neck' }), shot({ size: 'detail', aim: 'hand' }), shot({ aim: 'item', item: '木凳', size: 'half' })]);
  const texts = shots.map(s => C.cpShotPrompt(scene, s, ['view', ...(C.cpLoose(scene, s) ? ['mask'] : []), 'hero', 'face', 'pano']));
  for (const t of texts) { clean(t); for (const w of ['灰色西装：双排六粒扣', '黑皮鞋', '面部放大', '空景全景']) assert.ok(t.includes(w), w); }
  assert.match(texts[0], /图2：站位剪影，和图1是/); assert.match(texts[0], /图3：已经拍好的主视觉/); assert.doesNotMatch(texts[2], /站位剪影/);
  assert.match(texts[1], /后背，按常规结构/); assert.doesNotMatch(texts[0], /后背，按常规结构/);
  assert.match(texts[2], /不要退远拍成半身/); assert.match(texts[3], /特写，从上到下只有/); assert.match(texts[4], /画面对准木凳/);
  assert.match(texts[0], /【情绪】平静/); assert.doesNotMatch(texts[3], /【情绪】/, '脸不入画就别提神情，不然会去画脸'); assert.match(texts[0].slice(0, 60), /一次快门，一个画面.*不是上下或左右两格的拼图/);
});

test('推算、全景、排镜头的要求：客户写的描述和主题带得进去，没写就不留空行', () => {
  const scene = C.cpScene(survey()), center = C.cpCenter(scene);
  assert.match(C.cpSurveyPrompt('左边要有落地窗'), /左边要有落地窗/); assert.match(C.cpPanoPrompt(scene, center, '左边要有落地窗'), /左边要有落地窗/); clean(C.cpPanoPrompt(scene, center)); clean(C.cpSurveyPrompt(''));
  assert.match(C.cpPanoPrompt(scene, center), /一共 3 件/); assert.match(C.cpSurveyPrompt(''), /摄影器材一律不写/); assert.match(C.cpSurveyPrompt(''), /背靠右墙是 270/);
  for (const q of [C.cpShotsPrompt(scene, { count: 9, ratio: '3:4', theme: '周末听唱片' }), C.cpStudioPrompt({ count: 9, ratio: '3:4', theme: '周末听唱片' })]) { assert.match(q, /9 (个新镜头|张)/); assert.match(q, /客户给的主题：周末听唱片/); clean(q); }
  assert.doesNotMatch(C.cpStudioPrompt({ count: 6, ratio: '3:4' }), /客户给的主题|现场某样东西/); assert.match(C.cpShotsPrompt(scene, { count: 6, ratio: '3:4' }), /矮木箱、矮凳只能坐、踩、搭脚/);
  const touch = '呢料的绒毛', { shots } = make([shot({ size: 'far', lens: 24, touch }), shot({ touch })]), t = shots.map(s => C.cpShotPrompt(scene, s, ['view', 'hero', 'face', 'pano']));
  assert.doesNotMatch(t[0], /要看清/); assert.match(t[1], /【要看清】呢料的绒毛/);
});

test('近景附上主图里同一块衣服的放大：领口在脸下面，鞋在人的下沿；全身、背面、静物、主图没拍到的不附', () => {
  const W = 900, H = 1200, near = (aim, more = {}) => make([shot({ size: 'close', aim, height: aim === 'feet' ? .4 : 1.3, ...more })]), crop = ({ scene, shots }) => C.cpPartCrop(scene, shots[0], W, H);
  const neck = crop(near('neck')), feet = crop(near('feet'));                       // 主图里脸在 120～240 像素高、人到 1140
  for (const b of [neck, feet, crop(near('chest')), crop(near('waist'))]) assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H && b.w > 200, JSON.stringify(b));
  assert.ok(neck.y < 240 && neck.y + neck.h > 340 && neck.y + neck.h < 600, JSON.stringify(neck)); assert.ok(feet.y < 1060 && feet.y + feet.h >= 1140, JSON.stringify(feet));
  assert.equal(crop(make([shot()])), null); assert.equal(crop(near('neck', { from: 180, model: { x: 0, y: -1.5, turn: 0, pose: 'stand' } })), null); assert.equal(crop(make([shot({ aim: 'item', item: '木凳', size: 'close' })])), null);
  const bust = C.cpScene(survey({ boxes: { face: [150, 350, 550, 650], person: [50, 100, 1000, 900] } })), at = aim => crop(make([shot({ size: 'close', aim })], '3:4', bust));
  assert.equal(at('feet'), null, '半身主图里没有鞋'); assert.equal(at('waist'), null, '半身主图里没有腰');
  const { scene, shots } = near('neck'), t = C.cpShotPrompt(scene, shots[0], ['view', 'hero', 'face', 'part', 'pano']); assert.match(t, /图4：图2里肩颈这一块的放大/); clean(t);
  const b = C.cpFaceCrop({ x: .9, y: 0, w: .1, h: .1 }, W, H); assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H && b.w > 90);
});

test('平面图和分镜表：没有坏数字，每个机位都在，名字里的尖括号不会变成标签', () => {
  const { scene, shots } = make([shot(), shot({ from: 120 }), shot({ from: 240 })], '3:4', C.cpScene(survey({ items: [{ name: '<b onload=x>', x: 1, y: 0, width: .5, height: .5 }] })));
  for (const sel of [-1, 0, 2]) { const svg = C.cpPlan(scene, shots, { sel }); assert.doesNotMatch(svg, /NaN|undefined|Infinity|<b /); assert.equal([...svg.matchAll(/data-cam="\d"/g)].length, 3); assert.equal(/data-who/.test(svg), sel >= 0); }
  assert.doesNotMatch(C.cpPlan(C.cpScene(survey({ kind: 'outdoor', openings: [], items: [] }))), /NaN|undefined/);
  const t = C.cpSheet(scene, make([shot(), shot({ name: '背影', from: 180, model: { x: 0, y: -1.5, turn: 0, pose: 'stand' } })], '3:4', scene).shots, '安静的午后'); for (const w of ['白色影棚｜安静的午后', '01　站姿', '02　背影', '拍背面', '动作　两手插兜站着']) assert.ok(t.includes(w), w);
});

// ---------- 照片 ----------
test('实景对没对准：和白模一致的算对准，转开、打乱、一张白板都不算', () => {
  const scene = C.cpScene(survey({ items: [] })), center = C.cpCenter(scene), w = 384, h = 164, pano = { data: C.cpWhite(scene, center, w, h), w, h };
  assert.ok(C.cpAlign(pano, pano) > C.CP_ALIGN);
  const roll = deg => { const d = Math.round(w * deg / 360), data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { const x = i % w, k = (i - x + (x + d) % w) * 4; data.set(pano.data.subarray(k, k + 4), i * 4); } return { data, w, h }; };
  for (const deg of [40, 90, 180, 300]) assert.ok(C.cpAlign(pano, roll(deg)) < C.CP_ALIGN, `转开 ${deg}° 也当成对准了`);
  assert.ok(C.cpAlign(pano, { data: new Uint8ClampedArray(w * h * 4).fill(230), w, h }) < C.CP_ALIGN, '一张白板不能算对准');
});

test('实景对没对准：纯色影棚四面墙差不多白、前后左右又对称，画对了不能误报', () => {
  const wall = c => ({ name: '白墙', color: c }), box = (name, x, y, color) => ({ name, shape: 'box', x, y, width: 1, depth: .5, height: 1.2, bottom: 0, rotate: 0, color, seen: false });
  const scene = C.cpScene(survey({ room: { width: 7, depth: 7, height: 4.5, toLeft: 3.5, toBack: 2.5 }, floor: { name: '米白背景纸', color: '#f3eee9' }, ceiling: { name: '白顶', color: '#f8f8f8' }, walls: { back: wall('#f6f2ec'), front: wall('#ffffff'), left: wall('#fafafa'), right: wall('#fafafa') }, items: [box('矮桌', -2.6, 1.6, '#c4a37a'), box('木箱', 2.6, -3.6, '#cfc0aa')] }));
  const center = C.cpCenter(scene), w = 384, h = 164, pano = { data: C.cpWhite(scene, center, w, h), w, h };
  // 实景的光影和白模不会一样：压一层绕房间一圈慢慢变化的明暗、一层颗粒。明暗起伏比家具和墙的反差还大，也不能当成没画对
  for (const [k, a, b] of [[.8, 20, 0], [.5, 38, 22]]) {
    const real = { data: pano.data.map((v, i) => { const u = (i >> 2) % w / w * 2 * Math.PI; return i % 4 === 3 ? 255 : v * k + 40 + a * Math.sin(u) + b * Math.sin(2 * u + 1) + (i * 7919 % 13) - 6; }), w, h }, fit = C.cpAlign(pano, real);
    assert.ok(fit > C.CP_ALIGN, `明暗起伏 ${a + b}：${fit}`);
  }
});

test('局部重画：送去重画的范围装得下框、不出界；贴回时框外最外一圈的像素一个不动', () => {
  const ratios = ['1:1', '3:4', '4:3', '16:9'], W = 1200, H = 1600;
  for (const box of [{ x: .4, y: .5, w: .2, h: .1 }, { x: 0, y: 0, w: .95, h: .9 }, { x: .93, y: .95, w: .07, h: .05 }, { x: .1, y: .1, w: .8, h: .03 }]) {
    const a = C.cpFixArea(box, W, H, ratios); assert.ok(ratios.includes(a.ratio)); assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H);
    assert.ok(a.x <= box.x * W + 1 && a.y <= box.y * H + 1 && a.x + a.w >= (box.x + box.w) * W - 1 && a.y + a.h >= (box.y + box.h) * H - 1, JSON.stringify([box, a]));
  }
  const box = { x: .4, y: .5, w: .2, h: .1 }, a = C.cpFixArea(box, W, H, ratios), old = new Uint8ClampedArray(a.w * a.h * 4).fill(90), now = new Uint8ClampedArray(a.w * a.h * 4).fill(98), out = C.cpMerge(old, now, a.w, a.h, a, box, W, H), px = (x, y) => out[(y * a.w + x) * 4];
  for (const [x, y] of [[0, 0], [a.w - 1, 0], [Math.floor(a.w / 2), 0], [0, a.h - 1], [a.w - 1, Math.floor(a.h / 2)]]) assert.equal(px(x, y), 90);
  now.forEach((_, i) => { const p = i >> 2, x = p % a.w, y = Math.floor(p / a.w); if (Math.hypot(x - a.w / 2, y - a.h / 2) < 40) now[i] = 200; });
  const m = C.cpMerge(old, now, a.w, a.h, a, box, W, H); assert.ok(m[(Math.floor(a.h / 2) * a.w + Math.floor(a.w / 2)) * 4] > 180, '框里要用新画的');
});

test('认得出拼成两格的成片：缝要贯穿正中才算，偏一点的地平线、衣服中缝、不到一半的线都不算', () => {
  const n = 512, look = cut => {
    const d = new Uint8ClampedArray(n * n * 4).fill(255);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) d[(y * n + x) * 4 + c] = 200 + x / 40 - y / 60 + (x * 7 + y * 13) % 3 - cut(x, y);      // 慢慢变化的背景，加一点颗粒
    return C.cpSplit(d);
  };
  assert.equal(look(() => 0), ''); assert.equal(look((x, y) => y < 256 ? 0 : 8), '上下', '两格背景几乎一样也要认出来'); assert.equal(look(x => x < 256 ? 0 : 60), '左右');
  assert.equal(look((x, y) => y < 236 ? 0 : 60), '', '地平线偏上一点'); assert.equal(look((x, y) => x > 252 && x < 257 && y > 130 && y < 430 ? 60 : 0), '', '衣服中缝'); assert.equal(look((x, y) => y > 255 && x < 240 ? 60 : 0), '', '不到一半的线，比如桌沿');
});
