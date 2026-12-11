"use client";

import JSZip from "jszip";
import { degrees, PDFDocument } from "pdf-lib";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import { resolvePaperSizeMm } from "@/lib/studio/image-ops";
import type {
  AlignX,
  AlignY,
  DuplexSettings,
  ExportSettings,
  IdCardLayoutMode,
  StudioPageItem,
} from "@/types/studio";

const MM_TO_PT = 72 / 25.4;

function computeAlignedPosition(params: {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  itemW: number;
  itemH: number;
  alignX: AlignX;
  alignY: AlignY;
}): { x: number; y: number } {
  let x = params.boxX + (params.boxW - params.itemW) / 2;
  if (params.alignX === "left") x = params.boxX;
  if (params.alignX === "right") x = params.boxX + (params.boxW - params.itemW);

  // PDF y-axis is bottom-up
  let y = params.boxY + (params.boxH - params.itemH) / 2;
  if (params.alignY === "bottom") y = params.boxY;
  if (params.alignY === "top") y = params.boxY + (params.boxH - params.itemH);

  return { x, y };
}

async function embedBlobAsPngBytes(blob: Blob): Promise<Uint8Array> {
  if (blob.type === "image/png") {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const file = new File([blob], "page.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = decoded.width;
  canvas.height = decoded.height;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ProcessingError("Canvas 2D context unavailable.");
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    const pngBlob = await canvasToBlob(canvas, "image/png");
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Render all pages of an imported PDF file into PNG Blobs locally via pdfjs-dist.
 */
export async function importPdfPagesToBlobs(
  file: File
): Promise<Array<{ name: string; blob: Blob; width: number; height: number }>> {
  const bytes = await readFileAsBytes(file);
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: bytes });
  let doc: Awaited<typeof loadingTask.promise>;

  try {
    doc = await loadingTask.promise;
  } catch {
    await loadingTask.destroy().catch(() => {});
    throw new ProcessingError(`"${file.name}" could not be opened as a PDF.`);
  }

  const results: Array<{
    name: string;
    blob: Blob;
    width: number;
    height: number;
  }> = [];

  try {
    const base = file.name.replace(/\.pdf$/i, "");
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.75 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        disposeCanvas(canvas);
        page.cleanup();
        throw new ProcessingError("Canvas 2D context unavailable.");
      }

      try {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport }).promise;
        const blob = await canvasToBlob(canvas, "image/png");
        results.push({
          name: `${base}-p${pageNum}.png`,
          blob,
          width: canvas.width,
          height: canvas.height,
        });
      } finally {
        disposeCanvas(canvas);
        page.cleanup();
      }
    }
    return results;
  } finally {
    await doc.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

/**
 * Export Studio pages into a multi-page PDF with exact paper dimensions, margins,
 * images-per-sheet grid, scaling, and alignment.
 */
export async function exportStudioPdf(
  pages: readonly StudioPageItem[],
  settings: ExportSettings,
  projectName = "kagojkit-document"
): Promise<{ blob: Blob; filename: string }> {
  if (pages.length === 0) {
    throw new ProcessingError("Add at least one page before exporting PDF.");
  }

  const { widthMm, heightMm } = resolvePaperSizeMm(settings);
  const pageW = widthMm * MM_TO_PT;
  const pageH = heightMm * MM_TO_PT;
  const marginPt = Math.max(0, settings.marginMm) * MM_TO_PT;
  const usableW = Math.max(20, pageW - marginPt * 2);
  const usableH = Math.max(20, pageH - marginPt * 2);

  const cols = settings.imagesPerSheet === 1 ? 1 : 2;
  const rows = settings.imagesPerSheet === 4 ? 2 : 1;
  const cellGap = 8;
  const cellW = (usableW - cellGap * (cols - 1)) / cols;
  const cellH = (usableH - cellGap * (rows - 1)) / rows;

  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < pages.length; i += settings.imagesPerSheet) {
    const pdfPage = pdfDoc.addPage([pageW, pageH]);
    const chunk = pages.slice(i, i + settings.imagesPerSheet);

    for (let slotIdx = 0; slotIdx < chunk.length; slotIdx += 1) {
      const item = chunk[slotIdx];
      const pngBytes = await embedBlobAsPngBytes(item.currentBlob);
      const embedded = await pdfDoc.embedPng(pngBytes);

      const col = slotIdx % cols;
      const row = Math.floor(slotIdx / cols);
      const boxX = marginPt + col * (cellW + cellGap);
      // Top-down row placement converted to PDF bottom-up
      const boxY = pageH - marginPt - (row + 1) * cellH - row * cellGap;

      const fitScale = Math.min(cellW / embedded.width, cellH / embedded.height);
      const fillScale = Math.max(cellW / embedded.width, cellH / embedded.height);
      let scale = fitScale;
      if (settings.scaleMode === "fill") scale = fillScale;
      if (settings.scaleMode === "custom") scale = fitScale * settings.customScale;

      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      const pos = computeAlignedPosition({
        boxX,
        boxY,
        boxW: cellW,
        boxH: cellH,
        itemW: drawW,
        itemH: drawH,
        alignX: settings.alignX,
        alignY: settings.alignY,
      });

      pdfPage.drawImage(embedded, {
        x: pos.x,
        y: pos.y,
        width: drawW,
        height: drawH,
      });
    }
  }

  const blob = await savePdfBlob(pdfDoc);
  return {
    blob,
    filename: buildOutputFilename(projectName, "studio", "pdf"),
  };
}

