#!/usr/bin/env python3
"""把示例素材处理成首页用的示例图，放进 samples/demo/。

用法：
  python -I -X utf8 make-demo-assets.py [素材文件夹]
  默认素材文件夹：D:\\project\\chaichai\\AI试衣_测试素材

素材有两个来源（都在素材文件夹下）：
  - 学员练习素材\\：甲方给的 10 款 ZARA 连衣裙（每款白底、细节、上身 3 张）和 10 张全身照；
  - 网络示例图\\：2026-12-09 从免费图库下载的模特、头像、衣服，加上 4 张白底模特图（u- 开头，品牌官网图，只能内部演示用），
    用来让示例不那么单一；每张的出处见里面的 来源.txt。

为什么要处理：服务器带宽只有 3 兆，原图一张 0.3～5MB，直接放上去首页会卡很久。
  - 首页卡片用的小图：WebP，宽 400，每张十几 KB；
  - 点了卡片才下载的“大图”（真正交给 AI 用的）：JPEG，衣服长边 1920（细节图 1440）、人物照长边 2048、头像长边 1400。
产出的文件名、顺序要和 src/home.js 里的 DEMO 清单一致（c01…、m01…、h01…）。
需要 Pillow（只在本机生成素材时用，网页本身不依赖它）。
"""
import os
import re
import sys

from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else r'D:\project\chaichai\AI试衣_测试素材'
LOCAL = os.path.join(SRC, '学员练习素材')
WEB = os.path.join(SRC, '网络示例图')
STUDIO_MODELS = os.path.join(SRC, '模特全身照素材1')
STUDIO_HEADS = os.path.join(SRC, '头像素材5')
OUT = os.path.join(HERE, 'samples', 'demo')

# 衣服：全部取自 学员练习素材\ZARA_10款女装素材_2026-11-11 的 10 款（每款白底、细节、上身 3 张），旧网络图衣服全部替换不保留
CLOTHES = [('zara', i) for i in range(1, 11)]
# 模特：全部取自 模特全身照素材1\（按文件名里的自然序号排列），旧模特全部替换不保留
MODEL_EXTS = ('.jpg', '.jpeg', '.png', '.webp')


def nat_key(name):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r'(\d+)', name)]
# 模特头：全部取自 头像素材5\（三视图模卡：左正脸 / 中半侧脸 / 右全侧脸），旧头像全部替换不保留
def split_triptych(im):
    """按白色竖分隔线把三视图模卡精准切分为 [正脸, 45°半侧脸, 90°全侧脸] 3 张单人图，去掉白边。"""
    w, h = im.size
    g = im.convert('L')
    px = g.load()
    ys = [int(h * (i + 0.5) / 20) for i in range(20)]
    white_cols = [
        x for x in range(w)
        if min(px[x, y] for y in ys) >= 242 and sum(px[x, y] for y in ys) / 20 >= 250
    ]
    segs = []
    for x in white_cols:
        if not segs or x > segs[-1][1] + 2:
            segs.append([x, x])
        else:
            segs[-1][1] = x
    inner = [s for s in segs if w * 0.25 < (s[0] + s[1]) / 2 < w * 0.75]
    if len(inner) == 2:
        (a0, a1), (b0, b1) = inner
        return [
            im.crop((0, 0, max(1, a0 - 2), h)),
            im.crop((a1 + 2, 0, max(a1 + 3, b0 - 2), h)),
            im.crop((b1 + 2, 0, w, h)),
        ]
    t = w // 3
    return [im.crop((0, 0, t, h)), im.crop((t, 0, 2 * t, h)), im.crop((2 * t, 0, w, h))]


def save_jpg(im, path, q):
    im.convert('RGB').save(path, 'JPEG', quality=q, optimize=True, progressive=True)


def save_webp(im, path, q=76):
    im.convert('RGB').save(path, 'WEBP', quality=q, method=6)


