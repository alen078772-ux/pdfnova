#!/usr/bin/env python3
"""Phase G.48 production-mode performance measurement (Chromium, local next start).

Measures per-route JavaScript transfer size, total transfer size, request
counts and lazy-loading boundaries. Output is a JSON report on stdout.

Usage:
    KAGOJKIT_TEST_URL=http://localhost:3108 python scripts/g48_perf_measure.py
"""

import json
import os
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("KAGOJKIT_TEST_URL", "http://localhost:3108").rstrip("/")

ROUTES = [
    "/",
    "/merge-pdf",
    "/crop-pdf",
    "/compress-pdf-kb",
    "/ocr-pdf",
    "/pdf-to-word",
    "/word-to-pdf",
    "/excel-to-pdf",
    "/powerpoint-to-pdf",
    "/image-converter",
    "/webp-heic-converter",
    "/document-studio",
]


def measure(page, route: str) -> dict:
    stats = {"js_bytes": 0, "total_bytes": 0, "requests": 0, "scripts": [], "lazy_assets": []}

    def on_response(resp):
        try:
            url = resp.url
            if url.startswith("data:") or url.startswith("blob:"):
                return
            stats["requests"] += 1
            length = int(resp.headers.get("content-length") or 0)
            if not length:
                try:
                    length = len(resp.body())
                except Exception:
                    length = 0
            stats["total_bytes"] += length
            path = url.split("?")[0]
            if path.endswith(".js") or path.endswith(".mjs"):
                stats["js_bytes"] += length
                stats["scripts"].append({"path": path.replace(BASE_URL, ""), "bytes": length})
            if any(token in path for token in ("pdf.worker", "tesseract", ".wasm", "heic")):
                stats["lazy_assets"].append(path.replace(BASE_URL, ""))
        except Exception:
            pass

    page.on("response", on_response)
    started = time.monotonic()
    page.goto(f"{BASE_URL}{route}", wait_until="networkidle", timeout=60000)
    load_seconds = round(time.monotonic() - started, 3)
    page.remove_listener("response", on_response)
    # Keep the payload compact: top 8 largest scripts only.
    stats["scripts"] = sorted(stats["scripts"], key=lambda s: s["bytes"], reverse=True)[:8]
    stats["load_seconds"] = load_seconds
    stats["route"] = route
    return stats


def main() -> int:
    report = {"base_url": BASE_URL, "routes": []}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        page = context.new_page()
        for route in ROUTES:
            report["routes"].append(measure(page, route))
        browser.close()

    out = Path("g48-performance-report.json")
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    for entry in report["routes"]:
        print(
            f"{entry['route']:<24} js={entry['js_bytes'] / 1024:8.1f} KB "
            f"total={entry['total_bytes'] / 1024:8.1f} KB req={entry['requests']:3d} "
            f"load={entry['load_seconds']}s lazy={entry['lazy_assets']}"
        )
    print(f"Wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
