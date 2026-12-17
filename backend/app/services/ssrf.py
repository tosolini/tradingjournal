"""SSRF validation helpers for user-supplied external URLs."""
from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse


def _is_forbidden_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address, *, allow_private: bool) -> bool:
    """Return True if the IP address is unsafe for outbound server-side fetches."""
    # Always block link-local (e.g. cloud metadata 169.254.169.254), multicast, unspecified
    if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
        return True
    if not allow_private and (ip.is_private or ip.is_loopback or ip.is_reserved):
        return True
    return False


def validate_external_url(url: str, *, allow_private: bool = False) -> str:
    """Validate scheme, hostname, and resolved IP addresses to prevent SSRF."""
    raw = url.strip()
    parsed = urlparse(raw)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("URL scheme must be http or https")
    if not parsed.hostname:
        raise ValueError("URL must include a valid hostname")
    if parsed.username or parsed.password:
        raise ValueError("URL credentials are not allowed")

    hostname = parsed.hostname.strip()
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    # Check literal IP first
    try:
        ip_obj = ipaddress.ip_address(hostname)
    except ValueError:
        ip_obj = None

    if ip_obj is not None:
        if _is_forbidden_ip(ip_obj, allow_private=allow_private):
            raise ValueError(f"Blocked target IP address: {hostname}")
        return raw.rstrip("/")

    try:
        addr_infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve hostname: {hostname}") from exc

    if not addr_infos:
        raise ValueError(f"No DNS records resolved for hostname: {hostname}")

    for _, _, _, _, sockaddr in addr_infos:
        resolved_ip = ipaddress.ip_address(sockaddr[0].split("%", 1)[0])
        if _is_forbidden_ip(resolved_ip, allow_private=allow_private):
            raise ValueError(f"Blocked resolved IP address for {hostname}: {resolved_ip}")

    return raw.rstrip("/")
