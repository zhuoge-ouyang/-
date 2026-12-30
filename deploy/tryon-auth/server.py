#!/usr/bin/env python3
"""AI 试衣工作台的服务器后台（只用 Python 标准库，不装任何依赖）。

只监听本机 127.0.0.1:8790，外面访问不到，全部经 nginx 转发（见 deploy/nginx.conf）。一个进程干五件事：

1. 登录      /login /logout /check /me
   nginx 把 /tryon/ 下的页面请求先交给 /check 核对 cookie，通过才放行。
2. 生图转发  /gapi/v1beta/models/<模型>:generateContent
   浏览器不再拿谷歌钥匙，把请求发到这里。这里核对登录、生图权限、全员开关、每日上限，
   再用服务器上保存的钥匙转发给上游（谷歌官方或中转地址），按返回的用量给这个账号记账。
   模型名可以写别名 image / text，由后台设置决定实际用哪个模型，换模型不用改网页。
3. 后台      /admin（页面）和 /admin/api/*（只有管理员能用）
   看每人用量和费用；开关登录、开关生图、每日上限；加账号、重置密码；改接口、价格、汇率。
4. 命令行    部署时以服务用户运行，见文件末尾 main()。
5. 使用统计  /gapi/tally（页面报）和 /admin/api/activity*（管理员看）
   现在学员用自己的 Key 从浏览器直连 AI，不经过上面的转发，这台服务器看不到生图请求。
   所以由页面在“一张图生成成功”“打开 / 下载 Skill、复制口令”“Key 检测通过”时报一条，后台按账号记下来。
   这是页面自报的次数（有人关掉上报或改页面就不准），用来看大家用得怎么样，不是账单，也不用来限额。

数据都在 SQLite：/var/lib/tryon-auth/tryon.db（账号、用量明细、页面自报的使用记录、设置）。
设计要点：
- 密码只存加盐 PBKDF2-SHA256。cookie 内容 = 账号|到期时间|密码指纹，用服务器密钥做 HMAC 签名；
  改密码或关掉登录，他手上的旧 cookie 立刻失效。
- 费用 = 返回的 token 用量 × 调用当天生效的单价（设置里按模型、按生效日期配置），当场算好存下，
  以后改价格不影响历史记录。上游返回失败的调用按 0 元记（谷歌对失败请求不收费）。
- 日志和数据库都不存图片、提示词和密码；钥匙只存在数据库里，后台页面只显示末 4 位。
"""
import base64
import csv
import hashlib
import hmac
import http.client
import io
import json
import os
import re
import secrets
import socket
import sqlite3
import ssl
import sys
import threading
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlsplit

# ---------------- 配置 ----------------
DB_PATH = os.environ.get('TRYON_DB', '/var/lib/tryon-auth/tryon.db')
SECRET_FILE = os.environ.get('TRYON_SECRET', '/etc/tryon-auth/secret')
LEGACY_USERS = os.environ.get('TRYON_USERS', '/etc/tryon-auth/users.json')      # 第一版的账号哈希表，首次启动导入
ADMIN_SEED = os.environ.get('TRYON_ADMIN_SEED', '/etc/tryon-auth/admin.json')   # 管理员账号哈希，库里没有时导入
ADMIN_HTML = os.environ.get('TRYON_ADMIN_HTML', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'admin.html'))
HOST = '127.0.0.1'
PORT = int(os.environ.get('TRYON_PORT', '8790'))
COOKIE = 'tryon_session'
COOKIE_PATH = '/tryon/'
MAX_AGE = 12 * 3600                # 单次会话签发凭证最长有效期 12 小时；Cookie 不设 Max-Age，关闭浏览器即失效
LOGIN_PAGE = '/tryon/login'
ADMIN_PAGE = '/tryon/admin'
MAX_BODY = 64 * 1024               # 登录、后台接口的请求上限
MAX_GEN_BODY = 40 * 1024 * 1024    # 生图请求带几张 base64 图片，上限 40MB（nginx 那边也是 40m）
UPSTREAM_TIMEOUT = int(os.environ.get('TRYON_UPSTREAM_TIMEOUT', '240'))   # 连上以后，等 AI 回话最多 240 秒
CONNECT_TIMEOUT = int(os.environ.get('TRYON_CONNECT_TIMEOUT', '15'))      # 连接上游（含代理、加密握手）最多 15 秒，线路不通时尽快告诉用户
PER_USER_INFLIGHT = 5              # 页面一次最多并发 4 张图 + 1 次分析衣服
GLOBAL_INFLIGHT = 12               # 全站同时转发的上限；请求体排到号才读进内存，防止大图把 2G 内存撑爆
QUEUE_WAIT = 60                    # 排队最多等 60 秒；加上连接 15 秒、等回话 240 秒，不超过 nginx 的 330 秒
PW_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'   # 去掉容易看错的 0/o/1/l/i
PW_LEN = 8
PW_ITER = 200000
NAME_RE = re.compile(r'^[a-z0-9_-]{2,32}$')
MODEL_RE = re.compile(r'^[A-Za-z0-9._-]{1,80}$')
GEN_RE = re.compile(r'^/gapi/v1beta/models/([A-Za-z0-9._-]{1,80}):generateContent$')
SIZE_RE = re.compile(rb'"imageSize"\s*:\s*"([0-9A-Za-z]{1,8})"')
FOREVER = 2 ** 62

# 使用统计（页面自报）。只认下面列出的几类事，别的一律不记。
TALLY_KINDS = {
    'image': ('cloth', 'head', 'batch', 'calib', 'campaign'),   # 出图：换衣服 / 换模特头 / 批量换装 / 换头第 1 步的校准头 / 摄影棚（编号沿用 campaign：最早叫「套图裂变」，2026-12-30 上午 10:15 起是「白棚摄影室」，后来两个合成了「摄影棚」）
    'skill': ('view', 'download', 'copy'),          # Skill：打开详情 / 下载 / 复制口令
    'key': ('ok',),                                 # 自己的 Key 检测通过
}
MAX_TALLY_EVENTS = 50              # 页面一次最多报 50 件事
TALLY_PER_MIN = 240                # 每个账号每分钟最多记 240 件事：正常使用远到不了，防止有人刷数把库撑大
TALLY_MAX_AGO = 30 * 86400         # 页面攒着没报上来的事（断网、后台当时没更新），最多往前补记 30 天
ITEM_RE = re.compile(r'^[A-Za-z0-9._-]{0,48}$')   # 出图时是清晰度（如 2K），Skill 时是 Skill 的编号
EID_RE = re.compile(r'^[A-Za-z0-9_-]{8,40}$')

