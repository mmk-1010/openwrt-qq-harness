# OpenWrt 路由器 QQ 日报与 DeepSeek Harness 状态查询

这套扩展复用 DeepSeek Harness 已绑定的 QQ Bot，提供两种用法。

- **定时推送**　由路由器上的 Server 酱插件生成日报、外网 IPv4 变化通知和高负载提醒。转发服务直接调用腾讯 SDK 发送私聊消息，不调用语言模型。
- **按需查询**　在 QQ 私聊或 Harness 网页里问「路由器温度多少」「家里现在上下行多少」「OpenClash 还在运行吗」。技能请求一次新采样，由当前会话的模型根据工具结果作答。

## 备份内容

| 文件 | 用途 |
| --- | --- |
| `router/` | LuCI 的 QQ 选项、纯文本模板、发送脚本、迁移前检查、补丁和回滚工具 |
| `compose.yaml`、`relay.mjs`、`outbox.mjs` | 转发服务、双向 TLS、收件人校验、并发处理和两分钟去重 |
| `status/sample`、`status/worker`、`status/router-status.init` | 路由器端按需采样、主动连接和开机启动 |
| `status/broker.mjs` | 用一次性编号匹配请求与采样，超时或数据过期则返回错误 |
| `status/router-status/` | Harness 技能说明与查询脚本，需要上述采样服务和本地套接字 |
| `prepare.py`、`test.sh`、测试文件 | 生成私有部署副本和离线验证 |

### 兼容范围

