import { PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type JpgToPdfPageSize = "a4" | "letter" | "fit";
export type JpgToPdfOrientation = "auto" | "portrait" | "landscape";

export interface JpgToPdfOptions {
  readonly pageSize: JpgToPdfPageSize;
  readonly orientation: JpgToPdfOrientation;
  readonly marginPt?: number;
}

export interface JpgByteSource {
  readonly name: string;
  readonly bytes: Uint8Array;
}

const PAGE_DIMENSIONS: Record<"a4" | "letter", { width: number; height: number }> =
  {
    a4: { width: 595.28, height: 841.89 },
    letter: { width: 612, height: 792 },
  };

/**
 * Convert one or more JPG/JPEG byte buffers into a single PDF document, preserving aspect ratio.
 */
export async function jpgBytesToPdf(
  sources: readonly JpgByteSource[],
  options: JpgToPdfOptions
): Promise<ProcessingResult> {
  if (sources.length === 0) {
    throw new ProcessingError("Select at least one JPG image to convert.");
  }

  const margin = Math.max(0, options.marginPt ?? 24);
  const doc = await PDFDocument.create();

  for (const source of sources) {
    let embeddedImage;
    try {
      embeddedImage = await doc.embedJpg(source.bytes);
    } catch {
      throw new ProcessingError(
        `"${source.name}" could not be embedded as a valid JPG/JPEG image.`
      );
    }

    const imgWidth = embeddedImage.width;
    const imgHeight = embeddedImage.height;

    if (options.pageSize === "fit") {
      const page = doc.addPage([imgWidth, imgHeight]);
      page.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: imgWidth,
        height: imgHeight,
      });
      continue;
    }

    const base = PAGE_DIMENSIONS[options.pageSize];
    const isLandscape =
      options.orientation === "landscape" ||
      (options.orientation === "auto" && imgWidth > imgHeight);

    const pageWidth = isLandscape ? base.height : base.width;
    const pageHeight = isLandscape ? base.width : base.height;

    const maxDrawWidth = Math.max(10, pageWidth - margin * 2);
    const maxDrawHeight = Math.max(10, pageHeight - margin * 2);
    const scale = Math.min(maxDrawWidth / imgWidth, maxDrawHeight / imgHeight);

    const drawWidth = imgWidth * scale;
    const drawHeight = imgHeight * scale;
    const x = (pageWidth - drawWidth) / 2;
    const y = (pageHeight - drawHeight) / 2;

    const page = doc.addPage([pageWidth, pageHeight]);
    page.drawImage(embeddedImage, {
      x,
      y,
      width: drawWidth,
      height: drawHeight,
    });
  }

  const blob = await savePdfBlob(doc);
  const firstFile = sources[0]?.name ?? "images";

  return {
    blob,
    filename: buildOutputFilename(firstFile, "converted", "pdf"),
  };
}

/**
 * Convert multiple browser JPG/JPEG File objects into a single PDF document.
 */
export async function jpgFilesToPdf(
  files: readonly File[],
  options: JpgToPdfOptions
): Promise<ProcessingResult> {
  if (files.length === 0) {
    throw new ProcessingError("Select at least one JPG image to convert.");
  }

  const sources: JpgByteSource[] = [];
  for (const file of files) {
    const bytes = await readFileAsBytes(file);
    sources.push({ name: file.name, bytes });
  }

  return jpgBytesToPdf(sources, options);
}

