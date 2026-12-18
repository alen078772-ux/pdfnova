import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

const PORT = Number(process.env.KAGOJKIT_G25_PORT || 3113);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.KAGOJKIT_G25_CDP_PORT || 9235);

const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g25-verify");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const DOWNLOADS_DIR = path.join(WORK_DIR, "downloads");
const PROFILE_DIR = path.join(WORK_DIR, "chrome-profile");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
for (const dir of [FIXTURES_DIR, DOWNLOADS_DIR, PROFILE_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const BROWSER_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

function findBrowser() {
  const found = BROWSER_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error("No Chromium/Chrome/Edge binary found for browser verification.");
  }
  return found;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const arr = this.listeners.get(msg.method) || [];
        for (const fn of arr) fn(msg.params);
      }
    };
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitForCdp(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === "page");
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error("Timed out waiting for CDP target");
}

async function evalJs(cdp, expression) {
  const res = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(
      `JS eval error: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`
    );
  }
  return res.result?.value;
}

async function navigateAndWait(cdp, url) {
  const loadPromise = new Promise((resolve) => {
    const handler = () => resolve();
    cdp.on("Page.loadEventFired", handler);
  });
  await cdp.send("Page.navigate", { url });
  await Promise.race([loadPromise, sleep(10000)]);
  await sleep(600);
}

async function uploadFileToInput(cdp, filePath, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const hydrated = await evalJs(
        cdp,
        `(() => {
          const el = document.querySelector('input[type="file"]');
          if (!el) return false;
          return Object.keys(el).some((k) => k.startsWith('__reactProps'));
        })()`
      );
      if (!hydrated) {
        await sleep(150);
        continue;
      }
      const doc = await cdp.send("DOM.getDocument", { depth: -1 });
      const input = await cdp.send("DOM.querySelector", {
        nodeId: doc.root.nodeId,
        selector: 'input[type="file"]',
      });
      if (input.nodeId) {
        await cdp.send("DOM.setFileInputFiles", {
          nodeId: input.nodeId,
          files: [filePath],
        });
        return;
      }
    } catch {
      // retry if DOM node was replaced during hydration
    }
    await sleep(200);
  }
  throw new Error("No hydrated file input found on page");
}

async function waitForSelectorText(cdp, selector, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const txt = await evalJs(
      cdp,
      `document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() || null`
    );
    if (txt) return txt;
    await sleep(200);
  }
  const diag = await evalJs(
    cdp,
    `JSON.stringify({ url: location.href, alert: document.querySelector('[role="alert"]')?.textContent, filesCount: document.querySelector('input[type="file"]')?.files?.length ?? -1 })`
  );
  throw new Error(`Timed out waiting for ${selector}. Diag: ${diag}`);
}

