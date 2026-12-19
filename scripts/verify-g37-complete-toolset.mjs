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
const { Document, Packer, Paragraph, TextRun, HeadingLevel } = require("docx");
const { encryptPDF } = require("@pdfsmaller/pdf-encrypt-lite");

const PORT = Number(process.env.KAGOJKIT_G37_PORT || 3128);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g37-cert");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");
const MODE = process.env.KAGOJKIT_G37_MODE || "all"; // all | chrome | other

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const FIREFOX_PATH = "C:\\Program Files\\Mozilla Firefox\\firefox.exe";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Exact canonical 39 tool IDs/routes from src/config/tools.ts
const CANONICAL_TOOLS = [
  "merge-pdf",
  "split-pdf",
  "extract-pdf-pages",
  "rotate-pdf",
  "delete-pdf-pages",
  "organize-pdf",
  "pdf-metadata-editor",
  "pdf-to-jpg",
  "jpg-to-pdf",
  "protect-pdf",
  "unlock-pdf",
  "watermark-pdf",
  "page-numbers",
  "crop-pdf",
  "sign-pdf",
  "edit-pdf",
  "redact-pdf",
  "fill-pdf-forms",
  "flatten-pdf",
  "pdf-form-creator",
  "compare-pdf",
  "repair-pdf",
  "html-to-pdf",
  "ocr-pdf",
  "pdf-to-word",
  "word-to-pdf",
  "pdf-to-excel",
  "excel-to-pdf",
  "pdf-to-powerpoint",
  "powerpoint-to-pdf",
  "pdf-to-pdfa",
  "resize-image-kb",
  "image-converter",
  "compress-pdf-kb",
  "photo-signature-maker",
  "id-card-combiner",
  "passport-photo-sheet",
  "exam-photo-maker",
  "webp-heic-converter",
];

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

async function buildMinimalXlsx() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
    </Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
    </Relationships>`
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets>
    </workbook>`
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
    </Relationships>`
  );
  zip.file(
    "xl/sharedStrings.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
      <si><t>Item</t></si><si><t>Amount</t></si><si><t>Alpha</t></si><si><t>Beta</t></si>
    </sst>`
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
        <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>120</v></c></row>
        <row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>250</v></c></row>
      </sheetData>
    </worksheet>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

