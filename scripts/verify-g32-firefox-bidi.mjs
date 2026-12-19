import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { PDFDocument, PDFName, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");
const zlib = require("node:zlib");

const PORT = Number(process.env.KAGOJKIT_G32_PORT || 3119);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const SKIP_BUILD_SERVER = Boolean(process.env.KAGOJKIT_E2E_URL);
const BIDI_PORT = Number(process.env.KAGOJKIT_FF_BIDI_PORT || 9231);
const FIREFOX_EXE =
  process.env.KAGOJKIT_FIREFOX_EXE ||
  "C:/Program Files/Mozilla Firefox/firefox.exe";

const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g32-firefox");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const DOWNLOADS_DIR = path.join(WORK_DIR, "downloads");
const PROFILE_DIR = path.join(WORK_DIR, "profile");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
fs.mkdirSync(FIXTURES_DIR, { recursive: true });
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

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

async function buildSizedPdf(targetBytes, label) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText(`KagojKit G.32 Firefox Fixture: ${label}`, {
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
  doc.catalog.set(PDFName.of("KagojKitPerfPad"), streamRef);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function buildFixtures() {
  const makeSmallPdf = async (text) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([595, 842]);
    p1.drawText(text, { x: 50, y: 760, size: 18, font, color: rgb(0, 0, 0) });
    p1.drawText("Client-side privacy verification sample", {
      x: 50,
      y: 720,
      size: 12,
      font,
    });
    return Buffer.from(await doc.save());
  };

  const pdfA = path.join(FIXTURES_DIR, "sample-a.pdf");
  const pdfB = path.join(FIXTURES_DIR, "sample-b.pdf");
  fs.writeFileSync(pdfA, await makeSmallPdf("KagojKit G.32 Sample A"));
  fs.writeFileSync(pdfB, await makeSmallPdf("KagojKit G.32 Sample B"));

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

async function startServer() {
  if (SKIP_BUILD_SERVER) return null;
  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const proc = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  proc.stdout.on("data", () => {});
  proc.stderr.on("data", () => {});
  await waitForHttp(`${BASE_URL}/`);
  return proc;
}

class BiDiClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Set();

    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.type === "error") {
          reject(new Error(`${msg.error}: ${msg.message}`));
        } else {
          resolve(msg.result);
        }
      } else if (msg.type === "event") {
        for (const h of this.eventHandlers) h(msg);
      }
    });
  }

  onEvent(fn) {
    this.eventHandlers.add(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

function clearDownloadsDir() {
  for (const f of fs.readdirSync(DOWNLOADS_DIR)) {
    fs.rmSync(path.join(DOWNLOADS_DIR, f), { force: true });
  }
}

async function waitForDownloadFile(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const files = fs
      .readdirSync(DOWNLOADS_DIR)
      .filter((f) => !f.endsWith(".part") && !f.endsWith(".tmp"));
    if (files.length > 0) {
      const full = path.join(DOWNLOADS_DIR, files[0]);
      const s1 = fs.statSync(full).size;
      if (s1 > 0) {
        await sleep(200);
        const s2 = fs.statSync(full).size;
        if (s2 === s1) {
          return { filename: files[0], path: full, size: s2 };
        }
      }
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for downloaded file in ${DOWNLOADS_DIR}`);
}

function decodeBiDiValue(val) {
  if (!val) return undefined;
  switch (val.type) {
    case "undefined":
    case "null":
      return null;
    case "boolean":
    case "number":
    case "string":
      return val.value;
    case "array":
      return (val.value || []).map(decodeBiDiValue);
    case "object": {
      const out = {};
      for (const [k, v] of val.value || []) {
        out[k] = decodeBiDiValue(v);
      }
      return out;
    }
    default:
      return val.value ?? val.type;
  }
}

async function main() {
  console.log("Building G.32 Firefox fixtures...");
  const fixtures = await buildFixtures();
  console.log("Fixture sizes:", fixtures.sizes);

  if (!fs.existsSync(FIREFOX_EXE)) {
    throw new Error(`Stable Firefox executable not found at ${FIREFOX_EXE}`);
  }

  // Download preferences only — NO security/sandbox protections disabled.
  const escapedDlDir = DOWNLOADS_DIR.replace(/\\/g, "\\\\");
  const userJs = [
    `user_pref("browser.download.folderList", 2);`,
    `user_pref("browser.download.dir", "${escapedDlDir}");`,
    `user_pref("browser.download.useDownloadDir", true);`,
    `user_pref("browser.download.always_ask_before_handling_new_types", false);`,
    `user_pref("browser.helperApps.neverAsk.saveToDisk", "application/pdf,image/jpeg,image/png,image/webp,application/zip,application/octet-stream");`,
    `user_pref("pdfjs.disabled", true);`,
  ].join("\n");
  fs.writeFileSync(path.join(PROFILE_DIR, "user.js"), userJs, "utf8");

  console.log(`Starting server at ${BASE_URL}...`);
  const serverProc = await startServer();

  const ffProc = spawn(
    FIREFOX_EXE,
    [
      "--headless",
      "--no-remote",
      "--profile",
      PROFILE_DIR,
      `--remote-debugging-port=${BIDI_PORT}`,
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    }
  );

  const report = {
    id: "firefox-stable",
    label: "Mozilla Firefox (Official Stable)",
    protocol: "WebDriver BiDi",
    executablePath: FIREFOX_EXE,
    status: "PENDING",
    version: null,
    userAgent: null,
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

  let ws;
  let client;
  let contextId;

  const baseOrigin = new URL(BASE_URL).origin;
  const allRequests = [];

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const t = setTimeout(
        () => reject(new Error("Timed out waiting for Firefox BiDi endpoint")),
        20000
      );
      const onData = (buf) => {
        const s = buf.toString();
        const m = s.match(/ws:\/\/[^\s]+/);
        if (m) {
          clearTimeout(t);
          resolve(m[0]);
        }
      };
      ffProc.stdout.on("data", onData);
      ffProc.stderr.on("data", onData);
      ffProc.on("exit", (code) => {
        clearTimeout(t);
        reject(new Error(`Firefox exited early with code ${code}`));
      });
    });

    const sessionUrl = wsUrl.endsWith("/session")
      ? wsUrl
      : wsUrl.replace(/\/$/, "") + "/session";
    ws = new WebSocket(sessionUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });

    client = new BiDiClient(ws);
    const sess = await client.send("session.new", { capabilities: {} });
    report.version = sess.capabilities.browserVersion;

    await client.send("session.subscribe", {
      events: ["network.beforeRequestSent", "log.entryAdded"],
    });

    client.onEvent((msg) => {
      if (msg.method === "network.beforeRequestSent") {
        const req = msg.params?.request;
        if (!req) return;
        const url = req.url || "";
        const method = req.method || "GET";
        allRequests.push({ url, method });
        if (
          !url.startsWith(baseOrigin) &&
          !url.startsWith("blob:") &&
          !url.startsWith("data:") &&
          !url.startsWith("about:") &&
          !url.startsWith("chrome:")
        ) {
          report.privacy.externalRequests.push(url);
        }
        if (method !== "GET" && method !== "HEAD") {
          report.privacy.nonGetRequests.push({ url, method });
        }
      } else if (msg.method === "log.entryAdded") {
        const entry = msg.params;
        if (entry?.level === "error") {
          if (entry.type === "javascript") {
            report.pageErrors.push(entry.text || JSON.stringify(entry));
          } else {
            report.consoleErrors.push(entry.text || JSON.stringify(entry));
          }
        }
      }
    });

    const created = await client.send("browsingContext.create", {
      type: "tab",
    });
    contextId = created.context;

    await client.send("browsingContext.navigate", {
      context: contextId,
      url: "about:blank",
      wait: "complete",
    });

    await client.send("browsingContext.setViewport", {
      context: contextId,
      viewport: { width: 1440, height: 900 },
    });

    const evalJs = async (expression) => {
      const res = await client.send("script.evaluate", {
        expression,
        target: { context: contextId },
        awaitPromise: true,
        resultOwnership: "none",
      });
      if (res.type === "exception") {
        throw new Error(
          res.exceptionDetails?.text || "Script evaluation exception"
        );
      }
      return decodeBiDiValue(res.result);
    };

    const getElementRef = async (expression) => {
      const res = await client.send("script.evaluate", {
        expression,
        target: { context: contextId },
        awaitPromise: false,
        resultOwnership: "root",
      });
      if (res.type === "exception") {
        throw new Error(res.exceptionDetails?.text || "Element lookup failed");
      }
      if (!res.result || !res.result.sharedId) {
        throw new Error("Element not found for input.setFiles");
      }
      return { sharedId: res.result.sharedId };
    };

    const goto = async (url) => {
      await client.send("browsingContext.navigate", {
        context: contextId,
        url,
        wait: "complete",
      });
      await sleep(300);
    };

    const waitForFn = async (expr, timeoutMs = 45000, msg = "timeout") => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const ok = await evalJs(expr);
        if (ok) return ok;
        await sleep(200);
      }
      throw new Error(`waitForFn timed out: ${msg}`);
    };

    const setFileInput = async (files) => {
      await waitForFn(
        `Boolean(document.querySelector('input[type="file"]'))`,
        15000,
        "file input present"
      );
      const ref = await getElementRef(
        `document.querySelector('input[type="file"]')`
      );
      await client.send("input.setFiles", {
        context: contextId,
        element: ref,
        files,
      });
    };

    const clickButtonMatching = async (regexSource, flags = "i", timeoutMs = 15000) => {
      const clicked = await waitForFn(
        `(() => {
          const re = new RegExp(${JSON.stringify(regexSource)}, ${JSON.stringify(flags)});
          const els = Array.from(document.querySelectorAll('button, a'));
          const target = els.find(el => {
            const style = window.getComputedStyle(el);
            const visible = style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
            return visible && !el.disabled && re.test((el.textContent || '').trim());
          });
          if (!target) return false;
          target.click();
          return true;
        })()`,
        timeoutMs,
        `button matching /${regexSource}/${flags}`
      );
      return clicked;
    };

    report.userAgent = await evalJs("navigator.userAgent");

    const record = async (name, fn) => {
      const t0 = Date.now();
      try {
        const detail = await fn();
        report.checks[name] = {
          pass: true,
          ms: Date.now() - t0,
          detail: detail ?? "ok",
        };
      } catch (err) {
        report.checks[name] = {
          pass: false,
          ms: Date.now() - t0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    };

    // 1. Homepage startup & lazy PDF.js worker
    await record("startup_and_navigation", async () => {
      allRequests.length = 0;
      await goto(BASE_URL);
      const title = await evalJs("document.title");
      if (!String(title).includes("KagojKit")) {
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

    // 2. Responsive layouts (390 / 768 / 1440)
    await record("responsive_layouts", async () => {
      const results = {};
      for (const vp of [
        { name: "mobile", width: 390, height: 844 },
        { name: "tablet", width: 768, height: 1024 },
        { name: "desktop", width: 1440, height: 900 },
      ]) {
        await client.send("browsingContext.setViewport", {
          context: contextId,
          viewport: { width: vp.width, height: vp.height },
        });
        await sleep(150);
        const overflow = await evalJs(
          "document.documentElement.scrollWidth > window.innerWidth + 1"
        );
        results[vp.name] = overflow ? "OVERFLOW" : "ok";
        if (overflow) {
          throw new Error(
            `Horizontal overflow at ${vp.name} (${vp.width}x${vp.height})`
          );
        }
      }
      await client.send("browsingContext.setViewport", {
        context: contextId,
        viewport: { width: 1440, height: 900 },
      });
      return results;
    });

    // 3. Offline OCR assets & /ocr-pdf page
    await record("ocr_offline_assets", async () => {
      const statuses = await evalJs(`(async () => {
        const paths = [
          "/tesseract/worker.min.js",
          "/tesseract/lang-data/eng.traineddata.gz",
          "/tesseract/lang-data/ben.traineddata.gz",
          "/tesseract/lang-data/hin.traineddata.gz",
        ];
        const out = {};
        for (const p of paths) {
          const r = await fetch(p, { method: "HEAD" });
          out[p] = r.status;
        }
        return out;
      })()`);
      for (const [k, v] of Object.entries(statuses)) {
        if (v !== 200) throw new Error(`Asset ${k} returned HTTP ${v}`);
      }
      await goto(`${BASE_URL}/ocr-pdf`);
      return statuses;
    });

    // 4. PWA manifest & service worker support
    await record("pwa_support", async () => {
      const info = await evalJs(`(async () => {
        const swSupported = "serviceWorker" in navigator;
        const manifestRes = await fetch("/manifest.webmanifest");
        const swRes = await fetch("/sw.js");
        return {
          swSupported,
          manifestStatus: manifestRes.status,
          swStatus: swRes.status,
        };
      })()`);
      if (info.manifestStatus !== 200 || info.swStatus !== 200) {
        throw new Error(`PWA assets unexpected status: ${JSON.stringify(info)}`);
      }
      return info;
    });

    // 5. PDF parsing, rendering & PDF.js worker loading (/pdf-to-jpg)
    await record("pdf_render_and_worker", async () => {
      allRequests.length = 0;
      clearDownloadsDir();
      await goto(`${BASE_URL}/pdf-to-jpg`);
      await setFileInput([fixtures.pdfA]);
      await clickButtonMatching("Convert to JPG|Convert|Start|Process", "i", 15000);
      await clickButtonMatching("Download", "i", 45000);
      const dl = await waitForDownloadFile(20000);
      if (dl.size < 100) {
        throw new Error(`Downloaded JPG/ZIP too small (${dl.size} bytes)`);
      }
      report.privacy.pdfWorkerLoadedOnPdfToJpg = allRequests.some((r) =>
        r.url.includes("pdf.worker")
      );
      if (!report.privacy.pdfWorkerLoadedOnPdfToJpg) {
        throw new Error(
          "pdf.worker.min.mjs was not requested during PDF rendering"
        );
      }
      return { filename: dl.filename, bytes: dl.size };
    });

    // 6. Merge PDF + drag-and-drop simulation + download
    await record("merge_pdf_and_dnd", async () => {
      clearDownloadsDir();
      await goto(`${BASE_URL}/merge-pdf`);
      const hasDropzone = await evalJs(`(() => {
        const input = document.querySelector('input[type="file"]');
        const el = input?.parentElement;
        if (!el) return false;
        const dt = typeof DataTransfer === "function" ? new DataTransfer() : undefined;
        const evt = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt });
        el.dispatchEvent(evt);
        const prevented = evt.defaultPrevented;
        const leaveEvt = new DragEvent("dragleave", { bubbles: true, cancelable: true, dataTransfer: dt });
        el.dispatchEvent(leaveEvt);
        return prevented;
      })()`);
      if (!hasDropzone) {
        throw new Error("Dropzone on /merge-pdf did not handle dragover event");
      }
      await setFileInput([fixtures.pdfA, fixtures.pdfB]);
      await clickButtonMatching("Merge PDF", "i", 15000);
      await clickButtonMatching("Download", "i", 30000);
      const dl = await waitForDownloadFile(20000);
      const buf = fs.readFileSync(dl.path);
      const mergedDoc = await PDFDocument.load(buf);
      if (mergedDoc.getPageCount() !== 2) {
        throw new Error(
          `Expected 2 pages in merged PDF, got ${mergedDoc.getPageCount()}`
        );
      }
      return {
        filename: dl.filename,
        pages: mergedDoc.getPageCount(),
        bytes: buf.length,
      };
    });

    // 7. Image processing + Blob download + object URL tracking
    await record("image_processing_and_blob", async () => {
      clearDownloadsDir();
      await goto(`${BASE_URL}/resize-image-kb`);
      await evalJs(`(() => {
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
        return true;
      })()`);
      await setFileInput([fixtures.imgAscii]);
      await clickButtonMatching("Resize|Compress|Process|Convert", "i", 15000);
      await clickButtonMatching("Download", "i", 30000);
      const dl = await waitForDownloadFile(20000);
      if (dl.size < 50) throw new Error(`Image output too small: ${dl.size}`);
      const urls = await evalJs("window.__kagojkitObjectUrls");
      report.objectUrls = urls || { created: 0, revoked: 0 };
      return { filename: dl.filename, bytes: dl.size, objectUrls: urls };
    });

    // 8. Batch ZIP generation & Unicode filename
    await record("batch_zip_unicode", async () => {
      clearDownloadsDir();
      await goto(`${BASE_URL}/image-converter`);
      await setFileInput([fixtures.imgUnicode, fixtures.imgAscii]);
      await clickButtonMatching("Convert", "i", 15000);
      await clickButtonMatching("Download.*ZIP|Download All|Download", "i", 30000);
      const dl = await waitForDownloadFile(20000);
      const buf = fs.readFileSync(dl.path);
      const zip = await JSZip.loadAsync(buf);
      const names = Object.keys(zip.files);
      if (names.length < 2) {
        throw new Error(
          `Expected >= 2 entries in ZIP, got ${names.length}: ${names.join(", ")}`
        );
      }
      return { filename: dl.filename, entries: names, bytes: buf.length };
    });

    // 9. Recovery / clear workflow
    await record("cancel_and_recovery", async () => {
      await goto(`${BASE_URL}/merge-pdf`);
      await setFileInput([fixtures.pdfA]);
      await clickButtonMatching("Clear|Remove|Reset", "i", 10000);
      await sleep(200);
      await setFileInput([fixtures.pdfB]);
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
        clearDownloadsDir();
        await goto(`${BASE_URL}/rotate-pdf`);
        await setFileInput([filePath]);
        await clickButtonMatching("Rotate PDF", "i", 30000);
        await clickButtonMatching("Download", "i", 60000);
        const dl = await waitForDownloadFile(30000);
        report.performance[label] = {
          pass: true,
          inputBytes: fs.statSync(filePath).size,
          outputBytes: dl.size,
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

    const allChecksPassed = Object.values(report.checks).every((c) => c.pass);
    const allPerfPassed = Object.values(report.performance).every((p) => p.pass);
    const privacyClean =
      report.privacy.externalRequests.length === 0 &&
      report.privacy.nonGetRequests.length === 0;
    const noErrors =
      report.pageErrors.length === 0 && report.consoleErrors.length === 0;

    report.status =
      allChecksPassed && allPerfPassed && privacyClean && noErrors
        ? "PASS"
        : "FAIL";
  } finally {
    if (client) {
      await client.send("session.end", {}).catch(() => {});
    }
    if (ws) {
      ws.close();
    }
    await new Promise((resolve) => {
      if (ffProc.exitCode !== null) return resolve();
      const t = setTimeout(() => {
        ffProc.kill("SIGKILL");
        resolve();
      }, 4000);
      ffProc.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
      ffProc.kill();
    });
    if (serverProc) {
      serverProc.kill("SIGTERM");
    }
  }

  console.log(`\n=== Testing ${report.label} ===`);
  console.log(`Status: ${report.status} | Version: ${report.version || "N/A"}`);
  console.log(`User-Agent: ${report.userAgent || "N/A"}`);
  for (const [k, v] of Object.entries(report.checks)) {
    console.log(
      `  [${v.pass ? "PASS" : "FAIL"}] ${k} (${v.ms}ms)${v.pass ? "" : ` -> ${v.error}`}`
    );
  }
  for (const [k, v] of Object.entries(report.performance)) {
    console.log(
      `  [${v.pass ? "PASS" : "FAIL"}] perf_${k} (${v.durationMs}ms)${v.pass ? ` out=${v.outputBytes}B` : ` -> ${v.error}`}`
    );
  }
  console.log(
    `  Privacy: external=${report.privacy.externalRequests.length}, nonGet=${report.privacy.nonGetRequests.length}, pageErrors=${report.pageErrors.length}, consoleErrors=${report.consoleErrors.length}`
  );

  fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2));
  console.log(`\nResults saved to ${RESULTS_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
