#!/usr/bin/env python3
"""将 deploy/tryon-page/src/ 下的模块化源码拼装为单文件部署页面 enhanced.html。

用法：
  python -I -X utf8 assemble.py [输出路径]
  默认输出：本目录 enhanced.html（供 upload.sh page <版本号> 直接发布，也支持双击本地打开）

拼装内容：
  - src/base.html      主页面骨架与核心试衣流程
  - src/features.css   模式切换、自动回擦/修边工具条、换头模式与两步角度校准样式
  - src/retouch.js     第 5 步自动回擦保护引擎 + 高性能局部脏区手动修边画笔
  - src/headswap.js    换头模式、模特头库、本地大头特写提取、换头提示词与两步角度校准
  - src/theme.css      工作台的苹果风格外观和动效（只管样子，不改结构和功能）
  - src/home.html / home.css / home.js   首页（大标题、分类、示例卡片）和“首页 ⇄ 工作台”的切换
     首页用的示例图在 samples/demo/，由 make-demo-assets.py 生成
"""
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_DIR = os.path.join(HERE, 'src')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'enhanced.html')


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


def main():
    hf_dir = vendor_model_dir()
    base = read_utf8(os.path.join(SRC_DIR, 'base.html'))
    css = read_utf8(os.path.join(SRC_DIR, 'features.css'))
    retouch_js = read_utf8(os.path.join(SRC_DIR, 'retouch.js'))
    headswap_js = read_utf8(os.path.join(SRC_DIR, 'headswap.js'))
    theme_css = read_utf8(os.path.join(SRC_DIR, 'theme.css'))
    home_html = read_utf8(os.path.join(SRC_DIR, 'home.html'))
    home_css = read_utf8(os.path.join(SRC_DIR, 'home.css'))
    home_js = read_utf8(os.path.join(SRC_DIR, 'home.js'))

    slots = [
        ('__HF_DIR__', hf_dir),
        ('/* __FEATURES_CSS__ */', css),
        ('// __RETOUCH_JS__', retouch_js),
        ('// __HEADSWAP_JS__', headswap_js),
        ('/* __THEME_CSS__ */', theme_css),
        ('/* __HOME_CSS__ */', home_css),
        ('<!-- __HOME_HTML__ -->', home_html),
        ('// __HOME_JS__', home_js),
    ]
    html = base
    for marker, content in slots:
        cnt = html.count(marker)
        if cnt != 1:
            sys.exit(f'拼装占位符数量异常：{marker} 应出现 1 次，实际 {cnt} 次')
        html = html.replace(marker, content)

    for leftover in ('__HF_DIR__', '__FEATURES_CSS__', '__RETOUCH_JS__', '__HEADSWAP_JS__', '__THEME_CSS__', '__HOME_CSS__', '__HOME_HTML__', '__HOME_JS__'):
        if leftover in html:
            sys.exit(f'输出里存在未替换的占位符：{leftover}')

    # 关键锚点完整性自检
    checks = [
        'data-seg="workmode"',
        'id="retouchCard"',
        'id="hud5"',
        'id="headOptsCard"',
        'id="swHeadCalib"',
        'id="calibBox"',
        'id="home"',
        'id="rowHot"',
        'id="btnHome"',
        f"'{hf_dir}/'",
    ]
    for ck in checks:
        if ck not in html:
            sys.exit(f'自检未通过：缺少关键标记 {ck}')

    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html)
    os.replace(tmp, OUT)
    raw = html.encode('utf-8')
    print(f'模型目录：{hf_dir}\n已拼装 {OUT}\n大小 {len(raw)} 字节，sha256 {hashlib.sha256(raw).hexdigest()}')


if __name__ == '__main__':
    main()
