"""OR Console: local control surface for the OpenRouter preset optimizer."""

from .net import install_ipv4_preference as _install_ipv4_preference

__version__ = "1.3.1"

# 所有入口（桌面版、无窗口 CLI、优化器、更新器）共用：IPv4 优先解析。
# 见 net.py：避免 IPv6 假连通时 TLS 握手卡满超时、urllib 不回退 IPv4。
_install_ipv4_preference()
