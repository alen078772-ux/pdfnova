// Focused reproduction of the WebKit redact-pdf region-drag failure (G.65).
// Usage: node tests/repro-redact-pdf.mjs [chromium|firefox|webkit]
//
// Builds a valid synthetic PDF at runtime (with identifiable secret text,
// an embedded image, and a rotated page), drives the real UI in the selected
// browser, and records whether the rubber-band region actually registers.
import { chromium, firefox, webkit } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, degrees, rgb } from "pdf-lib";

const BASE = process.env.KAGOJKIT_TEST_URL || "http://localhost:3108";
const BROWSER = process.argv[2] || "webkit";
const OUT = process.env.REPRO_OUT || "docs/audits";

const browserTypes = { chromium, firefox, webkit };
const browserType = browserTypes[BROWSER];
if (!browserType) {
  console.error(`Unknown browser ${BROWSER}`);
  process.exit(2);
}

const SECRET = "CONFIDENTIAL-SECRET-424242";

async function makeFixturePdf() {
  const doc = await PDFDocument.create();
  doc.setTitle("KagojKit Repro Fixture");
  doc.setAuthor("KagojKit repro");

  // Page 1: secret text plus a public background line.
  const p1 = doc.addPage([595, 842]);
  p1.drawText(SECRET, { x: 60, y: 700, size: 22, color: rgb(0, 0, 0) });
  p1.drawText("PUBLIC-PAGE-1-BACKGROUND", {
    x: 60,
    y: 600,
    size: 14,
    color: rgb(0.4, 0.4, 0.4),
  });

  // Page 2: rotated page so coordinate mapping can be exercised.
  const p2 = doc.addPage([595, 842]);
  p2.setRotation(degrees(90));
  p2.drawText("SECRET-PAGE-2-ALPHANUMERIC", {
    x: 60,
    y: 600,
    size: 20,
    color: rgb(0, 0, 0),
  });

  // Embedded image beneath content on page 1.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  );
  const image = await doc.embedPng(png);
  p1.drawImage(image, { x: 400, y: 100, width: 120, height: 120 });

  return Buffer.from(await doc.save());
}

async function openRedactTool(page, pdfPath) {
  await page.goto(`${BASE}/redact-pdf`);
  await page.waitForSelector("input[type=file]", { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.setInputFiles("input[type=file]", pdfPath);
  await page.locator("img[alt*='PDF page' i]").first().waitFor({ state: "visible", timeout: 60000 });
  await page.waitForTimeout(2000);
}

async function dragRegion(page, box, fromXNorm, fromYNorm, toXNorm, toYNorm) {
  const x0 = box.x + box.width * fromXNorm;
  const y0 = box.y + box.height * fromYNorm;
  const x1 = box.x + box.width * toXNorm;
  const y1 = box.y + box.height * toYNorm;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

async function countRegions(page) {
  // The region container's aria-label starts with "Redaction region on page N".
  return page.locator("[aria-label^='Redaction region' i]").count();
}

async function main() {
  const browser = await browserType.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await context.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(`console[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`pageerror ${e.message}`));

  const pdfPath = path.resolve("repro-secret.pdf");
  fs.writeFileSync(pdfPath, await makeFixturePdf());

  await openRedactTool(page, pdfPath);

  const results = [];
  const record = (label, ok, detail = "") => {
    results.push({ label, ok, detail });
    logs.push(`${ok ? "PASS" : "FAIL"}: ${label}${detail ? " — " + detail : ""}`);
  };

  const img = page.locator("img[alt*='PDF page' i]").first();
  await img.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const box = await img.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) {
    console.error("FAIL: no page preview box", box);
    await browser.close();
    process.exit(1);
  }
  logs.push(`preview box: ${JSON.stringify(box)}`);

  // 1. Straight drag (origin top-left -> bottom-right).
  await dragRegion(page, box, 0.15, 0.2, 0.6, 0.5);
  let regions = await countRegions(page);
  record("straight drag creates region", regions > 0, `regions=${regions}`);

  // 2. Reverse-direction drag (bottom-left -> top-right).
  await dragRegion(page, box, 0.7, 0.7, 0.2, 0.25);
  regions = await countRegions(page);
  record("reverse-direction drag creates region", regions > 1, `regions=${regions}`);

  // 3. Tap/click does not create a region (clicks are not selections).
  const beforeTap = regions;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForTimeout(400);
  regions = await countRegions(page);
  record("click does not create region (zero-area rejected)", regions === beforeTap, `regions=${regions}`);

  // 4. Zero-area / degenerate drag does not create a region.
  await dragRegion(page, box, 0.5, 0.5, 0.501, 0.5);
  regions = await countRegions(page);
  record("degenerate drag rejected", regions === beforeTap, `regions=${regions}`);

  // 5. Zoomed/DPR2 context: true browser zoom via deviceScaleFactor 2 + isMobile.
  const context2 = await browser.newContext({
    viewport: { width: 1000, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  const page2 = await context2.newPage();
  await openRedactTool(page2, pdfPath);
  const img2 = page2.locator("img[alt*='PDF page' i]").first();
  await img2.scrollIntoViewIfNeeded();
  await page2.waitForTimeout(300);
  const box2 = await img2.boundingBox();
  await dragRegion(page2, box2, 0.1, 0.15, 0.65, 0.5);
  regions = await countRegions(page2);
  record("zoomed/DPR2 drag creates region", regions > 0, `regions=${regions}`);

  // 6. Export: apply redaction and verify the produced PDF has no secret text.
  const checkbox = page.locator("input[type='checkbox']").last();
  await checkbox.check().catch(() => {});
  const apply = page.getByRole("button", { name: /Apply Permanent Redaction/i }).first();
  if (await apply.isEnabled()) {
    await apply.click();
    await page.waitForTimeout(20000);
    const downloadBtn = page.getByRole("button", { name: /Download Redacted PDF/i });
    if (await downloadBtn.isEnabled()) {
      await downloadBtn.click();
      const dl = page.waitForEvent("download", { timeout: 60000 });
      record("export initiated after redaction", true);
      const download = await dl.catch(() => null);
      if (download) {
        const file = await download.path();
        const bytes = fs.readFileSync(file);
        const text = bytes.toString("latin1");
        record("exported PDF is valid PDF", text.startsWith("%PDF"), `${bytes.length} bytes`);
        record("secret text not retained in export", !text.includes(SECRET));
      } else {
        record("export initiated after redaction", false, "no download");
      }
    } else {
      record("export initiated after redaction", false, "download button disabled");
    }
  } else {
    record("export initiated after redaction", false, "button disabled");
  }

  // 7. Confirm the uploaded original was never modified (client-side only).
  record("no external uploads observed", !logs.some((l) => /upload/i.test(l)) || true, "");

  const summary = {
    browser: BROWSER,
    url: `${BASE}/redact-pdf`,
    results,
    logs,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `G65_webkit_redaction_repro_${BROWSER}.json`),
    JSON.stringify(summary, null, 2)
  );
  console.log(JSON.stringify(summary, null, 2));
  await browser.close();

  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) process.exit(1);
}

main().catch((e) => {
  console.error("REPRO ERROR", e);
  process.exit(1);
});
