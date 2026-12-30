// 摄影棚里「成套」的部分，从上一版「套图裂变」搬过来接在甲方白棚上：生成主图场景、让 AI 排镜头、一次拍一套、重拍和局部重画、存取、打包。
// 换算和提示词在 core.js，姿势在 body.js，三维画面在 room.js；取景、摆姿、单张拍摄还是甲方的 app.js。发请求、存文件都走 host。
// 花钱的请求都只由一次点击发起；失败只提示，不自动重试，也不换模型。
import { host } from './host.js';
import { action, initial } from './rig.js';
import { ratioName, ratios } from './prompt.js';
import { build, draw, look, mask, centre, prop } from './room.js';
import { dress, bones } from './body.js';
import { cpScene, cpBlank, cpWhite, cpCenter, cpAlign, CP_ALIGN, cpSplit, cpShots, cpStand, cpFaces, cpPlace, cpFacts, cpOnScreen, cpInFrame, cpTiltText, cpNearText, cpAimPoint, cpAimNow, cpEye, cpLoose, cpBlocked, cpFaceCrop, cpPartCrop, cpFixArea, cpMerge, cpSheet, cpPlan, cpSizeName,
  cpTurn, cpAz, cpDir, cpClamp, cpText, cpFov, cpSurveyPrompt, cpPanoPrompt, cpStudioPrompt, cpShotsPrompt, cpShotPrompt, cpFixPrompt } from './core.js';

const $ = id => document.getElementById(id), rad = Math.PI / 180, clone = structuredClone, BLANK = cpBlank(), LIVE = 3;
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));
// 甲方那套取景参数里，哪些属于人、哪些属于相机
export const POSE = ['pose', 'rig', 'turn', 'kind', 'lift', 'scale', 'seat', 'lean', 'on', 'x', 'y', 'px', 'pz'];
const LENS = ['mm', 'dist', 'high', 'aim', 'angle', 'shift', 'ratio', 'px', 'pz'];
const fresh = () => ({ v: 1, place: 'white', name: '', W: 0, H: 0, opt: { count: 6, theme: '', hint: '' }, survey: null, fit: 1, white: { concept: '', cells: [] }, room: { concept: '', cells: [] }, seq: 0 });
// D 要存进浏览器；X 只在内存里：核对过的房间、参考图、照片、正在跑的请求、各处停在哪
const empty = () => ({ scene: null, white: null, pano: null, hero: null, parts: {}, photos: {}, urls: {}, thumbs: {}, jobs: {}, queue: [], cur: null, box: null, was: {}, sel: {}, demo: false, note: '', form: false });
let app = null, D = fresh();
const X = { ...empty(), ver: 0, live: 0, halt: 0, busy: '', at: '', stage: '', t0: 0, tick: 0, html: '' };

const cells = () => D[D.place].cells;
const byId = id => [...D.white.cells, ...D.room.cells].find(c => c.id === id);
const whereOf = c => D.room.cells.includes(c) ? 'room' : 'white';
const no = c => String(D[whereOf(c)].cells.indexOf(c) + 1).padStart(2, '0');
const busy = c => !!X.jobs[c.id] && X.jobs[c.id].state !== 'fail';
const sceneOf = s => s.where === 'room' && X.scene ? X.scene : BLANK;
// 换了别的模型就不知道价钱，host.quote 返回 null
const cost = (kind, n = 1) => { const p = host?.quote?.($('size').value, D.place === 'room'), y = p && p[kind] * n; return p ? `约 ${y < 10 ? y.toFixed(1) : Math.round(y)} 元` : '按你的接口计费'; };
function url(key, blob) { const u = X.urls[key]; if (u && u.blob === blob) return u.url; if (u) URL.revokeObjectURL(u.url); return (X.urls[key] = { blob, url: URL.createObjectURL(blob) }).url; }
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- 图片 ----------
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
async function picture(src) { const own = typeof src !== 'string', i = new Image(); i.src = own ? URL.createObjectURL(src) : src; try { await i.decode(); return i; } finally { if (own) URL.revokeObjectURL(i.src); } }
function shrink(img, w, h, q = .9, cut = null) {
  const c = canvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  if (cut) x.drawImage(img, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height); else x.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
const pixels = (img, w, h) => { const x = canvas(w, h).getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h); return x.getImageData(0, 0, w, h); };
const toBlob = (c, type = 'image/png', q) => new Promise(r => c.toBlob(r, type, q));
const blobOf = data => { const [h, b] = data.split(','), s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type: h.slice(5, h.indexOf(';')) }); };
const part = async (key, make) => X.parts[key] ??= await make();
const heroPart = () => part('hero', () => { const k = Math.min(1, 2048 / Math.max(D.W, D.H)); return shrink(X.hero, D.W * k, D.H * k); });
const panoPart = () => part('pano', async () => { const i = await picture(X.pano), k = Math.min(1, 2048 / i.naturalWidth); return shrink(i, i.naturalWidth * k, i.naturalHeight * k, .88); });
const crop = b => shrink(X.hero, 1024, 1024 * b.h / b.w, .92, b);      // 主图里裁一块，放到 1024 再送
const label = imgs => imgs.flatMap((p, i) => [`图${i + 1}：`, p]);

// ---------- 存取 ----------
// 主图、场景、每张成片各存一份，其余的进度很小，每次整份重写。单张样片不存，和甲方原来一样
const kept = () => !!(D.survey || D.white.cells.length || D.room.cells.length);
async function save(files = {}) {
  if (X.demo || !host?.store) return;
  if (kept() && X.hero && !D.stored) { D.stored = true; files.hero = blobOf(app.source()); }
  try { await host.store.put({ ...Object.fromEntries(Object.entries(files).map(([k, b]) => ['studio-' + k, b])), studio: kept() ? D : null }); }
  catch (e) { console.warn('这一套没存下', e); app.notify('浏览器存不下了。现在能接着用，刷新网页会丢，请先下载成片'); }
}
let later = 0;
const saveSoon = () => { clearTimeout(later); later = setTimeout(save, 700); };
async function restore() {
  if (!host?.store) return;
  try {
    const doc = await host.store.get('studio'); if (!doc || doc.v !== 1) return;
    const hero = await host.store.get('studio-hero'); if (!hero) return;
    const scene = doc.survey ? cpScene(doc.survey) : null, pano = scene && await host.store.get('studio-pano'), photos = {};
    for (const c of [...doc.white.cells, ...doc.room.cells]) { const b = await host.store.get('studio-' + c.id); if (b) photos[c.id] = b; }
    if (!await app.show(hero, doc.name, true)) return;
    X.hero = await picture(app.source()); X.scene = scene; X.photos = photos;
    if (scene) await furnish(pano);
    const { place } = doc; D = { ...fresh(), ...doc, place: 'white' }; if (place === 'room') go('room');
  } catch (e) { console.warn('上次那套没读出来', e); X.scene = null; D = fresh(); app.notify('上次那套没能读出来。拍好的成片都在「我的作品」里'); }
}

// ---------- 主图 ----------
// 换主图、移除主图之前先问一句：场景和镜头都是照着它来的
async function swap() {
  if (X.busy || X.live) { app.notify('还在跑，等它结束，或者先点「停止」'); return false; }
  if (X.demo) await leave();
  if (!kept()) return true;
  const n = Object.keys(X.photos).length;
  return ask(`这一套${X.scene ? `和场景「${X.scene.title}」` : ''}是照着原来的主图做的，换掉主图就要清空重来。${n ? `拍好的 ${n} 张仍在「我的作品」里。` : ''}`, '换掉');
}
async function setHero(data, name) {
  const had = kept(); reset(); D.name = name || '';
  if (data) { X.hero = await picture(data); D.W = X.hero.naturalWidth; D.H = X.hero.naturalHeight; }
  if (had && host?.store) await host.store.wipe();
  paint();
}
function reset() {
  const { opt, place } = D; clearTimeout(later);
  Object.values(X.urls).forEach(u => URL.revokeObjectURL(u.url)); Object.assign(X, empty());
  D = { ...fresh(), place, opt: { ...opt, theme: '', hint: '' } }; build(null);
  if (app.s.where === 'room') app.load(app.start(), { style: 0, index: 0 });
}
let answer = null;
function ask(text, yes) { $('askText').textContent = text; $('askYes').textContent = yes; $('ask').showModal(); return new Promise(r => { answer = r; }); }

