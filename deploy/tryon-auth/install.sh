#!/bin/bash
# 在服务器上以 root 运行，可重复运行：bash install.sh <上传文件夹>（默认 /root/tryon-deploy）。
# 上传文件夹里要有：server.py  admin.html  tryon-auth.service  login.html
# 可选：users.json（第一版账号哈希表，数据库里还没有账号时导入一次）
#       admin.json（管理员账号哈希，数据库里没有这个管理员时导入一次）
# 装后台服务、管理页和登录页；试衣页面和 nginx 配置另外更新（见 deploy/nginx.conf）。
# 不删除任何文件；数据库 /var/lib/tryon-auth/tryon.db 原样保留。
set -euo pipefail
D=${1:-/root/tryon-deploy}

id tryonauth >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin tryonauth

install -d -m 755 /opt/tryon-auth
install -m 644 "$D/server.py" /opt/tryon-auth/server.py
install -m 644 "$D/admin.html" /opt/tryon-auth/admin.html

# 签名密钥和账号哈希：只有 root 和服务用户能读
install -d -m 750 -o root -g tryonauth /etc/tryon-auth
if [ ! -s /etc/tryon-auth/secret ]; then
  (umask 077; python3 -c 'import secrets; print(secrets.token_hex(32))' > /etc/tryon-auth/secret)
fi
chown root:tryonauth /etc/tryon-auth/secret; chmod 640 /etc/tryon-auth/secret
for f in users.json admin.json; do
  if [ -f "$D/$f" ]; then install -m 640 -o root -g tryonauth "$D/$f" "/etc/tryon-auth/$f"; fi
done

# 数据目录（账号、用量明细、设置、AI 钥匙）：只有服务用户能进
install -d -m 700 -o tryonauth -g tryonauth /var/lib/tryon-auth

install -d -m 755 /srv/tryon-login
install -m 644 "$D/login.html" /srv/tryon-login/index.html

install -m 644 "$D/tryon-auth.service" /etc/systemd/system/tryon-auth.service
systemctl daemon-reload
systemctl enable --quiet tryon-auth
systemctl restart tryon-auth
sleep 2
echo "service: $(systemctl is-active tryon-auth)"
echo "check without cookie: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8790/check) (expect 401)"
echo "stats: $(runuser -u tryonauth -- /usr/bin/python3 -I /opt/tryon-auth/server.py stats)"
