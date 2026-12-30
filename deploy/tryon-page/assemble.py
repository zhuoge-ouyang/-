#!/usr/bin/env python3
"""将 deploy/tryon-page/src/ 下的模块化源码拼装为单文件部署页面 enhanced.html，并顺带拼出上手教程 guide.html。

用法：
  python -I -X utf8 assemble.py [输出路径]
  默认输出：本目录 enhanced.html（供 upload.sh page <版本号> 直接发布，也支持双击本地打开）
  上手教程输出到同一个文件夹的 guide.html

拼装内容：
  - src/base.html      主页面骨架与核心试衣流程
  - src/features.css   模式切换、自动回擦/修边工具条、换头模式与两步角度校准样式
  - src/retouch.js     第 5 步自动回擦保护引擎 + 高性能局部脏区手动修边画笔
  - src/headswap.js    换头模式、模特头库、本地大头特写提取、换头提示词与两步角度校准
  - src/theme.css      工作台的苹果风格外观和动效（只管样子，不改结构和功能）
  - src/home.html / home.css / home.js   首页（大标题、分类、示例卡片、创作工具）和“首页 ⇄ 工作台”的切换
     首页用的示例图在 samples/demo/，由 make-demo-assets.py 生成
  - src/studio、fidelity、lookbook、sku-import 的 JS/CSS  创作与导入
  - src/white-studio.js / white-studio.css   摄影棚的外壳：开关、用学员的 Key 发请求、存进度、成片存进作品。摄影棚本身是单独打包的网页，
     源码在 white-studio/，用 white-studio/build.cjs 打包成 samples/white-studio/index.html，点开才下载，不拼进主页面
  - skills/index.json  首页创作工具清单：检查格式后原样嵌进页面（占位符 __SKILLS_JSON__，在 src/home.js 里）；
     清单里每个 Skill 的压缩包要在 skills/files/ 里（由 make-skill-assets.py 生成），缺了就不让拼装
  - guide/guide.html + guide/img/*   上手教程：把图片嵌进网页，成为一个不带附件的单文件，
     既放在网站上（/tryon/guide.html），也能直接发给学员双击打开
"""
import base64
import hashlib
import json
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_DIR = os.path.join(HERE, 'src')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'enhanced.html')
GUIDE_OUT = os.path.join(os.path.dirname(os.path.abspath(OUT)), 'guide.html')

SKILL_GROUPS = ('tool', 'layout')              # 首页两组：试衣准备、成片创作
SKILL_COVERS = ('gallery', 'editorial', 'film', 'lookbook', 'fidelity', 'sku')  # src/home.js 里 SK_ART 现成的六种封面
SKILL_ID = re.compile(r'[a-z0-9][a-z0-9-]{0,47}')            # 也是上报统计时的编号，后台只收这种写法（server.py 的 ITEM_RE）
SKILL_FILE = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
WHITE_SRC = ('index.html', 'app.js', 'set.js', 'room.js', 'body.js', 'core.js', 'host.js', 'scene.js', 'rig.js', 'prompt.js', 'presets.js')   # 和 white-studio/build.cjs 里的顺序一致
SKILL_PATH = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]*(?:/[A-Za-z0-9][A-Za-z0-9._-]*)*\.(?:webp|jpg|jpeg|png)')


def vendor_model_dir():
    """读取 vendor/ 下的模型目录名（hf-提交号前 8 位），与服务器 /srv/tryon/vendor/ 保持一致。"""
    vd = os.path.join(HERE, 'vendor')
    names = [n for n in os.listdir(vd) if re.fullmatch(r'hf-[0-9a-f]{8}', n)] if os.path.isdir(vd) else []
    if len(names) != 1 or not os.path.isfile(os.path.join(vd, 'transformers@3.5.1', 'transformers.min.js')):
        sys.exit('vendor/ 里没有识别程序和模型（先跑 node fetch-vendor.mjs），或者模型文件夹不止一个')
    return names[0]


def read_utf8(path):
    with open(path, 'r', encoding='utf-8') as f:
        return f.read().replace('\r\n', '\n')


def write_utf8(path, text):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    os.replace(tmp, path)
    raw = text.encode('utf-8')
    return len(raw), hashlib.sha256(raw).hexdigest()