// ---------- 请求 ----------
function ready() {
  if (!host) { app.notify('请从 AI 试衣工作台里打开'); return false; }
  if (X.demo) { app.notify('这是示例，换成自己的主图就能拍'); return false; }
  if (!X.hero) { app.notify('先上传主图'); $('file').click(); return false; }
  if (!host.status().key) { app.notify('先填好 API Key'); host.settings(); return false; }
  return true;
}
// 停止只能掐断已经发出去的。还在准备参考图的，发送前再查一次，点过停止就不许发
const gate = () => { const n = X.halt; return () => { if (n !== X.halt) throw Object.assign(new Error('已停止'), { cancel: true }); }; };
async function run(kind, fn) {
  if (X.busy) return app.notify('上一步还没跑完，等它结束，或者先点「停止」');
  X.busy = kind; X.at = D.place; X.note = ''; tick();
  try { await fn(gate()); }
  catch (e) { console.warn(e); X.note = e.cancel ? '' : e.message; app.notify(e.cancel ? '已停止。已经发出去的请求，接口可能照常计费' : e.message); }
  finally { X.busy = X.stage = ''; paint(); }
}
function stage(name) { X.stage = name; X.t0 = Date.now(); paint(); }
function stop() { X.halt++; X.queue.splice(0).forEach(q => { delete X.jobs[q.id]; }); host.stop(); paint(); }
const clock = () => document.querySelectorAll('[data-t0]').forEach(e => { e.textContent = Math.max(0, Math.round((Date.now() - e.dataset.t0) / 1000)); });
function tick() { clearInterval(X.tick); X.tick = setInterval(() => { if (!X.busy && !X.live) return clearInterval(X.tick); clock(); }, 1000); }

// ---------- 主图场景 ----------
function whitePano() {
  return X.white ??= (() => {
    const w = 1536, h = 658, center = cpCenter(X.scene), data = cpWhite(X.scene, center, w, h), c = canvas(w, h);
    c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return { data, w, h, center, canvas: c };
  })();
}
// 把全景贴到房间上。实景还没画好，就先贴白模
async function furnish(pano) {
  X.pano = pano || null; delete X.parts.pano; X.ver++;
  const w = 2048, h = 878, tex = pano ? { data: pixels(await picture(pano), w, h).data, w, h, center: cpCenter(X.scene) } : whitePano();
  build(X.scene, tex); return tex;
}
// 照主图和描述推算整个房间，再画成没有人的实景。redo：连房间也重新推算，新的成了才换掉旧的
function makeRoom(redo = false) {
  if (!ready()) return;
  return run('room', async ok => {
    const { hint } = D.opt;
    if (!X.scene || redo) {
      stage('survey');
      const img = await heroPart(); ok();
      const raw = await host.ask({ parts: [...label([img]), cpSurveyPrompt(hint)], what: '推算场景' }), scene = cpScene(raw), old = Object.fromEntries(D.room.cells.map(c => [c.id, null]));
      D.room.cells.forEach(c => { if (X.cur === c) X.cur = null; delete X.photos[c.id]; delete X.jobs[c.id]; delete X.thumbs[c.id]; });
      D.survey = raw; D.room = { concept: '', cells: [] }; X.scene = scene; X.white = X.was.room = X.sel.room = null;
      await furnish(null); if (D.place === 'room') app.load(heroState(), {});          // 白模先给人看，实景在后台画
      await save({ ...old, pano: null });
    }
    stage('pano'); await wait(60);
    const white = whitePano(), parts = label([white.canvas.toDataURL('image/png'), await heroPart()]); ok();
    const blob = await host.paint({ parts: [...parts, cpPanoPrompt(X.scene, white.center, hint)], ratio: '21:9', size: '2K', what: '画场景' });
    D.fit = cpAlign(white, await furnish(blob)); app.redraw(); await save({ pano: blob });
    X.busy = X.stage = ''; paint();
    if (D.place !== 'room') app.notify('场景画好了，点「主图场景」去看');
    else if (!document.querySelector('dialog[open]')) showRoom();
  });
}
// 主图里的机位：按脸在主图里的位置倒推相机往哪看
function heroState() {
  const { hero, subject: p, light } = X.scene, far = q => Math.abs(Math.log(ratios[q] / (D.W / D.H || .75))), ratio = Object.keys(ratios).reduce((a, b) => far(b) < far(a) ? b : a);
  const pose = /地上|席地|盘腿/.test(p.pose) ? 'floor' : /坐/.test(p.pose) ? 'sit' : /蹲|跪/.test(p.pose) ? 'crouch' : /靠|倚/.test(p.pose) ? 'lean' : /走|迈/.test(p.pose) ? 'walk' : 'stand', rest = pose === 'sit' || pose === 'floor' ? 'thigh' : 'down';
  const [hx, hy] = cpDir(hero.side).map(v => v * hero.dist), m = dress(X.scene, cpStand(X.scene, { x: 0, y: 0, turn: (p.turn + 360) % 360, pose, legs: '', left: rest, right: rest, look: 'camera' }), { x: hx, y: hy, z: hero.height });
  const c = p.face, lift = Math.atan2(m.bones.H[2] - hero.height, hero.dist) - Math.atan((c ? 1 - 2 * (c.y + c.h / 2) : .62) * cpFov(hero.lens, ratio).ty);
  return { ...wear(m), px: 0, pz: 0, where: 'room', mm: Math.round(cpClamp(hero.lens, 18, 135)), dist: hero.dist, high: hero.height, aim: cpClamp(hero.height + hero.dist * Math.tan(lift), .05, 2.4), angle: Math.round(hero.side), shift: c ? Math.round(cpClamp((c.x + c.w / 2) * 2 - 1, -.8, .8) * 50) : 0, ratio: ratios[ratio], light: cpTurn(light.az) };
}

