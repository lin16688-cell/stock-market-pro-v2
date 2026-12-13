"""Security dependency: loopback auto-trust + Cloudflare Access JWT verification for remote traffic."""

from __future__ import annotations

import jwt
from fastapi import HTTPException, Request, status

from .config import ApiSettings

LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost", "testclient"})


class CloudflareAccessVerifier:
    """Verifies Cf-Access-Jwt-Assertion tokens against Cloudflare Access JWKS."""

    def __init__(self, settings: ApiSettings) -> None:
        self._settings = settings
        self._jwks_client: jwt.PyJWKClient | None = None

    def _get_jwks_client(self) -> jwt.PyJWKClient:
        if self._jwks_client is None:
            domain = self._settings.cf_access_team_domain.strip().rstrip("/")
            if not domain.startswith("https://"):
                domain = f"https://{domain}"
            self._jwks_client = jwt.PyJWKClient(f"{domain}/cdn-cgi/access/certs")
        return self._jwks_client

    def verify_token(self, token: str) -> dict[str, object]:
        aud = self._settings.cf_access_aud.strip()
        if not self._settings.cf_access_team_domain or not aud:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Cloudflare Access is not configured on this server",
            )
        try:
            signing_key = self._get_jwks_client().get_signing_key_from_jwt(token)
            decoded = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256"],
                audience=aud,
            )
            return dict(decoded)
        except Exception as err:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid Cloudflare Access JWT: {err}",
            ) from err


def is_local_loopback_request(request: Request) -> bool:
    """True only when direct local loopback AND not proxied from public Cloudflare edge."""
    if request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for"):
        return False
    client_host = request.client.host if request.client else ""
    return client_host in LOOPBACK_HOSTS


def enforce_request_auth(
    request: Request,
    settings: ApiSettings,
    verifier: CloudflareAccessVerifier,
) -> dict[str, object]:
    """Allow trusted loopback directly; require valid Cloudflare Access JWT for remote traffic."""
    if is_local_loopback_request(request):
        return {"identity": "local_loopback", "trusted": True}

    token = (
        request.headers.get("cf-access-jwt-assertion") or request.cookies.get("CF_Authorization") or ""
    ).strip()

    if token:
        claims = verifier.verify_token(token)
        return {"identity": claims.get("email") or "cf_access_user", "trusted": True}

    if settings.allow_remote_without_cf_access:
        return {"identity": "remote_dev_override", "trusted": True}

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Remote access requires Cloudflare Access authentication",
    )
