#!/usr/bin/env bash
# 资料中心一键初始化（在服务器上用 root 运行一次；可在腾讯云控制台的网页终端里执行）：
#
#   curl -fsSL https://raw.githubusercontent.com/chatu-ai/CubixAI/main/server/deploy/bootstrap.sh -o bootstrap.sh
#   sudo bash bootstrap.sh
#
# 会依次：
#   1. 下载 server/deploy/ 里的文件，运行 setup.sh（Node.js、用户 cubixai、systemd 服务）
#   2. 在服务器上生成 GitHub Actions 部署用的 SSH 密钥
#   3. 询问管理员邮箱、发信邮箱，写入 /etc/cubixai-cms.env
#   4. 配置 Nginx 站点 res.cubixai.com，并用 certbot 申请 HTTPS 证书
#   5. 打印要填到 GitHub 仓库 Secrets 里的内容
# 可以重复运行：已有的密钥、配置不会被覆盖（配置文件里已填的项会保留）。
set -euo pipefail

DOMAIN="${CMS_DOMAIN:-res.cubixai.com}"
REF="${CMS_REF:-main}"
REPO="chatu-ai/CubixAI"
WORK=/root/cubixai-cms-deploy
KEY=/root/cubixai-deploy-key

if [ "$(id -u)" != "0" ]; then
  echo "请用 root 运行：sudo bash bootstrap.sh" >&2
  exit 1
fi

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
ask() { # ask 变量名 提示 [默认值] [secret]
  local __var="$1" __prompt="$2" __default="${3:-}" __secret="${4:-}" __value=""
  if [ -n "$__secret" ]; then
    read -r -s -p "$__prompt: " __value </dev/tty; echo
  else
    read -r -p "$__prompt${__default:+ [$__default]}: " __value </dev/tty
  fi
  printf -v "$__var" '%s' "${__value:-$__default}"
}

# ---------- 1. 下载部署文件 ----------
say "下载部署文件（$REPO@$REF）"
mkdir -p "$WORK"
fetch() {
  local f="$1"
  for base in "https://raw.githubusercontent.com/$REPO/$REF/server/deploy" "https://cdn.jsdelivr.net/gh/$REPO@$REF/server/deploy"; do
    if curl -fsSL --retry 2 --max-time 60 "$base/$f" -o "$WORK/$f.tmp"; then
      mv "$WORK/$f.tmp" "$WORK/$f"
      return 0
    fi
  done
  echo "下载 $f 失败，请检查服务器能否访问 GitHub" >&2
  exit 1
}
for f in setup.sh cubixai-cms.service cubixai-cms.env.example nginx.conf.example activate.sh; do fetch "$f"; done

# ---------- 2. 部署密钥 ----------
if [ ! -f "$KEY" ]; then
  say "生成部署用的 SSH 密钥"
  ssh-keygen -q -t ed25519 -N "" -C "github-deploy-cubixai-cms" -f "$KEY"
fi
chmod 600 "$KEY"

say "安装运行环境"
bash "$WORK/setup.sh" "$(cat "$KEY.pub")"

# ---------- 3. 配置文件 ----------
ENV=/etc/cubixai-cms.env
setenv() { # setenv 名称 值：已有该行就替换，没有就追加
  local name="$1" value="$2" tmp
  tmp="$(mktemp)"
  # 用 ENVIRON 传值，密码里的 \ & 等字符原样写入
  N="$name" V="$value" awk 'BEGIN{n=ENVIRON["N"]; v=ENVIRON["V"]; done=0} index($0, n"=")==1 || index($0, "# "n"=")==1 {if(!done){print n"="v; done=1}; next} {print} END{if(!done) print n"="v}' "$ENV" > "$tmp"
  cat "$tmp" > "$ENV"
  rm -f "$tmp"
}
getenv() { grep -E "^$1=" "$ENV" 2>/dev/null | tail -1 | cut -d= -f2- || true; }

say "填写配置（直接回车保留方括号里的值）"
setenv SITE_URL "https://$DOMAIN"
ask ADMINS "第一位管理员邮箱（多个用逗号分隔）" "$(getenv CMS_BOOTSTRAP_ADMINS)"
setenv CMS_BOOTSTRAP_ADMINS "$ADMINS"
echo "发信邮箱用来发登录验证码，例如腾讯企业邮箱 smtp.exmail.qq.com、QQ 邮箱 smtp.qq.com（密码填授权码）"
ask SMTP_HOST "SMTP 服务器" "$(getenv SMTP_HOST)"
ask SMTP_PORT "SMTP 端口" "$(getenv SMTP_PORT || true)"
ask SMTP_USER "发信邮箱账号" "$(getenv SMTP_USER)"
if [ -n "$(getenv SMTP_PASS)" ]; then
  ask SMTP_PASS "发信邮箱密码/授权码（回车保留原来的）" "" secret
  SMTP_PASS="${SMTP_PASS:-$(getenv SMTP_PASS)}"
else
  ask SMTP_PASS "发信邮箱密码/授权码" "" secret
