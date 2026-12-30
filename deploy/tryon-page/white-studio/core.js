// 摄影棚的计算部分，从上一版「套图裂变」搬过来：核对 AI 推算的房间和排的镜头、推机位、画白模全景、拼提示词。
// 不碰页面、网络和三维引擎，可以单独跑测试（tests/studio-core.test.mjs）。
//
// 坐标和平面图一致，单位米：原点是主图里模特的脚下，+x 是画面右边，+y 是背景墙方向，z 向上。
// 方位角：0° 是主图相机那一侧，90° 画面右边，180° 背景墙，270° 画面左边。光从哪来、人朝哪、相机架在哪，都用这一套角度。
// 甲方白棚的角度也是这样定的，镜头也都按画面长边 36mm 算；只有坐标换了名字：她的 x = x，y = z，z = -y。
const CP_RAD = Math.PI / 180;
const cpClamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cpDir = az => [Math.sin(az * CP_RAD), -Math.cos(az * CP_RAD)];
const cpAz = (x, y) => (Math.atan2(x, -y) / CP_RAD + 360) % 360;
const cpTurn = d => ((d % 360) + 540) % 360 - 180;             // 归到 -180～180
const cpNum = v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(+v) ? +v : null;
const cpText = (v, max = 60) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max).replace(/[\s。；，、;,]+$/, '') : '';   // 末尾的标点去掉，拼进句子里才不会出现两个句号
const cpHex = (v, def) => /^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : def;
const cpRGB = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };

const CP_WALL = { back: '背景墙', front: '主图相机身后的墙', left: '左墙', right: '右墙' };
// 景别：画面从上到下能装下几倍身高，默认对准身体的哪个高度
const CP_SIZE = {
  far: { name: '远景', k: 2.35, aim: 'body' }, full: { name: '全身', k: 1.24, aim: 'body' }, mid: { name: '七分身', k: .84, aim: 'waist' },
  half: { name: '半身', k: .55, aim: 'chest' }, close: { name: '近景', k: .32, aim: 'neck' }, detail: { name: '特写', k: .17, aim: 'hand' }
};
const CP_AIM = { face: '脸', neck: '肩颈', chest: '胸口', waist: '腰', hand: '手', body: '全身', knee: '膝盖', feet: '脚和鞋' };
const CP_LENS = [18, 24, 28, 35, 50, 70, 85, 105, 135];

// ---------- 勘景结果：缺了搭棚必需的数字就报错，不拿默认房间冒充 ----------
// 一件家具占的地方。宽深按它自己的正面量，rot 是正面朝的方位角，ex、ey 是转过以后在房间里占的半宽和半深。少了名字、位置或大小的丢掉
function cpFit(o, hx, hy) {
  const name = cpText(o.name, 20), size = v => cpNum(v) === null ? null : cpClamp(+v, .05, 20), round = o.shape === 'round', rot = cpTurn(cpNum(o.rotate) ?? 0), a = rot * CP_RAD, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  let x = cpNum(o.x), y = cpNum(o.y), w = size(o.width), d = size(o.depth) ?? w;
  if (!name || x === null || y === null || w === null || cpNum(o.height) === null) return null;
  // AI 有时改按房间的方向量，朝左右两边放的就宽深颠倒了：正面本来就比侧面宽，反了换回来
  if (!round && s > .7 && w < d) [w, d] = [d, w];
  // 背景纸、背景布是挂着的一张薄片。AI 常把垂下来再铺到地上的那一整片报成一个大方块，主图里的人就站进方块里了：只留离主图相机最远的那一面
  if (d > .3 && /^(?!.*[柜桌台椅凳箱])(.*背景(纸|布|板|幕|墙)|.*无缝|.*幕布|.*无影墙|.*天幕)/.test(name)) {
    const k = d / 2 - .03, far = p => Math.hypot(p[0] - hx, p[1] - hy);
    [[x, y]] = [k, -k].map(k => [x - Math.sin(a) * k, y + Math.cos(a) * k]).sort((p, q) => far(q) - far(p)); d = .06;
  }
  // 落地镜常连着底座报成三四十厘米深，照样是一片镜子
  if (!round && d > .1 && /镜/.test(name) && !/眼镜|墨镜|镜头|望远镜|[柜桌台架箱灯]/.test(name)) d = .06;
  return { o, name, round, x, y, w, d, rot, ex: round ? w / 2 : (w * c + d * s) / 2, ey: round ? w / 2 : (w * s + d * c) / 2 };
}
function cpScene(raw) {
  const miss = what => { throw new Error('AI 这次没有推算出' + what + '，请重新生成一次。'); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) miss('场景');
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const must = (v, lo, hi, what) => { const n = cpNum(v); if (n === null) miss(what); return cpClamp(n, lo, hi); };
  const opt = (v, lo, hi, def) => { const n = cpNum(v); return n === null ? def : cpClamp(n, lo, hi); };
  const room = obj(raw.room), cam = obj(raw.camera), li = obj(raw.light), sub = obj(raw.subject), look = obj(raw.look), boxes = obj(raw.boxes);
  const w = must(room.width, 2.4, 60, '房间宽度'), d = must(room.depth, 2.4, 60, '房间深度'), h = must(room.height, 2.2, 20, '层高');
  const toLeft = cpClamp(must(room.toLeft, 0, 60, '人物到左墙的距离'), .3, w - .3);
  const toBack = cpClamp(must(room.toBack, 0, 60, '人物到背景墙的距离'), .15, d - .8);
  const dist = must(cam.distance, .5, 14, '主图相机的距离');
  const side = cpClamp(cpTurn(opt(cam.azimuth, -720, 720, 0)), -70, 70), [hx, hy] = cpDir(side).map(n => n * dist);
  // 主图相机必须在棚里；家具量出来比墙还远，说明墙估近了。都让墙往外退（最多 1.5 米），不把家具往人身上挤
  const rows = (Array.isArray(raw.items) ? raw.items : []).slice(0, 14).map(o => cpFit(obj(o), hx, hy)).filter(Boolean);
  const x0 = Math.min(hx - .5, Math.max(-toLeft - 1.5, Math.min(-toLeft, ...rows.map(q => q.x - q.ex)))), x1 = Math.max(hx + .5, Math.min(w - toLeft + 1.5, Math.max(w - toLeft, ...rows.map(q => q.x + q.ex))));
  const y0 = Math.min(hy - .5, Math.max(toBack - d - 1.5, Math.min(toBack - d, ...rows.map(q => q.y - q.ey)))), y1 = Math.min(toBack + 1.5, Math.max(toBack, ...rows.map(q => q.y + q.ey)));
  const surface = (v, def) => ({ name: cpText(obj(v).name, 40), color: cpHex(obj(v).color, def) });
  const walls = {};
  for (const k of Object.keys(CP_WALL)) walls[k] = surface(obj(raw.walls)[k], '#dcd7ce');
  const openings = (Array.isArray(raw.openings) ? raw.openings : []).slice(0, 12).map(o => {
    o = obj(o);
    if (!CP_WALL[o.wall]) return null;
    const side = o.wall === 'left' || o.wall === 'right', lo = side ? y0 : x0, hi = side ? y1 : x1;
    const ow = opt(o.width, .2, hi - lo, null), oh = opt(o.height, .2, h, null), at = cpNum(o.center);
    if (ow === null || oh === null || at === null) return null;
    const kind = ['window', 'door', 'panel'].includes(o.kind) ? o.kind : 'panel';
    return { wall: o.wall, kind, name: cpText(o.name, 24) || { window: '窗', door: '门', panel: '墙面' }[kind], at: cpClamp(at, lo + ow / 2, hi - ow / 2), w: ow,
      z: opt(o.bottom, 0, h - oh, 0), h: oh, light: kind === 'window' && o.light !== false, color: cpHex(o.color, kind === 'window' ? '#f7f7f2' : '#8a6a4f') };
  }).filter(Boolean);
  const used = new Set(), cap = Math.max(x1 - x0, y1 - y0), keep = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : cpClamp(v, lo, hi), items = rows.map(({ o, round, ...q }) => {
    let name = q.name; for (let n = 2; used.has(name); n++) name = q.name + n;      // 分镜靠名字找东西，重名的补上序号
    used.add(name);
    const ih = opt(o.height, .01, h, 0);
    return { name, shape: round ? 'round' : 'box', x: keep(q.x, x0 + q.ex, x1 - q.ex), y: keep(q.y, y0 + q.ey, y1 - q.ey), w: Math.min(q.w, cap), d: Math.min(q.d, cap), h: ih,
      z: opt(o.bottom, 0, h - ih, 0), rot: q.rot, color: cpHex(o.color, '#b9b2a6'), look: cpText(o.look, 60), seen: o.seen === true };
  });
  // 归一化方框 [上, 左, 下, 右]，0～1000
  const box = v => {
    if (!Array.isArray(v) || v.length !== 4) return null;
    const [t, l, b, r] = v.map(n => cpNum(n) === null ? NaN : cpClamp(+n, 0, 1000) / 1000);
    return b - t > .01 && r - l > .01 ? { x: l, y: t, w: r - l, h: b - t } : null;
  };
  const garments = (Array.isArray(sub.garments) ? sub.garments : []).slice(0, 8).map(g => ({ name: cpText(obj(g).name, 30), detail: cpText(obj(g).detail, 160) })).filter(g => g.name);
  if (!garments.length) miss('人物的穿着');
  return {
    title: cpText(raw.title, 14) || '主图场景', kind: ['indoor', 'studio', 'outdoor'].includes(raw.kind) ? raw.kind : 'indoor',
    room: { x0, x1, y0, y1, h }, floor: surface(raw.floor, '#8d8a85'), ceiling: surface(raw.ceiling, '#ebe8e2'), walls, openings, items,
    light: { az: (must(li.azimuth, -360, 720, '光的方向') + 720) % 360, el: opt(li.elevation, 0, 90, 35), hard: li.quality === 'hard', name: cpText(li.name, 60) || '主图里的光' },
    hero: { dist, height: must(cam.height, .1, 4, '主图相机的高度'), lens: opt(cam.lens, 14, 200, 50), side },
    subject: { person: cpText(sub.person, 200), height: opt(sub.height, 1.2, 2.1, 1.7), garments, props: cpText(sub.props, 80), turn: opt(sub.facing, -180, 360, 0), pose: cpText(sub.pose, 120), face: box(boxes.face), body: box(boxes.person) },
    look: { mood: cpText(look.mood, 60), grade: cpText(look.grade, 160), palette: (Array.isArray(look.palette) ? look.palette : []).map(c => cpHex(c, '')).filter(Boolean).slice(0, 5) },
    guess: cpText(raw.guess, 120)
  };
}

// ---------- 机位 ----------
// 画面长边按全画幅的 36mm 算：同一支镜头横拍竖拍装下的范围和真相机一致
function cpFov(lens, ratio) {
  const [a, b] = ratio.split(':').map(Number), r = a / b, sw = r >= 1 ? 36 : 36 * r, sh = r >= 1 ? 36 / r : 36;
  return { tx: sw / 2 / lens, ty: sh / 2 / lens };              // 半视角的正切
}
// 某一点离一件家具的边还有多远（俯视），在里面是 0
function cpGap(o, x, y) {
  const c = Math.cos(o.rot * CP_RAD), s = Math.sin(o.rot * CP_RAD), dx = x - o.x, dy = y - o.y, u = Math.abs(dx * c + dy * s), v = Math.abs(dy * c - dx * s);
  return o.shape === 'round' ? Math.max(0, Math.hypot(u, v) - o.w / 2) : Math.hypot(Math.max(0, u - o.w / 2), Math.max(0, v - o.d / 2));
}
const cpInItem = (o, x, y, z, pad = .08) => z <= o.z + o.h + pad && z >= o.z - pad && cpGap(o, x, y) <= pad;
// 人坐在哪：脚下那件家具。椅子沙发量的是靠背高度，座面按 0.45 米算；高过 0.95 米的坐不上去
const cpSitZ = o => o.z > .1 || o.h < .2 ? 0 : /[椅沙凳榻床]/.test(o.name) ? Math.min(o.h, .45) : o.h < .95 ? o.h : 0;
const cpUnder = (o, m, pad) => cpInItem({ ...o, z: 0, h: 9 }, m.x, m.y, 0, pad);
// ---------- 站位 ----------
// 靠得住的面：半人高以上的家具和四面墙，由近到远。每个面给出面上的点、朝外的方位角、叫什么
function cpFaces(scene, x, y) {
  const { x0, x1, y0, y1 } = scene.room, out = [];
  if (scene.kind !== 'outdoor') out.push({ name: CP_WALL.back, x, y: y1, az: 0 }, { name: CP_WALL.front, x, y: y0, az: 180 }, { name: CP_WALL.left, x: x0, y, az: 90 }, { name: CP_WALL.right, x: x1, y, az: 270 });
  for (const o of scene.items) {
    if (o.z > .15 || o.h < .62 || cpGlass(o) || /灯|植|树|花|帘/.test(o.name)) continue;
    const c = Math.cos(o.rot * CP_RAD), s = Math.sin(o.rot * CP_RAD), dx = x - o.x, dy = y - o.y, u = dx * c + dy * s, v = dy * c - dx * s, hu = o.w / 2, hv = o.d / 2, l = Math.hypot(u, v) || 1e-6;
    // 圆的只有朝着人的那一点；方的四个面各取离人最近的一点，离边角至少 12 厘米
    const keep = (n, r) => cpClamp(n, Math.min(0, .12 - r), Math.max(0, r - .12));
    const faces = o.shape === 'round' ? [[u / l * hu, v / l * hu, u / l, v / l]] : [[hu, keep(v, hv), 1, 0], [-hu, keep(v, hv), -1, 0], [keep(u, hu), hv, 0, 1], [keep(u, hu), -hv, 0, -1]];
    for (const [p, q, a, b] of faces) out.push({ name: o.name, x: o.x + p * c - q * s, y: o.y + p * s + q * c, az: cpAz(a * c - b * s, a * s + b * c) });
  }
  return out.map(f => ({ ...f, gap: Math.hypot(f.x - x, f.y - y) })).sort((a, b) => a.gap - b.gap);
}
// 人放在哪：坐着的落在座位上，靠着的贴住身后那一面，站着蹲着的从家具里挪出来。
// 顺便记下 seat 座面离地多高、lean 靠在哪一侧（back 背后、l 自己的左边、r 右边）、on 坐的靠的是什么。白棚里没有家具，坐和靠都用白色道具
function cpStand(scene, was, far = 1.2) {
  const { x0, x1, y0, y1 } = scene.room, m = { ...was, seat: 0, lean: '', on: '' };
  if (scene.kind === 'white') return m.pose === 'sit' ? { ...m, seat: .45, on: '白色方凳' } : m.pose === 'lean' ? { ...m, lean: 'back', on: '白色高台' } : m;
  if (m.pose === 'sit') {
    const o = scene.items.filter(o => cpSitZ(o) && cpUnder(o, m, .05)).sort((a, b) => cpSitZ(b) - cpSitZ(a))[0] || scene.items.filter(o => cpSitZ(o) && cpGap(o, m.x, m.y) < far).sort((a, b) => cpGap(a, m.x, m.y) - cpGap(b, m.x, m.y))[0];
    if (!o) return m;
    // 有靠背的椅子，人不能反着坐进靠背里
    const off = cpTurn(m.turn - o.rot), turn = /[椅沙榻]/.test(o.name) && o.h > .6 && Math.abs(off) > 80 ? (o.rot + (Math.abs(off) > 130 ? 0 : Math.sign(off) * 80) + 360) % 360 : m.turn;
    const c = Math.cos(o.rot * CP_RAD), s = Math.sin(o.rot * CP_RAD), [fx, fy] = cpDir(turn), fu = fx * c + fy * s, fv = fy * c - fx * s, hu = o.w / 2, hv = (o.shape === 'round' ? o.w : o.d) / 2, inn = (n, r) => { const k = Math.max(0, r - .16); return cpClamp(n, -k, k); };
    const u = inn((m.x - o.x) * c + (m.y - o.y) * s, hu), v = inn((m.y - o.y) * c - (m.x - o.x) * s, hv);
    // 小腿要垂在座位外面：离前沿 18～40 厘米，坐得太靠里就往前挪
    const edge = Math.min(Math.abs(fu) > .01 ? ((fu > 0 ? hu : -hu) - u) / fu : 9, Math.abs(fv) > .01 ? ((fv > 0 ? hv : -hv) - v) / fv : 9), go = edge - cpClamp(edge, .18, .4 * scene.subject.height / 1.8), a = u + fu * go, b = v + fv * go;
    return { ...m, x: o.x + a * c - b * s, y: o.y + a * s + b * c, turn, seat: cpSitZ(o), on: o.name };
  }
  if (m.pose === 'lean') {
    const f = cpFaces(scene, m.x, m.y).find(f => f.gap < far), off = f ? cpTurn(m.turn - f.az) : 180;
    // 背靠着，或者侧身靠着。面朝着它的，就是站在它跟前
    if (Math.abs(off) <= 130) {
      const side = Math.abs(off) > 48, [nx, ny] = cpDir(f.az), k = side ? .27 : .16;
      return { ...m, x: f.x + nx * k, y: f.y + ny * k, turn: (side ? f.az + Math.sign(off) * 90 : f.az + off * .5) % 360, lean: side ? off > 0 ? 'l' : 'r' : 'back', on: f.name };
    }
    m.pose = 'stand'; m.legs = 'easy';
  }
  const gap = { walk: .34, crouch: .3, floor: .34 }[m.pose] || .16;      // 走动、蹲着、席地的人占的地方大，要离得更远
  const hit = p => scene.items.find(o => o.h > .12 && o.z < 1.2 && cpUnder(o, p, gap - .02)), o = hit(m);
  if (!o) return m;
  const c = Math.cos(o.rot * CP_RAD), s = Math.sin(o.rot * CP_RAD), dx = m.x - o.x, dy = m.y - o.y, u = dx * c + dy * s, v = -dx * s + dy * c;
  const hu = o.w / 2 + gap, hv = (o.shape === 'round' ? o.w : o.d) / 2 + gap;
  return [[hu, v], [-hu, v], [u, hv], [u, -hv]].map(([a, b]) => ({ ...m, x: o.x + a * c - b * s, y: o.y + a * s + b * c }))
    .filter(p => p.x > x0 + .25 && p.x < x1 - .25 && p.y > y0 + .25 && p.y < y1 - .15 && !hit(p))
    .sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0] || m;
}

