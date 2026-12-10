// ================= 换头模式、模特头库、智能头肩几何适配、防大头量化约束与两步校准（src/headswap.js） =================

const HEAD_PARTS = [
  ['脸部', ['Face', 'Sunglasses']],
  ['头发', ['Hair']],
  ['帽子', ['Hat']],
  ['围巾', ['Scarf']],
  ['上衣', ['Upper-clothes']],
  ['连衣裙', ['Dress']],
];

const HEAD_ROLE = { front: '正脸图', side: '侧脸/角度图', style: '造型/发型图' };
const HEAD_ROLE_SHORT = { front: '正脸', side: '侧脸', style: '造型' };
const HEAD_ROLE_DESC = {
  front: '目标模特正脸参考图（五官、脸型、肤质、气质的主要身份依据）',
  side: '目标模特侧脸或不同角度参考图（补充鼻梁、下颌线、轮廓与发型的立体依据）',
  style: '目标模特造型或发型参考图（补充发型走向、发色与整体氛围，不取其身体与背景）',
};
const HEAD_ROLE_ORDER = ['front', 'side', 'style'];

const HS = {
  scope: 'full',       // 'full' 换整个头（脸+发型） | 'face' 仅换脸（保留原发型）
  autoCropRef: true,   // 自动按头肩中近景比例适配参考图（全身照裁头肩，大头特写柔和留白）
  twoStep: false,      // 可选：先校准角度生成同角度新头，确认后再无缝上身
  shrinkBoost: 0,      // 一键「头偏大？收小重抽」纠偏档位（0 常规 | 1 轻度收小 | 2 强力收小）
  geo: null,           // 当前底图的头肩几何分析缓存
  geoSegRef: null,     // 生成 geo 时对应的 S.seg 引用
  calibs: [],          // [{ blob, url }]
  calibSel: -1,
  calibKey: '',
  refCropCache: new WeakMap(), // blob -> { src, url, cropped, padded, label }
};

function isHeadMode() { return S.workMode === 'head'; }
function curPartsList() { return isHeadMode() ? HEAD_PARTS : PARTS; }
function curRoleMap() { return isHeadMode() ? HEAD_ROLE : ROLE; }
function curRoleShortMap() { return isHeadMode() ? HEAD_ROLE_SHORT : { white: '白底', detail: '细节', fit: 'fitting' }; }
function curRoleDescMap() { return isHeadMode() ? HEAD_ROLE_DESC : ROLE_DESC; }
function curRoleOrder() { return isHeadMode() ? HEAD_ROLE_ORDER : ROLE_ORDER; }

function roleFromNameMode(n) {
  const s = n.toLowerCase();
  if (isHeadMode()) {
    if (/正脸|正面|大头|证件|特写|front|face|portrait/.test(s)) return 'front';
    if (/侧脸|侧面|半侧|角度|side|profile|angle/.test(s)) return 'side';
    if (/造型|发型|风格|hair|style|look/.test(s)) return 'style';
    return null;
  }
  return roleFromName(n);
}

function headDefaultParts() {
  return HS.scope === 'face'
    ? ['Face', 'Sunglasses']
    : ['Face', 'Sunglasses', 'Hair', 'Hat'];
}

// ---------- 纯本地头肩几何分析与颈部自动截断 ----------
// SegFormer (segformer_b2_clothes) 没有单独的 Neck/Chest 标签，穿低领/吊带时常把脖子与胸口露肤并入 Face。
// 通过逐行水平宽度剖面，检测「颧骨最宽处 -> 颈部最窄谷底 -> 锁骨/胸口突然扩张」的特征，把真实头部与胸口精准分开。
function analyzeFaceProfileFromMask(maskData, mw, mh, ch = 1) {
  const left = new Int32Array(mh).fill(-1);
  const right = new Int32Array(mh).fill(-1);
  const width = new Float32Array(mh);
  let fy0 = mh, fy1 = -1;

  for (let y = 0; y < mh; y++) {
    let l = -1, r = -1, cnt = 0;
    const row = y * mw;
    for (let x = 0; x < mw; x++) {
      const a = maskData[(row + x) * ch + (ch === 4 ? 3 : 0)];
      if (a > 127) {
        if (l < 0) l = x;
        r = x;
        cnt++;
      }
    }
    if (cnt >= 2) {
      left[y] = l;
      right[y] = r;
      width[y] = r - l + 1;
      if (y < fy0) fy0 = y;
      if (y > fy1) fy1 = y;
    }
  }
  if (fy1 <= fy0) return null;

  // 3 行平滑去毛刺
  const sw = new Float32Array(mh);
  for (let y = fy0; y <= fy1; y++) {
    let s = 0, c = 0;
    for (let d = -2; d <= 2; d++) {
      const yy = y + d;
      if (yy >= fy0 && yy <= fy1 && width[yy] > 0) { s += width[yy]; c++; }
    }
    sw[y] = c ? s / c : 0;
  }

  const rawH = fy1 - fy0 + 1;
  // 先在上部找第一个显著宽峰（颧骨行），避免把下方更宽的胸口露肤当成脸宽
  let peakW = 0, peakY = fy0;
  let seenDrop = false;
  for (let y = fy0; y <= fy1; y++) {
    const w = sw[y];
    if (w > peakW) {
      // 如果之前已经经历了明显收窄（脖子谷底）又突然反弹，说明已经进入锁骨/胸口区域，停止更新脸宽峰值
      if (seenDrop && y > peakY + Math.max(4, peakW * 0.35)) break;
      peakW = w;
      peakY = y;
    } else if (peakW > 4 && y > peakY + Math.max(2, peakW * 0.22) && w < peakW * 0.78) {
      seenDrop = true;
    }
    // 防御极端单调扩张情况：额头到颧骨一般不超过 rawH 的 60% 或已知峰宽的 1.25 倍
    if (peakW > 6 && y - fy0 > Math.max(peakW * 1.25, rawH * 0.65)) break;
  }
  if (peakW < 4) return null;

  // 从颧骨峰值往下找颈部最窄谷底（在合理头高 + 颈长区间内）
  const neckSearchStart = Math.min(fy1, Math.round(peakY + peakW * 0.30));
  const neckSearchEnd = Math.min(fy1, Math.round(fy0 + peakW * 1.85));
  let neckW = peakW, neckY = Math.min(fy1, Math.round(fy0 + peakW * 1.32));
  for (let y = neckSearchStart; y <= neckSearchEnd; y++) {
    if (sw[y] > 0 && sw[y] < neckW) {
      neckW = sw[y];
      neckY = y;
    }
  }

  // 检测下巴估计位置：一般在额头顶向下 1.18~1.38 倍颧骨宽处，且不晚于颈部最窄点
  let chinY = Math.min(fy1, Math.round(fy0 + peakW * 1.28));
  if (neckW < peakW * 0.80) {
    // 找宽度刚收窄到颈部附近（<= neckW + (peakW - neckW) * 0.22）的第一行作为下巴下沿
    const chinThr = neckW + (peakW - neckW) * 0.22;
    for (let y = peakY; y <= neckY; y++) {
      if (sw[y] <= chinThr) { chinY = y; break; }
    }
    chinY = Math.max(Math.round(fy0 + peakW * 1.05), Math.min(Math.round(fy0 + peakW * 1.45), chinY));
  }
  chinY = Math.min(fy1, Math.max(peakY + 2, chinY));

  // 检测胸口/锁骨突然扩张行：从颈部最窄行往下，宽度明显反弹则判定为锁骨/胸口开始
  let chestStartY = fy1 + 1;
  const expandThr = Math.max(neckW * 1.22, peakW * 0.78);
  for (let y = neckY + 1; y <= fy1; y++) {
    if (sw[y] >= expandThr) {
      chestStartY = y;
      break;
    }
  }
  const hasChestTail = chestStartY <= fy1 || rawH > peakW * 1.72;

  // 换全头截断线：保留脸 + 上半截脖子（便于下颌阴影过渡），干净剥离胸口与吊带
  const clipFull = hasChestTail
    ? Math.min(fy1, Math.max(chinY + Math.round(peakW * 0.16), Math.min(chestStartY - 1, Math.round(fy0 + peakW * 1.62))))
    : fy1;
  // 仅换脸截断线：贴紧下巴与上颈交界处，最大程度保留原图脖子主干与锁骨
  const clipFace = Math.min(fy1, Math.max(chinY + Math.round(peakW * 0.08), Math.min(neckY + Math.round(peakW * 0.12), Math.round(fy0 + peakW * 1.40))));

  // 计算裸脸主体（fy0..chinY）的精确水平范围与中心
  let fx0 = mw, fx1 = -1, sumCx = 0, cntCx = 0;
  for (let y = fy0; y <= chinY; y++) {
    if (left[y] >= 0) {
      if (left[y] < fx0) fx0 = left[y];
      if (right[y] > fx1) fx1 = right[y];
      sumCx += (left[y] + right[y]) / 2;
      cntCx++;
    }
  }
  if (fx1 <= fx0) { fx0 = left[peakY]; fx1 = right[peakY]; }
  const fcx = cntCx ? sumCx / cntCx : (fx0 + fx1) / 2;

  // 采集真实裸脸轮廓点（供第 5 步原脸轮廓辅助线绘制，归一化坐标）
  const contourL = [], contourR = [];
  const step = Math.max(1, Math.round((chinY - fy0) / 14));
  for (let y = fy0; y <= chinY; y += step) {
    if (left[y] >= 0) {
      contourL.push([left[y] / mw, y / mh]);
      contourR.push([right[y] / mw, y / mh]);
    }
  }
  if (left[chinY] >= 0) {
    contourL.push([left[chinY] / mw, chinY / mh]);
    contourR.push([right[chinY] / mw, chinY / mh]);
  }

  return {
    fy0, fy1, rawH, peakY, peakW, neckY, neckW, chinY,
    hasChestTail, clipFull, clipFace,
    fx0, fx1, fcx,
    contourL, contourR,
  };
}

