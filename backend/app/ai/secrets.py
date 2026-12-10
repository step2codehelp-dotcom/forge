"""Encryption for users' provider keys, and checks on the URLs they point Forge at."""
import base64
import hashlib
import ipaddress
import json
import socket
from functools import lru_cache
from urllib.parse import urlsplit

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

from ..config import get_settings


class KeyStoreUnavailable(RuntimeError):
    pass


def _fernet_for(secret: str) -> Fernet:
    # Any string works as ENCRYPTION_KEY: it is stretched into a valid 32-byte Fernet key.
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode("utf-8")).digest()))


@lru_cache
def _cipher() -> MultiFernet:
    s = get_settings()
    secrets = [x.strip() for x in s.encryption_key.split(",") if x.strip()]
    if not secrets:
        if s.is_production:
            raise KeyStoreUnavailable("The server is missing ENCRYPTION_KEY, so it can't store keys.")
        secrets = ["forge-dev-encryption:" + s.jwt_secret]  # development only
    return MultiFernet([_fernet_for(x) for x in secrets])


def encrypt(values: dict[str, str]) -> str:
    return _cipher().encrypt(json.dumps(values).encode("utf-8")).decode("ascii")


def decrypt(token: str) -> dict[str, str]:
    try:
        return json.loads(_cipher().decrypt(token.encode("ascii")))
    except InvalidToken as e:
        raise KeyStoreUnavailable("A saved key can't be read (the server's ENCRYPTION_KEY changed). Save it again.") from e


def last4(value: str) -> str:
    v = value.strip()
    return v[-4:] if len(v) >= 8 else "••••"


# ---------------------------------------------------------------- URL checks
class UnsafeUrl(ValueError):
    pass


def check_base_url(url: str) -> str:
    """Refuse URLs that would make the Forge server call private or internal addresses."""
    url = url.strip()
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise UnsafeUrl("Enter a full URL starting with https://")
    if parts.username or parts.password:
        raise UnsafeUrl("Don't put a user name or password in the URL; use the API key field.")
    if get_settings().private_urls_allowed:
        return url
    if parts.scheme != "https":
        raise UnsafeUrl("Use an https:// URL.")
    host = parts.hostname
    try:
        infos = socket.getaddrinfo(host, parts.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise UnsafeUrl(f"Can't find the server {host}.") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved
                or ip.is_unspecified or (ip.version == 6 and ip.ipv4_mapped and not ip.ipv4_mapped.is_global)):
            raise UnsafeUrl(f"{host} is on a private network, which the Forge server can't call.")
    return url