# 单价：美元 / 每百万 token；from = 生效日期（含当天，按服务器本地日期）。
# 来源：谷歌 Gemini API 价格页（2026-12-04 查）；实际以谷歌账单为准，后台“设置”里可以改。
# gemini-3.8-flash 2026 年内是推广价，2027-01-01 起翻倍，这里提前写好，到日子自动切换。
DEFAULT_PRICES = {
    'gemini-nano-banana-2.1': [{'from': '2026-01-01', 'in': 1.50, 'out': 7.50, 'img': 30.0}],
    'gemini-3.8-flash': [{'from': '2026-01-01', 'in': 0.75, 'out': 3.75, 'img': 0.0},
                         {'from': '2027-01-01', 'in': 1.50, 'out': 7.50, 'img': 0.0}],
}
DEFAULTS = {
    'upstream_base': 'https://generativelanguage.googleapis.com',
    'upstream_auth': 'google',        # google = x-goog-api-key 头；bearer = Authorization: Bearer（多数中转）
    'upstream_key': '',
    'upstream_proxy': '',             # 可选：经 http 代理出去，例如 http://127.0.0.1:18888
    'image_model': 'gemini-nano-banana-2.1',
    'text_model': 'gemini-3.8-flash',
    'usd_cny': '6.71',                # 2026-12-01 人民币中间价 6.7069
    'gen_enabled': '1',               # 全员 AI 生成总开关
    'prices': json.dumps(DEFAULT_PRICES),
}
SETTING_KEYS_CLI = ('upstream_key', 'upstream_base', 'upstream_auth', 'upstream_proxy')

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  name TEXT PRIMARY KEY,
  salt TEXT NOT NULL, iter INTEGER NOT NULL, hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',          -- user / admin
  login_ok INTEGER NOT NULL DEFAULT 1,        -- 0 = 禁止登录（旧 cookie 也立刻失效）
  api_ok INTEGER NOT NULL DEFAULT 1,          -- 0 = 能登录、能用本地功能，但不能调 AI
  daily_limit INTEGER,                        -- 每天最多出图张数；NULL = 不限
  note TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS usage(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL, user TEXT NOT NULL, model TEXT NOT NULL,
  kind TEXT NOT NULL,                         -- image 生图 / text 分析衣服
  status TEXT NOT NULL,                       -- ok / error 上游失败 / denied 被拦（没权限、暂停、超上限）
  http INTEGER, images INTEGER NOT NULL DEFAULT 0,
  in_tok INTEGER NOT NULL DEFAULT 0, out_tok INTEGER NOT NULL DEFAULT 0,
  think_tok INTEGER NOT NULL DEFAULT 0, img_tok INTEGER NOT NULL DEFAULT 0,
  cost REAL,                                  -- 美元；NULL = 这个模型没设价格
  ms INTEGER, size TEXT, req_bytes INTEGER, resp_bytes INTEGER, err TEXT
);
CREATE INDEX IF NOT EXISTS usage_user_ts ON usage(user, ts);
CREATE INDEX IF NOT EXISTS usage_ts ON usage(ts);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- 页面自报的使用记录（学员用自己的 Key 直连 AI 时，上面的 usage 表记不到）。不存图片、提示词和 Key。
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL, user TEXT NOT NULL,
  type TEXT NOT NULL,                         -- image 出图 / skill 用 Skill / key 自己的 Key 检测通过
  kind TEXT NOT NULL,                         -- 见 TALLY_KINDS
  item TEXT NOT NULL DEFAULT '',              -- Skill 的编号；出图时是清晰度（1K / 2K / 4K）
  n INTEGER NOT NULL DEFAULT 1,               -- 张数或次数
  eid TEXT NOT NULL,                          -- 页面给每件事起的随机编号：网络不好重发时不会记两次
  UNIQUE(user, eid)
);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS events_user_ts ON events(user, ts);
"""

# 账号不存在时也算一遍同样强度的哈希，让“账号不存在”和“密码错”耗时一样，猜不出哪些账号存在。
_DUMMY = {'salt': '00' * 16, 'iter': PW_ITER, 'hash': '00' * 32}
SECRET = b''
INFLIGHT = {}                      # 账号 -> [进行中的调用数, 其中生图数]
INFLIGHT_LOCK = threading.Lock()
GLOBAL_SEM = threading.BoundedSemaphore(GLOBAL_INFLIGHT)
TALLY_RATE = {}                    # 账号 -> [这一分钟从什么时候算起, 已记几件]
TALLY_LOCK = threading.Lock()


def log(event, user='-', ip='-'):
    sys.stderr.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")} {event} user={user} ip={ip}\n')
    sys.stderr.flush()


# ---------------- 时间与价格 ----------------
def now():
    return int(time.time())


def day_str(ts=None):
    return time.strftime('%Y-%m-%d', time.localtime(now() if ts is None else ts))


def day_start(d):
    return int(time.mktime(time.strptime(d, '%Y-%m-%d')))


def range_bounds(rng, frm=None, to=None):
    """把“今天 / 近 7 天 / 本月 / 上月 / 全部 / 自定义”换成 [开始, 结束) 两个时间戳（服务器本地时间，国内无夏令时）。"""
    t = time.localtime()
    today = day_start(time.strftime('%Y-%m-%d', t))
    if rng == 'today':
        return today, today + 86400
    if rng == '7d':
        return today - 6 * 86400, today + 86400
    if rng == 'month':
        return day_start(time.strftime('%Y-%m-01', t)), today + 86400
    if rng == 'lastmonth':
        y, m = (t.tm_year, t.tm_mon - 1) if t.tm_mon > 1 else (t.tm_year - 1, 12)
        return day_start(f'{y:04d}-{m:02d}-01'), day_start(time.strftime('%Y-%m-01', t))
    if rng == 'custom' and frm and to:
        return day_start(frm), day_start(to) + 86400
    return 0, FOREVER


def effective_price(prices, model, d):
    best = None
    for p in prices.get(model) or []:
        if p.get('from', '') <= d and (best is None or p['from'] >= best['from']):
            best = p
    return best


def parse_usage(j):
    """从谷歌返回里取用量。candidatesTokenCount 包含图片 token（总数 = 输入 + 候选 + 思考），
    其中 modality 为 IMAGE 的部分按图片价，其余按文字价；思考 token 按文字输出价。"""
    um = j.get('usageMetadata') or {}

    def num(v):
        try:
            return max(0, int(v or 0))
        except (TypeError, ValueError):
            return 0
    cand = num(um.get('candidatesTokenCount'))
    img = sum(num(d.get('tokenCount')) for d in (um.get('candidatesTokensDetails') or [])
              if isinstance(d, dict) and d.get('modality') == 'IMAGE')
    images, finish = 0, ''
    for c in j.get('candidates') or []:
        c = c or {}
        finish = finish or str(c.get('finishReason') or '')
        for p in ((c.get('content') or {}).get('parts') or []):
            d = (p or {}).get('inlineData') or (p or {}).get('inline_data')
            if isinstance(d, dict) and d.get('data'):
                images += 1
    block = str(((j.get('promptFeedback') or {}).get('blockReason')) or '')
    return {'in': num(um.get('promptTokenCount')), 'out': max(0, cand - img), 'think': num(um.get('thoughtsTokenCount')),
            'img': img, 'images': images, 'note': ('拦截：' + block) if block else (finish if finish and finish != 'STOP' else '')}


def calc_cost(prices, model, d, u):
    p = effective_price(prices, model, d)
    if not p:
        return None
    return round((u['in'] * float(p.get('in', 0)) + (u['out'] + u['think']) * float(p.get('out', 0))
                  + u['img'] * float(p.get('img', 0))) / 1e6, 6)


# ---------------- 数据库 ----------------
def db():
    c = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)   # 自动提交；需要时手动 BEGIN
    c.row_factory = sqlite3.Row
    return c


def get_settings(c):
    s = dict(DEFAULTS)
    s.update({r['key']: r['value'] for r in c.execute('SELECT key, value FROM settings')})
    return s


def set_setting(c, k, v):
    c.execute('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', (k, v))


def init_db():
    d = os.path.dirname(DB_PATH)
    if d:
        os.makedirs(d, exist_ok=True)
    with closing(db()) as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.executescript(SCHEMA)
        for k, v in DEFAULTS.items():
            c.execute('INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)', (k, v))
        if c.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 0 and os.path.exists(LEGACY_USERS):
            import_legacy(c)
        seed_admin(c)


def import_legacy(c):
    """第一版的账号在 users.json 里（哈希相同），搬进数据库；大家已经登录的 cookie 照样有效。"""
    try:
        with open(LEGACY_USERS, encoding='utf-8') as f:
            data = json.load(f).get('users', {})
    except (OSError, ValueError) as e:
        log(f'legacy-import-skip {e}')
        return
    t, n = now(), 0
    for name, r in data.items():
        if NAME_RE.match(name):
            c.execute('INSERT OR IGNORE INTO users(name, salt, iter, hash, role, login_ok, api_ok, daily_limit, note, created, updated)'
                      " VALUES(?, ?, ?, ?, 'user', ?, 1, NULL, '', ?, ?)",
                      (name, r['salt'], int(r['iter']), r['hash'], 0 if r.get('disabled') else 1, t, t))
            n += 1
    log(f'legacy-imported count={n}')


def seed_admin(c):
    try:
        with open(ADMIN_SEED, encoding='utf-8') as f:
            r = json.load(f)
    except (OSError, ValueError):
        return
    name = str(r.get('name', 'admin'))
    if not NAME_RE.match(name) or c.execute('SELECT 1 FROM users WHERE name=?', (name,)).fetchone():
        return
    t = now()
    c.execute('INSERT INTO users(name, salt, iter, hash, role, login_ok, api_ok, daily_limit, note, created, updated)'
              " VALUES(?, ?, ?, ?, 'admin', 1, 1, NULL, '管理员', ?, ?)", (name, r['salt'], int(r['iter']), r['hash'], t, t))
    log('admin-seeded', name)


def images_today(c, name):
    lo, _ = range_bounds('today')
    return c.execute("SELECT COALESCE(SUM(images), 0) FROM usage WHERE user=? AND status='ok' AND ts>=?", (name, lo)).fetchone()[0]


def record(user, model, kind, status, **kw):
    cols = ['ts', 'user', 'model', 'kind', 'status'] + list(kw)
    vals = [now(), user, model, kind, status] + list(kw.values())
    with closing(db()) as c:
        c.execute(f'INSERT INTO usage({", ".join(cols)}) VALUES({", ".join("?" * len(cols))})', vals)


# ---------------- 密码与登录凭证 ----------------
def new_password():
    return ''.join(secrets.choice(PW_ALPHABET) for _ in range(PW_LEN))


def hash_pw(pw):
    salt = secrets.token_bytes(16)
    return {'salt': salt.hex(), 'iter': PW_ITER, 'hash': hashlib.pbkdf2_hmac('sha256', pw.encode('utf-8'), salt, PW_ITER).hex()}


def pw_matches(pw, rec):
    calc = hashlib.pbkdf2_hmac('sha256', pw.encode('utf-8'), bytes.fromhex(rec['salt']), int(rec['iter'])).hex()
    return hmac.compare_digest(calc, rec['hash'])


def fingerprint(pw_hash):
    return hashlib.sha256(pw_hash.encode()).hexdigest()[:16]


def b64e(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def b64d(s):
    return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))


def make_cookie(user, pw_hash):
    payload = f'{user}|{now() + MAX_AGE}|{fingerprint(pw_hash)}'.encode()
    sig = hmac.new(SECRET, payload, hashlib.sha256).hexdigest()
    return ('Set-Cookie', f'{COOKIE}={b64e(payload)}.{sig}; Path={COOKIE_PATH}; HttpOnly; SameSite=Lax')


def clear_cookie():
    return ('Set-Cookie', f'{COOKIE}=; Path={COOKIE_PATH}; Max-Age=0; HttpOnly; SameSite=Lax')


def read_token(token):
    """凭证有效且账号允许登录，就返回账号那一行（dict），否则 None。"""
    try:
        p, sig = token.split('.', 1)
        payload = b64d(p)
    except (ValueError, TypeError):
        return None
    if not hmac.compare_digest(hmac.new(SECRET, payload, hashlib.sha256).hexdigest(), sig):
        return None
    try:
        user, exp, fp = payload.decode().split('|')
        exp = int(exp)
    except (ValueError, UnicodeDecodeError):
        return None
    if exp < now():
        return None
    with closing(db()) as c:
        row = c.execute('SELECT * FROM users WHERE name=?', (user,)).fetchone()
    if not row or not row['login_ok'] or not hmac.compare_digest(fingerprint(row['hash']), fp):
        return None
    return dict(row)


def cookie_value(header):
    for part in (header or '').split(';'):
        k, _, v = part.strip().partition('=')
        if k == COOKIE:
            return v
    return None


# ---------------- 上游 ----------------
class ConnectFailed(Exception):
    """连不上上游（地址不通、被拒、代理不通、加密握手失败），还没把请求发出去，上游肯定没收费。"""


def upstream_call(s, model, method, body, timeout):
    """把请求发给上游，返回 (状态码, 原始返回)。
    连接和等回话分开计时：线路不通时 15 秒内抛 ConnectFailed（不用让人干等 4 分钟）；
    连上以后生成慢是正常的，按 timeout 等。不读系统环境变量里的代理，只认设置里的 upstream_proxy。"""
    base = urlsplit(s['upstream_base'].rstrip('/'))
    https = base.scheme == 'https'
    port = base.port or (443 if https else 80)
    path = f"{base.path}/v1beta/models/{quote(model, safe='')}:{method}"
    headers = {'Content-Type': 'application/json'}
    if s['upstream_auth'] == 'bearer':
        headers['Authorization'] = 'Bearer ' + s['upstream_key']
    else:
        headers['x-goog-api-key'] = s['upstream_key']
    proxy = s['upstream_proxy'].strip()
    ctx = ssl.create_default_context() if https else None
    if proxy:
        p = urlsplit(proxy)
        if https:                                   # 经 http 代理开隧道（CONNECT）访问 https 地址
            conn = http.client.HTTPSConnection(p.hostname, p.port or 80, timeout=CONNECT_TIMEOUT, context=ctx)
            conn.set_tunnel(base.hostname, port)
        else:                                       # 经 http 代理访问 http 地址：请求里写完整网址
            conn = http.client.HTTPConnection(p.hostname, p.port or 80, timeout=CONNECT_TIMEOUT)
            path = f'http://{base.netloc}{path}'
    elif https:
        conn = http.client.HTTPSConnection(base.hostname, port, timeout=CONNECT_TIMEOUT, context=ctx)
    else:
        conn = http.client.HTTPConnection(base.hostname, port, timeout=CONNECT_TIMEOUT)
    try:
        try:
            conn.connect()
        except (OSError, http.client.HTTPException) as e:
            raise ConnectFailed(f'{type(e).__name__}: {e}') from e
        conn.sock.settimeout(timeout)
        conn.request('POST', path, body=body, headers=headers)
        r = conn.getresponse()
        return r.status, r.read()
    finally:
        conn.close()


def upstream_msg(data):
    try:
        j = json.loads(data.decode('utf-8', 'replace'))
        m = (j.get('error') or {}).get('message') if isinstance(j, dict) else None
        if m:
            return str(m)[:300]
    except ValueError:
        pass
    return data[:200].decode('utf-8', 'replace')


def is_timeout(e):
    return isinstance(e, (socket.timeout, TimeoutError)) or isinstance(getattr(e, 'reason', None), (socket.timeout, TimeoutError))


# ---------------- 请求处理 ----------------
class Handler(BaseHTTPRequestHandler):
    server_version = 'tryon-auth'
    sys_version = ''

    def log_message(self, *a):  # 访问日志交给 nginx，这里只记登录、生图、后台操作
        pass

    def ip(self):
        return self.headers.get('X-Real-IP') or self.client_address[0]

    def send(self, code, body=None, headers=(), raw=None, ctype='application/json; charset=utf-8'):
        data = raw if raw is not None else (b'' if body is None else json.dumps(body, ensure_ascii=False).encode('utf-8'))
        self.send_response(code)
        self.send_header('Cache-Control', 'no-store')
        for k, v in headers:
            self.send_header(k, v)
        if data:
            self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if data and self.command != 'HEAD':
            self.wfile.write(data)

    def gerr(self, code, msg, status='FAILED_PRECONDITION'):
        """生图接口的错误用谷歌的格式回，网页会显示成“接口返回 403：……”。"""
        self.send(code, {'error': {'code': code, 'message': msg, 'status': status}})

    def body_bytes(self, limit):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            return None
        if n < 0 or n > limit:
            return None
        return self.rfile.read(n) if n else b''

    def json_body(self):
        raw = self.body_bytes(MAX_BODY)
        if raw is None:
            return None
        if 'json' not in (self.headers.get('Content-Type') or ''):
            return {k: v[0] for k, v in parse_qs(raw.decode('utf-8', 'replace')).items()}
        try:
            v = json.loads(raw.decode('utf-8') or '{}')
        except (ValueError, UnicodeDecodeError):
            return None
        return v if isinstance(v, dict) else None

    def session_user(self):
        return read_token(cookie_value(self.headers.get('Cookie')) or '')

    def route(self):
        u = urlsplit(self.path)
        return u.path, {k: v[0] for k, v in parse_qs(u.query).items()}

    # ---------- GET ----------
    def do_GET(self):
        path, q = self.route()
        try:
            if path == '/check':                       # nginx auth_request：204 放行，401 拦下
                user = self.session_user()
                if user:
                    self.send(204, headers=[('X-Tryon-User', user['name'])])
                else:
                    self.send(401)
            elif path == '/logout':
                log('logout', ip=self.ip())
                self.send(302, headers=[clear_cookie(), ('Location', LOGIN_PAGE)])
            elif path == '/me':
                self.me()
            elif path in ('/admin', '/admin/'):
                self.admin_page()
            elif path.startswith('/admin/api/'):
                admin = self.require_admin()
                if admin:
                    self.admin_get(path[len('/admin/api/'):], q)
            else:
                self.send(404, {'ok': False})
        except (BrokenPipeError, ConnectionResetError):
            pass

    # ---------- POST ----------
    def do_POST(self):
        path, _ = self.route()
        try:
            m = GEN_RE.match(path)
            if m:
                self.gen(m.group(1))
            elif path == '/gapi/tally':                # 借用 nginx 里已有的 /tryon/gapi/ 转发，不用改 nginx
                self.tally()
            elif path == '/login':
                self.login()
            elif path == '/logout':
                self.send(200, {'ok': True}, [clear_cookie()])
            elif path.startswith('/admin/api/'):
                data = self.json_body()                # 先把请求读完再判断权限
                admin = self.require_admin(write=True)
                if not admin:
                    return
                if data is None:
                    return self.send(400, {'ok': False, 'error': '请求格式不对'})
                self.admin_post(path[len('/admin/api/'):], data, admin)
            else:
                self.send(404, {'ok': False})
        except (BrokenPipeError, ConnectionResetError):
            pass

    # ---------- 登录 ----------
    def login(self):
        data = self.json_body()
        if data is None:
            return self.send(413, {'ok': False, 'error': 'too_large'})
        user = str(data.get('username', '')).strip().lower()[:64]
        password = str(data.get('password', ''))[:256]
        with closing(db()) as c:
            row = c.execute('SELECT * FROM users WHERE name=?', (user,)).fetchone()
        rec = dict(row) if row else None
        ok = pw_matches(password, rec or _DUMMY) and rec is not None and password != ''
        if ok and not rec['login_ok']:
            log('login-disabled', user, self.ip())
            return self.send(403, {'ok': False, 'error': 'disabled'})
        if ok:
            log('login-ok', user, self.ip())
            return self.send(200, {'ok': True, 'user': user, 'role': rec['role']}, [make_cookie(user, rec['hash'])])
        log('login-fail', user or '-', self.ip())
        self.send(401, {'ok': False, 'error': 'bad_credentials'})

    def me(self):
        u = self.session_user()
        if not u:
            return self.send(401, {'ok': False})
        with closing(db()) as c:
            s = get_settings(c)
            today = images_today(c, u['name'])
        self.send(200, {'ok': True, 'user': u['name'], 'role': u['role'], 'api_ok': bool(u['api_ok']),
                        'daily_limit': u['daily_limit'], 'today_images': today, 'gen_enabled': s['gen_enabled'] == '1'})

    # ---------- 生图转发 ----------
    def drain(self):
        """不收的请求体也要读完再回话：nginx 还在发数据时这边先关连接，用户会看到 502 而不是我们的中文原因。"""
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            return
        while n > 0:
            chunk = self.rfile.read(min(n, 65536))
            if not chunk:
                break
            n -= len(chunk)

    def gen(self, model_req):
        # 顺序：先看请求头（登录、权限、上限、排队），轮到了才把几 MB 的图片读进内存；被拦的请求边读边丢。
        try:
            clen = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            clen = -1
        if not 0 < clen <= MAX_GEN_BODY:
            self.close_connection = True
            return self.gerr(413, '图片太大了，请换小一点的图再试。', 'INVALID_ARGUMENT')
        user = self.session_user()
        if not user:
            self.drain()
            return self.gerr(401, '登录已过期，请刷新页面重新登录。', 'UNAUTHENTICATED')
        name = user['name']
        with closing(db()) as c:
            s = get_settings(c)
        if model_req in ('image', s['image_model']):
            kind, model = 'image', s['image_model']
        elif model_req in ('text', s['text_model']):
            kind, model = 'text', s['text_model']
        else:
            self.drain()
            return self.gerr(403, f'后台没开放这个模型：{model_req}', 'PERMISSION_DENIED')

        def deny(code, msg, status, why=None):
            self.drain()
            if why:
                record(name, model, kind, 'denied', req_bytes=clen, err=why)
            return self.gerr(code, msg, status)

        if s['gen_enabled'] != '1':
            return deny(503, '管理员暂停了 AI 生成，请稍后再试。', 'UNAVAILABLE', '管理员暂停了全员生成')
        if not user['api_ok']:
            return deny(403, '你的 AI 生成权限已被管理员关闭，有需要请联系管理员。', 'PERMISSION_DENIED', '生图权限已关闭')
        if not s['upstream_key']:
            return deny(503, '服务器还没配置 AI 钥匙，请联系管理员。', 'UNAVAILABLE')

        with INFLIGHT_LOCK:                             # 占位：同一账号的并发数和当日上限一起算，防止并发时超额
            cur = INFLIGHT.get(name, [0, 0])
            limit = user['daily_limit']
            over = None
            if cur[0] >= PER_USER_INFLIGHT:
                over = 'busy'
            elif kind == 'image' and limit is not None:
                with closing(db()) as c:
                    if images_today(c, name) + cur[1] >= limit:
                        over = 'limit'
            if not over:
                INFLIGHT[name] = [cur[0] + 1, cur[1] + (kind == 'image')]
        if over == 'busy':
            return deny(429, '同时生成的太多了，等当前的完成再试。', 'RESOURCE_EXHAUSTED')
        if over == 'limit':
            return deny(429, f'今天的出图次数用完了（每天 {limit} 张），明天再来，或联系管理员。', 'RESOURCE_EXHAUSTED', f'超出每日上限 {limit} 张')
        try:
            if not GLOBAL_SEM.acquire(timeout=QUEUE_WAIT):
                return deny(503, '现在用的人太多，请稍后再试。', 'UNAVAILABLE')
            try:                                        # 排到号了：同时在内存里的大请求最多 GLOBAL_INFLIGHT 个
                self.forward(name, kind, model, s, clen)
            finally:
                GLOBAL_SEM.release()
        finally:
            with INFLIGHT_LOCK:
                cur = INFLIGHT.get(name, [1, 0])
                cur = [cur[0] - 1, cur[1] - (kind == 'image')]
                if cur[0] <= 0:
                    INFLIGHT.pop(name, None)
                else:
                    INFLIGHT[name] = cur

    def forward(self, name, kind, model, s, clen):
        """读请求体 → 用服务器的钥匙转发给上游 → 按返回的用量记账 → 原样回给浏览器。"""
        try:
            body = self.rfile.read(clen)
        except OSError:
            body = b''
        if len(body) != clen:                           # 浏览器中途断开：没发给上游，不记账
            self.close_connection = True
            return
        size_m = SIZE_RE.search(body)
        base = {'req_bytes': clen, 'size': size_m.group(1).decode() if size_m else None}
        t0 = time.time()
        try:
            status, data = upstream_call(s, model, 'generateContent', body, UPSTREAM_TIMEOUT)
        except Exception as e:                          # 连不上 / 超时 / 中途断开：记一笔失败，回中文原因
            ms = int((time.time() - t0) * 1000)
            if isinstance(e, ConnectFailed):            # 请求还没发出去，上游肯定没收费
                record(name, model, kind, 'error', cost=0.0, ms=ms, err=f'连不上上游：{e}'[:300], **base)
                log(f'gen-fail {kind} {model} connect ms={ms}', name, self.ip())
                return self.gerr(502, '服务器连不上 AI 接口，请联系管理员检查线路。', 'UNAVAILABLE')
            # 请求已经发出去了：可能是我们这边不等了，也可能是连接中途断了；上游可能其实做完了并照常收费，
            # 记账时注明，按 0 元记（拿不到用量，没法算）
            timeout = is_timeout(e)
            why = '上游超时（这次上游可能仍会收费）' if timeout else f'和上游的连接中断（这次上游可能仍会收费）：{type(e).__name__}'
            record(name, model, kind, 'error', cost=0.0, ms=ms, err=why[:300], **base)
            log(f'gen-fail {kind} {model} {"timeout" if timeout else type(e).__name__} ms={ms}', name, self.ip())
            if timeout:
                return self.gerr(504, 'AI 接口太久没有回应，请稍后再试。', 'DEADLINE_EXCEEDED')
            return self.gerr(502, '和 AI 接口的连接中断了，请稍后再试。', 'UNAVAILABLE')
        del body
        ms = int((time.time() - t0) * 1000)
        if status != 200:                               # 上游拒绝或出错：不收费，记原因，原样回给页面
            record(name, model, kind, 'error', http=status, cost=0.0, ms=ms, resp_bytes=len(data), err=upstream_msg(data), **base)
            log(f'gen-error {kind} {model} http={status} ms={ms}', name, self.ip())
            return self.send(status, raw=data)
        try:
            j = json.loads(data.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            j = {}
        u = parse_usage(j if isinstance(j, dict) else {})
        del j
        cost = calc_cost(json.loads(s['prices']), model, day_str(), u)
        record(name, model, kind, 'ok', http=200, images=u['images'], in_tok=u['in'], out_tok=u['out'], think_tok=u['think'],
               img_tok=u['img'], cost=cost, ms=ms, resp_bytes=len(data), err=u['note'] or None, **base)
        log(f'gen-ok {kind} {model} images={u["images"]} cost={cost} ms={ms}', name, self.ip())
        self.send(200, raw=data)

    # ---------- 使用统计（页面自己报上来的） ----------
    def tally(self):
        """记下页面报来的几件事：谁、什么时候、哪类事、几次。不收图片、提示词和 Key。
        不合规矩的条目直接跳过、照样回成功：页面收到成功才会把这批从本机划掉，否则一条坏数据会卡住后面所有的。"""
        data = self.json_body()                        # 先把请求读完再判断登录
        if data is None:
            self.close_connection = True               # 太大或不是 JSON：可能还有没读完的内容，回完话就断开
            return self.send(400, {'ok': False, 'error': '请求格式不对'})
        user = self.session_user()
        if not user:
            return self.send(401, {'ok': False, 'error': '登录已过期'})
        # 要求自定义请求头：别的网站没法让浏览器带着这个头跨站发请求（防止借别人的登录状态刷数）
        if self.headers.get('X-Requested-With') != 'tryon-page':
            return self.send(403, {'ok': False, 'error': '请求来源不对'})
        events = data.get('events')
        if not isinstance(events, list) or not 0 < len(events) <= MAX_TALLY_EVENTS:
            return self.send(400, {'ok': False, 'error': '请求格式不对'})
        name, t, rows = user['name'], now(), []
        for e in events:
            if not isinstance(e, dict):
                continue
            typ, kind, item, eid = e.get('type'), e.get('kind'), e.get('item', ''), e.get('id')
            if not isinstance(typ, str) or not isinstance(kind, str) or kind not in TALLY_KINDS.get(typ, ()):
                continue
            # 用 fullmatch：match 配 $ 会放过末尾多一个换行符的字符串
            if not isinstance(item, str) or not ITEM_RE.fullmatch(item) or not isinstance(eid, str) or not EID_RE.fullmatch(eid):
                continue
            n = e.get('n', 1) if typ == 'image' else 1   # 张数只有出图才看；Skill、Key 一件事就是 1 次
            ago = e.get('ago', 0)                        # 这件事发生在多少秒以前（页面攒着后来才报的，按发生的时间记）
            if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= 16:
                continue
            if isinstance(ago, bool) or not isinstance(ago, (int, float)) or ago != ago:   # 最后一项是排除 NaN
                continue
            rows.append((t - int(min(max(ago, 0), TALLY_MAX_AGO)), name, typ, kind, item, n, eid))
        with TALLY_LOCK:
            win = TALLY_RATE.get(name)
            if not win or t - win[0] >= 60:
                win = TALLY_RATE[name] = [t, 0]
            over = win[1] + len(rows) > TALLY_PER_MIN
            if not over:
                win[1] += len(rows)
        if over:                                        # 页面会留着这批，下次再报
            log(f'tally-busy rows={len(rows)}', name, self.ip())
            return self.send(429, {'ok': False, 'error': '报得太频繁，稍后再报'})
        saved = 0
        try:
            with closing(db()) as c:
                c.execute('BEGIN')
                for r in rows:                          # 同一账号同一编号已经记过的，直接忽略
                    saved += c.execute('INSERT OR IGNORE INTO events(ts, user, type, kind, item, n, eid) VALUES(?, ?, ?, ?, ?, ?, ?)', r).rowcount
                c.execute('COMMIT')
        except sqlite3.Error as e:                      # 没记上：告诉页面失败，它会留着下次再报
            log(f'tally-fail {type(e).__name__}: {e}', name, self.ip())
            return self.send(503, {'ok': False, 'error': '暂时记不上，稍后再报'})
        self.send(200, {'ok': True, 'saved': saved, 'skipped': len(events) - len(rows)})

    # ---------- 后台 ----------
    def require_admin(self, write=False):
        user = self.session_user()
        if not user:
            self.send(401, {'ok': False, 'error': '登录已过期，请重新登录'})
            return None
        if user['role'] != 'admin':
            self.send(403, {'ok': False, 'error': '这个账号没有后台权限'})
            return None
        # 写操作要求自定义请求头：别的网站没法伪造带这个头的跨站请求（防 CSRF）
        if write and self.headers.get('X-Requested-With') != 'tryon-admin':
            self.send(403, {'ok': False, 'error': '请求来源不对'})
            return None
        return user

    def admin_page(self):
        user = self.session_user()
        if not user:
            return self.send(302, headers=[('Location', LOGIN_PAGE + '?next=' + ADMIN_PAGE)])
        if user['role'] != 'admin':
            page = ('<!doctype html><meta charset="utf-8"><title>没有权限</title>'
                    '<p style="font:16px/1.8 sans-serif;padding:48px">这个账号没有后台权限。<a href="/tryon/logout">换个账号登录</a></p>')
            return self.send(403, raw=page.encode('utf-8'), ctype='text/html; charset=utf-8')
        with open(ADMIN_HTML, 'rb') as f:
            # 不许别的网站把后台嵌进去（防止被骗着点到停用、重置这类按钮）
            self.send(200, raw=f.read(), ctype='text/html; charset=utf-8',
                      headers=[('X-Frame-Options', 'DENY'), ('Referrer-Policy', 'same-origin')])

    def admin_get(self, what, q):
        if what == 'summary':
            return self.send(200, self.summary(q))
        if what == 'records':
            return self.send(200, self.records(q))
        if what == 'export.csv':
            return self.export(q)
        if what == 'settings':
            return self.send(200, self.settings_view())
        if what == 'activity':
            return self.send(200, self.activity(q))
        if what == 'activity-records':
            return self.send(200, self.activity_records(q))
        if what == 'activity.csv':
            return self.activity_export(q)
        self.send(404, {'ok': False})

    def admin_post(self, what, data, admin):
        try:
            if what == 'user':
                return self.send(200, self.user_update(data, admin))
            if what == 'user/new':
                return self.send(200, self.user_new(data, admin))
            if what == 'user/reset':
                res, hdrs = self.user_reset(data, admin)
                return self.send(200, res, hdrs)
            if what == 'settings':
                return self.send(200, self.settings_save(data, admin))
            if what == 'test-upstream':
                return self.send(200, self.test_upstream())
            self.send(404, {'ok': False})
        except ValueError as e:                        # 校验不通过：把原因直接告诉页面
            self.send(400, {'ok': False, 'error': str(e)})

    AGG_SQL = """SELECT user,
      COALESCE(SUM(CASE WHEN status='ok' THEN images END), 0) AS images,
      COALESCE(SUM(CASE WHEN status='ok' AND kind='image' THEN 1 END), 0) AS image_calls,
      COALESCE(SUM(CASE WHEN status='ok' AND kind='text' THEN 1 END), 0) AS text_calls,
      COALESCE(SUM(CASE WHEN status='error' THEN 1 END), 0) AS errors,
      COALESCE(SUM(CASE WHEN status='denied' THEN 1 END), 0) AS denied,
      COALESCE(SUM(cost), 0) AS cost,
      COALESCE(SUM(CASE WHEN status='ok' AND cost IS NULL THEN 1 END), 0) AS unpriced,
      COALESCE(SUM(req_bytes), 0) + COALESCE(SUM(resp_bytes), 0) AS bytes,
      MAX(ts) AS last_ts
    FROM usage WHERE ts>=? AND ts<? GROUP BY user"""

    def bounds(self, q):
        rng = q.get('range', 'today')
        try:
            return rng, range_bounds(rng, q.get('from'), q.get('to'))
        except ValueError:
            raise ValueError('日期格式不对，应为 2026-12-04 这样')

    def summary(self, q):
        try:
            rng, (lo, hi) = self.bounds(q)
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        tlo, thi = range_bounds('today')
        with closing(db()) as c:
            users = [dict(r) for r in c.execute('SELECT name, role, login_ok, api_ok, daily_limit, note, created FROM users ORDER BY name')]
            agg = {r['user']: dict(r) for r in c.execute(self.AGG_SQL, (lo, hi))}
            today = {r['user']: r['n'] for r in c.execute(
                "SELECT user, COALESCE(SUM(images), 0) AS n FROM usage WHERE status='ok' AND ts>=? AND ts<? GROUP BY user", (tlo, thi))}
            last = {r['user']: r['t'] for r in c.execute("SELECT user, MAX(ts) AS t FROM usage WHERE status='ok' GROUP BY user")}
            s = get_settings(c)
        known = {u['name'] for u in users}
        users += [{'name': n, 'role': 'gone', 'login_ok': 0, 'api_ok': 0, 'daily_limit': None, 'note': '（账号已不存在）', 'created': 0}
                  for n in agg if n not in known]
        keys = ('images', 'image_calls', 'text_calls', 'errors', 'denied', 'cost', 'unpriced', 'bytes')
        rows, totals = [], {k: 0 for k in keys}
        for u in users:
            a = agg.get(u['name'], {})
            row = {**u, **{k: a.get(k, 0) for k in keys}, 'today_images': today.get(u['name'], 0), 'last_ts': last.get(u['name'])}
            row['cost'] = round(row['cost'], 6)
            rows.append(row)
            for k in keys:
                totals[k] += row[k]
        totals['cost'] = round(totals['cost'], 6)
        totals['active'] = sum(1 for r in rows if r['image_calls'] or r['text_calls'])
        return {'ok': True, 'range': rng, 'from': day_str(lo) if lo else None, 'to': day_str(hi - 1) if hi < FOREVER else None,
                'usd_cny': float(s['usd_cny']), 'gen_enabled': s['gen_enabled'] == '1', 'key_set': bool(s['upstream_key']),
                'image_model': s['image_model'], 'text_model': s['text_model'], 'users': rows, 'totals': totals}

    def records(self, q):
        try:
            _, (lo, hi) = self.bounds(q)
            limit = min(2000, max(1, int(q.get('limit') or 200)))
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        sql, args = 'SELECT * FROM usage WHERE ts>=? AND ts<?', [lo, hi]
        if q.get('user'):
            sql += ' AND user=?'
            args.append(q['user'])
        sql += ' ORDER BY id DESC LIMIT ?'
        args.append(limit)
        with closing(db()) as c:
            return {'ok': True, 'records': [dict(r) for r in c.execute(sql, args)]}

    def export(self, q):
        try:
            rng, (lo, hi) = self.bounds(q)
        except ValueError as e:
            return self.send(400, {'ok': False, 'error': str(e)})
        with closing(db()) as c:
            rate = float(get_settings(c)['usd_cny'])
            rows = c.execute('SELECT * FROM usage WHERE ts>=? AND ts<? ORDER BY id', (lo, hi)).fetchall()
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(['时间', '账号', '类型', '模型', '结果', '出图张数', '清晰度', '输入token', '文字输出token', '思考token',
                    '图片token', '费用(美元)', '费用(人民币,估算)', '耗时(秒)', '说明'])
        kinds, sts = {'image': '生图', 'text': '分析衣服'}, {'ok': '成功', 'error': '失败', 'denied': '被拦'}
        for r in rows:
            w.writerow([time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(r['ts'])), r['user'], kinds.get(r['kind'], r['kind']), r['model'],
                        sts.get(r['status'], r['status']), r['images'], r['size'] or '', r['in_tok'], r['out_tok'], r['think_tok'], r['img_tok'],
                        '' if r['cost'] is None else f"{r['cost']:.6f}", '' if r['cost'] is None else f"{r['cost'] * rate:.4f}",
                        '' if r['ms'] is None else f"{r['ms'] / 1000:.1f}", r['err'] or ''])
        data = ('﻿' + buf.getvalue()).encode('utf-8')   # 带 BOM，Excel 直接打开不乱码
        fname = f'tryon-usage-{rng}-{day_str()}.csv'
        self.send(200, raw=data, ctype='text/csv; charset=utf-8', headers=[('Content-Disposition', f'attachment; filename="{fname}"')])

    # ---------- 使用统计（数据是页面自报的，见 tally） ----------
    def activity(self, q):
        """每个账号在这段时间出了几张图（分功能）、每个 Skill 被打开 / 下载 / 复制口令几次。"""
        try:
            rng, (lo, hi) = self.bounds(q)
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        with closing(db()) as c:
            users = [dict(r) for r in c.execute('SELECT name, role, login_ok, note FROM users ORDER BY name')]
            agg = c.execute('SELECT user, type, kind, item, SUM(n) AS n FROM events WHERE ts>=? AND ts<?'
                            ' GROUP BY user, type, kind, item', (lo, hi)).fetchall()
            # 下面两项不分时间段：Key 只要检测通过过就算接好了；“最近使用”是最后一次出图或用 Skill 的时间
            key_ts = {r['user']: r['t'] for r in c.execute("SELECT user, MAX(ts) AS t FROM events WHERE type='key' GROUP BY user")}
            last = {r['user']: r['t'] for r in c.execute(
                "SELECT user, MAX(ts) AS t FROM events WHERE type IN ('image', 'skill') GROUP BY user")}
        kinds, acts = TALLY_KINDS['image'], TALLY_KINDS['skill']

        def blank():
            return {'images': 0, **{k: 0 for k in kinds}, **{'skill_' + a: 0 for a in acts}, 'skills': {}}
        per, skills = {}, {}
        for r in agg:
            u = per.setdefault(r['user'], blank())
            if r['type'] == 'image' and r['kind'] in kinds:
                u['images'] += r['n']
                u[r['kind']] += r['n']
            elif r['type'] == 'skill' and r['kind'] in acts:
                u['skill_' + r['kind']] += r['n']
                u['skills'].setdefault(r['item'], {a: 0 for a in acts})[r['kind']] += r['n']
                s = skills.setdefault(r['item'], {**{a: 0 for a in acts}, 'users': set()})
                s[r['kind']] += r['n']
                s['users'].add(r['user'])
        known = {u['name'] for u in users}
        users += [{'name': n, 'role': 'gone', 'login_ok': 0, 'note': '（账号已不存在）'} for n in sorted(per) if n not in known]
        rows = [{**u, **(per.get(u['name']) or blank()), 'key_ts': key_ts.get(u['name']), 'last_ts': last.get(u['name'])} for u in users]
        totals = {k: sum(r[k] for r in rows) for k in ('images',) + kinds + tuple('skill_' + a for a in acts)}
        totals['active'] = sum(1 for r in rows if r['images'] or any(r['skill_' + a] for a in acts))
        totals['key_users'] = sum(1 for r in rows if r['key_ts'] and r['role'] != 'gone')
        return {'ok': True, 'range': rng, 'from': day_str(lo) if lo else None, 'to': day_str(hi - 1) if hi < FOREVER else None,
                'users': rows, 'totals': totals,
                'skills': {k: {**{a: v[a] for a in acts}, 'users': len(v['users'])} for k, v in skills.items()}}

    def activity_records(self, q):
        try:
            _, (lo, hi) = self.bounds(q)
            limit = min(2000, max(1, int(q.get('limit') or 200)))
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        sql, args = 'SELECT ts, user, type, kind, item, n FROM events WHERE ts>=? AND ts<?', [lo, hi]
        if q.get('user'):
            sql += ' AND user=?'
            args.append(q['user'])
        sql += ' ORDER BY ts DESC, id DESC LIMIT ?'
        args.append(limit)
        with closing(db()) as c:
            return {'ok': True, 'records': [dict(r) for r in c.execute(sql, args)]}

    def activity_export(self, q):
        try:
            rng, (lo, hi) = self.bounds(q)
        except ValueError as e:
            return self.send(400, {'ok': False, 'error': str(e)})
        with closing(db()) as c:
            rows = c.execute('SELECT ts, user, type, kind, item, n FROM events WHERE ts>=? AND ts<? ORDER BY ts, id', (lo, hi)).fetchall()
        types = {'image': '出图', 'skill': 'Skill', 'key': '自己的 Key'}
        kinds = {'cloth': '换衣服', 'head': '换模特头', 'batch': '批量换装', 'calib': '换头校准', 'campaign': '摄影棚', 'view': '打开详情',
                 'download': '下载', 'copy': '复制口令', 'ok': '检测通过'}
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(['时间', '账号', '类别', '具体', '清晰度或 Skill 编号', '张数或次数'])
        for r in rows:
            w.writerow([time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(r['ts'])), r['user'], types.get(r['type'], r['type']),
                        kinds.get(r['kind'], r['kind']), r['item'], r['n']])
        data = ('﻿' + buf.getvalue()).encode('utf-8')   # 带 BOM，Excel 直接打开不乱码
        fname = f'tryon-activity-{rng}-{day_str()}.csv'
        self.send(200, raw=data, ctype='text/csv; charset=utf-8', headers=[('Content-Disposition', f'attachment; filename="{fname}"')])

    def user_update(self, data, admin):
        name = str(data.get('name', ''))
        sets, args = [], []
        if 'login_ok' in data:
            if name == admin['name'] and not data['login_ok']:
                raise ValueError('不能停用自己的登录')
            sets.append('login_ok=?')
            args.append(1 if data['login_ok'] else 0)
        if 'api_ok' in data:
            sets.append('api_ok=?')
            args.append(1 if data['api_ok'] else 0)
        if 'daily_limit' in data:
            v = data['daily_limit']
            if v in (None, ''):
                v = None
            else:
                try:
                    v = int(v)
                except (TypeError, ValueError):
                    raise ValueError('每日上限要填整数，留空表示不限')
                if not 0 <= v <= 100000:
                    raise ValueError('每日上限要在 0 到 100000 之间')
            sets.append('daily_limit=?')
            args.append(v)
        if 'note' in data:
            sets.append('note=?')
            args.append(str(data['note'])[:100])
        if not sets:
            raise ValueError('没有要改的内容')
        with closing(db()) as c:
            cur = c.execute(f'UPDATE users SET {", ".join(sets)}, updated=? WHERE name=?', args + [now(), name])
            if cur.rowcount == 0:
                raise ValueError('没有这个账号')
            row = dict(c.execute('SELECT name, role, login_ok, api_ok, daily_limit, note FROM users WHERE name=?', (name,)).fetchone())
        log(f'admin-user-update {name} {",".join(s.split("=")[0] for s in sets)}', admin['name'], self.ip())
        return {'ok': True, 'user': row}

    def user_new(self, data, admin):
        name = str(data.get('name', '')).strip().lower()
        if not NAME_RE.match(name):
            raise ValueError('账号只能用小写字母、数字、- 和 _，2~32 位')
        pw = new_password()
        h = hash_pw(pw)
        t = now()
        with closing(db()) as c:
            try:
                c.execute('INSERT INTO users(name, salt, iter, hash, role, login_ok, api_ok, daily_limit, note, created, updated)'
                          " VALUES(?, ?, ?, ?, 'user', 1, 1, NULL, ?, ?, ?)", (name, h['salt'], h['iter'], h['hash'], str(data.get('note', ''))[:100], t, t))
            except sqlite3.IntegrityError:
                raise ValueError('这个账号已经有了')
        log(f'admin-user-new {name}', admin['name'], self.ip())
        return {'ok': True, 'name': name, 'password': pw}

    def user_reset(self, data, admin):
        name = str(data.get('name', ''))
        pw = new_password()
        h = hash_pw(pw)
        with closing(db()) as c:
            cur = c.execute('UPDATE users SET salt=?, iter=?, hash=?, updated=? WHERE name=?', (h['salt'], h['iter'], h['hash'], now(), name))
            if cur.rowcount == 0:
                raise ValueError('没有这个账号')
        log(f'admin-user-reset {name}', admin['name'], self.ip())
        # 给自己换密码时顺手发一张新 cookie，免得当场被踢出后台
        return {'ok': True, 'name': name, 'password': pw}, ([make_cookie(name, h['hash'])] if name == admin['name'] else [])

    def settings_view(self):
        with closing(db()) as c:
            s = get_settings(c)
        prices, d = json.loads(s['prices']), day_str()
        models = sorted({s['image_model'], s['text_model'], *prices})
        key = s['upstream_key']
        return {'ok': True, 'upstream_base': s['upstream_base'], 'upstream_auth': s['upstream_auth'], 'upstream_proxy': s['upstream_proxy'],
                'key_set': bool(key), 'key_tail': key[-4:] if len(key) >= 8 else '', 'image_model': s['image_model'],
                'text_model': s['text_model'], 'usd_cny': float(s['usd_cny']), 'gen_enabled': s['gen_enabled'] == '1', 'today': d,
                'prices': {m: effective_price(prices, m, d) for m in models},
                'upcoming': {m: [p for p in prices.get(m, []) if p['from'] > d] for m in models}}

    def settings_save(self, data, admin):
        changes = {}
        if 'upstream_base' in data:
            v = str(data['upstream_base']).strip().rstrip('/')
            if not re.match(r'^https?://[^\s/?#]+(/[^\s?#]*)?$', v):
                raise ValueError('接口地址要以 https:// 开头，例如 https://generativelanguage.googleapis.com')
            changes['upstream_base'] = v
        if 'upstream_auth' in data:
            if data['upstream_auth'] not in ('google', 'bearer'):
                raise ValueError('鉴权方式不对')
            changes['upstream_auth'] = data['upstream_auth']
        if data.get('upstream_key'):
            v = str(data['upstream_key']).strip()
            if not re.match(r'^\S{8,512}$', v):
                raise ValueError('钥匙格式不对（不能有空格，至少 8 位）')
            changes['upstream_key'] = v
        if 'upstream_proxy' in data:
            v = str(data['upstream_proxy'] or '').strip()
            if v and not re.match(r'^https?://[^\s/?#]+/?$', v):
                raise ValueError('代理地址格式不对，例如 http://127.0.0.1:18888，不用就留空')
            changes['upstream_proxy'] = v
        for k in ('image_model', 'text_model'):
            if k in data:
                v = str(data[k]).strip()
                if not MODEL_RE.match(v):
                    raise ValueError('模型名只能有字母、数字、点、- 和 _')
                changes[k] = v
        if 'usd_cny' in data:
            try:
                v = float(data['usd_cny'])
            except (TypeError, ValueError):
                raise ValueError('汇率要填数字')
            if not 1 <= v <= 20:
                raise ValueError('汇率看起来不对（应在 1 到 20 之间）')
            changes['usd_cny'] = f'{v:g}'
        if 'gen_enabled' in data:
            changes['gen_enabled'] = '1' if data['gen_enabled'] else '0'
        with closing(db()) as c:
            if isinstance(data.get('prices'), dict):
                prices, d = json.loads(get_settings(c)['prices']), day_str()
                for m, p in data['prices'].items():
                    if not MODEL_RE.match(str(m)) or not isinstance(p, dict):
                        raise ValueError('价格格式不对')
                    try:
                        new = {'from': d, **{k: float(p.get(k) or 0) for k in ('in', 'out', 'img')}}
                    except (TypeError, ValueError):
                        raise ValueError('价格要填数字')
                    if any(not 0 <= new[k] <= 10000 for k in ('in', 'out', 'img')):
                        raise ValueError('价格看起来不对')
                    cur = effective_price(prices, m, d)
                    if cur and all(abs(float(cur.get(k, 0)) - new[k]) < 1e-9 for k in ('in', 'out', 'img')):
                        continue
                    # 改价从今天起生效：今天之前的历史价格和已经排好的未来价格都保留
                    prices[m] = sorted([x for x in prices.get(m, []) if x['from'] != d] + [new], key=lambda x: x['from'])
                changes['prices'] = json.dumps(prices)
            for k, v in changes.items():
                set_setting(c, k, v)
        log(f'admin-settings {",".join(sorted(changes))}', admin['name'], self.ip())   # 只记改了哪几项，不记值
        return {'ok': True, **self.settings_view()}

    def test_upstream(self):
        """用 countTokens（谷歌不收费）测一次：线路通不通、钥匙对不对。"""
        with closing(db()) as c:
            s = get_settings(c)
        if not s['upstream_key']:
            return {'ok': False, 'message': '还没填钥匙'}
        body = json.dumps({'contents': [{'role': 'user', 'parts': [{'text': 'ping'}]}]}).encode()
        t0 = time.time()
        try:
            st, data = upstream_call(s, s['image_model'], 'countTokens', body, 15)
        except Exception as e:
            ms = int((time.time() - t0) * 1000)
            if isinstance(e, ConnectFailed) and is_timeout(e.__cause__):
                return {'ok': False, 'ms': ms, 'message': f'连不上：等了 {ms // 1000} 秒都没连通，服务器到这个接口地址的线路不通，需要换线路。'}
            if isinstance(e, ConnectFailed):
                return {'ok': False, 'ms': ms, 'message': f'连不上：{e}'}
            if is_timeout(e):
                return {'ok': False, 'ms': ms, 'message': f'连上了，但等了 {ms // 1000} 秒没有回应。'}
            return {'ok': False, 'ms': ms, 'message': f'出错：{type(e).__name__}: {e}'}
        ms = int((time.time() - t0) * 1000)
        if st == 200:
            return {'ok': True, 'ms': ms, 'message': f'连接正常，钥匙有效（{ms} 毫秒）'}
        return {'ok': False, 'ms': ms, 'status': st, 'message': f'接口返回 {st}：{upstream_msg(data)}'}


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128          # 默认只有 5，30 人同时用时可能被拒绝连接


def load_secret():
    with open(SECRET_FILE, 'rb') as f:
        s = f.read().strip()
    if len(s) < 32:
        raise SystemExit(f'secret 太短：{SECRET_FILE}')
    return s


def serve():
    global SECRET
    SECRET = load_secret()
    init_db()
    with closing(db()) as c:
        n = c.execute('SELECT COUNT(*) FROM users').fetchone()[0]
    srv = Server((HOST, PORT), Handler)
    log(f'listening {HOST}:{PORT} users={n}')
    srv.serve_forever()


def main(argv):
    """命令行（部署时用，要以服务用户 tryonauth 运行，免得数据库文件变成 root 的）：
      server.py                        启动服务
      server.py set-setting <键>       从标准输入读值写进设置（钥匙走这里，不出现在命令行和日志里）
                                       键：upstream_key / upstream_base / upstream_auth / upstream_proxy
      server.py reset-password <账号>  从标准输入读 {"salt","iter","hash"}（本机算好的哈希）
      server.py stats                  打印账号数、用量条数和页面自报的使用记录条数（部署自检用）
    """
    cmd = argv[1] if len(argv) > 1 else 'serve'
    if cmd == 'serve':
        return serve()
    init_db()
    if cmd == 'set-setting' and len(argv) == 3 and argv[2] in SETTING_KEYS_CLI:
        v = sys.stdin.read().strip()
        if argv[2] == 'upstream_key' and not re.match(r'^\S{8,512}$', v):
            raise SystemExit('钥匙格式不对')
        with closing(db()) as c:
            set_setting(c, argv[2], v)
        print(f'ok {argv[2]} set (len={len(v)})')
    elif cmd == 'reset-password' and len(argv) == 3:
        r = json.load(sys.stdin)
        with closing(db()) as c:
            cur = c.execute('UPDATE users SET salt=?, iter=?, hash=?, updated=? WHERE name=?', (r['salt'], int(r['iter']), r['hash'], now(), argv[2]))
        print('ok' if cur.rowcount else 'no such user')
    elif cmd == 'stats':
        with closing(db()) as c:
            print(json.dumps({'users': c.execute('SELECT COUNT(*) FROM users').fetchone()[0],
                              'admins': c.execute("SELECT COUNT(*) FROM users WHERE role='admin'").fetchone()[0],
                              'usage_rows': c.execute('SELECT COUNT(*) FROM usage').fetchone()[0],
                              'event_rows': c.execute('SELECT COUNT(*) FROM events').fetchone()[0],
                              'key_set': bool(get_settings(c)['upstream_key'])}))
    else:
        print(main.__doc__)
        raise SystemExit(2)


if __name__ == '__main__':
    main(sys.argv)