def fit_long(im, long_side):
    w, h = im.size
    s = long_side / max(w, h)
    return im if s >= 1 else im.resize((round(w * s), round(h * s)), Image.LANCZOS)


def cover(im, w, h, cy=0.5):
    """等比放大到盖满 w×h 再裁掉多余的；cy 是纵向保留的位置（0 靠上，1 靠下）。"""
    iw, ih = im.size
    s = max(w / iw, h / ih)
    im = im.resize((max(w, round(iw * s)), max(h, round(ih * s))), Image.LANCZOS)
    x = (im.width - w) // 2
    y = round((im.height - h) * cy)
    return im.crop((x, y, x + w, y + h))


def pad(im, w, h):
    """横图放进竖卡片：按宽度缩放后居中，上下空出来的地方用图片最上、最下一行的颜色拉伸补齐。"""
    im = im.convert('RGB')
    s = w / im.width
    im = im.resize((w, max(1, round(im.height * s))), Image.LANCZOS)
    if im.height >= h:
        return cover(im, w, h)
    out = Image.new('RGB', (w, h))
    top = (h - im.height) // 2
    out.paste(im.crop((0, 0, w, 1)).resize((w, top or 1)), (0, 0))
    out.paste(im.crop((0, im.height - 1, w, im.height)).resize((w, h - top - im.height or 1)), (0, top + im.height))
    out.paste(im, (0, top))
    return out


def head_box(im, cx, top, cw, grow=1.0):
    """头肩范围：宽 = 图宽×cw×grow，高 = 宽×1.2，头顶上方留一点空。超出图片就往里收。"""
    w, h = im.size
    bw = min(w, cw * w * grow)
    bh = min(h, bw * 1.2)
    x0 = min(max(0, cx * w - bw / 2), w - bw)
    y0 = min(max(0, top * h - bw * 0.10 - (grow - 1) * bw * 0.25), h - bh)
    return im.crop((round(x0), round(y0), round(x0 + bw), round(y0 + bh)))


