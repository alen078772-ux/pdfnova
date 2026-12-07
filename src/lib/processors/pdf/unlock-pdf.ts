"use client";

import { PDFDocument } from "pdf-lib";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  canvasToBlob,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export interface UnlockPdfOptions {
  readonly password: string;
}

/**
 * Decrypt a password-protected PDF in the browser using the user-supplied password
 * and export an unencrypted PDF by rendering each authorized page.
 */
export async function unlockPdfFile(
  file: File,
  options: UnlockPdfOptions
): Promise<ProcessingResult> {
  if (!options.password || options.password.length === 0) {
    throw new ProcessingError(
      "Enter the PDF's existing password to unlock it."
    );
  }

  const bytes = await readFileAsBytes(file);
  const pdfjs = await getPdfJs();

  const loadingTask = pdfjs.getDocument({
    data: bytes,
    password: options.password,
  });

  let pdfDocument: Awaited<typeof loadingTask.promise>;
  try {
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => {});
    const name = error instanceof Error ? error.name : "";
    const message = error instanceof Error ? error.message.toLowerCase() : "";

    if (
      name === "PasswordException" ||
      message.includes("incorrect password") ||
      message.includes("password")
    ) {
      throw new ProcessingError(
        "Incorrect password or unsupported PDF encryption. Please verify the password."
      );
    }

    throw new ProcessingError(
      `"${file.name}" could not be unlocked. It may use an unsupported encryption scheme or be corrupted.`
    );
  }

  try {
    const totalPages = pdfDocument.numPages;
    if (totalPages === 0) {
      throw new ProcessingError("The unlocked PDF contains no pages.");
    }

    const outDoc = await PDFDocument.create();
    const renderScale = 2;

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      const page = await pdfDocument.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale: renderScale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        disposeCanvas(canvas);
        page.cleanup();
        throw new ProcessingError("Canvas 2D context is unavailable.");
      }

      let jpgBlob: Blob;
      try {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvas, viewport: renderViewport }).promise;
        jpgBlob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      } finally {
        disposeCanvas(canvas);
        page.cleanup();
      }

      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const embedded = await outDoc.embedJpg(jpgBytes);
      const outPage = outDoc.addPage([
        baseViewport.width,
        baseViewport.height,
      ]);
      outPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });
    }

    const blob = await savePdfBlob(outDoc);
    return {
      blob,
      filename: buildOutputFilename(file.name, "unlocked", "pdf"),
    };
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