验证环境为 EzOpWrt 24.10.3、`luci-app-serverchan 2.01.3-9`、1Panel 的 DeepSeek Harness `0.3.0-rc.5`、`@tencent-connect/dsh-qqbot 0.5.6` 和 `qqbot-nodejs 1.1.0`。相关上游为 [luci-app-wechatpush](https://github.com/tty228/luci-app-wechatpush)。本目录只包含扩展，没有打包路由器固件、完整上游插件、容器镜像或腾讯 SDK。

**迁移脚本只适用于指定旧版插件。** `router/activate.sh` 检查两个原始程序文件的 SHA-256、现有 Telegram 模板和每天 06:00 的任务。通过后才会备份、切换渠道、清除当前配置的 TG 令牌与聊天 ID 并重启推送插件。所有原来启用的提醒都会改走 QQ。它不会修改 OpenClash 配置。已切换的设备不需要再次执行。其他插件版本、时间或推送模式需要先审查差异。

## 数据流与隐私

1. 路由器主动连接内网转发服务的 HTTPS 端口。双方分别保存自己的私钥，交换公开证书。转发端同时核验来源 IP 和客户端证书。不要做公网端口映射。
2. 转发服务只读挂载 Harness 的 web 配置目录，使用其中的 QQ 凭据。要求启用 QQ 私聊白名单，且只有一个接收人。启动前固定机器人和接收人的组合，白名单发生变化时停止发送。只有腾讯返回消息 ID 才计为发送成功。发送失败不转发到 TG，也没有离线补发队列。
3. 查询时，技能连接 `/data/dsh/storages/router-status/query.sock`。路由器通过长轮询收到编号，只执行固定的只读采样脚本。用户输入不会当作路由器命令运行。路由器和主机需要校准时钟。
4. 普通查询结果省略 IP。明确查询地址时，`--ip` 可显示 WAN 接口地址和原插件最近记录的外网 IPv4。模型服务会收到查询脚本输出，聊天历史可能保存结果。技能指引不等同于用户权限控制，请限制 Harness 访问范围。
5. WAN 速率是约一秒内的实际流量。Clash 进程状态不能证明代理节点可达。日常推送仍使用原插件的统计口径。

**请私下保管** 证书、私钥、`recipient.sha256`、实际地址和挂载路径、Harness 配置与会话、路由器 UCI 配置及回滚备份。回滚备份可能包含旧 TG 凭据。不要提交生成的 `local/`，也不要从生产目录整包上传。

## 从源码恢复

### 1. 生成本机副本

下面采用文档示例地址。替换为路由器、转发主机的实际内网 IPv4，以及宿主机映射到容器 `/data/dsh` 的目录。在仓库根目录执行。

```sh
python3 prepare.py --router 192.0.2.1 --host 192.0.2.20 --dsh /srv/example/dsh
```

脚本只生成 `local/`，不连接路由器、写入生产目录或启动服务。目标目录已存在时会退出。下文的主机操作以 `local/` 为工作目录。请提前准备 Compose 中指定的本地镜像、已绑定的 QQ Bot 和可用的 Harness web 配置。

### 2. 准备双向证书

如果恢复已有部署，优先从私有备份还原匹配的证书、私钥和接收人校验文件。首次搭建时，可分别在两台设备生成新证书。不要覆盖仍在使用的密钥。

在主机上设置 `HOST` 和 `DSH`，与第一步参数一致。容器默认以 UID 和 GID 1000 运行。

```sh
HOST=192.0.2.20
DSH=/srv/example/dsh
umask 077
mkdir tls
openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -x509 -days 3650 \
  -subj '/CN=router-qq-relay' -addext "subjectAltName=IP:$HOST" \
  -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' \
  -keyout tls/server.key -out tls/server.crt
chgrp 1000 tls tls/server.key
chmod 750 tls
chmod 640 tls/server.key
chmod 644 tls/server.crt
install -d -o 1000 -g 1000 -m 700 "$DSH/storages/router-status"
```

在路由器上创建专用目录和客户端证书。设备需要 curl、OpenSSL、jq、Lua 和原插件的依赖。

```sh
umask 077
mkdir -p /etc/serverchan-qq /etc/router-status
cd /etc/serverchan-qq
openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -x509 -days 3650 \
  -subj '/CN=router-serverchan' -addext 'basicConstraints=critical,CA:FALSE' \
  -addext 'extendedKeyUsage=clientAuth' -keyout router.key -out router.crt
```

把主机的 `tls/server.crt` 复制到路由器 `/etc/serverchan-qq/server.crt`。把路由器的 `router.crt` 复制到主机 `tls/router.crt`。仅交换这两个公开证书。

### 3. 启动转发服务

在主机的 `local/` 目录执行。首次固定接收人前，先在 Harness 核实白名单。已有校验文件时请保留它。

```sh
set -eu
chmod 644 tls/router.crt
docker compose config -q
if [ ! -e tls/recipient.sha256 ]; then
  docker compose run --rm -T --no-deps relay --pin > tls/recipient.tmp
  grep -Eq '^[a-f0-9]{64}$' tls/recipient.tmp
  mv tls/recipient.tmp tls/recipient.sha256
fi
chmod 644 tls/recipient.sha256
docker compose up -d --wait
```

### 4. 放置文件与启用

下表中的源路径相对主机的 `local/`。通过已授权的内网管理连接复制文件。

| 源文件 | 目标 |
| --- | --- |
| `router/` 内的文件 | 路由器 `/etc/serverchan-qq/`，保留证书文件 |
| `status/sample`、`status/worker` | 路由器 `/etc/router-status/` |
| `status/router-status.init` | 路由器 `/etc/init.d/router-status` |
| 整个 `status/router-status/` | 主机 `$DSH/skills/router-status/`，保证 Harness 容器用户能读取 |

在路由器检查认证并启动只读查询。下列命令不调用发信接口。

```sh
set -eu
chmod 700 /etc/serverchan-qq/send /etc/router-status/sample /etc/router-status/worker
chmod 755 /etc/init.d/router-status
/etc/serverchan-qq/send check </dev/null
/etc/init.d/router-status enable
/etc/init.d/router-status start
```

在 Harness 容器内运行 `node /data/dsh/skills/router-status/scripts/query.mjs` 验证采样。要从符合条件的旧 TG 渠道切换，再在路由器执行 `sh /etc/serverchan-qq/activate.sh`。保存它输出的私有备份路径。可用 `logread -e serverchan-qq` 查看发送日志，用 `grep serverchan /etc/crontabs/root` 核对定时任务。

### 5. 验证和回滚

- 在仓库根目录执行 `sh test.sh`。离线容器只使用模拟数据，覆盖格式、去重、并发、异常响应、过期数据和 Harness 工具调用。测试不会连接真实模型、QQ 或路由器。
- 路由器切换完成后，`sh /etc/serverchan-qq/smoke.sh` 使用模拟 IP 和负载验证旧插件的三类消息。仅在匹配的插件版本上运行。
- 要恢复切换前的插件，在路由器上运行私有备份目录里的 `restore.sh`。这会覆盖后来对该插件的更改，并可能重新启用原 TG 渠道。查询服务可单独停止并禁用。两项功能都停用后才需要在主机的 `local/` 执行 `docker compose down`。
