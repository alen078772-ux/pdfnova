"use client";

import { jsPDF } from "jspdf";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type PassportExportFormat = "pdf" | "jpg";
export type PaperSizePreset = "a4" | "4x6" | "custom";

export interface PassportPhotoSheetOptions {
  readonly paperPreset: PaperSizePreset;
  readonly customPaperWidthMm?: number;
  readonly customPaperHeightMm?: number;
  readonly photoWidthMm: number;
  readonly photoHeightMm: number;
  readonly rows: number;
  readonly columns: number;
  readonly marginMm: number;
  readonly horizontalSpacingMm: number;
  readonly verticalSpacingMm: number;
  readonly cropToFill: boolean;
  readonly showCutGuides: boolean;
  readonly outputFormat: PassportExportFormat;
}

export interface PassportSheetGridPlan {
  readonly paperWidthMm: number;
  readonly paperHeightMm: number;
  readonly rows: number;
  readonly columns: number;
  readonly totalPhotos: number;
  readonly originXmm: number;
  readonly originYmm: number;
}

const PAPER_DIMENSIONS_MM: Record<"a4" | "4x6", { w: number; h: number }> = {
  a4: { w: 210, h: 297 },
  "4x6": { w: 101.6, h: 152.4 },
};

/**
 * Resolve paper dimensions in mm and validate that the requested rows/columns grid fits within paper boundaries.
 */
export function computePassportSheetGrid(options: {
  paperPreset: PaperSizePreset;
  customPaperWidthMm?: number;
  customPaperHeightMm?: number;
  photoWidthMm: number;
  photoHeightMm: number;
  rows: number;
  columns: number;
  marginMm: number;
  horizontalSpacingMm: number;
  verticalSpacingMm: number;
}): PassportSheetGridPlan {
  const paperWidthMm =
    options.paperPreset === "custom"
      ? (options.customPaperWidthMm ?? 210)
      : PAPER_DIMENSIONS_MM[options.paperPreset].w;
  const paperHeightMm =
    options.paperPreset === "custom"
      ? (options.customPaperHeightMm ?? 297)
      : PAPER_DIMENSIONS_MM[options.paperPreset].h;

  if (paperWidthMm < 40 || paperHeightMm < 40) {
    throw new ProcessingError(
      "Paper dimensions must be at least 40 × 40 mm."
    );
  }
  if (options.photoWidthMm <= 0 || options.photoHeightMm <= 0) {
    throw new ProcessingError("Photo dimensions must be greater than zero.");
  }
  if (
    !Number.isInteger(options.rows) ||
    !Number.isInteger(options.columns) ||
    options.rows < 1 ||
    options.columns < 1
  ) {
    throw new ProcessingError("Rows and columns must be at least 1.");
  }

  const margin = Math.max(0, options.marginMm);
  const hGap = Math.max(0, options.horizontalSpacingMm);
  const vGap = Math.max(0, options.verticalSpacingMm);

  const gridWidthMm =
    options.columns * options.photoWidthMm + (options.columns - 1) * hGap;
  const gridHeightMm =
    options.rows * options.photoHeightMm + (options.rows - 1) * vGap;

  const usableW = paperWidthMm - margin * 2;
  const usableH = paperHeightMm - margin * 2;

  if (gridWidthMm > usableW + 0.01) {
    throw new ProcessingError(
      `Layout width (${gridWidthMm.toFixed(1)} mm) exceeds usable paper width (${usableW.toFixed(1)} mm). Reduce columns, photo width, spacing, or margin.`
    );
  }

  if (gridHeightMm > usableH + 0.01) {
    throw new ProcessingError(
      `Layout height (${gridHeightMm.toFixed(1)} mm) exceeds usable paper height (${usableH.toFixed(1)} mm). Reduce rows, photo height, spacing, or margin.`
    );
  }

  const originXmm = (paperWidthMm - gridWidthMm) / 2;
  const originYmm = (paperHeightMm - gridHeightMm) / 2;

  return {
    paperWidthMm,
    paperHeightMm,
    rows: options.rows,
    columns: options.columns,
    totalPhotos: options.rows * options.columns,
    originXmm,
    originYmm,
  };
}