def skills_json():
    """检查 skills/index.json，返回嵌进页面的那段文字（只留页面用得到的内容）。"""
    sk_dir = os.path.join(HERE, 'skills')
    try:
        data = json.loads(read_utf8(os.path.join(sk_dir, 'index.json')))
    except (OSError, ValueError) as e:
        sys.exit(f'skills/index.json 读不了：{e}')
    skills = data.get('skills') if isinstance(data, dict) else None
    if not isinstance(skills, list):
        sys.exit('skills/index.json 里应该有一个 skills 列表')

    def bad(sid, why):
        sys.exit(f'skills/index.json 里 {sid}：{why}')

    def text(s, key, need=True):
        v = s.get(key, '')
        if not isinstance(v, str) or (need and not v.strip()):
            bad(s.get('id'), f'{key} 要填一段文字')
        return v.strip()

    def texts(s, key):
        v = s.get(key, [])
        if not isinstance(v, list) or any(not isinstance(x, str) or not x.strip() for x in v):
            bad(s.get('id'), f'{key} 要是一组文字')
        return [x.strip() for x in v]

    def picture(sid, path):
        if not isinstance(path, str) or not SKILL_PATH.fullmatch(path) or not os.path.isfile(os.path.join(sk_dir, *path.split('/'))):
            bad(sid, f'图片 {path} 不在 skills/ 里，或者路径写法不对')
        return path

    out, seen = [], set()
    for s in skills:
        if not isinstance(s, dict):
            sys.exit('skills/index.json 的 skills 里每一项都应该是 { … }')
        sid = s.get('id')
        if not isinstance(sid, str) or not SKILL_ID.fullmatch(sid):
            bad(sid, 'id 只能用小写字母、数字和横线，最长 48 个字符')
        if sid in seen:
            bad(sid, 'id 重复了')
        seen.add(sid)
        if s.get('group') not in SKILL_GROUPS:
            bad(sid, f'group 只能是 {" / ".join(SKILL_GROUPS)}')
        item = {'id': sid, 'group': s['group']}
        for key in ('name', 'tagline', 'intro', 'use'):
            item[key] = text(s, key)
        item['hint'] = text(s, 'hint', need=False)
        item['summary'] = text(s, 'summary', need=False) or item['tagline']
        item['order'] = s.get('order', 99)
        if type(item['order']) is not int:
            bad(sid, 'order 应为整数')
        for key in ('tags', 'outputs', 'needs', 'examples'):
            item[key] = texts(s, key)
        if s.get('image'):
            item['image'] = picture(sid, s['image'])
        elif s.get('cover') not in SKILL_COVERS:
            bad(sid, f'cover 只能是 {" / ".join(SKILL_COVERS)}，或者用 image 指定一张封面图')
        item['cover'] = s.get('cover') if s.get('cover') in SKILL_COVERS else SKILL_COVERS[0]
        for key in ('file', 'folder'):
            if not isinstance(s.get(key), str) or not SKILL_FILE.fullmatch(s[key]):
                bad(sid, f'{key} 只能用英文字母、数字、点、横线和下划线')
            item[key] = s[key]
        if not item['file'].lower().endswith('.zip'):
            bad(sid, 'file 要是 .zip 压缩包')
        if not os.path.isfile(os.path.join(sk_dir, 'files', item['file'])):
            bad(sid, f'skills/files/{item["file"]} 不存在（先跑 python -I -X utf8 make-skill-assets.py）')
        cases = s.get('cases', [])
        if not isinstance(cases, list) or any(not isinstance(c, dict) for c in cases):
            bad(sid, 'cases 要是一组 { "image": …, "title": … }')
        item['cases'] = [{'image': picture(sid, c.get('image')), 'title': str(c.get('title') or '').strip()} for c in cases]
        out.append(item)
    # 嵌在 <script> 里：把 < 写成转义，免得清单里的文字碰巧凑出 </script> 把脚本截断
    js = json.dumps({'skills': out}, ensure_ascii=False, separators=(',', ':'))
    return js.replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029'), len(out)


