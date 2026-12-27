#!/bin/sh
set -eu
src=/usr/bin/serverchan/serverchan
ui=/usr/lib/lua/luci/model/cbi/serverchan/setting.lua
base=/etc/serverchan-qq
cd "$base"
test "$(grep -c 'local nowtime=.*date' "$src")" = 1
test "$(grep -c '请填写正确的 key' "$src")" = 1
test "$(grep -c '^a:value(.*api/telegram.json' "$ui")" = 1
if grep -q 'serverchan-qq' "$src" "$ui"; then exit 1; fi
sed -e '/local nowtime=.*date/r hook' \
    -e '/请填写正确的 key/s|^\([[:space:]]*\)|\1[ "$jsonpath" != "/etc/serverchan-qq/qqbot.json" ] \&\& |' "$src" > serverchan.new
sed '/^a:value(.*api\/telegram.json/a a:value("/etc/serverchan-qq/qqbot.json",translate("QQ Bot 私聊（DeepSeek Harness）"))' "$ui" > setting.new
sh -n serverchan.new
sh -n send
lua -e 'assert(loadfile("setting.new"))'
jq -e 'type == "object" and .str_linefeed == "\\n"' qqbot.json >/dev/null
grep -q 'serverchan-qq/send' serverchan.new
grep -q 'serverchan-qq/qqbot.json' setting.new
