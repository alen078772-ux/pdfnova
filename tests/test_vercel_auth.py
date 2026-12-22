#!/usr/bin/env python3
"""Executable authentication-security regression tests (Phase G.48, Step 4).

Uses only synthetic credentials. Run with:
    python tests/test_vercel_auth.py
    python -m unittest tests.test_vercel_auth  (from repo root, if packaged)

Covers: exact scheme/host/port matching, vercel.app hostname boundary,
verified KagojKit project identity, embedded-credential rejection,
unrelated deployments, production-domain rejection, missing secret,
and redirect-safe header stripping via fake Playwright routes.
"""

import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Deterministic project identity regardless of caller environment.
os.environ.pop("KAGOJKIT_VERCEL_EXPECTED_HOSTNAME", None)
os.environ["KAGOJKIT_VERCEL_PROJECT_SLUG"] = "kagojkit"

from vercel_auth import BYPASS_HEADER, VercelAuthHandler  # noqa: E402

BASE = "https://kagojkit-abc123-team.vercel.app"
SECRET = "synthetic-test-secret-not-a-real-credential"


class FakeRequest:
    def __init__(self, url, headers=None):
        self.url = url
        self.headers = headers or {}


class FakeRoute:
    def __init__(self, url, headers=None):
        self.request = FakeRequest(url, headers)
        self.continued_headers = None

    def continue_(self, headers=None):
        self.continued_headers = headers


def handler(secret=SECRET, base=BASE):
    return VercelAuthHandler(base, secret)


class TestAllowedTargets(unittest.TestCase):
    def test_exact_preview_origin_allowed(self):
        self.assertTrue(handler().is_target_allowed(BASE + "/merge-pdf"))

    def test_explicit_default_port_443_allowed(self):
        self.assertTrue(
            handler().is_target_allowed("https://kagojkit-abc123-team.vercel.app:443/x")
        )

    def test_same_origin_redirect_hop_allowed_and_header_attached(self):
        route = FakeRoute(BASE + "/merge-pdf")
        handler().handle_route(route)
        self.assertEqual(route.continued_headers.get(BYPASS_HEADER), SECRET)


class TestRejectedTargets(unittest.TestCase):
    def assertRejected(self, url):
        self.assertFalse(handler().is_target_allowed(url), url)

    def test_http_downgrade_rejected(self):
        self.assertRejected("http://kagojkit-abc123-team.vercel.app/x")

    def test_unexpected_port_rejected(self):
        self.assertRejected("https://kagojkit-abc123-team.vercel.app:8443/x")
        self.assertRejected("https://kagojkit-abc123-team.vercel.app:80/x")

    def test_unrelated_vercel_deployment_rejected(self):
        self.assertRejected("https://other-project-xyz.vercel.app/x")
        self.assertRejected("https://kagojkit-otherteam.vercel.app/x")

    def test_production_domain_rejected(self):
        self.assertRejected("https://kagojkit.in/merge-pdf")
        self.assertRejected("https://www.kagojkit.in/merge-pdf")

    def test_external_origin_rejected(self):
        self.assertRejected("https://external-site.example/callback")

    def test_vercel_substring_tricks_rejected(self):
        self.assertRejected("https://kagojkit-abc123-team.vercel.app.evil.example/x")
        self.assertRejected("https://evil-vercel.app/x")
        self.assertRejected("https://kagojkit-abc123-team.vercel.app./x")

    def test_embedded_credentials_rejected(self):
        self.assertRejected("https://user:pass@kagojkit-abc123-team.vercel.app/x")
        self.assertRejected("https://user@kagojkit-abc123-team.vercel.app/x")

    def test_missing_secret_rejected(self):
        self.assertFalse(handler(secret=None).is_target_allowed(BASE + "/x"))
        self.assertFalse(handler(secret="").is_target_allowed(BASE + "/x"))


