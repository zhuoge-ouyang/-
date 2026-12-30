// 画册只使用浏览器里的成片副本。预览画布也是导出的原稿，不给原图和作品库写入内容。
function syncLookbookSelection() {
  let button = $('#galBook');
  if (!button) {
    button = document.createElement('button');
    button.id = 'galBook';
    button.className = 'btn sm';
    button.setAttribute('aria-haspopup', 'dialog');
    $('#galPick').before(button);
    button.onclick = () => {
      const byId = new Map(G.all.map(photo => [photo.id, photo]));
      const photos = G.picking ? [...G.sel].map(id => byId.get(id)) : [];
      openLookbook(photos);
    };
  }
  const n = G.picking ? G.sel.size : 0;
  button.textContent = n ? `排画册（${n}）` : '排画册';
  button.title = n ? '按选中顺序排成一页画册' : '从电脑选照片，或先在作品中多选';
}
syncLookbookSelection();

function openLookbook(files = []) {
  // close 事件由浏览器异步派发。立即重开时，允许新实例先接管入口。
  const previous = $('#lookbook');
  if (previous?.open) return;
  previous?.remove();
  const limit = 10, width = 1440, height = 1920, pad = 60, gap = 24;
  const dialog = document.createElement('dialog');
  dialog.id = 'lookbook';
  dialog.setAttribute('aria-labelledby', 'bookTitle');
  dialog.innerHTML = `
    <div class="bk-head">
      <h2 id="bookTitle">画册排版</h2>
      <span>3∶4　1440 × 1920</span>
      <button id="bookExport" class="btn pri" disabled>导出 JPG</button>
      <button id="bookClose" class="btn" aria-label="关闭画册">×</button>
    </div>
    <div class="bk-body">
      <div class="bk-stage">
        <canvas id="bookCanvas" width="${width}" height="${height}" aria-label="画册整页预览" hidden></canvas>
        <button id="bookDrop">
          <svg viewBox="0 0 108 144" fill="currentColor" aria-hidden="true">
            <rect width="70" height="144" rx="3"/><rect x="76" width="32" height="44" rx="3"/>
            <rect x="76" y="50" width="32" height="44" rx="3"/><rect x="76" y="100" width="32" height="44" rx="3"/>
          </svg>
          <b>把照片拖到这里</b><span>或点此选择照片</span>
        </button>
      </div>
      <div class="bk-controls">
        <div class="bk-row"><h3>照片 <small id="bookCount"></small></h3>
          <button class="btn sm" id="bookAdd">选择照片</button>
          <input type="file" id="bookFiles" multiple hidden accept="image/jpeg,image/png,image/webp,image/avif">
        </div>
        <p id="bookMsg" role="status"></p>
        <div id="bookEmpty">
          <p>用同款的近景和不同角度的全身照，排成一页暖白底画册。</p>
          <dl><dt>2 张</dt><dd>双人并排</dd><dt>4 张</dt><dd>一大三小</dd>
            <dt>9 张</dt><dd>九宫格</dd><dt>10 张</dt><dd>双排陈列</dd></dl>
        </div>
        <fieldset id="bookEdit" hidden>
          <div id="bookThumbs" role="group" aria-label="选择要调整的照片"></div>
          <div class="bk-row"><h3>版式</h3></div>
          <div id="bookLayouts" role="group" aria-label="画册版式"></div>
          <div class="bk-row"><h3 id="bookCaption"></h3><button class="btn link" id="bookRemove">移出画册</button></div>
          <div class="bk-row bk-order">
            <button class="btn sm" id="bookMain">设为主图</button><button class="btn sm" id="bookPrev">前移</button>
            <button class="btn sm" id="bookNext">后移</button>
          </div>
          <div class="bk-fit" role="group" aria-label="所选照片的显示方式">
            <button id="bookFit">保留全图</button><button id="bookFill">铺满裁切</button>
          </div>
          <label id="bookFocusLabel" hidden><span></span><input id="bookFocus" type="range" min="0" max="100" step="1"></label>
        </fieldset>
        <p class="bk-hint">只在本机排版，原图保持不变。关闭前请先导出。</p>
      </div>
    </div>`;
  document.body.appendChild(dialog);
  const ui = id => dialog.querySelector('#book' + id);
  const page = ui('Canvas'), ctx = page.getContext('2d', { alpha: false });
  const photos = [];
  let current = 0, layout = '', busy = false;

  // 先确定画格。双排奇数张时，数量较少的一排保持列宽并居中。
  function blocks(type, n) {
    const w = width - 2 * pad, h = height - 2 * pad;
    if (type === 'hero') {
      const main = (w - gap) * 2 / 3, step = (h + gap) / (n - 1);
      return [[pad, pad, main, h], ...Array.from({ length: n - 1 }, (_, i) =>
        [pad + main + gap, pad + i * step, w - main - gap, step - gap])];
    }
    const rows = type === 'one' ? 1 : type === 'two' ? 2 : 3;
    const columns = Math.ceil(n / rows), dx = (w + gap) / columns, dy = (h + gap) / rows;
    const rects = [];
    for (let i = 0; i < rows; i++) {
      const count = Math.floor(n / rows) + (i < n % rows ? 1 : 0);
      for (let j = 0; j < count; j++)
        rects.push([pad + (j + (columns - count) / 2) * dx, pad + i * dy, dx - gap, dy - gap]);
    }
    return rects;
  }

  // 折页只改变相册纸张。保留四周的纸边，不让折线压过人像。
  function foldedBlocks() {
    const columns = photos.length / 2, dx = (width - 2 * pad) / columns;
    const dy = Math.min((height - 2 * pad) / 2 - pad / 2, dx * 1.5);
    const margin = Math.min(24, dx * .07), rects = [];
    for (let row = 0; row < 2; row++) {
      const y = row ? height / 2 + pad / 2 : height / 2 - pad / 2 - dy;
      const edge = i => y + (i % 2 ? -1 : 1) * margin / 2;
      ctx.save();
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 13;
      ctx.shadowColor = 'rgba(42,35,26,.16)';
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      for (let i = 0; i <= columns; i++) ctx.lineTo(pad + i * dx, edge(i));
      for (let i = columns; i >= 0; i--) ctx.lineTo(pad + i * dx, edge(i) + dy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      for (let i = 0; i < columns; i++) {
        const x = pad + i * dx;
        const gradient = ctx.createLinearGradient(x, 0, x + dx, 0);
        gradient.addColorStop(0, i % 2 ? '#fafafa' : '#e0dfdc');
        gradient.addColorStop(1, i % 2 ? '#eeedea' : '#fff');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(x, edge(i));
        ctx.lineTo(x + dx, edge(i + 1));
        ctx.lineTo(x + dx, edge(i + 1) + dy);
        ctx.lineTo(x, edge(i) + dy);
        ctx.closePath();
        ctx.fill();
        rects.push([x + margin, y + margin, dx - 2 * margin, dy - 2 * margin]);
      }
    }
    return rects;
  }

  function paint() {
    ctx.fillStyle = '#f5f4f2';
    ctx.fillRect(0, 0, width, height);
    if (!photos.length) return;
    ctx.imageSmoothingQuality = 'high';
    const rects = layout === 'fold' ? foldedBlocks() : blocks(layout, photos.length);
    photos.forEach(({ image, fill, focus }, i) => {
      const [x, y, w, h] = rects[i];
      const scale = (fill ? Math.max : Math.min)(w / image.width, h / image.height);
      const dw = image.width * scale, dh = image.height * scale, at = fill ? focus / 100 : .5;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.drawImage(image, x + (w - dw) * at, y + (h - dh) * at, dw, dh);
      ctx.restore();
      if (i === current) {
        ui('FocusLabel').hidden = !fill || Math.max(dw - w, dh - h) < 1;
        ui('FocusLabel').firstElementChild.textContent = dw - w > dh - h ? '左右取景' : '上下取景';
      }
    });
  }

  function note(message = '', error = false) {
    ui('Msg').textContent = message;
    ui('Msg').classList.toggle('warn', error);
  }

  function lock(on) {
    busy = on;
    ui('Edit').disabled = ui('Drop').disabled = on;
    ui('Export').disabled = on || !photos.length;
    ui('Add').disabled = on || photos.length === limit;
  }

  function update() {
    const photo = photos[current];
    note();
    lock(false);
    ui('Edit').hidden = page.hidden = !photo;
    ui('Empty').hidden = ui('Drop').hidden = !!photo;
    ui('Count').textContent = `${photos.length} / ${limit}`;
    ui('Add').textContent = photo ? '添加照片' : '选择照片';
    if (photo) {
      [...ui('Thumbs').children].forEach((button, i) => button.setAttribute('aria-pressed', i === current));
      [...ui('Layouts').children].forEach(button => button.setAttribute('aria-pressed', button.value === layout));
      ui('Caption').textContent = `第 ${current + 1} 张 · ${photo.name}`;
      ui('Caption').title = photo.name;
      ui('Main').textContent = layout === 'hero' ? '设为主图' : '移到首位';
      ui('Main').disabled = ui('Prev').disabled = current === 0;
      ui('Next').disabled = current === photos.length - 1;
      ui('Fit').setAttribute('aria-pressed', !photo.fill);
      ui('Fill').setAttribute('aria-pressed', photo.fill);
      ui('Focus').value = photo.focus;
      ui('Focus').style.setProperty('--p', photo.focus + '%');
    }
    paint();
  }

  function arrange() {
    const n = photos.length, options = [];
    if (n >= 3 && n <= 5) options.push(['hero', '一大' + '两三四'[n - 3] + '小']);
    if (n && n <= 4) options.push(['one', ['', '单幅', '双人并排', '三人并排', '四人并排'][n]]);
    if (n >= 4 && n !== 9) options.push(['two', '双排陈列']);
    if (n >= 6) options.push(['three', n === 9 ? '九宫格' : '三排陈列']);
    if (n >= 4 && n % 2 === 0) options.push(['fold', '双排折页']);
    layout = options[0]?.[0] || '';
    ui('Layouts').replaceChildren(...options.map(([type, name]) => {
      const button = document.createElement('button');
      button.value = type;
      button.textContent = name;
      button.onclick = () => { layout = type; update(); };
      return button;
    }));
    thumbnails();
  }

  function thumbnails() {
    ui('Thumbs').replaceChildren(...photos.map(({ thumb, name }, i) => {
      const button = document.createElement('button');
      button.title = name;
      button.setAttribute('aria-label', `第 ${i + 1} 张，${name}`);
      button.append(thumb);
      button.onclick = () => { current = i; update(); };
      return button;
    }));
    update();
  }

  function move(to) {
    photos.splice(to, 0, photos.splice(current, 1)[0]);
    current = to;
    thumbnails();
  }
  function release({ image, thumb }) {
    image.width = image.height = thumb.width = thumb.height = 0;
  }

  // 逐张解码，长边控制在印刷页尺寸以内。整批读完之前不改已有排版。
  async function add(batch) {
    const input = Array.from(batch);
    if (!dialog.open || busy || !input.length) return;
    if (input.length + photos.length > limit) {
      note(`每页最多 ${limit} 张。本次选择了 ${input.length} 张，尚未添加，请减少张数。`, true);
      return;
    }
    lock(true);
    const incoming = [];
    let name = '';
    try {
      for (const item of input) {
        name = item?.clothName || item?.name || `作品 ${incoming.length + 1}`;
        const blob = item?.res || item;
        if (!(blob instanceof Blob) || !blob.size || (blob.type && !/^image\/(jpeg|png|webp|avif)$/i.test(blob.type)))
          throw new Error('请选择有效的 JPG、PNG、WebP 或 AVIF 照片');
        note(`正在读取 ${incoming.length + 1} / ${input.length}`);
        const url = URL.createObjectURL(blob);
        try {
          const source = await loadImg(url);
          if (!dialog.open) return;
          const w = source.naturalWidth, h = source.naturalHeight;
          const scale = Math.min(1, height / Math.max(w, h));
          const image = mk(Math.round(w * scale), Math.round(h * scale));
          const thumb = mk(120, 160), k = Math.min(thumb.width / w, thumb.height / h);
          image.getContext('2d').drawImage(source, 0, 0, image.width, image.height);
          thumb.getContext('2d').drawImage(image, (thumb.width - w * k) / 2, (thumb.height - h * k) / 2, w * k, h * k);
          incoming.push({ image, thumb, name, fill: false, focus: 50 });
        } finally { URL.revokeObjectURL(url); }
      }
      photos.push(...incoming.splice(0));
      arrange();
    } catch (error) {
      note(`未能加入这批照片。「${name}」${error.message}。`, true);
    } finally {
      incoming.forEach(release);
      lock(false);
    }
  }

  ui('Main').onclick = () => move(0);
  ui('Prev').onclick = () => move(current - 1);
  ui('Next').onclick = () => move(current + 1);
  ui('Remove').onclick = () => {
    release(photos.splice(current, 1)[0]);
    current = Math.max(0, Math.min(current, photos.length - 1));
    arrange();
  };
  ui('Fit').onclick = () => { photos[current].fill = false; update(); };
  ui('Fill').onclick = () => { photos[current].fill = true; update(); };
  ui('Focus').oninput = () => { photos[current].focus = +ui('Focus').value; update(); };
  ui('Add').onclick = ui('Drop').onclick = () => ui('Files').click();
  ui('Files').onchange = event => { add(event.target.files); event.target.value = ''; };
  dialog.ondragover = event => { event.preventDefault(); };
  dialog.ondrop = event => { event.preventDefault(); add(event.dataTransfer.files); };
  ui('Export').onclick = async () => {
    if (!dialog.open || busy || !photos.length) return;
    lock(true);
    note('正在导出画册…');
    try {
      const blob = await toBlob(page, 'image/jpeg', .96);
      if (!dialog.open) return;
      if (!blob || blob.type !== 'image/jpeg') throw new Error('浏览器无法生成 JPG');
      const saved = await download(blob, `画册_${photos.length}张_${Date.now()}.jpg`);
      note(saved ? '已发起下载 · 1440 × 1920 JPG' : '未完成保存，请检查下载权限。', !saved);
    } catch (error) { note('导出失败，' + error.message, true); }
    finally { lock(false); }
  };
  // 不让工作台的画笔快捷键和撤销操作穿过画册。
  dialog.onkeydown = event => event.stopPropagation();
  ui('Close').onclick = () => dialog.close();
  dialog.onclose = () => {
    photos.splice(0).forEach(release);
    page.width = page.height = 0;
    dialog.remove();
  };
  update();
  dialog.showModal();
  return add(files);
}
