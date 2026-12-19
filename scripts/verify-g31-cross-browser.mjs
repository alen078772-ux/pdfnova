import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { chromium, firefox, webkit } = require("playwright-core");
const { PDFDocument, PDFName, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const PORT = Number(process.env.KAGOJKIT_G31_PORT || 3118);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const SKIP_BUILD_SERVER = Boolean(process.env.KAGOJKIT_E2E_URL);
const ONLY_BROWSER = process.env.KAGOJKIT_BROWSER || "";
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g31-cross-browser");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
fs.mkdirSync(FIXTURES_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Valid PNG helper generated programmatically with zlib.
const zlib = require("node:zlib");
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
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

async function buildSizedPdf(targetBytes, label) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText(`KagojKit G.31 Performance Fixture: ${label}`, {
    x: 40,
    y: 780,
    size: 16,
    font,
    color: rgb(0, 0, 0),
  });
  const baseBytes = await doc.save();
  if (targetBytes <= baseBytes.length + 32) {
    return Buffer.from(baseBytes);
  }
  const padSize = Math.max(0, targetBytes - baseBytes.length - 1024);
  const pad = crypto.randomBytes(padSize);
  const rawStream = doc.context.stream(pad);
  const streamRef = doc.context.register(rawStream);
  doc.catalog.set(
    PDFName.of("KagojKitPerfPad"),
    streamRef
  );
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function buildFixtures() {
  const makeSmallPdf = async (text) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([595, 842]);
    p1.drawText(text, { x: 50, y: 760, size: 18, font, color: rgb(0, 0, 0) });
    p1.drawText("Client-side privacy verification sample", { x: 50, y: 720, size: 12, font });
    return Buffer.from(await doc.save());
  };

  const pdfA = path.join(FIXTURES_DIR, "sample-a.pdf");
  const pdfB = path.join(FIXTURES_DIR, "sample-b.pdf");
  fs.writeFileSync(pdfA, await makeSmallPdf("KagojKit G.31 Sample A"));
  fs.writeFileSync(pdfB, await makeSmallPdf("KagojKit G.31 Sample B"));

  const imgAscii = path.join(FIXTURES_DIR, "photo-two.png");
  const imgUnicode = path.join(FIXTURES_DIR, "ছবি-এক.png");
  const pngBuf = makeSolidPng(120, 90, 40, 120, 200);
  fs.writeFileSync(imgAscii, pngBuf);
  fs.writeFileSync(imgUnicode, pngBuf);

  const perf1mb = path.join(FIXTURES_DIR, "perf-1mb.pdf");
  const perf10mb = path.join(FIXTURES_DIR, "perf-10mb.pdf");
  const perf50mb = path.join(FIXTURES_DIR, "perf-50mb.pdf");
  fs.writeFileSync(perf1mb, await buildSizedPdf(1 * 1024 * 1024, "1MB"));
  fs.writeFileSync(perf10mb, await buildSizedPdf(10 * 1024 * 1024, "10MB"));
  fs.writeFileSync(perf50mb, await buildSizedPdf(50 * 1024 * 1024, "50MB"));

  return {
    pdfA,
    pdfB,
    imgAscii,
    imgUnicode,
    perf1mb,
    perf10mb,
    perf50mb,
    sizes: {
      perf1mb: fs.statSync(perf1mb).size,
      perf10mb: fs.statSync(perf10mb).size,
      perf50mb: fs.statSync(perf50mb).size,
    },
  };
}

async function waitForHttp(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function getEdgePath() {
  const candidates = [
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function getChromePath() {
  const candidates = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function startServer() {
  if (SKIP_BUILD_SERVER) return null;
  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const proc = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)],
    {
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  proc.stdout.on("data", () => {});
  proc.stderr.on("data", () => {});
  await waitForHttp(`${BASE_URL}/`);
  return proc;
}

function getBrowserTargets() {
  const chromePath = getChromePath();
  const edgePath = getEdgePath();
  const all = [
    {
      id: "chrome",
      label: "Google Chrome",
      type: chromium,
      launchOptions: chromePath
        ? { executablePath: chromePath, headless: true }
        : { channel: "chrome", headless: true },
    },
    {
      id: "edge",
      label: "Microsoft Edge",
      type: chromium,
      unavailableReason: edgePath ? null : "Microsoft Edge binary is not installed in this environment.",
      launchOptions: edgePath ? { executablePath: edgePath, headless: true } : null,
    },
    {
      id: "firefox",
      label: "Mozilla Firefox",
      type: firefox,
      launchOptions: { headless: true },
    },
    {
      id: "webkit",
      label: "WebKit (Safari-compatible engine)",
      type: webkit,
      launchOptions: { headless: true },
    },
  ];
  if (!ONLY_BROWSER) return all;
  return all.filter((b) => b.id === ONLY_BROWSER);
}

async function waitForDownloadButton(page, timeoutMs = 45000) {
  const btn = page
    .locator("button, a")
    .filter({ hasText: /Download/i })
    .first();
  await btn.waitFor({ state: "visible", timeout: timeoutMs });
  return btn;
}

async function runChecksForBrowser(target, fixtures) {
  const report = {
    id: target.id,
    label: target.label,
    status: "PENDING",
    version: null,
    checks: {},
    performance: {},
    privacy: {
      externalRequests: [],
      nonGetRequests: [],
      pdfWorkerLoadedOnHome: false,
      pdfWorkerLoadedOnPdfToJpg: false,
    },
    objectUrls: { created: 0, revoked: 0 },
    consoleErrors: [],
    pageErrors: [],
  };

  if (target.unavailableReason) {
    report.status = "UNAVAILABLE";
    report.reason = target.unavailableReason;
    return report;
  }

  let browser;
  let context;
  try {
    browser = await target.type.launch(target.launchOptions);
    report.version = browser.version();
    context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
  } catch (err) {
    if (browser) await browser.close().catch(() => {});
    report.status = "UNAVAILABLE";
    report.reason = err instanceof Error ? err.message : String(err);
    return report;
  }

  await context.addInitScript(() => {
    window.__kagojkitObjectUrls = { created: 0, revoked: 0 };
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (...args) => {
      window.__kagojkitObjectUrls.created += 1;
      return origCreate(...args);
    };
    URL.revokeObjectURL = (...args) => {
      window.__kagojkitObjectUrls.revoked += 1;
      return origRevoke(...args);
    };
  });

  let page;
  try {
    page = await context.newPage();
  } catch (err) {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    report.status = "UNAVAILABLE";
    report.reason = `Failed to open browser page: ${err instanceof Error ? err.message : String(err)}`;
    return report;
  }
  const baseOrigin = new URL(BASE_URL).origin;
  const allRequests = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      // Ignore benign favicon/manifest warnings if any? Record all!
      report.consoleErrors.push(txt);
    }
  });
  page.on("pageerror", (err) => {
    report.pageErrors.push(String(err));
  });
  page.on("request", (req) => {
    const url = req.url();
    allRequests.push({ url, method: req.method() });
    if (
      !url.startsWith(baseOrigin) &&
      !url.startsWith("blob:") &&
      !url.startsWith("data:")
    ) {
      report.privacy.externalRequests.push(url);
    }
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      report.privacy.nonGetRequests.push({ url, method: req.method() });
    }
  });

  const record = async (name, fn) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      report.checks[name] = { pass: true, ms: Date.now() - t0, detail: detail ?? "ok" };
    } catch (err) {
      report.checks[name] = {
        pass: false,
        ms: Date.now() - t0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  try {
    // 1. Homepage startup & lazy PDF.js worker
    await record("startup_and_navigation", async () => {
      const res = await page.goto(BASE_URL, { waitUntil: "networkidle" });
      if (!res || res.status() !== 200) {
        throw new Error(`Unexpected HTTP status: ${res?.status()}`);
      }
      const title = await page.title();
      if (!title.includes("KagojKit")) {
        throw new Error(`Unexpected title: ${title}`);
      }
      report.privacy.pdfWorkerLoadedOnHome = allRequests.some((r) =>
        r.url.includes("pdf.worker")
      );
      if (report.privacy.pdfWorkerLoadedOnHome) {
        throw new Error("pdf.worker.min.mjs was eagerly loaded on homepage");
      }
      return { title };
    });

    // 2. Responsive layouts (mobile, tablet, desktop)
    await record("responsive_layouts", async () => {
      const results = {};
      for (const vp of [
        { name: "mobile", width: 390, height: 844 },
        { name: "tablet", width: 768, height: 1024 },
        { name: "desktop", width: 1440, height: 900 },
      ]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(150);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        results[vp.name] = overflow ? "OVERFLOW" : "ok";
        if (overflow) {
          throw new Error(`Horizontal overflow at ${vp.name} (${vp.width}x${vp.height})`);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      return results;
    });

    // 3. Offline OCR assets & /ocr-pdf page
    await record("ocr_offline_assets", async () => {
      const paths = [
        "/tesseract/worker.min.js",
        "/tesseract/lang-data/eng.traineddata.gz",
        "/tesseract/lang-data/ben.traineddata.gz",
        "/tesseract/lang-data/hin.traineddata.gz",
      ];
      const statuses = {};
      for (const p of paths) {
        const res = await page.evaluate(async (assetPath) => {
          const r = await fetch(assetPath, { method: "HEAD" });
          return { status: r.status, contentLength: r.headers.get("content-length") };
        }, p);
        statuses[p] = res.status;
        if (res.status !== 200) {
          throw new Error(`Asset ${p} returned HTTP ${res.status}`);
        }
      }
      await page.goto(`${BASE_URL}/ocr-pdf`, { waitUntil: "networkidle" });
      return statuses;
    });

    // 4. PWA manifest & service worker support
    await record("pwa_support", async () => {
      const info = await page.evaluate(async () => {
        const swSupported = "serviceWorker" in navigator;
        const manifestRes = await fetch("/manifest.webmanifest");
        const swRes = await fetch("/sw.js");
        return {
          swSupported,
          manifestStatus: manifestRes.status,
          swStatus: swRes.status,
        };
      });
      if (info.manifestStatus !== 200 || info.swStatus !== 200) {
        throw new Error(`PWA assets unexpected status: ${JSON.stringify(info)}`);
      }
      return info;
    });

    // 5. PDF parsing, rendering & PDF.js worker loading (/pdf-to-jpg)
    await record("pdf_render_and_worker", async () => {
      allRequests.length = 0;
      await page.goto(`${BASE_URL}/pdf-to-jpg`, { waitUntil: "networkidle" });
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(fixtures.pdfA);
      const processBtn = page
        .locator("button")
        .filter({ hasText: /Convert to JPG|Convert|Start|Process/i })
        .first();
      await processBtn.waitFor({ state: "visible", timeout: 15000 });
      await processBtn.click();
      const dlBtn = await waitForDownloadButton(page, 45000);
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 20000 }),
        dlBtn.click(),
      ]);
      const suggested = download.suggestedFilename();
      const dlPath = await download.path();
      const size = dlPath ? fs.statSync(dlPath).size : 0;
      if (!size || size < 100) {
        throw new Error(`Downloaded JPG/ZIP too small (${size} bytes)`);
      }
      report.privacy.pdfWorkerLoadedOnPdfToJpg = allRequests.some((r) =>
        r.url.includes("pdf.worker")
      );
      if (!report.privacy.pdfWorkerLoadedOnPdfToJpg) {
        throw new Error("pdf.worker.min.mjs was not requested during PDF rendering");
      }
      return { filename: suggested, bytes: size };
    });

    // 6. Merge PDF + drag-and-drop simulation + download
    await record("merge_pdf_and_dnd", async () => {
      await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
      // Verify dropzone accepts dragover event cleanly
      const hasDropzone = await page.evaluate(() => {
        const input = document.querySelector('input[type="file"]');
        const el = input?.parentElement;
        if (!el) return false;
        const dt = typeof DataTransfer === "function" ? new DataTransfer() : undefined;
        const evt = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt });
        el.dispatchEvent(evt);
        const isDefaultPrevented = evt.defaultPrevented;
        const leaveEvt = new DragEvent("dragleave", { bubbles: true, cancelable: true, dataTransfer: dt });
        el.dispatchEvent(leaveEvt);
        return isDefaultPrevented;
      });
      if (!hasDropzone) {
        throw new Error("Dropzone on /merge-pdf did not handle dragover event");
      }
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles([fixtures.pdfA, fixtures.pdfB]);
      const mergeBtn = page
        .locator("button")
        .filter({ hasText: /Merge PDF/i })
        .first();
      await mergeBtn.waitFor({ state: "visible", timeout: 15000 });
      await mergeBtn.click();
      const dlBtn = await waitForDownloadButton(page, 30000);
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 20000 }),
        dlBtn.click(),
      ]);
      const dlPath = await download.path();
      const buf = fs.readFileSync(dlPath);
      const mergedDoc = await PDFDocument.load(buf);
      if (mergedDoc.getPageCount() !== 2) {
        throw new Error(`Expected 2 pages in merged PDF, got ${mergedDoc.getPageCount()}`);
      }
      return { filename: download.suggestedFilename(), pages: mergedDoc.getPageCount(), bytes: buf.length };
    });

    // 7. Image processing + Blob download + object URL tracking
    await record("image_processing_and_blob", async () => {
      await page.goto(`${BASE_URL}/resize-image-kb`, { waitUntil: "networkidle" });
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(fixtures.imgAscii);
      const btn = page
        .locator("button")
        .filter({ hasText: /Resize|Compress|Process|Convert/i })
        .first();
      await btn.waitFor({ state: "visible", timeout: 15000 });
      await btn.click();
      const dlBtn = await waitForDownloadButton(page, 30000);
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 20000 }),
        dlBtn.click(),
      ]);
      const dlPath = await download.path();
      const size = fs.statSync(dlPath).size;
      if (size < 50) throw new Error(`Image output too small: ${size}`);
      const urls = await page.evaluate(() => window.__kagojkitObjectUrls);
      report.objectUrls = urls;
      return { filename: download.suggestedFilename(), bytes: size, objectUrls: urls };
    });

    // 8. Batch ZIP generation & Unicode filename
    await record("batch_zip_unicode", async () => {
      await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles([fixtures.imgUnicode, fixtures.imgAscii]);
      const btn = page
        .locator("button")
        .filter({ hasText: /Convert/i })
        .first();
      await btn.waitFor({ state: "visible", timeout: 15000 });
      await btn.click();
      const dlBtn = await page
        .locator("button, a")
        .filter({ hasText: /Download.*ZIP|Download All|Download/i })
        .first();
      await dlBtn.waitFor({ state: "visible", timeout: 30000 });
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 20000 }),
        dlBtn.click(),
      ]);
      const dlPath = await download.path();
      const buf = fs.readFileSync(dlPath);
      const zip = await JSZip.loadAsync(buf);
      const names = Object.keys(zip.files);
      if (names.length < 2) {
        throw new Error(`Expected >= 2 entries in ZIP, got ${names.length}: ${names.join(", ")}`);
      }
      return { filename: download.suggestedFilename(), entries: names, bytes: buf.length };
    });

    // 9. Recovery / clear workflow
    await record("cancel_and_recovery", async () => {
      await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles([fixtures.pdfA]);
      const clearBtn = page
        .locator("button")
        .filter({ hasText: /Clear|Remove|Reset/i })
        .first();
      await clearBtn.waitFor({ state: "visible", timeout: 10000 });
      await clearBtn.click();
      await page.waitForTimeout(200);
      await fileInput.setInputFiles([fixtures.pdfB]);
      return { recovered: true };
    });

    // 10. Performance benchmarks: 1 MB, 10 MB, 50 MB PDF workflows (/rotate-pdf)
    for (const [label, filePath] of [
      ["1mb", fixtures.perf1mb],
      ["10mb", fixtures.perf10mb],
      ["50mb", fixtures.perf50mb],
    ]) {
      const t0 = Date.now();
      try {
        await page.goto(`${BASE_URL}/rotate-pdf`, { waitUntil: "networkidle" });
        const fileInput = page.locator('input[type="file"]').first();
        await fileInput.setInputFiles(filePath);
        const btn = page
          .locator("button")
          .filter({ hasText: /Rotate PDF/i })
          .first();
        await btn.waitFor({ state: "visible", timeout: 30000 });
        await btn.click();
        const dlBtn = await waitForDownloadButton(page, 60000);
        const [download] = await Promise.all([
          page.waitForEvent("download", { timeout: 30000 }),
          dlBtn.click(),
        ]);
        const dlPath = await download.path();
        const outBytes = fs.statSync(dlPath).size;
        report.performance[label] = {
          pass: true,
          inputBytes: fs.statSync(filePath).size,
          outputBytes: outBytes,
          durationMs: Date.now() - t0,
        };
      } catch (err) {
        report.performance[label] = {
          pass: false,
          inputBytes: fs.statSync(filePath).size,
          durationMs: Date.now() - t0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // Re-read final object URL counts
    report.objectUrls = await page.evaluate(() => window.__kagojkitObjectUrls || { created: 0, revoked: 0 });
  } finally {
    await context.close();
    await browser.close();
  }

  const allChecksPassed = Object.values(report.checks).every((c) => c.pass);
  const allPerfPassed = Object.values(report.performance).every((p) => p.pass);
  const privacyClean =
    report.privacy.externalRequests.length === 0 &&
    report.privacy.nonGetRequests.length === 0;
  const noErrors = report.pageErrors.length === 0;

  report.status =
    allChecksPassed && allPerfPassed && privacyClean && noErrors
      ? "PASS"
      : "FAIL";
  return report;
}

async function main() {
  console.log("Building G.31 fixtures...");
  const fixtures = await buildFixtures();
  console.log("Fixture sizes:", fixtures.sizes);

  console.log(`Starting server at ${BASE_URL}...`);
  const serverProc = await startServer();
  const summary = {
    timestamp: new Date().toISOString(),
    baseUrl: BASE_URL,
    browsers: [],
  };

  try {
    const targets = getBrowserTargets();
    for (const target of targets) {
      console.log(`\n=== Testing ${target.label} (${target.id}) ===`);
      const res = await runChecksForBrowser(target, fixtures);
      summary.browsers.push(res);
      console.log(
        `Status: ${res.status} | Version: ${res.version || "N/A"}`
      );
      if (res.status === "UNAVAILABLE") {
        console.log(`  Reason: ${res.reason}`);
      } else {
        for (const [k, v] of Object.entries(res.checks)) {
          console.log(`  [${v.pass ? "PASS" : "FAIL"}] ${k} (${v.ms}ms)${v.pass ? "" : ` -> ${v.error}`}`);
        }
        for (const [k, v] of Object.entries(res.performance)) {
          console.log(`  [${v.pass ? "PASS" : "FAIL"}] perf_${k} (${v.durationMs}ms)${v.pass ? ` out=${v.outputBytes}B` : ` -> ${v.error}`}`);
        }
        console.log(
          `  Privacy: external=${res.privacy.externalRequests.length}, nonGet=${res.privacy.nonGetRequests.length}, pageErrors=${res.pageErrors.length}, consoleErrors=${res.consoleErrors.length}`
        );
      }
    }
  } finally {
    if (serverProc) {
      serverProc.kill("SIGTERM");
    }
  }

  fs.writeFileSync(RESULTS_PATH, JSON.stringify(summary, null, 2));
  console.log(`\nResults saved to ${RESULTS_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

