"""Prepare the five private case images and two templates from the expanded course folder."""
from argparse import ArgumentParser
from pathlib import Path

DEST = Path(__file__).resolve().parent / 'skills' / 'files' / 'studio'
CASES = {
    'fashion-editorial-soul': 'editorial',
    'brand-film-storyboard': 'film',
    'fashion-lookbook-layout': 'lookbook',
    'fashion-product-fidelity': 'fidelity',
    'official-sku-images': 'sku',
}


def assets(root):
    result = {}
    for folder, name in CASES.items():
        hits = list(root.glob(f'[0-9][0-9]*/{folder}/SKILL.md'))
        if len(hits) != 1:
            raise SystemExit(f'无法唯一定位 {folder}/SKILL.md，请指定含 01 至 05 子目录的文件夹。')
        group = hits[0].parent.parent
        images = list(group.glob('[0-9][0-9]_*.png'))
        if len(images) != 1 or not images[0].read_bytes().startswith(b'\x89PNG\r\n\x1a\n'):
            raise SystemExit(f'{group.name} 需要一张原始 PNG 案例。')
        result[name + '.png'] = images[0]
        if name == 'fidelity':
            reference = hits[0].parent / 'references' / '服装还原模板.txt'
    for src, name in [('01_服装还原', 'fidelity'), ('02_模特选角', 'casting')]:
        path = root / '提示词模板' / (src + '.txt')
        if not path.is_file() or not path.read_text(encoding='utf-8-sig').startswith(src[3:]):
            raise SystemExit(f'请检查 {src}.txt 的文件名及内容。')
        result[name + '.txt'] = path
    if reference.read_bytes() != result['fidelity.txt'].read_bytes():
        raise SystemExit('服装还原原模板与第 04 项附带版本不同，请核对版本。')
    return result


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    files = assets(parser.parse_args().folder)
    for name, source in files.items():
        target = DEST / name
        if target.exists() and target.read_bytes() != source.read_bytes():
            raise SystemExit(f'{name} 与已有资料内容不同，未覆盖。请先核对版本。')
    DEST.mkdir(parents=True, exist_ok=True)
    for name, source in files.items():
        target = DEST / name
        if not target.exists():
            with target.open('xb') as out:
                out.write(source.read_bytes())
        print(f'{name}  {target.stat().st_size:,} bytes')