// ---------- 取景 ----------
// model.bones 是假人的关节，由 body.js 算好：米，面朝 -y，原点在脚下，坐着蹲着的高低已经算在里面。
// H 头中心、T 头顶、C 下巴、F 脸朝的方向；S 肩 E 肘 W 腕 G 手心 P 胯 K 膝 A 踝 都是两个：[画面左 = 自己的右边, 画面右 = 自己的左边]
const cpMid = (a, b, k = .5) => a.map((n, i) => n + (b[i] - n) * k);
function cpAt(m) {
  const c = Math.cos(m.turn * CP_RAD), s = Math.sin(m.turn * CP_RAD);
  return v => [m.x + v[0] * c - v[1] * s, m.y + v[0] * s + v[1] * c, v[2]];
}
// 画面中心对准的点：手取离相机近的一只，脚分得开时也取近的一只，全身取整个人的正中
function cpAimPoint(scene, shot) {
  const it = shot.item && scene.items.find(o => o.name === shot.item), m = shot.model;
  if (it) return [it.x, it.y, it.z + it.h / 2];
  const b = m.bones, at = cpAt(m), chest = cpMid(...b.S), hip = cpMid(...b.P), [ux, uy] = shot.cam ? [shot.cam.x - m.x, shot.cam.y - m.y] : cpDir(shot.want.az);
  const near = pair => { const [p, q] = pair.map(at); return (p[0] - q[0]) * ux + (p[1] - q[1]) * uy >= 0 ? p : q; };
  if (shot.aim === 'hand') return near(b.G);
  if (shot.aim === 'body') {
    const all = [b.T, b.H, ...b.S, ...b.E, ...b.W, ...b.K, ...b.A], half = i => (Math.min(...all.map(v => v[i])) + Math.max(...all.map(v => v[i]))) / 2;
    return at([half(0), half(1), half(2)]);
  }
  if (shot.aim === 'feet' && Math.hypot(b.A[0][0] - b.A[1][0], b.A[0][1] - b.A[1][1]) > .32) return near(b.A);
  return at({ face: b.H, neck: cpMid(chest, b.H, .35), chest: cpMid(chest, hip, .15), waist: cpMid(chest, hip, .65), knee: cpMid(...b.K), feet: cpMid(...b.A) }[shot.aim]);
}
// 相机看向哪里。place 是人在画面左右的位置：-1 最左，0 居中，1 最右
function cpView(scene, shot) {
  if (shot.view) return shot.view;
  const { cam } = shot, T = cpAimPoint(scene, shot), pos = [cam.x, cam.y, cam.z], dx = T[0] - cam.x, dy = T[1] - cam.y, l = Math.hypot(dx, dy) || 1e-6;
  const side = -(shot.place || 0) * cpFov(cam.lens, shot.ratio).tx * Math.hypot(l, T[2] - cam.z);
  return { pos, target: [T[0] + dy / l * side, T[1] - dx / l * side, T[2]], lens: cam.lens, ratio: shot.ratio };
}
const cpLensNear = v => CP_LENS.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
// 人坐着、靠着的那件家具，挡一点不算挡。站着走着的不一样：脚边的木箱横在镜头前就是挡住了
const cpHold = (o, m) => o.name === m.on || m.pose !== 'stand' && m.pose !== 'walk' && cpUnder(o, m, .2);
// 按“从哪个方向、多高、几号镜头、拍多大”推出相机位置。棚子不够深就换广一点的镜头保住景别；没地方站就依次试：
// 往旁边挪一点 → 换到人的另一侧 → 人和相机一起转。后两种看到的还是原来那一面，想拍背影就还是背影
function cpPlace(scene, shot, want) {
  const { x0, x1, y0, y1, h } = scene.room, T = cpAimPoint(scene, shot), item = shot.item && scene.items.find(o => o.name === shot.item), pad = .25;
  const span = item ? Math.max(item.h, item.w) * 2.1 : CP_SIZE[want.size].k * scene.subject.height;
  const z = cpClamp(want.height, .12, h - .12), dz = z - T[2], lens = cpLensNear(want.lens), dist = span / 2 / cpFov(lens, shot.ratio).ty;
  const run = Math.max(.15, Math.sqrt(Math.max(0, dist * dist - dz * dz)));
  // 相机要在棚里、不能插进家具，也不能让家具把对准的地方整个挡住
  const solid = scene.items.filter(o => o !== item && !cpHold(o, shot.model));
  const see = want.size === 'full' && !item ? [T, [T[0], T[1], .2]] : [T];            // 全身照连脚都要看得见
  const free = (x, y) => {
    if (x < x0 + pad || x > x1 - pad || y < y0 + pad || y > y1 - pad || scene.items.some(o => cpInItem(o, x, y, z))) return false;
    for (const p of see) for (let k = .06; k < .92; k += .06) if (solid.some(o => cpInItem(o, x + (p[0] - x) * k, y + (p[1] - y) * k, z + (p[2] - z) * k, 0))) return false;
    return true;
  };
  const rel = cpTurn(want.az - shot.model.turn), other = -2 * rel, lean = !!shot.model.lean, rest = lean || shot.model.pose === 'sit', tight = rest ? .6 : .7;
  const tries = [0, 12, -12, 25, -25, 40, -40].map(turn => ({ turn, how: turn ? 'near' : '' }));
  if (!item && Math.abs(rel) > 20 && Math.abs(rel) < 160) tries.push(...[0, 12, -12, 25, -25].map(d => ({ turn: other + d, how: 'other' })));
  // 靠着的人不能离开身后那面，只能相机自己往旁边绕
  if (!item) tries.push(...(lean ? [65, -65, 90, -90, 120, -120, 180] : [180, 150, -150, 120, -120, 90, -90, 65, -65]).map(turn => ({ turn, how: lean ? 'near' : 'both' })));
  let best = null;
  for (const { turn, how } of tries) {
    if (rest && how === 'both' && best && best.k > .4) break;       // 坐着靠着的，尽量不连人一起转
    const [ux, uy] = cpDir(want.az + turn);
    let r = run;
    while (r > .15 && !free(T[0] + ux * r, T[1] + uy * r)) r -= .05;
    if (!free(T[0] + ux * r, T[1] + uy * r)) continue;
    const k = Math.hypot(r, dz) / dist;
    if (!best || k > best.k + .08) best = { k, turn, how, x: T[0] + ux * r, y: T[1] + uy * r };
    if (best.k >= tight || lens * best.k >= 28) break;
  }
  if (!best) { const [ux, uy] = cpDir(want.az), x = cpClamp(T[0] + ux * .6, x0 + pad, x1 - pad), y = cpClamp(T[1] + uy * .6, y0 + pad, y1 - pad); best = { k: Math.hypot(x - T[0], y - T[1], dz) / dist, turn: 0, how: '', x, y }; }
  const use = Math.abs(best.k - 1) < .08 ? lens : cpLensNear(cpClamp(lens * best.k, 18, 135)), notes = [];
  if (best.how) notes.push('原来的方向没有地方架相机，' + { near: '机位往旁边挪了一点', other: '换到了人的另一侧', both: '人和机位一起转了方向，看到的还是同一面' }[best.how]);
  if (use < lens) notes.push(`只退得到 ${(best.k * dist).toFixed(1)} 米，镜头从 ${lens}mm 换成 ${use}mm`);
  const model = best.how === 'both' ? { ...shot.model, turn: (shot.model.turn + best.turn + 360) % 360 } : shot.model;
  return { model, cam: { x: +best.x.toFixed(2), y: +best.y.toFixed(2), z: +z.toFixed(2), lens: use }, note: notes.join('；') };
}