// 从当前 S.seg 分析底图的完整头肩几何（裸脸、头发、双肩宽度、比例数据与截断 Y）
function analyzeHeadGeometry(seg = S.seg, W = S.W, H = S.H) {
  if (!seg || !seg.length || !W || !H) return null;
  if (seg === HS.geoSegRef && HS.geo && HS.geo.W === W && HS.geo.H === H) return HS.geo;

  const sc = Math.min(1, 256 / Math.max(W, H));
  const sw = Math.max(16, Math.round(W * sc)), sh = Math.max(16, Math.round(H * sc));
  const drawLabels = labels => {
    const c = mk(sw, sh), x = c.getContext('2d', { willReadFrequently: true });
    let hit = 0;
    for (const p of seg) if (labels.includes(p.label)) { x.drawImage(p.c, 0, 0, sw, sh); hit++; }
    return hit ? x.getImageData(0, 0, sw, sh).data : null;
  };
  const bboxFromData = data => {
    if (!data) return null;
    let x0 = sw, y0 = sh, x1 = -1, y1 = -1;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (data[(y * sw + x) * 4 + 3] > 127) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    return { x0: x0 / sc, y0: y0 / sc, x1: (x1 + 1) / sc, y1: (y1 + 1) / sc, w: (x1 - x0 + 1) / sc, h: (y1 - y0 + 1) / sc };
  };

  const faceData = drawLabels(['Face', 'Sunglasses']);
  if (!faceData) return null;
  const prof = analyzeFaceProfileFromMask(faceData, sw, sh, 4);
  if (!prof) return null;

  const faceBox = {
    x0: Math.max(0, Math.floor(prof.fx0 / sc)),
    y0: Math.max(0, Math.floor(prof.fy0 / sc)),
    x1: Math.min(W, Math.ceil((prof.fx1 + 1) / sc)),
    y1: Math.min(H, Math.ceil((prof.chinY + 1) / sc)),
  };
  faceBox.w = Math.max(8, faceBox.x1 - faceBox.x0);
  faceBox.h = Math.max(8, faceBox.y1 - faceBox.y0);
  faceBox.cx = prof.fcx / sc;
  faceBox.cy = (faceBox.y0 + faceBox.y1) / 2;

  const hairData = drawLabels(['Hair', 'Hat']);
  const hairBox = bboxFromData(hairData);

  // 扫描下巴下方到胸口上沿之间的双肩宽度（合并上衣、连衣裙、双臂，以及未被截断的胸肩皮肤）
  const bodyData = drawLabels(['Upper-clothes', 'Dress', 'Left-arm', 'Right-arm', 'Scarf']);
  let sx0 = sw, sx1 = -1;
  const scanY0 = Math.max(0, Math.min(sh - 1, Math.round(prof.chinY + prof.peakW * 0.15)));
  const scanY1 = Math.min(sh - 1, Math.round(prof.chinY + prof.peakW * 1.55));
  const checkBand = data => {
    if (!data) return;
    for (let y = scanY0; y <= scanY1; y++) {
      for (let x = 0; x < sw; x++) {
        if (data[(y * sw + x) * 4 + 3] > 127) {
          // 排除明显远离人体中轴线的误检碎点
          if (Math.abs(x - prof.fcx) <= prof.peakW * 2.6) {
            if (x < sx0) sx0 = x;
            if (x > sx1) sx1 = x;
          }
        }
      }
    }
  };
  checkBand(bodyData);
  checkBand(faceData);
  const shoulderBox = (sx1 > sx0 && (sx1 - sx0) > prof.peakW * 1.35)
    ? { x0: sx0 / sc, x1: (sx1 + 1) / sc, w: (sx1 - sx0 + 1) / sc }
    : { x0: Math.max(0, faceBox.cx - faceBox.w * 1.35), x1: Math.min(W, faceBox.cx + faceBox.w * 1.35), w: faceBox.w * 2.7 };

  const headTop = hairBox ? Math.min(faceBox.y0, hairBox.y0) : Math.max(0, faceBox.y0 - faceBox.h * 0.18);
  const bigHair = !!(hairBox && (hairBox.w > faceBox.w * 1.55 || hairBox.h > faceBox.h * 1.48));
  const faceToShoulder = Math.max(0.22, Math.min(0.62, faceBox.w / Math.max(1, shoulderBox.w)));

  const geo = {
    W, H,
    faceBox,
    hairBox,
    shoulderBox,
    headTop,
    neckY: Math.round(prof.neckY / sc),
    neckW: Math.round(prof.neckW / sc),
    hasChestTail: prof.hasChestTail,
    clipY: {
      full: Math.min(H, Math.ceil((prof.clipFull + 1) / sc)),
      face: Math.min(H, Math.ceil((prof.clipFace + 1) / sc)),
    },
    bigHair,
    faceToShoulder,
    contourL: prof.contourL.map(([nx, ny]) => [nx * W, ny * H]),
    contourR: prof.contourR.map(([nx, ny]) => [nx * W, ny * H]),
  };
  HS.geo = geo;
  HS.geoSegRef = seg;
  return geo;
}