class TestRedirectSafety(unittest.TestCase):
    def test_cross_origin_redirect_strips_persisted_header(self):
        # Header persisted by a previous same-origin hop (Playwright behaviour).
        incoming = {BYPASS_HEADER: SECRET, "accept": "text/html"}
        route = FakeRoute("https://external-site.example/callback", incoming)
        handler().handle_route(route)
        self.assertNotIn(BYPASS_HEADER, route.continued_headers)
        self.assertEqual(route.continued_headers.get("accept"), "text/html")

    def test_production_redirect_strips_persisted_header(self):
        incoming = {BYPASS_HEADER: SECRET}
        route = FakeRoute("https://kagojkit.in/merge-pdf", incoming)
        handler().handle_route(route)
        self.assertNotIn(BYPASS_HEADER, route.continued_headers)

    def test_case_variant_header_stripped_on_disallowed_target(self):
        incoming = {"X-Vercel-Protection-Bypass": SECRET}
        route = FakeRoute("https://kagojkit-abc123-team.vercel.app:8443/x", incoming)
        handler().handle_route(route)
        self.assertFalse(
            any(k.lower() == BYPASS_HEADER for k in route.continued_headers)
        )

    def test_missing_secret_strips_header_everywhere(self):
        incoming = {BYPASS_HEADER: "anything"}
        route = FakeRoute(BASE + "/merge-pdf", incoming)
        handler(secret=None).handle_route(route)
        self.assertNotIn(BYPASS_HEADER, route.continued_headers)

    def test_same_origin_then_cross_origin_redirect_chain(self):
        # Hop 1: same-origin redirect keeps the secret.
        hop1 = FakeRoute(BASE + "/old", {})
        handler().handle_route(hop1)
        self.assertEqual(hop1.continued_headers.get(BYPASS_HEADER), SECRET)
        # Playwright persists header overrides into hop 2 (cross-origin):
        # the handler must strip the persisted header.
        hop2 = FakeRoute(
            "https://external-site.example/landing",
            {BYPASS_HEADER: hop1.continued_headers[BYPASS_HEADER]},
        )
        handler().handle_route(hop2)
        self.assertNotIn(BYPASS_HEADER, hop2.continued_headers)

    def test_vercel_app_lookalike_with_slug_prefix_rejected(self):
        self.assertFalse(
            handler().is_target_allowed("https://kagojkit.vercel.app.evil.example/x")
        )
        self.assertFalse(
            handler().is_target_allowed("https://kagojkit-abc123-team.vercel.app:444/x")
        )


class TestBaseValidation(unittest.TestCase):
    def assertBaseRejected(self, base):
        with self.assertRaises(ValueError, msg=base):
            VercelAuthHandler(base, SECRET)

    def test_production_base_rejected(self):
        self.assertBaseRejected("https://kagojkit.in")

    def test_unrelated_vercel_base_rejected(self):
        self.assertBaseRejected("https://someone-elses-project.vercel.app")

    def test_substring_trick_base_rejected(self):
        self.assertBaseRejected("https://kagojkit-abc.vercel.app.evil.example")

    def test_http_base_rejected(self):
        self.assertBaseRejected("http://kagojkit-abc123-team.vercel.app")

    def test_embedded_credentials_base_rejected(self):
        self.assertBaseRejected("https://user:pass@kagojkit-abc123-team.vercel.app")

    def test_nonstandard_port_base_rejected(self):
        self.assertBaseRejected("https://kagojkit-abc123-team.vercel.app:8443")

    def test_expected_hostname_env_enforced(self):
        os.environ["KAGOJKIT_VERCEL_EXPECTED_HOSTNAME"] = "kagojkit-exact-team.vercel.app"
        try:
            VercelAuthHandler("https://kagojkit-exact-team.vercel.app", SECRET)
            self.assertBaseRejected(BASE)
        finally:
            os.environ.pop("KAGOJKIT_VERCEL_EXPECTED_HOSTNAME", None)


if __name__ == "__main__":
    unittest.main(verbosity=2)