// ---------- 分镜结果 ----------
// 对准的高度要和景别说得通：全身和远景只能对准整个人，近的景别不能对准“全身”
const cpAimFor = (size, aim, pose) => size === 'far' || size === 'full' ? 'body' : !Object.hasOwn(CP_AIM, aim) || aim === 'body' || (size === 'mid' && pose !== 'stand' && pose !== 'walk' && /knee|feet/.test(aim)) ? CP_SIZE[size].aim : aim;
// 景别的叫法：对准膝盖和脚的是下半身，不是七分身
const cpSizeName = (size, aim) => (aim === 'knee' || aim === 'feet') && (size === 'mid' || size === 'half') ? '下半身' : CP_SIZE[size].name;
// 照镜子的镜头：AI 排的站位十有八九照不见人。改成人面朝镜子站在它前面、往旁边让开，相机在人身后、往另一侧让开。
// 差多少挡住跟镜子宽窄和棚子大小有关，所以几种都试，挑镜子里照得最清楚的；都照不到就照原来的拍
function cpToGlass(scene, shot, dress) {
  if (shot.item || !/(?<![眼墨阳护])镜(?!头)|倒影/.test(shot.name + shot.action + shot.mood + shot.frame)) return null;
  const near = o => Math.hypot(o.x - shot.model.x, o.y - shot.model.y), o = scene.items.filter(cpGlass).sort((a, b) => near(a) - near(b))[0];
  if (!o) return null;
  const n = cpDir(o.rot), t = cpDir(o.rot + 90), want = { ...shot.want, size: /close|detail|far/.test(shot.want.size) ? 'half' : shot.want.size }; let best = null;
  const who = dress(scene, { ...shot.model, turn: (o.rot + 540) % 360, pose: 'stand', legs: 'easy', look: '', seat: 0, lean: '', on: '' });       // 只摆一次，换位置不用重新摆
  for (const k of [1, -1]) for (const away of [.8, 1.1, 1.5]) for (const aside of [.3, .45, .6]) for (const swing of [12, 20, 30]) {
    const model = { ...who, x: o.x + n[0] * away + t[0] * aside * k, y: o.y + n[1] * away + t[1] * aside * k }, { x0, x1, y0, y1 } = scene.room;
    if (model.x < x0 + .3 || model.x > x1 - .3 || model.y < y0 + .3 || model.y > y1 - .3 || scene.items.some(q => q.h > .12 && q.z < 1.2 && cpUnder(q, model, .14))) continue;
    const next = { ...shot, aim: cpAimFor(want.size, 'chest', 'stand'), place: .3 * k, model, want: { ...want, az: (o.rot - swing * k + 360) % 360 } }, to = { ...next, ...cpPlace(scene, next, next.want) }, m = cpMirror(scene, to, 40);
    const score = m ? m.who * ({ 正面: 1, 前侧面: 1, 正侧面: .4 }[m.side] || 0) * (to.note ? .7 : 1) : 0;
    if (score > (best ? best.score : 0)) best = { score, to };
  }
  return best && { ...best.to, note: ['人和机位按“镜子里照得见”重新摆过', best.to.note].filter(Boolean).join('；') };
}
// 姿势的说法：排镜头的 AI 只能从这里选，body.js 里每一个都有对应的摆法
const CP_KIND = { stand: '站', walk: '走', lean: '靠', sit: '坐', crouch: '蹲', floor: '坐在地上' };
const CP_LEGS = {
  stand: { easy: '重心放一条腿', apart: '两脚分开', cross: '两脚交叉' }, walk: { easy: '迈步' }, lean: { easy: '两脚在前', cross: '一脚搭在另一脚前' },
  sit: { down: '双脚踩地', cross: '跷腿', out: '双腿前伸', apart: '两膝分开' }, crouch: { squat: '蹲着', kneel: '单膝着地' }, floor: { cross: '盘腿', side: '侧坐', hug: '屈膝抱腿', out: '双腿伸直' }
};
const CP_HANDS = {
  down: '自然垂下', pocket: '插裤兜', waist: '叉腰', fold: '抱臂', chest: '搭在胸口', button: '衣襟、扣子', collar: '领口', neck: '颈侧', cheek: '托腮、碰脸', hair: '拢头发', head: '举过头顶', back: '背到身后',
  hold: '身前拿着东西', thigh: '大腿', knee: '膝盖', seat: '撑着座面（坐着时）', ground: '撑地（只有坐在地上时）'
};
// AI 填的手脚。没填、填错的按最自然的来。现场的东西前面加 @，摆的时候让手够过去、让脸转过去
function cpAct(m, scene) {
  const pose = Object.hasOwn(CP_KIND, m.pose) ? m.pose : 'stand', legs = CP_LEGS[pose], thing = v => typeof v === 'string' && [...scene.items, ...scene.openings].some(o => o.name === v.trim()) ? '@' + v.trim() : '';
  const hand = v => Object.hasOwn(CP_HANDS, v) && (v !== 'seat' || pose === 'sit') && (v !== 'ground' || pose === 'floor') ? v : thing(v) || ({ sit: 'thigh', floor: 'thigh', crouch: 'knee' }[pose] || 'down');      // 蹲着的人手够不到地，硬摆会悬空
  const deg = (v, lo, hi) => cpNum(v) === null ? null : cpClamp(+v, lo, hi), az = cpNum(m.look);
  return { pose, legs: Object.hasOwn(legs, m.legs) ? m.legs : Object.keys(legs)[0], left: hand(m.left), right: hand(m.right), bend: deg(m.bend, -15, 40) || 0, look: m.look === 'camera' ? 'camera' : az !== null ? (az % 360 + 360) % 360 : thing(m.look), nod: deg(m.nod, -25, 35) };
}
// dress(scene, model, 相机) 把姿势穿到假人身上，算出 bones。推机位要先知道手和脸在哪；相机定了，看镜头的头、够东西的手再按最后的位置摆一次
function cpShots(raw, scene, { count, ratio, dress }) {
  const rows = raw && Array.isArray(raw.shots) ? raw.shots : null;
  if (!rows || rows.length < count) throw new Error(`AI 只排出 ${rows ? rows.length : 0} 个镜头，少于要求的 ${count} 个，请重新排一次。`);
  const { room } = scene;
  const shots = rows.slice(0, count).map((s, i) => {
    s = s && typeof s === 'object' ? s : {};
    const m = s.model && typeof s.model === 'object' ? s.model : {}, size = Object.hasOwn(CP_SIZE, s.size) ? s.size : null;
    const az = cpNum(s.from), height = cpNum(s.height), lens = cpNum(s.lens), action = cpText(s.action, 260), name = cpText(s.name, 16);
    if (!size || az === null || height === null || lens === null || !name || !action) throw new Error(`AI 排的第 ${i + 1} 个镜头缺了机位或动作，请重新排一次。`);
    const want = { size, az: (az % 360 + 360) % 360, height, lens: cpClamp(lens, 18, 135) };
    const model = cpStand(scene, { ...cpAct(m, scene), x: cpClamp(cpNum(m.x) ?? 0, room.x0 + .3, room.x1 - .3), y: cpClamp(cpNum(m.y) ?? 0, room.y0 + .3, room.y1 - .15), turn: ((cpNum(m.turn) ?? 0) % 360 + 360) % 360 });
    const shot = {
      name, idea: cpText(s.idea, 80), ratio, action, mood: cpText(s.mood, 200), touch: cpText(s.touch, 200), show: cpText(s.show, 120), frame: cpText(s.frame, 200),
      aim: cpAimFor(size, s.aim, model.pose), item: s.aim === 'item' && scene.items.some(o => o.name === s.item) ? s.item : '', place: cpClamp(cpNum(s.place) ?? 0, -.6, .6), model, want
    };
    // 对准脸的镜头必须看得见脸：身体背着相机时，把人转到侧前方
    const rel = cpTurn(want.az - model.turn);
    if (shot.aim === 'face' && !shot.item && !model.lean && Math.abs(rel) > 95) model.turn = (want.az - Math.sign(rel) * 50 + 360) % 360;
    // 白棚的台子就在人身后，从背后拍只拍得到台子：转到侧面
    if (scene.kind === 'white' && model.pose === 'lean' && Math.abs(rel) > 100) model.turn = (want.az - Math.sign(rel) * 80 + 360) % 360;
    shot.model = dress(scene, model, null, want.az);
    let to = cpToGlass(scene, shot, dress) || { ...shot, ...cpPlace(scene, shot, want) };
    // 特写写的是手捏着扣子、领口，对准的却是腰：手落在画面边上，就改成对准手
    if (size === 'detail' && !to.item && /neck|chest|waist/.test(to.aim) && [model.left, model.right].some(v => /button|collar|chest|neck|cheek|hold|fold/.test(v))) {
      const v = cpEye(cpView(scene, to)).onto(cpAimPoint(scene, { ...to, aim: 'hand' })), q = { ...shot, aim: 'hand' };
      if (!v || Math.max(Math.abs(v[0]), Math.abs(v[1])) > .6) to = { ...q, ...cpPlace(scene, q, want) };
    }
    let who = dress(scene, to.model, to.cam);
    // 近景拍脸、拍脖子，AI 却让人扭头去看远处，脸转得看不见了：扭回来一点，留住侧脸。本来就拍背影的不动
    if (size === 'close' && /face|neck/.test(to.aim) && !to.item) {
      const az = cpAz(to.cam.x - who.x, to.cam.y - who.y), off = cpTurn(who.turn + cpAz(who.bones.F[0], who.bones.F[1]) - az);
      if (Math.abs(off) > 100 && Math.abs(cpTurn(az - who.turn)) < 100) who = dress(scene, { ...to.model, look: (az + Math.sign(off) * 82 + 360) % 360 }, to.cam);
    }
    return { ...to, model: who };
  });
  return { concept: cpText(raw.concept, 60), shots };
}
const cpSideName = a => a <= 22 ? '正面' : a <= 67 ? '前侧面' : a <= 112 ? '正侧面' : a <= 157 ? '背侧面' : '背面';
// 一台相机的取景：画面上的位置（-1～1，右和上为正）和空间里的方向互相换算。shift 是水平构图，整个画面往右平移百分之几的画面宽
function cpEye(view) {
  const { f, r, u } = cpAxes(view), { tx, ty } = cpFov(view.lens, view.ratio), k = (view.shift || 0) / 50;
  return {
    f, r, u,
    ray(a, b) { const s = (a - k) * tx, v = b * ty, x = f[0] + r[0] * s + u[0] * v, y = f[1] + r[1] * s + u[1] * v, z = f[2] + u[2] * v, l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; },
    onto(p) { const d = p.map((n, i) => n - view.pos[i]), dot = v => d[0] * v[0] + d[1] * v[1] + d[2] * v[2], z = dot(f); return z > .1 ? [dot(r) / z / tx + k, dot(u) / z / ty] : null; }
  };
}
// 从实际机位倒算这张图会是什么样：景别、看到人物的哪一面、光从画面哪边来
function cpFacts(scene, shot) {
  const T = cpAimPoint(scene, shot), { cam, model } = shot, H = scene.subject.height, eye = cpEye(cpView(scene, shot)), { f, r } = eye;
  const dist = Math.hypot(T[0] - cam.x, T[1] - cam.y, T[2] - cam.z), fl = Math.hypot(f[0], f[1]) || 1e-6;
  const span = 2 * dist * cpFov(cam.lens, shot.ratio).ty, k = span / H;
  const size = k > 1.75 ? 'far' : k > 1 ? 'full' : k > .68 ? 'mid' : k > .43 ? 'half' : k > .235 ? 'close' : 'detail';
  const side = cpTurn(cpAz(cam.x - model.x, cam.y - model.y) - model.turn), a = Math.abs(side);
  const angle = cpSideName(a);
  const [mx, my] = cpDir(model.turn), toward = mx * r[0] + my * r[1], face = Math.abs(toward) < .38 ? '' : toward > 0 ? '身体朝画面右边' : '身体朝画面左边';
  const [lx, ly] = cpDir(scene.light.az), lit = Math.atan2(lx * r[0] + ly * r[1], -(lx * f[0] + ly * f[1]) / fl) / CP_RAD, b = Math.abs(lit), lr = lit > 0 ? '右' : '左';
  const light = b <= 22 ? '顺光，从相机这一侧照向人物' : b <= 67 ? `${lr}前侧光，画面${lr}边的一侧更亮` : b <= 112 ? `${lr}侧光，画面${lr}边亮、另一边暗` : b <= 157 ? `${lr}侧逆光，${lr}侧轮廓发亮，朝相机的一面偏暗` : '逆光，人物边缘发亮，朝相机的一面偏暗';
  const tilt = Math.asin(cpClamp(f[2], -1, 1)) / CP_RAD;
  // 身体哪些部位在画面里：把关节投到画面上看。景别光说名字模型会拍松，要说清楚头占多大、下边裁在哪
  const at = cpAt(model), J = model.bones, onto = q => eye.onto(at(q)), inside = q => { const v = onto(q); return !!v && Math.abs(v[0]) < 1 && Math.abs(v[1]) < 1; };
  const chest = cpMid(...J.S), hip = cpMid(...J.P), knee = cpMid(...J.K), foot = cpMid(...J.A);
  const chain = { 头顶: J.T, 下巴: J.C, 肩膀: chest, 胸口: cpMid(chest, hip, .25), 腰: cpMid(chest, hip, .65), 胯: hip, 大腿: cpMid(hip, knee), 膝盖: knee, 小腿: cpMid(knee, foot), 脚: foot };
  const ys = Math.abs(tilt) < 35 ? Object.keys(chain).map(k => [k, onto(chain[k])?.[1]]) : [], out = ys.findIndex(([, y]) => y < -1), folded = /crouch|floor/.test(model.pose);      // 蹲着、席地的人膝盖比胯高，胯以下说不清裁在哪
  const head = ys.length && inside(J.C) ? [(1 - ys[0][1]) / 2, (1 - ys[1][1]) / 2] : null, low = out > 0 && !(folded && out > 5) ? ys[-1 - ys[out][1] < ys[out - 1][1] + 1 ? out : out - 1][0] : '';
  const mid = inside(J.H) ? onto(J.H) : null, spot = mid && [(1 + mid[0]) / 2, (1 - mid[1]) / 2];              // 头在画面的哪里：从左往右、从上往下的比例
  const parts = { 头: [J.H], 肩膀: J.S, 手: J.W, 胯: J.P, 膝盖: J.K, 脚: J.A }, shown = Object.keys(parts).filter(k => parts[k].some(inside)), cut = Object.keys(parts).filter(k => k !== '手' && !shown.includes(k));   // 手跟着动作走，不说它在画外
  // 脸朝哪：头转过去以后和身体不是一个方向，单独说清楚
  const [px, py] = at(J.H), eyes = Math.abs(cpTurn(cpAz(cam.x - px, cam.y - py) - model.turn - cpAz(J.F[0], J.F[1])));
  const looks = !mid ? '' : eyes < 18 ? '脸正对镜头' : eyes < 62 ? '脸微侧' : eyes < 112 ? '侧脸' : '脸背着镜头';
  return { T, dist, span, size, side, angle, face, looks, light, lit, tilt, shown, cut, head, spot, low, back: a > 112 };
}
// 动作里写的左右是模特自己的，画图的模型却按看照片的人分左右，手脚会画反，特写里还会多画一只。
// 发出去之前照这台相机看到的换成「画面右侧的手」；人侧着身、左右叠在一起时，换成离镜头近、离镜头远
function cpOnScreen(scene, shot, text) {
  const { f, r } = cpAxes(cpView(scene, shot)), at = cpAt(shot.model), { S, P } = shot.model.bones;
  const side = pair => { const [a, b] = pair.map(at), dx = b[0] - a[0], dy = b[1] - a[1], x = dx * r[0] + dy * r[1], z = dx * f[0] + dy * f[1]; return (_, k) => Math.abs(x) > Math.abs(z) * .6 ? `画面${(x > 0) === (k === '左') ? '右' : '左'}侧的` : (z < 0) === (k === '左') ? '靠近镜头的' : '离镜头远的'; };
  return String(text || '').replace(/(?<![左右][、和与及]?)([左右])侧?(?=手|臂|[大小上前]臂|胳膊|肘|腕|掌|拳|食?指|肩|袖|腰|胸|脸|颊|腮|耳|鬓|眼|颈)/g, side(S)).replace(/(?<![左右][、和与及]?)([左右])侧?(?=[大小]?腿|膝|脚|踝|足|胯|髋|臀|鞋|裤|口袋|衣袋|兜)/g, side(P));
}
// 只说画面里拍得到的。近景里还写着「手搭在唱针上、手臂贴着大腿」，模型就会退远，把它们都拍全。
// 哪半句提到了画面外的手脚，或者近景里提到了画面外的家具，就去掉这半句，姿势照取景图就够了。认的是模特自己的左右，要在 cpOnScreen 之前用
const CP_LIMB = [
  ['手(?![工机感法提])|掌|拳|指(?!向)|腕|袖口|(?<=[唱吊])臂', (b, i) => [b.G[i], b.W[i]]], ['肘|胳膊|(?<![唱吊])臂', (b, i) => [b.E[i]]], ['膝|腿|裤(?![袋兜])', (b, i) => [b.K[i]]],
  ['裤[袋兜]|口袋|下摆|衣摆|胯|臀', (b, i) => [b.P[i]]], ['脚|足(?![够以])|踝|鞋|靴', (b, i) => [b.A[i]]], ['头(?!发)|脸|眼|唇|嘴|眉|下[巴颌]', b => [b.H, b.C]]
].map(([re, at]) => [new RegExp(`([左右])?侧?的?[大小上前]?(?:${re})`, 'g'), at]);
function cpInFrame(scene, shot, text) {
  const b = shot.model.bones, at = cpAt(shot.model), eye = cpEye(cpView(scene, shot)), seen = q => { const v = eye.onto(at(q)); return !!v && Math.max(Math.abs(v[0]), Math.abs(v[1])) < 1; };
  const things = [...scene.items, ...scene.openings], here = things.length && /close|detail/.test(cpFacts(scene, shot).size) ? cpSee(scene, shot).map(e => e.key) : null, tail = n => n.slice(-2);
  const gone = here ? things.map(o => tail(o.name)).filter(t => !here.some(n => n.endsWith(t))) : [];
  return String(text || '').split(/(?<=[，；。])/).filter(t => !gone.some(n => t.includes(n)) && CP_LIMB.every(([re, on]) => [...t.matchAll(re)].every(m => (m[1] ? [m[1] === '左' ? 1 : 0] : [0, 1]).some(i => on(b, i).some(seen))))).join('').replace(/[，；]$/, '');
}
// 主图里拿在手上、挎在身上的东西，去掉「右手拿着」这类话，只留东西本身：哪只手拿由动作说
const cpHeld = props => props.replace(/[左右双]手[里中上]?[拿握持捧提拎抱夹端举]?[着有住]?|^(手[里中上])?[拿握持捧提拎抱夹端举挎戴背][着有住]/g, '') || props;
// 这个动作用不用得到它。家具名字里常带着同一个词（唱片和唱片架），先去掉家具再找
function cpUses(scene, text) {
  return cpHeld(scene.subject.props).split(/[\s，、；。和]+/).map(w => w.replace(/[一两二][张个只本件把条束杯瓶副顶支]|.{1,2}色|[无的]/g, '')).some(w => {
    let t = text; for (const { name } of scene.items) for (let n = name.length; n > 1; n--) { const tail = name.slice(-n); if (!w.includes(tail)) t = t.replaceAll(tail, ' '); }
    return w && ([...w].some((_, i) => i < w.length - 1 && t.includes(w.slice(i, i + 2))) || new RegExp(`[拿握持捧提拎抱夹端举挎戴背搭][着住起]?[^，。]{0,4}${cpRe(w.slice(-1))}`).test(t));
  });
}
const cpRe = s => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
// 低机位、俯拍光给数字，模型常常拍回平视。说清楚看上去是什么样
function cpTiltText(scene, shot, f = cpFacts(scene, shot)) {
  if (!f.spot || !/far|full|mid/.test(f.size)) return '';
  return f.tilt < -16 ? '相机高过头顶往下看：头和肩膀离镜头近、显得大，腿和脚离得远、显得短小，看得到头顶和肩膀上面，人背后大半是地面'
    : shot.cam.z < scene.subject.height * .4 ? `相机只有${shot.cam.z < scene.subject.height * .2 ? '小腿' : '膝盖'}那么高，从低处往上看：腿和脚离镜头近、显得又长又大，头在高处、显得小，看得到下巴底下` : '';
}
// 近景、特写只给焦距和距离，模型会退远拍成半身：直接说画面有多高
const cpNearText = (shot, f) => f.size === 'detail' ? `特写，画面从上到下只有 ${Math.round(f.span * 100)} 厘米，被${CP_AIM[shot.aim]}和它碰着的东西占满，不要退远拍成半身` : f.size === 'close' ? `近景，画面从上到下只有 ${Math.round(f.span * 100)} 厘米，不要退远拍成半身` : '';
// 画面中间对着身体的哪一块。AI 排的镜头本来就知道；人手动调过机位、自己从头摆的，从取景里倒推
function cpAimNow(scene, shot) {
  const { size } = cpFacts(scene, { ...shot, aim: 'chest' }); if (size === 'far' || size === 'full') return 'body';
  const eye = cpEye(cpView(scene, shot)), off = aim => { const v = eye.onto(cpAimPoint(scene, { ...shot, aim })); return v ? Math.abs(v[1]) + Math.abs(v[0]) * .5 : 9; };
  const best = ['face', 'neck', 'chest', 'waist', 'knee', 'feet'].reduce((a, b) => off(b) < off(a) ? b : a);
  return size !== 'mid' && off('hand') < Math.min(.4, off(best) - .12) ? 'hand' : best;
}
// ---------- 白模 ----------
function cpBody(scene, shot) {
  const b = shot.model.bones, H = scene.subject.height, at = cpAt(shot.model), mid = cpMid, chest = mid(...b.S), hip = mid(...b.P), caps = [];
  const add = (p, q, r) => caps.push({ a: at(p), b: at(q), r: r * H });
  add(mid(b.C, b.T, .38), mid(b.C, b.T, .7), .052); add(b.C, mid(chest, b.H, .2), .026);
  add(b.S[0], b.S[1], .04); add(mid(chest, hip, .16), mid(chest, hip, .55), .066); add(mid(chest, hip, .6), hip, .06); add(b.P[0], b.P[1], .062);
  for (const i of [0, 1]) { add(b.S[i], b.E[i], .028); add(b.E[i], b.W[i], .022); add(b.W[i], b.G[i], .022); add(b.P[i], b.K[i], .047); add(b.K[i], b.A[i], .032); }
  return caps;
}
// 一件家具拆成几块：椅子有座有背，桌子有面有腿，绿植有盆有冠，灯有罩有杆。像一点，AI 才认得出是什么，不会把方块原样画出来。
// 每块是 [左右, 前后, 离地, 宽, 深, 高, 形状]，正面朝前（前后为负的一侧）
function cpParts(o) {
  const { w, h } = o, d = o.shape === 'round' ? w : o.d, all = o.name + o.look, legs = (x, y, z, t = .05) => [[-x, -y], [x, -y], [-x, y], [x, y]].map(([a, b]) => [a, b, 0, t, t, z, 'box']);
  if (/灯/.test(o.name)) return h > 1 ? [[0, 0, 0, w * .7, w * .7, .04, 'round'], [0, 0, 0, .035, .035, h * .75, 'round'], [0, 0, h * .7, w, w, h * .3, 'ball']] : o.z > 1 ? [[0, 0, 0, w, d, h, 'ball']] : [[0, 0, 0, w * .35, w * .35, h * .3, 'round'], [0, 0, h * .24, w, w, h * .76, 'ball']];
  if (/植|榕|树|竹|蕉|蕨|草|龟背|橄榄|仙人掌/.test(o.name)) return [[0, 0, 0, w * .45, w * .45, h * .2, 'round'], [0, 0, h * .2, .05, .05, h * .3, 'round'], [0, 0, h * .36, w, d, h * .64, 'ball']];
  if (/椅|沙发|榻/.test(o.name) && h > .5) {
    const s = cpSitZ(o), b = Math.min(.22, d * .26), soft = /沙发|榻/.test(o.name), arm = !/无扶手/.test(all) && /沙发|扶手/.test(all) ? .13 : 0;
    return [...(soft ? [[0, 0, .05, w, d, s - .05, 'box']] : [...legs(w / 2 - .05, d / 2 - .05, s - .14), [0, 0, s - .16, w, d, .16, 'box']]), [0, d / 2 - b / 2, s, w, b, h - s, 'box'], ...(arm ? [[-w / 2 + arm / 2, 0, s, arm, d, .18, 'box'], [w / 2 - arm / 2, 0, s, arm, d, .18, 'box']] : [])];
  }
  if (/桌|几|案/.test(o.name) && h > .25) return [[0, 0, h - .06, w, d, .06, o.shape], ...(o.shape === 'round' ? legs(w * .28, w * .28, h - .06, .07) : legs(w / 2 - .06, d / 2 - .06, h - .06, .06))];
  return [[0, 0, 0, w, d, h, o.shape, /架|格/.test(o.name) && h > .9 ? .38 : 0]];   // 开放格架画上格子
}
// 镜子：立着的一片，名字里有“镜”。光线要在上面弹一次，取景里才有对的倒影，不然 AI 会自己编一个
const cpGlass = o => /镜/.test(o.name) && !/眼镜|镜头|望远镜/.test(o.name) && (o.wall ? o.kind === 'panel' : o.shape === 'box' && o.d < .3 && o.w > .25 && o.h > .4);
// 光线投射：从一点朝一个方向看过去，打到人台、家具、门窗还是墙。结果写在 hit 里，每个像素都要用，不新建对象
function cpTracer(scene, { body = null } = {}) {
  const { x0, x1, y0, y1, h: top } = scene.room, caps = body || [];
  const ballOf = (w, d, h) => Math.hypot(w, d, h) / 2, solids = scene.items.map(o => {
    const c = Math.cos(o.rot * CP_RAD), s = Math.sin(o.rot * CP_RAD), rgb = cpRGB(o.color), glass = cpGlass(o);
    return { x: o.x, y: o.y, z: o.z + o.h / 2, rad: ballOf(o.w, o.shape === 'round' ? o.w : o.d, o.h), c, s,
      parts: cpParts(o).map(([x, y, z, w, d, h, shape, grid]) => ({ name: o.name, rgb, x: o.x + x * c - y * s, y: o.y + x * s + y * c, z: o.z + z, z1: o.z + z + h, w, d, h, shape, grid, glass })) };
  });
  const face = { back: [0, -1, 0], front: [0, 1, 0], left: [1, 0, 0], right: [-1, 0, 0], floor: [0, 0, 1], ceiling: [0, 0, -1] };
  const holes = {}; for (const k of Object.keys(CP_WALL)) holes[k] = scene.openings.filter(o => o.wall === k).map(o => ({ ...o, rgb: cpRGB(o.color), glass: cpGlass(o) }));
  const hit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, what: null, wall: '', hole: null, line: false, glass: false };   // what 是人台或家具，hole 是门窗，line 是正好打在棱上，glass 是打在镜面上
  let mid = null, reach = 0;
  if (caps.length) {
    mid = [0, 1, 2].map(i => caps.reduce((s, c) => s + c.a[i] + c.b[i], 0) / caps.length / 2);
    reach = Math.max(...caps.map(c => Math.max(Math.hypot(...c.a.map((n, i) => n - mid[i])), Math.hypot(...c.b.map((n, i) => n - mid[i]))) + c.r));
  }
  function solid(ox, oy, oz, dx, dy, dz) {
    for (const it of solids) {
      const qx = ox - it.x, qy = oy - it.y, qz = oz - it.z, near = qx * dx + qy * dy + qz * dz, { c: co, s: si } = it;
      if (qx * qx + qy * qy + qz * qz - near * near > it.rad * it.rad * 1.05) continue;
      const vx = dx * co + dy * si, vy = -dx * si + dy * co;
      for (const o of it.parts) {
        const px = ox - o.x, py = oy - o.y, lx = px * co + py * si, ly = -px * si + py * co, hx = o.w / 2, hy = o.d / 2;
        let t0 = -1e9, t1 = 1e9, ax = 0, ay = 0, az = 0;
        if (o.shape === 'ball') {
          const hz = o.h / 2, lz = (oz - o.z - hz) / hz, ux = lx / hx, uy = ly / hy, wx = vx / hx, wy = vy / hy, wz = dz / hz;
          const a = wx * wx + wy * wy + wz * wz, b = ux * wx + uy * wy + lz * wz, q = b * b - a * (ux * ux + uy * uy + lz * lz - 1);
          if (q < 0) continue;
          t0 = (-b - Math.sqrt(q)) / a; t1 = (-b + Math.sqrt(q)) / a;
          const gx = (ux + wx * t0) / hx, gy = (uy + wy * t0) / hy, gz = (lz + wz * t0) / hz, g = Math.hypot(gx, gy, gz); ax = gx / g; ay = gy / g; az = gz / g;
        } else {
          if (o.shape === 'round') {
            const a = vx * vx + vy * vy, b = lx * vx + ly * vy, c = lx * lx + ly * ly - hx * hx, q = b * b - a * c;
            if (q < 0) continue;
            if (a > 1e-12) { const r = Math.sqrt(q); t0 = (-b - r) / a; t1 = (-b + r) / a; ax = (lx + vx * t0) / hx; ay = (ly + vy * t0) / hx; } else if (c > 0) continue;
          } else {
            const ta = (-hx - lx) / (vx || 1e-12), tb = (hx - lx) / (vx || 1e-12), tc = (-hy - ly) / (vy || 1e-12), td = (hy - ly) / (vy || 1e-12), ax0 = Math.min(ta, tb), ay0 = Math.min(tc, td);
            t0 = Math.max(ax0, ay0); t1 = Math.min(Math.max(ta, tb), Math.max(tc, td));
            if (ax0 > ay0) ax = vx > 0 ? -1 : 1; else ay = vy > 0 ? -1 : 1;
          }
          const za = (o.z - oz) / (dz || 1e-12), zb = (o.z1 - oz) / (dz || 1e-12), z0 = Math.min(za, zb);
          if (z0 > t0) { t0 = z0; ax = ay = 0; az = dz > 0 ? -1 : 1; }
          t1 = Math.min(t1, Math.max(za, zb));
        }
        if (t1 < t0 || t0 < 1e-4) continue;
        if (t0 >= hit.t) continue;
        hit.t = t0; hit.what = o; hit.nx = ax * co - ay * si; hit.ny = ax * si + ay * co; hit.nz = az; hit.line = hit.glass = false;
        if (o.shape === 'ball' || o.w < .1) continue;
        const e = .006 + .0035 * t0, hz = oz + dz * t0, u = lx + vx * t0, v = ly + vy * t0, rim = (hz - o.z < e) + (o.z1 - hz < e), comb = n => { const m = ((n % o.grid) + o.grid) % o.grid; return m < e * 1.6; };
        hit.line = (o.shape === 'round' ? (hx - Math.hypot(u, v) < e) + rim : (hx - Math.abs(u) < e) + (hy - Math.abs(v) < e) + rim) > 1 || !!(o.grid && ay && (comb(u + hx) || comb(hz - o.z)));
        hit.glass = o.glass && ay < 0 && Math.min(hx - Math.abs(u), hz - o.z, o.z1 - hz) > .03;   // 正面、去掉一圈镜框
      }
    }
  }
  function person(ox, oy, oz, dx, dy, dz) {
    const mx = ox - mid[0], my = oy - mid[1], mz = oz - mid[2], mb = mx * dx + my * dy + mz * dz;
    if (mx * mx + my * my + mz * mz - mb * mb > reach * reach) return;
    for (const c of caps) {
      const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], ax = ox - c.a[0], ay = oy - c.a[1], az = oz - c.a[2];
      const bb = bx * bx + by * by + bz * bz, bd = bx * dx + by * dy + bz * dz, ba = bx * ax + by * ay + bz * az, da = dx * ax + dy * ay + dz * az, aa = ax * ax + ay * ay + az * az;
      const A = bb - bd * bd, B = bb * da - ba * bd, C = bb * aa - ba * ba - c.r * c.r * bb, q = B * B - A * C;
      if (q < 0 || A < 1e-12) continue;
      let t = (-B - Math.sqrt(q)) / A, k = ba + t * bd;
      if (k <= 0 || k >= bb) {
        const e = k <= 0 ? 0 : 1, cx = ax - bx * e, cy = ay - by * e, cz = az - bz * e, b2 = dx * cx + dy * cy + dz * cz, q2 = b2 * b2 - (cx * cx + cy * cy + cz * cz - c.r * c.r);
        if (q2 < 0) continue;
        t = -b2 - Math.sqrt(q2); k = e * bb;
      }
      if (t < 1e-4 || t >= hit.t) continue;
      const s = k / bb;
      hit.t = t; hit.what = c; hit.line = hit.glass = false;
      hit.nx = (ax + dx * t - bx * s) / c.r; hit.ny = (ay + dy * t - by * s) / c.r; hit.nz = (az + dz * t - bz * s) / c.r;
    }
  }
  function cast(ox, oy, oz, dx, dy, dz) {
    const tx = dx > 0 ? (x1 - ox) / dx : dx < 0 ? (x0 - ox) / dx : 1e9, ty = dy > 0 ? (y1 - oy) / dy : dy < 0 ? (y0 - oy) / dy : 1e9, tz = dz > 0 ? (top - oz) / dz : dz < 0 ? -oz / dz : 1e9;
    let wall;
    if (tx < ty && tx < tz) { hit.t = tx; wall = dx > 0 ? 'right' : 'left'; } else if (ty < tz) { hit.t = ty; wall = dy > 0 ? 'back' : 'front'; } else { hit.t = tz; wall = dz > 0 ? 'ceiling' : 'floor'; }
    hit.what = hit.hole = null; hit.line = hit.glass = false;
    solid(ox, oy, oz, dx, dy, dz);
    if (mid) person(ox, oy, oz, dx, dy, dz);
    hit.x = ox + dx * hit.t; hit.y = oy + dy * hit.t; hit.z = oz + dz * hit.t; hit.wall = hit.what ? '' : wall;
    if (hit.what) return;
    [hit.nx, hit.ny, hit.nz] = face[wall];
    if (holes[wall]) for (const o of holes[wall]) if (Math.abs((wall === 'left' || wall === 'right' ? hit.y : hit.x) - o.at) <= o.w / 2 && hit.z >= o.z && hit.z <= o.z + o.h) { hit.hole = o; hit.glass = o.glass; }
  }
  // 刚打在镜面上，沿反射方向再看一次，返回弹出去的方向
  function bounce(dx, dy, dz) {
    const { x, y, z, nx, ny, nz } = hit, q = 2 * (dx * nx + dy * ny + dz * nz), d = [dx - q * nx, dy - q * ny, dz - q * nz];
    cast(x + nx * .01, y + ny * .01, z + nz * .01, ...d);
    return d;
  }
  return { hit, cast, bounce };
}
// 相机的三个朝向：正前、画面右、画面上
function cpAxes(view) {
  const v = view.target.map((n, i) => n - view.pos[i]), l = Math.hypot(...v), f = v.map(n => n / l), e = Math.hypot(f[0], f[1]) || 1e-6, r = [f[1] / e, -f[0] / e, 0];
  return { f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] };
}
// 全景的低清底图：抠掉家具，每面墙、地面、顶面各自用自己的颜色把洞补上。换机位以后露出来的墙和地从这里取色，家具也不会在后面的墙上留重影。
// 顺便量出每件家具在实景里的平均颜色，给全景站位看不见的背面上色；depth 记下每个方向看多远会碰到东西，room.js 用它判断全景站位看不看得见这一点
function cpBackdrop(scene, pano) {
  const w = 384, h = Math.round(w * pano.h / pano.w), { hit, cast } = cpTracer(scene), id = new Array(w * h), side = new Array(w * h), depth = new Float32Array(w * h), base = new Float32Array(w * h * 4), sums = {}, tall = 2 * Math.PI * h / w;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const lat = (.5 - (j + .5) / h) * tall, lon = ((i + .5) / w - .5) * 2 * Math.PI, k = j * w + i, q = (Math.floor((j + .5) / h * pano.h) * pano.w + Math.floor((i + .5) / w * pano.w)) * 4;
    cast(...pano.center, Math.sin(lon) * Math.cos(lat), Math.cos(lon) * Math.cos(lat), Math.sin(lat));
    id[k] = hit.what ? hit.what.name : ''; side[k] = hit.wall; depth[k] = hit.t; base.set([pano.data[q], pano.data[q + 1], pano.data[q + 2], 1], k * 4);
    if (id[k]) { const s = sums[id[k]] ??= [0, 0, 0, 0]; for (let c = 0; c < 3; c++) s[c] += pano.data[q + c]; s[3]++; }
  }
  // 实景和白模会差几度，家具四周多抠一圈
  const mask = new Uint8Array(w * h), R = 9;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (id[j * w + i]) for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (a * a + b * b <= R * R && j + b >= 0 && j + b < h) mask[(j + b) * w + (i + a + w) % w] = 1;
  // 先一层层缩小求平均，再一层层放大，把洞补上
  const fill = (src, w, h) => {
    if (w < 2 && h < 2) return;
    const W = Math.ceil(w / 2), H = Math.ceil(h / 2), up = new Float32Array(W * H * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = ((j >> 1) * W + (i >> 1)) * 4, k = (j * w + i) * 4; for (let c = 0; c < 3; c++) up[p + c] += src[k + c] * src[k + 3]; up[p + 3] += src[k + 3]; }
    for (let p = 0; p < W * H * 4; p += 4) if (up[p + 3]) { for (let c = 0; c < 3; c++) up[p + c] /= up[p + 3]; up[p + 3] = 1; }
    fill(up, W, H);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; if (!src[k + 3]) { const p = ((j >> 1) * W + (i >> 1)) * 4; src.set([up[p], up[p + 1], up[p + 2], 1], k); } }
  };
  const walls = {};
  for (const s of ['floor', 'ceiling', ...Object.keys(CP_WALL)]) {
    const data = walls[s] = { w, h, data: new Float32Array(w * h * 4) };
    for (let k = 0; k < w * h; k++) if (side[k] === s && !mask[k]) data.data.set(base.subarray(k * 4, k * 4 + 4), k * 4);
    fill(data.data, w, h);
  }
  const tint = {}; for (const n of Object.keys(sums)) tint[n] = sums[n].slice(0, 3).map(v => v / sums[n][3]);
  return { w, h, mask, walls, tint, depth };
}
// 白模全景：站在 center 看一圈。AI 照着它画成实景，墙、门窗、家具的位置才对得上
function cpWhite(scene, center, w, h) {
  const out = new Uint8ClampedArray(w * h * 4), { x0, x1, y0, y1, h: top } = scene.room, { hit, cast, bounce } = cpTracer(scene);
  const [ldx, ldy] = cpDir(scene.light.az), le = scene.light.el * CP_RAD, L = [ldx * Math.cos(le), ldy * Math.cos(le), Math.sin(le)];
  const rgb = { floor: cpRGB(scene.floor.color), ceiling: cpRGB(scene.ceiling.color) };
  for (const k of Object.keys(CP_WALL)) rgb[k] = cpRGB(scene.walls[k].color);
  function paint(k, dx, dy, dz) {
    cast(...center, dx, dy, dz);
    if (hit.glass) bounce(dx, dy, dz);
    const { x: X, y: Y, z: Z, what, wall, hole } = hit;
    let [r, g, b] = what ? what.rgb : rgb[wall], sh = 0;
    if (hole) {
      const u = Math.abs((wall === 'left' || wall === 'right' ? Y : X) - hole.at), edge = Math.min(hole.w / 2 - u, Z - hole.z, hole.z + hole.h - Z) < .045 || (hole.kind === 'window' && u < .02);
      [r, g, b] = edge && hole.kind !== 'panel' ? [58, 54, 50] : hole.rgb; if (hole.light && !edge) sh = 1.06;
    }
    if (!sh) {
      sh = .7 + .34 * Math.max(0, hit.nx * L[0] + hit.ny * L[1] + hit.nz * L[2]);
      if (what && hit.line) sh *= r + g + b > 330 ? .55 : 1.9;          // 家具的棱描一道线，颜色和墙接近时也分得开
      if (!what) {                                                      // 墙角压一道暗线，房间的结构才看得清
        const g3 = [Math.min(X - x0, x1 - X), Math.min(Y - y0, y1 - Y), Math.min(Z, top - Z)].sort((p, q) => p - q);
        if (g3[1] < .02) sh *= .72;
        if (wall === 'floor') for (const o of scene.items) if (o.z < .15) { const q = cpGap(o, X, Y); if (q < .22) sh *= .8 + .2 * q / .22; }
      }
    }
    out[k] = r * sh; out[k + 1] = g * sh; out[k + 2] = b * sh; out[k + 3] = 255;
  }
  const vr = Math.PI * h / w;
  for (let j = 0, k = 0; j < h; j++) {
    const lat = (.5 - (j + .5) / h) * 2 * vr, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < w; i++, k += 4) { const lon = ((i + .5) / w - .5) * 2 * Math.PI; paint(k, Math.sin(lon) * cl, Math.cos(lon) * cl, sl); }
  }
  return out;
}
// 站着和走动的人旁边没有家具可以定位，只给取景图会被模型挪回画面正中，多给一张站位剪影就准得多。镜子里也有一个人的，剪影说不清，不给
const cpLoose = (scene, shot) => !shot.item && /^(stand|walk)$/.test(shot.model.pose) && /^(far|full|mid|half)$/.test(cpFacts(scene, shot).size) && !cpMirror(scene, shot)?.side;
// 取景里的镜子照见了什么。没有镜子入画返回 null；side 是照见人的哪一面，照不到人就空着
function cpMirror(scene, shot, n = 72) {
  if (![...scene.items, ...scene.openings].some(cpGlass)) return null;
  const view = cpView(scene, shot), { hit, cast, bounce } = cpTracer(scene, { body: cpBody(scene, shot) }), { ray } = cpEye(view);
  let glass = 0, who = 0, sx = 0, sy = 0, name = '';
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const to = ray(2 * (i + .5) / n - 1, 1 - 2 * (j + .5) / n);
    cast(...view.pos, ...to);
    if (!hit.glass) continue;
    glass++; name = (hit.what || hit.hole).name;
    const [bx, by] = bounce(...to);
    if (hit.what && hit.what.a) { who++; sx -= bx; sy -= by; }
  }
  return glass < n * n * .004 ? null : { name, who: who / n / n, side: who > n * n * .002 ? cpSideName(Math.abs(cpTurn(cpAz(sx, sy) - shot.model.turn))) : '' };
}
// 这个机位实际看得见什么：粗扫一遍画面，数每样东西占多少、在哪边、比人近还是远。左右方位以它为准，不听 AI 猜的
function cpSee(scene, shot) {
  const view = cpView(scene, shot), { hit, cast } = cpTracer(scene), { ray } = cpEye(view), T = cpAimPoint(scene, shot), dist = Math.hypot(...T.map((n, i) => n - view.pos[i])), n = 44, seen = new Map();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = 2 * (i + .5) / n - 1, b = 1 - 2 * (j + .5) / n;
    cast(...view.pos, ...ray(a, b));
    const o = hit.what || hit.hole, key = o ? o.name : hit.wall, e = seen.get(key) || { key, wall: !o, part: 0, x: 0, y: 0, t: 0 };
    e.part += 1 / n / n; e.x += a / n / n; e.y += b / n / n; e.t += hit.t / n / n; seen.set(key, e);
  }
  return [...seen.values()].map(e => ({ ...e, x: e.x / e.part, y: e.y / e.part, near: !e.wall && e.t / e.part < dist - .3 })).filter(e => e.part > .012).sort((a, b) => b.part - a.part);
}
// 实景全景有没有照着白模画：两张都缩得很小，看能从白模的颜色推出几成实景的颜色。
// 不能只看“几成”，纯色影棚画对了也不高。所以把实景一点点转开再比：正着对要明显比转开 15° 以上的都像，才算对准。
// 实测画对的 7 张高出 0.11 到 0.58，画成普通广角照片、配错棚的 14 组都不超过 0.02。低于 CP_ALIGN 要提醒重画，不能闷头往下拍
const CP_ALIGN = .05;
function cpAlign(white, real) {
  const W = 96, H = 41, small = ({ data, w, h }) => {
    const out = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const sum = [0, 0, 0], y0 = Math.floor(j * h / H), y1 = Math.max(y0 + 1, Math.floor((j + 1) * h / H)), x0 = Math.floor(i * w / W), x1 = Math.max(x0 + 1, Math.floor((i + 1) * w / W)); let n = 0;
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const k = (y * w + x) * 4; for (let c = 0; c < 3; c++) sum[c] += data[k + c]; n++; }
      out.push(sum.map(v => v / n / 255));
    }
    return out;
  };
  // 墙面上慢慢变化的明暗要先减掉，只比东西的轮廓在哪：纯色影棚里光影起伏比家具的反差还大，留着会把画对的也判成没画对。
  // 每一格减去四周 7×7 格的平均（横着竖着各平均两遍），全景左右两端是接着的
  const flat = P => {
    let B = P;
    for (const [a, b] of [[1, 0], [0, 1], [1, 0], [0, 1]]) B = B.map((_, k) => {
      const i = k % W, j = (k - i) / W, sum = P[0].map(() => 0); let n = 0;
      for (let s = -3; s <= 3; s++) if (j + s * b >= 0 && j + s * b < H) { n++; B[(j + s * b) * W + (i + s * a + W) % W].forEach((v, q) => { sum[q] += v; }); }
      return sum.map(v => v / n);
    });
    return P.map((p, k) => p.map((v, q) => v - B[k][q]));
  };
  const X = flat(small(white).map(p => [...p, ...p.map(v => v * v)])), Y = flat(small(real)), n = 6, all = Y.reduce((s, y) => s + y[0] ** 2 + y[1] ** 2 + y[2] ** 2, 0);
  if (all < 1e-6) return 0;                                     // 整张都是一个颜色，等于没画
  // 最小二乘。先消元求出 XᵀX 的逆，实景转到哪个角度都用同一个
  const M = Array.from({ length: n }, (_, i) => Array.from({ length: n * 2 }, (_, j) => j < n ? X.reduce((s, x) => s + x[i] * x[j], i === j ? 1e-6 : 0) : +(j === n + i)));
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i]; for (let j = 0; j < n * 2; j++) M[i][j] /= d;
    for (let r = 0; r < n; r++) if (r !== i) { const q = M[r][i]; for (let j = 0; j < n * 2; j++) M[r][j] -= q * M[i][j]; }
  }
  const like = turn => {
    const V = Array.from({ length: n }, () => [0, 0, 0]); let got = 0;
    X.forEach((x, k) => { const i = k % W, y = Y[k - i + (i + turn) % W]; for (let r = 0; r < n; r++) for (let c = 0; c < 3; c++) V[r][c] += x[r] * y[c]; });
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) for (let c = 0; c < 3; c++) got += V[r][c] * M[r][n + q] * V[q][c];
    return got / all;
  };
  let on = -1, off = -1;
  for (let t = 0; t < W; t++) { const d = Math.min(t, W - t); if (d < 2) on = Math.max(on, like(t)); else if (d > 3) off = Math.max(off, like(t)); }   // 一格 3.75°
  return on - off;
}
// 成片是不是被画成了两格拼在一起。拼出来的缝总在正中间：那里一整行（或一整列）同时跳一下，紧挨着的地方却是平的。
// data 是把成片缩到 n×n 的像素。实测 101 张：拼成两格的 3 张，缝上有 0.61 到 0.94 在跳；正常的最高 0.37。
// 只有一张到了 0.57，是人站正中、衣服中缝和腿缝正好落在中线上。这种线哪一头都到不了画面边上，所以还要至少有一头也断开
const CP_SPLIT = .5;
function cpSplit(data, n = 512) {
  const torn = down => {
    const at = (a, b, c) => { const k = (down ? a * n + b : b * n + a) * 4 + c, next = (down ? 1 : n) * 4; return data[k] + data[k + next]; };      // a 横跨缝，b 沿着缝，沿缝两个像素合成一个
    const jump = (a, b) => Math.max(...[0, 1, 2].map(c => Math.abs(at(a - 2, b, c) + at(a - 1, b, c) - at(a, b, c) - at(a + 1, b, c)))) / 4;
    let hit = 0, head = 0, tail = 0;
    for (let b = 0; b < n; b += 2) {
      const near = []; for (let d = 6; d < 27; d++) near.push(jump(n / 2 - d, b), jump(n / 2 + d, b));
      near.sort((p, q) => p - q);
      if (Math.max(jump(n / 2 - 1, b), jump(n / 2, b), jump(n / 2 + 1, b)) <= Math.max(4, near[37] * 1.5)) continue;
      hit++; if (b < n / 8) head++; else if (b >= n * 7 / 8) tail++;
    }
    return hit > n / 2 * CP_SPLIT && Math.max(head, tail) > n / 32;
  };
  return torn(true) ? '上下' : torn(false) ? '左右' : '';
}
// 全景站在哪儿拍：眼睛高度，棚子中间一带离家具和墙最远的地方，免得一件家具占掉半张图
function cpCenter(scene) {
  const { x0, x1, y0, y1, h } = scene.room, z = Math.min(1.5, h * .55), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  let best = [mx, my, z], top = -1e9;
  for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
    const x = x0 + (x1 - x0) * i / 20, y = y0 + (y1 - y0) * j / 20;
    const gap = scene.items.reduce((g, o) => o.h > .1 && o.z < 2 ? Math.min(g, cpGap(o, x, y)) : g, Math.min(x - x0, x1 - x, y - y0, y1 - y));
    const score = Math.min(gap, .9) * 2 - .35 * Math.hypot(x - mx, y - my);
    if (score > top) { top = score; best = [x, y, z]; }
  }
  return best;
}