// 供 composeAuto() 调用：在换头模式下绘制 Face 选区时，自动按颈部线裁掉胸口与吊带露肤
function drawClippedHeadPart(ctx, segPart, W = S.W, H = S.H) {
  if (!isHeadMode() || segPart.label !== 'Face') {
    ctx.drawImage(segPart.c, 0, 0, W, H);
    return;
  }
  const geo = analyzeHeadGeometry();
  const clipY = geo ? geo.clipY[HS.scope] : H;
  if (!geo || clipY >= H - 2) {
    ctx.drawImage(segPart.c, 0, 0, W, H);
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, clipY);
  ctx.clip();
  ctx.drawImage(segPart.c, 0, 0, W, H);
  ctx.restore();
}

// 换头模式黄金头肩裁切框：
// 不再按含飘发/含胸口的整片蓝区盲目拉到腰部，而是锚定「真实裸脸 + 双肩宽度」，让原脸在送图里占合理比例（~24%-35%高度）
function calcHeadRect(b) {
  if (!b) return null;
  const geo = analyzeHeadGeometry();
  const padPct = +$('#rPad').value / 100;
  const faceOnly = HS.scope === 'face';

  let bx0, by0, bx1, by1;
  if (geo) {
    const fb = geo.faceBox, sb = geo.shoulderBox, hb = geo.hairBox;
    const fw = fb.w, fh = fb.h;
    const topRef = Math.min(geo.headTop, b.y0);

    if (faceOnly) {
      // 仅换脸模式：紧凑头肩框，让脸占比 ~30%-38%，同时带出脸侧原发走向与双肩上沿
      by0 = topRef - fh * Math.max(0.24, padPct + 0.14);
      by1 = fb.y1 + fh * 1.08;
      const sideHalf = Math.max(fw * 1.45, sb.w * 0.56);
      bx0 = Math.min(fb.cx - sideHalf, b.x0 - fw * 0.45);
      bx1 = Math.max(fb.cx + sideHalf, b.x1 + fw * 0.45);
    } else {
      // 换整个头模式：完整包住双肩锚点 + 需要清理的旧头发，但严格限制下沿不拉到腰部
      by0 = topRef - fh * Math.max(0.36, padPct + 0.24);
      const maxBot = fb.y1 + fh * 2.05; // 硬上界：最多到胸口下方，绝不拉到裤腰
      const idealBot = fb.y1 + fh * 1.38;
      const hairBot = hb ? Math.min(maxBot, hb.y1 + fh * 0.18) : idealBot;
      by1 = Math.max(idealBot, Math.min(maxBot, Math.max(hairBot, Math.min(maxBot, b.y1 + fh * 0.25))));

      const shoulderPad = Math.max(fw * 0.30, sb.w * (0.10 + padPct * 0.4));
      // 飘发边缘常有 SegFormer 漏检的半透明细发尖，当存在宽大头发时在发侧多留出清理余量
      const hairExtra = hb ? Math.max(fw * 0.46, hb.w * 0.14) : fw * 0.28;
      const hairX0 = hb ? hb.x0 - hairExtra : sb.x0;
      const hairX1 = hb ? hb.x1 + hairExtra : sb.x1;
      bx0 = Math.min(sb.x0 - shoulderPad, hairX0, b.x0 - fw * 0.22);
      bx1 = Math.max(sb.x1 + shoulderPad, hairX1, b.x1 + fw * 0.22);
    }
  } else {
    // 无自动识别（纯手涂蓝区）时的保守兜底
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    const refH = Math.min(bh, bw * 1.45);
    bx0 = b.x0 - Math.round(bw * Math.max(0.35, padPct + 0.22));
    bx1 = b.x1 + Math.round(bw * Math.max(0.35, padPct + 0.22));
    by0 = b.y0 - Math.round(refH * Math.max(0.24, padPct + 0.12));
    by1 = b.y0 + Math.round(Math.max(bh + refH * 0.35, refH * 2.15));
  }

  let w = Math.max(64, bx1 - bx0), h = Math.max(64, by1 - by0);
  const cx = (bx0 + bx1) / 2;
  // 垂直定位偏向保持顶部留白，避免比例扩高时全往上跑或全往下掉
  const topAnchor = by0;
  const r = +$('#selRatio').value;
  if (r) {
    if (w / h < r) w = h * r;
    else h = w / r;
  }
  w = Math.round(w); h = Math.round(h);
  let x = Math.round(cx - w / 2);
  let y = Math.round(topAnchor + ((by1 - by0) - h) * 0.35);
  x = w <= S.W ? Math.min(Math.max(0, x), S.W - w) : Math.round((S.W - w) / 2);
  y = h <= S.H ? Math.min(Math.max(0, y), S.H - h) : Math.round((S.H - h) / 2);
  return { x, y, w, h };
}

// 校准头有效键：底图、框、目标模特、换头范围任一变化，自动清空旧校准头防止错用
function headCalibKey() {
  return `${photoId()}|${curId() || ''}|${HS.scope}|${S.rect ? [S.rect.x, S.rect.y, S.rect.w, S.rect.h].join(',') : ''}|${S.prods.length}`;
}

function clearCalibs() {
  HS.calibs.forEach(c => { try { URL.revokeObjectURL(c.url); } catch {} });
  HS.calibs = [];
  HS.calibSel = -1;
  HS.calibKey = '';
  renderCalibBox();
}

function activeCalib() {
  if (!isHeadMode() || !HS.twoStep) return null;
  if (HS.calibKey !== headCalibKey()) return null;
  if (HS.calibSel < 0 || !HS.calibs[HS.calibSel]) return null;
  return HS.calibs[HS.calibSel];
}

// 采样参考图边缘平均底色，用于大头特写柔和外扩留白，避免突兀纯白边框
function edgeMeanColor(canvas) {
  const c = mk(32, 32), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(canvas, 0, 0, 32, 32);
  const d = x.getImageData(0, 0, 32, 32).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let j = 0; j < 32; j++) {
    for (let i = 0; i < 32; i++) {
      if (i > 2 && i < 29 && j > 2 && j < 29) continue;
      const k = (j * 32 + i) * 4;
      r += d[k]; g += d[k + 1]; b += d[k + 2]; n++;
    }
  }
  return n ? `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})` : 'rgb(218,214,210)';
}

