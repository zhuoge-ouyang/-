#!/usr/bin/env python3
"""AI 试衣工作台的账号文件（在本机运行，不在服务器上运行）。

生成的文件都放在 key 文件夹，不放进网站项目：
- 账号明文表（CSV，给管理员发账号用）：只在本机，不上传。
- 账号哈希表（JSON，上传到服务器 /etc/tryon-auth/users.json）：只有加盐哈希，没有明文。
- 管理员账号：明文 key\\AI试衣工作台管理员账号.txt，哈希 key\\tryon-admin.json（上传到 /etc/tryon-auth/admin.json）。

用法：
  python users.py init --count 30          第一次生成 tryon01~tryon30（已存在时拒绝覆盖）
  python users.py admin [--name admin]     生成管理员账号（12 位密码；已存在时拒绝覆盖）

2026-12-04 起后台改用数据库（服务器 /var/lib/tryon-auth/tryon.db）：users.json 只在数据库还没有账号时导入一次。
之后加人、换密码、停用都在后台页面 /tryon/admin 里做；下面的 add / reset / disable 只改本机文件，
对服务器已经不起作用，仅为留档保留。
新密码只写进明文文件，不打印到屏幕。
"""
import argparse
import csv
import hashlib
import json
import os
import re
import secrets
import sys
import time

KEY_DIR = r'D:\project\chaichai\key'
HASH_FILE = os.path.join(KEY_DIR, 'tryon-users.json')
PLAIN_FILE = os.path.join(KEY_DIR, 'AI试衣工作台账号.csv')
ADMIN_HASH_FILE = os.path.join(KEY_DIR, 'tryon-admin.json')
ADMIN_PLAIN_FILE = os.path.join(KEY_DIR, 'AI试衣工作台管理员账号.txt')
ADMIN_PW_LEN = 12
ITER = 200000
# 去掉容易看错的 0/o/1/l/i，方便口头或手抄
ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
PW_LEN = 8
NAME_RE = re.compile(r'^[a-z0-9_-]{2,32}$')


def new_password(n=PW_LEN):
    return ''.join(secrets.choice(ALPHABET) for _ in range(n))


def hash_rec(pw):
    salt = secrets.token_bytes(16)
    return {'salt': salt.hex(), 'iter': ITER,
            'hash': hashlib.pbkdf2_hmac('sha256', pw.encode(), salt, ITER).hex(),
            'updated': time.strftime('%Y-%m-%d %H:%M:%S')}


def load():
    with open(HASH_FILE, encoding='utf-8') as f:
        h = json.load(f)
    plain = {}
    if os.path.exists(PLAIN_FILE):
        with open(PLAIN_FILE, encoding='utf-8-sig', newline='') as f:
            for row in csv.DictReader(f):
                plain[row['账号']] = row
    return h, plain


def save(h, plain):
    # 先写临时文件再改名，写到一半出错也不会把原文件弄坏
    tmp = HASH_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(h, f, ensure_ascii=False, indent=1)
        f.write('\n')
    os.replace(tmp, HASH_FILE)
    tmp = PLAIN_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['账号', '密码', '状态', '更新时间'])
        w.writeheader()
        for name in sorted(plain):
            w.writerow(plain[name])
    os.replace(tmp, PLAIN_FILE)


def set_pw(h, plain, name):
    pw = new_password()
    h['users'][name] = hash_rec(pw)
    plain[name] = {'账号': name, '密码': pw, '状态': '正常', '更新时间': h['users'][name]['updated']}


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('init'); p.add_argument('--count', type=int, default=30); p.add_argument('--prefix', default='tryon')
    sub.add_parser('admin').add_argument('--name', default='admin')
    for c in ('add', 'reset', 'disable'):
        sub.add_parser(c).add_argument('name')
    a = ap.parse_args()

    if a.cmd == 'admin':
        name = a.name.strip().lower()
        if not NAME_RE.match(name):
            sys.exit('账号只能用小写字母、数字、- 和 _，2~32 位')
        if os.path.exists(ADMIN_HASH_FILE) or os.path.exists(ADMIN_PLAIN_FILE):
            sys.exit('管理员账号文件已存在，拒绝覆盖。要换密码请登录后台在自己那一行点“重置密码”。')
        pw = new_password(ADMIN_PW_LEN)
        rec = hash_rec(pw)
        with open(ADMIN_HASH_FILE, 'x', encoding='utf-8', newline='\n') as f:
            json.dump({'name': name, 'salt': rec['salt'], 'iter': rec['iter'], 'hash': rec['hash']}, f)
            f.write('\n')
        with open(ADMIN_PLAIN_FILE, 'x', encoding='utf-8-sig', newline='\r\n') as f:
            f.write(f'AI 试衣工作台管理员账号（{rec["updated"]} 生成）\n'
                    f'后台地址：http://115.29.229.53/tryon/admin\n账号：{name}\n密码：{pw}\n'
                    '这个账号能看所有人的用量、停用账号、改 AI 钥匙，别发给其他人。\n')
        print(f'已生成管理员 {name}\n哈希：{ADMIN_HASH_FILE}（上传到服务器 /etc/tryon-auth/admin.json）\n明文：{ADMIN_PLAIN_FILE}')
        return

    if a.cmd == 'init':
        if os.path.exists(HASH_FILE) or os.path.exists(PLAIN_FILE):
            sys.exit('账号文件已存在，拒绝覆盖。要加人用 add，要换密码用 reset。')
        h, plain = {'version': 1, 'users': {}}, {}
        for i in range(1, a.count + 1):
            set_pw(h, plain, f'{a.prefix}{i:02d}')
        save(h, plain)
        print(f'已生成 {a.count} 个账号')
    else:
        name = a.name.strip().lower()
        if not NAME_RE.match(name):
            sys.exit('账号只能用小写字母、数字、- 和 _，2~32 位')
        h, plain = load()
        exists = name in h['users']
        if a.cmd == 'add' and exists:
            sys.exit(f'{name} 已存在')
        if a.cmd in ('reset', 'disable') and not exists:
            sys.exit(f'{name} 不存在')
        if a.cmd == 'disable':
            h['users'][name]['disabled'] = True
            row = plain.get(name, {'账号': name, '密码': ''})
            row.update({'状态': '已停用', '更新时间': time.strftime('%Y-%m-%d %H:%M:%S')})
            plain[name] = row
        else:
            set_pw(h, plain, name)
        save(h, plain)
        print(f'{a.cmd} {name} 完成，新密码见明文表' if a.cmd != 'disable' else f'已停用 {name}')
    print(f'哈希表：{HASH_FILE}\n明文表：{PLAIN_FILE}')


if __name__ == '__main__':
    main()
