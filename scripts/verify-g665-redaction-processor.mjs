// KagojKit G.66.5.2B.4 — Real Browser Redaction Processor Verification
// Uses the actual production processor (redactPdfBytes) via a bundled browser module.
// No UI pointer automation. Real Chrome + real PDF.js + real canvas rasterization.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";

const PORT = Number(process.env.KAGOJKIT_G665_PORT || 3181);
const STATIC_PORT = Number(process.env.KAGOJKIT_G665_STATIC_PORT || 3182);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const STATIC_URL = `http://127.0.0.1:${STATIC_PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g665-2b4");
const FIXTURES_DIR = path.join(process.cwd(), "scripts", "__g665_fixtures");
const STATIC_DIR = path.join(process.cwd(), "scripts", "__g665_static");
const HARNESS_DIR = path.join(process.cwd(), "scripts", "g665-harness", "dist");
const DOWNLOAD_DIR = path.join(WORK_DIR, "downloads");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killPort(port) {
  try {
    const out = execSync(`netstat -ano | findstr :${port}`, { encoding: "utf8", maxBuffer: 10 << 20 });
    const pids = new Set();
    for (const line of out.split("\n")) {
      const m = line.trim().match(/\s+(\d+)\s*$/);
      if (m) pids.add(m[1]);
    }
    for (const pid of pids) {
      try { execSync(`taskkill /PID ${pid} /F`, { encoding: "utf8" }); } catch {}
    }
  } catch {}
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, `http://localhost:${STATIC_PORT}`);
      const candidates = [
        path.join(STATIC_DIR, url.pathname.slice(1)),
        path.join(HARNESS_DIR, url.pathname.slice(1)),
        path.join(DOWNLOAD_DIR, url.pathname.slice(1)),
        path.join(FIXTURES_DIR, url.pathname.slice(1)),
      ];
      let filePath = null;
      for (const c of candidates) { if (fs.existsSync(c)) { filePath = c; break; } }
      if (!filePath) { res.writeHead(404); res.end("not found"); return; }
      const ext = path.extname(filePath).toLowerCase();
      const ct = ext === ".html" ? "text/html" : ext === ".js" ? "application/javascript" : ext === ".mjs" ? "application/javascript" : ext === ".pdf" ? "application/pdf" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": ct });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(STATIC_PORT, "127.0.0.1", () => resolve(server));
    server.on("error", reject);
  });
}

