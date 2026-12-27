#!/bin/sh
# Run against the installed 2.01.3-9 plugin without delivering any messages.
set -eu
src=/usr/bin/serverchan/serverchan
grep -qF ' | /etc/serverchan-qq/send' "$src"
test "$(uci -q get serverchan.serverchan.jsonpath)" = /etc/serverchan-qq/qqbot.json
{
  sed -e '/^read_config$/,$d' \
      -e 's#| /etc/serverchan-qq/send$#| verify#' \
      -e '/function cpu_load()/,/^}/s@cat /proc/loadavg@echo 2.80@' \
      -e '/^function ip_changes()/,/^}/s@/etc/init.d/.* restart@:@' \
      -e '/^function diy_send()/,/^}/s@^.*curl -X POST.*@    return 1@' "$src"
  cat <<'EOF'
exec 3>&1
read_config
test "$jsonpath" = /etc/serverchan-qq/qqbot.json || exit 1
dir=$(mktemp -d /tmp/qq-smoke.XXXXXX)/
logfile=/dev/null
deltemp() { :; }
getip() { echo 192.0.2.2; }
cputop() { :; }
verify() {
  payload=$(cat)
  case "$payload" in
    *系统运行状态*CPU占用*设备温度*WAN*192.0.2.2*) echo 'report ok' >&3 ;;
    *IP*地址变化*192.0.2.2*) echo 'ip alert ok' >&3 ;;
    *CPU*负载过高*2.80*) echo 'load alert ok' >&3 ;;
    *) return 1 ;;
  esac
}
send
echo 'IPv4 192.0.2.1' > "$dir/ip"
ddns_enabled=0
zerotier_enabled=0
ip_changes
diy_send "$title" "$content" "$jsonpath" || exit 1
unset title content
cpuload_time=$(($(date +%s)-360))
cpu_load
diy_send "$title" "$content" "$jsonpath" || exit 1
rm -f "$dir/ip"
rmdir "$dir"
EOF
} | /bin/sh
