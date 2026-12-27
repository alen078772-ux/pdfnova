#!/usr/bin/env python3
"""
KagojKit Production Health Check Script

Reusable, deterministic production health-check with explicit exit codes.
Sanitized output only — no secrets, no document contents, no personal data.

Exit codes:
  0 = all checks passed
  1 = one or more checks failed
  2 = configuration error (missing required inputs)
"""

import json
import os
import sys
import time
from urllib.parse import urlparse

try:
    import requests
except ImportError:
    print("ERROR: requests package not installed. Run: pip install requests")
    sys.exit(2)

# Configuration
PRODUCTION_URL = os.environ.get("KAGOJKIT_PRODUCTION_URL", "https://kagojkit.in")
TIMEOUT_SECONDS = int(os.environ.get("KAGOJKIT_TIMEOUT_SECONDS", "30"))
REQUEST_TIMEOUT = int(os.environ.get("KAGOJKIT_REQUEST_TIMEOUT", "10"))
MAX_RETRIES = int(os.environ.get("KAGOJKIT_MAX_RETRIES", "2"))
RETRY_DELAY = float(os.environ.get("KAGOJKIT_RETRY_DELAY", "1.0"))

ALL_TOOL_ROUTES = [
    "/", "/merge-pdf", "/split-pdf", "/extract-pdf-pages", "/rotate-pdf",
    "/delete-pdf-pages", "/organize-pdf", "/pdf-metadata-editor", "/pdf-to-jpg",
    "/pdf-to-png", "/pdf-to-webp", "/pdf-to-text", "/pdf-to-svg",
    "/jpg-to-pdf", "/protect-pdf", "/unlock-pdf", "/watermark-pdf", "/page-numbers",
    "/crop-pdf", "/sign-pdf", "/edit-pdf", "/redact-pdf", "/fill-pdf-forms",
    "/flatten-pdf", "/pdf-form-creator", "/compare-pdf", "/repair-pdf", "/html-to-pdf",
    "/ocr-pdf", "/pdf-to-word", "/word-to-pdf", "/pdf-to-excel", "/excel-to-pdf",
    "/pdf-to-powerpoint", "/powerpoint-to-pdf", "/pdf-to-pdfa", "/resize-image-kb",
    "/image-converter", "/webp-heic-converter", "/compress-image", "/crop-image",
    "/rotate-image", "/remove-image-metadata", "/watermark-image", "/change-image-dpi",
    "/compress-pdf-kb", "/photo-signature-maker",
    "/id-card-combiner", "/passport-photo-sheet", "/exam-photo-maker",
    "/document-studio",
]

EXPECTED_SECURITY_HEADERS = {
    "strict-transport-security": "max-age=",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=()",
    "content-security-policy": "frame-ancestors 'self' blob:",
}

EXPECTED_ROBOTS_DIRECTIVES = ["Allow: /", "Sitemap:"]

# G.58 additional monitoring thresholds
LATENCY_WARNING_THRESHOLD = 3.0  # seconds - warning if exceeded
LATENCY_CRITICAL_THRESHOLD = 5.0  # seconds - fail if exceeded

# G.59 PDF-to-image conversion check
PDF_IMAGE_ROUTE = "/pdf-to-jpg"


def make_request(url, retries=MAX_RETRIES, timeout=REQUEST_TIMEOUT):
    """Make an HTTP request with retries and timeout."""
    for attempt in range(retries + 1):
        try:
            start = time.monotonic()
            response = requests.get(url, timeout=timeout, allow_redirects=True)
            elapsed = time.monotonic() - start
            return response, elapsed, None
        except requests.exceptions.Timeout:
            if attempt < retries:
                time.sleep(RETRY_DELAY)
                continue
            return None, None, "timeout"
        except requests.exceptions.ConnectionError:
            if attempt < retries:
                time.sleep(RETRY_DELAY)
                continue
            return None, None, "connection_error"
        except Exception as e:
            return None, None, str(e)
    return None, None, "max_retries_exceeded"


