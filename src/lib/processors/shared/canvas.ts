import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  assertSafeImageDimensions,
  MAX_SAFE_IMAGE_DIMENSION,
} from "@/lib/processors/shared/files";

export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  readonly source: CanvasImageSource;
  readonly release: () => void;
}

/**
 * Decode a browser File into a CanvasImageSource with dimension-bomb protection and an explicit cleanup callback.
 */
export async function decodeImageFile(
  file: File,
  maxDimension = MAX_SAFE_IMAGE_DIMENSION
): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        assertSafeImageDimensions(
          bitmap.width,
          bitmap.height,
          file.name,
          maxDimension
        );
      } catch (err) {
        bitmap.close();
        throw err;
      }
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap,
        release: () => bitmap.close(),
      };
    } catch (err) {
      if (err instanceof ProcessingError) {
        throw err;
      }
      // Fall through to HTMLImageElement decoding
    }
  }

  return await new Promise<DecodedImage>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        assertSafeImageDimensions(
          img.naturalWidth,
          img.naturalHeight,
          file.name,
          maxDimension
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
        return;
      }
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        source: img,
        release: () => URL.revokeObjectURL(objectUrl),
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new ProcessingError(
          `"${file.name}" could not be decoded as a supported image.`
        )
      );
    };

    img.src = objectUrl;
  });
}

/**
 * Export an HTMLCanvasElement to a Blob and reject if encoding fails.
 */
export async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          reject(new ProcessingError("Failed to encode canvas output."));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

/**
 * Release canvas backing store memory.
 */
export function disposeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

