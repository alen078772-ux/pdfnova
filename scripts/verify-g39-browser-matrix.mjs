import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { chromium, webkit } = require("playwright-core");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const PORT = Number(process.env.KAGOJKIT_G39_PORT || 3132);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g39-matrix");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const BREAKPOINTS = [320, 375, 390, 430, 768, 1024, 1440];
const RESPONSIVE_ROUTES = [
  "/",
  "/merge-pdf",
  "/watermark-pdf",
  "/compress-pdf-kb",
  "/sign-pdf",
  "/pdf-form-creator",
  "/document-studio",
  "/ocr-pdf",
  "/webp-heic-converter",
];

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
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });

  const makePdf = async (lines) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    let y = 760;
    for (const line of lines) {
      page.drawText(line, { x: 50, y, size: 15, font, color: rgb(0, 0, 0) });
      y -= 26;
    }
    return Buffer.from(await doc.save());
  };

  const pdfA = path.join(FIXTURES_DIR, "sample-a.pdf");
  const pdfB = path.join(FIXTURES_DIR, "sample-b.pdf");
  const pngA = path.join(FIXTURES_DIR, "photo-a.png");
  const pngUnicode = path.join(FIXTURES_DIR, "ছবি-এক.png");
  const corruptJpg = path.join(FIXTURES_DIR, "corrupt.jpg");
  const corruptWebp = path.join(FIXTURES_DIR, "corrupt.webp");

  fs.writeFileSync(pdfA, await makePdf(["KagojKit G39 Fixture A", "Browser Compatibility Test"]));
  fs.writeFileSync(pdfB, await makePdf(["KagojKit G39 Fixture B", "Second document for merge"]));
  fs.writeFileSync(pngA, makeSolidPng(160, 120, 40, 120, 210));
  fs.writeFileSync(pngUnicode, makeSolidPng(160, 120, 210, 80, 60));
  fs.writeFileSync(corruptJpg, Buffer.from("not-a-real-jpeg"));
  fs.writeFileSync(corruptWebp, Buffer.from("not-a-real-webp"));

  return { pdfA, pdfB, pngA, pngUnicode, corruptJpg, corruptWebp };
}

async function waitForHttp(url, timeoutMs = 30000) {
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

function kindOfBuffer(buf) {
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") return "pdf";
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return "zip";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  return "other";
}

async function inspectDownload(dl) {
  const dlPath = await dl.path();
  const buf = fs.readFileSync(dlPath);
  const info = { filename: dl.suggestedFilename(), bytes: buf.length };
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    info.kind = "pdf";
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
    info.pages = doc.getPageCount();
    info.acroFields = doc.getForm().getFields().length;
  } else if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    info.kind = "zip";
    const zip = await JSZip.loadAsync(buf);
    info.entries = Object.keys(zip.files);
    info.entryKinds = {};
    for (const name of info.entries) {
      if (zip.files[name].dir) continue;
      const data = await zip.file(name).async("nodebuffer");
      info.entryKinds[name] = kindOfBuffer(data);
    }
  } else {
    info.kind = kindOfBuffer(buf);
  }
  return info;
}

async function installUrlSpy(page) {
  await page.addInitScript(() => {
    const store = { created: [], revoked: [] };
    window.__g39Urls = store;
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (obj) => {
      const u = origCreate(obj);
      store.created.push({ url: u, at: Date.now() });
      return u;
    };
    URL.revokeObjectURL = (u) => {
      store.revoked.push({ url: u, at: Date.now() });
      return origRevoke(u);
    };
  });
}

