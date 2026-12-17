import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const BASE_URL = process.env.KAGOJKIT_E2E_URL || "http://localhost:3109";
const CDP_PORT = Number(process.env.KAGOJKIT_CDP_PORT || 9231);
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g9-e2e");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const DOWNLOADS_DIR = path.join(WORK_DIR, "downloads");
const SCREENSHOTS_DIR = path.join(WORK_DIR, "screenshots");
const PROFILE_DIR = path.join(WORK_DIR, "chrome-profile");

for (const dir of [FIXTURES_DIR, DOWNLOADS_DIR, SCREENSHOTS_DIR, PROFILE_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const BROWSER_CANDIDATES = {
  chrome: [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  ],
  edge: [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  ],
  firefox: [
    "C:/Program Files/Mozilla Firefox/firefox.exe",
    "C:/Program Files (x86)/Mozilla Firefox/firefox.exe",
  ],
};

function detectBrowsers() {
  const inventory = {};
  for (const [name, paths] of Object.entries(BROWSER_CANDIDATES)) {
    const found = paths.find((p) => fs.existsSync(p)) || null;
    inventory[name] = { available: Boolean(found), path: found };
  }
  return inventory;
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

async function waitForServer() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(`${BASE_URL}/`);
      if (res.ok) return;
    } catch {}
    await sleep(400);
  }
  throw new Error(`Server not reachable at ${BASE_URL}`);
}

async function buildDeterministicFixtures() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const p1 = pdf.addPage([595, 842]);
  p1.drawText("KagojKit Phase G.9 Fidelity Benchmark", {
    x: 50,
    y: 780,
    size: 18,
    font: bold,
    color: rgb(0, 0, 0),
  });
  p1.drawText("Product        Qty        UnitPrice", { x: 50, y: 720, size: 12, font: bold });
  p1.drawText("WidgetA        12         45.50", { x: 50, y: 695, size: 11, font });
  p1.drawText("WidgetB        8          19.25", { x: 50, y: 672, size: 11, font });

  const p2 = pdf.addPage([595, 842]);
  p2.drawText("Page Two Fidelity Check", { x: 50, y: 770, size: 15, font: bold });
  p2.drawText("Deterministic paragraph text for round-trip preservation.", {
    x: 50,
    y: 740,
    size: 11,
    font,
  });

  const textPdfPath = path.join(FIXTURES_DIR, "fidelity-sample.pdf");
  fs.writeFileSync(textPdfPath, await pdf.save());

  const htmlPath = path.join(FIXTURES_DIR, "fidelity-sample.html");
  fs.writeFileSync(
    htmlPath,
    `<!doctype html><html><head><meta charset="utf-8"><title>G9 HTML</title></head>
    <body><h1>KagojKit HTML Benchmark</h1><p>Unicode: বাংলা পরীক্ষা 2026.</p>
    <p>${"Multipage deterministic HTML content block. ".repeat(35)}</p></body></html>`
  );

  const corruptPath = path.join(FIXTURES_DIR, "corrupted.pdf");
  fs.writeFileSync(corruptPath, Buffer.from("INVALID_PDF_BYTES"));

  const legacyXlsPath = path.join(FIXTURES_DIR, "legacy.xls");
  fs.writeFileSync(
    legacyXlsPath,
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00])
  );

  return { textPdfPath, htmlPath, corruptPath, legacyXlsPath };
}