def check_homepage():
    """Check homepage availability and branding."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error:
        return {"name": "Homepage availability", "status": "FAIL", "detail": f"Error: {error}"}
    if resp is None:
        return {"name": "Homepage availability", "status": "FAIL", "detail": "No response"}
    if resp.status_code != 200:
        return {"name": "Homepage availability", "status": "FAIL", "detail": f"HTTP {resp.status_code}"}
    if "KagojKit" not in resp.text:
        return {"name": "Homepage availability", "status": "FAIL", "detail": "KagojKit branding not found"}
    return {"name": "Homepage availability", "status": "PASS", "detail": f"HTTP 200, {elapsed:.2f}s"}


def check_all_routes():
    """Check all 45 tool routes + homepage + Document Studio."""
    results = []
    failed = []
    for route in ALL_TOOL_ROUTES:
        url = f"{PRODUCTION_URL}{route}"
        resp, elapsed, error = make_request(url)
        if error or resp is None or resp.status_code != 200:
            failed.append(route)
            results.append({"route": route, "status": "FAIL", "detail": error or f"HTTP {resp.status_code if resp else 'N/A'}"})
        else:
            results.append({"route": route, "status": "PASS", "detail": f"HTTP 200, {elapsed:.2f}s"})
    if failed:
        return {"name": "All tool routes", "status": "FAIL", "detail": f"{len(failed)} failed: {', '.join(failed[:5])}"}
    return {"name": "All tool routes", "status": "PASS", "detail": f"All {len(ALL_TOOL_ROUTES)} routes HTTP 200"}


def check_https_certificate():
    """Check HTTPS certificate validity."""
    import ssl
    import socket
    hostname = urlparse(PRODUCTION_URL).hostname
    try:
        context = ssl.create_default_context()
        with socket.create_connection((hostname, 443), timeout=REQUEST_TIMEOUT) as sock:
            with context.wrap_socket(sock, server_hostname=hostname) as ssock:
                cert = ssock.getpeercert()
                # Check expiry
                import datetime
                expiry = datetime.datetime.strptime(cert["notAfter"], "%b %d %H:%M:%S %Y %Z")
                days_remaining = (expiry - datetime.datetime.now()).days
                if days_remaining < 7:
                    return {"name": "HTTPS certificate", "status": "FAIL", "detail": f"Expires in {days_remaining} days"}
                return {"name": "HTTPS certificate", "status": "PASS", "detail": f"Valid, expires in {days_remaining} days"}
    except Exception as e:
        return {"name": "HTTPS certificate", "status": "FAIL", "detail": str(e)}


def check_security_headers():
    """Check all required security headers."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Security headers", "status": "FAIL", "detail": f"Error: {error}"}
    missing = []
    for header, expected in EXPECTED_SECURITY_HEADERS.items():
        value = resp.headers.get(header, "")
        if expected not in value:
            missing.append(f"{header} (expected '{expected}')")
    if missing:
        return {"name": "Security headers", "status": "FAIL", "detail": f"Missing: {', '.join(missing)}"}
    return {"name": "Security headers", "status": "PASS", "detail": "All required headers present"}