async function runWebkitCompat(fixtures) {
  const browser = await webkit.launch({ headless: true });
  const result = {
    engine: `Playwright WebKit ${browser.version()} (Windows simulation — NOT native macOS/iOS Safari)`,
    capabilities: {},
    assets: {},
    flows: {},
    externalRequests: [],
    nonGetRequests: [],
    consoleErrors: [],
    pageErrors: [],
  };

  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on("request", (req) => {
      const u = req.url();
      if (u.startsWith("blob:") || u.startsWith("data:")) return;
      try {
        if (new URL(u).origin !== BASE_URL) result.externalRequests.push(u);
        if (req.method() !== "GET" && req.method() !== "HEAD") result.nonGetRequests.push(`${req.method()} ${u}`);
      } catch {}
    });
    page.on("console", (m) => {
      if (m.type() === "error") result.consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => result.pageErrors.push(String(e)));

    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });

    // Capability probes
    result.capabilities = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 8;
      c.height = 8;
      const g = c.getContext("2d");
      g.fillStyle = "#0f766e";
      g.fillRect(0, 0, 8, 8);
      const webpBlob = await new Promise((r) => c.toBlob((b) => r({ type: b?.type || null, size: b?.size || 0 }), "image/webp", 0.8));
      const pngBlob = await new Promise((r) => c.toBlob((b) => r({ type: b?.type || null, size: b?.size || 0 }), "image/png"));
      let imageBitmapOk = false;
      try {
        if (typeof createImageBitmap === "function" && pngBlob.size > 0) {
          const b = await new Promise((r) => c.toBlob(r, "image/png"));
          const bmp = await createImageBitmap(b);
          imageBitmapOk = bmp.width === 8 && bmp.height === 8;
          bmp.close?.();
        }
      } catch {}
      return {
        wasmSupported: typeof WebAssembly === "object" && typeof WebAssembly.compile === "function",
        clipboardApi: Boolean(navigator.clipboard),
        fileApi: typeof File === "function" && typeof Blob === "function",
        dragDropSupported: "draggable" in document.createElement("div"),
        webpBlob,
        pngBlob,
        imageBitmapOk,
        workerSupported: typeof Worker === "function",
        serviceWorkerApi: "serviceWorker" in navigator,
        appleMeta: {
          viewport: document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "",
          appleTitle: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content") || "",
          appleTouchIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href") || "",
        },
      };
    });

    // Local assets check (PDF.js worker, Tesseract, PWA)
    result.assets = await page.evaluate(async () => {
      const urls = [
        "/pdf.worker.min.mjs",
        "/tesseract/worker.min.js",
        "/tesseract/lang-data/eng.traineddata.gz",
        "/tesseract/lang-data/ben.traineddata.gz",
        "/tesseract/lang-data/hin.traineddata.gz",
        "/sw.js",
        "/manifest.webmanifest",
      ];
      const out = {};
      for (const u of urls) {
        const res = await fetch(u);
        out[u] = { status: res.status, contentType: res.headers.get("content-type") || "" };
      }
      return out;
    });

    // 1. Merge PDF
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await page.getByRole("button", { name: /^Merge PDFs?$/i }).click();
    const mDlBtn = page.getByRole("button", { name: /Download/i }).first();
    await mDlBtn.waitFor({ state: "visible", timeout: 20000 });
    const [mDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), mDlBtn.click()]);
    const mInfo = await inspectDownload(mDl);
    result.flows.mergePdf = { ok: mInfo.kind === "pdf" && mInfo.pages === 2, output: mInfo };

    // 2. PDF to JPG (tests PDF.js worker + canvas rendering in WebKit)
    await page.goto(`${BASE_URL}/pdf-to-jpg`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await page.getByRole("button", { name: /^Convert/i }).first().click();
    const jDlBtn = page.getByRole("button", { name: /Download/i }).first();
    await jDlBtn.waitFor({ state: "visible", timeout: 25000 });
    const [jDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), jDlBtn.click()]);
    const jInfo = await inspectDownload(jDl);
    result.flows.pdfToJpg = { ok: jInfo.kind === "jpeg" || jInfo.kind === "zip", output: jInfo };

    // 3. Watermark PDF (tests exact button & preview rendering)
    await page.goto(`${BASE_URL}/watermark-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await sleep(400);
    await page.getByRole("button", { name: /^Add Watermark$/i }).click();
    const wDlBtn = page.getByRole("button", { name: /Download/i }).first();
    await wDlBtn.waitFor({ state: "visible", timeout: 20000 });
    const [wDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), wDlBtn.click()]);
    const wInfo = await inspectDownload(wDl);
    result.flows.watermarkPdf = { ok: wInfo.kind === "pdf" && wInfo.pages === 1, output: wInfo };

    // 4. Image converter Unicode ZIP
    await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pngUnicode, fixtures.pngA]);
    await page.getByRole("button", { name: /^Convert/i }).first().click();
    const zDlBtn = page.getByRole("button", { name: /Download/i }).first();
    await zDlBtn.waitFor({ state: "visible", timeout: 20000 });
    const [zDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), zDlBtn.click()]);
    const zInfo = await inspectDownload(zDl);
    result.flows.imageConverterZip = { ok: zInfo.kind === "zip" && zInfo.entries?.length === 2, output: zInfo };

    // 5. WebP / HEIC Converter (PNG -> WebP in WebKit)
    await page.goto(`${BASE_URL}/webp-heic-converter`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pngA);
    await page.getByRole("button", { name: /^Convert/i }).first().click();
    const hDlBtn = page.getByRole("button", { name: /Download/i }).first();
    await hDlBtn.waitFor({ state: "visible", timeout: 20000 });
    const [hDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), hDlBtn.click()]);
    const hInfo = await inspectDownload(hDl);
    result.flows.webpHeicConverter = {
      ok: ["webp", "jpeg", "png", "zip"].includes(hInfo.kind),
      output: hInfo,
    };

    // 5a. Resize Image to KB batch with partial failure + ZIP
    await page.goto(`${BASE_URL}/resize-image-kb`, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Batch/i }).click();
    await page.locator('input[type="file"]').first().setInputFiles([
      fixtures.pngA,
      fixtures.pngUnicode,
      fixtures.corruptJpg,
    ]);
    await page.getByRole("button", { name: /Start Batch/i }).click();
    const wkResizeZipBtn = page.getByRole("button", { name: /Download All as ZIP \(2\)/i });
    await wkResizeZipBtn.waitFor({ state: "visible", timeout: 30000 });
    const wkResizeFailed = await page
      .locator('[role="status"]')
      .filter({ hasText: /Failed: 1/ })
      .count();
    const [wkResizeDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      wkResizeZipBtn.click(),
    ]);
    const wkResizeInfo = await inspectDownload(wkResizeDl);
    const wkResizeEntries = Object.entries(wkResizeInfo.entryKinds || {})
      .filter(([name]) => name.toLowerCase().endsWith(".jpg"));
    result.flows.resizeImageKbBatch = {
      ok:
        wkResizeFailed === 1 &&
        wkResizeInfo.kind === "zip" &&
        wkResizeEntries.length === 2 &&
        wkResizeEntries.every(([, kind]) => kind === "jpeg"),
      output: wkResizeInfo,
    };

    // 5b. WebP / HEIC Converter batch with partial failure + ZIP
    await page.goto(`${BASE_URL}/webp-heic-converter`, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Batch/i }).click();
    await page.locator('input[type="file"]').first().setInputFiles([
      fixtures.pngA,
      fixtures.pngUnicode,
      fixtures.corruptWebp,
    ]);
    await page.getByRole("button", { name: /Start Batch/i }).click();
    const wkWebpZipBtn = page.getByRole("button", { name: /Download All as ZIP \(2\)/i });
    await wkWebpZipBtn.waitFor({ state: "visible", timeout: 30000 });
    const wkWebpFailed = await page
      .locator('[role="status"]')
      .filter({ hasText: /Failed: 1/ })
      .count();
    const [wkWebpDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      wkWebpZipBtn.click(),
    ]);
    const wkWebpInfo = await inspectDownload(wkWebpDl);
    const wkWebpEntries = Object.entries(wkWebpInfo.entryKinds || {})
      .filter(([name]) => name.toLowerCase().endsWith(".webp"));
    result.flows.webpHeicConverterBatch = {
      ok:
        wkWebpFailed === 1 &&
        wkWebpInfo.kind === "zip" &&
        wkWebpEntries.length === 2 &&
        wkWebpEntries.every(([, kind]) => kind === "webp"),
      output: wkWebpInfo,
    };

    // 6. Sign PDF 1-click auto-download
    await page.goto(`${BASE_URL}/sign-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await page.locator('img[alt="PDF page 1"]').first().waitFor({ state: "visible", timeout: 15000 });
    await page.getByRole("tab", { name: /^Type$/i }).click();
    await page.locator("#typed-sig-input").fill("WebKit User");
    await page.getByRole("button", { name: /Use Typed Signature/i }).click();
    await page.getByRole("button", { name: /Place Signature on Page 1/i }).click();
    await sleep(300);
    const [sDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      page.getByRole("button", { name: "Sign & Download PDF" }).click(),
    ]);
    const sInfo = await inspectDownload(sDl);
    result.flows.signPdf = { ok: sInfo.kind === "pdf" && sInfo.pages === 1, output: sInfo };

    // 7. Form Creator explicit 2-step manual download
    await page.goto(`${BASE_URL}/pdf-form-creator`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Create Form PDF" }).click();
    const fDlBtn = page.getByRole("button", { name: "Download Form PDF" });
    await fDlBtn.waitFor({ state: "visible", timeout: 15000 });
    const [fDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), fDlBtn.click()]);
    const fInfo = await inspectDownload(fDl);
    result.flows.pdfFormCreator = { ok: fInfo.kind === "pdf" && fInfo.acroFields >= 1, output: fInfo };

    await ctx.close();
  } finally {
    await browser.close();
  }
  return result;
}