// 纯本地 SegFormer 同尺度头肩适配：
// - 全身/半身参考图 -> 裁成带完整双肩的中近景头肩照（裸脸高度占 ~30%，不再裁成 50% 超级大头照诱导 AI 画大头）
// - 怼脸贴边大头特写 -> 四周按边缘底色柔和外扩留白，把人脸占比压回 ~32%，消除近焦大头放大效应
async function extractHeadRef(blob) {
  if (!HS.autoCropRef || hosted) return { src: blob, cropped: false, padded: false, label: '' };
  if (HS.refCropCache.has(blob)) return HS.refCropCache.get(blob);
  try {
    if (!segmenter) await loadModel();
    if (!segmenter) return { src: blob, cropped: false, padded: false, label: '' };
    const orig = await blobToCanvas(blob);
    const W = orig.width, H = orig.height;
    const sc = Math.min(1, 768 / Math.max(W, H));
    const tmp = mk(Math.round(W * sc), Math.round(H * sc));
    tmp.getContext('2d').drawImage(orig, 0, 0, tmp.width, tmp.height);
    const url = URL.createObjectURL(await toBlob(tmp, 'image/png'));
    let out;
    try { out = await segmenter(url); } finally { URL.revokeObjectURL(url); }

    // 合并 Face/Sunglasses 计算真实裸脸高度（同样抗低领胸口污染），并记录 Hair/Hat 外接框
    const faceP = out.find(p => p.label === 'Face');
    if (!faceP) {
      const res = { src: blob, cropped: false, padded: false, label: '' };
      HS.refCropCache.set(blob, res);
      return res;
    }
    const fm = faceP.mask;
    const prof = analyzeFaceProfileFromMask(fm.data, fm.width, fm.height, fm.channels || 1);
    if (!prof) {
      const res = { src: blob, cropped: false, padded: false, label: '' };
      HS.refCropCache.set(blob, res);
      return res;
    }

    const sx = W / fm.width, sy = H / fm.height;
    const fx0 = prof.fx0 * sx, fx1 = (prof.fx1 + 1) * sx;
    const fy0 = prof.fy0 * sy, fy1 = (prof.chinY + 1) * sy;
    const fw = Math.max(16, fx1 - fx0), fh = Math.max(16, fy1 - fy0);
    const fcx = (fx0 + fx1) / 2;

    // 读取 Hair/Hat 顶部，避免裁切掉参考模特的发型顶部
    let hairTop = fy0, hairX0 = fx0, hairX1 = fx1;
    for (const p of out) {
      if (p.label !== 'Hair' && p.label !== 'Hat') continue;
      const m = p.mask, mw = m.width, mh = m.height, ch = m.channels || 1, data = m.data;
      const hsx = W / mw, hsy = H / mh;
      for (let j = 0; j < mh; j++) {
        for (let i = 0; i < mw; i++) {
          if (data[(j * mw + i) * ch] > 127) {
            const px = i * hsx, py = j * hsy;
            if (py < hairTop) hairTop = py;
            if (px < hairX0) hairX0 = px;
            if (px > hairX1) hairX1 = px;
          }
        }
      }
    }

    const faceHRatio = fh / Math.max(1, H);
    const faceWRatio = fw / Math.max(1, W);

    // 情况 A：原本就是合理的头肩中近景（脸高 21%~40% 且脸宽不超过 42%）-> 直接用原图，保留原生头肩比
    if (faceHRatio >= 0.21 && faceHRatio <= 0.40 && faceWRatio <= 0.42) {
      const res = { src: blob, cropped: false, padded: false, label: '' };
      HS.refCropCache.set(blob, res);
      return res;
    }

    // 情况 B：怼脸超大特写（脸高 > 40% 或脸宽 > 42%）-> 四周柔和外扩中性底色留白，压回 ~32% 脸高占比防大头诱导
    if (faceHRatio > 0.40 || faceWRatio > 0.42) {
      const targetH = Math.max(H, Math.round(fh / 0.32));
      const targetW = Math.max(W, Math.round(Math.max(targetH * 0.75, fw / 0.30)));
      const padC = mk(targetW, targetH), px = padC.getContext('2d');
      px.fillStyle = edgeMeanColor(orig);
      px.fillRect(0, 0, targetW, targetH);
      const dx = Math.round((targetW - W) / 2);
      const dy = Math.round(Math.max(0, Math.min(targetH - H, targetH * 0.14 - fy0 * 0.25)));
      px.drawImage(orig, dx, dy);
      const thumb = mk(240, Math.round(240 * targetH / targetW));
      thumb.getContext('2d').drawImage(padC, 0, 0, thumb.width, thumb.height);
      const res = { src: padC, url: thumb.toDataURL('image/jpeg', 0.86), cropped: false, padded: true, label: '已柔和留白防大头' };
      HS.refCropCache.set(blob, res);
      return res;
    }

    // 情况 C：全身/半身照（脸高 < 21%）-> 裁成带完整头肩比例的中近景（目标脸高约占 ~30%，留双肩）
    const targetH = Math.min(H, Math.round(fh / 0.30));
    const targetW = Math.min(W, Math.round(Math.max(targetH * 0.75, (hairX1 - hairX0) * 1.25, fw * 2.6)));
    const topRoom = Math.max(fh * 0.42, (fy0 - hairTop) + fh * 0.26);
    let cy0 = Math.round(fy0 - topRoom);
    let cx0 = Math.round(fcx - targetW / 2);
    cx0 = Math.max(0, Math.min(W - targetW, cx0));
    cy0 = Math.max(0, Math.min(H - targetH, cy0));
    const cw = Math.max(64, Math.min(W - cx0, targetW));
    const ch = Math.max(64, Math.min(H - cy0, targetH));

    const cropC = mk(cw, ch);
    cropC.getContext('2d').drawImage(orig, cx0, cy0, cw, ch, 0, 0, cw, ch);
    const thumb = mk(240, Math.round(240 * ch / cw));
    thumb.getContext('2d').drawImage(cropC, 0, 0, thumb.width, thumb.height);
    const res = { src: cropC, url: thumb.toDataURL('image/jpeg', 0.86), cropped: true, padded: false, label: '已适配头肩比例' };
    HS.refCropCache.set(blob, res);
    return res;
  } catch (e) {
    console.warn('自动适配参考图头肩比例失败，改用原参考图', e);
    return { src: blob, cropped: false, padded: false, label: '' };
  }
}

// 生成当前底图的量化比例锚点与防大头强约束文案（供通用模板与 AI 倒推共用）
function headScaleGuardText() {
  const geo = analyzeHeadGeometry();
  const faceOnly = HS.scope === 'face';
  const parts = [];

  if (geo && S.rect && S.rect.w > 0 && S.rect.h > 0) {
    const faceWPct = Math.round(geo.faceBox.w / S.rect.w * 100);
    const faceHPct = Math.round(geo.faceBox.h / S.rect.h * 100);
    const faceToSh = Math.round(geo.faceToShoulder * 100);
    parts.push(`量化尺寸锚点：图1中人物原裸脸宽度约占双肩宽度的 ${faceToSh}%，裸脸高度仅占当前画幅高度的 ${faceHPct}%（宽约占 ${faceWPct}%）。新脸的颧骨宽度、两眼瞳距、额头高度与下巴尖位置必须严格与图1原裸脸保持 1:1 一致，严禁放大成大头娃娃比例。`);
  } else {
    parts.push('严格锁定尺寸锚点：新脸的颧骨宽度、两眼瞳距、额头高度与下巴尖位置必须与图1原裸脸保持 1:1 一致，严禁放大头部形成大头娃娃比例。');
  }

  if (faceOnly) {
    parts.push('【仅换脸严禁扩脸】必须完整保留图1原本头发的轮廓、发色、发量、发际线以及两侧垂发对脸颊与耳朵的自然遮挡关系；绝不能把图1原有的头发往外推开来硬塞一张更大的脸，也绝不带入参考图的发型、发色或刘海。');
  } else if (geo && geo.bigHair) {
    parts.push('【防大头特别警告】图1原人物拥有较蓬松宽大的头发，其外轮廓远大于真实头颅。替换新头时，绝对禁止把图1原头发外缘当成新头颅的大小基准！若新模特是贴头皮、盘发或较利落发型，多出来的旧头发区域必须彻底清理并还原为干净的原背景与肩颈线条，绝不能把新脸画大去填补原头发腾出的空位。');
  }

  if (HS.shrinkBoost > 0) {
    const pct = HS.shrinkBoost === 1 ? '10%~14%' : '16%~20%';
    parts.push(`【强制收小头型纠偏】此前版本出现头部偏大的问题，本次生成必须将新人物的整个头颅与五官尺寸收小约 ${pct}，略微收窄太阳穴与颧骨宽度、适当上提下巴尖位置，使新头相比图1双肩显得清秀协调、绝不显头大。`);
  }
  return parts.join('\n\n');
}

