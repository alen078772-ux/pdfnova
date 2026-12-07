"use client";

import { jsPDF } from "jspdf";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import type { ProcessingResult } from "@/types/file-tool";

export type IdCardArrangement = "vertical" | "horizontal";
export type IdCardPageOrientation = "portrait" | "landscape";

export interface IdCardCombinerOptions {
  readonly frontFile: File;
  readonly backFile: File;
  readonly orientation: IdCardPageOrientation;
  readonly arrangement: IdCardArrangement;
  readonly cardWidthMm: number;
  readonly spacingMm: number;
  readonly showLabels: boolean;
}

export interface IdCardPlacementPlan {
  readonly pageWidthMm: number;
  readonly pageHeightMm: number;
  readonly frontRect: { x: number; y: number; w: number; h: number };
  readonly backRect: { x: number; y: number; w: number; h: number };
}

/**
 * Compute proportional, centered A4 placement rectangles (in mm) for front and back ID cards.
 */
export function computeIdCardPlacement(params: {
  frontAspect: number; // height / width
  backAspect: number; // height / width
  orientation: IdCardPageOrientation;
  arrangement: IdCardArrangement;
  cardWidthMm: number;
  spacingMm: number;
  showLabels: boolean;
}): IdCardPlacementPlan {
  const pageWidthMm = params.orientation === "landscape" ? 297 : 210;
  const pageHeightMm = params.orientation === "landscape" ? 210 : 297;
  const marginMm = 12;
  const labelHeightMm = params.showLabels ? 6 : 0;
  const spacingMm = Math.min(40, Math.max(2, params.spacingMm));

  const usableW = pageWidthMm - marginMm * 2;
  const usableH = pageHeightMm - marginMm * 2;

  let cardW = Math.min(usableW, Math.max(40, params.cardWidthMm));

  if (params.arrangement === "horizontal") {
    const maxWForTwo = (usableW - spacingMm) / 2;
    cardW = Math.min(cardW, maxWForTwo);

    let frontH = cardW * params.frontAspect;
    let backH = cardW * params.backAspect;
    const maxSingleH = usableH - labelHeightMm;

    if (Math.max(frontH, backH) > maxSingleH) {
      const scale = maxSingleH / Math.max(frontH, backH);
      cardW *= scale;
      frontH *= scale;
      backH *= scale;
    }

    const totalW = cardW * 2 + spacingMm;
    const maxH = Math.max(frontH, backH) + labelHeightMm;
    const startX = (pageWidthMm - totalW) / 2;
    const startY = (pageHeightMm - maxH) / 2 + labelHeightMm;

    return {
      pageWidthMm,
      pageHeightMm,
      frontRect: { x: startX, y: startY, w: cardW, h: frontH },
      backRect: {
        x: startX + cardW + spacingMm,
        y: startY,
        w: cardW,
        h: backH,
      },
    };
  }

  // Vertical arrangement
  let frontH = cardW * params.frontAspect;
  let backH = cardW * params.backAspect;
  const totalHeightNeeded =
    frontH + backH + spacingMm + labelHeightMm * 2;

  if (totalHeightNeeded > usableH) {
    const availCardsH = Math.max(20, usableH - spacingMm - labelHeightMm * 2);
    const scale = availCardsH / (frontH + backH);
    cardW *= scale;
    frontH *= scale;
    backH *= scale;
  }

  const finalTotalH = frontH + backH + spacingMm + labelHeightMm * 2;
  const startX = (pageWidthMm - cardW) / 2;
  const topY = (pageHeightMm - finalTotalH) / 2;

  const frontY = topY + labelHeightMm;
  const backY = frontY + frontH + spacingMm + labelHeightMm;

  return {
    pageWidthMm,
    pageHeightMm,
    frontRect: { x: startX, y: frontY, w: cardW, h: frontH },
    backRect: { x: startX, y: backY, w: cardW, h: backH },
  };
}

async function fileToJpegDataUrl(
  file: File
): Promise<{ dataUrl: string; width: number; height: number }> {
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

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () =>
        reject(new ProcessingError("Failed to encode image for PDF."));
      reader.readAsDataURL(blob);
    });

    return { dataUrl, width: canvas.width, height: canvas.height };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Arrange front and back ID card images onto a centered A4 PDF using jsPDF while preserving aspect ratio.
 */
export async function combineIdCardToPdf(
  options: IdCardCombinerOptions
): Promise<ProcessingResult> {
  if (!options.frontFile || !options.backFile) {
    throw new ProcessingError(
      "Select both front and back ID card images to combine."
    );
  }

  const [frontImg, backImg] = await Promise.all([
    fileToJpegDataUrl(options.frontFile),
    fileToJpegDataUrl(options.backFile),
  ]);

  const plan = computeIdCardPlacement({
    frontAspect: frontImg.height / frontImg.width,
    backAspect: backImg.height / backImg.width,
    orientation: options.orientation,
    arrangement: options.arrangement,
    cardWidthMm: options.cardWidthMm,
    spacingMm: options.spacingMm,
    showLabels: options.showLabels,
  });

  const doc = new jsPDF({
    orientation: options.orientation,
    unit: "mm",
    format: "a4",
  });

  if (options.showLabels) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      "FRONT",
      plan.frontRect.x + plan.frontRect.w / 2,
      plan.frontRect.y - 2,
      { align: "center" }
    );
    doc.text(
      "BACK",
      plan.backRect.x + plan.backRect.w / 2,
      plan.backRect.y - 2,
      { align: "center" }
    );
  }

  doc.addImage(
    frontImg.dataUrl,
    "JPEG",
    plan.frontRect.x,
    plan.frontRect.y,
    plan.frontRect.w,
    plan.frontRect.h
  );
  doc.addImage(
    backImg.dataUrl,
    "JPEG",
    plan.backRect.x,
    plan.backRect.y,
    plan.backRect.w,
    plan.backRect.h
  );

  const pdfBlob = doc.output("blob");
  if (!(pdfBlob instanceof Blob) || pdfBlob.size === 0) {
    throw new ProcessingError("Generated A4 PDF was empty.");
  }

  return {
    blob: pdfBlob,
    filename: `kagojkit-id-card-a4-${options.orientation}.pdf`,
  };
}