async function createSizedPdf(filePath, targetBytes, label) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 1; p <= 2; p += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`${label} - Page ${p}`, {
      x: 40,
      y: 780,
      size: 16,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  }
  const baseBytes = await doc.save();
  if (targetBytes <= baseBytes.byteLength) {
    fs.writeFileSync(filePath, baseBytes);
    return;
  }
  const padSize = Math.max(0, targetBytes - baseBytes.byteLength - 3);
  const eofMarker = Buffer.from("%%EOF");
  const baseBuf = Buffer.from(baseBytes);
  const eofIdx = baseBuf.lastIndexOf(eofMarker);
  const fd = fs.openSync(filePath, "w");
  try {
    if (eofIdx > 0) {
      fs.writeSync(fd, baseBuf.subarray(0, eofIdx));
      fs.writeSync(fd, Buffer.from("\n%"));
      const chunk = Buffer.alloc(Math.min(padSize, 1024 * 1024), 0x20);
      let remaining = padSize;
      while (remaining > 0) {
        const toWrite = Math.min(remaining, chunk.length);
        fs.writeSync(fd, chunk, 0, toWrite);
        remaining -= toWrite;
      }
      fs.writeSync(fd, Buffer.from("\n"));
      fs.writeSync(fd, baseBuf.subarray(eofIdx));
    } else {
      fs.writeSync(fd, baseBuf);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function getDownloadedFiles() {
  return fs
    .readdirSync(DOWNLOADS_DIR)
    .filter((f) => !f.endsWith(".crdownload") && !f.endsWith(".tmp"));
}

async function waitForNewDownload(prevCount, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const files = getDownloadedFiles();
    if (files.length > prevCount) {
      const target = path.join(DOWNLOADS_DIR, files[files.length - 1]);
      const stat = fs.statSync(target);
      if (stat.size > 0) return target;
    }
    await sleep(200);
  }
  throw new Error("Timed out waiting for downloaded file");
}

async function main() {
  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const server = spawn(
    process.execPath,
    [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_ENV: "production" },
    }
  );

  let browserProc = null;
  let cdp = null;

  try {
    await waitForHttp(`${BASE_URL}/`, 30000);

    const browserExe = findBrowser();
    browserProc = spawn(
      browserExe,
      [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${PROFILE_DIR}`,
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--window-size=1280,900",
        "about:blank",
      ],
      { stdio: "ignore" }
    );

    const wsUrl = await waitForCdp(20000);
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: DOWNLOADS_DIR,
      eventsEnabled: true,
    });

    const pageErrors = [];
    cdp.on("Runtime.exceptionThrown", (evt) => {
      pageErrors.push(evt.exceptionDetails?.text || "Runtime exception");
    });

    // 1. SEO & Structured Data audit across all sitemap routes
    const robotsRes = await fetch(`${BASE_URL}/robots.txt`);
    if (!robotsRes.ok) throw new Error(`robots.txt status ${robotsRes.status}`);
    const robotsTxt = await robotsRes.text();
    if (!robotsTxt.includes("Sitemap: https://kagojkit.in/sitemap.xml")) {
      throw new Error("robots.txt missing sitemap URL");
    }

    const sitemapRes = await fetch(`${BASE_URL}/sitemap.xml`);
    if (!sitemapRes.ok) throw new Error(`sitemap.xml status ${sitemapRes.status}`);
    const sitemapXml = await sitemapRes.text();
    const locMatches = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (m) => m[1]
    );
    if (locMatches.length < 45) {
      throw new Error(`Expected >= 45 sitemap URLs, got ${locMatches.length}`);
    }

    const seenTitles = new Set();
    const seenDescriptions = new Set();
    let auditedRoutes = 0;

    for (const fullUrl of locMatches) {
      const routePath = new URL(fullUrl).pathname;
      const res = await fetch(`${BASE_URL}${routePath}`);
      if (!res.ok) {
        throw new Error(`Route ${routePath} returned HTTP ${res.status}`);
      }
      const html = await res.text();
      const titleMatch = html.match(/<title>([^<]+)<\/title>/);
      const descMatch = html.match(
        /<meta name="description" content="([^"]+)"/
      );
      const canonicalMatch = html.match(
        /<link rel="canonical" href="([^"]+)"/
      );
      const robotsMeta = html.match(/<meta name="robots" content="([^"]+)"/);

      if (!titleMatch || !descMatch || !canonicalMatch) {
        throw new Error(`Missing title/description/canonical on ${routePath}`);
      }
      if (robotsMeta && robotsMeta[1].includes("noindex")) {
        throw new Error(`Accidental noindex on public route ${routePath}`);
      }
      if (seenTitles.has(titleMatch[1])) {
        throw new Error(`Duplicate title on ${routePath}: ${titleMatch[1]}`);
      }
      if (seenDescriptions.has(descMatch[1])) {
        throw new Error(`Duplicate description on ${routePath}`);
      }
      seenTitles.add(titleMatch[1]);
      seenDescriptions.add(descMatch[1]);

      const ldMatches = [
        ...html.matchAll(
          /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g
        ),
      ];
      if (ldMatches.length === 0) {
        throw new Error(`No JSON-LD found on ${routePath}`);
      }
      const typesSeen = [];
      for (const m of ldMatches) {
        const parsed = JSON.parse(m[1]);
        typesSeen.push(parsed["@type"]);
      }
      const uniqueTypes = new Set(typesSeen);
      if (uniqueTypes.size !== typesSeen.length) {
        throw new Error(
          `Duplicate JSON-LD @type on ${routePath}: ${typesSeen.join(", ")}`
        );
      }
      auditedRoutes += 1;
    }

    // Verify /offline has noindex
    const offlineHtml = await (await fetch(`${BASE_URL}/offline`)).text();
    if (!offlineHtml.includes("noindex")) {
      throw new Error("/offline is missing noindex directive");
    }

    // 2. Large-file reliability & error recovery in real Chrome on /split-pdf
    const pdf1Mb = path.join(FIXTURES_DIR, "small-1mb.pdf");
    const pdf10Mb = path.join(FIXTURES_DIR, "medium-10mb.pdf");
    const pdf50Mb = path.join(FIXTURES_DIR, "large-50mb.pdf");
    const pdf55Mb = path.join(FIXTURES_DIR, "oversized-55mb.pdf");
    const corruptPdf = path.join(FIXTURES_DIR, "corrupt.pdf");
    const emptyPdf = path.join(FIXTURES_DIR, "empty.pdf");
    const badExe = path.join(FIXTURES_DIR, "bad.exe");

    await createSizedPdf(pdf1Mb, 1024 * 1024, "1MB");
    await createSizedPdf(pdf10Mb, 10 * 1024 * 1024, "10MB");
    await createSizedPdf(pdf50Mb, 50 * 1024 * 1024, "50MB");
    await createSizedPdf(pdf55Mb, 55 * 1024 * 1024, "55MB");
    fs.writeFileSync(corruptPdf, "%PDF-1.7\ncorrupt-stream-data");
    fs.writeFileSync(emptyPdf, "");
    fs.writeFileSync(badExe, "MZ\x90\x00");

    const largeFileMetrics = [];
    for (const [label, filePath] of [
      ["1MB", pdf1Mb],
      ["10MB", pdf10Mb],
      ["50MB", pdf50Mb],
    ]) {
      await navigateAndWait(cdp, `${BASE_URL}/split-pdf`);
      await uploadFileToInput(cdp, filePath);
      await waitForSelectorText(cdp, 'ul[aria-label="Selected files"] li');

      const t0 = Date.now();
      await evalJs(
        cdp,
        `(() => {
          const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Split PDF'));
          if (!btn) throw new Error('Split PDF button not found');
          btn.click();
        })()`
      );
      const statusText = await waitForSelectorText(
        cdp,
        '[role="status"]',
        90000
      );
      // Wait for Ready: in status
      const deadline = Date.now() + 90000;
      let finalStatus = statusText;
      while (!finalStatus.startsWith("Ready:") && Date.now() < deadline) {
        await sleep(200);
        finalStatus = await evalJs(
          cdp,
          `document.querySelector('[role="status"]')?.textContent?.trim() || ""`
        );
      }
      if (!finalStatus.startsWith("Ready:")) {
        throw new Error(`${label} failed: ${finalStatus}`);
      }
      const durationMs = Date.now() - t0;

      const prevDownloads = getDownloadedFiles().length;
      await evalJs(
        cdp,
        `(() => {
          const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Download'));
          if (!btn) throw new Error('Download button not found');
          btn.click();
        })()`
      );
      const downloadedPath = await waitForNewDownload(prevDownloads, 30000);
      const header = fs.readFileSync(downloadedPath).subarray(0, 5).toString("latin1");
      if (header !== "%PDF-") {
        throw new Error(`${label} output invalid PDF header: ${header}`);
      }

      const memMb = await evalJs(
        cdp,
        `performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null`
      );
      largeFileMetrics.push({
        label,
        durationMs,
        heapMb: memMb,
        outputBytes: fs.statSync(downloadedPath).size,
      });
    }

    // 3. Error recovery checks in real Chrome
    await navigateAndWait(cdp, `${BASE_URL}/split-pdf`);

    // 3a. Empty file
    await uploadFileToInput(cdp, emptyPdf);
    const emptyErr = await waitForSelectorText(cdp, '[role="alert"]', 10000);
    if (!emptyErr.toLowerCase().includes("empty")) {
      throw new Error(`Unexpected empty file alert: ${emptyErr}`);
    }
    await sleep(150);

    // 3b. Unsupported file
    await uploadFileToInput(cdp, badExe);
    const exeErr = await waitForSelectorText(cdp, '[role="alert"]', 10000);
    if (!exeErr.toLowerCase().includes("supported")) {
      throw new Error(`Unexpected unsupported file alert: ${exeErr}`);
    }
    await sleep(150);

    // 3c. Oversized 55 MB file
    await uploadFileToInput(cdp, pdf55Mb);
    const sizeErr = await waitForSelectorText(cdp, '[role="alert"]', 10000);
    if (!sizeErr.toLowerCase().includes("limit")) {
      throw new Error(`Unexpected oversized file alert: ${sizeErr}`);
    }
    await sleep(150);

    // 3d. Corrupt PDF -> Reset -> Retry valid 1MB PDF -> Success
    await navigateAndWait(cdp, `${BASE_URL}/split-pdf`);
    await uploadFileToInput(cdp, corruptPdf);
    await waitForSelectorText(cdp, 'ul[aria-label="Selected files"] li');
    await evalJs(
      cdp,
      `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Split PDF')).click()`
    );
    const corruptAlert = await waitForSelectorText(cdp, '[role="alert"]', 15000);
    if (!corruptAlert.toLowerCase().includes("valid pdf")) {
      throw new Error(`Unexpected corrupt PDF alert: ${corruptAlert}`);
    }

    // Click Reset
    await evalJs(
      cdp,
      `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Reset').click()`
    );
    await sleep(200);
    await uploadFileToInput(cdp, pdf1Mb);
    await waitForSelectorText(cdp, 'ul[aria-label="Selected files"] li');
    await evalJs(
      cdp,
      `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Split PDF')).click()`
    );
    const retryDeadline = Date.now() + 30000;
    let retryStatus = "";
    while (!retryStatus.startsWith("Ready:") && Date.now() < retryDeadline) {
      await sleep(200);
      retryStatus = await evalJs(
        cdp,
        `document.querySelector('[role="status"]')?.textContent?.trim() || ""`
      );
    }
    if (!retryStatus.startsWith("Ready:")) {
      throw new Error(`Retry after corrupt PDF failed: ${retryStatus}`);
    }

    // 4. Mobile layout overflow check (390x844)
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    for (const mobileRoute of ["/", "/merge-pdf", "/document-studio"]) {
      await navigateAndWait(cdp, `${BASE_URL}${mobileRoute}`);
      const overflow = await evalJs(
        cdp,
        `document.documentElement.scrollWidth > document.documentElement.clientWidth`
      );
      if (overflow) {
        throw new Error(`Horizontal overflow on mobile for ${mobileRoute}`);
      }
    }

    if (pageErrors.length > 0) {
      throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          auditedRoutes,
          largeFileMetrics,
          errorRecovery: ["empty", "unsupported", "oversized-55mb", "corrupt-reset-retry"],
          mobileChecked: ["/", "/merge-pdf", "/document-studio"],
        },
        null,
        2
      )
    );
  } finally {
    if (cdp) {
      try {
        cdp.close();
      } catch {}
    }
    if (browserProc) {
      try {
        browserProc.kill();
      } catch {}
    }
    try {
      server.kill();
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