/**
 * Generate a 2-page duplex-ready PDF from front page and back image settings.
 */
export async function exportDuplexPdf(
  frontPage: StudioPageItem,
  duplex: DuplexSettings,
  exportSettings: ExportSettings
): Promise<{ blob: Blob; filename: string }> {
  if (!duplex.backBlob) {
    throw new ProcessingError("Select a back-side image for duplex PDF export.");
  }

  const { widthMm, heightMm } = resolvePaperSizeMm(exportSettings);
  const pageW = widthMm * MM_TO_PT;
  const pageH = heightMm * MM_TO_PT;
  const marginPt = Math.max(0, exportSettings.marginMm) * MM_TO_PT;
  const usableW = Math.max(20, pageW - marginPt * 2);
  const usableH = Math.max(20, pageH - marginPt * 2);

  const pdfDoc = await PDFDocument.create();

  // Front Page
  const frontPng = await embedBlobAsPngBytes(frontPage.currentBlob);
  const frontImg = await pdfDoc.embedPng(frontPng);
  const frontScale = Math.min(usableW / frontImg.width, usableH / frontImg.height);
  const fW = frontImg.width * frontScale;
  const fH = frontImg.height * frontScale;
  const p1 = pdfDoc.addPage([pageW, pageH]);
  p1.drawImage(frontImg, {
    x: (pageW - fW) / 2,
    y: (pageH - fH) / 2,
    width: fW,
    height: fH,
  });

  // Back Page
  const backPng = await embedBlobAsPngBytes(duplex.backBlob);
  const backImg = await pdfDoc.embedPng(backPng);
  const swap = duplex.backRotation === 90 || duplex.backRotation === 270;
  const effW = swap ? backImg.height : backImg.width;
  const effH = swap ? backImg.width : backImg.height;
  const baseScale = Math.min(usableW / effW, usableH / effH);
  const bScale = baseScale * Math.min(1.5, Math.max(0.3, duplex.backScale));
  const bW = effW * bScale;
  const bH = effH * bScale;

  const pos = computeAlignedPosition({
    boxX: marginPt,
    boxY: marginPt,
    boxW: usableW,
    boxH: usableH,
    itemW: bW,
    itemH: bH,
    alignX: duplex.alignX,
    alignY: duplex.alignY,
  });

  const p2 = pdfDoc.addPage([pageW, pageH]);
  const rawW = backImg.width * bScale;
  const rawH = backImg.height * bScale;

  // Center-anchored rotation offset
  let drawX = pos.x;
  let drawY = pos.y;
  if (duplex.backRotation === 90) {
    drawX = pos.x + bW;
  } else if (duplex.backRotation === 180) {
    drawX = pos.x + bW;
    drawY = pos.y + bH;
  } else if (duplex.backRotation === 270) {
    drawY = pos.y + bH;
  }

  p2.drawImage(backImg, {
    x: drawX,
    y: drawY,
    width: rawW,
    height: rawH,
    rotate: degrees(duplex.backRotation),
  });

  const blob = await savePdfBlob(pdfDoc);
  return {
    blob,
    filename: buildOutputFilename(frontPage.name, "duplex", "pdf"),
  };
}

/**
 * Export ID Card Studio layout (A4 Front+Back, PVC 85.6x53.98mm, or A4 Printable).
 */
export async function exportIdCardStudioPdf(params: {
  frontBlob: Blob;
  backBlob: Blob | null;
  layoutMode: IdCardLayoutMode;
  cardWidthMm: number;
  marginMm: number;
  alignX: AlignX;
}): Promise<{ blob: Blob; filename: string }> {
  const pdfDoc = await PDFDocument.create();
  const frontImg = await pdfDoc.embedPng(await embedBlobAsPngBytes(params.frontBlob));
  const backImg = params.backBlob
    ? await pdfDoc.embedPng(await embedBlobAsPngBytes(params.backBlob))
    : null;

  if (params.layoutMode === "pvc-size") {
    const pvcW = 85.6 * MM_TO_PT;
    const pvcH = 53.98 * MM_TO_PT;
    const p1 = pdfDoc.addPage([pvcW, pvcH]);
    p1.drawImage(frontImg, { x: 0, y: 0, width: pvcW, height: pvcH });
    if (backImg) {
      const p2 = pdfDoc.addPage([pvcW, pvcH]);
      p2.drawImage(backImg, { x: 0, y: 0, width: pvcW, height: pvcH });
    }
  } else {
    const pageW = 210 * MM_TO_PT;
    const pageH = 297 * MM_TO_PT;
    const marginPt = Math.max(5, params.marginMm) * MM_TO_PT;
    const cardW = Math.min(180, Math.max(50, params.cardWidthMm)) * MM_TO_PT;
    const frontH = cardW * (frontImg.height / frontImg.width);
    const p1 = pdfDoc.addPage([pageW, pageH]);

    let x = (pageW - cardW) / 2;
    if (params.alignX === "left") x = marginPt;
    if (params.alignX === "right") x = pageW - marginPt - cardW;

    const frontY = pageH - marginPt - frontH;
    p1.drawImage(frontImg, { x, y: frontY, width: cardW, height: frontH });

    if (backImg) {
      const backH = cardW * (backImg.height / backImg.width);
      const backY = frontY - 14 * MM_TO_PT - backH;
      p1.drawImage(backImg, { x, y: Math.max(marginPt, backY), width: cardW, height: backH });
    }
  }

  const blob = await savePdfBlob(pdfDoc);
  return {
    blob,
    filename: `kagojkit-id-card-${params.layoutMode}.pdf`,
  };
}