def main():
    os.makedirs(OUT, exist_ok=True)
    total = 0

    def done(path):
        nonlocal total
        n = os.path.getsize(path)
        total += n
        print(f'  {os.path.basename(path):22s} {n / 1024:7.1f} KB')

    # 先彻底清除旧的示例服装文件（c*.jpg / c*.webp），确保不留旧网络杂图
    for old in os.listdir(OUT):
        if re.fullmatch(r'c\d+(?:-[a-z]+)?\.(?:jpg|webp)', old):
            os.remove(os.path.join(OUT, old))
    zara = os.path.join(LOCAL, 'ZARA_10款女装素材_2026-11-11')
    dirs = sorted(d for d in os.listdir(zara) if os.path.isdir(os.path.join(zara, d)) and d[:2].isdigit())
    for i, item in enumerate(CLOTHES, 1):
        k = f'c{i:02d}'
        if item[0] == 'zara':
            p = os.path.join(zara, dirs[item[1] - 1])
            print(k, dirs[item[1] - 1])
            white = Image.open(os.path.join(p, '01_白底图_官网原图.jpg'))
            detail = Image.open(os.path.join(p, '02_细节图_官网原图.jpg'))
            fit = Image.open(os.path.join(p, '03_Fitting_仅身体裁剪.png'))
            # 细节图是面料特写，纹理多、最占体积，缩到长边 1440 就够 AI 看清面料
            for im, name, side, q in ((white, 'white', 1920, 86), (detail, 'detail', 1440, 80), (fit, 'fit', 1920, 85)):
                out = os.path.join(OUT, f'{k}-{name}.jpg')
                save_jpg(fit_long(im, side), out, q)
                done(out)
            for im, name in ((white, ''), (detail, '-detail')):
                out = os.path.join(OUT, f'{k}{name}.webp')
                save_webp(cover(im, 400, 600), out)
                done(out)
        else:
            print(k, item[1])
            im = Image.open(os.path.join(WEB, 'clothes', item[1] + '.jpg')).convert('RGB')
            out = os.path.join(OUT, f'{k}-white.jpg')
            save_jpg(fit_long(im, 1920), out, 86)
            done(out)
            out = os.path.join(OUT, f'{k}.webp')
            save_webp(pad(im, 400, 600) if item[2] == 'pad' else cover(im, 400, 600), out)
            done(out)

    # 先彻底清除旧的示例模特文件（m*.jpg / m*.webp），确保不留残留
    for old in os.listdir(OUT):
        if re.fullmatch(r'm\d+\.(?:jpg|webp)', old):
            os.remove(os.path.join(OUT, old))
    if not os.path.isdir(STUDIO_MODELS):
        sys.exit(f'找不到新模特素材目录：{STUDIO_MODELS}')
    model_files = sorted(
        (f for f in os.listdir(STUDIO_MODELS) if not f.startswith('.') and f.lower().endswith(MODEL_EXTS)),
        key=nat_key,
    )
    if not model_files:
        sys.exit(f'新模特素材目录里没有图片：{STUDIO_MODELS}')
    for i, fname in enumerate(model_files, 1):
        path = os.path.join(STUDIO_MODELS, fname)
        print(f'm{i:02d}', fname)
        im = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
        out = os.path.join(OUT, f'm{i:02d}.jpg')
        save_jpg(fit_long(im, 2048), out, 88)
        done(out)
        out = os.path.join(OUT, f'm{i:02d}.webp')
        save_webp(cover(im, 400, 600), out)
        done(out)

    # 先彻底清除旧的示例头像文件（h*.jpg / h*.webp），确保不留残留
    for old in os.listdir(OUT):
        if re.fullmatch(r'h\d+(?:-[a-z]+)?\.(?:jpg|webp)', old):
            os.remove(os.path.join(OUT, old))
    if not os.path.isdir(STUDIO_HEADS):
        sys.exit(f'找不到新头像素材目录：{STUDIO_HEADS}')
    head_files = sorted(
        (f for f in os.listdir(STUDIO_HEADS) if not f.startswith('.') and f.lower().endswith(MODEL_EXTS)),
        key=nat_key,
    )
    if not head_files:
        sys.exit(f'新头像素材目录里没有图片：{STUDIO_HEADS}')
    for i, fname in enumerate(head_files, 1):
        path = os.path.join(STUDIO_HEADS, fname)
        print(f'h{i:02d}', fname)
        im = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
        front, half, side = split_triptych(im)
        # 交给 AI 的三视角高清头肩图（正脸 + 45°半侧脸 + 90°全侧脸），保留双肩比例防大头
        for part, key in ((front, 'front'), (half, 'half'), (side, 'side')):
            out = os.path.join(OUT, f'h{i:02d}-{key}.jpg')
            save_jpg(fit_long(part, 1400), out, 86)
            done(out)
        # 首页卡片封面（正脸）与悬停副图（45°半侧脸）：顶部留白完整，不切头顶
        out = os.path.join(OUT, f'h{i:02d}.webp')
        save_webp(cover(front, 400, 480, cy=0.01), out, 80)
        done(out)
        out = os.path.join(OUT, f'h{i:02d}-half.webp')
        save_webp(cover(half, 400, 480, cy=0.01), out, 80)
        done(out)

    # “新手示例”卡片上的两张小图：取自原有的示例照片和示例衣服（samples/ 下）
    print('新手示例')
    for src, name in (('person-1.jpg', 's-person'), ('cloth-cardigan.jpg', 's-cloth')):
        out = os.path.join(OUT, name + '.webp')
        save_webp(cover(Image.open(os.path.join(HERE, 'samples', src)), 420, 560, 0.3), out)
        done(out)
    print(f'共 {total / 1048576:.1f} MB → {OUT}')


if __name__ == '__main__':
    main()
