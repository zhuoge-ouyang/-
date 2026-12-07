// ================= 自动回擦保护引擎 + 第 5 步软边修边画笔（src/retouch.js） =================

const PROT_GROUPS = {
  cloth: [
    ['脸部', ['Face', 'Sunglasses']],
    ['头发', ['Hair']],
    ['帽子', ['Hat']],
    ['背景', ['Background']],
    ['手臂', ['Left-arm', 'Right-arm']],
    ['下装', ['Pants', 'Skirt', 'Left-leg', 'Right-leg']],
    ['鞋/包', ['Left-shoe', 'Right-shoe', 'Bag']],
  ],
  head: [
    ['衣服', ['Upper-clothes', 'Dress', 'Scarf', 'Belt']],
    ['下装', ['Pants', 'Skirt', 'Left-leg', 'Right-leg']],
    ['手臂', ['Left-arm', 'Right-arm']],
    ['背景', ['Background']],
    ['包/鞋', ['Bag', 'Left-shoe', 'Right-shoe']],
  ],
};

const RT = {
  on: true,
  sel: {
    cloth: new Set(['Face', 'Sunglasses', 'Hair', 'Hat']),
    head: new Set(['Upper-clothes', 'Dress', 'Scarf', 'Belt', 'Pants', 'Skirt', 'Left-leg', 'Right-leg', 'Left-arm', 'Right-arm', 'Bag', 'Left-shoe', 'Right-shoe', 'Background']),
  },
  grow: { cloth: -2, head: -4 },
  feather: { cloth: 8, head: 10 },
  tool: 'orig', // 'orig' 擦回原图 | 'ai' 恢复 AI | 'hand' 平移
  showOverlay: false,
  // 贴片与合成缓存（用于 60fps 局部脏区实时修边）
  rectKey: '',
  baseAlpha: null,
  autoProt: null,
  aiColored: null,
  aiData: null,
  origPatch: null,
  // 手动修边画布（尺寸与 S.rect 一致）
  origC: null,
  origX: null,
  aiC: null,
  aiX: null,
  undo: [],
  redo: [],
  dirty: false,
  overlayC: null,
};

function rtMode() { return S.workMode === 'head' ? 'head' : 'cloth'; }
function rtSelSet() { return RT.sel[rtMode()]; }
function rtRectKey(r) { return r ? `${r.x},${r.y},${r.w},${r.h}` : ''; }

// 根据本地 SegFormer 分割结果生成框内自动保护权重（0..1，1 = 100% 强制保护为原图）
function buildAutoProtect(rect, mode = rtMode()) {
  const { x, y, w, h } = rect;
  const out = new Float32Array(w * h);
  if (!RT.on || !S.seg || !S.seg.length) return out;
  const sel = RT.sel[mode];
  if (!sel || !sel.size) return out;
  const m = mk(w, h), mx = m.getContext('2d', { willReadFrequently: true });
  mx.imageSmoothingEnabled = true; mx.imageSmoothingQuality = 'high';
  let drawn = 0;
  for (const p of S.seg) {
    if (sel.has(p.label)) {
      mx.drawImage(p.c, -x, -y, S.W, S.H);
      drawn++;
    }
  }
  if (!drawn) return out;
  const d = mx.getImageData(0, 0, w, h).data;
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
  const grow = RT.grow[mode] || 0;
  const feather = RT.feather[mode] || 0;
  if (grow) {
    const b = boxBlur(a, w, h, Math.abs(grow), 1);
    for (let i = 0; i < a.length; i++) a[i] = grow > 0 ? smooth(0.02, 0.5, b[i]) : smooth(0.5, 0.98, b[i]);
  }
  if (feather) a = boxBlur(a, w, h, Math.max(1, Math.round(feather / 2)), 2);
  return a;
}

function rtInitCanvases(rect, forceReset = false) {
  const key = rtRectKey(rect);
  if (!forceReset && RT.origC && RT.aiC && RT.rectKey === key) return;
  RT.rectKey = key;
  RT.origC = mk(rect.w, rect.h);
  RT.origX = RT.origC.getContext('2d', { willReadFrequently: true });
  RT.aiC = mk(rect.w, rect.h);
  RT.aiX = RT.aiC.getContext('2d', { willReadFrequently: true });
  RT.undo = [];
  RT.redo = [];
  RT.dirty = false;
  RT.overlayC = null;
}

