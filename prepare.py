#!/usr/bin/env python3
"""Render the four site-specific files into a fresh, ignored local directory."""
import argparse
from ipaddress import IPv4Address
from pathlib import Path
import re


def main():
    parser = argparse.ArgumentParser(description="将部署副本生成到 local/，不会登录设备或启动服务。")
    parser.add_argument("--router", type=IPv4Address, required=True, help="路由器内网 IPv4")
    parser.add_argument("--host", type=IPv4Address, required=True, help="转发主机内网 IPv4")
    parser.add_argument("--dsh", required=True, help="主机上对应 /data/dsh 的绝对目录")
    args = parser.parse_args()
    if args.router == args.host or any(
        ip.is_unspecified or ip.is_multicast or ip.is_loopback or ip.is_link_local
        for ip in (args.router, args.host)
    ):
        parser.error("请分别填写两台设备的内网 IPv4")
    dsh = Path(args.dsh)
    if not re.fullmatch(r"/[a-zA-Z0-9_./-]+", args.dsh) or ".." in dsh.parts or dsh == Path("/"):
        parser.error("请填写只含字母、数字、点、斜杠、下划线和连字符的绝对目录")
    root = Path(__file__).resolve().parent
    out = root / "local"
    if out.exists() or out.is_symlink():
        parser.error("local/ 已存在，请保留原有证书和配置，另建工作目录")
    files = (
        "compose.yaml", "relay.mjs", "outbox.mjs", "status/broker.mjs",
        "router/activate.sh", "router/hook", "router/patch.sh", "router/qqbot.json",
        "router/restore.sh", "router/send", "router/smoke.sh", "status/worker",
        "status/sample", "status/router-status.init", "status/router-status/SKILL.md",
        "status/router-status/scripts/query.mjs",
    )
    values = {
        "compose.yaml": {"192.0.2.20": str(args.host), "/srv/example/dsh": str(dsh)},
        "relay.mjs": {"192.0.2.1": str(args.router)},
        "router/send": {"192.0.2.20": str(args.host)},
        "status/worker": {"192.0.2.20": str(args.host)},
    }
    out.mkdir(mode=0o700)
    for name in files:
        src = root / name
        dst = out / name
        text = src.read_text(encoding="utf-8")
        for old, new in values.get(name, {}).items():
            if old not in text:
                parser.error(f"{name} 中缺少占位值 {old}")
            text = text.replace(old, new)
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_text(text, encoding="utf-8")
        dst.chmod(0o755 if src.stat().st_mode & 0o100 else 0o644)
    print("已生成 local/，请勿上传该目录。")


if __name__ == "__main__":
    main()
