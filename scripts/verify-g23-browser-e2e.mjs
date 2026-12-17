import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const JSZip = require("jszip");

const PORT = Number(process.env.KAGOJKIT_G23_PORT || 3110);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.KAGOJKIT_CDP_PORT || 9233);
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g23-e2e");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const DOWNLOADS_DIR = path.join(WORK_DIR, "downloads");
const PROFILE_DIR = path.join(WORK_DIR, "chrome-profile");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
for (const dir of [FIXTURES_DIR, DOWNLOADS_DIR, PROFILE_DIR]) {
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

async function waitForServer(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/`);
      if (res.ok) return;
    } catch {}
    await sleep(400);
  }
  throw new Error(`Server not reachable at ${BASE_URL}`);
}

async function buildFixtures() {
  const pdf1 = await PDFDocument.create();
  const font = await pdf1.embedFont(StandardFonts.Helvetica);
  const p1 = pdf1.addPage([595, 842]);
  p1.drawText("KagojKit G.23 Page 1", { x: 50, y: 760, size: 16, font, color: rgb(0, 0, 0) });
  p1.drawText("Item     Qty     Price", { x: 50, y: 720, size: 12, font });
  p1.drawText("Alpha    10      25.00", { x: 50, y: 695, size: 11, font });
  const p2 = pdf1.addPage([595, 842]);
  p2.drawText("KagojKit G.23 Page 2", { x: 50, y: 760, size: 16, font });
  const twoPagePdf = path.join(FIXTURES_DIR, "sample-2page.pdf");
  fs.writeFileSync(twoPagePdf, await pdf1.save());

  const single = await PDFDocument.create();
  const sp = single.addPage([400, 400]);
  sp.drawText("Single Page PDF", { x: 40, y: 340, size: 14, font });
  const singlePdf = path.join(FIXTURES_DIR, "sample-1page.pdf");
  fs.writeFileSync(singlePdf, await single.save());

  const unicodePdf = path.join(FIXTURES_DIR, "বাংলা-নথি.pdf");
  fs.copyFileSync(singlePdf, unicodePdf);

  const formDoc = await PDFDocument.create();
  const fp = formDoc.addPage([400, 400]);
  const form = formDoc.getForm();
  const tf = form.createTextField("full_name");
  tf.setText("Test User");
  tf.addToPage(fp, { x: 40, y: 300, width: 160, height: 24 });
  const formPdf = path.join(FIXTURES_DIR, "form-sample.pdf");
  fs.writeFileSync(formPdf, await formDoc.save());

  const corruptPdf = path.join(FIXTURES_DIR, "corrupted.pdf");
  fs.writeFileSync(corruptPdf, Buffer.from("NOT_A_VALID_PDF"));

  const emptyPdf = path.join(FIXTURES_DIR, "empty.pdf");
  fs.writeFileSync(emptyPdf, Buffer.alloc(0));

  // Minimal 1x1 PNG
  const pngPath = path.join(FIXTURES_DIR, "sample.png");
  fs.writeFileSync(
    pngPath,
    Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x72, 0xb6, 0x0d, 0x24, 0x00, 0x00, 0x00,
      0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0xf8,
      0x0f, 0x00, 0x01, 0x05, 0x01, 0x01, 0xa2, 0x6f, 0x9a, 0x8b, 0x00, 0x00,
      0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ])
  );

  // Minimal valid DOCX
  const docxZip = new JSZip();
  docxZip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  );
  docxZip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  docxZip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>KagojKit G.23 DOCX E2E</w:t></w:r></w:p></w:body></w:document>`
  );
  const docxPath = path.join(FIXTURES_DIR, "sample.docx");
  fs.writeFileSync(docxPath, await docxZip.generateAsync({ type: "nodebuffer" }));

  // Minimal valid XLSX
  const xlsxZip = new JSZip();
  xlsxZip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`
  );
  xlsxZip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  );
  xlsxZip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`
  );
  xlsxZip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
  );
  xlsxZip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Qty</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Pen</t></is></c><c r="B2"><v>5</v></c></row></sheetData></worksheet>`
  );
  const xlsxPath = path.join(FIXTURES_DIR, "sample.xlsx");
  fs.writeFileSync(xlsxPath, await xlsxZip.generateAsync({ type: "nodebuffer" }));

  // Minimal valid PPTX
  const pptxZip = new JSZip();
  pptxZip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`
  );
  pptxZip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`
  );
  pptxZip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`
  );
  pptxZip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`
  );
  pptxZip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>KagojKit G.23 Slide 1</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  );
  const pptxPath = path.join(FIXTURES_DIR, "sample.pptx");
  fs.writeFileSync(pptxPath, await pptxZip.generateAsync({ type: "nodebuffer" }));

  return {
    twoPagePdf,
    singlePdf,
    unicodePdf,
    formPdf,
    corruptPdf,
    emptyPdf,
    pngPath,
    docxPath,
    xlsxPath,
    pptxPath,
  };
}

async function waitForPageReady(cdp) {
  for (let w = 0; w < 30; w += 1) {
    const ready = await cdp.send("Runtime.evaluate", {
      expression: `document.readyState === "complete" && Boolean(document.querySelector('main'))`,
      returnByValue: true,
    });
    if (ready.result?.value) return;
    await sleep(250);
  }
}

async function runWorkflow(cdp, { key, route, files, actionRegex, expectDownload = true, expectAlert = false, clickActionForAlert = false, timeoutMs = 30000 }) {
  const outDir = path.join(DOWNLOADS_DIR, key);
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));

  const netReqs = [];
  const consoleErrors = [];
  const pageExceptions = [];
  let dlGuid = null;
  let dlName = null;
  let dlDone = false;

  const onReq = (p) => netReqs.push(p.request.url);
  const onCon = (p) => {
    if (p.type === "error") consoleErrors.push(p.args.map((a) => a.value ?? a.description).join(" "));
  };
  const onExc = (p) => pageExceptions.push(p.exceptionDetails?.text || "exception");
  const onDlB = (p) => {
    if (p.url && (p.url.startsWith("blob:") || p.url.startsWith("data:")) && p.suggestedFilename) {
      dlGuid = p.guid;
      dlName = p.suggestedFilename;
    }
  };
  const onDlP = (p) => {
    if (p.state === "completed" && (!dlGuid || p.guid === dlGuid)) dlDone = true;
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
    await waitForPageReady(cdp);
    await sleep(600);

    if (files && files.length > 0) {
      const doc = await cdp.send("DOM.getDocument", { depth: -1 });
      const inp = await cdp.send("DOM.querySelector", {
        nodeId: doc.root.nodeId,
        selector: 'input[type="file"]',
      });
      if (!inp?.nodeId) {
        throw new Error(`No file input found on ${route}`);
      }
      await cdp.send("DOM.setFileInputFiles", { nodeId: inp.nodeId, files });
      await sleep(800);
    }

    let alertText = null;
    if (expectAlert) {
      if (clickActionForAlert) {
        await cdp.send("Runtime.evaluate", {
          expression: `(() => {
            const re = ${actionRegex || "/merge|split|rotate|organize|convert|compress|protect|flatten|extract|create|generate|start|apply|pdf\\/a/i"};
            const b = Array.from(document.querySelectorAll('button')).find(
              x => !x.disabled && re.test(x.textContent || '') && !/reset|clear|sample|cancel|remove|close/i.test(x.textContent || '')
            );
            if (b) b.click();
          })()`,
        });
      }
      await sleep(800);
      const alertEval = await cdp.send("Runtime.evaluate", {
        expression: `document.querySelector('[role="alert"]')?.textContent?.trim() || null`,
        returnByValue: true,
      });
      alertText = alertEval.result?.value || null;
    }

    let downloadedFile = null;
    let downloadedBytes = 0;
    let downloadedSig = null;

    if (expectDownload) {
      await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const re = ${actionRegex || "/merge|split|rotate|organize|convert|compress|protect|flatten|extract|create|generate|start|apply|pdf\\/a/i"};
          const b = Array.from(document.querySelectorAll('button')).find(
            x => !x.disabled && re.test(x.textContent || '') && !/reset|clear|sample|cancel|remove|close/i.test(x.textContent || '')
          );
          if (b) b.click();
        })()`,
      });

      const deadline = Date.now() + timeoutMs;
      let clickedDl = false;
      while (Date.now() < deadline && !dlDone) {
        if (!clickedDl) {
          const r = await cdp.send("Runtime.evaluate", {
            expression: `(() => {
              const b = Array.from(document.querySelectorAll('button,a')).find(
                x => !x.disabled && /download/i.test(x.textContent || '') && !/sample/i.test(x.textContent || '')
              );
              if (b) { b.click(); return true; }
              return false;
            })()`,
            returnByValue: true,
          });
          if (r.result?.value) clickedDl = true;
        }
        await sleep(300);
      }

      const outFiles = fs.readdirSync(outDir).filter((f) => !f.endsWith(".crdownload") && !f.endsWith(".crx"));
      const picked = (dlGuid && outFiles.find((f) => f === dlGuid)) || (dlName && outFiles.find((f) => f === dlName)) || outFiles[0] || null;
      if (picked) {
        const full = path.join(outDir, picked);
        const buf = fs.readFileSync(full);
        downloadedFile = dlName || picked;
        downloadedBytes = buf.byteLength;
        downloadedSig = buf.subarray(0, 5).toString("latin1");
      }
    }

    const externalRequests = netReqs.filter(
      (u) => !u.startsWith(BASE_URL) && !u.startsWith("blob:") && !u.startsWith("data:")
    );

    const ok =
      externalRequests.length === 0 &&
      pageExceptions.length === 0 &&
      (!expectDownload || (downloadedBytes > 0 && Boolean(downloadedFile))) &&
      (!expectAlert || Boolean(alertText));

    return {
      key,
      route,
      ok,
      downloadedFile,
      downloadedBytes,
      downloadedSig,
      alertText,
      externalRequests,
      consoleErrors,
      pageExceptions,
    };
  } finally {
    cdp.off("Network.requestWillBeSent", onReq);
    cdp.off("Runtime.consoleAPICalled", onCon);
    cdp.off("Runtime.exceptionThrown", onExc);
    cdp.off("Page.downloadWillBegin", onDlB);
    cdp.off("Page.downloadProgress", onDlP);
  }
}