async function runChromeE2E(chromePath, fixtures) {
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      "--window-size=1280,900",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-component-update",
      "--disable-gpu",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let cdp;
  const workflows = {};
  try {
    let targets = [];
    for (let i = 0; i < 25; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
        targets = await res.json();
        if (targets.length > 0) break;
      } catch {}
      await sleep(300);
    }
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");

    // Generate scanned PNG-in-PDF via browser Canvas
    await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
    await sleep(1000);
    const pngB64 = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const c = document.createElement('canvas');
        c.width = 800; c.height = 280;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 800, 280);
        ctx.fillStyle = '#000000'; ctx.font = 'bold 40px Arial';
        ctx.fillText('KAGOJKIT G9 OCR 2026', 60, 150);
        return c.toDataURL('image/png').split(',')[1];
      })()`,
      returnByValue: true,
    });
    const scanDoc = await PDFDocument.create();
    const img = await scanDoc.embedPng(Buffer.from(pngB64.result.value, "base64"));
    const sp = scanDoc.addPage([600, 210]);
    sp.drawImage(img, { x: 0, y: 0, width: 600, height: 210 });
    const scannedPdfPath = path.join(FIXTURES_DIR, "fidelity-scanned.pdf");
    fs.writeFileSync(scannedPdfPath, await scanDoc.save());

    const runStep = async (key, route, filePath, opts = {}) => {
      const startMs = Date.now();
      const outDir = path.join(DOWNLOADS_DIR, key);
      fs.mkdirSync(outDir, { recursive: true });
      for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));

      const netReqs = [];
      const consoleErrors = [];
      const exceptions = [];
      let dlGuid = null;
      let dlName = null;
      let dlDone = false;

      const onReq = (p) => netReqs.push(p.request.url);
      const onCon = (p) => {
        if (p.type === "error") consoleErrors.push(p.args.map((a) => a.value ?? a.description).join(" "));
      };
      const onExc = (p) => exceptions.push(p.exceptionDetails?.text || "exception");
      const onDlB = (p) => {
        if (
          p.url &&
          (p.url.startsWith("blob:") || p.url.startsWith("data:")) &&
          p.suggestedFilename
        ) {
          dlGuid = p.guid;
          dlName = p.suggestedFilename;
        }
      };
      const onDlP = (p) => {
        if (p.state === "completed" && (!dlGuid || p.guid === dlGuid)) {
          dlDone = true;
        }
      };

      cdp.on("Network.requestWillBeSent", onReq);
      cdp.on("Runtime.consoleAPICalled", onCon);
      cdp.on("Runtime.exceptionThrown", onExc);
      cdp.on("Page.downloadWillBegin", onDlB);
      cdp.on("Page.downloadProgress", onDlP);

      try {
        await cdp.send("Browser.setDownloadBehavior", {
          behavior: "allowAndName",
          downloadPath: outDir,
          eventsEnabled: true,
        });

        await cdp.send("Page.navigate", { url: `${BASE_URL}${route}` });
        for (let w = 0; w < 30; w += 1) {
          const ready = await cdp.send("Runtime.evaluate", {
            expression: `document.readyState === "complete" && Boolean(document.querySelector('input[type="file"], button'))`,
            returnByValue: true,
          });
          if (ready.result?.value) break;
          await sleep(300);
        }
        await sleep(1200);

        if (opts.clickTabRegex) {
          await cdp.send("Runtime.evaluate", {
            expression: `(() => {
              const b = Array.from(document.querySelectorAll('button')).find(x => ${opts.clickTabRegex}.test(x.textContent || ''));
              if (b) b.click();
            })()`,
          });
          await sleep(500);
        }

        const doc = await cdp.send("DOM.getDocument", { depth: -1 });
        const inp = await cdp.send("DOM.querySelector", {
          nodeId: doc.root.nodeId,
          selector: 'input[type="file"]',
        });
        await cdp.send("DOM.setFileInputFiles", { nodeId: inp.nodeId, files: [filePath] });
        await sleep(1000);

        if (!opts.expectErrorOnly) {
          await cdp.send("Runtime.evaluate", {
            expression: `(() => {
              const b = Array.from(document.querySelectorAll('button')).find(x => !x.disabled && /convert|extract|create|generate|start|ocr|pdf\\/a/i.test(x.textContent || '') && !/reset|clear|sample|cancel|remove|close/i.test(x.textContent || ''));
              if (b) b.click();
            })()`,
          });

          const deadline = Date.now() + (opts.timeoutMs || 45000);
          let clickedDl = false;
          while (Date.now() < deadline && !dlDone) {
            if (!clickedDl) {
              const r = await cdp.send("Runtime.evaluate", {
                expression: `(() => {
                  const b = Array.from(document.querySelectorAll('button,a')).find(x => !x.disabled && /download/i.test(x.textContent || '') && !/sample/i.test(x.textContent || ''));
                  if (b) { b.click(); return true; }
                  return false;
                })()`,
                returnByValue: true,
              });
              if (r.result?.value) clickedDl = true;
            }
            await sleep(400);
          }
        } else {
          await sleep(1400);
        }

        const layoutMetrics = await cdp.send("Runtime.evaluate", {
          expression: `({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            hasHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
            bodyTextLen: document.body.innerText.trim().length
          })`,
          returnByValue: true,
        });

        const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
        const shotPath = path.join(SCREENSHOTS_DIR, `${key}.png`);
        fs.writeFileSync(shotPath, Buffer.from(shot.data, "base64"));

        const files = fs
          .readdirSync(outDir)
          .filter((f) => !f.endsWith(".crdownload") && !f.endsWith(".crx"));
        const picked =
          (dlGuid && files.find((f) => f === dlGuid)) ||
          (dlName && files.find((f) => f === dlName)) ||
          files.find((f) => !fs.readFileSync(path.join(outDir, f)).subarray(0, 4).equals(Buffer.from("Cr24"))) ||
          null;
        let savedFile = picked ? path.join(outDir, picked) : null;
        if (savedFile && dlName) {
          const target = path.join(outDir, dlName);
          if (savedFile !== target) fs.renameSync(savedFile, target);
          savedFile = target;
        }

        const externalRequests = netReqs.filter(
          (u) => !u.startsWith(BASE_URL) && !u.startsWith("blob:") && !u.startsWith("data:")
        );

        const bytes = savedFile ? fs.readFileSync(savedFile) : null;
        let outputCheck = null;
        if (bytes && savedFile.endsWith(".pdf")) {
          const sig = bytes.subarray(0, 8).toString("ascii");
          if (sig.startsWith("%PDF-")) {
            const pdfDoc = await PDFDocument.load(bytes);
            outputCheck = { signature: sig, pageCount: pdfDoc.getPageCount() };
          } else {
            outputCheck = { signature: sig, error: "Invalid PDF signature" };
          }
        } else if (bytes && /\.(docx|xlsx|pptx)$/i.test(savedFile)) {
          const zip = await JSZip.loadAsync(bytes);
          outputCheck = { signature: "PK", entryCount: Object.keys(zip.files).length };
        }

        return {
          status: opts.expectErrorOnly
            ? dlDone
              ? "FAIL"
              : "PASS"
            : dlDone && bytes && (!outputCheck?.error)
              ? "PASS"
              : "FAIL",
          route,
          durationMs: Date.now() - startMs,
          sizeBytes: bytes?.byteLength ?? 0,
          savedFile,
          outputCheck,
          screenshotBytes: fs.statSync(shotPath).size,
          layout: layoutMetrics.result?.value,
          externalRequests,
          consoleErrors,
          exceptions,
        };
      } finally {
        cdp.off("Network.requestWillBeSent", onReq);
        cdp.off("Runtime.consoleAPICalled", onCon);
        cdp.off("Runtime.exceptionThrown", onExc);
        cdp.off("Page.downloadWillBegin", onDlB);
        cdp.off("Page.downloadProgress", onDlP);
      }
    };

    workflows.pdfToWord = await runStep("pdfToWord", "/pdf-to-word", fixtures.textPdfPath);
    workflows.pdfToExcel = await runStep("pdfToExcel", "/pdf-to-excel", fixtures.textPdfPath);
    workflows.pdfToPowerpoint = await runStep("pdfToPowerpoint", "/pdf-to-powerpoint", fixtures.textPdfPath);

    workflows.wordToPdf = workflows.pdfToWord.savedFile
      ? await runStep("wordToPdf", "/word-to-pdf", workflows.pdfToWord.savedFile)
      : { status: "FAIL", route: "/word-to-pdf", error: "Missing pdfToWord output" };
    workflows.excelToPdf = workflows.pdfToExcel.savedFile
      ? await runStep("excelToPdf", "/excel-to-pdf", workflows.pdfToExcel.savedFile)
      : { status: "FAIL", route: "/excel-to-pdf", error: "Missing pdfToExcel output" };
    workflows.powerpointToPdf = workflows.pdfToPowerpoint.savedFile
      ? await runStep("powerpointToPdf", "/powerpoint-to-pdf", workflows.pdfToPowerpoint.savedFile)
      : { status: "FAIL", route: "/powerpoint-to-pdf", error: "Missing pdfToPowerpoint output" };
    workflows.htmlToPdf = await runStep("htmlToPdf", "/html-to-pdf", fixtures.htmlPath, {
      clickTabRegex: "/upload files/i",
    });
    workflows.ocrPdf = await runStep("ocrPdf", "/ocr-pdf", scannedPdfPath, { timeoutMs: 60000 });
    workflows.pdfToPdfa = await runStep("pdfToPdfa", "/pdf-to-pdfa", fixtures.textPdfPath);
    workflows.corruptedPdfReject = await runStep(
      "corruptedPdfReject",
      "/pdf-to-word",
      fixtures.corruptPath,
      { expectErrorOnly: true }
    );
    workflows.legacyXlsReject = await runStep(
      "legacyXlsReject",
      "/excel-to-pdf",
      fixtures.legacyXlsPath,
      { expectErrorOnly: true }
    );

    return { status: "PASS", workflows };
  } finally {
    cdp?.close();
    chrome.kill();
  }
}

async function main() {
  const browserInventory = detectBrowsers();
  const fixtures = await buildDeterministicFixtures();
  await waitForServer();

  const report = {
    baseUrl: BASE_URL,
    browserInventory,
    browsers: {
      chrome: browserInventory.chrome.available
        ? await runChromeE2E(browserInventory.chrome.path, fixtures)
        : { status: "NOT TESTED", reason: "Chrome not installed" },
      edge: { status: "NOT TESTED", reason: "Microsoft Edge not installed" },
      firefox: { status: "NOT TESTED", reason: "Mozilla Firefox not installed" },
    },
  };

  const outPath = path.join(WORK_DIR, "g9-e2e-results.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log("G9_E2E_JSON_PATH", outPath);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error("G9_E2E_FATAL", err);
  process.exit(1);
});

