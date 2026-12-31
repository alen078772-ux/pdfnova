"""Minimal isolated Playwright Firefox reproduction (Step 7).

Independently verifies whether the Playwright Firefox environment can:
  1. Start Playwright
  2. Launch Firefox
  3. Create a browser context
  4. Create one page
  5. Navigate to about:blank
  6. Render simple local HTML
  7. Evaluate a simple JavaScript expression
  8. Close page / context / browser

Does NOT depend on KagojKit application code.
"""
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright


def main() -> int:
    failures = []
    with sync_playwright() as p:
        # 1. Start Playwright (context manager entered)
        print("1. Playwright started")

        # 2. Launch Firefox
        try:
            browser = p.firefox.launch(headless=True)
            print("2. Firefox launched")
        except Exception as exc:
            print(f"2. FAIL: Firefox launch raised: {exc!r}")
            failures.append(("launch", repr(exc)))
            return 1

        # 3. Create a browser context (fresh temp profile via playwright default)
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            print("3. Browser context created")
        except Exception as exc:
            print(f"3. FAIL: BrowserContext.new_context raised: {exc!r}")
            failures.append(("new_context", repr(exc)))
            browser.close()
            return 1

        # 4. Create one page
        try:
            page = context.new_page()
            print("4. Page created")
        except Exception as exc:
            print(f"4. FAIL: BrowserContext.new_page raised: {exc!r}")
            failures.append(("new_page", repr(exc)))
            context.close()
            browser.close()
            return 1

        # 5. Navigate to about:blank
        try:
            resp = page.goto("about:blank", wait_until="domcontentloaded", timeout=30000)
            print(f"5. Navigated to about:blank (status={resp.status if resp else None})")
        except Exception as exc:
            print(f"5. FAIL: page.goto(about:blank) raised: {exc!r}")
            failures.append(("goto_about_blank", repr(exc)))
            page.close()
            context.close()
            browser.close()
            return 1

        # 6. Render simple local HTML
        html_path = Path(tempfile.gettempdir()) / "ff_minimal.html"
        html_path.write_text("<html><body><div id='target'>hello firefox</div></body></html>", encoding="utf-8")
        try:
            page.goto(f"file://{html_path}", wait_until="domcontentloaded", timeout=30000)
            text = page.locator("#target").inner_text()
            print(f"6. Local HTML rendered: text={text!r}")
        except Exception as exc:
            print(f"6. FAIL: local HTML render raised: {exc!r}")
            failures.append(("local_html", repr(exc)))
            page.close()
            context.close()
            browser.close()
            return 1

        # 7. Evaluate a simple JavaScript expression
        try:
            val = page.evaluate("() => 1 + 1")
            print(f"7. JS evaluation result: {val!r}")
            assert val == 2, f"expected 2, got {val}"
        except Exception as exc:
            print(f"7. FAIL: JS evaluation raised: {exc!r}")
            failures.append(("js_eval", repr(exc)))
            page.close()
            context.close()
            browser.close()
            return 1

        # 8-10. Close page / context / browser
        page.close()
        context.close()
        browser.close()
        print("8-10. Page, context, browser closed cleanly")

    if failures:
        print("\nRESULT: FAILURES DETECTED")
        for stage, exc in failures:
            print(f"  {stage}: {exc}")
        return 1
    print("\nRESULT: MINIMAL FIREFOX SMOKE PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