async function runChromeResponsiveAndDownloadRegression(fixtures) {
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    headless: true,
  });

  const responsive = {};
  const downloadRegression = {};
  const externalRequests = [];
  const nonGetRequests = [];
  const pageErrors = [];

  try {
    // --- Download Regression ---
    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const dPage = await dCtx.newPage();
    dPage.on("request", (req) => {
      const u = req.url();
      if (u.startsWith("blob:") || u.startsWith("data:")) return;
      try {
        if (new URL(u).origin !== BASE_URL) externalRequests.push(u);
        if (req.method() !== "GET" && req.method() !== "HEAD") nonGetRequests.push(`${req.method()} ${u}`);
      } catch {}
    });
    dPage.on("pageerror", (e) => pageErrors.push(String(e)));

    // Duplicate click + delayed revocation + repeated download after cooldown + unmount cleanup
    await installUrlSpy(dPage);
    await dPage.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    const dls = [];
    dPage.on("download", (d) => dls.push(d));

    await dPage.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await dPage.getByRole("button", { name: /^Merge PDFs?$/i }).click();
    const dlBtn = dPage.getByRole("button", { name: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: 20000 });

    // Rapid double click
    const dl1Promise = dPage.waitForEvent("download", { timeout: 15000 });
    await dlBtn.evaluate((el) => {
      el.click();
      el.click();
    });
    const dl1 = await dl1Promise;
    await sleep(250);
    const afterRapidDouble = dls.length;
    const urlAfterClick = await dPage.evaluate(() => ({
      created: window.__g39Urls.created.length,
      revoked: window.__g39Urls.revoked.length,
    }));

    // Wait past 600ms cooldown and trigger repeated download
    await sleep(700);
    const dl2Promise = dPage.waitForEvent("download", { timeout: 15000 });
    await dlBtn.click();
    const dl2 = await dl2Promise;
    await sleep(200);
    const afterCooldownRepeat = dls.length;

    const dl1Info = await inspectDownload(dl1);
    const dl2Info = await inspectDownload(dl2);

    // Navigate away to trigger unmount cleanup (SPA nav keeps window.__g39Urls alive!)
    await dPage.locator('a[href="/"]').first().click();
    await dPage.waitForURL(`${BASE_URL}/`, { timeout: 10000 });
    await sleep(300);
    const urlAfterUnmount = await dPage.evaluate(() => ({
      created: window.__g39Urls.created.length,
      revoked: window.__g39Urls.revoked.length,
    }));

    downloadRegression.downloadButton = {
      ok:
        afterRapidDouble === 1 &&
        afterCooldownRepeat === 2 &&
        urlAfterClick.created >= 1 &&
        urlAfterClick.revoked === 0 &&
        urlAfterUnmount.created === urlAfterUnmount.revoked &&
        dl1Info.kind === "pdf" &&
        dl2Info.kind === "pdf",
      afterRapidDouble,
      afterCooldownRepeat,
      delayedRevocationVerified: urlAfterClick.created >= 1 && urlAfterClick.revoked === 0,
      unmountCleanupVerified: urlAfterUnmount.created === urlAfterUnmount.revoked,
      urlAfterClick,
      urlAfterUnmount,
      dl1Info,
      dl2Info,
    };

    // Batch ZIP download check on /rotate-pdf
    await dPage.goto(`${BASE_URL}/rotate-pdf`, { waitUntil: "networkidle" });
    await dPage.getByRole("tab", { name: /Batch/i }).click();
    await dPage.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await dPage.getByRole("button", { name: /Process|Start|Run/i }).first().click();
    const zipBtn = dPage.getByRole("button", { name: /Download.*ZIP|Download All/i }).first();
    await zipBtn.waitFor({ state: "visible", timeout: 20000 });
    const [zipDl] = await Promise.all([dPage.waitForEvent("download", { timeout: 15000 }), zipBtn.click()]);
    const zipInfo = await inspectDownload(zipDl);
    downloadRegression.batchZip = {
      ok: zipInfo.kind === "zip" && zipInfo.entries?.length >= 2,
      output: zipInfo,
    };

    const imageBatchFlows = {};
    await dPage.goto(`${BASE_URL}/resize-image-kb`, { waitUntil: "networkidle" });
    await dPage.getByRole("tab", { name: /Batch/i }).click();
    await dPage.locator('input[type="file"]').first().setInputFiles([
      fixtures.pngA,
      fixtures.pngUnicode,
      fixtures.corruptJpg,
    ]);
    await dPage.getByRole("button", { name: /Start Batch/i }).click();
    const resizeZipBtn = dPage.getByRole("button", { name: /Download All as ZIP \(2\)/i });
    await resizeZipBtn.waitFor({ state: "visible", timeout: 30000 });
    const resizeFailedStatus = await dPage
      .locator('[role="status"]')
      .filter({ hasText: /Failed: 1/ })
      .count();
    const resizeSaveBtn = dPage.getByRole("button", { name: /^Download .*\.jpg$/i }).first();
    await resizeSaveBtn.waitFor({ state: "visible", timeout: 15000 });
    const [resizeSingleDl] = await Promise.all([
      dPage.waitForEvent("download", { timeout: 15000 }),
      resizeSaveBtn.click(),
    ]);
    const resizeSingleInfo = await inspectDownload(resizeSingleDl);
    const [resizeZipDl] = await Promise.all([
      dPage.waitForEvent("download", { timeout: 20000 }),
      resizeZipBtn.click(),
    ]);
    const resizeZipInfo = await inspectDownload(resizeZipDl);
    const resizeImageEntries = Object.entries(resizeZipInfo.entryKinds || {})
      .filter(([name]) => name.toLowerCase().endsWith(".jpg"));
    imageBatchFlows.resizeImageKb = {
      ok:
        resizeFailedStatus === 1 &&
        resizeSingleInfo.kind === "jpeg" &&
        resizeZipInfo.kind === "zip" &&
        resizeImageEntries.length === 2 &&
        resizeImageEntries.every(([, kind]) => kind === "jpeg") &&
        (resizeZipInfo.entries || []).includes("batch-manifest.json") &&
        (resizeZipInfo.entries || []).includes("batch-manifest.txt"),
      partialFailureVisible: resizeFailedStatus === 1,
      singleDownload: resizeSingleInfo,
      zip: resizeZipInfo,
    };

    await dPage.goto(`${BASE_URL}/webp-heic-converter`, { waitUntil: "networkidle" });
    await dPage.getByRole("tab", { name: /Batch/i }).click();
    await dPage.locator('input[type="file"]').first().setInputFiles([
      fixtures.pngA,
      fixtures.pngUnicode,
      fixtures.corruptWebp,
    ]);
    await dPage.getByRole("button", { name: /Start Batch/i }).click();
    const webpZipBtn = dPage.getByRole("button", { name: /Download All as ZIP \(2\)/i });
    await webpZipBtn.waitFor({ state: "visible", timeout: 30000 });
    const webpFailedStatus = await dPage
      .locator('[role="status"]')
      .filter({ hasText: /Failed: 1/ })
      .count();
    const webpSaveBtn = dPage.getByRole("button", { name: /^Download .*\.webp$/i }).first();
    await webpSaveBtn.waitFor({ state: "visible", timeout: 15000 });
    const [webpSingleDl] = await Promise.all([
      dPage.waitForEvent("download", { timeout: 15000 }),
      webpSaveBtn.click(),
    ]);
    const webpSingleInfo = await inspectDownload(webpSingleDl);
    const [webpZipDl] = await Promise.all([
      dPage.waitForEvent("download", { timeout: 20000 }),
      webpZipBtn.click(),
    ]);
    const webpZipInfo = await inspectDownload(webpZipDl);
    const webpImageEntries = Object.entries(webpZipInfo.entryKinds || {})
      .filter(([name]) => name.toLowerCase().endsWith(".webp"));
    imageBatchFlows.webpHeicConverter = {
      ok:
        webpFailedStatus === 1 &&
        webpSingleInfo.kind === "webp" &&
        webpZipInfo.kind === "zip" &&
        webpImageEntries.length === 2 &&
        webpImageEntries.every(([, kind]) => kind === "webp") &&
        (webpZipInfo.entries || []).includes("batch-manifest.json") &&
        (webpZipInfo.entries || []).includes("batch-manifest.txt"),
      partialFailureVisible: webpFailedStatus === 1,
      singleDownload: webpSingleInfo,
      zip: webpZipInfo,
    };

    downloadRegression.imageBatchFlows = imageBatchFlows;

    await dCtx.close();

    // --- Responsive Matrix (7 breakpoints x 9 routes) ---
    for (const width of BREAKPOINTS) {
      const height = width < 768 ? 844 : width < 1024 ? 1024 : 900;
      const rCtx = await browser.newContext({
        viewport: { width, height },
        isMobile: width < 768,
        hasTouch: width < 768,
      });
      const rPage = await rCtx.newPage();
      responsive[width] = {};

      for (const route of RESPONSIVE_ROUTES) {
        await rPage.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
        await sleep(150);
        const metrics = await rPage.evaluate(() => {
          const scrollW = document.documentElement.scrollWidth;
          const innerW = window.innerWidth;
          const overflow = scrollW > innerW + 1;
          const h1Visible = Boolean(document.querySelector("h1"));
          const navVisible = Boolean(document.querySelector("header"));
          const fileInputCount = document.querySelectorAll('input[type="file"]').length;
          const firstLabel = document.querySelector('label[for]');
          const uploadLabelVisible = firstLabel
            ? firstLabel.getBoundingClientRect().width > 0 && firstLabel.getBoundingClientRect().height > 0
            : false;
          const docOverflowEls = [];
          if (overflow) {
            for (const el of document.querySelectorAll("*")) {
              const r = el.getBoundingClientRect();
              if (r.right > innerW + 2 && r.width > 0) {
                docOverflowEls.push(`${el.tagName}.${String(el.className).slice(0, 40)} right=${Math.round(r.right)}`);
                if (docOverflowEls.length >= 3) break;
              }
            }
          }
          return { scrollW, innerW, overflow, h1Visible, navVisible, fileInputCount, uploadLabelVisible, docOverflowEls };
        });
        responsive[width][route] = metrics;
      }
      await rCtx.close();
    }
  } finally {
    await browser.close();
  }

  return { responsive, downloadRegression, externalRequests, nonGetRequests, pageErrors };
}