// 换头通用提示词模板（支持直换与带校准头第 2 步融合）
function headAutoPrompt(it = cur(), withCalib = !!activeCalib()) {
  const items = it ? it.items : [];
  if (!items.length) return '';
  const name = ((it && it.name) || '').trim() || '目标模特';
  const faceOnly = HS.scope === 'face';
  const lines = [];
  if (withCalib) {
    const rawRefs = items.map((_, i) => `图${i + 3}`).join('、');
    lines.push(
      `以图1人物照片为唯一底图，将图1人物的${faceOnly ? '面部五官与脸型（完整保留原发型）' : '完整头部（面部与发型）'}无缝替换为图2中已校准好角度与尺寸的${name}` + (rawRefs ? `，并参照${rawRefs}还原真实五官骨相与肤质` : '') + '。严格保持图1原始构图、头身比例、身体姿势、颈部粗细、衣领以下全部服装、配饰、背景、整体色调和曝光完全不变。',
      '',
      '参考图分工：',
      '',
      '图1决定唯一底图构图、原裸脸像素大小与位置、双肩宽度参照、颈部粗细、衣领与全部服装、姿势、背景、光源方向、曝光和画质颗粒。',
      '',
      `图2提供已经与图1对齐角度、头寸大小与光影的新模特${faceOnly ? '面部' : '头部'}结构与神态，作为本次换头的直接对齐基准。`,
      ''
    );
    if (rawRefs) lines.push(`${rawRefs}仅补充目标模特的真实五官特征与肤质质感，不得采用其中的头身占比、背景、衣着、姿势或棚拍平光。`, '');
  } else {
    const allRefs = items.map((_, i) => `图${i + 2}`).join('、');
    lines.push(
      `以图1人物照片为唯一底图，将图1人物的${faceOnly ? '面部五官与脸型（完整保留原发型）' : '完整头部（面部与发型）'}无缝替换为${allRefs}中的${name}。严格保持图1原始构图、镜头视角、原裸脸尺寸与头身比例、头部朝向角度、颈部粗细、身体姿势、全部服装、背景、整体色调和曝光不变。`,
      '',
      '参考图分工：',
      '',
      '图1决定画面构图、原裸脸像素位置与精确大小、双肩宽度比例、头部朝向与仰俯角、颈部粗细与连接、衣领及以下全部服装、背景、光源方向和胶片质感。',
      '',
      `${allRefs}仅提供目标模特的五官特征、脸型骨相与神态肤质${faceOnly ? '（严禁采用其发型、发色、刘海或发际线）' : '及发型发色'}；不得将${allRefs}的大头特写画面占比、头部朝向、背景、服装或棚拍打光带入图1。`,
      ''
    );
  }
  lines.push(
    '头身比例与姿态锁定：',
    '',
    headScaleGuardText(),
    '',
    faceOnly
      ? '在图1原有发际线、鬓角与两侧垂发的自然遮挡边界内替换面部五官与脸型，严格服从图1原本的转头角度、仰俯角与视线方向；发丝压在额头与脸颊上的细微投影必须保持连贯真实。'
      : '将图1人物头部替换为目标模特的面部与发型，头位、转头角度、仰俯角和视线方向严格贴合图1原人物。严格保持图1原有的颈部粗细与左右边缘线条，严禁把脖子画细或拉长；新发丝在肩部、锁骨与衣领处自然过渡，旧头发残留彻底清理干净为原背景。',
    '',
    '光照、肤色与画质融合：',
    '',
    '以图1原始环境光为唯一依据，完整复刻图1的光源方向、明暗反差强度、边缘轮廓光、鼻影、下颌投影及颈部接触阴影。面部肤色、色温、亮度和肌肤纹理自然衔接图1颈部与锁骨露肤区域，绝不给脸部加独立棚拍柔光、提亮或过度磨皮，避免头显得比身体更亮更锐而像贴纸浮在身前。匹配图1的景深、清晰度、噪点与胶片颗粒。',
    '',
    '严禁改动的区域：',
    '',
    faceOnly
      ? '图1原有全部头发（发型轮廓、发色、飘散碎发）、脖子下方与锁骨胸口皮肤、衣领以下全部服装、双肩、手臂及全部背景保持原样不动。'
      : '锁骨及胸口原有皮肤质感、衣领以下所有服装款式、肩带、面料纹理、褶皱、配饰、双肩、手臂及未受旧头发遮挡的原始背景保持原样不动。',
    '',
    '输出图1的完整画面，保持原始长宽比、人物大小和画面位置，满版无边框，不裁切、不扩图、不轻微放大或平移画面，不添加文字、水印或白条。'
  );
  return lines.join('\n');
}

// 换头视觉分析提示词指令（供 Gemini Flash 倒推）
const HEAD_INFER_SAMPLE = `以图1人物照片为唯一底图，将图1人物的完整头部无缝替换为图2中的亚裔女模特。严格保持图1原始构图、原裸脸尺寸、头身比例、头部朝向、颈部粗细、颈部以下全部服装、背景、整体色调和曝光不变。

参考图分工：

图1决定唯一底图构图、原裸脸像素大小与双肩比例、微向右偏约25度并轻微低头的朝向、原始颈部粗细、锁骨与衣领结构、服装纹理、背景、自然窗光方向和胶片颗粒质感。

图2仅提供目标模特的鹅蛋脸型、柔和眉眼、自然唇形、清透淡妆及黑棕色微卷中长发特征，不采用图2的正面角度、大头画面占比、棚拍背景或均匀补光。

头身比例与姿态锁定：

严格按照图1内部原本的裸脸骨骼宽度、眼距和下巴高度1:1原位替换，绝不借用原图蓬松发型的外轮廓把新头画大，也绝不把原脖子画细拉长。按图1原本向右偏转的半侧面透视重绘目标模特五官，视线自然落在原方向。黑棕色微卷中长发自然垂落于肩侧，与图1米白色针织领口衔接自然，旧发丝彻底清理干净。

光照、肤色与画质融合：

严格服从图1左侧来的硬质自然光与暗部反差，保留脸颊右侧阴影与耳廓边缘轮廓光，在下颌下方、颈窝与衣领边缘形成自然接触阴影。面部肤色、亮度、反差与图1颈部及锁骨完全一致，保留自然肌肤纹理与轻微胶片颗粒，绝不假面磨皮或让脸部比身体异常发亮锐利。

严禁改动的区域：

锁骨与胸口皮肤纹理、米白色针织开衫领口、面料纹理、纽扣、双肩线条、手臂与室内浅灰背景像素级保持不变。

输出图1的完整画面，保持原始长宽比、人物大小和画面位置，满版无边框，不裁切、不扩图、不缩放平移画面，不添加文字、水印或白条。`;