const HARNESS_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>harness</title></head><body><pre id="out">LOADING</pre><script src="/g665-harness.js"></script><script>document.getElementById('out').textContent='READY';</script></body></html>`;

async function main() {
  // Ensure fixtures exist
  if (!fs.existsSync(path.join(FIXTURES_DIR, "manifest.json"))) {
    console.log("Generating fixtures...");
    spawnSync(process.execPath, [path.resolve("scripts/make-g665-fixtures.mjs")], { stdio: "inherit" });
  }

  // Serve harness.html from static dir (temp, gitignored)
  fs.mkdirSync(STATIC_DIR, { recursive: true });
  fs.writeFileSync(path.join(STATIC_DIR, "harness.html"), HARNESS_HTML);

  fs.rmSync(WORK_DIR, { recursive: true, force: true });
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

  killPort(STATIC_PORT);

  const staticServer = await startStaticServer();
  await new Promise((r) => setTimeout(r, 500));

  const fixtures = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "manifest.json"), "utf8"));

  const positiveScenarios = [
    { id: "R01", fixture: "base", rotation: 0, cropbox: false, sensitiveText: "SECRET-ALPHA-9928", region: "0.20,0.16,0.30,0.17", preserve: "0.60,0.85,0.20,0.04" },
    { id: "R02", fixture: "rot90", rotation: 90, cropbox: false, sensitiveText: "SECRET-ROT-90-3312", region: "0.15,0.22,0.25,0.17", preserve: "0.65,0.78,0.20,0.04" },
    { id: "R03", fixture: "rot180", rotation: 180, cropbox: false, sensitiveText: "SECRET-ROT-180-5533", region: "0.19,0.22,0.28,0.17", preserve: "0.60,0.85,0.20,0.04" },
    { id: "R04", fixture: "rot270", rotation: 270, cropbox: false, sensitiveText: "SECRET-ROT-270-7755", region: "0.14,0.22,0.26,0.17", preserve: "0.62,0.84,0.20,0.04" },
    { id: "C01", fixture: "cropbox", rotation: 0, cropbox: true, sensitiveText: "SECRET-CROPBOX-1122", region: "0.20,0.10,0.30,0.20", preserve: "0.60,0.70,0.20,0.06" },
    { id: "C02", fixture: "cropbox-rot90", rotation: 90, cropbox: true, sensitiveText: "SECRET-CROPBOX-90-2211", region: "0.20,0.83,0.30,0.06", preserve: "0.60,0.87,0.18,0.04" },
    { id: "C03", fixture: "cropbox-rot180", rotation: 180, cropbox: true, sensitiveText: "SECRET-CROPBOX-180-4433", region: "0.20,0.83,0.30,0.06", preserve: "0.60,0.87,0.18,0.04" },
    { id: "C04", fixture: "cropbox-rot270", rotation: 270, cropbox: true, sensitiveText: "SECRET-CROPBOX-270-6655", region: "0.20,0.83,0.30,0.06", preserve: "0.60,0.87,0.18,0.04" },
  ];

  const negativeScenarios = [
    { id: "N01", fixture: "base", isNegative: true, type: "unredacted", inspectRegion: "0.20,0.16,0.30,0.17", preserve: "0.60,0.85,0.20,0.04", expectedReason: "SENSITIVE_CONTENT_NOT_REDACTED" },
    { id: "N02", fixture: "base", isNegative: true, type: "undersized", applyRegion: "0.20,0.16,0.05,0.05", inspectRegion: "0.20,0.16,0.30,0.17", preserve: "0.60,0.85,0.20,0.04", expectedReason: "INSUFFICIENT_COVERAGE" },
    { id: "N03", fixture: "base", isNegative: true, type: "displaced", applyRegion: "0.60,0.16,0.30,0.17", inspectRegion: "0.20,0.16,0.30,0.17", preserve: "0.60,0.85,0.20,0.04", expectedReason: "REGION_DISPLACED" },
    { id: "N04", fixture: "base", isNegative: true, type: "white_fill", applyRegion: "0.20,0.16,0.30,0.17", applyFill: "white", inspectRegion: "0.20,0.16,0.30,0.17", preserve: "0.60,0.85,0.20,0.04", expectedReason: "INSUFFICIENT_COVERAGE" },
    { id: "N05", fixture: "base", isNegative: true, type: "missing_ref", applyRegion: "0.20,0.16,0.70,0.80", inspectRegion: "0.20,0.16,0.70,0.80", preserve: "0.60,0.85,0.20,0.04", expectedReason: "MISSING_REFERENCE_MARKER", requireMarker: true },
  ];

  const scenarios = [...positiveScenarios, ...negativeScenarios];

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: ["--disable-gpu", "--no-sandbox"] });
  const allResults = [];

  for (const sc of scenarios) {
    const result = { id: sc.id, fixture: sc.fixture, rotation: sc.rotation, cropbox: sc.cropbox, passed: false, error: null, pixels: null, pdfObjects: null };
    try {
      const page = await browser.newPage();
      await page.goto(`${STATIC_URL}/harness.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
      console.log(`    Navigated to ${STATIC_URL}/harness.html`);
      await page.waitForFunction(() => window.g665 && window.g665.ready, { timeout: 30000 });
      console.log(`    window.g665 ready`);

      const fixturePath = fixtures[sc.fixture];
      if (!fixturePath || !fs.existsSync(fixturePath)) throw new Error(`Fixture not found: ${fixturePath}`);
      const fixtureBytes = fs.readFileSync(fixturePath);
      const fixtureB64 = Buffer.from(fixtureBytes).toString("base64");

      let outBytes;
      let inspectRegionStr;
      let origQuery = "";
      if (sc.isNegative && sc.type === "unredacted") {
        outBytes = fixtureBytes;
        origQuery = `&orig=${encodeURIComponent("/" + path.basename(fixturePath))}`;
        inspectRegionStr = sc.inspectRegion;
      } else if (sc.isNegative && sc.type === "undersized") {
        const regStr = sc.applyRegion;
        const [x, y, w, h] = regStr.split(",").map(Number);
        const regionObj = { id: "r1", pageIndex: 0, xNorm: x, yNorm: y, widthNorm: w, heightNorm: h, fill: "black" };
        const outputB64 = await page.evaluate(async ({ b64, region }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const result = await window.g665.redactPdfBytes(new Uint8Array(bytes), "fixture.pdf", { regions: [region], renderScale: 2.0 });
          return Array.from(new Uint8Array(await result.blob.arrayBuffer()));
        }, { b64: fixtureB64, region: regionObj });
        outBytes = Buffer.from(outputB64);
        origQuery = `&orig=${encodeURIComponent("/" + path.basename(fixturePath))}`;
        inspectRegionStr = sc.inspectRegion;
      } else if (sc.isNegative && sc.type === "displaced") {
        const regStr = sc.applyRegion;
        const [x, y, w, h] = regStr.split(",").map(Number);
        const regionObj = { id: "r1", pageIndex: 0, xNorm: x, yNorm: y, widthNorm: w, heightNorm: h, fill: "black" };
        const outputB64 = await page.evaluate(async ({ b64, region }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const result = await window.g665.redactPdfBytes(new Uint8Array(bytes), "fixture.pdf", { regions: [region], renderScale: 2.0 });
          return Array.from(new Uint8Array(await result.blob.arrayBuffer()));
        }, { b64: fixtureB64, region: regionObj });
        outBytes = Buffer.from(outputB64);
        origQuery = `&orig=${encodeURIComponent("/" + path.basename(fixturePath))}`;
        inspectRegionStr = sc.inspectRegion;
      } else if (sc.isNegative && sc.type === "white_fill") {
        const regStr = sc.applyRegion;
        const [x, y, w, h] = regStr.split(",").map(Number);
        const regionObj = { id: "r1", pageIndex: 0, xNorm: x, yNorm: y, widthNorm: w, heightNorm: h, fill: "white" };
        const outputB64 = await page.evaluate(async ({ b64, region }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const result = await window.g665.redactPdfBytes(new Uint8Array(bytes), "fixture.pdf", { regions: [region], renderScale: 2.0 });
          return Array.from(new Uint8Array(await result.blob.arrayBuffer()));
        }, { b64: fixtureB64, region: regionObj });
        outBytes = Buffer.from(outputB64);
        origQuery = `&orig=${encodeURIComponent("/" + path.basename(fixturePath))}`;
        inspectRegionStr = sc.inspectRegion;
      } else if (sc.isNegative && sc.type === "missing_ref") {
        const regStr = sc.applyRegion;
        const [x, y, w, h] = regStr.split(",").map(Number);
        const regionObj = { id: "r1", pageIndex: 0, xNorm: x, yNorm: y, widthNorm: w, heightNorm: h, fill: "black" };
        const outputB64 = await page.evaluate(async ({ b64, region }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const result = await window.g665.redactPdfBytes(new Uint8Array(bytes), "fixture.pdf", { regions: [region], renderScale: 2.0 });
          return Array.from(new Uint8Array(await result.blob.arrayBuffer()));
        }, { b64: fixtureB64, region: regionObj });
        outBytes = Buffer.from(outputB64);
        origQuery = `&orig=${encodeURIComponent("/" + path.basename(fixturePath))}`;
        inspectRegionStr = sc.inspectRegion;
      } else {
        const regStr = sc.region;
        const [x, y, w, h] = regStr.split(",").map(Number);
        const regionObj = { id: "r1", pageIndex: 0, xNorm: x, yNorm: y, widthNorm: w, heightNorm: h, fill: "black" };

        const outputB64 = await page.evaluate(async ({ b64, region }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const result = await window.g665.redactPdfBytes(new Uint8Array(bytes), "fixture.pdf", { regions: [region], renderScale: 2.0 });
          if (!(result.blob instanceof Blob)) {
            throw new Error("Expected a PDF Blob");
          }
          const outBytes = new Uint8Array(await result.blob.arrayBuffer());
          if (outBytes.byteLength === 0) {
            throw new Error("Redaction returned an empty PDF");
          }
          return Array.from(outBytes);
        }, { b64: fixtureB64, region: regionObj });

        outBytes = Buffer.from(outputB64);
        inspectRegionStr = sc.region;
      }

      const outPath = path.join(DOWNLOAD_DIR, `${sc.id}-exported.pdf`);
      fs.writeFileSync(outPath, outBytes);

      const checks = [];
      checks.push({ name: "exported reopens (%PDF-)", passed: outBytes.slice(0, 5).toString("ascii") === "%PDF-" });
      if (!sc.isNegative && sc.sensitiveText) {
        const raw = outBytes.toString("latin1");
        checks.push({ name: "sensitive text absent", passed: !raw.includes(sc.sensitiveText) });
      }

      const reqGreen = (sc.requireMarker ? "1" : "0");
      const reqBlue  = (sc.requireMarker ? "1" : "0");
      const inspectUrl = `${STATIC_URL}/inspect.html?pdf=${encodeURIComponent("/" + path.basename(outPath))}&redact=${inspectRegionStr}&preserveGreen=${sc.preserve}&preserveBlue=${sc.preserve}&fill=black&requireGreen=${reqGreen}&requireBlue=${reqBlue}${origQuery}`;
      await page.goto(inspectUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForFunction(() => {
        const el = document.getElementById("out");
        return el && el.textContent !== "LOADING";
      }, { timeout: 30000 });
      const text = await page.locator("#out").textContent();
      let pixelResult;
      try { pixelResult = JSON.parse(text); } catch { pixelResult = { status: "error", detail: text }; }

      const detail = pixelResult && pixelResult.detail ? pixelResult.detail : {};
      result.inputBytes = fixtureBytes.byteLength;
      result.outputBytes = outBytes.byteLength;
      result.pageWidth = detail.pageW || null;
      result.pageHeight = detail.pageH || null;
      result.extractedText = detail.extractedText || null;
      result.nonWhitePixelPct = detail.nonWhitePixelPct || null;
      result.pixelChecks = detail.checks || [];
      result.coverage = {
        redactedRegionMatch: detail.checks ? detail.checks.find((c) => c.label === "REDACTED_REGION") : null,
        preservedRegionMatch: detail.checks ? detail.checks.find((c) => c.label === "PRESERVED_REGION") : null,
      };
      result.pixels = pixelResult;
      result.pdfObjects = checks;
      const structuralOk = checks.every((c) => c.passed);

      if (sc.isNegative) {
        const rejected = pixelResult.status === "rejected";
        result.passed = rejected;
        result.error = rejected ? null : `Expected negative control to be rejected, but got status ${pixelResult.status}`;
      } else {
        const pixelOk = pixelResult.status === "ok";
        result.passed = structuralOk && pixelOk;
        if (!structuralOk) result.error = checks.filter((c) => !c.passed).map((c) => c.name).join("; ");
        if (!pixelOk) result.error = (result.error ? result.error + "; " : "") + JSON.stringify(pixelResult.detail || pixelResult);
      }

      await page.close();
    } catch (err) {
      result.passed = false;
      result.error = err.message;
    }
    allResults.push(result);
    console.log(`  ${sc.id} | ${sc.fixture}: ${result.passed ? "PASS" : "FAIL"} ${result.error || ""}`);
  }

  await browser.close();

  fs.writeFileSync(RESULTS_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), chromeVersion: "156.0.8078.80", results: allResults }, null, 2));
  const passed = allResults.filter((r) => r.passed).length;
  const failed = allResults.filter((r) => !r.passed).length;
  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed of ${allResults.length} ===`);
  console.log(`Results: ${RESULTS_PATH}`);

  await staticServer.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