async function main() {
  const browsers = detectBrowsers();
  if (!browsers.chrome.available) {
    console.error("Chrome not found:", browsers);
    process.exit(1);
  }

  let serverProc = null;
  let serverReachable = false;
  try {
    const res = await fetch(`${BASE_URL}/`);
    if (res.ok) serverReachable = true;
  } catch {}

  if (!serverReachable) {
    const isWin = process.platform === "win32";
    serverProc = spawn(
      isWin ? "cmd.exe" : "npm",
      isWin ? ["/c", `npx next start -p ${PORT}`] : ["run", "start", "--", "-p", String(PORT)],
      { stdio: "ignore", detached: false }
    );
    await waitForServer(30000);
  }

  const fixtures = await buildFixtures();

  const chrome = spawn(
    browsers.chrome.path,
    [
      "--headless=new",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      "--window-size=1365,768",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-component-update",
      "--disable-gpu",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  const report = {
    browsers,
    workflows: [],
    viewports: [],
    pwa: {},
    accessibility: {},
  };

  let cdp;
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

    // 1. Homepage + SmartSearch + Accessibility checks
    await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
    await waitForPageReady(cdp);
    await sleep(600);
    const homeEval = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const title = document.title;
        const skip = document.querySelector('a[href="#main-content"]');
        const search = document.querySelector('#tool-search-input');
        return {
          titleOk: title.includes('KagojKit'),
          hasSkipLink: Boolean(skip),
          hasSearchInput: Boolean(search),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        };
      })()`,
      returnByValue: true,
    });
    report.accessibility.homepage = homeEval.result?.value;

    // Reduced motion emulation check
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    const rmEval = await cdp.send("Runtime.evaluate", {
      expression: `window.matchMedia('(prefers-reduced-motion: reduce)').matches`,
      returnByValue: true,
    });
    report.accessibility.reducedMotionSupported = Boolean(rmEval.result?.value);
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });

    // Build a real JPEG via browser Canvas for /jpg-to-pdf
    const jpgB64 = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const c = document.createElement('canvas');
        c.width = 200; c.height = 120;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#047857'; ctx.fillRect(0, 0, 200, 120);
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      })()`,
      returnByValue: true,
    });
    const jpgPath = path.join(FIXTURES_DIR, "sample.jpg");
    fs.writeFileSync(jpgPath, Buffer.from(jpgB64.result.value, "base64"));

    // 2. PWA & Offline checks
    const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
    const manifestJson = await manifestRes.json();
    // Wait briefly so sw.js install+activate completes
    await sleep(1000);
    const swStatus = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        if (!('serviceWorker' in navigator)) return { supported: false };
        const reg = await navigator.serviceWorker.ready;
        const keys = await caches.keys();
        const cachedUrls = [];
        for (const k of keys) {
          const c = await caches.open(k);
          const reqs = await c.keys();
          for (const r of reqs) cachedUrls.push(new URL(r.url).pathname);
        }
        return { supported: true, activeState: reg.active?.state || null, cacheKeys: keys, cachedUrls };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    report.pwa.manifestName = manifestJson.name;
    report.pwa.manifestIcons = Array.isArray(manifestJson.icons) ? manifestJson.icons.length : 0;
    report.pwa.serviceWorker = swStatus.result?.value;

    // Reload '/' once so the activated SW controls the page, then emulate offline
    await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
    await waitForPageReady(cdp);
    await sleep(500);

    // Emulate offline on both the page target and any service_worker target so sw.js fetch() fails over to /offline
    const allTargets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const swTarget = allTargets.find((t) => t.type === "service_worker");
    let swCdp = null;
    if (swTarget?.webSocketDebuggerUrl) {
      swCdp = new CdpClient(swTarget.webSocketDebuggerUrl);
      await swCdp.connect();
      await swCdp.send("Network.enable");
      await swCdp.send("Network.emulateNetworkConditions", {
        offline: true,
        latency: 0,
        downloadThroughput: 0,
        uploadThroughput: 0,
      });
    }

    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
    await sleep(800);
    const offlineHome = await cdp.send("Runtime.evaluate", {
      expression: `document.title.includes('KagojKit') && document.body.innerText.trim().length > 50`,
      returnByValue: true,
    });
    await cdp.send("Page.navigate", { url: `${BASE_URL}/uncached-g23-route` });
    await sleep(1000);
    const offlineFallback = await cdp.send("Runtime.evaluate", {
      expression: `({
        matched: document.body.innerText.includes('You are currently offline'),
        preview: document.body.innerText.slice(0, 140)
      })`,
      returnByValue: true,
    });
    // Reconnect
    if (swCdp) {
      await swCdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
      swCdp.close();
    }
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp.send("Page.navigate", { url: `${BASE_URL}/merge-pdf` });
    await waitForPageReady(cdp);
    const reconnectedOk = await cdp.send("Runtime.evaluate", {
      expression: `Boolean(document.querySelector('h1')) && !document.body.innerText.includes('You are currently offline')`,
      returnByValue: true,
    });
    report.pwa.offlineCachedHome = Boolean(offlineHome.result?.value);
    report.pwa.offlineFallbackPage = Boolean(offlineFallback.result?.value?.matched);
    report.pwa.offlineFallbackPreview = offlineFallback.result?.value?.preview || null;
    report.pwa.reconnectedOk = Boolean(reconnectedOk.result?.value);

    // 3. Mobile & Desktop Viewport Responsiveness checks
    const viewports = [
      { name: "small-mobile", width: 320, height: 568, mobile: true },
      { name: "standard-mobile", width: 375, height: 812, mobile: true },
      { name: "large-mobile", width: 430, height: 932, mobile: true },
      { name: "tablet", width: 768, height: 1024, mobile: true },
      { name: "desktop", width: 1365, height: 768, mobile: false },
    ];
    for (const vp of viewports) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 2 : 1,
        mobile: vp.mobile,
      });
      for (const route of ["/", "/merge-pdf", "/redact-pdf"]) {
        await cdp.send("Page.navigate", { url: `${BASE_URL}${route}` });
        await waitForPageReady(cdp);
        await sleep(300);
        const vpEval = await cdp.send("Runtime.evaluate", {
          expression: `({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
          })`,
          returnByValue: true,
        });
        report.viewports.push({
          viewport: vp.name,
          size: `${vp.width}x${vp.height}`,
          route,
          ...vpEval.result?.value,
        });
      }
    }
    await cdp.send("Emulation.clearDeviceMetricsOverride");

    // 4. Critical User Workflows (real browser file upload -> processing -> download)
    const workflowCases = [
      { key: "merge-pdf", route: "/merge-pdf", files: [fixtures.singlePdf, fixtures.twoPagePdf] },
      { key: "split-pdf", route: "/split-pdf", files: [fixtures.twoPagePdf] },
      { key: "rotate-pdf", route: "/rotate-pdf", files: [fixtures.singlePdf] },
      { key: "organize-pdf", route: "/organize-pdf", files: [fixtures.twoPagePdf] },
      { key: "pdf-to-jpg", route: "/pdf-to-jpg", files: [fixtures.singlePdf] },
      { key: "jpg-to-pdf", route: "/jpg-to-pdf", files: [jpgPath] },
      { key: "compress-pdf", route: "/compress-pdf-kb", files: [fixtures.twoPagePdf], actionRegex: "/Compress PDF/i" },
      { key: "flatten-pdf", route: "/flatten-pdf", files: [fixtures.formPdf] },
      { key: "pdf-to-word", route: "/pdf-to-word", files: [fixtures.twoPagePdf] },
      { key: "pdf-to-excel", route: "/pdf-to-excel", files: [fixtures.twoPagePdf] },
      { key: "pdf-to-powerpoint", route: "/pdf-to-powerpoint", files: [fixtures.twoPagePdf] },
      { key: "word-to-pdf", route: "/word-to-pdf", files: [fixtures.docxPath] },
      { key: "excel-to-pdf", route: "/excel-to-pdf", files: [fixtures.xlsxPath] },
      { key: "powerpoint-to-pdf", route: "/powerpoint-to-pdf", files: [fixtures.pptxPath] },
      { key: "pdf-to-pdfa", route: "/pdf-to-pdfa", files: [fixtures.singlePdf] },
      { key: "edit-pdf-workspace", route: "/edit-pdf", files: [fixtures.singlePdf], expectDownload: false },
      { key: "sign-pdf-workspace", route: "/sign-pdf", files: [fixtures.singlePdf], expectDownload: false },
      { key: "redact-pdf-workspace", route: "/redact-pdf", files: [fixtures.singlePdf], expectDownload: false },
      { key: "ocr-pdf-workspace", route: "/ocr-pdf", files: [fixtures.singlePdf], expectDownload: false },
      { key: "unicode-filename", route: "/rotate-pdf", files: [fixtures.unicodePdf] },
      { key: "corrupt-pdf-error", route: "/split-pdf", files: [fixtures.corruptPdf], expectDownload: false, expectAlert: true, clickActionForAlert: true },
      { key: "empty-pdf-error", route: "/merge-pdf", files: [fixtures.emptyPdf], expectDownload: false, expectAlert: true },
    ];

    for (const wf of workflowCases) {
      const res = await runWorkflow(cdp, wf);
      report.workflows.push(res);
    }

    console.log(JSON.stringify(report, null, 2));

    const failedWorkflows = report.workflows.filter((w) => !w.ok);
    const overflowViewports = report.viewports.filter((v) => v.overflow);
    if (failedWorkflows.length > 0 || overflowViewports.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (cdp) {
      try {
        cdp.close();
      } catch {}
    }
    try {
      chrome.kill("SIGKILL");
    } catch {}
    if (serverProc) {
      try {
        serverProc.kill("SIGKILL");
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

