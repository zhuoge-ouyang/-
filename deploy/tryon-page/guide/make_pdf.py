#!/usr/bin/env python3
"""把教程做成能发给学员、能打印的文件。先跑 ../assemble.py，再跑这个：

  python -I -X utf8 make_pdf.py <输出文件夹> [--look <预览图文件夹>]

输出四个文件（同名的会被换成新版，要留旧版请先自己复制一份）：
  AI试衣工作台_上手教程.html   assemble.py 拼好的单文件网页，原样复制
  AI试衣工作台_上手教程.pdf    同一份内容的打印版
  接API教程_线下课讲义.pdf     class.html，A4 八页，发给学员
  接API教程_老师备课页.pdf     class-teacher.html，A4 一页，只给老师
加 --look 会另外把讲义和备课页每一页存成图片，方便检查排版。

出文件之前先检查，有一项不对就停下，什么都不输出：
  · 图片都在，没有内容超出页面，页数对得上，每一页都是 A4；
  · 讲义里用 <q> 或 data-ui 标出来的按钮名、提示，在网站源码里一字不差地找得到；
  · 系统里装了思源黑体（Noto Sans SC）。
需要 Python 的 playwright 和本机的 Chrome。
"""
import re
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE_DIR = HERE.parent
UI = [PAGE_DIR / 'src' / n for n in ('base.html', 'home.html', 'home.js', 'headswap.js', 'white-studio.js')] + [
    PAGE_DIR / 'white-studio' / 'index.html', PAGE_DIR.parent / 'tryon-auth' / 'login-src' / 'login.html', PAGE_DIR.parent / 'tryon-auth' / 'admin.html']
SHEETS = (('class.html', '接API教程_线下课讲义.pdf', 8), ('class-teacher.html', '接API教程_老师备课页.pdf', 1))
GUIDE = PAGE_DIR / 'guide.html'
FOOT = ('<div style="width:100%;padding:0 13mm;font-size:8px;color:#8a8a8e;display:flex;justify-content:space-between;font-family:\'Microsoft YaHei\',sans-serif">'
        '<span>AI 试衣工作台 · 上手教程</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>')

CHECK = r"""async () => {
  const wait = [...document.images].map(i => i.decode().catch(() => {}));
  await Promise.all(wait); await document.fonts.ready;
  const w = f => { const c = document.createElement('canvas').getContext('2d'); c.font = `900 40px ${f}`; return c.measureText('接上你的 API Key 123').width; };
  const text = e => e.textContent.replace(/\s+/g, ' ').trim();
  return {
    broken: [...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute('src').slice(0, 60)),
    font: Math.abs(w('"Noto Sans SC",monospace') - w('monospace')) > 1,
    pages: document.querySelectorAll('.page').length,
    // 每页里的内容不能超出留白线；图和格子里的字也不能被裁掉
    over: [...document.querySelectorAll('.page')].flatMap((p, n) => {
      const box = (p.querySelector('.in') || p).getBoundingClientRect(), bad = [];
      for (const e of p.querySelectorAll('.in *, .teeth *, .foot *')) {
        if (e.closest('svg') || e.closest('.dot')) continue;
        const r = e.getBoundingClientRect();
        if (r.width && (r.bottom > box.bottom + 1.5 || r.right > box.right + 1.5)) { bad.push(`第 ${n + 1} 页超出页面：${text(e).slice(0, 24) || e.className}`); break; }
      }
      for (const e of p.querySelectorAll('.win, .dlg, .row, .see, .nd, .tip, h1, .gbtn')) if (e.scrollWidth > e.clientWidth + 1.5) bad.push(`第 ${n + 1} 页有字放不下：${text(e).slice(0, 24)}`);
      return bad;
    }),
    quotes: [...document.querySelectorAll('q:not([data-other]), [data-ui]')].map(e => e.textContent.trim()),
  };
}"""


def sizes(pdf):
    """PDF 里用到的纸张大小（毫米）。"""
    return {tuple(round(float(v) * 25.4 / 72) for v in m) for m in re.findall(rb'/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]', pdf)}


def main():
    args = [a for a in sys.argv[1:]]
    look = None
    if '--look' in args:
        i = args.index('--look')
        look = Path(args[i + 1])
        del args[i:i + 2]
    if len(args) != 1:
        sys.exit(__doc__)
    out = Path(args[0])
    if not GUIDE.is_file():
        sys.exit('还没有拼好的 guide.html，先跑 python -I -X utf8 assemble.py')
    ui = '\n'.join(p.read_text(encoding='utf-8') for p in UI)
    made, problems = {}, []
    with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
        browser = p.chromium.launch(channel='chrome')
        for name, target, count in SHEETS:
            page = browser.new_page(viewport={'width': 900, 'height': 1200}, device_scale_factor=2)
            page.on('pageerror', lambda e, n=name: problems.append(f'{n} 报错：{e}'))
            page.goto((HERE / name).as_uri())
            r = page.evaluate(CHECK)
            problems += [f'{name}：{x}' for x in r['over']] + [f'{name}：图片打不开 {x}' for x in r['broken']]
            problems += [f'{name}：网站上找不到这句话「{q}」' for q in dict.fromkeys(r['quotes']) if q not in ui]
            if not r['font']:
                problems.append(f'{name}：系统里没有思源黑体（Noto Sans SC）')
            if r['pages'] != count:
                problems.append(f'{name}：应该是 {count} 页，现在 {r["pages"]} 页')
            if look:
                look.mkdir(parents=True, exist_ok=True)
                for i, el in enumerate(page.locator('.page').all(), 1):
                    el.screenshot(path=str(look / f'{Path(name).stem}-{i}.jpg'), type='jpeg', quality=82)
            f = Path(tmp) / 'sheet.pdf'
            page.pdf(path=str(f), prefer_css_page_size=True, print_background=True)
            made[target] = f.read_bytes()
            n = len(re.findall(rb'/Type\s*/Page\b(?!s)', made[target]))
            if n != count:
                problems.append(f'{name}：PDF 应该是 {count} 页，出来是 {n} 页')
            page.close()
        page = browser.new_page(viewport={'width': 1100, 'height': 1400})
        page.on('pageerror', lambda e: problems.append(f'guide.html 报错：{e}'))
        page.goto(GUIDE.as_uri())
        page.evaluate('() => window.__printMode(true)')       # 折叠的内容全部展开
        page.evaluate("() => Promise.all([...document.images].filter(i => i.src).map(i => i.decode()))")
        f = Path(tmp) / 'guide.pdf'
        # guide.html 的样式只定了页边距，纸张大小在这里定：不写 A4 会按美国的 Letter 纸出
        page.pdf(path=str(f), format='A4', prefer_css_page_size=True, print_background=True, display_header_footer=True, header_template='<span></span>', footer_template=FOOT)
        made['AI试衣工作台_上手教程.pdf'] = f.read_bytes()
        browser.close()
    for name, data in made.items():
        if sizes(data) != {(210, 297)}:
            problems.append(f'{name}：纸张不是 A4，是 {sorted(sizes(data))} 毫米')
    made['AI试衣工作台_上手教程.html'] = GUIDE.read_bytes()
    if problems:
        sys.exit('没有输出，先改好这些：\n' + '\n'.join(problems))
    out.mkdir(parents=True, exist_ok=True)
    for name, data in made.items():
        (out / name).write_bytes(data)
        n = len(re.findall(rb'/Type\s*/Page\b(?!s)', data)) if name.endswith('.pdf') else 0
        print(f'{out / name}  {len(data)} 字节' + (f'，{n} 页' if n else ''))


if __name__ == '__main__':
    main()