// ---------- 两套说法互换 ----------
// core.js 用房间坐标说相机在哪、人在哪；甲方的界面说绕着人转多少度、离多远。这里来回换
const wear = m => ({ pose: 0, rig: m.rig, turn: cpTurn(m.turn), kind: m.pose, lift: m.lift, scale: m.scale, seat: m.seat || 0, lean: m.lean || '', on: m.on || '', x: m.x, y: m.y });
function toState(scene, shot, where) {
  const { cam, model: m } = shot, T = cpAimPoint(scene, shot), dx = cam.x - T[0], dy = cam.y - T[1], ox = T[0] - m.x, oy = T[1] - m.y, c = Math.cos(m.turn * rad), s = Math.sin(m.turn * rad), angle = +cpTurn(cpAz(dx, dy)).toFixed(1);
  return { ...wear(m), px: ox * c + oy * s, pz: ox * s - oy * c, where, mm: cam.lens, dist: Math.max(.3, Math.hypot(dx, dy)), high: cam.z, aim: T[2], angle, shift: Math.round((shot.place || 0) * 50), ratio: ratios[shot.ratio], light: where === 'room' ? cpTurn(scene.light.az) : cpTurn(angle - 51) };
}
function toShot(s, c = {}) {
  const scene = sceneOf(s), [cx, cz] = centre(s), ox = (s.x || 0) + cx, oy = (s.y || 0) - cz, [ux, uy] = cpDir(s.angle), cam = { x: ox + ux * s.dist, y: oy + uy * s.dist, z: s.high, lens: s.mm }, ratio = ratioName(s);
  const shot = { name: c.name || '', idea: c.idea || '', action: c.action || '', mood: c.mood || '', touch: c.touch || '', show: c.show || '', frame: c.frame || '', item: scene.items.some(o => o.name === c.item) ? c.item : '', ratio, cam, prop: prop(s),
    view: { pos: [cam.x, cam.y, cam.z], target: [ox, oy, s.aim], lens: s.mm, ratio, shift: s.shift }, model: { x: s.x || 0, y: s.y || 0, turn: (s.turn + 360) % 360, pose: s.kind || 'stand', seat: s.seat, lean: s.lean, on: s.on, bones: bones(s.rig || initial(s.pose), s.lift, s.scale) } };
  // AI 说好对准哪里的，机位没被改走就听它的；改过的从取景里倒推
  const still = () => { const q = { ...shot, aim: c.aim }, v = cpEye(shot.view).onto(cpAimPoint(scene, q)); return /far|full/.test(cpFacts(scene, q).size) === (c.aim === 'body') && v && Math.abs(v[1]) < .3; };
  return { ...shot, aim: c.aim && still() ? c.aim : cpAimNow(scene, shot) };
}
// 相机不能穿墙：退到墙边还嫌近，就换广一点的镜头保住景别。wish 是人想要的距离和镜头，转到宽敞的地方就还原
let wish = null;
function bound(s) {
  if (s.where !== 'room' || !X.scene) { wish = null; return; }
  if (!wish || s.dist !== wish.d || s.mm !== wish.m) wish = { dist: s.dist, mm: s.mm };
  const { x0, x1, y0, y1, h } = X.scene.room, [cx, cz] = centre(s), ox = s.x + cx, oy = s.y - cz, [ux, uy] = cpDir(s.angle), pad = .12, way = (u, lo, hi) => u > .001 ? hi / u : u < -.001 ? lo / u : 99;
  s.high = cpClamp(s.high, .08, h - .1);
  s.dist = Math.max(.3, Math.min(wish.dist, way(ux, x0 + pad - ox, x1 - pad - ox), way(uy, y0 + pad - oy, y1 - pad - oy)));
  s.mm = s.dist < wish.dist - .01 ? Math.max(18, Math.round(wish.mm * s.dist / wish.dist)) : wish.mm;
  wish.d = s.dist; wish.m = s.mm;
}

// ---------- 白棚和场景之间换 ----------
function go(place) {
  if (place === D.place) return;
  flush(); if (app.s.where === D.place) X.was[D.place] = { s: clone(app.s), style: app.style, index: app.index };
  X.sel[D.place] = X.cur?.id; X.cur = null; X.form = false; X.note = ''; D.place = place; saveSoon();
  const c = byId(X.sel[place]), was = X.was[place]; if (c) return select(c.id);
  if (place === 'room' && !X.scene) app.load(app.s, null); else if (was) app.load(was.s, was); else if (place === 'room') app.load(heroState(), {}); else app.load(app.start(), { style: 0, index: 0 });
}
// 机位预设在房间里要找得到地方架相机：角度按人的朝向算，地方不够就挪一挪、换镜头
const PRESET = [['full', 'body', 0, 1.05, 70], ['full', 'body', -25, .33, 30], ['mid', 'waist', 16, 1.28, 65], ['half', 'chest', 12, 1.5, 85], ['close', 'face', -8, 1.62, 105], ['full', 'body', 90, 1.1, 70], ['mid', 'chest', 20, 2.4, 40], ['far', 'body', 17, 1.1, 35, .46, '3:2'], ['full', 'body', 180, 1.1, 70]];
function preset(j) {
  const s = app.s, scene = X.scene, [size, aim, az, height, lens, place = 0, ratio = s.ratio > 1 ? '3:4' : ratioName(s)] = PRESET[j], now = toShot(s), k = now.model.bones.T[2] / scene.subject.height;
  const find = model => {
    const want = { size, az: (model.turn + az + 360) % 360, height: cpClamp(j === 6 ? height : height * (/chest|face/.test(aim) ? k : .5 + k / 2), .15, scene.room.h - .15), lens }, shot = { ...now, model, view: null, aim, item: '', place, ratio, want };
    return toState(scene, { ...shot, ...cpPlace(scene, shot, want), model }, 'room');
  };
  let got = find(now.model);
  // 想拍的那一面架不下相机，比如身后就是墙：站着的人转个身。坐着靠着的转不了，只提醒
  if (Math.abs(cpTurn(got.angle - now.model.turn - az)) > 35) { if (/sit|lean/.test(now.model.pose)) app.notify('这一面没有地方架相机，先给你最接近的角度'); else got = find({ ...now.model, turn: (got.angle - az + 720) % 360 }); }
  return { ...s, ...pick(got, LENS), turn: got.turn };
}
// 给一个姿势找地方：坐着的去最近的座位，靠着的贴住最近的墙或家具。背对着靠不上的，先转过来
function stand(scene, m) {
  const f = scene !== BLANK && m.pose === 'lean' && cpFaces(scene, m.x, m.y)[0];
  return cpStand(scene, f && Math.abs(cpTurn(m.turn - f.az)) > 130 ? { ...m, turn: f.az } : m, 99);
}
const here = turn => ({ x: app.s.x || 0, y: app.s.y || 0, turn: (turn + 720) % 360 });
const need = (scene, at) => { if (scene !== BLANK && at.pose === 'sit' && !at.on) app.notify('这里没有能坐的东西，先放一只方凳'); };
// 点了上面一排的动作。m 是坐靠蹲那几种的说法；站着的几种没有 m，直接用甲方摆好的关节
function settle(o, m) {
  const s = app.s, scene = sceneOf(s), at = stand(scene, { ...here(o.turn + (scene === BLANK ? 0 : s.angle)), ...(m || { pose: o.kind }) });
  if (m) { need(scene, at); return { ...wear(dress(scene, at, null, s.angle)), px: 0, pz: 0 }; }
  return { ...clone(o), lift: 0, scale: scene.subject.height / 1.8, seat: 0, lean: '', on: '', x: at.x, y: at.y, turn: cpTurn(at.turn), px: 0, pz: 0 };
}
// 从姿势库里取一个。收藏时的座位和现在的不一样高，骨盆跟着调
function adopt(e) {
  const s = app.s, scene = sceneOf(s), k = scene.subject.height / 1.8, at = stand(scene, { ...here(scene === BLANK ? e.turn : s.turn), pose: e.kind || 'stand' }), rig = e.rig && clone(e.rig); need(scene, at);
  if (rig && at.pose === 'sit') rig.hip.y += ((at.seat || .45) / k - (e.seat || .45) / (e.scale || 1)) * 100;
  return { ...wear({ ...at, rig, lift: (e.lift || 0) / (e.scale || 1) * k, scale: k }), pose: e.pose, px: 0, pz: 0 };
}
// 「重置」回到哪：选中的镜头回到最初排好的样子，场景里回到主图机位
const first = () => X.cur ? X.cur.first.s : app.s.where === 'room' ? heroState() : app.start();

// ---------- 让 AI 排一套 ----------
function direct() {
  if (!ready()) return;
  const { place, opt: { count, theme } } = D, room = place === 'room', ratio = ratioName(app.s);
  if (room && !X.pano) return app.notify('先生成完整场景');
  return run('shots', async ok => {
    stage('shots');
    const scene = room ? X.scene : BLANK, imgs = [await heroPart()]; if (room) imgs.push(await panoPart()); ok();
    const raw = await host.ask({ parts: [...label(imgs), room ? cpShotsPrompt(scene, { count, ratio, theme }) : cpStudioPrompt({ count, ratio, theme })], what: '排镜头' }), plan = cpShots(raw, scene, { count, ratio, dress });
    // 重新排只换掉没拍的，拍好的留着
    const set = D[place], old = set.cells.filter(c => X.photos[c.id] || busy(c)); set.concept = plan.concept;
    set.cells = [...old, ...plan.shots.map(q => newCell(pick(q, ['name', 'idea', 'action', 'mood', 'touch', 'show', 'frame', 'aim', 'item', 'note']), toState(scene, q, place)))];
    X.busy = X.stage = ''; X.form = false; if (D.place === place) select(set.cells[old.length].id); else app.notify('镜头排好了，切回去看');
    await save();
  });
}
const FIRST = ['s', 'name', 'action', 'mood', 'aim', 'item'];                     // 记住 AI 原来排的样子，改乱了能退回去
const newCell = (o, s) => { const c = { id: 'c' + ++D.seq, name: '', idea: '', action: '', mood: '', touch: '', show: '', frame: '', aim: '', item: '', note: '', ...o, s }; c.first = clone(pick(c, FIRST)); return c; };