/**
 * Save a complete KagojKit Studio project backup (.zip) locally via JSZip.
 */
export async function exportProjectBackupZip(params: {
  projectName: string;
  pages: readonly StudioPageItem[];
  exportSettings: ExportSettings;
  duplexSettings: DuplexSettings;
}): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const manifest = {
    version: 1,
    projectName: params.projectName,
    exportSettings: params.exportSettings,
    duplex: {
      enabled: params.duplexSettings.enabled,
      frontPageId: params.duplexSettings.frontPageId,
      backName: params.duplexSettings.backName,
      backScale: params.duplexSettings.backScale,
      backRotation: params.duplexSettings.backRotation,
      alignX: params.duplexSettings.alignX,
      alignY: params.duplexSettings.alignY,
    },
    pages: params.pages.map((p, idx) => ({
      id: p.id,
      name: p.name,
      assetPath: `assets/page-${idx + 1}.png`,
      width: p.width,
      height: p.height,
      rotation: p.rotation,
      corners: p.corners,
      enhance: p.enhance,
    })),
  };

  zip.file("project.json", JSON.stringify(manifest, null, 2));
  for (let i = 0; i < params.pages.length; i += 1) {
    zip.file(
      `assets/page-${i + 1}.png`,
      await params.pages[i].currentBlob.arrayBuffer()
    );
  }
  if (params.duplexSettings.backBlob) {
    zip.file(
      "assets/duplex-back.png",
      await params.duplexSettings.backBlob.arrayBuffer()
    );
  }

  const blob = await zip.generateAsync({ type: "blob" });
  return {
    blob,
    filename: buildOutputFilename(params.projectName, "backup", "zip"),
  };
}

/**
 * Restore a KagojKit Studio project backup (.zip) locally in the browser.
 */
export async function restoreProjectBackupZip(file: File): Promise<{
  projectName: string;
  pages: StudioPageItem[];
  exportSettings: ExportSettings;
  duplexSettings: DuplexSettings;
}> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const projectFile = zip.file("project.json");
  if (!projectFile) {
    throw new ProcessingError("Invalid backup archive: missing project.json.");
  }

  const raw = JSON.parse(await projectFile.async("string")) as {
    projectName?: string;
    exportSettings?: ExportSettings;
    duplex?: Omit<DuplexSettings, "backBlob">;
    pages?: Array<{
      id: string;
      name: string;
      assetPath: string;
      width: number;
      height: number;
      rotation: 0 | 90 | 180 | 270;
      corners: StudioPageItem["corners"];
      enhance: StudioPageItem["enhance"];
    }>;
  };

  const restoredPages: StudioPageItem[] = [];
  for (const p of raw.pages ?? []) {
    const asset = zip.file(p.assetPath);
    if (!asset) continue;
    const blob = new Blob([await asset.async("arraybuffer")], { type: "image/png" });
    restoredPages.push({
      id: p.id,
      name: p.name,
      originalBlob: blob,
      currentBlob: blob,
      width: p.width,
      height: p.height,
      rotation: p.rotation,
      corners: p.corners,
      enhance: p.enhance,
      history: [blob],
      historyIndex: 0,
    });
  }

  const backAsset = zip.file("assets/duplex-back.png");
  const backBlob = backAsset
    ? new Blob([await backAsset.async("arraybuffer")], { type: "image/png" })
    : null;

  return {
    projectName: raw.projectName || "Restored Project",
    pages: restoredPages,
    exportSettings: raw.exportSettings!,
    duplexSettings: {
      enabled: Boolean(raw.duplex?.enabled),
      frontPageId: raw.duplex?.frontPageId ?? null,
      backBlob,
      backName: raw.duplex?.backName ?? null,
      backScale: raw.duplex?.backScale ?? 1,
      backRotation: raw.duplex?.backRotation ?? 0,
      alignX: raw.duplex?.alignX ?? "center",
      alignY: raw.duplex?.alignY ?? "center",
    },
  };
}