function headInferInstruction(it = cur(), withCalib = !!activeCalib()) {
  const name = ((it && it.name) || '').trim();
  const faceOnly = HS.scope === 'face';
  const roleDesc = withCalib
    ? [`图2 = 已校准角度与比例的新模特头部主参考`, ...(it ? it.items : []).map((p, i) => `图${i + 3} = 目标模特原始${HEAD_ROLE[p.role] || '参考图'}`)].join('；')
    : (it ? it.items : []).map((p, i) => `图${i + 2} = 目标模特${HEAD_ROLE[p.role] || '参考图'}`).join('；');
  const scaleGuard = headScaleGuardText();
  return `你是商业人像与服装电商的 AI 换头提示词专家。请仔细观察上面的图片，为图像编辑模型 Nano Banana 写一段中文换头提示词。

图片编号：图1 = 需要换头的底图人物头肩照片；${roleDesc}。${name ? `目标模特名称：${name}。` : ''}
换头范围：${faceOnly ? '【仅换脸保留原发型】必须 100% 保留图1原本的发型、发色、发际线与两侧垂发遮挡关系，仅替换被头发围住的裸脸五官与脸型，绝不带入参考图发型。' : '【换整个头】连同目标模特的面部五官、脸型与发型一起替换，自然衔接图1脖子与衣领，并彻底清理原图多余飘发。'}

系统实测比例约束（必须原样融入提示词的「头身比例与姿态锁定」段落中，不可删弱）：
${scaleGuard}

写作要求：
1. 仔细观察图1：准确描述原人物的头部朝向（正面/左右偏转约多少度/仰俯角）、视线方向、裸脸相对双肩的小巧比例、原头发形态（是否蓬松/飘逸/遮挡脸颊）、颈部粗细与领口款式、具体光源方向与明暗反差/轮廓光强弱、肤色冷暖与画质颗粒感。
2. 仔细观察目标模特参考图：准确描述其脸型骨相、眉眼鼻唇特征、神态、妆容肤质${faceOnly ? '（注意：不要描述参考图发型，避免模型把参考图发型画进去）' : '以及发型发色发质'}，不编造图中没有的配饰。
3. 重点防“大头娃娃”与“贴纸感”：明确区分图1的「裸脸骨骼」与「蓬松头发外轮廓」，禁止放大新脸去填补原发型空间，禁止画细原脖子，禁止给新脸套用参考图棚拍平光或提亮磨皮；必须明写输出图1完整画面且不做整体缩放或位移。
4. 完全按照下面【格式样例】的段落结构和语气来写：开头总述 → 参考图分工 → 头身比例与姿态锁定 → 光照、肤色与画质融合 → 严禁改动的区域 → 输出要求。
5. 图片编号必须与上面一致，只输出提示词正文，不要前言、解释或 Markdown 符号。

【格式样例】（仅供参考结构，内容必须按本次图片重写）
${HEAD_INFER_SAMPLE}`;
}

// 两步精修第 1 步：保留图1原始双肩、颈部与强光环境作为空间和比例锚点，生成同角度同尺寸校准稿
function headCalibPrompt(it = cur()) {
  const items = it ? it.items : [];
  const name = ((it && it.name) || '').trim() || '目标模特';
  const refsStr = items.map((_, i) => `图${i + 2}`).join('、');
  const faceOnly = HS.scope === 'face';
  return `这是一项「头部角度、比例与光影校准」任务：请直接以图1的头肩构图、双肩宽度、颈部粗细与原始环境光影为空间锚点，把图1人物的${faceOnly ? '面部五官与脸型（完整保留图1原发型）' : '头部（面部与发型）'}按 1:1 原裸脸尺寸精准重绘为${refsStr}中的${name}，供下一步精修对齐使用。

参考图分工：
- 图1提供绝对空间、比例与光影锚点：必须完整保留图1的双肩轮廓、衣领、背景环境、主光源方向、明暗反差与轮廓光，严格对齐图1原裸脸的精确大小、位置、转头角度、仰俯角和视线方向。
- ${refsStr}提供唯一人物身份：高度还原该模特的真实五官、脸型骨相与神态肤质${faceOnly ? '（严禁采用其发型发色，完整保留图1原有发型）' : '及发型发色质感'}；不得带入其大头画面占比或棚拍平光。

硬性约束：
${headScaleGuardText()}
1. 生成人物的五官身份必须与${refsStr}高度一致，不能变脸。
2. 严禁替换成纯色棚拍背景或裁切双肩，必须完整保留图1原构图、双肩与原始光影反差，方便肉眼核验头身比并无缝衔接第 2 步。
3. 满版无边框，不缩放平移图1画面，不添加文字或水印。`;
}

// 一键「头偏大？收小重抽」：自动提高收小纠偏档位并立刻重抽
function rerunHeadSmaller() {
  if (!isHeadMode() || running) return;
  HS.shrinkBoost = HS.shrinkBoost < 2 ? HS.shrinkBoost + 1 : 2;
  const pct = HS.shrinkBoost === 1 ? '10%~14%' : '16%~20%';
  const boostBlock = `\n\n【强制收小头型纠偏】上一版生成的新头相对肩膀明显偏大，本次必须将新人物整个头颅、颧骨宽度与五官尺寸整体收小约 ${pct}，严格收回到图1原裸脸骨骼轮廓内，绝不借用原蓬松头发外框撑大头型，并保持图1原有颈部粗细不变。`;
  const curTxt = $('#prompt').value.trim();
  if (curTxt) {
    // 替换已有纠偏段或追加在末尾，不重复叠罗汉
    const cleaned = curTxt.replace(/\n*【强制收小头型纠偏】[\s\S]*?(?=\n\n|$)/g, '').trim();
    $('#prompt').value = cleaned + boostBlock;
    promptDirty = true;
  } else {
    promptDirty = false;
    S.promptKey = '';
  }
  updateHeadStep4UI();
  goStep(4);
  status(`已开启「收小头型 ${pct}」纠偏，正在重新生成…`);
  runGo();
}