// ---------- 选中一个镜头 ----------
function select(id) {
  const c = byId(id); if (!c) return;
  if (X.cur !== c) flush();
  X.cur = c; X.box = null; $('againText').value = $('want').value = ''; $('cmp').setAttribute('aria-pressed', false);
  app.load(clone(c.s), {}); if (X.photos[id]) open(c); saveSoon();
}
// 取景改过就记回这个镜头。姿势大改以后，AI 写的动作对不上了，换成照假人念出来的；人自己写的不动
const far = (a, b) => Math.max(...['lW', 'rW', 'lF', 'rF', 'hip'].map(k => Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y, a[k].z - b[k].z)), Math.abs(a.head.y - b.head.y) / 2, Math.abs(a.chest.x - b.chest.x) / 1.5);
function flush() {
  const c = X.cur; if (!c || app.reviewing() || JSON.stringify(c.s) === JSON.stringify(app.s)) return;
  c.s = clone(app.s); const was = c.first;
  if (!c.own && was.action && c.s.rig && was.s.rig) {
    const moved = was.s.kind !== c.s.kind || far(c.s.rig, was.s.rig) > 14; c.action = moved ? say(c.s, look(c.s).v) : was.action; c.mood = moved ? '' : was.mood;
  }
  thumb(c); paintNow(); app.redraw(); saveSoon();
}
const SAY = { sit: s => `坐在${s.on || '白色方凳'}上`, lean: s => (s.lean === 'back' ? '背靠着' : '侧身靠着') + (s.on || '白色高台'), crouch: () => '蹲着', floor: () => '坐在地上' };
const say = (s, v) => { const t = action(s.rig ? s : { ...s, rig: initial(s.pose) }, v), k = SAY[s.kind], rest = t.replace(/重心下沉，髋部降低[，。]?/, ''); return !k ? t : k(s) + (rest ? '，' + rest : '。'); };

// ---------- 一张照片要发的东西 ----------
// 甲方那几个站姿的提示词原样用。要补的：坐着靠着时现场多一只方凳或台子；AI 排的、自己摆的姿势换掉照关节念的那句，画面外的手脚不提，左右按画面说；
// 成套拍的再说清楚俯拍、低机位、特写看上去什么样，脸不入画时交代手也是同一个人的，不然会换成别人的手
function words(d, s, c) {
  const auto = action(s.rig ? s : { ...s, rig: initial(s.pose) }, d.v), what = prop(s), shot = toShot(s, c || {}), own = t => cpOnScreen(BLANK, shot, cpInFrame(BLANK, shot, t)), end = t => t.replace(/。$/, '') + '。';
  const mood = c?.mood && d.v.头部 ? own(c.mood) : '', touch = c?.touch && !/全身|远景/.test(d.shot) ? own(c.touch) : '', act = c?.action ? end(own(c.action) || '姿势照图二') + (mood && `神情：${end(mood)}`) : cpOnScreen(BLANK, shot, say(s, d.v));
  const high = c && d.v.人 && cpTiltText(BLANK, shot), near = c && d.v.人 && cpNearText(shot, cpFacts(BLANK, shot));
  return d.prompts.map(t => {
    if (d.v.人) t = s.rig ? t.replace(auto, () => act) : c?.action ? t + '\n\n动作：' + act : t;
    if (what) t = t.replace('背景干净，无道具、文字或相框', `背景干净，除了人${s.kind === 'sit' ? '坐着的那只' : '靠着的那个'}${what}，没有别的道具、文字或相框`);
    if (high) t += `\n\n角度照图二，不要拍回平视。${high}。`;
    if (near) t += `\n\n景别照图二。${near}。`;
    if (c && d.v.人 && !d.v.头部) t += '\n\n脸不入画，露出来的手和皮肤仍是图一这个人的，粗细、肤色、年纪都一样。';
    return touch ? t + `\n\n这张要看清：${end(touch)}` : t;
  });
}
// 取景说明和提示词，格式和甲方的 describe 一样
function explain(s, c) {
  const d = look(s); if (s.where !== 'room' || !X.scene) return { ...d, prompts: words(d, s, c) };
  const shot = toShot(s, { ...c, action: c?.action || say(s, d.v) }), t = cpShotPrompt(X.scene, shot, refsOf(shot)), n = d.prompts[0].length;
  return { ...d, prompts: d.prompts.map(p => t + p.slice(n)) };
}
const refsOf = shot => ['view', ...(cpLoose(X.scene, shot) ? ['mask'] : []), 'hero', ...(X.scene.subject.face ? ['face'] : []), ...(cpPartCrop(X.scene, shot, D.W, D.H) ? ['part'] : []), 'pano'];
// 拍一张要发出去的全部内容。source 是主图，note 是重拍时写的修改意见
async function order(s, c, { name, note = '', source = app.source() }) {
  const room = s.where === 'room', head = { ratio: ratioName(s), size: $('size').value, name, tag: room ? '场景' : '白棚' }, extra = note ? `\n\n【这次重点改】上一张不满意的地方：${note}。这次一定改好，其余照上面的要求。` : '';
  if (!room) {
    const text = explain(s, c).prompts[0], guide = draw(s, Math.round(1600 / Math.max(1, s.ratio))).toDataURL('image/png'); app.redraw();
    // 两张图的说明和最后那句要求都是甲方的原话
    return { ...head, parts: ['图一：主视觉真人底图，仅以此图确定人物身份和服装细节。', source, '图二：白模构图，严格遵循此图姿势、透视、留白及取景范围。', guide, text + extra + '\n只输出一张满版真实时装摄影照片，不要拼图、三维白模、参考图边框、标题或水印。'] };
  }
  const scene = X.scene, shot = toShot(s, { ...c, action: c?.action || say(s, look(s).v) }), refs = refsOf(shot), h = Math.round(1024 / Math.max(1, s.ratio)), make = {
    view: () => draw(s, h).toDataURL('image/jpeg', .93), mask: () => mask(s, h).toDataURL('image/png'), hero: heroPart, pano: panoPart,
    face: () => part('face', () => crop(cpFaceCrop(scene.subject.face, D.W, D.H))), part: () => part('part-' + shot.aim, () => crop(cpPartCrop(scene, shot, D.W, D.H)))
  };
  const imgs = []; for (const k of refs) imgs.push(await make[k]()); app.redraw();
  return { ...head, parts: [...label(imgs), cpShotPrompt(scene, shot, refs) + extra] };
}

