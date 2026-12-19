import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { chromium } = require("playwright-core");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

const PORT = Number(process.env.KAGOJKIT_G38_PORT || 3130);
const BASE_URL = process.env.KAGOJKIT_E2E_URL || `http://127.0.0.1:${PORT}`;
const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g38-ux");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function makePdf(filePath, label) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(label, { x: 60, y: 740, size: 18, font, color: rgb(0.1, 0.1, 0.1) });
  fs.writeFileSync(filePath, await doc.save());
}

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

async function validatePdfDownload(download) {
  const dlPath = await download.path();
  const buf = fs.readFileSync(dlPath);
  const magic = buf.subarray(0, 5).toString("ascii");
  if (magic !== "%PDF-") {
    throw new Error(`Expected %PDF- magic bytes, got "${magic}"`);
  }
  const doc = await PDFDocument.load(buf);
  const fields = doc.getForm().getFields().length;
  return {
    filename: download.suggestedFilename(),
    bytes: buf.length,
    pages: doc.getPageCount(),
    acroFormFields: fields,
  };
}

async function installBlobUrlSpy(page) {
  await page.addInitScript(() => {
    window.__g38Urls = { created: [], revoked: [] };
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (obj) => {
      const u = origCreate(obj);
      window.__g38Urls.created.push(u);
      return u;
    };
    URL.revokeObjectURL = (u) => {
      window.__g38Urls.revoked.push(u);
      return origRevoke(u);
    };
  });
}