async function runEdgeQuick(fixtures) {
  if (!fs.existsSync(EDGE_PATH)) return { available: false };
  const browser = await chromium.launch({ executablePath: EDGE_PATH, headless: true });
  const version = `Edge ${browser.version()}`;
  const out = { available: true, version, flows: {}, pageErrors: [] };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => out.pageErrors.push(String(e)));

    await page.goto(`${BASE_URL}/watermark-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await page.getByRole("button", { name: /^Add Watermark$/i }).click();
    const dlBtn = page.getByRole("button", { name: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: 20000 });
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), dlBtn.click()]);
    const info = await inspectDownload(dl);
    out.flows.watermarkPdf = { ok: info.kind === "pdf" && info.pages === 1, output: info };

    await page.goto(`${BASE_URL}/sign-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await page.locator('img[alt="PDF page 1"]').first().waitFor({ state: "visible", timeout: 15000 });
    await page.getByRole("tab", { name: /^Type$/i }).click();
    await page.locator("#typed-sig-input").fill("Edge Tester");
    await page.getByRole("button", { name: /Use Typed Signature/i }).click();
    await page.getByRole("button", { name: /Place Signature on Page 1/i }).click();
    await sleep(300);
    const [sDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      page.getByRole("button", { name: "Sign & Download PDF" }).click(),
    ]);
    const sInfo = await inspectDownload(sDl);
    out.flows.signPdf = { ok: sInfo.kind === "pdf" && sInfo.pages === 1, output: sInfo };

    await page.goto(`${BASE_URL}/pdf-form-creator`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Create Form PDF" }).click();
    const fDlBtn = page.getByRole("button", { name: "Download Form PDF" });
    await fDlBtn.waitFor({ state: "visible", timeout: 15000 });
    const [fDl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), fDlBtn.click()]);
    const fInfo = await inspectDownload(fDl);
    out.flows.pdfFormCreator = { ok: fInfo.kind === "pdf" && fInfo.acroFields >= 1, output: fInfo };

    await ctx.close();
  } finally {
    await browser.close();
  }
  return out;
}

