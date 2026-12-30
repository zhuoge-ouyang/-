# 登录页的素材和拼装。源文件是同一文件夹里的 login.html，成品是上一层的 login.html（部署用的就是成品）。
#
#   python -I -X utf8 build.py            只拼装：把字体和两张图嵌进网页，写到上一层的 login.html
#   python -I -X utf8 build.py --assets   先重做字体和图，再拼装（改了页面上的字、换了模特图才需要）
#
# 重做素材要用到：
#   字体  C:\Windows\Fonts\NotoSansSC-VF.ttf（思源黑体，开源许可 OFL，可以嵌进网页），只裁出这一页用到的字；
#   图    介绍网站的 site/assets/stage：同一位模特、同一个站姿的原图 base.webp 和十套穿搭 tryon-look1~10.webp。
#         它们来自甲方给的素材；这个仓库是公开的，提交、推送之前先确认这些图可以公开（成品里也嵌着）。
# 依赖 pillow、fonttools、brotli；后两个装在介绍网站的 work/pydeps 里，不动电脑上的全局环境。
import base64
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
INTRO = HERE.parents[3] / '个人网站' / 'tryon-intro'     # 介绍网站，和这个仓库放在同一个文件夹下
STAGE = INTRO / 'site' / 'assets' / 'stage'
OUT = HERE.parent / 'login.html'

ORDER = [7, 1, 8, 5, 6, 4, 9, 3, 10, 2]     # 十套穿搭的先后，相邻两套颜色拉开；标语页的排版不依赖它
CX, TOP, BOT, CELL = 588, 22, 1590, 600     # 模特中线、裁切的上下边、一个工位的宽（原图像素）。页面里的 .3827 = CELL / (BOT - TOP)
HEIGHT = 800                                # 图带高度；页面上最高大约 570，高清屏也够用


def make_images():
    from PIL import Image

    def cell(name):
        im = Image.open(STAGE / f'{name}.webp').convert('RGBA').crop((CX - CELL // 2, TOP, CX + CELL // 2, BOT))
        w = round(CELL * HEIGHT / (BOT - TOP))
        return im.convert('RGBa').resize((w, HEIGHT), Image.LANCZOS).convert('RGBA')   # 先乘透明度再缩小，边缘不带底色

    cells = [cell(f'tryon-look{i}') for i in ORDER]
    w = cells[0].width
    strip = Image.new('RGBA', (w * len(cells), HEIGHT))
    for i, c in enumerate(cells):
        strip.paste(c, (i * w, 0))
    strip.save(HERE / 'line.webp', quality=70, alpha_quality=82, method=6)
    cell('base').save(HERE / 'raw.webp', quality=70, alpha_quality=82, method=6)
    for n in ('line.webp', 'raw.webp'):
        print(n, round((HERE / n).stat().st_size / 1024, 1), 'KB')


def make_font(html):
    sys.path.insert(0, str(INTRO / 'work' / 'pydeps'))
    from fontTools import subset
    from fontTools.pens.boundsPen import BoundsPen
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer

    # 页面上看得见的字 + 脚本里的提示语；注释里的字不要
    src = re.sub(r'<!--[\s\S]*?-->|/\*[\s\S]*?\*/|(?<=[\s;}])//[^\n]*', '', html)
    chars = {c for c in src if ord(c) > 0x2000 and not c.isspace()} | {chr(c) for c in range(0x20, 0x7F)}
    font = instancer.instantiateVariableFont(TTFont(r'C:\Windows\Fonts\NotoSansSC-VF.ttf'), {'wght': (300, 900)})
    opt = subset.Options()
    opt.flavor = 'woff2'
    opt.layout_features = ['kern', 'liga', 'palt']
    opt.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]             # 版权和许可信息留在字体文件里（OFL 的要求）
    s = subset.Subsetter(opt)
    s.populate(text=''.join(sorted(chars)))
    s.subset(font)
    # 上下边距统一成 0.88 / 0.12：各种系统、浏览器里字的位置都一样，字牌才能按轮廓精确对齐
    u = font['head'].unitsPerEm
    a, d = round(.88 * u), round(.12 * u)
    h, o = font['hhea'], font['OS/2']
    h.ascent, h.descent, h.lineGap = a, -d, 0
    o.sTypoAscender, o.sTypoDescender, o.sTypoLineGap, o.usWinAscent, o.usWinDescent = a, -d, 0, a, d
    if 'MVAR' in font:
        del font['MVAR']
    font.flavor = 'woff2'
    font.save(HERE / 'font.woff2')
    print('font.woff2', len(chars), '个字', round((HERE / 'font.woff2').stat().st_size / 1024, 1), 'KB')
    # 字牌用字的轮廓（左、下、右、上，千分之一字号）。换字、换粗细时照着改 login.html 里 .slogan 的位置
    for w, text in ((900, '批量生产'), (300, '像工厂一样，你的电商视觉素材')):
        g = instancer.instantiateVariableFont(TTFont(HERE / 'font.woff2'), {'wght': w})
        gs, cm, row = g.getGlyphSet(), g.getBestCmap(), []
        for c in text:
            pen = BoundsPen(gs)
            gs[cm[ord(c)]].draw(pen)
            row.append(c + str([round(v * 1000 / u) for v in pen.bounds]))
        print(' ', w, ' '.join(row))


def assemble(out):
    html = (HERE / 'login.html').read_text(encoding='utf-8')
    for name, mime in (('font.woff2', 'font/woff2'), ('raw.webp', 'image/webp'), ('line.webp', 'image/webp')):
        ref = f'url({name})'
        if html.count(ref) != 1:
            sys.exit(f'源文件里应该正好有一处 {ref}，现在有 {html.count(ref)} 处')
        html = html.replace(ref, f'url(data:{mime};base64,' + base64.b64encode((HERE / name).read_bytes()).decode() + ')')
    head = '<!DOCTYPE html>\n'
    if not html.startswith(head):
        sys.exit('源文件开头不对')
    note = ('<!-- 这一份是拼出来的（字体和图片嵌在里面，很长，不要直接改、也不要整份读）：\n'
            '     要改就改 deploy/tryon-auth/login-src/login.html，再跑 python -I -X utf8 deploy/tryon-auth/login-src/build.py 。\n'
            '     部署用这一份：上传成服务器的 /srv/tryon-login/index.html，换上就生效，不用重启。 -->\n')
    out.write_text(head + note + html[len(head):], encoding='utf-8', newline='\n')
    print('拼好了', out, round(out.stat().st_size / 1024, 1), 'KB')


if __name__ == '__main__':
    args = sys.argv[1:]
    if '--assets' in args:
        make_images()
        make_font((HERE / 'login.html').read_text(encoding='utf-8'))
    rest = [a for a in args if not a.startswith('--')]
    assemble(Path(rest[0]) if rest else OUT)