async function buildMinimalPptx() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
      <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
    </Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
    </Relationships>`
  );
  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
      <p:sldSz cx="9144000" cy="6858000"/>
    </p:presentation>`
  );
  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
    </Relationships>`
  );
  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
        <p:grpSpPr/>
        <p:sp>
          <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="457200" y="457200"/><a:ext cx="8229600" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>
          <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2800" b="1"/><a:t>KagojKit G37 Slide 1</a:t></a:r></a:p></p:txBody>
        </p:sp>
      </p:spTree></p:cSld>
    </p:sld>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

async function buildMinimalDocx() {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            text: "KagojKit G37 Word Fixture",
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            children: [
              new TextRun("Deterministic client-side DOCX to PDF verification."),
            ],
          }),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

async function buildFixtures(page) {
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });

  const makePdf = async (pagesText, meta = {}) => {
    const doc = await PDFDocument.create();
    if (meta.title) doc.setTitle(meta.title);
    if (meta.author) doc.setAuthor(meta.author);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    for (const lines of pagesText) {
      const p = doc.addPage([595, 842]);
      let y = 760;
      for (let i = 0; i < lines.length; i++) {
        p.drawText(lines[i], {
          x: 50,
          y,
          size: i === 0 ? 16 : 11,
          font: i === 0 ? bold : font,
          color: rgb(0, 0, 0),
        });
        y -= 24;
      }
    }
    return Buffer.from(await doc.save());
  };

  const pdfA = path.join(FIXTURES_DIR, "sample-a.pdf");
  const pdfB = path.join(FIXTURES_DIR, "sample-b.pdf");
  const pdfTwo = path.join(FIXTURES_DIR, "two-page.pdf");
  const pdfForm = path.join(FIXTURES_DIR, "acroform.pdf");
  const pdfProtected = path.join(FIXTURES_DIR, "protected.pdf");
  const pdfScanned = path.join(FIXTURES_DIR, "scanned.pdf");
  const pdfEmpty = path.join(FIXTURES_DIR, "empty.pdf");
  const pdfCorrupt = path.join(FIXTURES_DIR, "corrupt.pdf");
  const unsupportedFile = path.join(FIXTURES_DIR, "unsupported.xyz");

  fs.writeFileSync(
    pdfA,
    await makePdf(
      [["Sample Document A", "Product    Qty    Price", "WidgetA    12     45.50", "WidgetB     8     19.25"]],
      { title: "Initial Title", author: "KagojKit Tester" }
    )
  );
  fs.writeFileSync(
    pdfB,
    await makePdf([["Sample Document B", "Changed text for PDF comparison.", "ItemC      15     99.00"]])
  );
  fs.writeFileSync(
    pdfTwo,
    await makePdf(
      [
        ["Page One Header", "TableCol1   TableCol2   Value", "Row1        Alpha       100", "Row2        Beta        200"],
        ["Page Two Header", "Second page body content for split, delete, extract, organize."],
      ],
      { title: "Two Page Fixture", author: "Tester" }
    )
  );

  // AcroForm PDF
  const fDoc = await PDFDocument.create();
  const fPage = fDoc.addPage([595, 842]);
  const fFont = await fDoc.embedFont(StandardFonts.Helvetica);
  fPage.drawText("Application Form", { x: 50, y: 760, size: 16, font: fFont });
  const form = fDoc.getForm();
  const nameField = form.createTextField("fullName");
  nameField.setText("Alice");
  nameField.addToPage(fPage, { x: 50, y: 700, width: 220, height: 28 });
  const agreeBox = form.createCheckBox("agree");
  agreeBox.addToPage(fPage, { x: 50, y: 650, width: 18, height: 18 });
  fs.writeFileSync(pdfForm, Buffer.from(await fDoc.save()));

  // Password-protected PDF
  const plainBytes = await makePdf([["Secret Protected PDF", "Unlocked locally in browser."]]);
  const encBytes = await encryptPDF(new Uint8Array(plainBytes), "secret123", "owner456");
  fs.writeFileSync(pdfProtected, Buffer.from(encBytes));

  // Invalid / edge fixtures
  fs.writeFileSync(pdfEmpty, Buffer.alloc(0));
  fs.writeFileSync(pdfCorrupt, Buffer.from("NOT_A_VALID_PDF_FILE_G37"));
  fs.writeFileSync(unsupportedFile, Buffer.from("unsupported payload"));

  // PNG (ASCII + Unicode Bengali)
  const pngAscii = path.join(FIXTURES_DIR, "photo-two.png");
  const pngUnicode = path.join(FIXTURES_DIR, "à¦›à¦¬à¦¿-à¦à¦•.png");
  fs.writeFileSync(pngAscii, makeSolidPng(240, 180, 40, 120, 210));
  fs.writeFileSync(pngUnicode, makeSolidPng(240, 180, 210, 80, 60));

  // Larger PNG for resize-image-kb compression test
  const pngLarge = path.join(FIXTURES_DIR, "large-photo.png");
  fs.writeFileSync(pngLarge, makeSolidPng(600, 450, 100, 150, 200));

  // Real JPEG + scanned PDF generated via browser Canvas
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
  const canvasData = await page.evaluate(() => {
    const makeJpeg = (label, bg) => {
      const c = document.createElement("canvas");
      c.width = 400;
      c.height = 300;
      const g = c.getContext("2d");
      g.fillStyle = bg;
      g.fillRect(0, 0, 400, 300);
      g.fillStyle = "#ffffff";
      g.font = "bold 28px Arial";
      g.fillText(label, 40, 160);
      return c.toDataURL("image/jpeg", 0.92).split(",")[1];
    };
    const makeScanPng = () => {
      const c = document.createElement("canvas");
      c.width = 800;
      c.height = 240;
      const g = c.getContext("2d");
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 800, 240);
      g.fillStyle = "#000000";
      g.font = "bold 44px Arial";
      g.fillText("KAGOJKIT OCR 2026", 60, 140);
      return c.toDataURL("image/png").split(",")[1];
    };
    return {
      jpgA: makeJpeg("PHOTO ONE", "#0f766e"),
      jpgB: makeJpeg("PHOTO TWO", "#1d4ed8"),
      scanPng: makeScanPng(),
    };
  });
  const jpgA = path.join(FIXTURES_DIR, "sample-1.jpg");
  const jpgB = path.join(FIXTURES_DIR, "sample-2.jpg");
  fs.writeFileSync(jpgA, Buffer.from(canvasData.jpgA, "base64"));
  fs.writeFileSync(jpgB, Buffer.from(canvasData.jpgB, "base64"));

  const scanDoc = await PDFDocument.create();
  const scanImg = await scanDoc.embedPng(Buffer.from(canvasData.scanPng, "base64"));
  const sPage = scanDoc.addPage([600, 180]);
  sPage.drawImage(scanImg, { x: 0, y: 0, width: 600, height: 180 });
  fs.writeFileSync(pdfScanned, Buffer.from(await scanDoc.save()));

  // Office fixtures
  const docxPath = path.join(FIXTURES_DIR, "sample.docx");
  const xlsxPath = path.join(FIXTURES_DIR, "sample.xlsx");
  const pptxPath = path.join(FIXTURES_DIR, "sample.pptx");
  const htmlPath = path.join(FIXTURES_DIR, "sample.html");
  fs.writeFileSync(docxPath, await buildMinimalDocx());
  fs.writeFileSync(xlsxPath, await buildMinimalXlsx());
  fs.writeFileSync(pptxPath, await buildMinimalPptx());
  fs.writeFileSync(
    htmlPath,
    `<!doctype html><html><body><h1>KagojKit HTML Test</h1><p>English and à¦¬à¦¾à¦‚à¦²à¦¾ text.</p></body></html>`
  );

  return {
    pdfA,
    pdfB,
    pdfTwo,
    pdfForm,
    pdfProtected,
    pdfScanned,
    pdfEmpty,
    pdfCorrupt,
    unsupportedFile,
    pngAscii,
    pngUnicode,
    pngLarge,
    jpgA,
    jpgB,
    docxPath,
    xlsxPath,
    pptxPath,
    htmlPath,
  };
}

async function waitForHttp(url, timeoutMs = 25000) {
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

async function inspectBuffer(buf, suggestedFilename) {
  const out = { bytes: buf.length, filename: suggestedFilename };
  if (buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    out.kind = "pdf";
    try {
      const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
      out.pages = doc.getPageCount();
      out.encrypted = doc.isEncrypted;
      out.title = doc.getTitle() || null;
      out.author = doc.getAuthor() || null;
    } catch (e) {
      out.pdfParseError = e.message;
    }
    return out;
  }
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    out.kind = "zip";
    try {
      const zip = await JSZip.loadAsync(buf);
      out.entries = Object.keys(zip.files);
      if (out.entries.some((e) => e === "word/document.xml")) out.ooxml = "docx";
      else if (out.entries.some((e) => e === "xl/workbook.xml")) out.ooxml = "xlsx";
      else if (out.entries.some((e) => e === "ppt/presentation.xml")) out.ooxml = "pptx";
    } catch (e) {
      out.zipParseError = e.message;
    }
    return out;
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    out.kind = "jpeg";
    return out;
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    out.kind = "png";
    return out;
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    out.kind = "webp";
    return out;
  }
  out.kind = "other";
  out.headHex = buf.subarray(0, 12).toString("hex");
  return out;
}

async function captureDownload(page, triggerFn, timeoutMs = 20000) {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: timeoutMs }),
    triggerFn(),
  ]);
  const dlPath = await dl.path();
  const buf = fs.readFileSync(dlPath);
  return { filename: dl.suggestedFilename(), buf };
}

async function runChromeCertification(fixtures) {
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    headless: true,
  });
  const result = {
    browser: `Chrome ${browser.version()}`,
    tools: {},
    documentStudio: null,
    errorHandling: {},
    batchQueue: null,
    externalRequests: [],
    nonGetRequests: [],
  };

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });

  // Track object URLs
  await context.addInitScript(() => {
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
    window.__g37Urls = {
      reset: () => {
        created.length = 0;
        revoked.length = 0;
      },
      stats: () => {
        const r = new Set(revoked);
        return {
          created: created.length,
          revoked: revoked.length,
          active: created.filter((u) => !r.has(u)).length,
        };
      },
    };
  });

  const page = await context.newPage();

  const runTool = async (id, fn) => {
    const consoleErrors = [];
    const pageErrors = [];
    const extReqs = [];
    const nonGet = [];
    const onConsole = (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    };
    const onPageErr = (e) => pageErrors.push(String(e));
    const onReq = (req) => {
      const u = req.url();
      if (u.startsWith("blob:") || u.startsWith("data:")) return;
      try {
        const parsed = new URL(u);
        if (parsed.origin !== BASE_URL) {
          extReqs.push(`${req.method()} ${u}`);
          result.externalRequests.push({ tool: id, method: req.method(), url: u });
        }
        if (req.method() !== "GET" && req.method() !== "HEAD") {
          nonGet.push(`${req.method()} ${u}`);
          result.nonGetRequests.push({ tool: id, method: req.method(), url: u });
        }
      } catch {}
    };
    page.on("console", onConsole);
    page.on("pageerror", onPageErr);
    page.on("request", onReq);

    try {
      const res = await page.goto(`${BASE_URL}/${id}`, { waitUntil: "networkidle", timeout: 25000 });
      const httpStatus = res?.status() ?? 0;
      const details = await fn(page);
      const passed =
        httpStatus === 200 &&
        Boolean(details?.ok) &&
        pageErrors.length === 0 &&
        extReqs.length === 0 &&
        nonGet.length === 0;
      result.tools[id] = {
        status: passed ? "PASS" : "FAIL",
        httpStatus,
        ...details,
        consoleErrors,
        pageErrors,
        externalRequests: extReqs.length,
        nonGetRequests: nonGet.length,
      };
      console.log(`[Chrome] ${id}: ${passed ? "PASS" : "FAIL"} (${details?.output?.kind || details?.note || ""})`);
    } catch (err) {
      result.tools[id] = {
        status: "FAIL",
        error: err.message,
        consoleErrors,
        pageErrors,
        externalRequests: extReqs.length,
        nonGetRequests: nonGet.length,
      };
      console.log(`[Chrome] ${id}: FAIL (${err.message.split("\n")[0]})`);
    } finally {
      page.off("console", onConsole);
      page.off("pageerror", onPageErr);
      page.off("request", onReq);
    }
  };

  const clickDownload = async (p, timeoutMs = 25000) => {
    const dlBtn = p.locator("button, a").filter({ hasText: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: timeoutMs });
    const dl = await captureDownload(p, () => dlBtn.click(), 15000);
    return inspectBuffer(dl.buf, dl.filename);
  };

  const clickActionAndDownload = async (p, actionRegex, timeoutMs = 25000) => {
    const btn = p.locator("button").filter({ hasText: actionRegex }).first();
    await btn.waitFor({ state: "visible", timeout: 10000 });
    await btn.click();
    return clickDownload(p, timeoutMs);
  };

  // --- ALL 39 TOOLS ---
  await runTool("merge-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    const output = await clickActionAndDownload(p, /Merge PDF/i);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "sample-a.pdf + sample-b.pdf" };
  });

  await runTool("split-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const output = await clickActionAndDownload(p, /Split PDF|Extract/i);
    return { ok: (output.kind === "zip" && output.entries?.length >= 2) || (output.kind === "pdf" && output.pages >= 1), output, fixture: "two-page.pdf" };
  });

  await runTool("extract-pdf-pages", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const selectAllBtn = p.getByRole("button", { name: /^Select All$/i });
    await selectAllBtn.waitFor({ state: "visible", timeout: 10000 });
    await selectAllBtn.click();
    const btn = p.getByRole("button", { name: /^Extract Pages$/i });
    await btn.waitFor({ state: "visible", timeout: 10000 });
    await btn.click();
    const output = await clickDownload(p);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "two-page.pdf" };
  });

  await runTool("rotate-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    const output = await clickActionAndDownload(p, /Rotate PDF/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("delete-pdf-pages", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const rangeInput = p.locator('input[type="text"], input[placeholder*="page" i], input[placeholder*="1" i]').first();
    if (await rangeInput.isVisible().catch(() => false)) {
      await rangeInput.fill("2");
    }
    const output = await clickActionAndDownload(p, /Delete|Remove/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "two-page.pdf" };
  });

  await runTool("organize-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    await sleep(1000);
    const output = await clickActionAndDownload(p, /Export|Apply|Save|Organize/i);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "two-page.pdf" };
  });

  await runTool("pdf-metadata-editor", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await sleep(700);
    const titleInput = p.locator('input[id*="title" i], input[name*="title" i]').first();
    if (await titleInput.isVisible().catch(() => false)) {
      await titleInput.fill("Certified G37 Title");
    }
    const output = await clickActionAndDownload(p, /Apply|Save|Update/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("pdf-to-jpg", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const output = await clickActionAndDownload(p, /Convert/i, 30000);
    return { ok: output.kind === "jpeg" || (output.kind === "zip" && output.entries?.length >= 2), output, fixture: "two-page.pdf" };
  });

  await runTool("jpg-to-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles([fixtures.jpgA, fixtures.jpgB]);
    const output = await clickActionAndDownload(p, /Convert|Create PDF/i);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "sample-1.jpg + sample-2.jpg" };
  });

  await runTool("protect-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    const pwInputs = p.locator('input[type="password"]');
    const count = await pwInputs.count();
    for (let i = 0; i < count; i++) await pwInputs.nth(i).fill("StrongPass123!");
    const output = await clickActionAndDownload(p, /Protect|Encrypt|Lock/i);
    return { ok: output.kind === "pdf" && output.bytes > 200, output, fixture: "sample-a.pdf" };
  });

  await runTool("unlock-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfProtected);
    const pw = p.locator('input[type="password"]').first();
    await pw.waitFor({ state: "visible", timeout: 10000 });
    await pw.fill("secret123");
    const output = await clickActionAndDownload(p, /Unlock|Decrypt|Remove Password/i);
    return { ok: output.kind === "pdf" && output.pages === 1 && !output.encrypted, output, fixture: "protected.pdf" };
  });

  await runTool("watermark-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await sleep(500);
    const output = await clickActionAndDownload(p, /^Add Watermark$/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("page-numbers", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    await sleep(500);
    const output = await clickActionAndDownload(p, /Add Page Numbers|Apply|Number/i);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "two-page.pdf" };
  });

  await runTool("crop-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    await sleep(800);
    const output = await clickActionAndDownload(p, /Crop PDF|Apply|Export/i);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "two-page.pdf" };
  });

  await runTool("sign-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    const previewImg = p.locator('img[alt="PDF page 1"]').first();
    await previewImg.waitFor({ state: "visible", timeout: 15000 });
    await p.getByRole("tab", { name: /^Type$/i }).click();
    await p.locator("#typed-sig-input").fill("KagojKit Tester");
    await p.getByRole("button", { name: /Use Typed Signature/i }).click();
    await p.getByRole("button", { name: /Place Signature on Page 1/i }).click();
    await sleep(300);
    const signBtn = p.getByRole("button", { name: "Sign & Download PDF" });
    await signBtn.waitFor({ state: "visible", timeout: 10000 });
    const dl = await captureDownload(p, () => signBtn.click(), 20000);
    const output = await inspectBuffer(dl.buf, dl.filename);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("edit-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    const previewImg = p.locator('img[alt="PDF page 1"]').first();
    await previewImg.waitFor({ state: "visible", timeout: 15000 });
    await p.getByRole("button", { name: /Add Text/i }).click();
    const box = await previewImg.boundingBox();
    if (!box) throw new Error("PDF page 1 preview has no bounding box");
    await p.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
    await sleep(300);
    const output = await clickActionAndDownload(p, /^Export Edited PDF$/i, 25000);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("redact-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    const previewImg = p.locator('img[alt="PDF page 1"]').first();
    await previewImg.waitFor({ state: "visible", timeout: 15000 });
    await previewImg.scrollIntoViewIfNeeded();
    await sleep(200);
    const box = await previewImg.boundingBox();
    if (!box) throw new Error("PDF page 1 preview has no bounding box");
    await p.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.15);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.25, { steps: 10 });
    await sleep(150);
    await p.mouse.up();
    await sleep(300);
    const confirmBox = p.locator('input[type="checkbox"]').last();
    await confirmBox.scrollIntoViewIfNeeded();
    await confirmBox.check();
    const output = await clickActionAndDownload(p, /^Apply Permanent Redaction$/i, 25000);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("fill-pdf-forms", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfForm);
    await sleep(800);
    const textField = p.locator('input[type="text"]').first();
    if (await textField.isVisible().catch(() => false)) await textField.fill("Bob Certified");
    const output = await clickActionAndDownload(p, /Save|Export|Apply|Fill/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "acroform.pdf" };
  });

  await runTool("flatten-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfForm);
    await sleep(600);
    const output = await clickActionAndDownload(p, /Flatten/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "acroform.pdf" };
  });

  await runTool("pdf-form-creator", async (p) => {
    const createBtn = p.getByRole("button", { name: "Create Form PDF" });
    await createBtn.waitFor({ state: "visible", timeout: 10000 });
    await createBtn.click();
    const dlBtn = p.getByRole("button", { name: "Download Form PDF" });
    await dlBtn.waitFor({ state: "visible", timeout: 15000 });
    const dl = await captureDownload(p, () => dlBtn.click(), 15000);
    const output = await inspectBuffer(dl.buf, dl.filename);
    const doc = await PDFDocument.load(dl.buf);
    const acroFields = doc.getForm().getFields().length;
    return {
      ok: output.kind === "pdf" && output.pages === 1 && acroFields >= 1,
      output: { ...output, acroFields },
      fixture: "blank AcroForm (1 default field)",
    };
  });

  await runTool("compare-pdf", async (p) => {
    const inputs = p.locator('input[type="file"]');
    const count = await inputs.count();
    if (count >= 2) {
      await inputs.nth(0).setInputFiles(fixtures.pdfA);
      await inputs.nth(1).setInputFiles(fixtures.pdfB);
    } else {
      await inputs.first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    }
    await sleep(600);
    const cmpBtn = p.locator("button").filter({ hasText: /Compare/i }).first();
    if (await cmpBtn.isVisible().catch(() => false)) await cmpBtn.click();
    await p.waitForFunction(
      () => /diff|changed|added|removed|page\s*1|identical|similarity|comparison/i.test(document.body.innerText),
      { timeout: 20000 }
    );
    const bodySnippet = (await p.locator("main").innerText()).slice(0, 300);
    return { ok: true, note: "rendered diff summary", previewText: bodySnippet.replace(/\s+/g, " ").trim(), fixture: "sample-a.pdf vs sample-b.pdf" };
  });

  await runTool("repair-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await sleep(500);
    const output = await clickActionAndDownload(p, /Repair|Recover|Analyze|Fix/i);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("html-to-pdf", async (p) => {
    const ta = p.locator("textarea").first();
    if (await ta.isVisible().catch(() => false)) {
      await ta.fill("<h1>KagojKit G37 HTML Test</h1><p>Client-side PDF conversion verified.</p>");
    } else {
      await p.locator('input[type="file"]').first().setInputFiles(fixtures.htmlPath);
    }
    await sleep(400);
    const output = await clickActionAndDownload(p, /Convert|Generate|Export/i, 25000);
    return { ok: output.kind === "pdf" && output.pages >= 1, output, fixture: "inline HTML snippet" };
  });

  await runTool("ocr-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfScanned);
    await sleep(500);
    const runBtn = p.locator("button").filter({ hasText: /Run OCR|Start OCR|Extract Text|Convert/i }).first();
    await runBtn.waitFor({ state: "visible", timeout: 10000 });
    await runBtn.click();
    const dlBtn = p.locator("button, a").filter({ hasText: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: 60000 });
    const dl = await captureDownload(p, () => dlBtn.click(), 20000);
    const output = await inspectBuffer(dl.buf, dl.filename);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "scanned.pdf" };
  });

  await runTool("pdf-to-word", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const output = await clickActionAndDownload(p, /Convert/i, 30000);
    return { ok: output.kind === "zip" && output.ooxml === "docx", output, fixture: "two-page.pdf" };
  });

  await runTool("word-to-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.docxPath);
    const output = await clickActionAndDownload(p, /Convert/i, 30000);
    return { ok: output.kind === "pdf" && output.pages >= 1, output, fixture: "sample.docx" };
  });

  await runTool("pdf-to-excel", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const output = await clickActionAndDownload(p, /Convert|Extract/i, 30000);
    return { ok: output.kind === "zip" && output.ooxml === "xlsx", output, fixture: "two-page.pdf" };
  });

  await runTool("excel-to-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.xlsxPath);
    const output = await clickActionAndDownload(p, /Convert/i, 30000);
    return { ok: output.kind === "pdf" && output.pages >= 1, output, fixture: "sample.xlsx" };
  });

  await runTool("pdf-to-powerpoint", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const output = await clickActionAndDownload(p, /Convert/i, 30000);
    return { ok: output.kind === "zip" && output.ooxml === "pptx", output, fixture: "two-page.pdf" };
  });

  await runTool("powerpoint-to-pdf", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pptxPath);
    const output = await clickActionAndDownload(p, /Convert/i, 30000);
    return { ok: output.kind === "pdf" && output.pages >= 1, output, fixture: "sample.pptx" };
  });

  await runTool("pdf-to-pdfa", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    const output = await clickActionAndDownload(p, /Generate PDF\/A-Compatible Output/i, 30000);
    return { ok: output.kind === "pdf" && output.pages === 1, output, fixture: "sample-a.pdf" };
  });

  await runTool("resize-image-kb", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pngLarge);
    const output = await clickActionAndDownload(p, /Resize|Compress|Process/i);
    return { ok: output.kind === "jpeg" || output.kind === "png" || output.kind === "webp", output, fixture: "large-photo.png" };
  });

  await runTool("image-converter", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles([fixtures.pngUnicode, fixtures.pngAscii]);
    const output = await clickActionAndDownload(p, /Convert/i, 25000);
    return { ok: output.kind === "zip" && output.entries?.length === 2, output, fixture: "à¦›à¦¬à¦¿-à¦à¦•.png + photo-two.png" };
  });

  await runTool("compress-pdf-kb", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    const output = await clickActionAndDownload(p, /^Compress PDF$/i, 30000);
    return { ok: output.kind === "pdf" && output.pages === 2, output, fixture: "two-page.pdf" };
  });

  await runTool("photo-signature-maker", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.jpgA);
    const output = await clickActionAndDownload(p, /Prepare|Generate|Process|Resize|Create/i, 25000);
    return { ok: output.kind === "jpeg" || output.kind === "png" || output.kind === "webp", output, fixture: "sample-1.jpg" };
  });

  await runTool("id-card-combiner", async (p) => {
    const inputs = p.locator('input[type="file"]');
    const count = await inputs.count();
    if (count >= 2) {
      await inputs.nth(0).setInputFiles(fixtures.jpgA);
      await inputs.nth(1).setInputFiles(fixtures.jpgB);
    } else {
      await inputs.first().setInputFiles([fixtures.jpgA, fixtures.jpgB]);
    }
    const output = await clickActionAndDownload(p, /Combine|Generate|Create/i, 25000);
    return { ok: output.kind === "pdf" || output.kind === "jpeg" || output.kind === "png", output, fixture: "sample-1.jpg + sample-2.jpg" };
  });

  await runTool("passport-photo-sheet", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.jpgA);
    const output = await clickActionAndDownload(p, /Generate|Create|Make/i, 25000);
    return { ok: output.kind === "pdf" || output.kind === "jpeg" || output.kind === "png", output, fixture: "sample-1.jpg" };
  });

  await runTool("exam-photo-maker", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.jpgA);
    const output = await clickActionAndDownload(p, /Generate|Create|Apply|Process|Export/i, 25000);
    return { ok: output.kind === "jpeg" || output.kind === "png" || output.kind === "webp", output, fixture: "sample-1.jpg" };
  });

  await runTool("webp-heic-converter", async (p) => {
    await p.locator('input[type="file"]').first().setInputFiles(fixtures.pngAscii);
    const output = await clickActionAndDownload(p, /Convert/i, 25000);
    return { ok: output.kind === "webp" || output.kind === "jpeg" || output.kind === "png" || output.kind === "zip", output, fixture: "photo-two.png" };
  });

  // --- DOCUMENT STUDIO ---
  try {
    await page.goto(`${BASE_URL}/document-studio`, { waitUntil: "networkidle", timeout: 25000 });
    const hasHeading = await page.locator("h1").first().isVisible();
    const inputCount = await page.locator('input[type="file"]').count();
    if (inputCount > 0) {
      await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
      await sleep(1000);
    }
    let exported = null;
    const exportBtn = page.locator("button").filter({ hasText: /Export PDF|Download PDF|Export/i }).first();
    if (await exportBtn.isVisible().catch(() => false)) {
      await exportBtn.click();
      await sleep(800);
      const dlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
      if (await dlBtn.isVisible().catch(() => false)) {
        const dl = await captureDownload(page, () => dlBtn.click(), 20000);
        exported = await inspectBuffer(dl.buf, dl.filename);
      }
    }
    result.documentStudio = {
      status: hasHeading ? "PASS" : "FAIL",
      hasHeading,
      inputCount,
      exported,
    };
  } catch (e) {
    result.documentStudio = { status: "FAIL", error: e.message };
  }

  // --- ERROR / INVALID INPUT HANDLING ---
  try {
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfEmpty);
    await sleep(400);
    const emptyErr = await pTextAlert(page);

    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.unsupportedFile);
    await sleep(400);
    const unsupErr = await pTextAlert(page);

    await page.goto(`${BASE_URL}/rotate-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfCorrupt);
    await sleep(400);
    const procBtn = page.locator("button").filter({ hasText: /Rotate PDF/i }).first();
    if (await procBtn.isVisible().catch(() => false)) await procBtn.click();
    await sleep(600);
    const corruptErr = await pTextAlert(page);

    result.errorHandling = {
      emptyFileAlert: emptyErr,
      unsupportedFileAlert: unsupErr,
      corruptPdfAlert: corruptErr,
    };
  } catch (e) {
    result.errorHandling = { error: e.message };
  }

  // --- BATCH QUEUE VERIFICATION (on /rotate-pdf) ---
  try {
    await page.goto(`${BASE_URL}/rotate-pdf`, { waitUntil: "networkidle" });
    await page.evaluate(() => window.__g37Urls.reset());
    const batchTab = page.locator("button").filter({ hasText: /Batch/i }).first();
    const hasBatch = await batchTab.isVisible().catch(() => false);
    if (hasBatch) {
      await batchTab.click();
      await sleep(300);
      await page.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfCorrupt, fixtures.pdfB]);
      await sleep(400);
      const startBtn = page.locator("button").filter({ hasText: /Process|Start|Run|Rotate/i }).first();
      await startBtn.click();
      await sleep(2000);
      const zipBtn = page.locator("button, a").filter({ hasText: /Download.*ZIP|Download All/i }).first();
      let zipInfo = null;
      if (await zipBtn.isVisible().catch(() => false)) {
        const dl = await captureDownload(page, () => zipBtn.click(), 15000);
        zipInfo = await inspectBuffer(dl.buf, dl.filename);
      }
      const clearBtn = page.locator("button").filter({ hasText: /Clear/i }).first();
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.click();
        await sleep(300);
      }
      const urlStats = await page.evaluate(() => window.__g37Urls.stats());
      result.batchQueue = {
        status: zipInfo && zipInfo.kind === "zip" && zipInfo.entries?.length === 2 ? "PASS" : "CHECK",
        hasBatch,
        zipInfo,
        urlStats,
      };
    } else {
      result.batchQueue = { status: "NOT_FOUND", hasBatch: false };
    }
  } catch (e) {
    result.batchQueue = { status: "FAIL", error: e.message };
  }

  await browser.close();
  return result;
}