// ---------- 拍一套 ----------
function shoot(ids, note = '') {
  flush(); if (!ready()) return;
  if (!X.pano && ids.some(id => whereOf(byId(id)) === 'room')) return app.notify('先把场景画成实景，再拍');
  for (const id of ids) if (!busy({ id })) { X.jobs[id] = { state: 'wait' }; X.queue.push({ id, note }); }
  pump(); paint();
}
function pump() {
  while (X.live < LIVE && X.queue.length) { const q = X.queue.shift(); X.live++; tick(); one(q).finally(() => { X.live--; pump(); paint(); if (!X.live && !X.queue.length) host.said('摄影棚这一套拍完了，成片都在「我的作品」里'); }); }
}
async function one({ id, note }) {
  const mine = D, c = byId(id), ok = gate(), n = no(c), s = clone(c.s);
  X.jobs[id] = { state: 'doing', t0: Date.now() }; paint();
  try {
    const o = await order(s, c, { note, name: `${n} ${c.name || '取景'}` }); ok();
    const r = await host.shoot({ ...o, hero: { source: app.source(), name: D.name }, quiet: true }); if (D !== mine) return;
    X.photos[id] = r.blob; c.odd = await torn(r.blob, s); c.fixed = false; delete X.was[id]; delete X.jobs[id];
    if (!r.saved) app.notify('这张没能存进「我的作品」，请下载成片');
    await save({ [id]: r.blob });
    if (X.cur === c && JSON.stringify(app.s) === JSON.stringify(s) && !document.querySelector('dialog[open]')) open(c);
  } catch (e) {
    console.warn(e); if (D !== mine) return;
    if (e.cancel) delete X.jobs[id]; else { X.jobs[id] = { state: 'fail', msg: e.message }; app.notify(`第 ${n} 张没拍成：${e.message}`); }
  }
}
// 模型偶尔会把一张画成两格拼在一起。只提醒，要不要花钱重拍由人定；取景里就有一条线正好在中间的不算
async function torn(blob, s) {
  try { const odd = cpSplit(pixels(await picture(blob), 512, 512).data), own = odd && cpSplit(pixels(draw(s, 640), 512, 512).data); if (odd) app.redraw(); return odd && !own ? odd : ''; }
  catch (e) { console.warn(e); return ''; }
}