// ---------- 提示词 ----------
const cpF = (n, d = 1) => String(+(+n).toFixed(d));
const cpWalls = scene => scene.kind === 'outdoor' ? { back: '远处背景', front: '主图相机身后', left: '左边', right: '右边' } : CP_WALL;

// 勘景：从一张主图推出整个空间
const cpSurveyPrompt = hint => `你是美术指导兼摄影指导。这张照片是一组时装大片的主视觉。请像到现场勘景一样，推算出拍它的整个空间，包括画面外和相机身后看不见的部分。我会照你给的尺寸搭 3D 空棚，再从新的机位重拍，所以数字要符合真实世界，彼此不能矛盾。

【怎么推】
- 拿人当尺子：成年女性约 1.68 米，成年男性约 1.8 米；坐着、蹲着先换算成站立。由人在画面里的大小、地平线高低和透视线，推相机的距离、高度、焦距。
- 画面里看得见的东西照实量，seen 填 true。看不见的部分，从影子方向、脸的亮面、眼睛和金属玻璃里的反光、墙和地面的走势，以及这类空间通常的布置去推，seen 填 false。
- 光是最硬的线索：影子往哪边倒，光源就在反方向。窗和灯要放在能打出这种光的位置。
- 推出来的部分要像同一位设计师布置的同一个地方，而且好拍。以后相机会转过身去拍，所以左墙、右墙、相机身后那面墙，每一面都要有能当背景的东西，比如门洞、壁龛、挂画、镜子、落地灯、大叶绿植、长桌、帘子；还要有能靠、能坐、能摸、能当前景的家具。中间留出走动的空地。相机身后要留够退身的距离，室内进深一般 6 到 9 米。家具别叠在一起，别压在人物脚下（人物坐着、靠着的那件除外）。seen 为 false 的东西，不能放在主图相机本来看得到的地方，要放到画面左右两边之外或相机身后。
- 背景是纯色墙或无缝纸时，kind 填 studio，按真实影棚推：大窗、木箱、椅凳、布帘、道具桌、绿植等。背景纸连同铺到地上的那一段，就是背景墙和地面本身，写进 walls.back 和 floor，不写进 items。
- 影灯、灯架、柔光箱、吊轨这类摄影器材一律不写，拍进画面就穿帮了；光写在 light 里就够。${hint ? `\n- 客户对这个地方的描述：${hint}。画面外的部分照它布置，每样提到的东西都要有；和照片里看得见的冲突时，以照片为准` : ''}

【坐标】单位米。原点是人物脚下。背景墙是人物身后那面主墙：y 轴垂直指向它，x 轴和它平行、向画面右边为正，z 向上。主图相机在 y 的负方向。
【方位角】单位度。从人物往外看：0 是背对背景墙的方向，90 是画面右边，180 是背景墙，270 是画面左边。光从哪来、身体朝哪、相机在哪，都用它。
【相机斜没斜】先看背景墙上的横线（层板、踢脚线、画框、砖缝）：两端一样高就是正对，相机方位角 0。横线往画面右边收拢，说明墙的右端更远，相机站在偏左，方位角填负数，收拢越急角度越大，常见 -15 到 -45；往左边收拢就填正数。

只输出一个 JSON 对象：
{
  "title": "这个地方叫什么，6 个字以内",
  "kind": "indoor 室内 | studio 影棚 | outdoor 户外",
  "room": {"width": 左墙到右墙, "depth": 背景墙到相机身后的墙, "height": 层高, "toLeft": 人物到左墙, "toBack": 人物到背景墙},
  "floor": {"name": "材质", "color": "#rrggbb"},
  "ceiling": {"name": "材质", "color": "#rrggbb"},
  "walls": {"back": {"name": "墙面本身的材质，靠墙的柜子写进 items", "color": "#rrggbb"}, "front": {…}, "left": {…}, "right": {…}},
  "openings": [{"wall": "back|front|left|right", "kind": "window|door|panel", "name": "叫法", "center": 中心位置（前后墙填 x，左右墙填 y）, "width": 宽, "height": 高, "bottom": 离地, "light": 光是不是从这里进来, "color": "#rrggbb"}],
  "items": [{"name": "叫法，6 个字以内，不重名", "look": "造型和材质一句话，比如：无扶手、胡桃木细腿、米白羊羔绒坐垫", "shape": "box|round", "x": 中心, "y": 中心, "width": 正面多宽, "depth": 从正面到背面多深, "height": 高, "bottom": 离地, "rotate": 正面朝哪个方位角, "color": "#rrggbb", "seen": true 或 false}],
  "light": {"azimuth": 光从哪个方位来, "elevation": 0 到 90 的高度角, "quality": "soft|hard", "name": "一句话说清光源、软硬、色温"},
  "camera": {"distance": 到人物的水平距离, "height": 离地高度, "lens": 全画幅等效焦距, "azimuth": 相机在人物的哪个方位，-70 到 70},
  "subject": {"person": "年龄段、性别、脸型五官、发型发色、肤色", "height": 站立身高, "facing": 身体朝向的方位角, "pose": "正在做什么", "garments": [{"name": "从外到内、从上到下每一件，含鞋和配饰", "detail": "颜色、面料纹理、版型、领型、扣子几排几粒什么颜色、口袋、缝线、长度到哪、图案文字，照着看见的写"}], "props": "手里或身上的道具，没有就空着"},
  "look": {"mood": "气质，几个词", "grade": "影调：对比、色温、饱和度、颗粒、景深", "palette": ["#rrggbb", "3 到 5 个主要颜色"]},
  "boxes": {"face": [上, 左, 下, 右], "person": [上, 左, 下, 右]},
  "guess": "画面外的部分是凭哪些线索推的，40 字以内"
}
柜子、椅子、沙发、镜子的 rotate 要填对：背靠背景墙是 0，背靠左墙是 90，背靠右墙是 270。宽和深跟着它自己的正面量，不管朝哪边放。
boxes 是 0 到 1000 的归一化坐标，看不到脸就填 null。openings 不超过 8 个，items 5 到 12 件。`;