async function pTextAlert(page) {
  const alerts = await page.locator('[role="alert"]').allInnerTexts();
  return alerts.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean).join(" | ");
}

async function runEdgeSmoke(fixtures) {
  if (!fs.existsSync(EDGE_PATH)) return { available: false };
  const browser = await chromium.launch({ executablePath: EDGE_PATH, headless: true });
  const version = `Edge ${browser.version()}`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const extReqs = [];
  const errors = [];
  page.on("request", (req) => {
    const u = req.url();
    if (u.startsWith("blob:") || u.startsWith("data:")) return;
    try {
      if (new URL(u).origin !== BASE_URL) extReqs.push(u);
    } catch {}
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  const checks = {};
  try {
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await page.locator("button").filter({ hasText: /Merge PDF/i }).first().click();
    const dlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: 20000 });
    const dl = await captureDownload(page, () => dlBtn.click(), 15000);
    checks.mergePdf = await inspectBuffer(dl.buf, dl.filename);

    await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pngUnicode, fixtures.pngAscii]);
    await page.locator("button").filter({ hasText: /Convert/i }).first().click();
    const zipBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await zipBtn.waitFor({ state: "visible", timeout: 20000 });
    const zdl = await captureDownload(page, () => zipBtn.click(), 15000);
    checks.imageConverterZip = await inspectBuffer(zdl.buf, zdl.filename);

    await page.goto(`${BASE_URL}/pdf-to-word`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfTwo);
    await page.locator("button").filter({ hasText: /Convert/i }).first().click();
    const wBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await wBtn.waitFor({ state: "visible", timeout: 25000 });
    const wdl = await captureDownload(page, () => wBtn.click(), 15000);
    checks.pdfToWord = await inspectBuffer(wdl.buf, wdl.filename);

    await page.goto(`${BASE_URL}/document-studio`, { waitUntil: "networkidle" });
    checks.documentStudio = { ok: await page.locator("h1").first().isVisible() };
  } finally {
    await browser.close();
  }
  return { available: true, version, checks, externalRequests: extReqs.length, pageErrors: errors };
}

