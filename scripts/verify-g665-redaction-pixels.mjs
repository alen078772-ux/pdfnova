// KagojKit G.66.5.2B — Real Browser Redaction Pixel Verification
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";

const PORT = Number(process.env.KAGOJKIT_G665_PORT || 3161);
const STATIC_PORT = Number(process.env.KAGOJKIT_G665_STATIC_PORT || 3162);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const STATIC_URL = `http://127.0.0.1:${STATIC_PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g665-2b");
const FIXTURES_DIR = path.join(process.cwd(), "scripts", "__g665_fixtures");
const STATIC_DIR = path.join(process.cwd(), "scripts", "__g665_static");
const DOWNLOAD_DIR = path.join(WORK_DIR, "downloads");
const RESULTS_PATH = path.join(WORK_DIR, "results.json");

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const FIXTURES = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "manifest.json"), "utf8"));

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
      try { execSync(`taskkill //PID ${pid} //F`, { encoding: "utf8" }); } catch {}
    }
  } catch {}
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, `http://localhost:${STATIC_PORT}`);
      let filePath = path.join(STATIC_DIR, url.pathname.slice(1));
      if (!fs.existsSync(filePath)) {
        filePath = path.join(DOWNLOAD_DIR, url.pathname.slice(1));
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const ct = ext === ".html" ? "text/html" : ext === ".mjs" ? "application/javascript" : ext === ".pdf" ? "application/pdf" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": ct });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(STATIC_PORT, "127.0.0.1", () => resolve(server));
    server.on("error", reject);
  });
}

function startNextServer() {
  return new Promise((resolve, reject) => {
    const server = spawn(
      process.execPath,
      [path.resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORT)],
      { stdio: "ignore" }
    );
    let resolved = false;
    const tryResolve = async () => {
      for (let i = 0; i < 120; i += 1) {
        if (resolved) return;
        try {
          const r = await fetch(`${BASE_URL}/`);
          if (r.ok) { resolved = true; resolve(server); return; }
        } catch {}
        await sleep(250);
      }
      if (!resolved) reject(new Error("Next server did not become ready"));
    };
    tryResolve();
    return server;
  });
}

// -------- helpers --------


async function waitForTextContent(page, selector, substr, timeout = 40000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const el = page.locator(selector).first();
      if ((await el.count()) > 0) {
        const val = await el.textContent();
        if (val && val.includes(substr)) return val;
      }
    } catch {}
    await sleep(100);
  }
  throw new Error(`Text "${substr}" not found in ${selector}`);
}

async function stageBoundingBox(page) {
  let lastErr = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      const candidates = page.locator('div:has(img[alt="PDF page 1"])');
      const count = await candidates.count();
      if (count === 0) throw new Error("stage not found");
      for (let idx = 0; idx < count; idx++) {
        const stage = candidates.nth(idx);
        const box = await stage.boundingBox();
        if (box && box.width > 0 && box.height > 0) return { stage, box };
      }
      throw new Error("stage bounding box empty");
    } catch (err) {
      lastErr = err;
      await sleep(200);
    }
  }
  throw lastErr || new Error("stage not found");
}

async function drawRegion(page, xNorm, yNorm, wNorm, hNorm) {
  const { box } = await stageBoundingBox(page);
  const x1 = box.x + xNorm * box.width;
  const y1 = box.y + yNorm * box.height;
  const x2 = box.x + (xNorm + wNorm) * box.width;
  const y2 = box.y + (yNorm + hNorm) * box.height;

  const stageLocator = page.locator('div:has(img[alt="PDF page 1"])').first();
  const stageHandle = await stageLocator.elementHandle();
  await page.evaluate(({ el, x1, y1, x2, y2 }) => {
    const down = new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, pointerId: 1, clientX: x1, clientY: y1, view: window, isPrimary: true,
    });
    el.dispatchEvent(down);
    const move = new PointerEvent("pointermove", {
      bubbles: true, cancelable: true, pointerId: 1, clientX: x2, clientY: y2, view: window, isPrimary: true,
    });
    el.dispatchEvent(move);
    const up = new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, pointerId: 1, clientX: x2, clientY: y2, view: window, isPrimary: true,
    });
    el.dispatchEvent(up);
  }, { el: stageHandle, x1, y1, x2, y2 });
  await sleep(1500);
  const regionCount = await page.locator('[role="button"][aria-label*="Redaction region"]').count();
  return regionCount;
}

async function uploadFile(page, filePath) {
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles(filePath);
  // Wait for the page preview / stage to render (upload processed)
  await stageBoundingBox(page);
  await sleep(1500);
}

async function applyRedaction(page) {
  const checkbox = page.locator('input[type="checkbox"]').first();
  await checkbox.check();

  const applyBtn = page.locator('button:has-text("Apply Permanent Redaction")').first();
  await applyBtn.click();

  await waitForTextContent(page, ".text-destructive, .text-success, [class*='ProcessingStatus'], p", "Redacted PDF verified", 90000);
  await sleep(1000);
}

