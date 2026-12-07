#!/bin/bash
# 造物万象网站首次启用（服务器 115.29.229.53 上以 root 运行）。
# 用法：把预览密码从标准输入传进来（只读第一行），例如本机：  密码 | ssh ... 'bash /root/zaowu-deploy/first-setup.sh'
# 前提：网站文件已传到 $D，新配置已传到 /etc/nginx/nginx.conf.new，系统原配置已备份为 nginx.conf.orig。
# 脚本不会打印密码。
set -u
D=/srv/zaowu/releases/20261203-01
HOST=115.29.229.53

read -r P || true
P=${P%$'\r'}
if [ ${#P} -lt 12 ]; then echo "密码没传进来或太短，停止"; exit 1; fi
[ -d "$D" ] || { echo "网站文件夹不存在：$D"; exit 1; }
[ -f /etc/nginx/nginx.conf.new ] || { echo "缺 /etc/nginx/nginx.conf.new"; exit 1; }
[ -f /etc/nginx/nginx.conf.orig ] || { echo "缺系统原配置备份 nginx.conf.orig，停止"; exit 1; }

# 1. 文件权限：网页服务只需要读
chmod -R u=rwX,go=rX /srv/zaowu
ln -sfn "$D" /srv/zaowu/current

# 2. 预览账号密码（只存加密后的结果）
H=$(printf '%s' "$P" | openssl passwd -6 -stdin) || { echo "生成密码失败"; exit 1; }
( umask 027; printf 'zaowu:%s\n' "$H" > /etc/nginx/zaowu.htpasswd )
chown root:nginx /etc/nginx/zaowu.htpasswd
chmod 640 /etc/nginx/zaowu.htpasswd

# 3. 换上新配置，检查不过就恢复原配置
cp -f /etc/nginx/nginx.conf.new /etc/nginx/nginx.conf
if ! nginx -t 2>&1; then
  cp -f /etc/nginx/nginx.conf.orig /etc/nginx/nginx.conf
  echo "配置检查没通过，已恢复原配置"
  exit 1
fi
rm -f /etc/nginx/nginx.conf.new

# 4. 启动并设为开机自启
systemctl enable --now nginx >/dev/null 2>&1 && systemctl reload nginx || { echo "网页服务启动失败"; systemctl status nginx --no-pager | tail -20; exit 1; }
echo "nginx: $(systemctl is-active nginx) / $(systemctl is-enabled nginx)"

# 5. 自测（在服务器本机访问自己）
c() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
echo "不带密码        -> $(c -H "Host: $HOST" http://127.0.0.1/)   （应为 401）"
echo "错误密码        -> $(c -u zaowu:wrong-password -H "Host: $HOST" http://127.0.0.1/)   （应为 401）"
echo "首页            -> $(c -u "zaowu:$P" -H "Host: $HOST" http://127.0.0.1/)   （应为 200）"
echo "案例页          -> $(c -u "zaowu:$P" -H "Host: $HOST" http://127.0.0.1/cases.html)   （应为 200）"
echo "图片            -> $(c -u "zaowu:$P" -H "Host: $HOST" http://127.0.0.1/assets/img/s1_0.jpg)   （应为 200）"
echo "视频分段        -> $(c -u "zaowu:$P" -r 0-99 -H "Host: $HOST" http://127.0.0.1/assets/video/v1.mp4)   （应为 206）"
echo "说明文件        -> $(c -u "zaowu:$P" -H "Host: $HOST" http://127.0.0.1/README.md)   （应为 404，没上传）"
echo "压缩            -> $(curl -s -o /dev/null -D - -u "zaowu:$P" -H 'Accept-Encoding: gzip' -H "Host: $HOST" http://127.0.0.1/ | grep -i '^content-encoding' | tr -d '\r')"
curl -s -o /dev/null -H 'Host: not-filed.example.com' http://127.0.0.1/; echo "其他域名        -> curl 退出码 $?   （应为 52，表示直接断开）"