function rtCloneCanvas(src) {
  const c = mk(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

function rtCaptureSnap() {
  if (!RT.origC || !RT.aiC) return null;
  return { rectKey: RT.rectKey, orig: rtCloneCanvas(RT.origC), ai: rtCloneCanvas(RT.aiC), dirty: RT.dirty };
}

function rtApplySnap(snap) {
  if (!snap || !S.rect || snap.rectKey !== rtRectKey(S.rect)) return false;
  rtInitCanvases(S.rect, true);
  RT.origX.drawImage(snap.orig, 0, 0);
  RT.aiX.drawImage(snap.ai, 0, 0);
  RT.dirty = !!snap.dirty;
  return true;
}

function rtSaveToCurrentGen() {
  if (S.genSel >= 0 && S.gens[S.genSel] && RT.origC) {
    S.gens[S.genSel].rtSnap = rtCaptureSnap();
  }
}

function rtPushUndo() {
  if (!RT.origC || !RT.aiC) return;
  RT.undo.push({ orig: rtCloneCanvas(RT.origC), ai: rtCloneCanvas(RT.aiC), dirty: RT.dirty });
  if (RT.undo.length > 20) RT.undo.shift();
  RT.redo = [];
}

function rtRestoreStack(from, to) {
  if (!from.length || !RT.origC || !RT.aiC) return;
  to.push({ orig: rtCloneCanvas(RT.origC), ai: rtCloneCanvas(RT.aiC), dirty: RT.dirty });
  const snap = from.pop();
  RT.origX.clearRect(0, 0, RT.origC.width, RT.origC.height);
  RT.origX.drawImage(snap.orig, 0, 0);
  RT.aiX.clearRect(0, 0, RT.aiC.width, RT.aiC.height);
  RT.aiX.drawImage(snap.ai, 0, 0);
  RT.dirty = !!snap.dirty;
  rtComposeRect(0, 0, S.rect.w, S.rect.h);
  rtSaveToCurrentGen();
  rtRefreshUI();
  render();
}

// 将缓存的原图块、追色 AI 块、自动保护层与手动修边画布按局部区域 [lx0, ly0, lx1, ly1] 极速合成到 S.result
function rtComposeRect(lx0, ly0, lx1, ly1) {
  if (!S.rect || !S.result || !RT.aiData || !RT.origPatch || !RT.baseAlpha) return;
  const rect = S.rect;
  const ix0 = Math.max(0, rect.x), iy0 = Math.max(0, rect.y);
  const ix1 = Math.min(S.W, rect.x + rect.w), iy1 = Math.min(S.H, rect.y + rect.h);
  const iw = ix1 - ix0, ih = iy1 - iy0;
  if (iw <= 0 || ih <= 0) return;

  // 裁剪到 rect 与原图交集的本地坐标范围
  const minLx = ix0 - rect.x, minLy = iy0 - rect.y;
  const maxLx = ix1 - rect.x, maxLy = iy1 - rect.y;
  const rx0 = Math.max(minLx, Math.floor(lx0)), ry0 = Math.max(minLy, Math.floor(ly0));
  const rx1 = Math.min(maxLx, Math.ceil(lx1)), ry1 = Math.min(maxLy, Math.ceil(ly1));
  const rw = rx1 - rx0, rh = ry1 - ry0;
  if (rw <= 0 || rh <= 0) return;

  const rx = S.result.getContext('2d', { willReadFrequently: true });
  const outImg = rx.createImageData(rw, rh), out = outImg.data;
  const mo = RT.origX ? RT.origX.getImageData(rx0, ry0, rw, rh).data : null;
  const ma = RT.aiX ? RT.aiX.getImageData(rx0, ry0, rw, rh).data : null;
  const useProt = RT.on && RT.autoProt;

  for (let j = 0; j < rh; j++) {
    const ly = ry0 + j;
    const py = ly - minLy; // 在交集块 origPatch 里的行
    for (let i = 0; i < rw; i++) {
      const lx = rx0 + i;
      const px = lx - minLx;
      const outIdx = (j * rw + i) * 4;
      const origIdx = (py * iw + px) * 4;
      const aiIdx = (ly * rect.w + lx) * 4;
      const pIdx = ly * rect.w + lx;

      const base = RT.baseAlpha[pIdx];
      const prot = useProt ? RT.autoProt[pIdx] : 0;
      let a = base * (1 - prot);
      if (ma) {
        const mAI = ma[outIdx + 3] / 255;
        if (mAI > 0) a = a + (base - a) * mAI;
      }
      if (mo) {
        const mOrig = mo[outIdx + 3] / 255;
        if (mOrig > 0) a = a * (1 - mOrig);
      }
      const al = a * (RT.aiData[aiIdx + 3] / 255);
      const r0 = RT.origPatch[origIdx], g0 = RT.origPatch[origIdx + 1], b0 = RT.origPatch[origIdx + 2];
      out[outIdx] = r0 + (RT.aiData[aiIdx] - r0) * al;
      out[outIdx + 1] = g0 + (RT.aiData[aiIdx + 1] - g0) * al;
      out[outIdx + 2] = b0 + (RT.aiData[aiIdx + 2] - b0) * al;
      out[outIdx + 3] = 255;
    }
  }
  rx.putImageData(outImg, rect.x + rx0, rect.y + ry0);
  if (RT.showOverlay) rtRebuildOverlay();
}

// 重建淡红色保护区视觉指示层（仅在画布预览显示，绝不进入下载成品）
function rtRebuildOverlay() {
  if (!S.rect || !RT.baseAlpha) { RT.overlayC = null; return; }
  const { w, h } = S.rect;
  if (!RT.overlayC || RT.overlayC.width !== w || RT.overlayC.height !== h) RT.overlayC = mk(w, h);
  const ox = RT.overlayC.getContext('2d');
  const img = ox.createImageData(w, h), d = img.data;
  const mo = RT.origX ? RT.origX.getImageData(0, 0, w, h).data : null;
  const ma = RT.aiX ? RT.aiX.getImageData(0, 0, w, h).data : null;
  const useProt = RT.on && RT.autoProt;
  for (let i = 0; i < w * h; i++) {
    const base = RT.baseAlpha[i];
    if (base <= 0.02) continue;
    const prot = useProt ? RT.autoProt[i] : 0;
    let a = base * (1 - prot);
    if (ma) { const mAI = ma[i * 4 + 3] / 255; if (mAI > 0) a = a + (base - a) * mAI; }
    if (mo) { const mOrig = mo[i * 4 + 3] / 255; if (mOrig > 0) a = a * (1 - mOrig); }
    // 红色深度 = 在原本 AI 贴回范围内被拉回原图的比例
    const keepOrig = Math.max(0, base - a);
    if (keepOrig > 0.02) {
      const k = i * 4;
      d[k] = 255; d[k + 1] = 45; d[k + 2] = 68;
      d[k + 3] = Math.round(Math.min(1, keepOrig) * 140);
    }
  }
  ox.putImageData(img, 0, 0);
}

// 供 paste() 调用的主合成入口（支持仅自动回擦模式，用于批量生成或历史生成）
function rtPasteCompose(rect, aiC, { manual = true, mode = rtMode() } = {}) {
  const baseAlpha = buildAlpha(rect);
  const autoProt = buildAutoProtect(rect, mode);
  const res = mk(S.W, S.H), rx = res.getContext('2d', { willReadFrequently: true });
  rx.drawImage(S.orig, 0, 0);
  const ix0 = Math.max(0, rect.x), iy0 = Math.max(0, rect.y);
  const ix1 = Math.min(S.W, rect.x + rect.w), iy1 = Math.min(S.H, rect.y + rect.h);
  const iw = ix1 - ix0, ih = iy1 - iy0;
  if (iw <= 0 || ih <= 0) return res;

  const origPatch = new Uint8ClampedArray(rx.getImageData(ix0, iy0, iw, ih).data);
  const aiData = aiC.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, rect.w, rect.h).data;

  if (manual) {
    rtInitCanvases(rect, false);
    RT.baseAlpha = baseAlpha;
    RT.autoProt = autoProt;
    RT.aiColored = aiC;
    RT.aiData = aiData;
    RT.origPatch = origPatch;
    S.result = res;
    rtComposeRect(0, 0, rect.w, rect.h);
    return res;
  }

  // 非手动（批量/后台）：独立计算，不触碰当前 RT 手动修边画布
  const outImg = rx.getImageData(ix0, iy0, iw, ih), bd = outImg.data;
  const useProt = RT.on && autoProt;
  for (let j = 0; j < ih; j++) {
    const ly = j + iy0 - rect.y;
    const ar = ly * rect.w + (ix0 - rect.x);
    for (let i = 0; i < iw; i++) {
      const pIdx = ar + i;
      const aiIdx = pIdx * 4;
      const k = (j * iw + i) * 4;
      const a = baseAlpha[pIdx] * (1 - (useProt ? autoProt[pIdx] : 0));
      const al = a * (aiData[aiIdx + 3] / 255);
      if (al <= 0) continue;
      bd[k] += (aiData[aiIdx] - bd[k]) * al;
      bd[k + 1] += (aiData[aiIdx + 1] - bd[k + 1]) * al;
      bd[k + 2] += (aiData[aiIdx + 2] - bd[k + 2]) * al;
    }
  }
  rx.putImageData(outImg, ix0, iy0);
  return res;
}

// 仅重算自动保护层并刷新结果（拖动保护收放/柔化滑块或点保护部位芯片时极速触发，不重算追色）
function rtReapplyProtect() {
  if (!S.rect || !S.ai || !RT.aiData || !RT.origPatch) { schedulePaste(); return; }
  RT.autoProt = buildAutoProtect(S.rect, rtMode());
  rtComposeRect(0, 0, S.rect.w, S.rect.h);
  rtRefreshUI();
  if (S.tab === 'res') render();
}
let rtProtTimer = 0;
const scheduleRtProt = () => { clearTimeout(rtProtTimer); rtProtTimer = setTimeout(rtReapplyProtect, 60); };

// 第 5 步软边画笔绘制一笔（a -> b 为原图坐标），实时局部更新 S.result
function rtStroke(a, b, mode) {
  if (!S.rect || !RT.origX || !RT.aiX) return;
  const v = S.views.sel;
  const radius = Math.max(2, (+$('#rRtBrush').value / 2) / v.s);
  const soft = +$('#rRtSoft').value / 100;
  const innerR = radius * (1 - soft * 0.92);

  const ax = a.x - S.rect.x, ay = a.y - S.rect.y;
  const bx = b.x - S.rect.x, by = b.y - S.rect.y;
  const dist = Math.hypot(bx - ax, by - ay);
  const step = Math.max(1.5, radius * 0.25);
  const steps = Math.max(1, Math.ceil(dist / step));

  const addCtx = mode === 'orig' ? RT.origX : RT.aiX;
  const subCtx = mode === 'orig' ? RT.aiX : RT.origX;

  addCtx.save(); addCtx.globalCompositeOperation = 'source-over';
  subCtx.save(); subCtx.globalCompositeOperation = 'destination-out';
  for (let s = 0; s <= steps; s++) {
    const t = s / steps, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    const g1 = addCtx.createRadialGradient(x, y, innerR, x, y, radius);
    g1.addColorStop(0, 'rgba(255,255,255,1)');
    g1.addColorStop(1, 'rgba(255,255,255,0)');
    addCtx.fillStyle = g1;
    addCtx.beginPath(); addCtx.arc(x, y, radius, 0, Math.PI * 2); addCtx.fill();

    const g2 = subCtx.createRadialGradient(x, y, innerR, x, y, radius);
    g2.addColorStop(0, 'rgba(255,255,255,1)');
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    subCtx.fillStyle = g2;
    subCtx.beginPath(); subCtx.arc(x, y, radius, 0, Math.PI * 2); subCtx.fill();
  }
  addCtx.restore();
  subCtx.restore();
  RT.dirty = true;

  const pad = Math.ceil(radius) + 2;
  rtComposeRect(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad);
}

// 绘制第 5 步保护区红遮罩（供 render() 调用）
function rtRenderOverlay() {
  if (!RT.showOverlay || !S.rect || !RT.overlayC || S.tab !== 'res' || S.cmp || S.step !== 5) return;
  vctx.drawImage(RT.overlayC, S.rect.x, S.rect.y, S.rect.w, S.rect.h);
}

// 第 5 步修边 UI 渲染与事件绑定
function rtRenderChips() {
  const mode = rtMode(), groups = PROT_GROUPS[mode], sel = RT.sel[mode];
  $('#protectChips').innerHTML = groups.map((g, i) => {
    const on = g[1].every(l => sel.has(l));
    return `<button class="chip${on ? ' prot' : ''}" data-pi="${i}">${g[0]}</button>`;
  }).join('');
}

function rtSyncSliders() {
  const mode = rtMode();
  $('#rProtGrow').value = RT.grow[mode];
  $('#rProtFeather').value = RT.feather[mode];
  $('#vProtGrow').textContent = (RT.grow[mode] > 0 ? '+' : '') + RT.grow[mode];
  $('#vProtFeather').textContent = RT.feather[mode];
  $('#vRtBrush').textContent = $('#rRtBrush').value;
  $('#vRtSoft').textContent = $('#rRtSoft').value + '%';
  ['#rProtGrow', '#rProtFeather', '#rRtBrush', '#rRtSoft'].forEach(sel => {
    const r = $(sel); if (r) r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%');
  });
}

function rtRefreshUI() {
  const mode = rtMode(), groups = PROT_GROUPS[mode], sel = RT.sel[mode];
  $('#swProtect').setAttribute('aria-checked', String(RT.on));
  $('#protectBody').hidden = !RT.on;
  const activeNames = groups.filter(g => g[1].every(l => sel.has(l))).map(g => g[0]);
  if (!RT.on) $('#protectInfo').textContent = '已关闭';
  else if (!S.seg) $('#protectInfo').textContent = '未识别部位，可用下方画笔手擦';
  else $('#protectInfo').textContent = activeNames.length ? `已保：${activeNames.join('、')}` : '未选保护部位';
  $('#protectTip').textContent = mode === 'head'
    ? '换头时默认锁死实拍衣服与背景；若新发型更蓬松被裁到，可取消“背景”或用下方「恢复 AI」画笔刷出。'
    : '试衣时默认保护原图脸、头发与帽子防崩脸；若长发压胸有重影，可取消“头发”或用下方画笔轻修发梢。';
  rtRenderChips();
  rtSyncSliders();
  $('#btnShowProt').classList.toggle('on', RT.showOverlay);
  $('#btnRtMask').classList.toggle('on', RT.showOverlay);
  $('#btnResetRt').disabled = !RT.dirty;
  $('#btnSaveHist').disabled = !S.result;
  $$('#hud5 [data-rt]').forEach(b => b.classList.toggle('on', b.dataset.rt === RT.tool));
}

function rtSetTool(t) {
  RT.tool = t;
  rtRefreshUI();
}

function rtToggleOverlay() {
  RT.showOverlay = !RT.showOverlay;
  if (RT.showOverlay) rtRebuildOverlay();
  rtRefreshUI();
  render();
}

$('#swProtect').onclick = () => {
  RT.on = !RT.on;
  if (RT.on && !S.seg) status('当前照片未自动识别部位，建议回第 3 步识别，或直接用下方画笔手动回擦', true);
  rtReapplyProtect();
};

$('#protectChips').addEventListener('click', e => {
  const b = e.target.closest('[data-pi]'); if (!b) return;
  const mode = rtMode(), labels = PROT_GROUPS[mode][+b.dataset.pi][1], sel = RT.sel[mode];
  const on = !labels.every(l => sel.has(l));
  labels.forEach(l => on ? sel.add(l) : sel.delete(l));
  rtReapplyProtect();
});

$('#rProtGrow').addEventListener('input', () => {
  RT.grow[rtMode()] = +$('#rProtGrow').value;
  rtSyncSliders();
  scheduleRtProt();
});
$('#rProtFeather').addEventListener('input', () => {
  RT.feather[rtMode()] = +$('#rProtFeather').value;
  rtSyncSliders();
  scheduleRtProt();
});
$('#rRtBrush').addEventListener('input', () => { rtSyncSliders(); render(); });
$('#rRtSoft').addEventListener('input', rtSyncSliders);

$('#btnShowProt').onclick = rtToggleOverlay;
$('#btnRtMask').onclick = rtToggleOverlay;
$('#hud5').addEventListener('click', e => {
  const b = e.target.closest('[data-rt]');
  if (b) rtSetTool(b.dataset.rt);
});
$('#btnRtUndo').onclick = () => rtRestoreStack(RT.undo, RT.redo);
$('#btnRtRedo').onclick = () => rtRestoreStack(RT.redo, RT.undo);
$('#btnResetRt').onclick = () => {
  if (!S.rect || !RT.dirty) return;
  rtPushUndo();
  RT.origX.clearRect(0, 0, RT.origC.width, RT.origC.height);
  RT.aiX.clearRect(0, 0, RT.aiC.width, RT.aiC.height);
  RT.dirty = false;
  rtComposeRect(0, 0, S.rect.w, S.rect.h);
  rtSaveToCurrentGen();
  rtRefreshUI();
  render();
  status('已重置手动修边，恢复为自动回擦效果');
};
$('#btnSaveHist').onclick = async () => {
  if (!S.result) return;
  const resBlob = await toBlob(S.result, 'image/jpeg', 0.95);
  const patchBlob = S.ai ? await toBlob(patchOf(S.ai, S.cm), 'image/png') : null;
  const modeTag = S.workMode === 'head' ? (RT.dirty ? '换头·精修' : '换头') : (RT.dirty ? '单件·精修' : '单件');
  await histAdd({ res: resBlob, patch: patchBlob, clothId: curId(), clothName: curName() || (S.workMode === 'head' ? '模特头' : '未命名'), mode: modeTag });
  status('已把当前回擦精修版存入「我的作品」');
};
