import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { chromium } = require("playwright-core");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const PORT = Number(process.env.KAGOJKIT_G34_PORT || 3126);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g34-gaps");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

const TOOL_ROUTES = [
  "/compare-pdf",
  "/compress-pdf-kb",
  "/crop-pdf",
  "/delete-pdf-pages",
  "/edit-pdf",
  "/exam-photo-maker",
  "/excel-to-pdf",
  "/extract-pdf-pages",
  "/fill-pdf-forms",
  "/flatten-pdf",
  "/html-to-pdf",
  "/id-card-combiner",
  "/image-converter",
  "/jpg-to-pdf",
  "/merge-pdf",
  "/ocr-pdf",
  "/organize-pdf",
  "/page-numbers",
  "/passport-photo-sheet",
  "/pdf-form-creator",
  "/pdf-metadata-editor",
  "/pdf-to-excel",
  "/pdf-to-jpg",
  "/pdf-to-pdfa",
  "/pdf-to-powerpoint",
  "/pdf-to-word",
  "/photo-signature-maker",
  "/powerpoint-to-pdf",
  "/protect-pdf",
  "/redact-pdf",
  "/repair-pdf",
  "/resize-image-kb",
  "/rotate-pdf",
  "/sign-pdf",
  "/split-pdf",
  "/unlock-pdf",
  "/watermark-pdf",
  "/webp-heic-converter",
  "/word-to-pdf",
  "/document-studio",
];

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
  const makePdf = async (pagesText) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const text of pagesText) {
      const p = doc.addPage([595, 842]);
      p.drawText(text, { x: 50, y: 760, size: 18, font, color: rgb(0, 0, 0) });
      p.drawText("KagojKit Phase G.34 verification fixture", {
        x: 50,
        y: 720,
        size: 12,
        font,
      });
    }
    return Buffer.from(await doc.save());
  };

  const pdfA = path.join(FIXTURES_DIR, "sample-a.pdf");
  const pdfB = path.join(FIXTURES_DIR, "sample-b.pdf");
  const pdf2 = path.join(FIXTURES_DIR, "two-page.pdf");
  const imgAscii = path.join(FIXTURES_DIR, "photo-two.png");
  const imgUnicode = path.join(FIXTURES_DIR, "ছবি-এক.png");

  fs.writeFileSync(pdfA, await makePdf(["Sample A Page 1"]));
  fs.writeFileSync(pdfB, await makePdf(["Sample B Page 1"]));
  fs.writeFileSync(pdf2, await makePdf(["Split Page 1", "Split Page 2"]));
  fs.writeFileSync(imgAscii, makeSolidPng(120, 90, 40, 120, 210));
  fs.writeFileSync(imgUnicode, makeSolidPng(120, 90, 210, 80, 60));

  return { pdfA, pdfB, pdf2, imgAscii, imgUnicode };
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