fi
DEFAULT_FROM="$(getenv SMTP_FROM)"
case "$DEFAULT_FROM" in *example*|"") DEFAULT_FROM="软积木 <${SMTP_USER}>" ;; esac
ask SMTP_FROM "发件人显示" "$DEFAULT_FROM"
ask NOTIFY "接收访客登记、下载申请通知的邮箱（可留空）" "$(getenv NOTIFY_EMAILS)"
setenv SMTP_HOST "$SMTP_HOST"
setenv SMTP_PORT "${SMTP_PORT:-465}"
setenv SMTP_USER "$SMTP_USER"
setenv SMTP_PASS "$SMTP_PASS"
setenv SMTP_FROM "$SMTP_FROM"
setenv NOTIFY_EMAILS "$NOTIFY"
if [ -z "$(getenv GITHUB_TOKEN)" ]; then
  echo "后台「发布网站」需要 GitHub 令牌（细粒度令牌，仓库只选 $REPO，权限 Actions: Read and write），可以先留空，以后再填到 $ENV"
  ask GH_TOKEN "GitHub 令牌（可留空）" "" secret
  [ -n "$GH_TOKEN" ] && setenv GITHUB_TOKEN "$GH_TOKEN"
fi
chown root:cubixai "$ENV"
chmod 640 "$ENV"

# ---------- 4. Nginx 与 HTTPS ----------
say "配置 Nginx（$DOMAIN）"
command -v nginx >/dev/null 2>&1 || { apt-get update -q && apt-get install -y -q nginx; }
SITE=/etc/nginx/conf.d/cubixai-cms.conf
CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
proxy_block() {
  cat <<NGINX
    client_max_body_size 110m;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }
    location /upload/ {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_request_buffering off;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }
NGINX
}
write_site() {
  {
    echo "# 软积木资料中心（由 server/deploy/bootstrap.sh 生成）"
    if [ -f "$CERT" ]; then
      cat <<NGINX
server {
    listen 80;
    server_name $DOMAIN;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl;
    server_name $DOMAIN;
    ssl_certificate     $CERT;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    gzip on;
    gzip_types text/css application/javascript text/javascript application/json image/svg+xml;
$(proxy_block)
}
NGINX
    else
      cat <<NGINX
server {
    listen 80;
    server_name $DOMAIN;
    location /.well-known/acme-challenge/ { root /var/www/html; }
$(proxy_block)
}
NGINX
    fi
  } > "$SITE"
  nginx -t
  systemctl reload nginx
}
mkdir -p /var/www/html
write_site

if [ ! -f "$CERT" ]; then
  say "申请 HTTPS 证书（Let's Encrypt）"
  if ! command -v certbot >/dev/null 2>&1; then
    apt-get update -q && apt-get install -y -q certbot
  fi
  CERT_EMAIL="$(getenv CMS_BOOTSTRAP_ADMINS | cut -d, -f1)"
  if [ -n "$CERT_EMAIL" ]; then EMAIL_ARGS=(-m "$CERT_EMAIL"); else EMAIL_ARGS=(--register-unsafely-without-email); fi
  if certbot certonly --webroot -w /var/www/html -d "$DOMAIN" --non-interactive --agree-tos "${EMAIL_ARGS[@]}" \
      --deploy-hook "systemctl reload nginx"; then
    write_site
  else
    echo "证书申请失败：请确认 $DOMAIN 已解析到本机、腾讯云防火墙放行了 80 端口，然后重新运行本脚本。" >&2
    echo "（站点暂时只有 http 可用，SITE_URL 仍是 https，登录会失败，需证书配好后才能正常使用）" >&2
  fi
fi

# ---------- 5. 输出 GitHub 配置 ----------
IP="$(curl -fsS --max-time 10 https://api.ipify.org 2>/dev/null || curl -fsS --max-time 10 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
PORT="$(sshd -T 2>/dev/null | awk '/^port /{print $2; exit}')"
PORT="${PORT:-22}"
KNOWN=""
for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  [ -f "$f" ] || continue
  if [ "$PORT" = "22" ]; then host="$IP"; else host="[$IP]:$PORT"; fi
  KNOWN+="$host $(cut -d' ' -f1,2 "$f")"$'\n'
done

say "完成。请到 GitHub 仓库 Settings → Secrets and variables → Actions 添加以下 Secrets："
echo
echo "CMS_SSH_HOST = $IP"
[ "$PORT" != "22" ] && echo "CMS_SSH_PORT = $PORT"
echo
echo "CMS_SSH_KNOWN_HOSTS ="
printf '%s' "$KNOWN"
echo
echo "CMS_SSH_KEY =（下面整段，包括 BEGIN 和 END 两行）"
cat "$KEY"
echo
echo "填好后运行 Actions 里的「Deploy Resource Center」，部署成功后打开 https://$DOMAIN/mgr/ 用管理员邮箱登录。"
echo "腾讯云轻量服务器的防火墙需要放行 ${PORT}（SSH）、80、443 端口。"