// 从某一点看过去，这个方向在全景图的哪里
function cpWhere(from, p) {
  const a = Math.atan2(p[0] - from[0], p[1] - from[1]) / CP_RAD, b = Math.abs(a), s = a > 0 ? '右' : '左';
  return b < 20 ? '画面正中' : b < 65 ? `中间偏${s}` : b < 115 ? `${s}侧四分之一处` : b < 160 ? `靠近${s}边缘` : '左右两端';
}
// 白模全景 → 真实空棚
function cpPanoPrompt(scene, center, hint = '') {
  const { x0, x1, y0, y1 } = scene.room, W = cpWalls(scene), out = scene.kind === 'outdoor';
  const list = [...scene.items.map(o => [o.name + (o.look ? `（${o.look}）` : ''), cpWhere(center, [o.x, o.y]), o.seen]), ...scene.openings.map(o => [o.name, cpWhere(center, o.wall === 'left' ? [x0, o.at] : o.wall === 'right' ? [x1, o.at] : [o.at, o.wall === 'back' ? y1 : y0]), false])];
  return `编辑图1。图1 是一个${out ? '外景' : '空间'}的 360° 全景白模（equirectangular 等距柱状投影，横向 360°，纵向约 154°）：正中是背景${out ? '' : '墙'}，左右两端接起来是相机身后。图2 是在这里拍的时装主视觉。

画面结构一点都不动，只把白模换成真实的材质和光线，变成一张真实拍摄的 360° 空景全景照片。

- 结构照图1：墙和地面、顶面的交界线在全景里是弯的，要照样弯；每一面墙、门窗、每件东西的位置、大小、轮廓都和图1 重合。这是展开的全景图，不要改成普通广角照片，不要增加大件，不要挪动。
- 质感照图2：同一个地方、同一时刻。材质、颜色、新旧程度、光线、色温、对比和颗粒都从图2 来。图2 里看得见的部分，细节要一样。图2 多干净这里就多干净，不要凭空加脚印、污渍、划痕和胶带。
- 光：${scene.light.name}。影子方向全场一致。${scene.light.hard ? '光比较硬，影子边缘清楚。' : '光比较软，影子边缘柔和。'}
- 白模里每个简单形体就是一件东西，一共 ${list.length} 件，一件不多、一件不少。在原地把它换成真东西，换完以后形体本身不能再留在画面里，也不要在旁边另画一件：
${list.map(([n, w, s]) => `  · ${n}：在${w}${s ? '。图2 里有这件，造型照图2' : ''}`).join('\n')}
- 四周：${Object.keys(W).map(k => `${W[k]} ${scene.walls[k].name || '同主图'}`).join('；')}；地面 ${scene.floor.name || '同主图'}；${out ? '天空' : '顶面'} ${scene.ceiling.name || '同主图'}。${hint ? `\n- 客户对这个地方的描述：${hint}。只照它定材质和气氛，不要因此增减东西。` : ''}
- 这是空景：不要人、人台、动物、文字、水印、相机、三脚架，清单里没有的灯和灯架也不要。左右两端要能无缝接上。整张画面填满，不留黑边。`;
}