async function downloadExported(page, fixtureName) {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 45000 }),
    page.locator('button:has-text("Download Redacted PDF")').first().click(),
  ]);
  const dlPath = await dl.path();
  const outPath = path.join(DOWNLOAD_DIR, `${fixtureName}-exported.pdf`);
  fs.copyFileSync(dlPath, outPath);
  return outPath;
}

// -------- pixel inspection --------

async function inspectPixels(page, pdfUrl, params) {
  const qs = new URLSearchParams(params).toString();
  const inspectUrl = `${STATIC_URL}/inspect.html?${qs}`;
  await page.goto(inspectUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => {
    const el = document.getElementById("out");
    return el && el.textContent !== "LOADING";
  }, { timeout: 30000 });
  const text = await page.locator("#out").textContent();
  try {
    return JSON.parse(text);
  } catch {
    return { status: "error", detail: text };
  }
}

// -------- scenario runner --------

async function runScenario(browserType, browserName, fixture, scenario) {
  const browser = await browserType.launch({
    headless: true,
    ...(browserName === "Chrome" || browserName === "Edge"
      ? { executablePath: browserName === "Chrome" ? CHROME_PATH : EDGE_PATH, args: ["--disable-gpu", "--no-sandbox"] }
      : { args: ["--disable-gpu"] }),
  });
  const page = await browser.newPage();
  const consoleErrs = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrs.push(m.text()); });
  page.on("pageerror", (e) => consoleErrs.push(`PAGE: ${e.message}`));

  const result = {
    browser: browserName,
    fixture,
    scenario: scenario.name,
    passed: false,
    error: null,
    pixels: null,
    pdfObjects: null,
    exportedPath: null,
    uploaded: false,
    stageFound: false,
  };

  try {
    await page.goto(`${BASE_URL}/redact-pdf`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await sleep(1000);

    const fixturePath = FIXTURES[fixture];
    if (!fixturePath || !fs.existsSync(fixturePath)) throw new Error(`Fixture not found: ${fixture}`);
    await uploadFile(page, fixturePath);
    result.uploaded = true;
    result.stageFound = true;

    if (scenario.regions) {
      for (const reg of scenario.regions) {
        const count = await drawRegion(page, reg.x, reg.y, reg.w, reg.h);
        if (count === 0) throw new Error("No redaction region was created after drag");
      }
    }

    await applyRedaction(page);

    const exportedPath = await downloadExported(page, `${fixture}-${scenario.name}`);
    result.exportedPath = exportedPath;

    const exportedBytes = fs.readFileSync(exportedPath);
    const rawText = exportedBytes.toString("latin1");

    const checks = [];
    checks.push({ name: "exported reopens (%PDF-)", passed: exportedBytes.slice(0, 5).toString("ascii") === "%PDF-" });
    if (scenario.sensitiveText) {
      checks.push({ name: "sensitive text absent in raw output", passed: !rawText.includes(scenario.sensitiveText) });
    }
    if (scenario.expectImageAbsent) {
      checks.push({ name: "sensitive image stream absent", passed: !rawText.includes(scenario.expectImageAbsent) });
    }

    const pixelUrl = `${STATIC_URL}/${path.basename(exportedPath)}`;
    const inspectParams = {};
    if (scenario.redactRegion) inspectParams.redact = scenario.redactRegion;
    if (scenario.preserveRegion) inspectParams.preserve = scenario.preserveRegion;
    if (scenario.fill) inspectParams.fill = scenario.fill;

    const pixelResult = await inspectPixels(page, pixelUrl, inspectParams);
    result.pixels = pixelResult;

    const structuralOk = checks.every((c) => c.passed);
    const pixelOk = pixelResult.status === "ok";
    result.pdfObjects = checks;
    result.passed = structuralOk && pixelOk;

    for (const c of checks) {
      if (!c.passed) result.error = (result.error ? result.error + "; " : "") + `structural fail: ${c.name}`;
    }
    if (pixelResult.status !== "ok") {
      result.error = (result.error ? result.error + "; " : "") + `pixel inspection: ${pixelResult.detail}`;
    }
  } catch (err) {
    result.passed = false;
    result.error = err.message + (consoleErrs.length ? " | CONSOLE: " + consoleErrs.join(" || ") : "");
  } finally {
    await browser.close().catch(() => {});
  }

  return result;
}

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

  killPort(PORT);
  killPort(STATIC_PORT);

  const nextServer = await startNextServer();
  const staticServer = await startStaticServer();
  await waitForHttp(`${BASE_URL}/`);

  const allResults = [];

  const browsers = [
    { name: "Chrome", type: chromium, path: CHROME_PATH },
  ];

  for (const br of browsers) {
    let browser;
    try {
      browser = await br.type.launch({
        headless: true,
        ...(br.path ? { executablePath: br.path, args: ["--disable-gpu", "--no-sandbox"] } : { args: ["--disable-gpu"] }),
      });
      console.log(`${br.name} launched: ${await browser.version()}`);
      await browser.close();
    } catch (err) {
      console.log(`${br.name} launch FAILED: ${err.message}`);
      for (const fx of Object.keys(FIXTURES)) {
        for (const sc of SCENARIOS[fx] || []) {
          allResults.push({
            browser: br.name, fixture: fx, scenario: sc.name, passed: false,
            error: `NOT_RUN: ${err.message}`, pixels: null, pdfObjects: null,
          });
        }
      }
      continue;
    }

    for (const [fixture, scenarios] of Object.entries(SCENARIOS)) {
      for (const scenario of scenarios) {
        const r = await runScenario(br.type, br.name, fixture, scenario);
        allResults.push(r);
        console.log(`  ${br.name} | ${fixture} | ${scenario.name}: ${r.passed ? "PASS" : "FAIL"} ${r.error || ""}`);
      }
    }
    await browser.close();
  }

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    staticUrl: STATIC_URL,
    browsers: browsers.map((b) => ({ name: b.name, path: b.path || "playwright" })),
    results: allResults,
  };
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), "utf8");

  const passed = allResults.filter((r) => r.passed).length;
  const failed = allResults.filter((r) => !r.passed).length;
  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed of ${allResults.length} ===`);
  console.log(`Results written to ${RESULTS_PATH}`);

  await staticServer.close();
  nextServer.kill();
}

const SCENARIOS = {
  base: [
    {
      name: "opaque redaction + pixel removal",
      regions: [{ x: 0.20, y: 0.83, w: 0.30, h: 0.06 }],
      redactRegion: "0.20,0.83,0.30,0.06",
      preserveRegion: "0.60,0.87,0.18,0.04",
      sensitiveText: "SECRET-ALPHA-9928",
      fill: "black",
    },
    {
      name: "sensitive image pixels removed",
      regions: [{ x: 0.20, y: 0.55, w: 0.22, h: 0.10 }],
      redactRegion: "0.20,0.55,0.22,0.10",
      sensitiveText: "SECRET-ALPHA-9928",
      fill: "black",
    },
  ],
  rot90: [
    {
      name: "rotation 90 coordinate accuracy",
      regions: [{ x: 0.12, y: 0.71, w: 0.28, h: 0.05 }],
      redactRegion: "0.12,0.71,0.28,0.05",
      preserveRegion: "0.65,0.82,0.20,0.03",
      sensitiveText: "SECRET-ROT-90-3312",
      fill: "black",
    },
  ],
  rot180: [
    {
      name: "rotation 180 coordinate accuracy",
      regions: [{ x: 0.19, y: 0.77, w: 0.28, h: 0.05 }],
      redactRegion: "0.19,0.77,0.28,0.05",
      preserveRegion: "0.60,0.85,0.20,0.03",
      sensitiveText: "SECRET-ROT-180-5533",
      fill: "black",
    },
  ],
  rot270: [
    {
      name: "rotation 270 coordinate accuracy",
      regions: [{ x: 0.14, y: 0.73, w: 0.26, h: 0.05 }],
      redactRegion: "0.14,0.73,0.26,0.05",
      preserveRegion: "0.62,0.84,0.20,0.03",
      sensitiveText: "SECRET-ROT-270-7755",
      fill: "black",
    },
  ],
  cropbox: [
    {
      name: "non-zero CropBox offset accuracy",
      regions: [{ x: 0.20, y: 0.83, w: 0.30, h: 0.06 }],
      redactRegion: "0.20,0.83,0.30,0.06",
      preserveRegion: "0.60,0.87,0.18,0.04",
      sensitiveText: "SECRET-CROPBOX-1122",
      fill: "black",
    },
  ],
  multi: [
    {
      name: "multiple redaction regions + multiple pages",
      regions: [
        { x: 0.16, y: 0.83, w: 0.28, h: 0.05 },
        { x: 0.16, y: 0.76, w: 0.28, h: 0.05 },
      ],
      redactRegion: "0.16,0.83,0.28,0.05",
      preserveRegion: "0.65,0.87,0.18,0.04",
      sensitiveText: "SECRET-PAGE1-AAAA",
      fill: "black",
    },
  ],
  boundary: [
    {
      name: "redaction near page boundaries",
      regions: [{ x: 0.01, y: 0.96, w: 0.30, h: 0.04 }],
      redactRegion: "0.01,0.96,0.30,0.04",
      preserveRegion: "0.40,0.49,0.20,0.04",
      sensitiveText: "SECRET-TOP-EDGE-101",
      fill: "black",
    },
  ],
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
