import { chromium, firefox, webkit } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb } from "pdf-lib";

const BASE = process.env.KAGOJKIT_TEST_URL || "http://localhost:3108";
const BROWSER = process.argv[2] || "webkit";

const browserTypes = { chromium, firefox, webkit };
const browserType = browserTypes[BROWSER];

async function makeFixturePdf() {
  const doc = await PDFDocument.create();
  doc.setTitle("KagojKit Repro Fixture");
  const p1 = doc.addPage([595, 842]);
  p1.drawText("CONFIDENTIAL-SECRET-424242", { x: 60, y: 700, size: 22, color: rgb(0, 0, 0) });
  return Buffer.from(await doc.save());
}

async function main() {
  const browser = await browserType.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  // diagnostic logs (unused in this probe)

  await page.goto(`${BASE}/redact-pdf`, { wait_until: "networkidle" });
  await page.waitForSelector("input[type=file]");
  await page.waitForTimeout(2000);

  const pdfPath = path.resolve("repro-secret.pdf");
  fs.writeFileSync(pdfPath, await makeFixturePdf());
  await page.setInputFiles("input[type=file]", pdfPath);
  await page.waitForTimeout(15000);

  const img = page.locator("img[alt*='PDF page' i]").first();
  await img.waitFor({ state: "visible", timeout: 60000 });
  await img.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);

  // Attach event recording on stage
  await page.evaluate(() => {
    window.__events = [];
    const stage = document.querySelector("div.relative.inline-block");
    if (!stage) return;
    const types = [
      "pointerdown", "pointermove", "pointerup", "pointercancel",
      "lostpointercapture", "gotpointercapture",
      "mousedown", "mousemove", "mouseup",
      "touchstart", "touchmove", "touchend",
    ];
    for (const t of types) {
      stage.addEventListener(t, (e) => {
        window.__events.push({
          type: e.type,
          target: e.target?.tagName?.toLowerCase() + (e.target?.getAttribute?.("aria-label") ? ":" + e.target.getAttribute("aria-label") : ""),
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          button: e.button,
          clientX: Math.round(e.clientX),
          clientY: Math.round(e.clientY),
          defaultPrevented: e.defaultPrevented,
        });
      }, { passive: true });
    }
  });

  const box = await img.boundingBox();
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(1000);

  const events = await page.evaluate(() => window.__events);
  console.log(JSON.stringify({
    browser: BROWSER,
    eventCount: events.length,
    types: [...new Set(events.map(e => e.type))],
    pointerTypes: [...new Set(events.map(e => e.pointerType))],
    sample: events.slice(0, 10),
  }, null, 2));

  await browser.close();
}

main().catch((e) => { console.error("ERROR", e); process.exit(1); });