// 执行两步精修第 1 步：生成同角度校准头
async function runHeadCalib() {
  if (running) return;
  const cfg = apiCfg(), err = $('#genErr');
  if (hosted) { apiHint(); return; }
  if (!cfg.key) { apiHint(); $('#quickKey').focus(); err.hidden = false; err.textContent = '先在上面粘贴 API Key。'; return; }
  if (!S.crop) doCrop();
  if (!S.crop) { status('请先完成第 3 步确认头部区域', true); return; }

  running = true; err.hidden = true;
  const btn = $('#btnGo'); btn.textContent = '取消生成'; btn.classList.remove('pri');
  $('#stages').hidden = false;
  ['infer', 'gen', 'paste'].forEach(k => stage(k, ''));
  stage('infer', 'doing', '准备参考图（同比例头肩适配）');
  stage('gen', '', '第 1 步：生成同角度同比例校准头');
  stage('paste', '', '等待你挑选校准头');
  $('#liveBox').hidden = false; $('#log').innerHTML = '';
  let tick = 0;
  try {
    const parts = await productParts(true, cur(), S.crop, { skipCalib: true });
    const prompt = headCalibPrompt(cur());
    $('#livePrompt').textContent = prompt;
    parts.push({ text: prompt });
    stage('infer', 'done', '参考图与头肩比例模板已就绪');

    const n = Math.min(2, +segVal('gcount')); // 校准头最多 2 张，帮用户省钱
    const g = genRatio(), size = segVal('gsize') === '4K' ? '2K' : segVal('gsize'), t0 = Date.now();
    const st = Array.from({ length: n }, () => ({ phase: '准备', line: null }));
    const label = () => {
      const sec = Math.round((Date.now() - t0) / 1000);
      const p = (st.find(x => x.phase !== '完成') || st[0]).phase;
      stage('gen', 'doing', `生成校准头 ${n > 1 ? `${st.filter(x => x.phase === '完成').length}/${n} 张 · ` : ''}${p} · ${sec} 秒`);
    };
    stage('gen', 'doing', `第 1 步：生成 ${n} 张同角度校准头`);
    tick = setInterval(label, 1000);
    const one = i => callModel(parts, cfg, g.ratio, size, (ev, d) => {
      const s0 = st[i], tag = n > 1 ? `校准头 ${i + 1}：` : '校准头：';
      if (ev === 'start') s0.phase = '上传中', s0.line = log(`${tag}开始上传（${parts.length / 2 | 0} 张图，${mb(d.size)}，${g.ratio} · ${size}）`);
      if (ev === 'up') { s0.phase = `上传 ${Math.round(d.loaded / d.total * 100)}%`; s0.line.set(`${tag}上传中 ${mb(d.loaded)} / ${mb(d.total)}`); }
      if (ev === 'sent') { s0.phase = 'AI 校准角度与比例中'; s0.line.set(`${tag}上传完成（${d.sec.toFixed(1)} 秒），正在按底图头肩比例校准新头…`); }
      if (ev === 'headers') { s0.phase = '接收图片'; log(`${tag}生成完成（${d.sec.toFixed(1)} 秒），接收中`); }
      if (ev === 'down') s0.phase = `接收 ${mb(d.loaded)}`;
      if (ev === 'done') { s0.phase = '完成'; log(`${tag}收到校准头（${mb(d.bytes)}），用时 ${d.sec.toFixed(1)} 秒`, 'ok'); }
      label();
    }, 'calib').catch(e => { if (!e.cancel) log(`校准头失败：${e.message}`, 'warn'); st[i].phase = '完成'; throw e; });

    const out = await Promise.allSettled(Array.from({ length: n }, (_, i) => one(i)));
    clearInterval(tick);
    const ok = out.filter(o => o.status === 'fulfilled').map(o => o.value);
    if (!ok.length) throw out.find(o => o.status === 'rejected').reason;

    const key = headCalibKey();
    if (HS.calibKey !== key) clearCalibs();
    HS.calibKey = key;
    const startIdx = HS.calibs.length;
    ok.forEach(b => HS.calibs.push({ blob: b, url: URL.createObjectURL(b) }));
    HS.calibSel = startIdx;
    // 校准头变化后允许重新分析/更新融合提示词
    promptDirty = false; S.promptKey = '';
    stage('gen', 'done', `已生成 ${ok.length} 张同角度校准头`);
    stage('paste', 'done', '选好比例最协调的一张，点下方按钮直接无缝上头');
    renderCalibBox();
    updateHeadStep4UI();
    status(`第 1 步完成：已生成 ${ok.length} 张同角度校准头，确认满意后点「开始无缝换头」`);
  } catch (e) {
    console.error(e); clearInterval(tick);
    $$('#stages li.doing').forEach(li => { li.className = e.cancel ? '' : 'fail'; });
    err.hidden = false; err.className = 'msg' + (e.cancel ? '' : ' warn');
    err.textContent = e.cancel ? '已取消校准。' : '校准头生成失败：' + (e.message || e);
  } finally {
    running = false; btn.disabled = false;
    updateHeadStep4UI();
    apiHint();
  }
}

function renderCalibBox() {
  const box = $('#calibBox');
  if (!box) return;
  const valid = isHeadMode() && HS.twoStep && HS.calibKey === headCalibKey() && HS.calibs.length > 0;
  box.hidden = !valid;
  if (!valid) return;
  $('#calibGrid').innerHTML = HS.calibs.map((c, i) =>
    `<button class="calib-card${i === HS.calibSel ? ' on' : ''}" data-ci="${i}" title="选择这张校准头用于第 2 步融合"><img src="${c.url}" alt="校准头 ${i + 1}"></button>`
  ).join('');
  $('#calibStatus').textContent = `已选第 ${HS.calibSel + 1} 张，点下方按钮即可无缝换上`;
}

function updateHeadStep4UI() {
  const head = isHeadMode();
  $('#headOptsCard').hidden = !head;
  $('#swHeadCalib').setAttribute('aria-checked', String(HS.twoStep));
  $('#swAutoHeadCrop').setAttribute('aria-checked', String(HS.autoCropRef));
  segSet('headscope', HS.scope);
  renderCalibBox();

  const shrinkBtn = $('#btnShrinkRetry');
  if (shrinkBtn) shrinkBtn.hidden = !head;
  const guideBtn = $('#btnShowGuide');
  if (guideBtn) guideBtn.hidden = !head;
  const hudGuideBtn = $('#btnRtGuide');
  if (hudGuideBtn) hudGuideBtn.hidden = !head;

  if (!running) {
    const btn = $('#btnGo');
    btn.classList.add('pri');
    if (!head) {
      btn.textContent = '开始生成';
    } else if (HS.twoStep) {
      btn.textContent = activeCalib() ? '第 2 步：用校准头无缝换头' : '第 1 步：先生成同角度校准头';
    } else {
      btn.textContent = HS.scope === 'face' ? '开始 AI 换脸（保原发型）' : '开始 AI 换头';
    }
  }
  $('#btnInfer').textContent = head ? '重新分析头部' : '重新分析衣服';
  genCostInfo();
}

// 切换工作模式（换衣服 <-> 换模特头）
function setWorkMode(mode) {
  if (mode === S.workMode) return;
  if (running || B.running) {
    segSet('workmode', S.workMode);
    status('正在生成中，请等这次完成或先停止再切换模式', true);
    return;
  }
  S.workMode = mode;
  segSet('workmode', mode);
  // 换头构图（宽双肩+飘发+头到胸口）天然接近 1:1；换衣（长身服装）默认 3:4
  const ratioEl = $('#selRatio');
  if (ratioEl) {
    ratioEl.value = mode === 'head' ? '1' : '0.75';
    ratioChips();
  }
  if (mode === 'head' && S.multi) {
    S.multi = false;
    $('#libMulti').classList.remove('on');
    $('#lib').classList.remove('multi');
    batchBarUI();
  }
  // 切换模式时清空上一次生成结果与缓存，避免衣服结果串到换头页
  Object.assign(S, { manual: null, rect: null, out: null, crop: null, cropURL: '', ai: null, alignedAI: null, alignInfo: '', result: null, cm: null, gens: [], genSel: -1, partsKey: null, promptKey: '' });
  promptDirty = false; $('#prompt').value = '';
  HS.shrinkBoost = 0;
  RT.showOverlay = false; RT.showGuide = false; RT.overlayC = null; RT.origC = null; RT.aiC = null; RT.dirty = false; RT.alignInfo = '';
  clearCalibs();
  if (S.orig) {
    applyParts();
    if (S.step === 6 || S.step > 3) goStep(cur() && S.prods.length ? 3 : 2);
  }
  applyModeTexts();
  detUI();
  renderLib();
  rtRefreshUI();
  updateHeadStep4UI();
  refresh();
  status(mode === 'head' ? '已切换到「换模特头」：自动锁定头肩比例，换完保护实拍衣服且不切飘发' : '已切换到「换衣服」：试衣后自动保护原图头部防崩脸');
}

