#!/usr/bin/env bash
# One-time setup for Texas Poker Trainer on Aliyun Shanghai ECS alongside Sichuan Mahjong.
set -euo pipefail

mkdir -p /opt/texas-poker/dist /etc/nginx/snippets/apps

# 1. Install 30-min auto-sync script & cron
install -m 755 /tmp/poker-autosync.sh /usr/local/bin/poker-autosync.sh
cat >/etc/cron.d/poker-autosync <<'EOF'
*/30 * * * * root /usr/local/bin/poker-autosync.sh
EOF
chmod 644 /etc/cron.d/poker-autosync

# 2. Install Nginx snippet
install -m 644 /tmp/nginx-poker.conf /etc/nginx/snippets/apps/poker.conf

# 3. Ensure main mahjong Nginx site includes /etc/nginx/snippets/apps/*.conf;
SITE=/etc/nginx/sites-available/sichuan-mahjong
if [ -f "$SITE" ] && ! grep -q "snippets/apps/\*\.conf" "$SITE"; then
  cp "$SITE" "${SITE}.bak.$(date +%s)"
  python3 - "$SITE" <<'PY'
import sys
p = sys.argv[1]
s = open(p, 'r', encoding='utf-8').read()
needle = "    location / {"
ins = "    include /etc/nginx/snippets/apps/*.conf;\n\n" + needle
if needle not in s:
    raise SystemExit("needle not found in nginx site")
open(p, 'w', encoding='utf-8').write(s.replace(needle, ins, 1))
PY
fi

# 4. Initial sync from GitHub deploy branch
/usr/local/bin/poker-autosync.sh

# 5. Validate & reload Nginx
nginx -t && systemctl reload nginx

# 6. Verify both sites
curl -fsS http://127.0.0.1/api/health
echo ""
curl -fsS -o /dev/null -w "poker http status: %{http_code}\n" http://127.0.0.1/poker/
echo "Texas Poker setup complete!"
