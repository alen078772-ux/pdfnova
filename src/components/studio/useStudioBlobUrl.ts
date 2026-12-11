"use client";

import { useEffect, useState } from "react";

/**
 * Create and automatically revoke an object URL for a Blob.
 */
export function useStudioBlobUrl(blob: Blob | null): string | null {
  const [entry, setEntry] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const id = requestAnimationFrame(() => setEntry({ blob, url }));
    return () => {
      cancelAnimationFrame(id);
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  return blob && entry?.blob === blob ? entry.url : null;
}