async function readDownloadBuffer(download) {
  const p = await download.path();
  return fs.readFileSync(p);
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
    baseUrl: BASE_URL,
    browser: null,
    offline: {},
    objectUrlLifecycle: {},
    routes: { total: TOOL_ROUTES.length, passed: 0, failed: 0, details: {} },
    workflows: {},
    externalRequests: [],
    nonGetRequests: [],
  };

  let browser;
  try {
    await waitForHttp(BASE_URL);
    const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    browser = await chromium.launch({
      executablePath: fs.existsSync(chromePath) ? chromePath : undefined,
      headless: true,
    });
    report.browser = `Chrome ${browser.version()}`;

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
      serviceWorkers: "allow",
    });

    // Instrument URL.createObjectURL / URL.revokeObjectURL before any page script runs
    await context.addInitScript(() => {
      const created = [];
      const revoked = [];
      const origCreate = URL.createObjectURL.bind(URL);
      const origRevoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (obj) => {
        const u = origCreate(obj);
        created.push({ url: u, size: obj?.size ?? null, type: obj?.type ?? null, ts: Date.now() });
        return u;
      };
      URL.revokeObjectURL = (u) => {
        revoked.push({ url: u, ts: Date.now() });
        return origRevoke(u);
      };
      window.__urlTracker = {
        getStats: () => {
          const revokedSet = new Set(revoked.map((r) => r.url));
          const active = created.filter((c) => !revokedSet.has(c.url));
          return {
            created: created.length,
            revoked: revoked.length,
            active: active.length,
            createdUrls: created,
            revokedUrls: revoked,
          };
        },
        reset: () => {
          created.length = 0;
          revoked.length = 0;
        },
      };
    });

    const page = await context.newPage();
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("blob:") || url.startsWith("data:")) return;
      try {
        const parsed = new URL(url);
        if (parsed.origin !== BASE_URL) {
          report.externalRequests.push({ method: req.method(), url });
        }
        if (req.method() !== "GET" && req.method() !== "HEAD") {
          report.nonGetRequests.push({ method: req.method(), url });
        }
      } catch {}
    });

    // ---------------------------------------------------------
    // 1. OFFLINE VERIFICATION (install online -> disconnect -> verify -> restore)
    // ---------------------------------------------------------
    console.log("[1/3] Running offline verification...");
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return null;
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
    });
    // Reload so SW controls the client and prime OCR assets into SW cache
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    const swControlled = await page.evaluate(() => Boolean(navigator.serviceWorker?.controller));
    const ocrAssets = [
      "/tesseract/worker.min.js",
      "/tesseract/lang-data/eng.traineddata.gz",
      "/tesseract/lang-data/ben.traineddata.gz",
      "/tesseract/lang-data/hin.traineddata.gz",
    ];
    const primed = await page.evaluate(async (urls) => {
      const out = {};
      for (const u of urls) {
        try {
          const r = await fetch(u);
          await r.arrayBuffer();
          out[u] = r.status;
        } catch (e) {
          out[u] = String(e);
        }
      }
      return out;
    }, ocrAssets);

    // Disconnect network
    await context.setOffline(true);
    let offlineHomeOk = false;
    let offlineHomeHeading = "";
    try {
      await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 10000 });
      offlineHomeHeading = (await page.locator("h1").first().textContent())?.trim() || "";
      offlineHomeOk = offlineHomeHeading.length > 0;
    } catch (e) {
      offlineHomeHeading = `ERROR: ${e.message}`;
    }

    const offlineOcrStatus = await page.evaluate(async (urls) => {
      const out = {};
      for (const u of urls) {
        try {
          const r = await fetch(u);
          const buf = await r.arrayBuffer();
          out[u] = { status: r.status, bytes: buf.byteLength };
        } catch (e) {
          out[u] = { error: String(e) };
        }
      }
      return out;
    }, ocrAssets);

    // Navigate to an uncached route offline -> expect /offline fallback shell
    let offlineFallbackText = "";
    let offlineFallbackOk = false;
    try {
      await page.goto(`${BASE_URL}/terms`, { waitUntil: "domcontentloaded", timeout: 10000 });
      offlineFallbackText = (await page.locator("h1").first().textContent())?.trim() || "";
      offlineFallbackOk = /offline/i.test(offlineFallbackText);
    } catch (e) {
      offlineFallbackText = `ERROR: ${e.message}`;
    }

    // Restore network
    await context.setOffline(false);
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 10000 });
    const restoredOk = await page.locator("h1").first().isVisible();

    report.offline = {
      swControlled,
      primedOcrAssets: primed,
      offlineHomeOk,
      offlineHomeHeading,
      offlineOcrAssets: offlineOcrStatus,
      offlineFallbackOk,
      offlineFallbackText,
      networkRestoredOk: restoredOk,
    };

    // ---------------------------------------------------------
    // 2. OBJECT URL LIFECYCLE (create / download / cancel / clear / repeat / unmount)
    // ---------------------------------------------------------
    console.log("[2/3] Running object URL lifecycle verification...");
    await page.goto(`${BASE_URL}/resize-image-kb`, { waitUntil: "networkidle" });
    await page.evaluate(() => window.__urlTracker.reset());

    await page.locator('input[type="file"]').first().setInputFiles(fixtures.imgAscii);
    await page.locator("button").filter({ hasText: /Resize|Compress|Process/i }).first().click();
    const dlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: 15000 });
    const afterProcessStats = await page.evaluate(() => window.__urlTracker.getStats());

    const [imgDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      dlBtn.click(),
    ]);
    const imgBytes = await readDownloadBuffer(imgDownload);
    const afterDownloadStats = await page.evaluate(() => window.__urlTracker.getStats());

    // Click Clear/Reset if available
    const clearBtn = page.locator("button").filter({ hasText: /Clear|Reset|Remove/i }).first();
    let clearClicked = false;
    if (await clearBtn.isVisible().catch(() => false)) {
      await clearBtn.click();
      clearClicked = true;
      await sleep(300);
    }
    const afterClearStats = await page.evaluate(() => window.__urlTracker.getStats());

    // Repeat upload/process/download to verify no premature revocation or runaway leak
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.imgUnicode);
    await page.locator("button").filter({ hasText: /Resize|Compress|Process/i }).first().click();
    await dlBtn.waitFor({ state: "visible", timeout: 15000 });
    const [imgDownload2] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      dlBtn.click(),
    ]);
    const imgBytes2 = await readDownloadBuffer(imgDownload2);
    const afterRepeatStats = await page.evaluate(() => window.__urlTracker.getStats());

    // Wait briefly then navigate away to trigger unmount cleanup
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await sleep(300);
    // Note: hard navigation creates a new document context, so also verify SPA client-side unmount!
    const spaContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    await spaContext.addInitScript(() => {
      const created = [];
      const revoked = [];
      const origCreate = URL.createObjectURL.bind(URL);
      const origRevoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (obj) => {
        const u = origCreate(obj);
        created.push(u);
        return u;
      };
      URL.revokeObjectURL = (u) => {
        revoked.push(u);
        return origRevoke(u);
      };
      window.__spaUrlTracker = {
        stats: () => {
          const rSet = new Set(revoked);
          return {
            created: created.length,
            revoked: revoked.length,
            active: created.filter((u) => !rSet.has(u)).length,
          };
        },
      };
    });
    const spaPage = await spaContext.newPage();
    await spaPage.goto(`${BASE_URL}/resize-image-kb`, { waitUntil: "networkidle" });
    await spaPage.locator('input[type="file"]').first().setInputFiles(fixtures.imgAscii);
    await spaPage.locator("button").filter({ hasText: /Resize|Compress|Process/i }).first().click();
    const spaDl = spaPage.locator("button, a").filter({ hasText: /Download/i }).first();
    await spaDl.waitFor({ state: "visible", timeout: 15000 });
    const [spaDownload] = await Promise.all([
      spaPage.waitForEvent("download", { timeout: 10000 }),
      spaDl.click(),
    ]);
    await readDownloadBuffer(spaDownload);
    const beforeUnmount = await spaPage.evaluate(() => window.__spaUrlTracker.stats());
    // Trigger SPA navigation via navbar link (keeps window alive so we measure React unmount!)
    await spaPage.locator('a[href="/"]').first().click();
    await spaPage.waitForURL(`${BASE_URL}/`, { timeout: 10000 });
    await sleep(400);
    const afterSpaUnmount = await spaPage.evaluate(() => window.__spaUrlTracker.stats());
    await spaContext.close();

    report.objectUrlLifecycle = {
      afterProcess: { created: afterProcessStats.created, revoked: afterProcessStats.revoked, active: afterProcessStats.active },
      afterDownload: {
        created: afterDownloadStats.created,
        revoked: afterDownloadStats.revoked,
        active: afterDownloadStats.active,
        downloadBytes: imgBytes.length,
      },
      clearClicked,
      afterClear: { created: afterClearStats.created, revoked: afterClearStats.revoked, active: afterClearStats.active },
      afterRepeat: {
        created: afterRepeatStats.created,
        revoked: afterRepeatStats.revoked,
        active: afterRepeatStats.active,
        downloadBytes: imgBytes2.length,
      },
      spaUnmount: {
        beforeUnmount,
        afterSpaUnmount,
        allRevokedOnUnmount: afterSpaUnmount.active === 0 && afterSpaUnmount.created > 0,
      },
    };

    // ---------------------------------------------------------
    // 3. ALL 39 TOOL ROUTES + /document-studio SWEEP + WORKFLOW VALIDITY
    // ---------------------------------------------------------
    console.log(`[3/3] Sweeping all ${TOOL_ROUTES.length} routes + representative workflows...`);
    for (const route of TOOL_ROUTES) {
      const consoleErrors = [];
      const pageErrors = [];
      const cspViolations = [];

      const onConsole = (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      };
      const onPageError = (err) => {
        pageErrors.push(String(err));
      };
      page.on("console", onConsole);
      page.on("pageerror", onPageError);

      try {
        const res = await page.goto(`${BASE_URL}${route}`, {
          waitUntil: "domcontentloaded",
          timeout: 15000,
        });
        await sleep(250);
        const status = res?.status() ?? 0;
        const meta = await page.evaluate(() => {
          const h1 = document.querySelector("h1")?.textContent?.trim() || "";
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          const fileInputs = document.querySelectorAll('input[type="file"]').length;
          const buttons = document.querySelectorAll("button").length;
          return { h1, overflow, fileInputs, buttons };
        });
        const ok =
          status === 200 &&
          meta.h1.length > 0 &&
          !meta.overflow &&
          consoleErrors.length === 0 &&
          pageErrors.length === 0 &&
          cspViolations.length === 0;
        report.routes.details[route] = {
          ok,
          status,
          ...meta,
          consoleErrors,
          pageErrors,
        };
        if (ok) report.routes.passed++;
        else report.routes.failed++;
      } catch (e) {
        report.routes.failed++;
        report.routes.details[route] = { ok: false, error: e.message };
      } finally {
        page.off("console", onConsole);
        page.off("pageerror", onPageError);
      }
    }

    // Representative workflow validity checks
    // (a) /merge-pdf
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await page.locator("button").filter({ hasText: /Merge PDF/i }).first().click();
    const mergeDlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await mergeDlBtn.waitFor({ state: "visible", timeout: 15000 });
    const [mergeDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      mergeDlBtn.click(),
    ]);
    const mergedBytes = await readDownloadBuffer(mergeDl);
    const mergedDoc = await PDFDocument.load(mergedBytes);
    report.workflows.mergePdf = {
      ok: mergedBytes.subarray(0, 5).toString() === "%PDF-" && mergedDoc.getPageCount() === 2,
      bytes: mergedBytes.length,
      pages: mergedDoc.getPageCount(),
    };

    // (b) /rotate-pdf
    await page.goto(`${BASE_URL}/rotate-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await page.locator("button").filter({ hasText: /Rotate PDF/i }).first().click();
    const rotDlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await rotDlBtn.waitFor({ state: "visible", timeout: 15000 });
    const [rotDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      rotDlBtn.click(),
    ]);
    const rotBytes = await readDownloadBuffer(rotDl);
    const rotDoc = await PDFDocument.load(rotBytes);
    report.workflows.rotatePdf = {
      ok: rotBytes.subarray(0, 5).toString() === "%PDF-" && rotDoc.getPageCount() === 1,
      bytes: rotBytes.length,
      pages: rotDoc.getPageCount(),
    };

    // (c) /image-converter batch ZIP with Unicode filename
    await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.imgUnicode, fixtures.imgAscii]);
    await page.locator("button").filter({ hasText: /Convert/i }).first().click();
    const zipBtn = page.locator("button, a").filter({ hasText: /Download.*ZIP|Download All|Download/i }).first();
    await zipBtn.waitFor({ state: "visible", timeout: 20000 });
    const [zipDl] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      zipBtn.click(),
    ]);
    const zipBytes = await readDownloadBuffer(zipDl);
    const loadedZip = await JSZip.loadAsync(zipBytes);
    const zipEntries = Object.keys(loadedZip.files);
    report.workflows.imageConverterBatchZip = {
      ok: zipEntries.length === 2,
      bytes: zipBytes.length,
      entries: zipEntries,
    };

    // (d) /document-studio interactive check
    await page.goto(`${BASE_URL}/document-studio`, { waitUntil: "networkidle" });
    const studioText = await page.locator("body").innerText();
    report.workflows.documentStudio = {
      ok: studioText.length > 50,
      hasHeading: await page.locator("h1").first().isVisible().catch(() => false),
    };

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify({
      browser: report.browser,
      offline: report.offline,
      objectUrlLifecycle: report.objectUrlLifecycle,
      routes: { total: report.routes.total, passed: report.routes.passed, failed: report.routes.failed },
      workflows: report.workflows,
      externalRequests: report.externalRequests.length,
      nonGetRequests: report.nonGetRequests.length,
      resultsPath: RESULTS_PATH,
    }, null, 2));
  } finally {
    await browser?.close().catch(() => {});
    server?.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