async function runWebkitCompat(fixtures) {
  const browser = await webkit.launch({ headless: true });
  const version = `Playwright WebKit ${browser.version()} (Windows simulation â€” NOT genuine macOS/iOS Safari)`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const extReqs = [];
  const errors = [];
  page.on("request", (req) => {
    const u = req.url();
    if (u.startsWith("blob:") || u.startsWith("data:")) return;
    try {
      if (new URL(u).origin !== BASE_URL) extReqs.push(u);
    } catch {}
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  const checks = {};
  try {
    await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pdfA, fixtures.pdfB]);
    await page.locator("button").filter({ hasText: /Merge PDF/i }).first().click();
    const dlBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await dlBtn.waitFor({ state: "visible", timeout: 20000 });
    const dl = await captureDownload(page, () => dlBtn.click(), 15000);
    checks.mergePdf = await inspectBuffer(dl.buf, dl.filename);

    await page.goto(`${BASE_URL}/rotate-pdf`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles(fixtures.pdfA);
    await page.locator("button").filter({ hasText: /Rotate PDF/i }).first().click();
    const rBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await rBtn.waitFor({ state: "visible", timeout: 20000 });
    const rdl = await captureDownload(page, () => rBtn.click(), 15000);
    checks.rotatePdf = await inspectBuffer(rdl.buf, rdl.filename);

    await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').first().setInputFiles([fixtures.pngUnicode, fixtures.pngAscii]);
    await page.locator("button").filter({ hasText: /Convert/i }).first().click();
    const zBtn = page.locator("button, a").filter({ hasText: /Download/i }).first();
    await zBtn.waitFor({ state: "visible", timeout: 20000 });
    const zdl = await captureDownload(page, () => zBtn.click(), 15000);
    checks.imageConverterZip = await inspectBuffer(zdl.buf, zdl.filename);

    await page.goto(`${BASE_URL}/document-studio`, { waitUntil: "networkidle" });
    checks.documentStudio = { ok: await page.locator("h1").first().isVisible() };

    checks.webpSupport = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 4; c.height = 4;
      return new Promise((r) => c.toBlob((b) => r({ type: b?.type || null, size: b?.size || 0 }), "image/webp", 0.8));
    });
  } finally {
    await browser.close();
  }
  return { available: true, version, checks, externalRequests: extReqs.length, pageErrors: errors };
}

