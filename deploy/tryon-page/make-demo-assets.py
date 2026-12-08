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
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else r'D:\project\chaichai\AI试衣_测试素材'
LOCAL = os.path.join(SRC, '学员练习素材')
WEB = os.path.join(SRC, '网络示例图')
OUT = os.path.join(HERE, 'samples', 'demo')

# 衣服：('zara', 第几款) 用甲方素材的 3 张图；('web', 文件名, 卡片小图的做法) 只有 1 张图。
# 卡片是竖的（2:3）：cover = 放大盖满再裁边；pad = 横图不裁，上下用图片边缘的颜色补齐（只适合纯色背景）。
CLOTHES = [
    ('zara', 6), ('web', 'p-18186107', 'cover'), ('web', 'p-19584321', 'cover'), ('web', 'w-40607678', 'cover'),
    ('web', 'p-13918752', 'cover'), ('zara', 5), ('web', 'p-19367429', 'cover'), ('web', 'p-19895985', 'cover'),
    ('web', 'p-6046231', 'cover'), ('zara', 10), ('web', 'p-19169590', 'cover'), ('web', 'p-6046226', 'pad'), ('zara', 3),
]
# 模特：('local', 全身照里的第几张) 或 ('web', 文件名)
MODELS = [
    ('web', 'p-7705949'), ('web', 'u-011'), ('web', 'p-914472'), ('local', 3), ('web', 'u-061'), ('web', 'p-10349959'),
    ('web', 'p-9558764'), ('web', 'p-26256163'), ('web', 'p-26964993'), ('web', 'u-001'), ('web', 'p-991509'), ('web', 'p-1113554'),
    ('local', 9), ('web', 'u-100'), ('web', 'p-15127559'), ('web', 'p-27946746'),
]
# 模特头：文件名 + 头在图里的位置（占整张图的比例：横向中心、头顶、截取宽度）。是对着图一张张量的，换了图要重新量。
HEADS = [
    ('p-28888567', 0.46, 0.13, 0.60), ('p-5506141', 0.485, 0.07, 0.72), ('p-5303015', 0.48, 0.06, 0.80), ('p-6786906', 0.48, 0.07, 0.50),
    ('p-27098628', 0.50, 0.19, 0.80), ('p-9831614', 0.47, 0.17, 0.95), ('p-7065293', 0.44, 0.04, 0.78), ('p-7625294', 0.50, 0.05, 1.00),
    ('p-4342352', 0.45, 0.25, 0.60), ('p-9558894', 0.55, 0.30, 0.60), ('p-11229457', 0.49, 0.16, 0.56), ('p-5273717', 0.45, 0.08, 0.85),
]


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

    people = os.path.join(LOCAL, '全身照')
    files = sorted(f for f in os.listdir(people) if f.lower().endswith('.png'))
    for i, item in enumerate(MODELS, 1):
        path = os.path.join(people, files[item[1] - 1]) if item[0] == 'local' else os.path.join(WEB, 'models', item[1] + '.jpg')
        print(f'm{i:02d}', os.path.basename(path))
        im = Image.open(path).convert('RGB')
        out = os.path.join(OUT, f'm{i:02d}.jpg')
        save_jpg(fit_long(im, 2048), out, 88)
        done(out)
        out = os.path.join(OUT, f'm{i:02d}.webp')
        save_webp(cover(im, 400, 600), out)
        done(out)

    for i, (name, cx, top, cw) in enumerate(HEADS, 1):
        print(f'h{i:02d}', name)
        im = Image.open(os.path.join(WEB, 'heads', name + '.jpg')).convert('RGB')
        # 交给 AI 的头像参考：比卡片上的范围大一圈，保证脖子和肩膀都在
        out = os.path.join(OUT, f'h{i:02d}.jpg')
        save_jpg(fit_long(head_box(im, cx, top, cw, 1.3), 1400), out, 88)
        done(out)
        out = os.path.join(OUT, f'h{i:02d}.webp')
        save_webp(head_box(im, cx, top, cw).resize((400, 480), Image.LANCZOS), out, 80)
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
