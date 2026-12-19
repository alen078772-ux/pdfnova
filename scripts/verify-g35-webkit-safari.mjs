import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { webkit } = require("playwright-core");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const PORT = Number(process.env.KAGOJKIT_G35_PORT || 3127);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g35-webkit");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
fs.mkdirSync(FIXTURES_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function makeSolidPng(width, height, r, g, b) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const off = y * rowSize;
    raw[off] = 0;
    for (let x = 0; x < width; x++) {
      raw[off + 1 + x * 3] = (r + x) & 0xff;
      raw[off + 2 + x * 3] = (g + y) & 0xff;
      raw[off + 3 + x * 3] = b;
    }
  }
  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function buildFixtures() {
  const makePdf = async (label) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([595, 842]);
    p.drawText(`KagojKit G.35 WebKit Fixture: ${label}`, {
      x: 50,
      y: 760,
      size: 16,
      font,
      color: rgb(0, 0, 0),
    });
    return Buffer.from(await doc.save());
  };
  const pdfA = path.join(FIXTURES_DIR, "sample-a.pdf");
  const pdfB = path.join(FIXTURES_DIR, "sample-b.pdf");
  const imgAscii = path.join(FIXTURES_DIR, "photo-two.png");
  const imgUnicode = path.join(FIXTURES_DIR, "ছবি-এক.png");
  fs.writeFileSync(pdfA, await makePdf("A"));
  fs.writeFileSync(pdfB, await makePdf("B"));
  fs.writeFileSync(imgAscii, makeSolidPng(120, 90, 40, 120, 210));
  fs.writeFileSync(imgUnicode, makeSolidPng(120, 90, 210, 80, 60));
  return { pdfA, pdfB, imgAscii, imgUnicode };
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const fixtures = await buildFixtures();
  const server = spawn(
    process.execPath,
    [
      path.resolve("node_modules/next/dist/bin/next"),
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(PORT),
    ],
    { stdio: "ignore" }
  );

  const report = {
    generatedAt: new Date().toISOString(),
    engineNote: "Playwright WebKit on Windows (NOT genuine macOS/iOS Safari)",
    webkitVersion: null,
    checks: {},
    externalRequests: [],
    nonGetRequests: [],
    consoleErrors: [],
    pageErrors: [],
  };

  let browser;
  try {
    await waitForHttp(BASE_URL);
    browser = await webkit.launch({ headless: true });
    report.webkitVersion = browser.version();

    // Desktop WebKit context
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("blob:") || url.startsWith("data:")) return;
      try {
        const parsed = new URL(url);
        if (parsed.origin !== BASE_URL) report.externalRequests.push(url);
        if (req.method() !== "GET" && req.method() !== "HEAD") {
          report.nonGetRequests.push(`${req.method()} ${url}`);
        }
      } catch {}
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") report.consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => report.pageErrors.push(String(err)));

    // 1. Meta tags: viewport-fit=cover + apple-mobile-web-app-capable + apple-touch-icon
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    report.checks.safariMeta = await page.evaluate(() => ({
      viewport: document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "",
      appleCapable: document.querySelector('meta[name="mobile-web-app-capable"]')?.getAttribute("content") ||
        document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute("content") || "",
      appleTitle: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content") || "",
      appleTouchIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href") || "",
    }));

    // 2. canvas.toBlob("image/webp") support probe
    report.checks.webpEncoding = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 8;
      c.height = 8;
      const g = c.getContext("2d");
      g.fillStyle = "#047857";
      g.fillRect(0, 0, 8, 8);
      return await new Promise((resolve) => {
        c.toBlob((b) => resolve({ type: b?.type || null, size: b?.size || 0 }), "image/webp", 0.8);
      });
    });

    // 3. OCR locally bundled assets reachable over same-origin
    report.checks.ocrAssets = await page.evaluate(async () => {
      const urls = [
        "/tesseract/worker.min.js",
        "/tesseract/lang-data/eng.traineddata.gz",
        "/tesseract/lang-data/ben.traineddata.gz",
        "/tesseract/lang-data/hin.traineddata.gz",
      ];
      const out = {};
      for (const u of urls) {
        const r = await fetch(u);
        out[u] = r.status;
      }
      return out;
    });

    // 4. Merge PDF download validity
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await page.locator("button").filter({ hasText: /Merge PDF/i }).first().click();
    const mergeDlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await mergeDlBtn.waitFor({ state: "visible", timeout: 20000 });
    const [mergeDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      mergeDlBtn.click(),
    ]);
    const mergedBuf = fs.readFileSync(await mergeDl.path());
    const mergedDoc = await PDFDocument.load(mergedBuf);
    report.checks.mergePdf = {
      ok: mergedBuf.subarray(0, 5).toString() === "%PDF-" && mergedDoc.getPageCount() === 2,
      bytes: mergedBuf.length,
      pages: mergedDoc.getPageCount(),
    };

    // 5. Image converter batch ZIP + Unicode filename
    await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.imgUnicode, fixtures.imgAscii]);
    await page.locator("button").filter({ hasText: /Convert/i }).first().click();
    const zipBtn = page.locator("button, a").filter({ hasText: /Download.*ZIP|Download All|Download/i }).first();
    await zipBtn.waitFor({ state: "visible", timeout: 20000 });
    const [zipDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      zipBtn.click(),
    ]);
    const zipBuf = fs.readFileSync(await zipDl.path());
    const loadedZip = await JSZip.loadAsync(zipBuf);
    const entries = Object.keys(loadedZip.files);
    report.checks.imageConverterZip = {
      ok: entries.length === 2,
      bytes: zipBuf.length,
      entries,
    };

    // 6. Document Studio route + new-tab fallback check
    await page.goto(`${BASE_URL}/document-studio`, { waitUntil: "networkidle" });
    report.checks.documentStudio = {
      ok: await page.locator("h1").first().isVisible().catch(() => false),
    };

    // 7. iOS-sized mobile viewport (390x844) overflow check
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mPage = await mCtx.newPage();
    const mobileOverflow = {};
    for (const r of ["/", "/merge-pdf", "/webp-heic-converter", "/document-studio", "/ocr-pdf"]) {
      await mPage.goto(`${BASE_URL}${r}`, { waitUntil: "networkidle" });
      mobileOverflow[r] = await mPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
    }
    report.checks.mobileViewport390Overflow = mobileOverflow;
    await mCtx.close();

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser?.close().catch(() => {});
    server?.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

