import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const PORT = Number(process.env.KAGOJKIT_G26_PORT || 3114);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.KAGOJKIT_G26_CDP_PORT || 9236);

const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g26-verify");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const DUP_DIR = path.join(FIXTURES_DIR, "dup");
const DOWNLOADS_DIR = path.join(WORK_DIR, "downloads");
const PROFILE_DIR = path.join(WORK_DIR, "chrome-profile");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
for (const dir of [FIXTURES_DIR, DUP_DIR, DOWNLOADS_DIR, PROFILE_DIR]) {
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
    throw new Error("No Chromium/Chrome/Edge binary found.");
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
        const { resolve, reject, callerErr } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          callerErr.message += `: ${JSON.stringify(msg.error)}`;
          reject(callerErr);
        } else resolve(msg.result);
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
  off(method, fn) {
    const arr = this.listeners.get(method);
    if (!arr) return;
    this.listeners.set(
      method,
      arr.filter((item) => item !== fn)
    );
  }
  send(method, params = {}) {
    const id = ++this.id;
    const callerErr = new Error(`CDP ${method} failed`);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, callerErr });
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
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitForCdp(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && !t.url.startsWith("devtools://"));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error("Timed out waiting for CDP target");
}

async function waitForPageReady(cdp, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await cdp.send("Runtime.evaluate", {
        expression:
          "document.readyState === 'complete' && Boolean(document.body && document.body.innerText.trim().length > 0)",
        returnByValue: true,
      });
      if (res.result?.value === true) return;
    } catch {}
    await sleep(150);
  }
  throw new Error("Timed out waiting for page readyState=complete");
}