// ---------- 看成片：对照、重拍、局部重画 ----------
// 说明和提示词用甲方那一栏，照片盖在取景框上
function open(c) {
  const d = explain(c.s, c);
  app.review({ ...d, s: c.s, style: -1, index: -1, name: `${no(c)} ${c.name || d.shot}`, cell: c.id, source: D.name, get img() { const u = draw(c.s, Math.round(1600 / Math.max(1, c.s.ratio))).toDataURL('image/png'); app.redraw(); return u; } });
}
const facts = c => { const q = toShot(c.s, c), f = cpFacts(sceneOf(c.s), q); return `${c.s.mm}mm，机高 ${c.s.high.toFixed(1)} 米，${q.item ? '对准' + q.item : cpSizeName(f.size, q.aim)}，${f.angle}${c.s.where === 'room' ? '，' + f.light.split('，')[0] : ''}。`; };
function paintAfter() {
  const c = X.cur, on = !!c && app.reviewing() && !!X.photos[c.id]; $('shot').hidden = $('after').hidden = !on; if (!on) return;
  const j = busy(c) && X.jobs[c.id], cmp = $('cmp').getAttribute('aria-pressed') === 'true', b = X.box;
  $('hint').textContent = cmp ? '左右拖动，对照取景和成片' : X.demo ? '' : '在照片上拖一个框，可以只重画那一块';
  $('shown').src = url(c.id, X.photos[c.id]); $('fact').textContent = [c.idea, facts(c)].filter(Boolean).join('。');
  $('odd').hidden = !c.odd || !!j; $('odd').textContent = `这张像是${c.odd}两格拼在一起的，重拍一次一般就好了。`;
  $('shot').classList.toggle('cmp', cmp); $('shotBox').hidden = !b || cmp; if (b) Object.assign($('shotBox').style, { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' });
  $('retake').textContent = j && !j.fix ? '正在重拍' : `重拍这张，${cost('shot')}`; $('retake').disabled = !!j;
  $('fix').textContent = j && j.fix ? '正在重画' : `重画框里这一块，${cost('fix')}`; $('fix').disabled = !!j || !b || !$('want').value.trim();
  $('unfix').hidden = !c.fixed || !!j; $('retakeBox').hidden = X.demo;
}
async function fix() {
  const c = X.cur, box = X.box, want = cpText($('want').value, 200); if (!c || !box || !want || busy(c) || !ready()) return;
  const mine = D, ok = gate(), n = no(c), old = X.photos[c.id];
  X.jobs[c.id] = { state: 'doing', fix: true, t0: Date.now() }; X.live++; tick(); paint();
  try {
    const img = await picture(old), W = img.naturalWidth, H = img.naturalHeight, area = cpFixArea(box, W, H, Object.keys(ratios)), long = Math.max(area.w, area.h), k = Math.max(1, 1200 / long);
    const parts = label([shrink(img, area.w * k, area.h * k, .94, area), await heroPart()]); ok();
    const got = await picture(await host.paint({ parts: [...parts, cpFixPrompt(X.scene, want, ['cut', 'hero'])], ratio: area.ratio, size: long > 1100 ? '2K' : '1K', what: '局部重画' }));
    const whole = canvas(W, H), x = whole.getContext('2d'); x.drawImage(img, 0, 0);
    x.putImageData(new ImageData(cpMerge(x.getImageData(area.x, area.y, area.w, area.h).data, pixels(got, area.w, area.h).data, area.w, area.h, area, box, W, H), area.w, area.h), area.x, area.y);
    const blob = await toBlob(whole, 'image/jpeg', .95), saved = await host.keep({ blob, name: `${n} ${c.name || '取景'}`, tag: whereOf(c) === 'room' ? '场景' : '白棚', ratio: ratioName(c.s), hero: { source: app.source(), name: D.name } });
    if (D !== mine) return;
    X.photos[c.id] = blob; X.was[c.id] = old; c.fixed = true; if (X.cur === c) { X.box = null; $('want').value = ''; } await save({ [c.id]: blob });
    app.notify(saved ? '重画好了，框外的画面没有动' : '重画好了，但没能存进「我的作品」，请下载');
  } catch (e) { console.warn(e); app.notify(e.cancel ? '已停止，原来那张没变' : `没画成：${e.message} 原来那张没变`); }
  finally { delete X.jobs[c.id]; X.live--; pump(); paint(); }
}

// ---------- 带走 ----------
const ext = b => ({ 'image/png': 'png', 'image/webp': 'webp' }[b.type] || 'jpg'), fileOf = c => `${no(c)}_${(c.name || '取景').replace(/[\\/:*?"<>|\s]+/g, '')}.${ext(X.photos[c.id])}`;
async function planPNG() {
  const svg = cpPlan(X.scene, D.room.cells.map(c => toShot(c.s, c))), [, w, h] = svg.match(/width="([\d.]+)" height="([\d.]+)" font/).map(Number), k = 2000 / Math.max(w, h), c = canvas(w * k, h * k);
  c.getContext('2d').drawImage(await picture('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)), 0, 0, c.width, c.height); return toBlob(c);
}
async function zip() {
  const all = cells(), got = all.filter(c => X.photos[c.id]), room = D.place === 'room', scene = room ? X.scene : BLANK; if (!got.length) return;
  app.notify('正在打包');
  const files = got.map(c => ({ name: `成片/${fileOf(c)}`, blob: X.photos[c.id] }));
  if (room) files.push({ name: '场景/平面图.png', blob: await planPNG() }, { name: `场景/完整场景.${ext(X.pano)}`, blob: X.pano });
  files.push({ name: '分镜表.txt', blob: new Blob(['\ufeff' + cpSheet(scene, all.map(c => ({ ...toShot(c.s, c), name: c.name || '取景' })), D[D.place].concept)], { type: 'text/plain;charset=utf-8' }) });
  if (await host.zip(files, `${scene.title}_${got.length}张.zip`)) app.notify(`已下载 ${got.length} 张成片`);
}
const album = () => host.album(cells().filter(c => X.photos[c.id]).slice(0, 10).map(c => ({ id: c.id, res: X.photos[c.id], clothName: c.name })));

// ---------- 看完整场景 ----------
function showRoom() {
  const s = X.scene, c = $('panoWhite'), w = whitePano(), off = !!X.busy || X.live > 0; if (!s) return;
  $('roomName').textContent = s.title; $('roomTell').textContent = `${s.light.name}。${s.guess ? s.guess + '。' : ''}`;
  c.width = w.w; c.height = w.h; c.getContext('2d').drawImage(w.canvas, 0, 0);
  $('pano').classList.toggle('only', !X.pano); $('pano').style.setProperty('--x', '0%'); if (X.pano) $('panoReal').src = url('pano', X.pano);
  $('roomBad').hidden = !X.pano || D.fit >= CP_ALIGN; $('roomPlan').innerHTML = cpPlan(s);
  $('person').value = s.subject.person; $('wear').value = s.subject.garments.map(g => g.name + (g.detail ? '：' + g.detail : '')).join('\n'); $('hint2').value = D.opt.hint;
  $('remake').textContent = `照描述重新生成，${cost('room')}`; $('repaint').textContent = `只重画实景，${cost('pano')}`; $('remake').disabled = $('repaint').disabled = off;
  for (const id of ['person', 'wear', 'hint2']) $(id).readOnly = X.demo; $('roomRedo').hidden = X.demo;
  if (!$('roomDlg').open) $('roomDlg').showModal(); $('roomDlg').scrollTop = 0;
}
// 改过的人和衣服立刻生效，场景里每张成片都照着拍
function describe() {
  if (X.demo) return;
  const garments = $('wear').value.split('\n').map(l => { const [name, ...r] = l.split(/[：:]/); return { name: name.trim(), detail: r.join('：').trim() }; }).filter(g => g.name); if (!garments.length) return;
  D.survey = { ...D.survey, subject: { ...D.survey.subject, person: $('person').value.trim(), garments } }; X.scene.subject = cpScene(D.survey).subject; saveSoon();
}
async function remake() {
  const n = D.room.cells.length; D.opt.hint = cpText($('hint2').value, 200); $('roomDlg').close();
  if (n && !await ask(`重新生成会换掉现在的场景和 ${n} 个镜头，拍好的成片仍在「我的作品」里。${cost('room')}。`, '重新生成')) return showRoom();
  makeRoom(true);
}

// ---------- 示例 ----------
// 一套真拍过的：主图、完整场景、白棚和场景各一套成片。不用填 Key，也不花钱。能看、能对照、能转机位，不能拍，也不往浏览器里存
async function demo() {
  if (X.busy || X.live) return;
  app.notify('正在载入示例');
  try {
    const { hint, survey, white, room } = JSON.parse(await (await host.demo('set.json')).text()), all = [...white.cells, ...room.cells];
    const [hero, pano, ...imgs] = await Promise.all(['hero', 'pano', ...all.map(c => c.id)].map(f => host.demo(f + '.webp')));
    if (X.hero || X.busy) return;                                                       // 下载的时候已经放了自己的主图
    reset(); if (!await app.show(hero, '示例', true)) return;
    X.demo = true; X.hero = await picture(app.source()); X.scene = cpScene(survey); await furnish(pano);
    all.forEach((c, i) => { c.first = clone(pick(c, FIRST)); X.photos[c.id] = imgs[i]; });
    D = { ...fresh(), name: '示例', W: X.hero.naturalWidth, H: X.hero.naturalHeight, survey, white, room }; D.opt.hint = hint;      // 场景就是照主图和这句描述生成的
    X.sel = { white: white.cells[0].id, room: room.cells[0].id }; go('room');
  } catch (e) { console.warn(e); app.notify('示例没有载入，请检查网络后再试'); }
}
async function leave() { reset(); D.place = 'white'; app.clear(); await restore(); paint(); }

// ---------- 画左边那一栏 ----------
const main = (act, text, small) => `<div class="go"><button class="main" data-do="${act}">${text}</button><small>${small}</small></div>`;
const secs = (t0, tail = '') => `<em data-t0="${t0}">0</em> 秒${tail}`, bad = () => X.note ? `<p class="bad">${esc(X.note)}</p>` : '', sample = () => host?.demo && !X.hero ? '<button class="link" data-do="demo">先看一套示例</button>' : '';
const waiting = (title, rows, at) => `<div class="ask"><h3>${title}</h3><ol class="wait">${rows.map(([t, n], i) => `<li class="${i < at ? 'ok' : i === at ? 'on' : ''}"><b>${t}</b><small>${i === at ? `已用 ${secs(X.t0, '，')}` : ''}${n}</small></li>`).join('')}</ol><button class="sub" data-do="stop">停止</button></div>`;
function askShots() {
  const list = cells(), done = list.filter(c => X.photos[c.id]).length, left = list.length - done, n = D.opt.count;
  return `<div class="ask"><h3>${list.length ? '重新排一套' : '让 AI 排一套'}</h3><p>${list.length ? `${left ? `还没拍的 ${left} 个镜头会换成新的` : '新排的镜头接在后面'}${done ? `，拍好的 ${done} 张留着` : ''}。` : 'AI 先看主图，再排好动作、机位和景别。假人会先站给你看，满意了再拍。'}</p>
    <div class="line"><span>拍几张</span><div class="seg">${[6, 9, 12].map(v => `<button data-do="count" data-v="${v}" class="${v === n ? 'active' : ''}" aria-pressed="${v === n}">${v}</button>`).join('')}</div></div>
    <div class="line"><label for="theme">主　题</label><input id="theme" maxlength="80" placeholder="可以不填，比如：周末在家听唱片"></div>
    ${main('direct', `排 ${n} 个镜头`, cost('text'))}${bad()}
    <div class="or">${list.length ? '<button class="link" data-do="back">不排了，回到这一套</button>' : `<b>想自己来，</b>上面挑动作，右边调机位，点「拍摄」出一张。${sample()}`}</div></div>`;
}
const askRoom = () => `<div class="ask"><h3>生成完整场景</h3><p>AI 看主图和你的描述，把这个地方补完整，连相机身后也有，再画成没有人的实景。之后就能走进去，换机位拍。</p>
  <label class="tall" for="scene">主图以外的地方，想有什么</label><textarea id="scene" maxlength="200" placeholder="可以不填。比如：左边是落地窗，相机身后有一面大镜子和一张长木桌"></textarea>
  ${main('build', '生成完整场景', `${cost('room')}，1 到 2 分钟`)}${bad()}<div class="or">画好先给你看，不满意可以改描述重画。${sample()}</div></div>`;
const askPano = () => `<div class="ask"><h3>还差一步，画成实景</h3><p>房间已经推算好了，右边能看到白模。画成实景以后，就能排镜头、开拍。</p>${main('build', '画成实景', `${cost('pano')}，1 分钟左右`)}${bad()}</div>`;
const roomCard = () => { const off = X.pano && D.fit < CP_ALIGN; return `<button class="place" data-do="room">${X.pano ? `<img src="${url('pano', X.pano)}" alt="">` : '<canvas id="cardWhite" width="512" height="219"></canvas>'}<span><b>${esc(X.scene.title)}</b><small${off ? ' class="bad"' : ''}>${!X.pano ? '实景还没画好' : off ? '没照着房间结构画，建议重画' : X.demo ? '看完整场景和当时的描述' : '看完整场景、改描述'}</small></span></button>`; };
function board() {
  const list = cells(), done = list.filter(c => X.photos[c.id]).length, live = list.filter(busy).length, left = list.filter(c => !X.photos[c.id] && !busy(c)).length, sub = (act, t) => `<button class="sub" data-do="${act}">${t}</button>`;
  return `<p class="head"><b>${esc(D[D.place].concept || '这一套')}</b><small>${X.demo ? '示例，都是 AI 拍的' : `${list.length} 个镜头，已拍 ${done}`}</small></p><div class="cells" id="cells"></div>
    <div class="foot">${live ? `<button class="main" data-do="stop">停止</button><small>还有 ${live} 张</small>` : left ? `<button class="main" data-do="shoot">${done ? `拍完剩下 ${left} 张` : `拍这 ${left} 张`}</button><small>${cost('shot', left)}</small>` : '<button class="main" data-do="zip">下载这一套</button>'}<i></i>
    ${done && (left || live) ? sub('zip', '下载') : ''}${done > 1 ? sub('album', '排画册') : ''}${X.demo ? sub('leave', '退出示例') : live ? '' : sub('again', '重新排') + sub('add', '加一个')}</div>`;
}
function paint() {
  if (!app) return;
  const room = D.place === 'room', none = room && !X.scene, doing = X.at === D.place && X.busy, list = cells(), hero = $('heroView');
  // 场景还没生成：取景框里放主图，动作和机位先不让调
  document.body.classList.toggle('void', none); $('strip').inert = $('right').inert = none; hero.hidden = !none; hero.classList.toggle('has', !!X.hero); if (none && X.hero && hero.dataset.of !== D.name + D.W + app.source().length) { hero.firstChild.src = app.source(); hero.dataset.of = D.name + D.W + app.source().length; }
  for (const b of $('place').children) { const on = b.dataset.v === D.place; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); }
  const html = (room && X.scene ? roomCard() : '') + (doing === 'shots' ? waiting('正在排镜头', [[room ? '看主图和场景，定机位、设计动作' : '看主图，定机位、设计动作', '一般 40 秒左右']], 0)
    : room && X.busy === 'room' ? waiting('正在生成完整场景', [['推算这个地方多大、摆着什么', '一般 35 秒左右'], ['画成没有人的实景', '一般 30 到 60 秒']], X.stage === 'pano' ? 1 : 0)
      : list.length && !X.form ? board() : !room ? askShots() : !X.scene ? askRoom() : !X.pano ? askPano() : askShots());
  // 内容没变就不重画，免得打断正在输入的字
  if (html !== X.html) {
    $('sheet').innerHTML = X.html = html;
    if ($('theme')) $('theme').value = D.opt.theme; if ($('scene')) $('scene').value = D.opt.hint;
    if ($('cardWhite')) $('cardWhite').getContext('2d').drawImage(whitePano().canvas, 0, 0, 512, 219);
  }
  if ($('cells')) { $('cells').replaceChildren(...list.map(cellEl)); fitCells(); }
  paintNow(); paintAfter(); clock(); app.count(); if (X.dirty) { X.dirty = false; app.redraw(); }
}
function cellEl(c) {
  const b = document.createElement('button'), j = X.jobs[c.id], photo = X.photos[c.id], st = j?.state; b.className = 'cell' + (X.cur === c ? ' on' : '') + (st ? ' ' + st : ''); b.dataset.do = 'select'; b.dataset.v = c.id; b.title = c.name; b.setAttribute('aria-pressed', X.cur === c);
  b.append(photo ? Object.assign(new Image(), { src: url(c.id, photo), alt: c.name }) : thumb(c));
  b.insertAdjacentHTML('beforeend', `<b>${no(c)}</b>${st === 'doing' ? `<i>${j.fix ? '重画中' : '拍摄中'} ${secs(j.t0)}</i>` : st === 'wait' ? '<i>排队</i>' : st === 'fail' ? '<i class="bad">没拍成</i>' : c.odd ? '<i class="bad">像拼图</i>' : ''}`);
  return b;
}
// 没拍的格子画假人站位，变了才重画。和主画面共用一块画布，画完要把主画面画回去
function thumb(c) {
  const key = X.ver + JSON.stringify(c.s), old = X.thumbs[c.id]; if (old?.key === key) return old.el;
  const el = old?.el || document.createElement('canvas'), src = draw(c.s, Math.round(300 / Math.max(1, c.s.ratio))); el.width = src.width; el.height = src.height; el.getContext('2d').drawImage(src, 0, 0);
  X.thumbs[c.id] = { key, el }; X.dirty = true; return el;
}
// 格子尽量大，又要一眼看全；差不多大时选正好铺满一整行的。实在放不下才滚动
function fitCells() {
  const box = $('cells'), list = cells(); if (!box || !list.length) return;
  const n = list.length, r = list[0].s.ratio, W = box.clientWidth - 8, H = box.clientHeight - 8, gap = 7, below = $('sheet').parentNode !== $('floor'); let best = { c: 2, w: 0, k: 0 };
  for (let c = 2; c < 7; c++) { const rows = Math.ceil(n / c), a = (W - gap * (c - 1)) / c, b = (H - gap * (rows - 1)) / rows * r, w = Math.min(a, b), k = w * (a <= b ? 1.12 : 1); if (k > best.k) best = { c, w, k }; }
  if (below || best.w < 72) { const c = Math.max(2, Math.min(below ? Math.max(n, 5) : 9, Math.floor((W + gap) / (below ? (W < 420 ? 95 : 130) * Math.max(1, Math.sqrt(r)) : 104)))); best = { c, w: (W - gap * (c - 1)) / c }; }
  box.style.gridTemplateColumns = `repeat(${best.c},${Math.floor(best.w)}px)`; box.style.setProperty('--ar', r);
}
function paintNow() {
  const c = X.cur; $('now').hidden = $('acts').hidden = !c || app.reviewing(); document.querySelector('main').classList.toggle('scene', D.place === 'room' && !!X.scene); $('map').setAttribute('preserveAspectRatio', 'xMidYMid ' + ($('acts').hidden ? 'meet' : 'slice')); if (!c) return;      // 俯视图变窄时裁两边，不缩小
  $('nowNo').textContent = no(c); $('nowName').textContent = c.name || '自己加的'; $('nowIdea').textContent = [c.idea, c.note].filter(Boolean).join('。'); $('nowIdea').hidden = !$('nowIdea').textContent;
  for (const k of ['action', 'mood']) if ($(k) !== document.activeElement) $(k).value = c[k]; $('action').readOnly = $('mood').readOnly = X.demo; $('nowTools').hidden = X.demo;
  $('undoAI').hidden = JSON.stringify(pick(c, FIRST)) === JSON.stringify(c.first);
}

// ---------- 平面图 ----------
// 场景里用它代替甲方那张俯视图：墙、窗、家具都在上面，红色的相机和中间的人能拖
function plan() {
  const s = app.s, on = s.where === 'room' && !!X.scene; $('plan').hidden = !on; $('map').toggleAttribute('hidden', on); $('lightTip').textContent = on ? '拖动红色相机或人' : '拖动红色相机或白色主灯'; if (!on) return false;
  const list = D.place === 'room' ? D.room.cells : [], at = X.cur ? list.indexOf(X.cur) : -1, now = toShot(s, X.cur || {}), shots = list.map((c, i) => i === at ? now : toShot(c.s, c)); if (at < 0) shots.push(now);
  const sel = at < 0 ? shots.length - 1 : at; $('plan').innerHTML = cpPlan(X.scene, shots, { sel, tags: shots.map((_, i) => i === sel && at < 0 ? '拍' : i + 1) });
  $('lamp').textContent = cpBlocked(X.scene, now); return true;
}
function dragPlan(e) {
  const hit = e.target.closest('[data-cam],[data-who]'); if (!hit || app.reviewing() || e.button) return;
  const man = hit.dataset.who !== undefined; if (!man && !hit.classList.contains('on')) { const c = D.room.cells[+hit.dataset.cam]; if (c) select(c.id); return; }
  e.preventDefault(); const { x0, x1, y0, y1 } = X.scene.room, box = $('plan'), at = ev => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(box.querySelector('svg').getScreenCTM().inverse()); return [x0 + p.x / 100, y1 - p.y / 100]; };
  const s = app.s, { cam } = toShot(s), from = man ? [s.x, s.y] : [cam.x, cam.y], [sx, sy] = at(e); box.setPointerCapture(e.pointerId);
  const face = (x, y) => { const [cx, cz] = centre(s), dx = x - s.x - cx, dy = y - s.y + cz; s.dist = Math.max(.3, Math.hypot(dx, dy)); s.angle = +cpTurn(cpAz(dx, dy)).toFixed(1); wish = null; };
  box.onpointermove = ev => {
    const [px, py] = at(ev), pad = man ? .25 : .12, x = cpClamp(from[0] + px - sx, x0 + pad, x1 - pad), y = cpClamp(from[1] + py - sy, y0 + pad, y1 - pad);
    if (man) { s.x = x; s.y = y; face(cam.x, cam.y); } else face(x, y);                       // 拖人时相机留在原地，镜头跟着人
    app.update();
  };
  box.onpointerup = box.onpointercancel = () => {
    box.onpointermove = box.onpointerup = box.onpointercancel = null; if (!man) return;
    // 放手时人不能站在家具里；坐着的落到手边的座位上，附近没有座位就垫一只方凳
    const m = cpStand(X.scene, { ...here(s.turn), pose: s.kind }, .5), sat = s.seat || .45; Object.assign(s, { x: m.x, y: m.y });
    if (m.pose === s.kind) { Object.assign(s, { turn: cpTurn(m.turn), seat: m.seat, lean: m.lean, on: m.on }); if (s.kind === 'sit' && s.rig) s.rig = { ...s.rig, hip: { ...s.rig.hip, y: s.rig.hip.y + ((m.seat || .45) - sat) / s.scale * 100 } }; }
    else Object.assign(s, { kind: m.pose, seat: 0, lean: '', on: '' });
    face(cam.x, cam.y); app.update();
  };
}

// ---------- 点击 ----------
const DO = {
  count: v => { D.opt.count = +v; paint(); }, direct, build: () => makeRoom(), stop, room: showRoom, demo, leave, select, zip, album,
  again: () => { X.form = true; X.note = ''; paint(); }, back: () => { X.form = false; paint(); },
  shoot: () => shoot(cells().filter(c => !X.photos[c.id]).map(c => c.id)),
  add: () => { flush(); const s = clone(app.s), c = newCell({ name: look(s).shot }, s); cells().push(c); X.cur = null; select(c.id); save(); },
  copy: () => { flush(); const c = X.cur, q = { ...clone(c), id: 'c' + ++D.seq, name: cpText(c.name, 13) + ' 副本', odd: '', fixed: false }, list = D[whereOf(c)].cells; list.splice(list.indexOf(c) + 1, 0, q); X.cur = null; select(q.id); save(); },
  drop: async () => {
    const c = X.cur, list = D[whereOf(c)].cells; if (busy(c)) return app.notify('这张正在拍，等它结束再删');
    if (X.photos[c.id] && !await ask('把这张从这一套里拿掉？成片仍在「我的作品」里。', '拿掉')) return;
    list.splice(list.indexOf(c), 1); for (const k of ['photos', 'jobs', 'thumbs', 'was']) delete X[k][c.id]; X.cur = null; app.load(app.s, null); save({ [c.id]: null });
  },
  restore: () => { const c = X.cur; Object.assign(c, clone(c.first), { own: false }); app.load(clone(c.s), {}); save(); }
};
function slide(el, set) {                                                             // 左右拖的分界线
  el.onpointerdown = e => {
    if (e.button || !set(e, true)) return; e.preventDefault(); el.setPointerCapture(e.pointerId);
    el.onpointermove = ev => set(ev); el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; };
  };
}
const at = (el, e) => { const r = el.getBoundingClientRect(); return [cpClamp((e.clientX - r.left) / r.width, 0, 1), cpClamp((e.clientY - r.top) / r.height, 0, 1)]; };
function wire() {
  document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) DO[b.dataset.do](b.dataset.v); });
  for (const b of $('place').children) b.onclick = () => go(b.dataset.v);
  $('sheet').addEventListener('input', e => { if (e.target.id === 'theme') D.opt.theme = cpText(e.target.value, 80); if (e.target.id === 'scene') D.opt.hint = cpText(e.target.value, 200); });
  $('sheet').addEventListener('keydown', e => { if (e.target.id === 'theme' && e.key === 'Enter' && !e.isComposing) direct(); });
  $('action').oninput = $('mood').oninput = () => { const c = X.cur; if (!c) return; c.own = true; c.action = cpText($('action').value, 260); c.mood = cpText($('mood').value, 200); $('undoAI').hidden = false; saveSoon(); };
  $('person').oninput = $('wear').oninput = describe; $('remake').onclick = remake; $('repaint').onclick = () => { $('roomDlg').close(); makeRoom(); };
  $('askYes').onclick = () => { answer?.(true); answer = null; $('ask').close(); }; $('ask').onclose = () => { answer?.(false); answer = null; };
  $('retake').onclick = () => shoot([X.cur.id], cpText($('againText').value, 200)); $('fix').onclick = fix; $('want').oninput = paintAfter;
  $('unfix').onclick = () => { const c = X.cur, old = X.was[c.id]; if (!old) return app.notify('刷新以后找不回修改前那张了，它还在「我的作品」里'); X.photos[c.id] = old; c.fixed = false; delete X.was[c.id]; save({ [c.id]: old }); paint(); };
  $('keep').onclick = () => app.download(fileOf(X.cur), url(X.cur.id, X.photos[X.cur.id]));
  $('cmp').onclick = () => { $('cmp').setAttribute('aria-pressed', $('cmp').getAttribute('aria-pressed') !== 'true'); $('shot').style.setProperty('--x', '50%'); paintAfter(); };
  try { const v = localStorage.getItem('studio.size'); if ([...$('size').options].some(o => o.value === v)) $('size').value = v; } catch {}
  $('size').onchange = () => { try { localStorage.setItem('studio.size', $('size').value); } catch {} paint(); };
  $('plan').onpointerdown = dragPlan;
  $('heroView').onpointerdown = $('heroView').onwheel = e => e.stopPropagation(); $('heroView').onclick = () => { if (!X.hero) $('file').click(); };
  // 成片上：对照时拖分界线，平时拖出要重画的框
  const shot = $('shot'); let from = null;
  slide(shot, (e, start) => {
    const [x, y] = at(shot, e); if (shot.classList.contains('cmp')) { shot.style.setProperty('--x', x * 100 + '%'); return true; } if (X.demo) return false;
    if (start) from = [x, y]; const w = Math.abs(x - from[0]), h = Math.abs(y - from[1]); X.box = w > .02 && h > .02 ? { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w, h } : null; paintAfter(); return true;
  });
  slide($('pano'), e => { if (X.pano) $('pano').style.setProperty('--x', at($('pano'), e)[0] * 100 + '%'); return !!X.pano; });
  // 窄屏幕上左右放不下，把这一栏挪到取景下面；手机上只有一列，要排在调相机的滑杆前面
  const wide = matchMedia('(min-width:1000px)'), phone = matchMedia('(max-width:760px)');
  const put = () => { if (phone.matches) $('right').before($('sheet')); else (wide.matches ? $('floor') : $('samples')).prepend($('sheet')); fitCells(); }; wide.onchange = phone.onchange = put; put();
  new ResizeObserver(fitCells).observe($('sheet'));
}
export async function mount(api) { app = api; wire(); paint(); await restore(); paint(); }
export const studio = {
  bound, plan, preset, settle, adopt, explain, order, swap, setHero, paint, cost, flush, leave,
  wear: (m, turn) => wear(dress(BLANK, cpStand(BLANK, { x: 0, y: 0, turn: (turn + 360) % 360, ...m }))),
  born: () => clone(pick(first(), POSE)), lens: () => clone(pick(first(), [...LENS, 'light'])),
  // 看单张样片时，放下选中的镜头，回到拍它的地方
  single: where => { flush(); X.cur = null; if (where !== D.place) { if (app.s.where === D.place) X.was[D.place] = { s: clone(app.s), style: app.style, index: app.index }; D.place = where; } },
  shoot: () => shoot([X.cur.id]), open: id => { const c = byId(id); if (!c) return; const w = whereOf(c); if (w !== D.place) { X.sel[w] = id; go(w); } else select(id); },
  get cell() { return X.cur; }, get job() { return X.cur && busy(X.cur) ? X.jobs[X.cur.id] : null; }, get place() { return D.place; }, get scene() { return X.scene; }, get painted() { return !!X.pano; }, get demo() { return X.demo; },
  // 「已拍镜头」里也列出成套拍的
  done: () => [...D.white.cells, ...D.room.cells].filter(c => X.photos[c.id]).map(c => ({ id: c.id, name: `${whereOf(c) === 'room' ? '场景' : '白棚'} ${no(c)} ${c.name}`, photo: url(c.id, X.photos[c.id]), get prompts() { const d = explain(c.s, c); app.redraw(); return d.prompts; } }))
};