async function runFirefoxCspSmoke() {
  if (!fs.existsSync(FIREFOX_PATH)) return { available: false };
  const profileDir = path.join(WORK_DIR, "ff-profile");
  fs.mkdirSync(profileDir, { recursive: true });
  const bidiPort = 9244;
  const proc = spawn(
    FIREFOX_PATH,
    ["--headless", "--no-remote", `--remote-debugging-port=${bidiPort}`, "--profile", profileDir, "about:blank"],
    { stdio: "ignore" }
  );
  let ws;
  try {
    await waitForHttp(`http://127.0.0.1:${bidiPort}/session`, 15000).catch(() => {});
    let wsUrl = null;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${bidiPort}/json/version`);
        if (res.ok) {
          const j = await res.json();
          if (j.webSocketDebuggerUrl) { wsUrl = j.webSocketDebuggerUrl; break; }
        }
      } catch {}
      await sleep(300);
    }
    if (!wsUrl) wsUrl = `ws://127.0.0.1:${bidiPort}/session`;
    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let id = 0;
    const pending = new Map();
    const cspLogs = [];
    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === "log.entryAdded") {
        const text = msg.params?.text || "";
        if (msg.params?.level === "error" || /Content-Security-Policy|eval/i.test(text)) {
          cspLogs.push(text);
        }
      }
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const myId = ++id;
        pending.set(myId, { resolve, reject });
        ws.send(JSON.stringify({ id: myId, method, params }));
      });
    const sess = await send("session.new", { capabilities: {} });
    const ffVersion = sess?.capabilities?.browserVersion || "unknown";
    await send("session.subscribe", { events: ["log.entryAdded"] });
    const tree = await send("browsingContext.getTree");
    const ctxId = tree.contexts[0].context;

    const routes = ["/", "/merge-pdf", "/pdf-to-jpg", "/image-converter", "/rotate-pdf", "/ocr-pdf", "/document-studio"];
    const routeChecks = {};
    for (const r of routes) {
      await send("browsingContext.navigate", { context: ctxId, url: `${BASE_URL}${r}`, wait: "complete" });
      await sleep(300);
      const evalRes = await send("script.evaluate", {
        expression: `(() => ({ h1: document.querySelector("h1")?.textContent?.trim() || "", len: document.body.innerText.length }))()`,
        target: { context: ctxId },
        awaitPromise: true,
      });
      const vals = Object.fromEntries(evalRes.result.value.map(([k, v]) => [k, v.value]));
      routeChecks[r] = vals;
    }
    return { available: true, version: `Firefox Stable ${ffVersion}`, routeChecks, cspLogs };
  } catch (e) {
    return { available: true, error: e.message };
  } finally {
    try { ws?.close(); } catch {}
    proc.kill();
  }
}

