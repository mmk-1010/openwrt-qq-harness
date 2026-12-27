#!/bin/sh
# Run this saved copy by absolute path only to restore the pre-QQ integration.
set -eu
umask 077
cd "$(dirname "$0")"
test -s config && test -s serverchan && test -s setting.lua || exit 1
sh -n serverchan
lua -e 'assert(loadfile("setting.lua"))'
/etc/init.d/serverchan stop >/dev/null 2>&1 || :
uci -q revert serverchan || :
cp config /etc/config/serverchan
chmod 600 /etc/config/serverchan
cp serverchan /usr/bin/serverchan/serverchan
chmod 755 /usr/bin/serverchan/serverchan
cp setting.lua /usr/lib/lua/luci/model/cbi/serverchan/setting.lua
chmod 644 /usr/lib/lua/luci/model/cbi/serverchan/setting.lua
cd "$(mktemp -d /tmp/qqstart.XXXXXX)"
/etc/init.d/serverchan start </dev/null >/dev/null 2>&1
echo 'Original serverchan restored'
