"use client";

import { PDFDocument } from "pdf-lib";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type PassportExportFormat = "pdf" | "jpg";

export interface PassportPhotoSheetOptions {
  readonly photoWidthMm: number;
  readonly photoHeightMm: number;
  readonly copies: number;
  readonly marginMm: number;
  readonly spacingMm: number;
  readonly cropToFill: boolean;
  readonly outputFormat: PassportExportFormat;
}

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MM_TO_PT = 72 / 25.4;

export interface SheetLayoutPlan {
  readonly cols: number;
  readonly rows: number;
  readonly maxFit: number;
  readonly copiesToPlace: number;
}

/**
 * Compute how many uniform passport photos fit on an A4 sheet given margins and spacing.
 */
export function computePassportSheetLayout(
  photoWidthMm: number,
  photoHeightMm: number,
  marginMm: number,
  spacingMm: number,
  requestedCopies: number
): SheetLayoutPlan {
  if (photoWidthMm <= 0 || photoHeightMm <= 0) {
    throw new ProcessingError("Photo dimensions must be greater than zero.");
  }

  const usableW = A4_WIDTH_MM - marginMm * 2;
  const usableH = A4_HEIGHT_MM - marginMm * 2;

  if (usableW < photoWidthMm || usableH < photoHeightMm) {
    throw new ProcessingError(
      "Photo dimensions and margins exceed A4 sheet bounds (210 × 297 mm)."
    );
  }

  const cols = Math.floor((usableW + spacingMm) / (photoWidthMm + spacingMm));
  const rows = Math.floor((usableH + spacingMm) / (photoHeightMm + spacingMm));
  const maxFit = Math.max(0, cols * rows);

  if (maxFit === 0) {
    throw new ProcessingError(
      "No copies fit on an A4 sheet with the current size and spacing."
    );
  }

  const copiesToPlace = Math.min(Math.max(1, requestedCopies), maxFit);
  return { cols, rows, maxFit, copiesToPlace };
}

/**
 * Generate a printable A4 passport photo sheet in PDF or JPG format with consistent dimensions.
 */
export async function createPassportPhotoSheet(
  file: File,
  options: PassportPhotoSheetOptions
): Promise<ProcessingResult> {
  const layout = computePassportSheetLayout(
    options.photoWidthMm,
    options.photoHeightMm,
    options.marginMm,
    options.spacingMm,
    options.copies
  );

  const decoded = await decodeImageFile(file);
  const dpi = 300;
  const pxPerMm = dpi / 25.4;

  const cellPxW = Math.max(20, Math.round(options.photoWidthMm * pxPerMm));
  const cellPxH = Math.max(20, Math.round(options.photoHeightMm * pxPerMm));

  const cellCanvas = document.createElement("canvas");
  cellCanvas.width = cellPxW;
  cellCanvas.height = cellPxH;

  try {
    const cellCtx = cellCanvas.getContext("2d");
    if (!cellCtx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }

    cellCtx.fillStyle = "#ffffff";
    cellCtx.fillRect(0, 0, cellPxW, cellPxH);

    const scale = options.cropToFill
      ? Math.max(cellPxW / decoded.width, cellPxH / decoded.height)
      : Math.min(cellPxW / decoded.width, cellPxH / decoded.height);

    const drawW = decoded.width * scale;
    const drawH = decoded.height * scale;
    const dx = (cellPxW - drawW) / 2;
    const dy = (cellPxH - drawH) / 2;

    cellCtx.drawImage(decoded.source, dx, dy, drawW, drawH);

    if (options.outputFormat === "jpg") {
      const sheetCanvas = document.createElement("canvas");
      sheetCanvas.width = Math.round(A4_WIDTH_MM * pxPerMm);
      sheetCanvas.height = Math.round(A4_HEIGHT_MM * pxPerMm);

      try {
        const sheetCtx = sheetCanvas.getContext("2d");
        if (!sheetCtx) {
          throw new ProcessingError("Canvas 2D context is unavailable.");
        }

        sheetCtx.fillStyle = "#ffffff";
        sheetCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

        const marginPx = options.marginMm * pxPerMm;
        const spacingPx = options.spacingMm * pxPerMm;

        for (let i = 0; i < layout.copiesToPlace; i += 1) {
          const row = Math.floor(i / layout.cols);
          const col = i % layout.cols;
          const x = Math.round(marginPx + col * (cellPxW + spacingPx));
          const y = Math.round(marginPx + row * (cellPxH + spacingPx));

          sheetCtx.drawImage(cellCanvas, x, y, cellPxW, cellPxH);
          sheetCtx.strokeStyle = "#cbd5e1";
          sheetCtx.lineWidth = 1;
          sheetCtx.strokeRect(x, y, cellPxW, cellPxH);
        }

        const jpgBlob = await canvasToBlob(sheetCanvas, "image/jpeg", 0.94);
        return {
          blob: jpgBlob,
          filename: buildOutputFilename(file.name, "passport-sheet-a4", "jpg"),
        };
      } finally {
        disposeCanvas(sheetCanvas);
      }
    }

    const cellJpgBlob = await canvasToBlob(cellCanvas, "image/jpeg", 0.94);
    const cellJpgBytes = new Uint8Array(await cellJpgBlob.arrayBuffer());

    const doc = await PDFDocument.create();
    const pageW = A4_WIDTH_MM * MM_TO_PT;
    const pageH = A4_HEIGHT_MM * MM_TO_PT;
    const page = doc.addPage([pageW, pageH]);
    const embedded = await doc.embedJpg(cellJpgBytes);

    const photoW = options.photoWidthMm * MM_TO_PT;
    const photoH = options.photoHeightMm * MM_TO_PT;
    const marginPt = options.marginMm * MM_TO_PT;
    const spacingPt = options.spacingMm * MM_TO_PT;

    for (let i = 0; i < layout.copiesToPlace; i += 1) {
      const row = Math.floor(i / layout.cols);
      const col = i % layout.cols;
      const x = marginPt + col * (photoW + spacingPt);
      const y = pageH - marginPt - (row + 1) * photoH - row * spacingPt;

      page.drawImage(embedded, {
        x,
        y,
        width: photoW,
        height: photoH,
      });
    }

    const pdfBlob = await savePdfBlob(doc);
    return {
      blob: pdfBlob,
      filename: buildOutputFilename(file.name, "passport-sheet-a4", "pdf"),
    };
  } finally {
    disposeCanvas(cellCanvas);
    decoded.release();
  }
}