async function main() {
  const server = spawn(
    process.execPath,
    [path.resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORT)],
    { stdio: "ignore" }
  );

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    canonicalToolCount: CANONICAL_TOOLS.length,
    chrome: null,
    edge: null,
    firefox: null,
    webkit: null,
  };

  try {
    await waitForHttp(BASE_URL);
    const fixBrowser = await chromium.launch({
      executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
      headless: true,
    });
    const fixPage = await fixBrowser.newPage();
    const fixtures = await buildFixtures(fixPage);
    await fixBrowser.close();

    if (MODE === "all" || MODE === "chrome") {
      report.chrome = await runChromeCertification(fixtures);
    }
    if (MODE === "all" || MODE === "other") {
      report.edge = await runEdgeSmoke(fixtures);
      report.firefox = await runFirefoxCspSmoke();
      report.webkit = await runWebkitCompat(fixtures);
    }

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), "utf8");
    const passed = Object.values(report.chrome?.tools || {}).filter((t) => t.status === "PASS").length;
    const failed = Object.values(report.chrome?.tools || {}).filter((t) => t.status === "FAIL").length;
    console.log(JSON.stringify({
      canonicalToolCount: report.canonicalToolCount,
      chromePassed: passed,
      chromeFailed: failed,
      documentStudio: report.chrome?.documentStudio,
      batchQueue: report.chrome?.batchQueue,
      errorHandling: report.chrome?.errorHandling,
      edge: report.edge?.available ? { version: report.edge.version, ext: report.edge.externalRequests, errors: report.edge.pageErrors.length } : false,
      firefox: report.firefox?.available ? { version: report.firefox.version, cspLogs: report.firefox.cspLogs?.length ?? report.firefox.error } : false,
      webkit: report.webkit?.available ? { version: report.webkit.version, ext: report.webkit.externalRequests, errors: report.webkit.pageErrors.length } : false,
      resultsPath: RESULTS_PATH,
    }, null, 2));
  } finally {
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
