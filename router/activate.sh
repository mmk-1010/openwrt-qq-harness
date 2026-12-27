#!/bin/sh
set -eu
umask 077
base=/etc/serverchan-qq
src=/usr/bin/serverchan/serverchan
ui=/usr/lib/lua/luci/model/cbi/serverchan/setting.lua
cd "$base"
[ -z "$(uci changes serverchan)" ]
[ "$(uci -q get serverchan.serverchan.jsonpath)" = /usr/bin/serverchan/api/telegram.json ]
[ "$(uci -q get serverchan.serverchan.regular_time)" = 6 ]
[ "$(sha256sum "$src" | cut -d' ' -f1)" = ea8b5c5010d9dabac466e0d4fd34eab480abb17997f4ce85f20c22d3577aa0b9 ]
[ "$(sha256sum "$ui" | cut -d' ' -f1)" = 8bdcbb2d64fe4297898ab434c8ed3c328f438c699b3c6a338f36108486914649 ]
sh patch.sh
./send check </dev/null
backup=$(mktemp -d /root/serverchan-before-qq-XXXXXX)
echo "backup=$backup"
cp /etc/config/serverchan "$backup/config"
cp "$src" "$backup/serverchan"
cp "$ui" "$backup/setting.lua"
cp /etc/crontabs/root "$backup/crontab"
cp restore.sh "$backup/restore.sh"
chmod 600 "$backup"/*
printf '%s\n' "$backup" > "$base/backup-path"
# Restore the previous configuration on any failure during the switch.
trap 'echo "Restoring original serverchan"; sh "$backup/restore.sh"' EXIT
/etc/init.d/serverchan stop >/dev/null 2>&1 || :
cp serverchan.new "$src.qq-tmp"
chmod 755 "$src.qq-tmp"
mv "$src.qq-tmp" "$src"
cp setting.new "$ui.qq-tmp"
chmod 644 "$ui.qq-tmp"
mv "$ui.qq-tmp" "$ui"
uci set serverchan.serverchan.jsonpath=/etc/serverchan-qq/qqbot.json
uci -q delete serverchan.serverchan.tg_token
uci -q delete serverchan.serverchan.chat_id
uci commit serverchan
chmod 600 /etc/config/serverchan
[ "$(uci -q get serverchan.serverchan.jsonpath)" = /etc/serverchan-qq/qqbot.json ]
! uci -q get serverchan.serverchan.tg_token >/dev/null || exit 1
! uci -q get serverchan.serverchan.chat_id >/dev/null || exit 1
cd "$(mktemp -d /tmp/qqstart.XXXXXX)"
/etc/init.d/serverchan start </dev/null >/dev/null 2>&1
sleep 6
pgrep -f '^(/bin/.*sh )?/usr/bin/serverchan/serverchan$'
/etc/init.d/cron status
test "$(grep -Fxc '0 6 * * * /usr/bin/serverchan/serverchan send &' /etc/crontabs/root)" = 1
[ "$(grep -v serverchan "$backup/crontab")" = "$(grep -v serverchan /etc/crontabs/root)" ]
trap - EXIT
echo 'QQ active'