def image_size(data, name):
    """读出 JPEG / PNG 图片的宽高（教程里的 <img> 要写上，图片还没显示出来时版面才不会跳）。"""
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return struct.unpack('>II', data[16:24])
    if data[:2] == b'\xff\xd8':
        i = 2
        while i + 9 <= len(data):
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker == 0xFF:                       # 填充字节
                i += 1
            elif marker in (0x01, 0xD8) or 0xD0 <= marker <= 0xD7:   # 不带长度的标记
                i += 2
            elif 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):   # 图像帧头：里面有高和宽
                h, w = struct.unpack('>HH', data[i + 5:i + 9])
                return w, h
            else:
                i += 2 + struct.unpack('>H', data[i + 2:i + 4])[0]
    sys.exit(f'教程图片 {name} 不是能识别的 JPEG / PNG')


def check_white_studio():
    """摄影棚是单独打包的网页：确认成品在，而且是用现在的源码打的包。"""
    want = hashlib.sha256()
    for name in WHITE_SRC:
        want.update(f'{name}\0{read_utf8(os.path.join(HERE, "white-studio", name))}\0'.encode('utf-8'))
    out_dir = os.path.join(HERE, 'samples', 'white-studio')
    for name in ('index.html', 'card-pose.webp', 'card-photo.webp'):
        if not os.path.isfile(os.path.join(out_dir, name)):
            sys.exit(f'缺少 samples/white-studio/{name}（网页用 node white-studio/build.cjs 打包，办法写在那个文件开头）')
    if f'name="white-studio" content="{want.hexdigest()}"' not in read_utf8(os.path.join(out_dir, 'index.html')):
        sys.exit('white-studio/ 的源码改过，还没重新打包：跑 node white-studio/build.cjs <装好依赖的文件夹>')
    # 「先看一套示例」：镜头表里的每一格都要有成片
    demo = os.path.join(out_dir, 'demo')
    doc = json.loads(read_utf8(os.path.join(demo, 'set.json'))) if os.path.isfile(os.path.join(demo, 'set.json')) else sys.exit('缺少示例 samples/white-studio/demo/set.json')
    for name in ['hero', 'pano'] + [c['id'] for place in ('white', 'room') for c in doc[place]['cells']]:
        if not os.path.isfile(os.path.join(demo, f'{name}.webp')):
            sys.exit(f'缺少示例图 samples/white-studio/demo/{name}.webp')


def build_guide():
    """guide/guide.html 里的 <img src="img/…"> 换成嵌在网页里的图片，并写上真实宽高。"""
    gdir = os.path.join(HERE, 'guide')
    html = read_utf8(os.path.join(gdir, 'guide.html'))
    used = []

    def inline(m):
        tag, name = m.group(0), m.group(1)
        path = os.path.join(gdir, 'img', name)
        if not os.path.isfile(path):
            sys.exit(f'教程里用到的图片不存在：guide/img/{name}')
        with open(path, 'rb') as f:
            data = f.read()
        w, h = image_size(data, name)
        mime = 'image/png' if name.lower().endswith('.png') else 'image/jpeg'
        used.append((name, len(data)))
        tag = re.sub(r'\s+(?:width|height)="\d+"', '', tag)
        tag = tag.replace(f'src="img/{name}"', f'src="data:{mime};base64,{base64.b64encode(data).decode("ascii")}"')
        return f'{tag[:-1]} width="{w}" height="{h}">'

    html = re.sub(r'<img\b[^>]*\bsrc="img/([A-Za-z0-9._-]+)"[^>]*>', inline, html)
    if not used:
        sys.exit('教程里一张图片都没找到，guide/guide.html 的写法可能变了')
    for leftover in ('src="img/', 'url(img/', "url('img/"):
        if leftover in html:
            sys.exit(f'教程里还有没嵌进去的图片引用：{leftover}')
    # 关键锚点完整性自检：五个步骤、准备清单、提示排查、费用估算
    for ck in ('id="pre"', 'id="s1"', 'id="s2"', 'id="s3"', 'id="s4"', 'id="s5"', 'id="fix"', 'id="cost"', 'https://aistudio.google.com/apikey'):
        if ck not in html:
            sys.exit(f'教程自检未通过：缺少关键标记 {ck}')
    size, digest = write_utf8(GUIDE_OUT, html)
    print(f'已拼装 {GUIDE_OUT}\n嵌入图片 {len(used)} 张（原图共 {sum(n for _, n in used)} 字节），大小 {size} 字节，sha256 {digest}')