async function waitForDownload(prefixOrExt, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const files = fs
      .readdirSync(DOWNLOADS_DIR)
      .filter((f) => !f.endsWith(".crdownload") && !f.endsWith(".tmp"));
    const match = files.find((f) => f.endsWith(prefixOrExt));
    if (match) {
      const fullPath = path.join(DOWNLOADS_DIR, match);
      const stat = fs.statSync(fullPath);
      if (stat.size > 0) return fullPath;
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for download ending with ${prefixOrExt}`);
}

async function buildFixtures() {
  const pdf2 = await PDFDocument.create();
  const font = await pdf2.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i += 1) {
    const page = pdf2.addPage([612, 792]);
    page.drawText(`KagojKit G.26 Page ${i}`, { x: 50, y: 720, size: 16, font, color: rgb(0, 0, 0) });
  }
  const pdf2Bytes = await pdf2.save();
  const samplePdf = path.join(FIXTURES_DIR, "sample-2page.pdf");
  const dupPdf = path.join(DUP_DIR, "sample-2page.pdf");
  fs.writeFileSync(samplePdf, pdf2Bytes);
  fs.writeFileSync(dupPdf, pdf2Bytes);

  const unicodePdf = path.join(FIXTURES_DIR, "unicode-বাংলা-résumé.pdf");
  fs.writeFileSync(unicodePdf, pdf2Bytes);

  const emptyPdf = path.join(FIXTURES_DIR, "empty.pdf");
  fs.writeFileSync(emptyPdf, Buffer.alloc(0));

  const corruptPdf = path.join(FIXTURES_DIR, "corrupt.pdf");
  fs.writeFileSync(corruptPdf, Buffer.from("NOT_A_VALID_PDF_STREAM"));

  return { samplePdf, dupPdf, unicodePdf, emptyPdf, corruptPdf };
}

function getAllToolIds() {
  const toolsSrc = fs.readFileSync(path.resolve("src/config/tools.ts"), "utf8");
  return [...toolsSrc.matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1]);
}

async function main() {
  const fixtures = await buildFixtures();
  const toolIds = getAllToolIds();
  const browserPath = findBrowser();

  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const serverProc = spawn(
    process.execPath,
    [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let chrome;
  let cdp;
  try {
    await waitForHttp(`${BASE_URL}/`);

    chrome = spawn(
      browserPath,
      [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${PROFILE_DIR}`,
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--window-size=1365,900",
        "about:blank",
      ],
      { stdio: "ignore" }
    );

    const wsUrl = await waitForCdp();
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Network.enable");
    await cdp.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: DOWNLOADS_DIR,
    });

    const consoleErrors = [];
    const pageExceptions = [];
    const externalRequests = [];

    cdp.on("Runtime.consoleAPICalled", (p) => {
      if (p.type === "error") consoleErrors.push(JSON.stringify(p.args));
    });
    cdp.on("Runtime.exceptionThrown", (p) => {
      pageExceptions.push(p.exceptionDetails?.text || "Unknown exception");
    });
    cdp.on("Network.requestWillBeSent", (p) => {
      const url = p.request?.url || "";
      if (
        url &&
        !url.startsWith(BASE_URL) &&
        !url.startsWith("blob:") &&
        !url.startsWith("data:")
      ) {
        externalRequests.push(url);
      }
    });

    // 1. Audit all 39 tool routes in real Chrome
    const toolRoutesAudited = [];
    for (const id of toolIds) {
      await cdp.send("Page.navigate", { url: `${BASE_URL}/${id}` });
      await waitForPageReady(cdp);
      await sleep(250);
      const check = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const h1 = document.querySelector('h1');
          const hasInteractive = Boolean(document.querySelector('input[type="file"], textarea, button'));
          return {
            title: document.title,
            h1: h1 ? h1.innerText.trim() : null,
            hasInteractive
          };
        })()`,
        returnByValue: true,
      });
      const val = check.result?.value;
      if (!val?.h1 || !val?.hasInteractive) {
        throw new Error(`Tool route /${id} failed workspace check: ${JSON.stringify(val)}`);
      }
      toolRoutesAudited.push({ id, h1: val.h1 });
    }

    // 2. Batch Queue (ZIP) real-browser E2E on /rotate-pdf
    await cdp.send("Page.navigate", { url: `${BASE_URL}/rotate-pdf` });
    await waitForPageReady(cdp);
    await sleep(300);

    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const tab = Array.from(document.querySelectorAll('[role="tab"]')).find(el => /Batch Queue/i.test(el.innerText));
        if (!tab) throw new Error('Batch Queue tab not found');
        tab.click();
      })()`,
    });
    await sleep(250);

    const doc = await cdp.send("DOM.getDocument", { depth: -1 });
    const fileInput = await cdp.send("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector: "input[type='file']",
    });
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: fileInput.nodeId,
      files: [fixtures.samplePdf, fixtures.dupPdf, fixtures.unicodePdf, fixtures.emptyPdf],
    });
    await sleep(350);

    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /Start Batch/i.test(b.innerText));
        if (!btn) throw new Error('Start Batch button not found');
        btn.click();
      })()`,
    });

    // Wait for Download ZIP button to appear and become enabled
    const deadline = Date.now() + 20000;
    let batchDone = false;
    while (Date.now() < deadline) {
      const state = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => /Download All as ZIP/i.test(b.innerText));
          return Boolean(btn && !btn.disabled);
        })()`,
        returnByValue: true,
      });
      if (state.result?.value) {
        batchDone = true;
        break;
      }
      await sleep(200);
    }
    if (!batchDone) throw new Error("Batch queue did not finish in time");

    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /Download All as ZIP/i.test(b.innerText));
        btn.click();
      })()`,
    });
    const zipPath = await waitForDownload(".zip");
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const zipEntries = Object.keys(zip.files);
    const manifest = JSON.parse(await zip.file("batch-manifest.json").async("string"));
    if (manifest.completedCount !== 3 || manifest.failedOrSkippedCount !== 1) {
      throw new Error(`Unexpected batch manifest counts: ${JSON.stringify(manifest)}`);
    }

    // 3. Invalid input -> error -> Unicode filename recovery on /compress-pdf-kb
    await cdp.send("Page.navigate", { url: `${BASE_URL}/compress-pdf-kb` });
    await waitForPageReady(cdp);
    await sleep(300);

    const compDoc = await cdp.send("DOM.getDocument", { depth: -1 });
    const compInput = await cdp.send("DOM.querySelector", {
      nodeId: compDoc.root.nodeId,
      selector: "input[type='file']",
    });
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: compInput.nodeId,
      files: [fixtures.corruptPdf],
    });
    await sleep(250);
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /^Compress PDF$/i.test(b.innerText.trim()));
        if (btn) btn.click();
      })()`,
    });
    await sleep(600);
    const errEval = await cdp.send("Runtime.evaluate", {
      expression: `document.querySelector('[role="alert"]')?.innerText || null`,
      returnByValue: true,
    });
    if (!errEval.result?.value) {
      throw new Error("Expected alert for corrupt PDF input on /compress-pdf-kb");
    }

    // Reset & upload Unicode PDF
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /Reset|Choose another|Clear/i.test(b.innerText));
        if (btn) btn.click();
      })()`,
    });
    await sleep(200);
    const compDoc2 = await cdp.send("DOM.getDocument", { depth: -1 });
    const compInput2 = await cdp.send("DOM.querySelector", {
      nodeId: compDoc2.root.nodeId,
      selector: "input[type='file']",
    });
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: compInput2.nodeId,
      files: [fixtures.unicodePdf],
    });
    await sleep(350);
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /^Compress PDF$/i.test(b.innerText.trim()));
        if (btn) btn.click();
      })()`,
    });
    const compDeadline = Date.now() + 20000;
    let downloadClicked = false;
    while (Date.now() < compDeadline) {
      const clicked = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => /Download/i.test(b.innerText) && !b.disabled);
          if (btn) { btn.click(); return true; }
          return false;
        })()`,
        returnByValue: true,
      });
      if (clicked.result?.value) {
        downloadClicked = true;
        break;
      }
      await sleep(200);
    }
    if (!downloadClicked) throw new Error("Compressed PDF Download button did not appear");
    const compressedPath = await waitForDownload(".pdf");
    const compressedSig = fs.readFileSync(compressedPath).subarray(0, 5).toString("latin1");
    if (compressedSig !== "%PDF-") {
      throw new Error(`Invalid compressed PDF signature: ${compressedSig}`);
    }

    // 4. Mobile viewports acceptance
    const viewports = [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
    ];
    const mobileRoutes = ["/", "/merge-pdf", "/compress-pdf-kb", "/edit-pdf", "/document-studio"];
    const mobileResults = [];
    for (const vp of viewports) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 2,
        mobile: vp.width < 768,
      });
      for (const route of mobileRoutes) {
        await cdp.send("Page.navigate", { url: `${BASE_URL}${route}` });
        await waitForPageReady(cdp);
        await sleep(150);
        const overflow = await cdp.send("Runtime.evaluate", {
          expression: `({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`,
          returnByValue: true,
        });
        const { scrollWidth, clientWidth } = overflow.result.value;
        if (scrollWidth > clientWidth) {
          throw new Error(`Horizontal overflow at ${vp.width}x${vp.height} on ${route}: ${scrollWidth} > ${clientWidth}`);
        }
        mobileResults.push({ viewport: `${vp.width}x${vp.height}`, route, scrollWidth, clientWidth, overflow: false });
      }
    }

    if (consoleErrors.length > 0 || pageExceptions.length > 0 || externalRequests.length > 0) {
      throw new Error(
        `Runtime/Privacy check failed: consoleErrors=${JSON.stringify(consoleErrors)}, pageExceptions=${JSON.stringify(pageExceptions)}, externalRequests=${JSON.stringify(externalRequests)}`
      );
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          toolsAuditedCount: toolRoutesAudited.length,
          batchZipEntries: zipEntries,
          batchManifest: manifest,
          unicodeRecoveryAlert: errEval.result.value,
          compressedUnicodePdfBytes: fs.statSync(compressedPath).size,
          mobileChecksCount: mobileResults.length,
          consoleErrorsCount: consoleErrors.length,
          pageExceptionsCount: pageExceptions.length,
          externalRequestsCount: externalRequests.length,
        },
        null,
        2
      )
    );
  } finally {
    if (cdp) try { cdp.close(); } catch {}
    if (chrome) try { chrome.kill("SIGKILL"); } catch {}
    try { serverProc.kill("SIGKILL"); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