async function main() {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  const pdfA = path.join(WORK_DIR, "sample-a.pdf");
  const pdfB = path.join(WORK_DIR, "sample-b.pdf");
  const pdfEmpty = path.join(WORK_DIR, "empty.pdf");
  const badExt = path.join(WORK_DIR, "unsupported.xyz");

  await makePdf(pdfA, "KagojKit G38 Sample A");
  await makePdf(pdfB, "KagojKit G38 Sample B");
  fs.writeFileSync(pdfEmpty, Buffer.alloc(0));
  fs.writeFileSync(badExt, Buffer.from("not a pdf"));

  let serverProc = null;
  if (!process.env.KAGOJKIT_E2E_URL) {
    const nextBin = path.resolve("node_modules/next/dist/bin/next");
    serverProc = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)], {
      stdio: "pipe",
      env: { ...process.env, NODE_ENV: "production" },
    });
    await waitForServer(`${BASE_URL}/`);
  }

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const externalRequests = [];
  const nonGetRequests = [];
  const pageErrors = [];
  const results = {};

  try {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith(BASE_URL) && !url.startsWith("blob:") && !url.startsWith("data:")) {
        externalRequests.push(url);
      }
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        nonGetRequests.push(`${req.method()} ${url}`);
      }
    });
    await installBlobUrlSpy(page);

    // 1. Sign PDF: 1-click Sign & Download PDF + safe re-download + unmount cleanup
    {
      const downloads = [];
      page.on("download", (dl) => downloads.push(dl));

      await page.goto(`${BASE_URL}/sign-pdf`, { waitUntil: "networkidle" });
      await page.locator('input[type="file"]').first().setInputFiles(pdfA);
      await sleep(800);

      await page.getByRole("tab", { name: /^Type$/i }).click();
      await page.locator("#typed-sig-input").fill("Ananya Roy");
      await page.getByRole("button", { name: /Use Typed Signature/i }).click();
      await page.getByRole("button", { name: /Place Signature on Page 1/i }).click();
      await sleep(300);

      const primaryBtn = page.getByRole("button", { name: "Sign & Download PDF" });
      await primaryBtn.waitFor({ state: "visible", timeout: 10000 });

      const dlPromise = page.waitForEvent("download", { timeout: 15000 });
      await primaryBtn.click();
      const dl = await dlPromise;
      const info = await validatePdfDownload(dl);
      await sleep(500);

      const dlAfterSingleClick = downloads.length;
      const redownloadBtn = page.getByRole("button", { name: "Download Signed PDF" });
      const redownloadVisible = await redownloadBtn.isVisible();

      // Navigate away to trigger unmount cleanup of object URLs
      await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      await sleep(200);
      const urlStats = await page.evaluate(() => window.__g38Urls);

      results.signPdf = {
        ok:
          dlAfterSingleClick === 1 &&
          redownloadVisible &&
          info.pages === 1 &&
          info.bytes > 0 &&
          urlStats.created.length === urlStats.revoked.length,
        downloadsAfterSingleClick: dlAfterSingleClick,
        redownloadVisible,
        output: info,
        createdUrls: urlStats.created.length,
        revokedUrls: urlStats.revoked.length,
      };
      page.removeAllListeners("download");
    }

    // 2. PDF Form Creator: explicit 2-step (no auto-download) + duplicate rapid-click guard
    {
      const downloads = [];
      page.on("download", (dl) => downloads.push(dl));

      await page.goto(`${BASE_URL}/pdf-form-creator`, { waitUntil: "networkidle" });
      await page.evaluate(() => {
        window.__g38Urls = { created: [], revoked: [] };
      });

      const oldLabelCount = await page.getByRole("button", { name: /Create & Download Form PDF/i }).count();
      const createBtn = page.getByRole("button", { name: "Create Form PDF" });
      await createBtn.waitFor({ state: "visible", timeout: 10000 });
      await createBtn.click();

      const dlBtn = page.getByRole("button", { name: "Download Form PDF" });
      await dlBtn.waitFor({ state: "visible", timeout: 15000 });
      await sleep(400);
      const downloadsBeforeExplicitClick = downloads.length;

      // Rapid double click should only trigger 1 download
      const dlPromise = page.waitForEvent("download", { timeout: 15000 });
      await dlBtn.evaluate((el) => {
        el.click();
        el.click();
      });
      const dl = await dlPromise;
      await sleep(400);
      const info = await validatePdfDownload(dl);
      const downloadsAfterDoubleClick = downloads.length;

      // Navigate away to trigger unmount cleanup
      await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      await sleep(200);
      const urlStats = await page.evaluate(() => window.__g38Urls);

      results.pdfFormCreator = {
        ok:
          oldLabelCount === 0 &&
          downloadsBeforeExplicitClick === 0 &&
          downloadsAfterDoubleClick === 1 &&
          info.pages === 1 &&
          info.acroFormFields === 1 &&
          urlStats.created.length === urlStats.revoked.length,
        oldLabelRemoved: oldLabelCount === 0,
        downloadsBeforeExplicitClick,
        downloadsAfterDoubleClick,
        output: info,
        createdUrls: urlStats.created.length,
        revokedUrls: urlStats.revoked.length,
      };
      page.removeAllListeners("download");
    }

    // 3. FileUploadZone Accessibility: native label, single tab stop, no role collision, invalid input, multiple files
    {
      await page.goto(`${BASE_URL}/image-converter`, { waitUntil: "networkidle" });
      const fileInputCheck = await page.evaluate(() => {
        const input = document.querySelector('input[type="file"]');
        const label = input ? document.querySelector(`label[for="${input.id}"]`) : null;
        const region = input?.closest('[role="region"]');
        return {
          exists: Boolean(input),
          tabIndex: input?.tabIndex ?? -99,
          multiple: Boolean(input?.multiple),
          accept: input?.getAttribute("accept") ?? "",
          ariaDescribedBy: input?.getAttribute("aria-describedby") ?? "",
          hasAriaLabel: Boolean(input?.getAttribute("aria-label")),
          labelText: label?.textContent?.trim() ?? "",
          hasRegionWrapper: Boolean(region),
        };
      });

      // Verify no role collision with action verb "Convert"
      const convertMatches = await page.getByRole("button", { name: /Convert/i }).evaluateAll((els) =>
        els.map((el) => ({ tag: el.tagName, type: el.getAttribute("type"), text: el.textContent?.trim() || "" }))
      );
      const fileInputInConvertMatches = convertMatches.some((m) => m.tag === "INPUT");

      // Verify keyboard Tab focus lands directly on native file input
      await page.locator('input[type="file"]').first().focus();
      const focusState = await page.evaluate(() => {
        const active = document.activeElement;
        return {
          tag: active?.tagName,
          type: active?.getAttribute("type"),
          labelsCount: active?.labels?.length ?? 0,
        };
      });

      // Invalid & multiple file checks on /merge-pdf
      await page.goto(`${BASE_URL}/merge-pdf`, { waitUntil: "networkidle" });
      await page.locator('input[type="file"]').first().setInputFiles(pdfEmpty);
      await sleep(300);
      const emptyAlert = await page.locator('[role="alert"]').first().textContent().catch(() => "");

      await page.locator('input[type="file"]').first().setInputFiles(badExt);
      await sleep(300);
      const badExtAlert = await page.locator('[role="alert"]').first().textContent().catch(() => "");

      await page.locator('input[type="file"]').first().setInputFiles([pdfA, pdfB]);
      await sleep(400);
      const selectedCount = await page.locator('ul[aria-label="Selected files"] li').count();

      results.fileUploadZone = {
        ok:
          fileInputCheck.exists &&
          fileInputCheck.tabIndex === 0 &&
          fileInputCheck.multiple &&
          !fileInputCheck.hasAriaLabel &&
          fileInputCheck.labelText === "Select Files" &&
          !fileInputCheck.hasRegionWrapper &&
          !fileInputInConvertMatches &&
          focusState.tag === "INPUT" &&
          focusState.type === "file" &&
          focusState.labelsCount === 1 &&
          /empty/i.test(emptyAlert || "") &&
          /not a supported/i.test(badExtAlert || "") &&
          selectedCount === 2,
        fileInputCheck,
        convertMatches,
        fileInputInConvertMatches,
        focusState,
        emptyAlert: emptyAlert?.trim(),
        badExtAlert: badExtAlert?.trim(),
        selectedCount,
      };
    }

    const summary = {
      browser: `Chrome ${browser.version()}`,
      externalRequests: externalRequests.length,
      nonGetRequests: nonGetRequests.length,
      pageErrors,
      results,
      allPassed:
        results.signPdf.ok &&
        results.pdfFormCreator.ok &&
        results.fileUploadZone.ok &&
        externalRequests.length === 0 &&
        nonGetRequests.length === 0 &&
        pageErrors.length === 0,
    };

    console.log(JSON.stringify(summary, null, 2));
    if (!summary.allPassed) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    if (serverProc) serverProc.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