/**
 * Generate a printable passport photo sheet in PDF (via jsPDF) or JPG format with exact millimeter layout.
 */
export async function createPassportPhotoSheet(
  file: File,
  options: PassportPhotoSheetOptions
): Promise<ProcessingResult> {
  const plan = computePassportSheetGrid(options);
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
      sheetCanvas.width = Math.round(plan.paperWidthMm * pxPerMm);
      sheetCanvas.height = Math.round(plan.paperHeightMm * pxPerMm);

      try {
        const sheetCtx = sheetCanvas.getContext("2d");
        if (!sheetCtx) {
          throw new ProcessingError("Canvas 2D context is unavailable.");
        }

        sheetCtx.fillStyle = "#ffffff";
        sheetCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

        for (let r = 0; r < plan.rows; r += 1) {
          for (let c = 0; c < plan.columns; c += 1) {
            const xMm =
              plan.originXmm +
              c * (options.photoWidthMm + options.horizontalSpacingMm);
            const yMm =
              plan.originYmm +
              r * (options.photoHeightMm + options.verticalSpacingMm);
            const xPx = Math.round(xMm * pxPerMm);
            const yPx = Math.round(yMm * pxPerMm);

            sheetCtx.drawImage(cellCanvas, xPx, yPx, cellPxW, cellPxH);
            if (options.showCutGuides) {
              sheetCtx.strokeStyle = "#94a3b8";
              sheetCtx.lineWidth = 1;
              sheetCtx.strokeRect(xPx, yPx, cellPxW, cellPxH);
            }
          }
        }

        const jpgBlob = await canvasToBlob(sheetCanvas, "image/jpeg", 0.94);
        return {
          blob: jpgBlob,
          filename: buildOutputFilename(
            file.name,
            `passport-sheet-${plan.totalPhotos}`,
            "jpg"
          ),
        };
      } finally {
        disposeCanvas(sheetCanvas);
      }
    }

    const cellJpgBlob = await canvasToBlob(cellCanvas, "image/jpeg", 0.94);
    const cellDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () =>
        reject(new ProcessingError("Failed to encode photo for PDF."));
      reader.readAsDataURL(cellJpgBlob);
    });

    const orientation =
      plan.paperWidthMm > plan.paperHeightMm ? "landscape" : "portrait";

    const doc = new jsPDF({
      orientation,
      unit: "mm",
      format: [plan.paperWidthMm, plan.paperHeightMm],
    });

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);

    for (let r = 0; r < plan.rows; r += 1) {
      for (let c = 0; c < plan.columns; c += 1) {
        const xMm =
          plan.originXmm +
          c * (options.photoWidthMm + options.horizontalSpacingMm);
        const yMm =
          plan.originYmm +
          r * (options.photoHeightMm + options.verticalSpacingMm);

        doc.addImage(
          cellDataUrl,
          "JPEG",
          xMm,
          yMm,
          options.photoWidthMm,
          options.photoHeightMm
        );

        if (options.showCutGuides) {
          doc.rect(xMm, yMm, options.photoWidthMm, options.photoHeightMm);
        }
      }
    }

    const pdfBlob = doc.output("blob");
    if (!(pdfBlob instanceof Blob) || pdfBlob.size === 0) {
      throw new ProcessingError("Generated PDF sheet was empty.");
    }

    return {
      blob: pdfBlob,
      filename: buildOutputFilename(
        file.name,
        `passport-sheet-${plan.totalPhotos}`,
        "pdf"
      ),
    };
  } finally {
    disposeCanvas(cellCanvas);
    decoded.release();
  }
}
