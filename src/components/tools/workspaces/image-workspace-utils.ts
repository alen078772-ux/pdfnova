"use client";

import { useEffect, useState } from "react";
import { decodeImageFile } from "@/lib/processors/shared/canvas";

export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
}

/**
 * Create and reliably revoke an object URL for a Blob preview.
 */
export function useBlobPreviewUrl(blob: Blob | null): string | null {
  const [entry, setEntry] = useState<{ blob: Blob; url: string } | null>(
    null
  );

  useEffect(() => {
    if (!blob) {
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    const frameId = requestAnimationFrame(() => {
      setEntry({ blob, url: objectUrl });
    });

    return () => {
      cancelAnimationFrame(frameId);
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  return blob && entry?.blob === blob ? entry.url : null;
}

/**
 * Decode a selected image file to read its pixel dimensions.
 */
export function useImageDimensions(
  file: File | null
): ImageDimensions | null {
  const [entry, setEntry] = useState<
    (ImageDimensions & { blob: Blob }) | null
  >(null);

  useEffect(() => {
    if (!file) {
      return;
    }

    let cancelled = false;
    decodeImageFile(file)
      .then((decoded) => {
        if (!cancelled) {
          setEntry({
            blob: file,
            width: decoded.width,
            height: decoded.height,
          });
        }
        decoded.release();
      })
      .catch(() => {
        if (!cancelled) {
          setEntry(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [file]);

  return file && entry?.blob === file
    ? { width: entry.width, height: entry.height }
    : null;
}

export function formatDimensions(dims: ImageDimensions | null): string {
  return dims ? `${dims.width} × ${dims.height} px` : "";
}