// 白棚也用同一套排镜头的算法：一间什么都没有的大房间，人台按 1.8 米算
const cpBlank = () => {
  const wall = { name: '白色无缝背景', color: '#ffffff' };
  return { title: '白棚', kind: 'white', room: { x0: -7, x1: 7, y0: -7, y1: 7, h: 4.6 }, floor: wall, ceiling: wall, walls: { back: wall, front: wall, left: wall, right: wall }, openings: [], items: [],
    light: { az: 309, el: 41, hard: false, name: '柔和的大面积主光' }, hero: { dist: 4.2, height: 1.05, lens: 70, side: 0 }, subject: { person: '', height: 1.8, garments: [], props: '', turn: 0, pose: '', face: null, body: null }, look: { mood: '', grade: '', palette: [] }, guess: '' };
};
const cpWords = o => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(' | ');
// 每个镜头要填的格子，白棚和主图场景共用。room：现场有没有东西可以坐、靠、碰
const cpShotForm = room => `{
  "concept": "整组的一句话概念，20 字以内",
  "shots": [{
    "name": "镜头名，8 字以内",
    "idea": "为什么要有这一张，30 字以内",
    "size": "far 远景 | full 全身 | mid 七分身 | half 半身 | close 近景 | detail 特写",
    "from": 相机在人物的哪个方位（方位角）,
    "height": 相机离地几米,
    "lens": 全画幅焦距,
    "aim": "画面中心对准哪里：face | neck | chest | waist | hand | body | knee | feet${room ? '。主角是一件东西、人不出镜或只露一只手的静物镜头，才填 item' : ''}",
    "place": 人在画面左右的位置，-0.6 偏左，0 居中，0.6 偏右,${room ? `
    "item": "aim 填 item 时，写现场清单里的名字。人坐着、靠着、拿着的东西不填这里",` : ''}
    "model": {
${room ? `      "x": 站位, "y": 站位,
` : ''}      "turn": 身体朝向的方位角,
      "pose": "${cpWords(CP_KIND)}",
      "legs": "腿怎么放，按 pose 选。${Object.entries(CP_LEGS).filter(([k]) => k !== 'walk').map(([k, v]) => `${CP_KIND[k]}：${cpWords(v)}`).join('；')}",
      "left": "左手放在哪",
      "right": "右手放在哪",
      "bend": 上身往前倾多少度，-15 到 40，坐直站直填 0,
      "look": "脸朝哪：camera 看镜头，或者写方位角的数字${room ? '，或者写现场某样东西的名字' : ''}",
      "nod": 低头多少度，-25 抬头 到 35 低头
    },
    "frame": "构图主意，一句话。不写左右${room ? '，也不写背景里有什么，那些由机位决定' : ''}",
    "action": "身体、两只手、脚分别在做什么，碰着什么",
    "mood": "眼神、嘴角、头的角度",
    "touch": "这张最该看清的质感",
    "show": "交代了衣服的哪一点"
  }]
}
left 和 right 是模特自己的左右手，只能从这里选：${cpWords(CP_HANDS)}${room ? '，或者写现场某样东西的名字，表示手碰着它（要够得着，东西离人不超过半米）' : ''}。
现场会照 model 摆一个假人，成片照假人的姿势拍，所以 action 写的和 model 填的必须是同一个动作：手放在哪、腿怎么摆、脸朝哪，两边要一致。
action、mood 里的“左、右”只用来说哪只手、哪条腿（左手、右膝），都按模特自己的左右；往哪边看、往哪边转，写“看向一侧”。`;