async function main() {
  const fixtures = await buildFixtures();
  const server = spawn(
    process.execPath,
    [path.resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORT)],
    { stdio: "ignore" }
  );

  try {
    await waitForHttp(BASE_URL);
    const webkit = await runWebkitCompat(fixtures);
    const chrome = await runChromeResponsiveAndDownloadRegression(fixtures);
    const edge = await runEdgeQuick(fixtures);

    const overflowFailures = [];
    for (const [bp, routes] of Object.entries(chrome.responsive)) {
      for (const [route, m] of Object.entries(routes)) {
        if (m.overflow) overflowFailures.push({ bp: Number(bp), route, scrollW: m.scrollW, innerW: m.innerW, els: m.docOverflowEls });
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      webkit,
      edge,
      downloadRegression: chrome.downloadRegression,
      imageBatchFlows: chrome.downloadRegression.imageBatchFlows,
      chromePrivacy: {
        externalRequests: chrome.externalRequests.length,
        nonGetRequests: chrome.nonGetRequests.length,
        pageErrors: chrome.pageErrors,
      },
      responsive: {
        breakpoints: BREAKPOINTS,
        routes: RESPONSIVE_ROUTES,
        totalChecks: BREAKPOINTS.length * RESPONSIVE_ROUTES.length,
        overflowFailures,
        matrix: chrome.responsive,
      },
    };
    fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify({
      resultsPath: RESULTS_PATH,
      webkitFlows: Object.fromEntries(Object.entries(webkit.flows).map(([k, v]) => [k, v.ok])),
      webkitErrors: { ext: webkit.externalRequests.length, nonGet: webkit.nonGetRequests.length, console: webkit.consoleErrors.length, page: webkit.pageErrors.length },
      edgeFlows: edge.available ? Object.fromEntries(Object.entries(edge.flows).map(([k, v]) => [k, v.ok])) : false,
      downloadRegression: chrome.downloadRegression,
      imageBatchFlows: Object.fromEntries(
        Object.entries(chrome.downloadRegression.imageBatchFlows || {}).map(([k, v]) => [k, v.ok])
      ),
      overflowFailures,
      totalResponsiveChecks: report.responsive.totalChecks,
    }, null, 2));
  } finally {
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