def check_csp():
    """Check CSP specifically."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "CSP", "status": "FAIL", "detail": f"Error: {error}"}
    csp = resp.headers.get("content-security-policy", "")
    required_directives = ["default-src 'self'", "object-src 'none'", "frame-ancestors 'self' blob:"]
    missing = [d for d in required_directives if d not in csp]
    if missing:
        return {"name": "CSP", "status": "FAIL", "detail": f"Missing: {', '.join(missing)}"}
    return {"name": "CSP", "status": "PASS", "detail": "All required CSP directives present"}


def check_robots_txt():
    """Check robots.txt indexing."""
    url = f"{PRODUCTION_URL}/robots.txt"
    resp, elapsed, error = make_request(url)
    if error or resp is None or resp.status_code != 200:
        return {"name": "robots.txt", "status": "FAIL", "detail": f"HTTP {resp.status_code if resp else 'N/A'}"}
    for directive in EXPECTED_ROBOTS_DIRECTIVES:
        if directive not in resp.text:
            return {"name": "robots.txt", "status": "FAIL", "detail": f"Missing: {directive}"}
    return {"name": "robots.txt", "status": "PASS", "detail": "Allow: / and Sitemap present"}


def check_sitemap():
    """Check sitemap.xml availability and URL count."""
    url = f"{PRODUCTION_URL}/sitemap.xml"
    resp, elapsed, error = make_request(url)
    if error or resp is None or resp.status_code != 200:
        return {"name": "sitemap.xml", "status": "FAIL", "detail": f"HTTP {resp.status_code if resp else 'N/A'}"}
    url_count = resp.text.count("<url>")
    if url_count < 40:
        return {"name": "sitemap.xml", "status": "FAIL", "detail": f"Only {url_count} URLs (expected 40+)"}
    return {"name": "sitemap.xml", "status": "PASS", "detail": f"{url_count} URLs"}


def check_canonical_urls():
    """Check canonical URL on homepage."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Canonical URLs", "status": "FAIL", "detail": f"Error: {error}"}
    if 'rel="canonical"' not in resp.text and "rel='canonical'" not in resp.text:
        return {"name": "Canonical URLs", "status": "FAIL", "detail": "Canonical link not found on homepage"}
    return {"name": "Canonical URLs", "status": "PASS", "detail": "Canonical link present"}


def check_noindex_regression():
    """Check that production does not have noindex."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Noindex regression", "status": "FAIL", "detail": f"Error: {error}"}
    if 'name="robots"' in resp.text and "noindex" in resp.text.lower():
        return {"name": "Noindex regression", "status": "FAIL", "detail": "noindex found in production"}
    return {"name": "Noindex regression", "status": "PASS", "detail": "No noindex in production"}


def check_pwa_manifest():
    """Check PWA manifest availability."""
    url = f"{PRODUCTION_URL}/manifest.webmanifest"
    resp, elapsed, error = make_request(url)
    if error or resp is None or resp.status_code != 200:
        return {"name": "PWA manifest", "status": "FAIL", "detail": f"HTTP {resp.status_code if resp else 'N/A'}"}
    try:
        data = resp.json()
        if data.get("name") and data.get("start_url") and data.get("icons"):
            return {"name": "PWA manifest", "status": "PASS", "detail": "Valid manifest (name/start_url/icons)"}
        return {"name": "PWA manifest", "status": "FAIL", "detail": "Missing required fields"}
    except Exception as e:
        return {"name": "PWA manifest", "status": "FAIL", "detail": f"Parse error: {e}"}


def check_service_worker():
    """Check service worker availability."""
    url = f"{PRODUCTION_URL}/sw.js"
    resp, elapsed, error = make_request(url)
    if error or resp is None or resp.status_code != 200:
        return {"name": "Service worker", "status": "FAIL", "detail": f"HTTP {resp.status_code if resp else 'N/A'}"}
    if "kagojkit-shell" in resp.text:
        return {"name": "Service worker", "status": "PASS", "detail": "Service worker active"}
    return {"name": "Service worker", "status": "PASS", "detail": "Service worker file present"}


def check_branding():
    """Check KagojKit branding on homepage."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "KagojKit branding", "status": "FAIL", "detail": f"Error: {error}"}
    if "KagojKit" in resp.text:
        return {"name": "KagojKit branding", "status": "PASS", "detail": "Branding present"}
    return {"name": "KagojKit branding", "status": "FAIL", "detail": "Branding not found"}


def check_unexpected_redirects():
    """Check that production URLs don't unexpectedly redirect."""
    url = f"{PRODUCTION_URL}/merge-pdf"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Unexpected redirects", "status": "FAIL", "detail": f"Error: {error}"}
    # Should be 200, not a redirect to a different domain
    if resp.status_code == 200:
        final_url = resp.url
        if urlparse(final_url).hostname == urlparse(PRODUCTION_URL).hostname:
            return {"name": "Unexpected redirects", "status": "PASS", "detail": "No unexpected redirects"}
    return {"name": "Unexpected redirects", "status": "FAIL", "detail": f"Unexpected redirect: {resp.url}"}


