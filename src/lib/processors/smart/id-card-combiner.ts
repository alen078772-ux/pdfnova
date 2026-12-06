"use client";

import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type IdCardArrangement = "vertical" | "horizontal";

export interface IdCardCombinerOptions {
  readonly frontFile: File;
  readonly backFile: File;
  readonly arrangement: IdCardArrangement;
  readonly marginPt: number;
  readonly spacingPt: number;
  readonly showLabels: boolean;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

async function fileToJpgBytes(file: File): Promise<Uint8Array> {
  const decoded = await decodeImageFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, decoded.width);
  canvas.height = Math.max(1, decoded.height);

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Arrange front and back ID card images onto a single A4 PDF page while preserving aspect ratios.
 */
export async function combineIdCardToPdf(
  options: IdCardCombinerOptions
): Promise<ProcessingResult> {
  if (!options.frontFile || !options.backFile) {
    throw new ProcessingError(
      "Select both front and back ID card images to combine."
    );
  }

  const margin = Math.min(100, Math.max(12, options.marginPt));
  const spacing = Math.min(100, Math.max(8, options.spacingPt));
  const labelHeight = options.showLabels ? 18 : 0;

  const [frontBytes, backBytes] = await Promise.all([
    fileToJpgBytes(options.frontFile),
    fileToJpgBytes(options.backFile),
  ]);

  const doc = await PDFDocument.create();
  const page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  const frontImg = await doc.embedJpg(frontBytes);
  const backImg = await doc.embedJpg(backBytes);

  const contentW = A4_WIDTH_PT - margin * 2;
  const contentH = A4_HEIGHT_PT - margin * 2;

  if (options.arrangement === "vertical") {
    const slotW = contentW;
    const slotH = Math.max(40, (contentH - spacing - labelHeight * 2) / 2);

    const drawCentered = (
      img: typeof frontImg,
      slotTopY: number,
      label: string
    ) => {
      const scale = Math.min(slotW / img.width, slotH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const x = (A4_WIDTH_PT - drawW) / 2;
      const y = slotTopY - labelHeight - drawH;

      if (options.showLabels) {
        const labelW = font.widthOfTextAtSize(label, 10);
        page.drawText(label, {
          x: (A4_WIDTH_PT - labelW) / 2,
          y: slotTopY - 12,
          size: 10,
          font,
          color: rgb(0.28, 0.33, 0.41),
        });
      }

      page.drawImage(img, { x, y, width: drawW, height: drawH });
    };

    const topSlotY = A4_HEIGHT_PT - margin;
    const bottomSlotY = topSlotY - slotH - labelHeight - spacing;

    drawCentered(frontImg, topSlotY, "FRONT");
    drawCentered(backImg, bottomSlotY, "BACK");
  } else {
    const slotW = Math.max(40, (contentW - spacing) / 2);
    const slotH = Math.max(40, contentH - labelHeight);

    const drawSide = (
      img: typeof frontImg,
      slotX: number,
      label: string
    ) => {
      const scale = Math.min(slotW / img.width, slotH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const x = slotX + (slotW - drawW) / 2;
      const topY = A4_HEIGHT_PT - margin - labelHeight;
      const y = topY - drawH;

      if (options.showLabels) {
        const labelW = font.widthOfTextAtSize(label, 10);
        page.drawText(label, {
          x: slotX + (slotW - labelW) / 2,
          y: A4_HEIGHT_PT - margin - 12,
          size: 10,
          font,
          color: rgb(0.28, 0.33, 0.41),
        });
      }

      page.drawImage(img, { x, y, width: drawW, height: drawH });
    };

    drawSide(frontImg, margin, "FRONT");
    drawSide(backImg, margin + slotW + spacing, "BACK");
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: "pdfnova-id-card-a4.pdf",
  };
}