function applyModeTexts() {
  const head = isHeadMode();
  const faceOnly = head && HS.scope === 'face';
  $('#step2Nav').textContent = head ? '选模特头' : '选衣服';
  $('#step4Nav').textContent = head ? 'AI 换头' : 'AI 试穿';
  $('#libToggle').textContent = head ? '我的模特头' : '我的衣服';
  $('#libTitle').textContent = head ? '我的模特头' : '我的衣服';
  $('#libMulti').hidden = head;
  $('#libDropTitle').textContent = head ? '拖到这里 = 新建一个模特头' : '拖到这里 = 新建一件衣服';
  $('#libDropSub').textContent = head ? '同一个模特可放正脸+侧脸多张图；拖到下方已有模特上 = 加参考图' : '同一件衣服的几张图请一起拖进来；拖到下面某件衣服上 = 给它加图';

  $('#step2Title').textContent = head ? '选一个目标模特头' : '选一件衣服';
  $('#step2Lead').textContent = head ? '在右边“我的模特头”里点一位模特。还没有？把模特人像拖进右边即可。' : '在右边“我的衣服”里点一件。还没有衣服？把衣服图片或整个文件夹拖进右边。';
  $('#step2Tip').innerHTML = head
    ? '支持传单张或<b>正脸 + 侧脸</b>多张参考图；不管传全身照还是大头自拍，系统都会自动适配成头肩中近景比例，防 AI 画成大头娃娃。'
    : '每件衣服最好有三张图：<b>白底图</b>（看款式）、<b>细节图</b>（看面料）、<b>fitting 图</b>（看上身效果）。只有一张白底图也能用。';

  $('#step3Title').textContent = head ? (faceOnly ? '确认要替换的脸部区域' : '确认要替换的头部区域') : '确认要换的区域';
  $('#step3Lead').innerHTML = head
    ? (faceOnly
      ? '照片上<b style="color:var(--blue)">蓝色</b>是要替换的脸（已自动截断胸口并避开原头发），白色框带出双肩比例作参照。'
      : '照片上<b style="color:var(--blue)">蓝色</b>是要换掉的头（已自动避开胸口与吊带），白色框精准框住头肩比例防大头。')
    : '照片上<b style="color:var(--blue)">蓝色</b>的部分会被换成新衣服。';
  $('#step3PartsCap').textContent = head ? '要替换的头部部位（已自动选好）' : '要换掉的部位（已按衣服类型自动选好）';
  $('#step3Hint').innerHTML = head
    ? '换头时白色框建议包住<b>头顶、完整双肩到胸口上沿</b>（不要拉到腰部，否则脸太小容易变大头）；第 5 步会自动锁死实拍衣服。'
    : '不准确？用照片下方的<b>画笔</b>涂上漏掉的地方，用<b>橡皮</b>擦掉多余的地方。蓝色不用很精确，大致盖住就行。';

  $('#step4Title').textContent = head ? (faceOnly ? 'AI 换脸（保留原发型）' : 'AI 换头') : 'AI 试穿';
  $('#step4Lead').textContent = head
    ? (faceOnly
      ? '已自动保护原图头发、背景与衣服，仅在原发际线内无缝替换面部五官与脸型。'
      : '已按真实裸脸与双肩比例自动锚定防大头；若参考头角度差很大，可开启下方「先校准角度」分两步精修。')
    : '点一下按钮，AI 会自动分析衣服、生成试穿效果，并贴回你的照片。';
  $('#btnOther').textContent = head ? '换个模特头' : '换件衣服';
  $('#galCloth').setAttribute('aria-label', head ? '按素材筛选' : '按衣服筛选');
  const prEl = $('#prompt');
  if (prEl) {
    prEl.placeholder = head
      ? '点「开始 AI 换头」时，AI 会先观察底图头肩与目标模特，自动把防大头换头提示词写在这里。也可以先点下面的「重新分析头部」提前看看。'
      : '点「开始生成」时，AI 会先看衣服图，自动把提示词写在这里。也可以先点下面的「重新分析衣服」提前看看。';
  }
}

// 绑定换头专属控件事件
$('[data-seg=workmode]').addEventListener('change', () => setWorkMode(segVal('workmode')));
$('[data-seg=headscope]').addEventListener('change', () => {
  HS.scope = segVal('headscope');
  HS.shrinkBoost = 0;
  clearCalibs();
  promptDirty = false; S.promptKey = '';
  if (isHeadMode() && S.orig) {
    S.manual = null;
    if (S.seg) applyParts();
    else { S.live = calcRect(); render(); }
    if (S.step >= 4 && S.live) {
      doCrop();
      if (S.tab === 'crop') fitView('crop');
    }
  }
  applyModeTexts();
  detUI();
  rtRefreshUI();
  updateHeadStep4UI();
  refresh();
  status(HS.scope === 'face'
    ? '已设为「仅换脸」：自动锁死原图头发与背景，仅在原发际线内换脸'
    : '已设为「换整个头」：替换面部与发型，自动清理旧飘发不留残影');
});
$('#swAutoHeadCrop').onclick = () => {
  HS.autoCropRef = !HS.autoCropRef;
  updateHeadStep4UI();
  updatePair();
};
$('#swHeadCalib').onclick = () => {
  HS.twoStep = !HS.twoStep;
  updateHeadStep4UI();
  status(HS.twoStep ? '已开启「先校准角度（两步精修）」：保留双肩和原光影先出对齐稿，再无缝换上' : '已切回「一步无缝换头」（更快省一半费）');
};
$('#calibGrid').addEventListener('click', e => {
  const b = e.target.closest('[data-ci]'); if (!b) return;
  HS.calibSel = +b.dataset.ci;
  promptDirty = false; S.promptKey = '';
  renderCalibBox();
  updateHeadStep4UI();
});
$('#btnRecalib').onclick = () => { if (!running) runHeadCalib(); };
$('#btnClearCalib').onclick = () => { clearCalibs(); promptDirty = false; S.promptKey = ''; updateHeadStep4UI(); status('已清除校准头，可重新校准或关掉开关直接一步换头'); };
$('#btnCalibPreview').onclick = () => {
  const c = activeCalib(); if (!c) return;
  const list = HS.calibs.map((x, idx) => ({
    title: `${curName() || '模特头'} · 校准头 ${idx + 1}`,
    sub: '左图底图局部 · 右图校准后同角度新头',
    resURL: x.url, res: x.blob, patch: null,
    W: S.crop ? S.crop.width : S.W, H: S.crop ? S.crop.height : S.H,
    orig: async () => S.cropURL || curOrigURL(),
  }));
  showViewer(list, HS.calibSel, 'calib');
};
const btnShrink = $('#btnShrinkRetry');
if (btnShrink) btnShrink.onclick = rerunHeadSmaller;