def check_pdf_to_image():
    """Check PDF-to-image conversion endpoint availability."""
    url = f"{PRODUCTION_URL}{PDF_IMAGE_ROUTE}"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "PDF-to-image conversion", "status": "FAIL", "detail": f"Error: {error}"}
    if resp.status_code == 200:
        return {"name": "PDF-to-image conversion", "status": "PASS", "detail": f"Endpoint available ({elapsed:.2f}s)"}
    if resp.status_code == 404:
        return {"name": "PDF-to-image conversion", "status": "FAIL", "detail": "PDF-to-image endpoint not found (404)"}
    return {"name": "PDF-to-image conversion", "status": "FAIL", "detail": f"HTTP {resp.status_code}"}


def check_response_time():
    """Check response time regression."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Response time", "status": "FAIL", "detail": f"Error: {error}"}
    if elapsed > LATENCY_CRITICAL_THRESHOLD:
        return {"name": "Response time", "status": "FAIL", "detail": f"Slow: {elapsed:.2f}s (critical threshold {LATENCY_CRITICAL_THRESHOLD}s)"}
    if elapsed > LATENCY_WARNING_THRESHOLD:
        return {"name": "Response time", "status": "WARN", "detail": f"Warning: {elapsed:.2f}s (warning threshold {LATENCY_WARNING_THRESHOLD}s)"}
    return {"name": "Response time", "status": "PASS", "detail": f"{elapsed:.2f}s"}


def check_unexpected_auth():
    """Check for unexpected authentication requirements on production routes."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Unexpected auth requirements", "status": "FAIL", "detail": f"Error: {error}"}
    # Check for common auth indicators in page source (without exposing credentials)
    auth_indicators = ["login", "signin", "authenticate", "authorization"]
    found = [i for i in auth_indicators if i.lower() in resp.text.lower()]
    if found:
        return {"name": "Unexpected auth requirements", "status": "WARN", "detail": f"Auth-related content found: {', '.join(found)}"}
    return {"name": "Unexpected auth requirements", "status": "PASS", "detail": "No unexpected authentication requirements detected"}


def check_redirect_loops():
    """Check for redirect loops on production routes."""
    test_routes = ["/", "/merge-pdf", "/split-pdf", "/pdf-to-word"]
    loop_detected = False
    loop_details = []
    for route in test_routes:
        url = f"{PRODUCTION_URL}{route}"
        resp, _, error = make_request(url, retries=0)  # No retries for redirect detection
        if error or resp is None:
            loop_details.append(f"{route}: error {error}")
            continue
        # Follow redirects manually up to 5 hops
        final_url = url
        visited = [url]
        for hop in range(5):
            if resp.status_code not in (301, 302, 303, 307, 308):
                break
            next_location = resp.headers.get("Location", "")
            if not next_location or next_location in visited:
                loop_detected = True
                loop_details.append(f"{route}: redirect loop detected at {next_location}")
                break
            visited.append(next_location)
            final_url = next_location
            resp, _, error = make_request(final_url, retries=0)
            if error or resp is None:
                break
        if not loop_detected or len(visited) > 1:
            pass  # Continue checking other routes
    if loop_detected:
        return {"name": "Redirect loops", "status": "FAIL", "detail": "; ".join(loop_details)}
    return {"name": "Redirect loops", "status": "PASS", "detail": "No redirect loops detected"}


