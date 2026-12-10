#!/usr/bin/env python3
"""把甲方给的 Skill 压缩包整理成网站上给学员下载的压缩包，放进 skills/files/。

用法：
  python -I -X utf8 make-skill-assets.py [甲方给的压缩包所在的文件夹]
  默认文件夹：D:\\project\\chaichai\\skill

要整理哪几个 Skill，看 skills/index.json 这份清单（首页那两排也是按它显示的）：
  清单里每个 Skill 的 folder 是 Skill 文件夹的名字，file 是整理后压缩包的名字。
  脚本到甲方的压缩包里找“<folder>/SKILL.md”，找到哪个包就用哪个包。

为什么不直接把原件放上去：
  - 苹果电脑打的包里带 __MACOSX、._xxx 这类系统杂项，学员解压出来会多一堆看不懂的文件；
  - 几个包的结构不一样（有的外面多套了一层文件夹），安装口令没法写成同一句话；
  - 原文件名是中文、还带日期，交给 AI 助手处理路径时容易出错。
整理后每个包都是同一个样子：
  <file>
    ├─ <folder>/          Skill 本体（SKILL.md、agents/、scripts/ ……）
    └─ 使用说明.txt        原件里和 Skill 文件夹放在一起的说明（有才放，文件名照旧）
Skill 里的文件一个字节都不改：打完包会把新包和原包逐个文件比对校验值，对不上就报错。
原件不变，每次打出来的包也不变（文件按名字排序、时间固定），上传时好比对。

压缩包不进代码仓库（仓库是公开的，Skill 是甲方的资料），.gitignore 里已经排除 skills/files/。
只用 Python 自带的功能。
"""
import hashlib
import json
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else r'D:\project\chaichai\skill'
INDEX = os.path.join(HERE, 'skills', 'index.json')
OUT = os.path.join(HERE, 'skills', 'files')
FIXED_TIME = (2026, 1, 1, 0, 0, 0)
JUNK = re.compile(r'(^|/)(__MACOSX/|\.DS_Store$|\._[^/]*$|Thumbs\.db$|desktop\.ini$)')
NOTE_EXT = ('.txt', '.md')


def real_name(info):
    """压缩包里的文件名。没带 UTF-8 标记的名字会被当成 cp437 读出来，中文就乱了，这里转回去。"""
    name = info.filename
    if not info.flag_bits & 0x800:
        raw = name.encode('cp437', 'replace')
        for enc in ('utf-8', 'gbk'):
            try:
                name = raw.decode(enc)
                break
            except UnicodeDecodeError:
                pass
    return name.replace('\\', '/')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def find_source(folder, zips):
    """在甲方的压缩包里找 <folder>/SKILL.md，返回（压缩包路径, Skill 文件夹在包里的前缀）。"""
    hits = []
    for path in zips:
        with zipfile.ZipFile(path) as z:
            for info in z.infolist():
                name = real_name(info)
                if JUNK.search(name):
                    continue
                if name == f'{folder}/SKILL.md' or name.endswith(f'/{folder}/SKILL.md'):
                    hits.append((path, name[:-len('SKILL.md')]))
    if len(hits) != 1:
        sys.exit(f'{folder}：在 {SRC} 的压缩包里应该正好找到 1 个 {folder}/SKILL.md，实际找到 {len(hits)} 个')
    return hits[0]


def build(skill, zips):
    folder, out_name = skill['folder'], skill['file']
    src_zip, prefix = find_source(folder, zips)
    parent = prefix[:-len(folder) - 1]   # Skill 文件夹的上一层（包的最外层时是空字符串）
    files = {}      # 新包里的路径 → 内容
    with zipfile.ZipFile(src_zip) as z:
        for info in z.infolist():
            name = real_name(info)
            if info.is_dir() or JUNK.search(name):
                continue
            data = z.read(info)
            if name.startswith(prefix):
                files[f'{folder}/{name[len(prefix):]}'] = data
            elif name.startswith(parent) and '/' not in name[len(parent):] and name.lower().endswith(NOTE_EXT):
                files[name[len(parent):]] = data   # 和 Skill 文件夹放在一起的说明
    if f'{folder}/SKILL.md' not in files:
        sys.exit(f'{folder}：没取到 SKILL.md')
    # SKILL.md 开头写的 name 要和文件夹名一致，AI 助手是按这个名字认 Skill 的
    head = files[f'{folder}/SKILL.md'].decode('utf-8', 'replace')
    m = re.search(r'^name:\s*["\']?([A-Za-z0-9_-]+)', head, re.M)
    if not m or m.group(1) != folder:
        sys.exit(f'{folder}：SKILL.md 里的 name（{m.group(1) if m else "没写"}）和文件夹名不一致')

    os.makedirs(OUT, exist_ok=True)
    out_path = os.path.join(OUT, out_name)
    tmp = out_path + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in sorted(files):
            zi = zipfile.ZipInfo(name, FIXED_TIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, files[name])
    # 核对：新包能正常读，里面每个文件和原件一模一样，没有多也没有少
    with zipfile.ZipFile(tmp) as z:
        bad = z.testzip()
        if bad:
            sys.exit(f'{out_name}：压缩包损坏（{bad}）')
        got = {real_name(i): sha(z.read(i)) for i in z.infolist()}
    want = {n: sha(d) for n, d in files.items()}
    if got != want:
        sys.exit(f'{out_name}：打包后的内容和原件对不上')
    os.replace(tmp, out_path)
    with open(out_path, 'rb') as f:
        raw = f.read()
    notes = [n for n in files if '/' not in n]
    print(f'{out_name}  {len(raw)} 字节  Skill 文件 {len(files) - len(notes)} 个'
          f'{"  说明 " + "、".join(notes) if notes else ""}\n  原件 {os.path.basename(src_zip)}  sha256 {sha(raw)}')


def main():
    if not os.path.isdir(SRC):
        sys.exit(f'找不到放原件的文件夹：{SRC}')
    with open(INDEX, 'r', encoding='utf-8') as f:
        skills = json.load(f)['skills']
    zips = sorted(os.path.join(SRC, n) for n in os.listdir(SRC) if n.lower().endswith('.zip'))
    if not zips:
        sys.exit(f'{SRC} 里没有压缩包')
    for skill in skills:
        for key in ('folder', 'file'):
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', str(skill.get(key, ''))):
                sys.exit(f'清单里 {skill.get("id")} 的 {key} 只能用英文字母、数字、点、横线和下划线')
        build(skill, zips)
    print(f'共 {len(skills)} 个，已放进 {OUT}')


if __name__ == '__main__':
    main()
