"""Redirect-safe Vercel Deployment Protection bypass handler (Phase G.48).

Security contract:
- The bypass secret is attached ONLY when scheme, hostname, and effective
  port exactly match the verified base (Preview) origin.
- The base hostname must be a KagojKit Vercel Preview deployment:
  ``<slug>.vercel.app`` or ``<slug>-<suffix>.vercel.app`` where slug is
  ``KAGOJKIT_VERCEL_PROJECT_SLUG`` (default ``kagojkit``), or exactly
  ``KAGOJKIT_VERCEL_EXPECTED_HOSTNAME`` when that env var is set.
  Substrings never match: ``vercel.app.evil.example``,
  ``evil-vercel.app``, ``kagojkit.in`` (production), and unrelated
  ``*.vercel.app`` deployments (different exact hostname) are rejected.
- URLs with embedded credentials (userinfo) are always rejected.
- HTTPS is required for every non-localhost origin; the effective port
  must match the base port (443 for https unless inherited).
- Redirect safety: Playwright header overrides persist across redirects,
  so on EVERY request this handler rebuilds headers and explicitly strips
  any pre-existing ``x-vercel-protection-bypass`` header before continuing.
  The secret is therefore re-added only hop-by-hop for allowed targets and
  can never leak to a cross-origin redirect target or the production domain.

This module has no Playwright dependency so its regression tests
(``tests/test_vercel_auth.py``) run with the stdlib alone.
"""

import os
import re
from urllib.parse import urlparse

BYPASS_HEADER = "x-vercel-protection-bypass"
PRODUCTION_HOSTS = {"kagojkit.in", "www.kagojkit.in"}
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _effective_port(parsed):
    try:
        port = parsed.port
    except ValueError:
        return None
    if port is not None:
        return port
    if parsed.scheme == "https":
        return 443
    if parsed.scheme == "http":
        return 80
    return None


def _raw_hostname(parsed):
    """Hostname as written (urlparse lowercases), or None."""
    return parsed.hostname


class VercelAuthHandler:
    def __init__(self, base_url: str, bypass_secret: str | None):
        self.base_url = base_url
        self.bypass_secret = bypass_secret or None
        self.parsed_base = urlparse(base_url)
        self._validate_base_url()
        self._base_scheme = self.parsed_base.scheme.lower()
        self._base_hostname = (_raw_hostname(self.parsed_base) or "").lower()
        self._base_port = _effective_port(self.parsed_base)

    # -- base URL validation -------------------------------------------------
    def _validate_base_url(self):
        parsed = self.parsed_base
        if parsed.username or parsed.password or "@" in parsed.netloc:
            raise ValueError("Base URL must not contain embedded credentials")
        hostname = _raw_hostname(parsed)
        if not hostname:
            raise ValueError(f"Base URL has no hostname: {self.base_url!r}")
        if hostname.endswith("."):
            raise ValueError(f"Base URL hostname must not end with '.': {self.base_url!r}")
        if hostname.lower() in LOCAL_HOSTS:
            # Local testing only. The secret is never sent to localhost
            # because is_target_allowed requires https.
            return
        if parsed.scheme.lower() != "https":
            raise ValueError(f"Base URL must use HTTPS: {self.base_url!r}")
        if hostname.lower() in PRODUCTION_HOSTS or hostname.lower().endswith(".kagojkit.in"):
            raise ValueError("Base URL must be a Preview deployment, not production")
        expected = os.environ.get("KAGOJKIT_VERCEL_EXPECTED_HOSTNAME", "").strip().lower()
        if expected:
            if hostname.lower() != expected:
                raise ValueError(
                    "Base URL hostname does not match KAGOJKIT_VERCEL_EXPECTED_HOSTNAME"
                )
        else:
            slug = os.environ.get("KAGOJKIT_VERCEL_PROJECT_SLUG", "kagojkit").strip().lower() or "kagojkit"
            if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
                raise ValueError(f"Invalid KAGOJKIT_VERCEL_PROJECT_SLUG: {slug!r}")
            pattern = rf"(?:{re.escape(slug)}|{re.escape(slug)}-[a-z0-9-]+)\.vercel\.app"
            if not re.fullmatch(pattern, hostname.lower()):
                raise ValueError(
                    "Base URL must be a KagojKit Vercel Preview deployment "
                    f"(*.vercel.app for project '{slug}'): {self.base_url!r}"
                )
        if _effective_port(parsed) != 443:
            raise ValueError("Base URL must use the default HTTPS port (443)")

    # -- per-request decision --------------------------------------------------
    def is_target_allowed(self, url: str) -> bool:
        if not self.bypass_secret:
            return False
        try:
            parsed = urlparse(url)
        except Exception:
            return False
        if parsed.username or parsed.password or "@" in parsed.netloc:
            return False
        if parsed.scheme.lower() != "https" or parsed.scheme.lower() != self._base_scheme:
            return False
        hostname = _raw_hostname(parsed)
        if not hostname or hostname.endswith("."):
            return False
        hostname = hostname.lower()
        if hostname in PRODUCTION_HOSTS or hostname.endswith(".kagojkit.in"):
            return False
        if hostname != self._base_hostname:
            return False
        if _effective_port(parsed) != self._base_port:
            return False
        return True

    def handle_route(self, route):
        """Attach the secret only to allowed hops; strip it everywhere else.

        Stripping is unconditional: any ``x-vercel-protection-bypass``
        header already present on the incoming request (e.g. persisted by
        a prior redirect hop via Playwright header overrides) is removed
        unless this exact request target is allowed.
        """
        request_url = route.request.url
        headers = {
            key: value
            for key, value in dict(route.request.headers).items()
            if key.lower() != BYPASS_HEADER
        }
        if self.is_target_allowed(request_url):
            headers[BYPASS_HEADER] = self.bypass_secret
            route.continue_(headers=headers)
        else:
            route.continue_(headers=headers)