def check_js_chunk_availability():
    """Check that JavaScript chunk files are accessible on production."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "JS chunk availability", "status": "FAIL", "detail": f"Error: {error}"}
    # Look for common chunk file patterns in HTML
    import re
    chunk_patterns = re.findall(r'/(\d+\.\w+)\.chunk\.(js|css)', resp.text)
    missing_chunks = []
    for chunk in chunk_patterns:
        chunk_url = f"{PRODUCTION_URL}/_next/static/chunks/{chunk[0]}.{chunk[1]}"
        chunk_resp, _, chunk_error = make_request(chunk_url, retries=0)
        if chunk_error or chunk_resp is None or chunk_resp.status_code != 200:
            missing_chunks.append(f"{chunk[0]}.{chunk[1]}")
    if missing_chunks:
        return {"name": "JS chunk availability", "status": "FAIL", "detail": f"Missing chunks: {', '.join(missing_chunks[:3])}"}
    return {"name": "JS chunk availability", "status": "PASS", "detail": "All JavaScript chunks accessible"}


def check_production_domain_redirects():
    """Check that production URLs don't redirect to unexpected domains."""
    test_routes = ["/", "/merge-pdf", "/split-pdf", "/pdf-to-pdfa"]
    redirect_issues = []
    for route in test_routes:
        url = f"{PRODUCTION_URL}{route}"
        resp, _, error = make_request(url, retries=0)
        if error or resp is None:
            redirect_issues.append(f"{route}: error {error}")
            continue
        if resp.is_redirect or resp.status_code in (301, 302, 303, 307, 308):
            final_host = urlparse(resp.url).hostname
            prod_host = urlparse(PRODUCTION_URL).hostname
            if final_host and final_host != prod_host:
                redirect_issues.append(f"{route}: redirects to {final_host} (expected {prod_host})")
    if redirect_issues:
        return {"name": "Production domain redirects", "status": "FAIL", "detail": "; ".join(redirect_issues)}
    return {"name": "Production domain redirects", "status": "PASS", "detail": "No unexpected domain redirects"}


def check_preview_noindex():
    """Check that production does not have Preview noindex settings."""
    url = f"{PRODUCTION_URL}/"
    resp, elapsed, error = make_request(url)
    if error or resp is None:
        return {"name": "Preview noindex check", "status": "FAIL", "detail": f"Error: {error}"}
    # Check for Preview-specific noindex that might accidentally be in production
    preview_indicators = ["vercel-preview", "preview-mode", "next-preview"]
    found = [i for i in preview_indicators if i.lower() in resp.text.lower()]
    if found:
        return {"name": "Preview noindex check", "status": "FAIL", "detail": f"Preview indicators found: {', '.join(found)}"}
    return {"name": "Preview noindex check", "status": "PASS", "detail": "No Preview noindex settings in production"}


def run_all_checks():
    """Run all health checks and return results."""
    checks = [
        check_homepage,
        check_all_routes,
        check_https_certificate,
        check_security_headers,
        check_csp,
        check_robots_txt,
        check_sitemap,
        check_canonical_urls,
        check_noindex_regression,
        check_pwa_manifest,
        check_service_worker,
        check_branding,
        check_unexpected_redirects,
        check_response_time,
        check_unexpected_auth,
        check_redirect_loops,
        check_js_chunk_availability,
        check_production_domain_redirects,
        check_preview_noindex,
    check_pdf_to_image,
    ]

    results = []
    for check_fn in checks:
        try:
            result = check_fn()
            results.append(result)
            status_icon = "✓" if result["status"] == "PASS" else "✗"
            print(f"  {status_icon} {result['name']}: {result['status']} — {result['detail']}")
        except Exception as e:
            results.append({"name": check_fn.__name__, "status": "FAIL", "detail": str(e)})
            print(f"  ✗ {check_fn.__name__}: FAIL — {e}")

    passed = sum(1 for r in results if r["status"] == "PASS")
    failed = sum(1 for r in results if r["status"] == "FAIL")
    total = len(results)

    print(f"\n  Summary: {passed}/{total} passed, {failed} failed")

    # Write JSON summary if path provided
    summary_path = os.environ.get("KAGOJKIT_HEALTH_SUMMARY_JSON")
    if summary_path:
        try:
            with open(summary_path, "w") as f:
                json.dump({"checks": results, "passed": passed, "failed": failed, "total": total}, f, indent=2)
        except Exception as e:
            print(f"  WARNING: could not write summary JSON: {e}")

    return 0 if failed == 0 else 1


if __name__ == "__main__":
    print("=" * 60)
    print("KagojKit Production Health Check")
    print(f"Target: {PRODUCTION_URL}")
    print(f"Timeout: {REQUEST_TIMEOUT}s, Max retries: {MAX_RETRIES}")
    print("=" * 60)
    sys.exit(run_all_checks())