// 白棚排镜头：背景永远是白的，全靠人、衣服、角度和裁切撑起变化
function cpStudioPrompt({ count, ratio, theme = '' }) {
  const n = k => Math.max(1, Math.round(count * k));
  return `你是时装 campaign 的创意总监兼摄影师。图1 是已经拍好的主视觉。接下来把模特请进一个纯白无缝影棚，穿同一身衣服，再拍 ${count} 张，和主图放在一起是一套完整的产品照。${theme ? `\n客户给的主题：${theme}。整组围绕它来想。` : ''}

【现场】白色无缝背景，四面八方都是白的，没有家具和道具。要坐，现场会放一只 45 厘米高的白色方凳；要靠，会放一个 90 厘米高的白色台子在身后，这时相机只能在人的正面到正侧面，从背后拍会被台子挡住，要拍后背就让人站着或走着。柔和的主光总在相机的左前方，不用管光。相机可以架在任何方位、任何高度（0.15 到 3 米），退多远都行。
方位角：从人物往外看，0 是正面机位，90 在画面右边，180 是背后，270 在画面左边。看到人物哪一面，由“相机方位”和“身体朝向”的差决定：差 0 是正面，差 90 是侧面，差 180 是背影。

【怎么排】
1. 先看懂图1 这身衣服：版型、面料、走线、扣子、开衩、鞋和配饰。一张一个理由，想清楚这张让人看到衣服的什么、记住什么，再定机位。互相雷同的不要。
2. 角度要走开：至少 ${n(.17)} 张背面或背侧面，至少 ${n(.17)} 张正侧面，至少 1 张低机位（0.2 到 0.6 米），至少 1 张高机位俯拍（2.2 米以上）。
3. 景别要有节奏：全身 ${n(.4)} 张左右，七分身和半身 ${n(.3)} 张，近景和特写 ${n(.28)} 张。相邻两张的景别和方向都要变。画幅是 ${ratio}。
4. 镜头合乎情理：28 到 35mm 靠近了拍，腿长、有张力；50 到 70mm 自然；85 到 135mm 拍上身和细节，形体不变形。
5. 姿势要有变化：站、走、靠、坐、蹲、坐在地上，${count > 6 ? '至少用到四种' : '至少用到三种'}，手的位置每张都不一样。动作要有重心、有接触、有弧度，像抓拍到的瞬间，不要僵站着，不要双手都垂着。
6. 情绪写成看得见的：眼睛落在哪，眼皮、嘴唇、手指用多大力。整组有起伏，看镜头的不超过一半，不要一直微笑。
7. 近景和特写要写触感：手指按在布料上压出的凹陷、缝线、纽扣、绒毛、褶皱、皮肤纹理。
8. 主图里看不到的部位（比如后背）只按常规结构拍，不编造图案和文字。

只输出一个 JSON 对象：
${cpShotForm(false)}`;
}
// 主图场景排镜头：摄影审美都写在这里
function cpShotsPrompt(scene, { count, ratio, theme = '' }) {
  const back = (size, lens) => `${lens}mm ${cpF(CP_SIZE[size].k * scene.subject.height / 2 / cpFov(lens, ratio).ty)} 米`;   // 要退多远
  const { x0, x1, y0, y1, h } = scene.room, W = cpWalls(scene), s = scene.subject, f = n => cpF(n, 1), n = k => Math.max(1, Math.round(count * k));
  return `你是时装 campaign 的创意总监兼摄影师。图1 是已经拍好的主视觉，图2 是按它搭出来的现场 360° 空景全景（正中是人物身后，左右两端接起来是主图相机身后）。人、衣服、现场、光都不变，请再排 ${count} 个新镜头，和主图放在一起是一套完整的 campaign。${theme ? `\n客户给的主题：${theme}。整组围绕它来想。` : ''}

【现场】单位米。原点是主图里人物脚下，x 向画面右为正，y 向背景墙为正。
范围：x ${f(x0)} 到 ${f(x1)}，y ${f(y0)} 到 ${f(y1)}，${scene.kind === 'outdoor' ? '取景高度' : '层高'} ${f(h)}。
四周：${Object.keys(W).map(k => `${W[k]} ${scene.walls[k].name || '同主图'}`).join('；')}。
${scene.openings.length ? `门窗：${scene.openings.map(o => `${o.name}（${W[o.wall]}，${o.wall === 'left' || o.wall === 'right' ? 'y' : 'x'} ${f(o.at)}，宽 ${f(o.w)}${o.light ? '，进光' : ''}）`).join('；')}。\n` : ''}东西（宽和深按它自己的正面量）：
${scene.items.map(o => `- ${o.name}${o.look ? `（${o.look}）` : ''}：x ${f(o.x)}，y ${f(o.y)}，宽 ${f(o.w)}，深 ${f(o.d)}，高 ${f(o.h)}${o.z > .1 ? `，离地 ${f(o.z)}` : ''}${o.shape === 'box' ? `，正面朝方位 ${Math.round((o.rot + 360) % 360)}` : ''}`).join('\n') || '- 没有大件'}
光：${scene.light.name}，从方位 ${Math.round(scene.light.az)}° 来，高度角 ${Math.round(scene.light.el)}°。
主图机位：方位 ${Math.round(scene.hero.side)}°，距离 ${f(scene.hero.dist)}，高 ${f(scene.hero.height)}，${Math.round(scene.hero.lens)}mm。
方位角：0 是主图相机那一侧，90 画面右边，180 背景墙，270 画面左边。

【人和衣服】${s.person}。主图里：${s.pose}。
${s.garments.map(g => `- ${g.name}${g.detail ? '：' + g.detail : ''}`).join('\n')}${s.props ? `\n- 道具：${s.props}` : ''}

【怎么排】
1. 一张一个理由。先想清楚这张让人看到什么、记住什么，再定机位。和主图雷同的、和别的镜头雷同的都不要。
2. 走到主图没拍过的地方去。至少 ${n(.33)} 张看到人物的侧面或背面，或者朝着主图相机身后的方向拍；至少 1 张低机位（0.3 到 0.8 米），至少 1 张高机位或俯拍（接近层高）。
3. 景别要有节奏：远景 ${n(.13)} 张左右，全身 ${n(.24)} 张，七分身和半身 ${n(.33)} 张，近景和特写 ${n(.28)} 张。相邻两张的景别和方向都要变。
4. 镜头合乎情理：24 到 35mm 交代空间和张力，50mm 自然，85 到 135mm 拍情绪和细节。
   相机要有地方退。这个画幅（${ratio}）：远景 ${back('far', 24)}、${back('far', 35)}；全身 ${back('full', 35)}、${back('full', 50)}；半身 ${back('half', 50)}、${back('half', 85)}；近景 ${back('close', 85)}。先看人站的地方往那个方位到墙、到大件家具有没有这么远，没有就换方位、挪站位或换镜头。
   看到哪一面由“相机方位”和“身体朝向”的差决定：差 0 是正面，差 90 是侧面，差 180 是背影。人背靠墙或柜子时，相机不可能架在墙里拍后背：想拍背影，就让人转过去面对那面墙，相机留在空的一侧。
5. 相机转过身以后左右会反过来，所以所有描述都不要写“画面左边、右边”，只说“靠近窗的一侧”“身后”。每张只用一个构图主意：前景遮挡、门窗框、大留白、人压在边缘、长影子、俯拍的图形感、走动抓拍。不要每张都把人摆在正中。
6. 动作是正在发生的事，有前因后果，有重量，有接触：真的压住、拎着、推开、靠上某样东西。让人去用现场的家具和道具，站位要贴着那件东西；坐着时 x、y 填座位的位置，靠着时填紧挨那件东西的位置，身体朝向写成背对它。站着、走着时，手只碰得到大腿以上的东西：矮木箱、矮凳只能坐、踩、搭脚。
7. 情绪写成看得见的：眼睛落在哪，眼皮、嘴唇、手指用多大力。整组有起伏，少看镜头，不要一直微笑。
8. 近景和特写要写触感：手指按在布料或皮肤上压出的凹陷、缝线、纽扣、绒毛、褶皱、皮肤纹理。
9. 衣服是主角。整组看完，要知道它的版型、面料、细节、走动起来的样子。主图里看不到的部位（比如后背）只按常规结构拍，不编造图案和文字。${scene.items.some(cpGlass) ? '\n10. 现场有镜子，倒影会照实算出来。最多 1 张拍人照镜子：动作里写明“面朝镜子”，手在身前或脸旁（理领口、捋头发、扶镜框），不要背在身后。其余镜头不要提镜子和倒影。' : ''}

只输出一个 JSON 对象：
${cpShotForm(true)}`;
}
// 从主图里裁出面部放大图的范围（像素）：脸连同头发和肩颈
function cpFaceCrop(face, W, H) {
  const s = Math.min(W, H, Math.max(face.w * W, face.h * H) * 2.3), x = cpClamp((face.x + face.w / 2) * W - s / 2, 0, W - s), y = cpClamp((face.y + face.h / 2) * H - s * .46, 0, H - s);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(s), h: Math.round(s) };
}
// 近景和特写再送一张主图里同一块的放大图。主图是全身照时，领口、鞋带只有指甲盖大，模型看不清就自己编明线和压边。
// 上半身从脸往下数，腿脚从人的下沿往上数；主图没拍到、拍到的是背面，就不送
const CP_PART = { neck: [.5, 2.8], chest: [1.3, 3.4], waist: [2.6, 3.8], hand: [2, 4.6] };      // [下巴往下几个脸高, 边长几个脸高]
function cpPartCrop(scene, shot, W, H) {
  const { face, body } = scene.subject, f = cpFacts(scene, shot), low = /knee|feet/.test(shot.aim);
  if (shot.item || f.back || !/close|detail/.test(f.size) || !face || !(low ? body && body.h > face.h * 5 : CP_PART[shot.aim])) return null;
  const u = face.h * H, [down, k] = CP_PART[shot.aim] || [], s = Math.min(W, H, low ? body.h * H * .3 : u * k), cx = low ? body.x + body.w / 2 : face.x + face.w / 2, cy = low ? (body.y + body.h * (shot.aim === 'feet' ? .92 : .74)) * H : (face.y + face.h) * H + u * down;
  if (cy > H - s * .15) return null;
  return { x: Math.round(cpClamp(cx * W - s / 2, 0, W - s)), y: Math.round(cpClamp(cy - s / 2, 0, H - s)), w: Math.round(s), h: Math.round(s) };
}
// 0.45 → 四成半
const cpTenths = n => { const h = Math.round(n * 20), t = h >> 1; return t ? '零一两三四五六七八九十'[t] + '成' + (h & 1 ? '半' : '') : '半成'; };
// 出图：refs 是参考图的顺序，可用 view 取景预演、mask 站位剪影、hero 主图、face 面部、part 衣服局部、pano 空景全景。
// shot.prop 是现场没有、为了坐着靠着临时加的东西
function cpShotPrompt(scene, shot, refs) {
  const f = cpFacts(scene, shot), s = scene.subject, no = k => refs.map((r, i) => r === k ? '图' + (i + 1) : '').filter(Boolean).join('、');
  const tilt = Math.round(Math.abs(f.tilt)), V = no('view'), H = no('hero'), tight = !shot.item && f.size === 'detail', glass = cpMirror(scene, shot), who = f.shown.length > 0, angled = shot.item ? '' : cpTiltText(scene, shot, f), own = t => who ? cpOnScreen(scene, shot, cpInFrame(scene, shot, t)) : t;
  const act = own(shot.action), mood = f.spot || f.head ? own(shot.mood) : '', touch = shot.item || f.size !== 'far' ? own(shot.touch) : '', held = cpHeld(s.props);
  const cut = /close|detail/.test(f.size) && !f.shown.includes('手') ? ['手', ...f.cut] : f.cut;
  // 不写清楚，模型总爱把人挪回画面正中
  const where = f.spot && !tight ? `人的头在画面从左往右${cpTenths(f.spot[0])}、从上往下${cpTenths(f.spot[1])}的地方${Math.abs(f.spot[0] - .5) > .07 ? `，人压在画面${f.spot[0] < .5 ? '左' : '右'}边、另一边留空，不要挪到正中` : ''}。` : '';
  const about = {
    view: `新机位的取景预演，构图和姿势的唯一依据。${!who ? '画面里没有人' : `它是粗模，浅灰色的假人（头上深色的是头发，浅色的一面是脸）要换成${H}的真人${tight ? '。这张离得很近，占满画面的灰色就是人身体的局部，照这个大小和角度拍' : '：身体朝向、头和肩膀的位置大小、手放在哪、腿怎么弯，都和假人重合'}`}。`,
    mask: `站位剪影，和${V}是同一个画面。白色就是人的轮廓：成片里人的头、身体、手脚都落在白色里，不要挪到画面正中。`,
    hero: '已经拍好的主视觉。只取这个人、这身衣服、光的颜色和画质。它的背景、姿势、机位都不要搬过来。',
    face: '这个人的面部放大。长相、发型、肤质以它为准。',
    part: `${H}里${CP_AIM[shot.aim]}这一块的放大。这里的领口、边缘、缝线、面料、配饰照它画，它上面没有的做工不要加。只取做工，不取姿势和背景。`,
    pano: '现场的 360° 空景全景。要画清楚某个方向长什么样，就到这里对照。成片是普通镜头拍的，没有全景变形。'
  };
  return `把${V}拍成一张真实的时装照片：一次快门，一个画面，铺满整张图，不是上下或左右两格的拼图。${V}是摄影师走到新机位以后的取景预演，画面已经定好：相机在哪、透视和地平线、人在画面的什么位置、多大、朝哪边、什么姿势、每件东西出现在画面的哪个地方，都照${V}，不要换成别的角度，也不要换成主视觉的背景。

【参考图】
${[...new Set(refs)].map(k => `${no(k)}：${about[k]}`).join('\n')}

【机位】全画幅 ${shot.cam.lens}mm，相机离地 ${cpF(shot.cam.z)} 米，${f.tilt < -55 ? '几乎垂直往下俯拍' : f.tilt < -4 ? `向下俯拍约 ${tilt}°` : f.tilt > 4 ? `向上仰拍约 ${tilt}°` : '平视'}，离${shot.item || '人物'} ${cpF(f.dist)} 米。${angled && angled + '。'}
【景别】${shot.item ? `画面对准${shot.item}` : tight ? `特写，从上到下只有 ${Math.round(f.span * 100)} 厘米，画面被${CP_AIM[shot.aim]}和它碰着的东西占满。${cut.length ? cut.join('、') + '都在画面外，' : ''}不要拍成半身或全身` : `${cpSizeName(f.size, shot.aim)}，画面中心对准${CP_AIM[shot.aim]}，从上到下${f.size === 'close' ? `只有 ${Math.round(f.span * 100)} 厘米` : `大约 ${cpF(f.span)} 米`}的范围${f.head && f.head[1] - f.head[0] > .13 ? `，从上往下量，头顶${f.head[0] < .03 ? '贴着画面上边缘' : `在${cpTenths(f.head[0])}处`}、下巴在${cpTenths(f.head[1])}处，头占画面高度约${cpTenths(f.head[1] - f.head[0])}` : ''}${f.low ? `，画面下边缘裁在${f.low}` : ''}${cut.length && who ? `，${cut.join('、')}在画面外` : ''}${f.size === 'close' ? '。相机离得很近，不要退远拍成半身' : ''}`}。${where}${who ? `看到的是人物的${f.angle}${f.face ? '，' + f.face : ''}${f.looks ? '，' + f.looks : ''}。` : ''}
【这个方向能看到】${cpSeeText(scene, cpSee(scene, shot))}。${shot.prop ? `人${shot.model.pose === 'sit' ? '坐着' : '靠着'}一件${shot.prop}，样子简单，照${V}的位置和大小画。` : ''}其他东西都在画面外，不要画进来。${glass ? `\n【镜子】${glass.name}里照出的是${glass.side ? `这个人的${glass.side}：镜子里的灰色假人是倒影，也换成这个人，和镜子外面同一张脸、同一身衣服、同一个动作${/正面|前侧面/.test(glass.side) ? '。左右不对调：镜子外在画面右侧的手，镜子里也在画面右侧，里外做的是同一件事' : ''}` : '对面的空房间，照不到人'}。倒影的位置和大小照${V}，不要另外编一个。` : ''}
【构图】${own(shot.frame) || '干净，主体明确'}
【动作】${act || '照假人的姿势，自然、放松、有重心'}${mood ? `\n【情绪】${mood}` : ''}${touch ? `\n【要看清】${touch}` : ''}
【光】现场的光源固定不动：${scene.light.name}。从这个机位看是${f.light}。影子往光的反方向倒，色温、对比、颗粒和${H}一致${scene.look.grade ? `：${scene.look.grade}` : ''}。

【不能变】
- 人：同一张脸、同一个发型、同一副身材${s.person ? `（${s.person}）` : ''}。
${s.garments.map(g => `- ${g.name}${g.detail ? '：' + g.detail : ''}`).join('\n')}
- 衣服的做工只照参考图和上面写的来，没有的明线、压边、抽褶、口袋、扣子都不加。${!s.props ? '' : cpUses(scene, act + touch) ? `\n- 道具：${held}` : `\n- ${H}里手上或身上的道具（${held}）这张用不到，不要画出来。`}${f.back ? '\n- 主视觉没拍到的后背，按常规结构自然延续，不加图案、文字、开衩和装饰。' : ''}

【要真】真实相机拍的时装摄影，不是渲染图。粗模里的模糊、拉伸、色块、缺口都画成清晰真实的东西；同一件东西只有一件，粗模里的重影不要画成两件。皮肤有毛孔、细小绒毛和自然的明暗，不磨皮。身体有重量，脚踩实地面；手碰到东西的地方有压痕和接触阴影，按在皮肤上会微微陷下去。布料受重力往下垂，在关节处起褶。每只手五根手指，关节正常。墙和地面跟${H}一样干净，不要凭空加脚印和污渍。
只出一张铺满画面的照片，不要分格、拼图、边框、文字、水印、人台、相机、灯架和其他人。`;
}
// 把看得见的东西写成一句话：在哪边、是什么、占多大
function cpSeeText(scene, see) {
  const W = cpWalls(scene), name = e => {
    if (!e.wall) { const o = scene.items.find(o => o.name === e.key); return e.key + (o && o.look ? `（${o.look}）` : ''); }
    const s = e.key === 'floor' ? scene.floor : e.key === 'ceiling' ? scene.ceiling : scene.walls[e.key];
    return e.key === 'floor' ? `地面（${s.name || '同主视觉'}）` : e.key === 'ceiling' ? `${scene.kind === 'outdoor' ? '天空' : '顶面'}（${s.name || '同主视觉'}）` : W[e.key] + (s.name ? `（${s.name}）` : '');
  };
  const where = e => (e.x < -.3 ? '左' : e.x > .3 ? '右' : '') + (e.y > .4 ? '上方' : e.y < -.4 ? '下方' : e.x < -.3 || e.x > .3 ? '边' : '中间');
  return see.slice(0, 9).map(e => `画面${where(e)}是${name(e)}${e.part > .22 ? `，占约${'零一二三四五六七八九十'[Math.round(e.part * 10)]}成` : ''}${e.near ? '，比人近，在前景' : ''}`).join('；');
}

// 局部精修：只重画框出来的一块，其余像素由网页保证不动
const cpFixPrompt = (scene, want, refs) => `图1 是一张成片里裁下来放大的一块。${refs.includes('hero') ? `图${refs.indexOf('hero') + 1} 是同一组照片的主视觉，人、衣服、材质以它为准。` : ''}${refs.includes('detail') ? `图${refs.indexOf('detail') + 1} 起是产品细节图，对应部位照它画。` : ''}
按这个要求精修图1：${want}
只改要求里说的地方。构图、裁切范围、透视、光的方向、色调和颗粒都不变，边缘一圈和原来完全一样，方便贴回原图。手指数量和关节要正常，皮肤保留毛孔和细纹，接触的地方有自然的压痕和阴影。输出和图1 一样范围的一张图，不要边框和文字。`;

