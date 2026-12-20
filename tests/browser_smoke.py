import json
import os
import re
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("KAGOJKIT_TEST_URL", "http://localhost:3108")

ALL_TOOL_ROUTES = [
    # PDF Tools
    "/merge-pdf",
    "/split-pdf",
    "/extract-pdf-pages",
    "/rotate-pdf",
    "/delete-pdf-pages",
    "/organize-pdf",
    "/pdf-metadata-editor",
    "/pdf-to-jpg",
    "/jpg-to-pdf",
    "/protect-pdf",
    "/unlock-pdf",
    "/watermark-pdf",
    "/page-numbers",
    "/crop-pdf",
    "/compress-pdf-kb",
    "/sign-pdf",
    "/edit-pdf",
    "/redact-pdf",
    "/compare-pdf",
    "/repair-pdf",
    "/ocr-pdf",
    "/html-to-pdf",
    "/pdf-to-word",
    "/word-to-pdf",
    "/pdf-to-excel",
    "/excel-to-pdf",
    "/pdf-to-powerpoint",
    "/powerpoint-to-pdf",
    "/pdf-to-pdfa",
    "/fill-pdf-forms",
    "/flatten-pdf",
    "/pdf-form-creator",
    
    # Image Tools
    "/resize-image-kb",
    "/image-converter",
    "/photo-signature-maker",
    "/id-card-combiner",
    "/passport-photo-sheet",
    "/exam-photo-maker",
    "/webp-heic-converter",
]

MINIMAL_PDF = (
    b"%PDF-1.4\n"
    b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
    b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"
    b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n"
    b"xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n"
    b"0000000058 00000 n \n0000000115 00000 n \n"
    b"trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF\n"
)


def launch_browser(p):
    try:
        return p.chromium.launch(headless=True)
    except Exception:
        for ch in ("chrome", "msedge"):
            try:
                return p.chromium.launch(channel=ch, headless=True)
            except Exception:
                continue
        raise


