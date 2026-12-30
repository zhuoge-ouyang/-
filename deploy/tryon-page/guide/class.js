/* 讲义里的钥匙：五个齿 = 五个步骤。封面画整把，里面每页在左边画一把小的。
   页面上写 data-step：0 还没开始，1–5 正在做第几步，6 全部做完。 */
(() => {
  const SHIRT = 'M8 3L5 5 3 9l3 2v10h12V11l3-2-2-4-3-2c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z';   // 网站的衣服标志
  const Y = [126, 154, 182, 210, 238];          // 五个齿的高度（毫米），封面和里面各页一样，翻页时像书签一样对得上
  const INK = '#1d1d1f', BLUE = '#0071e3', OFF = '#d9d9de';
  const shirt = (cx, cy, size) => `<path d="${SHIRT}" fill="#fff" transform="translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 24})"/>`;
  const svg = (cls, w, body) => `<svg class="${cls}" viewBox="0 0 ${w} 297" aria-hidden="true">${body}</svg>`;

  const cover = document.querySelector('.cover');
  if (cover) {
    const LEN = [27, 20, 32, 23, 27];           // 齿有长有短才像钥匙
    const teeth = Y.map((y, i) => `<rect x="40" y="${y - 7}" width="${LEN[i]}" height="14" rx="1.2" fill="${INK}"/><text x="${40 + LEN[i] - 7.5}" y="${y + 3.4}" text-anchor="middle" fill="#fff" font-size="9.6" font-weight="800">${i + 1}</text>`).join('');
    cover.insertAdjacentHTML('afterbegin', svg('key', 210,
      `<circle cx="36" cy="62" r="29" fill="${INK}"/>${shirt(36, 61, 37)}
       <rect x="25" y="93.5" width="22" height="3.6" rx="1" fill="${INK}"/><rect x="25" y="99.5" width="22" height="3.6" rx="1" fill="${INK}"/>
       <path d="M30 86h12v172l-4 5h-4l-4-5z" fill="${INK}"/>${teeth}`));
    document.querySelectorAll('.cover .teeth li').forEach((li, i) => { li.style.top = (Y[i] - 13) + 'mm'; });
  }

  document.querySelectorAll('.page[data-step]').forEach(p => {
    const s = +p.dataset.step, end = s === 0 ? 30 : Y[s - 1];
    const shaft = fill => `<path d="M12.6 24H16V252.6L15 256H13.6L12.6 252.6Z" fill="${fill}"/>`;   // 下面是削尖的，和封面那把一样
    const teeth = Y.map((y, i) => {
      const n = i + 1;
      if (n === s) return `<rect x="15" y="${y - 6}" width="13" height="12" rx="1" fill="${BLUE}"/><text x="22.4" y="${y + 2.9}" text-anchor="middle" fill="#fff" font-size="8" font-weight="800">${n}</text>`;
      return `<rect x="15" y="${y - 3.5}" width="${n % 2 ? 7 : 5}" height="7" rx=".7" fill="${n < s ? INK : OFF}"/>`;
    }).join('');
    p.insertAdjacentHTML('afterbegin', svg('spine', 34,
      `${s > 5 ? shaft(INK) : shaft(OFF) + `<rect x="12.6" y="24" width="3.4" height="${end - 24}" fill="${INK}"/>`}${teeth}
       <circle cx="14.3" cy="21" r="7.4" fill="${INK}"/>${shirt(14.3, 20.8, 9.6)}`));
  });
})();