// ---------- 俯视平面图 ----------
const CP_ON = '#d92a17', CP_OFF = '#717a7e';
const cpEsc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 图上 100 个单位是 1 米，背景墙在上。sel 是选中的镜头：画得重、写清焦段和高度，也只有它能拖；其余淡淡的，免得糊成一片。
// 颜色写死成纸面的样子，深色界面里看、导出成图片，都一样
const CP_PLAN = 70;
function cpPlan(scene, shots = [], { sel = -1, hero = true, tags = shots.map((_, i) => i + 1) } = {}) {
  const { x0, x1, y0, y1 } = scene.room, W = (x1 - x0) * 100, D = (y1 - y0) * 100, X = x => (x - x0) * 100, Y = y => (y1 - y) * 100, n = v => +v.toFixed(1), out = scene.kind === 'outdoor';
  const VW = W + CP_PLAN * 2, VH = D + CP_PLAN * 2, F = cpClamp(Math.max(VW, VH) / 42, 14, 34), R = F * .92, s = [];
  const text = (x, y, t, a = '') => `<text x="${n(x)}" y="${n(y)}" ${a}>${cpEsc(t)}</text>`;
  s.push(`<rect width="${n(W)}" height="${n(D)}" fill="#ffffff"/>`);
  let grid = '';
  for (let x = Math.ceil(x0); x <= x1; x++) grid += `M${n(X(x))} 0V${n(D)}`;
  for (let y = Math.ceil(y0); y <= y1; y++) grid += `M0 ${n(Y(y))}H${n(W)}`;
  s.push(`<path d="${grid}" stroke="#edf0f0" stroke-width="1.5"/>`);
  // 光：从进光的窗往里照；没有窗就从光来的方向画
  const [lx, ly] = cpDir(scene.light.az), on = scene.openings.filter(o => o.light), inward = { back: [0, -1], front: [0, 1], left: [1, 0], right: [-1, 0] };
  const at = (o, u) => o.wall === 'left' ? [x0, o.at + u] : o.wall === 'right' ? [x1, o.at + u] : [o.at + u, o.wall === 'back' ? y1 : y0];
  const arrow = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, p = (u, v) => `${n(X(b[0] - ux * u - uy * v))} ${n(Y(b[1] - uy * u + ux * v))}`; return `M${n(X(a[0]))} ${n(Y(a[1]))}L${n(X(b[0]))} ${n(Y(b[1]))}M${p(.16, .1)}L${n(X(b[0]))} ${n(Y(b[1]))}L${p(.16, -.1)}`; };
  let wash = '', rays = '';
  for (const o of on) {
    const [ix, iy] = inward[o.wall], face = -(lx * ix + ly * iy), [dx, dy] = face > .25 ? [-lx, -ly] : [ix, iy], len = Math.min(2.2, Math.min(x1 - x0, y1 - y0) * .42), a = at(o, -o.w / 2), b = at(o, o.w / 2);
    wash += `M${n(X(a[0]))} ${n(Y(a[1]))}L${n(X(b[0]))} ${n(Y(b[1]))}L${n(X(b[0] + dx * len))} ${n(Y(b[1] + dy * len))}L${n(X(a[0] + dx * len))} ${n(Y(a[1] + dy * len))}Z`;
    for (const u of o.w > 1.2 ? [-.3, 0, .3] : [0]) { const p = at(o, u * o.w), q = [p[0] + dx * .12, p[1] + dy * .12]; rays += arrow(q, [q[0] + dx * len * .42, q[1] + dy * len * .42]); }
  }
  if (!on.length) { const r = Math.min(lx > 0 ? x1 / Math.max(lx, .01) : x0 / Math.min(lx, -.01), ly > 0 ? y1 / Math.max(ly, .01) : y0 / Math.min(ly, -.01)) * .94; for (const u of [-.35, 0, .35]) rays += arrow([lx * r - ly * u, ly * r + lx * u], [lx * r * .55 - ly * u, ly * r * .55 + lx * u]); }
  s.push(`<g clip-path="url(#cpRoom)">${wash ? `<path d="${wash}" fill="url(#cpSun)"/>` : ''}<path d="${rays}" stroke="#eaa800" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`);
  // 家具：看得见的画实线，推测的画虚线
  for (const o of [...scene.items].sort((a, b) => a.z - b.z || b.w * b.d - a.w * a.d)) {
    const w = o.w * 100, d = (o.shape === 'round' ? o.w : o.d) * 100, high = o.z > 1.2;
    const look = `fill="${o.color}" fill-opacity="${high ? .12 : .34}" stroke="#4b463d" stroke-width="2.5" ${o.seen ? '' : 'stroke-dasharray="9 6"'}`;
    s.push(`<g transform="translate(${n(X(o.x))} ${n(Y(o.y))}) rotate(${n(-o.rot)})">${o.shape === 'round' ? `<circle r="${n(w / 2)}" ${look}/>` : `<rect x="${n(-w / 2)}" y="${n(-d / 2)}" width="${n(w)}" height="${n(d)}" rx="4" ${look}/>`}</g>`);
  }
  // 墙和门窗
  if (out) s.push(`<rect width="${n(W)}" height="${n(D)}" fill="none" stroke="#98a1a4" stroke-width="3" stroke-dasharray="16 10"/>`);
  else s.push(`<rect width="${n(W)}" height="${n(D)}" fill="none" stroke="#2b2925" stroke-width="13" stroke-linejoin="miter"/>`);
  for (const o of scene.openings) {
    const [ax, ay] = at(o, -o.w / 2), [bx, by] = at(o, o.w / 2), line = (c, w, extra = '') => `<path d="M${n(X(ax))} ${n(Y(ay))}L${n(X(bx))} ${n(Y(by))}" stroke="${c}" stroke-width="${w}" ${extra}/>`;
    s.push(o.kind === 'window' ? line('#ffffff', 14) + line('#2b84c9', 13) + line('#dff1fd', 8) : o.kind === 'door' ? line('#ffffff', 15) + line('#a5763f', 5) : line('#c9bda6', 7, 'stroke-dasharray="14 5"'));
  }
  // 机位：选中的最后画，压在上面
  const person = (m, hue, big) => { const r = big ? F * .72 : F * .34; return `<g transform="translate(${n(X(m.x))} ${n(Y(m.y))}) rotate(${n(-m.turn)})">${big ? `<path d="M${n(-r * .55)} ${n(r * .72)}L0 ${n(r * 1.75)}L${n(r * .55)} ${n(r * .72)}Z" fill="${hue}"/>` : ''}<circle r="${n(r)}" fill="${hue}" ${big ? 'stroke="#fff" stroke-width="3"' : 'fill-opacity=".75"'}/></g>`; };
  const cone = (pos, to, lens, ratio, hue, k, id) => {
    const a = Math.atan2(to[1] - pos[1], to[0] - pos[0]), t = Math.atan(cpFov(lens, ratio).tx), l = cpClamp(Math.hypot(to[0] - pos[0], to[1] - pos[1]) * 1.06, .7, 4.5), p = b => `${n(X(pos[0] + Math.cos(b) * l))} ${n(Y(pos[1] + Math.sin(b) * l))}`;
    return `<path d="M${n(X(pos[0]))} ${n(Y(pos[1]))}L${p(a + t)}A${n(l * 100)} ${n(l * 100)} 0 0 1 ${p(a - t)}Z" fill="${hue}" fill-opacity="${k}" stroke="${hue}" stroke-opacity="${Math.min(1, k * 2.4)}" stroke-width="2"${id}/>`;
  };
  const badge = (x, y, t, hue, big, attr) => `<g ${attr} transform="translate(${n(X(x))} ${n(Y(y))})"><circle r="${n(R * 1.7)}" fill="transparent"/><circle r="${n(big ? R * 1.18 : R)}" fill="${hue}" stroke="#fff" stroke-width="${big ? 4 : 2.5}"/>${text(0, F * .34, t, `text-anchor="middle" fill="#fff" font-weight="700" font-size="${n(big ? F * 1.06 : F * .92)}"`)}</g>`;
  const [hx, hy] = cpDir(scene.hero.side).map(v => v * scene.hero.dist);
  if (hero) { s.push(cone([hx, hy], [0, 0], scene.hero.lens, '3:4', '#5f676b', .07, ''), badge(hx, hy, '主', '#5f676b', false, 'class="cpp-hero"')); }
  const order = shots.map((_, i) => i).filter(i => i !== sel);
  s.push(...order.map(i => { const v = cpView(scene, shots[i]); return cone(v.pos, v.target, v.lens, v.ratio, CP_OFF, .1, ''); }));
  if (!shots.length || sel < 0) s.push(person({ x: 0, y: 0, turn: scene.subject.turn }, '#2b2925', true));
  s.push(...order.map(i => person(shots[i].model, CP_OFF, false)), ...order.map(i => badge(shots[i].cam.x, shots[i].cam.y, tags[i], CP_OFF, false, `class="cpp-cam" data-cam="${i}"`)));
  // 放字：几个候选位置里挑一个，少压着机位、人和已经放好的字
  const dot = (x, y, r) => [X(x) - r, Y(y) - r, X(x) + r, Y(y) + r], full = hero ? [dot(hx, hy, R)] : [];
  shots.forEach((q, i) => full.push(dot(q.cam.x, q.cam.y, i === sel ? R * 1.3 : R), dot(q.model.x, q.model.y, i === sel ? F * 1.1 : F * .36)));
  if (sel < 0) full.push(dot(0, 0, F));
  const wide = (t, fs) => [...t].reduce((k, c) => k + (c.charCodeAt(0) > 255 ? 1 : .58), 0) * fs / 2 + 3;
  const spot = (x, y, t, fs, moves) => {
    const w = wide(t, fs), h = fs * .62; let best = null;
    moves.forEach(([dx, dy], i) => {
      const cx = cpClamp(x + dx, w + 9, W - w - 9), cy = cpClamp(y + dy, h + 9, D - h - 9), b = [cx - w, cy - h, cx + w, cy + h];
      const cover = full.reduce((k, q) => k + Math.max(0, Math.min(b[2], q[2]) - Math.max(b[0], q[0])) * Math.max(0, Math.min(b[3], q[3]) - Math.max(b[1], q[1])), 0) + i * w * h * .06;
      if (!best || cover < best.cover) best = { cover, b, x: cx, y: cy + fs * .36 };
    });
    full.push(best.b); return text(best.x, best.y, t);
  };
  const tell = shots[sel] && spot(X(shots[sel].cam.x), Y(shots[sel].cam.y), `${shots[sel].cam.lens}mm · 高 ${cpF(shots[sel].cam.z)}m`, F * .86, [[0, R * 2.05], [0, -R * 2.05], [R * 5, 0], [-R * 5, 0]]);
  const names = [...scene.items].sort((a, b) => a.w * a.d - b.w * b.d).map(o => {
    const c = Math.abs(Math.cos(o.rot * CP_RAD)), k = Math.abs(Math.sin(o.rot * CP_RAD)), d = o.shape === 'round' ? o.w : o.d, hw = (o.w * c + d * k) * 50, hd = (o.w * k + d * c) * 50, fs = F * .82, side = hw + wide(o.name, fs) + 5;
    return spot(X(o.x), Y(o.y), o.name, fs, [[0, 0], [0, hd * .55], [0, -hd * .55], [0, hd + fs * .8], [0, -hd - fs * .8], [side, 0], [-side, 0]]);
  });
  // 家具名压在机位的淡色上面、选中的机位下面
  s.push(`<g font-size="${n(F * .82)}" fill="#3a362f" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="${n(F * .22)}" stroke-linejoin="round">${names.join('')}</g>`);
  if (shots[sel]) {
    const q = shots[sel], v = cpView(scene, q), hue = CP_ON;
    s.push(cone(v.pos, v.target, v.lens, v.ratio, hue, .26, ' class="cpp-on"'), `<g class="cpp-who" data-who="1">${person(q.model, hue, true)}<circle cx="${n(X(q.model.x))}" cy="${n(Y(q.model.y))}" r="${n(R * 1.6)}" fill="transparent"/></g>`, badge(q.cam.x, q.cam.y, tags[sel], hue, true, `class="cpp-cam on" data-cam="${sel}"`),
      `<g font-size="${n(F * .86)}" font-weight="600" fill="${hue}" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="${n(F * .26)}">${tell}</g>`);
  }
  // 尺寸
  s.push(`<path d="M0 ${-38}H${n(W)}M0 ${-46}V${-30}M${n(W)} ${-46}V${-30}M${-38} 0V${n(D)}M${-46} 0H${-30}M${-46} ${n(D)}H${-30}" stroke="#98a1a4" stroke-width="2"/>`,
    `<g font-size="${n(F * .84)}" fill="#5f676b" text-anchor="middle" paint-order="stroke" stroke="#e6ebec" stroke-width="${n(F * .5)}">${text(W / 2, -38 + F * .3, `${cpF(x1 - x0)} m`)}<g transform="translate(${n(-38 + F * .3)} ${n(D / 2)}) rotate(-90)">${text(0, 0, `${cpF(y1 - y0)} m`)}</g></g>`,
    text(W / 2, D + 26 + F * .5, out ? '主图相机这一侧' : '主图相机身后的墙', `font-size="${n(F * .78)}" fill="#7a8387" text-anchor="middle"`));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-CP_PLAN} ${-CP_PLAN} ${n(VW)} ${n(VH)}" width="${n(VW)}" height="${n(VH)}" font-family="'PingFang SC','Microsoft YaHei',sans-serif" role="img" aria-label="俯视平面图"><defs><clipPath id="cpRoom"><rect width="${n(W)}" height="${n(D)}"/></clipPath><linearGradient id="cpSun" gradientUnits="userSpaceOnUse" x1="${n(X(lx * 3))}" y1="${n(Y(ly * 3))}" x2="${n(X(0))}" y2="${n(Y(0))}"><stop offset="0" stop-color="#ffd34d" stop-opacity=".5"/><stop offset="1" stop-color="#ffd34d" stop-opacity="0"/></linearGradient></defs><rect x="${-CP_PLAN}" y="${-CP_PLAN}" width="${n(VW)}" height="${n(VH)}" fill="#e6ebec"/>${s.join('')}</svg>`;
}
// 手动挪过机位以后要不要提醒：相机撞进家具，或者画面正中被东西挡住
function cpBlocked(scene, shot) {
  const { cam } = shot, pos = [cam.x, cam.y, cam.z], T = cpAimPoint(scene, shot), into = scene.items.find(o => cpInItem(o, ...pos, 0));
  if (into) return `相机撞进「${into.name}」里了，挪开一点`;
  const { hit, cast } = cpTracer(scene), d = T.map((n, i) => n - pos[i]), l = Math.hypot(...d) || 1e-6;
  cast(...pos, ...d.map(n => n / l));
  const o = hit.what && scene.items.find(o => o.name === hit.what.name);
  return o && hit.t < l - .12 && o.name !== shot.item && !cpHold(o, shot.model) ? `「${o.name}」挡在正中间` : '';
}

// ---------- 局部精修 ----------
// 框出来的一块（0～1）→ 送去重画的范围（像素）：四周多带一圈当参照，凑成接口支持的比例，不超出原图
function cpFixArea(box, W, H, ratios) {
  const bw = Math.max(box.w * W * 1.5, 160), bh = Math.max(box.h * H * 1.5, 160);
  let best = null;
  for (const ratio of ratios) {
    const [a, b] = ratio.split(':').map(Number), r = a / b, w = Math.max(bw, bh * r), k = Math.min(1, W / w, H / (w / r)), area = w * k * (w / r) * k;
    const fits = w * k >= box.w * W * 1.04 && w / r * k >= box.h * H * 1.04;            // 被原图边界压小以后，还得装得下框
    if (!best || (fits && !best.fits) || (fits === best.fits && (fits ? area < best.area : area > best.area))) best = { ratio, w: w * k, h: w / r * k, area, fits };
  }
  const w = Math.round(best.w), h = Math.round(best.h), x = Math.round(cpClamp((box.x + box.w / 2) * W - w / 2, 0, W - w)), y = Math.round(cpClamp((box.y + box.h / 2) * H - h / 2, 0, H - h));
  return { x, y, w, h, ratio: best.ratio };
}
// 把重画的一块贴回去：框里全用新的，往外渐渐过渡到旧的，最外一圈的像素一个不动。先按过渡带里新旧两边的平均色差校一次色
function cpMerge(old, now, w, h, area, box, W, H) {
  const l = Math.max(0, box.x * W - area.x), t = Math.max(0, box.y * H - area.y), r = Math.min(w, (box.x + box.w) * W - area.x), b = Math.min(h, (box.y + box.h) * H - area.y);
  const side = (gap, room) => gap <= 0 ? 0 : room < 2 ? 0 : gap / room;                // 框贴着画面边的那一侧不用过渡
  const far = (x, y) => Math.min(1, Math.max(side(l - x, l), side(x + 1 - r, w - r), side(t - y, t), side(y + 1 - b, h - b))), d = new Float32Array(w * h), sum = [0, 0, 0]; let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x, q = d[k] = far(x, y); if (q > .35 && q < .95) { for (let c = 0; c < 3; c++) sum[c] += old[k * 4 + c] - now[k * 4 + c]; n++; } }
  const shift = sum.map(v => n ? cpClamp(v / n, -18, 18) : 0), out = new Uint8ClampedArray(old);
  for (let k = 0; k < w * h; k++) {
    const q = cpClamp(d[k] / .9, 0, 1), a = 1 - q * q * (3 - 2 * q);
    if (a > 0) for (let c = 0; c < 3; c++) out[k * 4 + c] = old[k * 4 + c] * (1 - a) + (now[k * 4 + c] + shift[c]) * a;
  }
  return out;
}
// 分镜表：打包时附一份文字
const cpSheet = (scene, shots, concept = '') => [`${scene.title}${concept ? '｜' + concept : ''}`, `光：${scene.light.name}`, '', ...shots.flatMap((s, i) => {
  const f = cpFacts(scene, s);
  return [`${String(i + 1).padStart(2, '0')}　${s.name}`, `机位　${s.item ? `对准${s.item}` : cpSizeName(f.size, s.aim)}，${s.cam.lens}mm，高 ${cpF(s.cam.z)} 米，离人 ${cpF(f.dist)} 米，拍${f.angle}，${f.light.split('，')[0]}`, `动作　${s.action}`, ...(s.mood ? [`情绪　${s.mood}`] : []), ...(s.idea ? [`用意　${s.idea}`] : []), ''];
})].join('\r\n');

export { CP_RAD, cpClamp, cpDir, cpAz, cpTurn, cpNum, cpText, cpHex, cpRGB, CP_WALL, CP_SIZE, CP_AIM, CP_LENS, cpFit, cpScene, cpFov, cpGap, cpInItem, cpSitZ, cpUnder, cpFaces, cpStand, cpMid, cpAt, cpAimPoint, cpView, cpLensNear, cpHold, cpPlace, cpAimFor, cpSizeName, cpToGlass, CP_KIND, CP_LEGS, CP_HANDS, cpAct, cpShots, cpSideName, cpEye, cpFacts, cpOnScreen, cpInFrame, cpUses, cpTiltText, cpNearText, cpAimNow, cpBody, cpParts, cpGlass, cpTracer, cpAxes, cpBackdrop, cpWhite, cpLoose, cpMirror, cpSee, CP_ALIGN, cpAlign, CP_SPLIT, cpSplit, cpCenter, cpF, cpWalls, cpSurveyPrompt, cpWhere, cpPanoPrompt, cpBlank, cpWords, cpShotForm, cpStudioPrompt, cpShotsPrompt, cpFaceCrop, CP_PART, cpPartCrop, cpTenths, cpShotPrompt, cpSeeText, cpFixPrompt, CP_ON, cpEsc, CP_PLAN, cpPlan, cpBlocked, cpFixArea, cpMerge, cpSheet };