def main():
    hf_dir = vendor_model_dir()
    sk_json, sk_count = skills_json()
    for template in ('fidelity', 'casting'):
        file = os.path.join(HERE, 'skills', 'files', 'studio', template + '.txt')
        if not os.path.isfile(file) or not read_utf8(file).strip():
            sys.exit(f'缺少私有模板 {template}.txt，请先按 README 准备创作素材')
    check_white_studio()
    modules = ('studio', 'fidelity', 'lookbook', 'sku-import', 'white-studio')
    studio_js = '\n'.join(read_utf8(os.path.join(SRC_DIR, name + '.js')) for name in modules)
    studio_css = '\n'.join(read_utf8(os.path.join(SRC_DIR, name + '.css')) for name in modules)
    base = read_utf8(os.path.join(SRC_DIR, 'base.html'))
    css = read_utf8(os.path.join(SRC_DIR, 'features.css'))
    retouch_js = read_utf8(os.path.join(SRC_DIR, 'retouch.js'))
    headswap_js = read_utf8(os.path.join(SRC_DIR, 'headswap.js'))
    theme_css = read_utf8(os.path.join(SRC_DIR, 'theme.css'))
    home_html = read_utf8(os.path.join(SRC_DIR, 'home.html'))
    home_css = read_utf8(os.path.join(SRC_DIR, 'home.css'))
    home_js = read_utf8(os.path.join(SRC_DIR, 'home.js'))

    # 按顺序替换：__SKILLS_JSON__ 写在 home.js 里，所以排在 home.js 后面
    slots = [
        ('__HF_DIR__', hf_dir),
        ('/* __FEATURES_CSS__ */', css),
        ('// __RETOUCH_JS__', retouch_js),
        ('// __HEADSWAP_JS__', headswap_js),
        ('/* __THEME_CSS__ */', theme_css),
        ('/* __HOME_CSS__ */', home_css),
        ('<!-- __HOME_HTML__ -->', home_html),
        ('// __HOME_JS__', home_js),
        ('/* __STUDIO_CSS__ */', studio_css),
        ('// __STUDIO_JS__', studio_js),
        ('__SKILLS_JSON__', sk_json),
    ]
    html = base
    for marker, content in slots:
        cnt = html.count(marker)
        if cnt != 1:
            sys.exit(f'拼装占位符数量异常：{marker} 应出现 1 次，实际 {cnt} 次')
        html = html.replace(marker, content)

    for leftover in ('__HF_DIR__', '__FEATURES_CSS__', '__RETOUCH_JS__', '__HEADSWAP_JS__', '__THEME_CSS__', '__HOME_CSS__', '__HOME_HTML__', '__HOME_JS__', '__STUDIO_JS__', '__STUDIO_CSS__', '__SKILLS_JSON__'):
        if leftover in html:
            sys.exit(f'输出里存在未替换的占位符：{leftover}')

    # 关键锚点完整性自检
    checks = [
        'data-seg="workmode"',
        'id="hud5"',
        'id="headOptsCard"',
        'id="swHeadCalib"',
        'id="calibBox"',
        'id="home"',
        'id="rowHot"',
        'id="btnHome"',
        'id="studioRow"',
        'id="studioGroups"',
        'id="skmRun"',
        'id="lbFilm"',
        'id="lbWhite"',
        'data-act="white"',
        'window.WhiteStudioHost',
        'id="skm"',
        'href="guide.html"',
        "'/tryon/gapi/tally'",
        f"'{hf_dir}/'",
    ]
    for ck in checks:
        if ck not in html:
            sys.exit(f'自检未通过：缺少关键标记 {ck}')

    size, digest = write_utf8(OUT, html)
    print(f'模型目录：{hf_dir}\nSkill 清单：{sk_count} 个\n已拼装 {OUT}\n大小 {size} 字节，sha256 {digest}')
    build_guide()


if __name__ == '__main__':
    main()