def main() -> int:
    with sync_playwright() as p:
        browser = launch_browser(p)
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        page = context.new_page()

        # Secure Vercel bypass
        bypass_secret = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET")

        def handle_auth(route):
            # Strict protection: Only apply bypass if it's the verified Preview URL
            # and the bypass secret is actually configured.
            # Parse URL to get hostname safely.
            from urllib.parse import urlparse
            parsed_base = urlparse(BASE_URL)
            parsed_request = urlparse(route.request.url)

            is_verified_origin = (
                parsed_request.scheme == "https" and
                parsed_request.netloc == parsed_base.netloc and
                "vercel.app" in parsed_base.netloc
            )

            if is_verified_origin and bypass_secret:
                headers = {
                    **route.request.headers,
                    "x-vercel-protection-bypass": bypass_secret
                }
                # Prevent header propagation on redirects by checking current request
                # and re-validating the destination in a redirect handler if necessary.
                route.continue_(headers=headers)
            else:
                route.continue_()

        if bypass_secret:
            # Narrowly scoped: only intercept requests to the deployment URL
            # The pattern matches BASE_URL
            context.route(f"{BASE_URL}/**", handle_auth)

        console_errors: list[str] = []
        page_errors: list[str] = []
        external_requests: list[str] = []

        page.on(
            "console",
            lambda msg: console_errors.append(msg.text)
            if msg.type == "error"
            else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "request",
            lambda req: external_requests.append(req.url)
            if not req.url.startswith(BASE_URL)
            and not req.url.startswith("blob:")
            and not req.url.startswith("data:")
            else None,
        )

        # 1. Homepage loading & branding
        resp = page.goto(BASE_URL, wait_until="networkidle")
        assert resp is not None and resp.status == 200, f"Homepage status {resp}"
        assert "KagojKit" in page.title(), f"Unexpected title: {page.title()}"
        overflow = page.evaluate(
            "document.documentElement.scrollWidth > window.innerWidth"
        )
        assert not overflow, "Desktop homepage has horizontal overflow"
        print("PASS: Homepage loaded cleanly with KagojKit branding")

        # 2. SmartSearch filtering
        search = page.locator("#tool-search-input")
        search.fill("webp")
        page.wait_for_timeout(150)
        assert page.locator("[role='listbox']").get_by_text("WebP / HEIC Converter").is_visible()
        search.fill("")
        print("PASS: SmartSearch filters tool cards")

        # 3. Theme toggle & persistence
        toggle = page.locator("button[aria-label*='theme' i], button[title*='theme' i]").first
        initial_dark = page.evaluate("document.documentElement.classList.contains('dark')")
        toggle.click()
        after_dark = page.evaluate("document.documentElement.classList.contains('dark')")
        assert after_dark != initial_dark, "Theme toggle did not change dark class"
        page.reload(wait_until="networkidle")
        persisted_dark = page.evaluate("document.documentElement.classList.contains('dark')")
        assert persisted_dark == after_dark, "Theme preference did not persist across reload"
        print("PASS: Theme toggle and persistence verified")

        # 4. Privacy and Terms pages
        for path, heading in [("/privacy", "Privacy Policy"), ("/terms", "Terms of Service")]:
            r = page.goto(f"{BASE_URL}{path}", wait_until="networkidle")
            assert r is not None and r.status == 200
            assert page.get_by_role("heading", level=1, name=heading).is_visible()
        print("PASS: Privacy Policy and Terms of Service pages render")

        # 5. All tool routes return HTTP 200, render h1, and have valid JSON-LD
        tool_count = 0
        for route in ALL_TOOL_ROUTES:
            r = page.goto(f"{BASE_URL}{route}", wait_until="domcontentloaded")
            assert r is not None and r.status == 200, f"{route} returned {r}"
            assert page.locator("h1").first.is_visible(), f"{route} missing visible h1"
            ld_scripts = page.locator("script[type='application/ld+json']").all_inner_texts()
            assert len(ld_scripts) >= 4, f"{route} missing expected JSON-LD blocks"
            for raw in ld_scripts:
                parsed = json.loads(raw)
                assert "@type" in parsed
            tool_count += 1
        print(f"PASS: All {tool_count} tool routes returned HTTP 200, rendered h1, and had valid JSON-LD")

        # 6. Upload empty state, invalid file type, real merge + download UI, and reset on /merge-pdf
        page.goto(f"{BASE_URL}/merge-pdf", wait_until="networkidle")
        merge_btn = page.get_by_role("button", name="Merge PDFs")
        assert merge_btn.is_disabled(), "Merge PDFs should be disabled when no files selected"

        with tempfile.TemporaryDirectory() as tmpdir:
            bad_file = Path(tmpdir) / "invalid.txt"
            bad_file.write_text("not a pdf", encoding="utf-8")
            file_input = page.locator("input[type='file']")
            file_input.set_input_files(str(bad_file))
            assert page.get_by_role("region", name="Merge PDF workspace").get_by_role("alert").is_visible(), "Invalid file type alert should appear"

            pdf1 = Path(tmpdir) / "sample-1.pdf"
            pdf2 = Path(tmpdir) / "sample-2.pdf"
            pdf1.write_bytes(MINIMAL_PDF)
            pdf2.write_bytes(MINIMAL_PDF)
            file_input.set_input_files([str(pdf1), str(pdf2)])
            assert merge_btn.is_enabled(), "Merge PDFs should enable after selecting 2 PDFs"
            merge_btn.click()

            download_btn = page.get_by_role("button", name=re.compile(r"^Download \("))
            download_btn.wait_for(state="visible", timeout=10000)
            assert download_btn.is_enabled(), "Download button should be enabled after merge"

            reset_btn = page.get_by_role("button", name="Reset")
            reset_btn.click()
            assert merge_btn.is_disabled(), "Reset should clear selected files and disable Merge PDFs"
        print("PASS: Upload empty state, invalid type alert, client-side merge, download UI, and reset verified")

        # 7. Mobile viewport responsiveness check (390x844)
        page.set_viewport_size({"width": 390, "height": 844})
        for path in ["/", "/webp-heic-converter", "/compress-pdf-kb"]:
            page.goto(f"{BASE_URL}{path}", wait_until="networkidle")
            mobile_overflow = page.evaluate(
                "document.documentElement.scrollWidth > window.innerWidth"
            )
            assert not mobile_overflow, f"Mobile horizontal overflow on {path}"
        print("PASS: Mobile responsiveness (390x844) verified with zero horizontal overflow")

        assert not external_requests, f"Unexpected external requests: {external_requests}"
        assert not page_errors, f"Uncaught page errors: {page_errors}"
        assert not console_errors, f"Console errors: {console_errors}"
        print("PASS: Zero external requests, zero page errors, zero console errors")

        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
