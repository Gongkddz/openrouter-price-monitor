"""网络健壮性：让 IPv4 地址排在 IPv6 前面（仅调整顺序，不丢弃 IPv6）。

背景：本机 Clash TUN 只接管 IPv4。openrouter.ai 同时有 A 与 AAAA 记录，
Windows 的 getaddrinfo 会把 IPv6 排在前面。CPython 的 socket.create_connection
按顺序逐个地址尝试，但“TCP 连上后 TLS 握手超时”不会触发下一个地址的回退，
于是 urllib 在 IPv6 上卡满 60 秒后抛 handshake timed out；curl 因为实现了
Happy Eyeballs 反而正常。

这里只把解析结果重排为 IPv4 在前、其余保持原顺序，IPv6 仍作为纯 IPv6 主机或
IPv4 全部失败时的回退。设置环境变量 OR_CONSOLE_IPV4_FIRST=0 可关闭。
"""
from __future__ import annotations

import os
import socket
import threading

_LOCK = threading.Lock()
_ORIGINAL = None
_DISABLED = {"0", "false", "no", "off"}


def ipv4_first(getaddrinfo):
    """返回一个包装后的 getaddrinfo：IPv4 结果稳定地排在 IPv6 前面。"""

    def wrapper(host, port, family=0, type=0, proto=0, flags=0):
        results = getaddrinfo(host, port, family, type, proto, flags)
        if family == socket.AF_INET6:
            return results
        ipv4 = [item for item in results if item[0] == socket.AF_INET]
        if not ipv4 or len(ipv4) == len(results):
            return results
        others = [item for item in results if item[0] != socket.AF_INET]
        return ipv4 + others

    return wrapper


def prefer_ipv4_enabled() -> bool:
    return os.environ.get("OR_CONSOLE_IPV4_FIRST", "1").strip().lower() not in _DISABLED


def install_ipv4_preference() -> bool:
    """幂等地安装 IPv4 优先的解析顺序；已安装或被关闭时返回 False。"""
    global _ORIGINAL
    if not prefer_ipv4_enabled():
        return False
    with _LOCK:
        if _ORIGINAL is not None:
            return False
        _ORIGINAL = socket.getaddrinfo
        socket.getaddrinfo = ipv4_first(_ORIGINAL)
        return True


def reset_ipv4_preference() -> None:
    """还原原始 getaddrinfo（只用于测试）。"""
    global _ORIGINAL
    with _LOCK:
        if _ORIGINAL is not None:
            socket.getaddrinfo = _ORIGINAL
            _ORIGINAL = None
