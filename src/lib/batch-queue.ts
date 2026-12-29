import JSZip from "jszip";
import { ProcessingError, getErrorMessage } from "@/lib/processors/shared/errors";
import { createBlob, formatFileSize } from "@/lib/processors/shared/files";
import type { ProcessingResult, ToolUploadConfig } from "@/types/file-tool";

export const MAX_BATCH_TOTAL_INPUT_BYTES = 250 * 1024 * 1024;
export const MAX_BATCH_TOTAL_OUTPUT_BYTES = 500 * 1024 * 1024;
export const MAX_BATCH_ZIP_INPUT_BYTES = 250 * 1024 * 1024;

export interface BatchResourceLimits {
  readonly maxTotalInputBytes?: number;
  readonly maxTotalOutputBytes?: number;
  readonly maxZipInputBytes?: number;
}

export type BatchItemStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export interface BatchQueueItem {
  readonly id: string;
  readonly file: File;
  readonly sourceFilename: string;
  readonly sizeBytes: number;
  readonly status: BatchItemStatus;
  readonly progress: number;
  readonly output: ProcessingResult | null;
  readonly outputFilename: string | null;
  readonly error: string | null;
  readonly note?: string | null;
}

export interface BatchQueueSummary {
  readonly total: number;
  readonly queued: number;
  readonly processing: number;
  readonly completed: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly overallPercent: number;
}

export interface BatchProcessContext {
  readonly itemId: string;
  readonly signal: AbortSignal;
  readonly reportProgress: (percent: number) => void;
}

export type BatchFileProcessor = (
  file: File,
  context: BatchProcessContext
) => Promise<ProcessingResult>;

export interface BatchZipArchiveResult {
  readonly zipResult: ProcessingResult;
  readonly includedCount: number;
  readonly failedCount: number;
  readonly manifestEntries: readonly BatchManifestEntry[];
}

export interface BatchManifestEntry {
  readonly sourceFilename: string;
  readonly outputFilename: string | null;
  readonly status: BatchItemStatus;
  readonly sizeBytes: number;
  readonly error: string | null;
}

let itemCounter = 0;
const activeBatchItemIds = new Set<string>();

function generateStableItemId(): string {
  itemCounter += 1;
  return `batch-item-${itemCounter}-${Date.now().toString(36)}`;
}

/**
 * Sanitize a filename before placing it in an archive: strip directory
 * components, drive prefixes, control characters, and traversal segments.
 */
function sanitizeFilename(desiredFilename: string): string {
  let name = desiredFilename
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, "")
    .replace(/\\/g, "/")
    .trim();
  name = name.replace(/^[A-Za-z]:/, "");
  const slashIndex = name.lastIndexOf("/");
  if (slashIndex >= 0) {
    name = name.slice(slashIndex + 1);
  }
  name = name.replace(/[<>:"|?*]/g, "_");
  name = name.replace(/^\.+/, "").trim();
  name = name.replace(/[. ]+$/g, "").trim();
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name.replace(/\.[^.]*$/, ""))) {
    name = `_${name}`;
  }
  return name || "output.bin";
}

/**
 * Guarantee unique filenames (preserving extension) to prevent ZIP collisions.
 */
export function ensureUniqueFilename(
  desiredFilename: string,
  usedNamesLower: Set<string>
): string {
  const raw = sanitizeFilename(desiredFilename);
  const lastDot = raw.lastIndexOf(".");
  const rawBase = lastDot > 0 ? raw.slice(0, lastDot) : raw;
  const ext = lastDot > 0 ? raw.slice(lastDot).slice(0, 16) : "";
  const base = (rawBase.slice(0, 180).trim() || "output");
  const trimmed = `${base}${ext}`;

  if (!usedNamesLower.has(trimmed.toLowerCase())) {
    usedNamesLower.add(trimmed.toLowerCase());
    return trimmed;
  }

  let suffix = 2;
  while (suffix < 10000) {
    const candidate = `${base} (${suffix})${ext}`;
    if (!usedNamesLower.has(candidate.toLowerCase())) {
      usedNamesLower.add(candidate.toLowerCase());
      return candidate;
    }
    suffix += 1;
  }

  const fallback = `${base}-${Date.now()}${ext}`;
  usedNamesLower.add(fallback.toLowerCase());
  return fallback;
}

function isFileExtensionAllowed(
  filename: string,
  uploadConfig?: ToolUploadConfig
): boolean {
  if (!uploadConfig || uploadConfig.acceptExtensions.length === 0) {
    return true;
  }
  const lower = filename.toLowerCase();
  return uploadConfig.acceptExtensions.some((ext) =>
    lower.endsWith(ext.toLowerCase())
  );
}

/**
 * Create batch queue entries from uploaded files, validating empty, oversized, and unsupported files safely.
 */
export function createBatchQueueItems(
  files: readonly File[],
  uploadConfig?: ToolUploadConfig,
  limits?: BatchResourceLimits
): BatchQueueItem[] {
  const maxTotalInputBytes =
    limits?.maxTotalInputBytes ?? MAX_BATCH_TOTAL_INPUT_BYTES;
  const maxFiles = uploadConfig?.maxFiles;
  let accumulatedInputBytes = 0;

  return files.map((file, index) => {
    let validationError: string | null = null;
    if (maxFiles !== undefined && index >= maxFiles) {
      validationError = `Batch limit: a maximum of ${maxFiles} files can be queued at once.`;
    } else if (file.size === 0) {
      validationError = `"${file.name}" is empty (0 bytes).`;
    } else if (
      uploadConfig &&
      file.size > uploadConfig.maxFileSizeBytes
    ) {
      const maxMb = Math.round(uploadConfig.maxFileSizeBytes / (1024 * 1024));
      validationError = `"${file.name}" exceeds the ${maxMb} MB limit.`;
    } else if (!isFileExtensionAllowed(file.name, uploadConfig)) {
      validationError = `"${file.name}" has an unsupported file extension.`;
    } else if (accumulatedInputBytes + file.size > maxTotalInputBytes) {
      validationError = `Batch input size limit (${formatFileSize(maxTotalInputBytes)}) would be exceeded by "${file.name}".`;
    } else {
      accumulatedInputBytes += file.size;
    }

    return {
      id: generateStableItemId(),
      file,
      sourceFilename: file.name,
      sizeBytes: file.size,
      status: validationError ? "failed" : "queued",
      progress: 0,
      output: null,
      outputFilename: null,
      error: validationError,
      note: null,
    };
  });
}

/**
 * Compute aggregate counts and overall percentage for a batch queue.
 */
export function computeBatchSummary(
  items: readonly BatchQueueItem[]
): BatchQueueSummary {
  const total = items.length;
  let queued = 0;
  let processing = 0;
  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  let progressSum = 0;

  for (const item of items) {
    if (item.status === "queued") queued += 1;
    else if (item.status === "processing") processing += 1;
    else if (item.status === "completed") completed += 1;
    else if (item.status === "failed") failed += 1;
    else if (item.status === "cancelled") cancelled += 1;

    if (
      item.status === "completed" ||
      item.status === "failed" ||
      item.status === "cancelled"
    ) {
      progressSum += 100;
    } else if (item.status === "processing") {
      progressSum += Math.max(0, Math.min(99, item.progress));
    }
  }

  return {
    total,
    queued,
    processing,
    completed,
    failed,
    cancelled,
    overallPercent: total > 0 ? Math.round(progressSum / total) : 0,
  };
}

/**
 * Reset failed or cancelled items back to queued for retry.
 */
export function resetFailedItemsForRetry(
  items: readonly BatchQueueItem[]
): BatchQueueItem[] {
  return items.map((item) =>
    item.status === "failed" || item.status === "cancelled"
      ? {
          ...item,
          status: "queued",
          progress: 0,
          output: null,
          outputFilename: null,
          error: null,
          note: null,
        }
      : item
  );
}

/**
 * Process queued items in memory-conscious batches with bounded concurrency (default 2) and AbortSignal support.
 */
export async function runBatchQueue(
  initialItems: readonly BatchQueueItem[],
  processor: BatchFileProcessor,
  options: {
    readonly concurrency?: number;
    readonly signal?: AbortSignal;
    readonly isPaused?: () => boolean;
    readonly onItemsChange?: (items: BatchQueueItem[]) => void;
    readonly maxTotalOutputBytes?: number;
  } = {}
): Promise<BatchQueueItem[]> {
  const concurrency = Math.max(1, Math.min(4, options.concurrency ?? 2));
  const maxTotalOutputBytes =
    options.maxTotalOutputBytes ?? MAX_BATCH_TOTAL_OUTPUT_BYTES;
  const items = initialItems.map((it) => ({ ...it }));
  const usedOutputNames = new Set<string>();
  let accumulatedOutputBytes = 0;

  for (const existing of items) {
    if (existing.status === "completed" && existing.outputFilename) {
      usedOutputNames.add(existing.outputFilename.toLowerCase());
    }
    if (existing.status === "completed" && existing.output) {
      accumulatedOutputBytes += existing.output.blob.size;
    }
  }

  const notify = () => {
    options.onItemsChange?.(items.map((it) => ({ ...it })));
  };

  let nextCursor = 0;

  const claimNextIndex = (): number | null => {
    while (nextCursor < items.length) {
      const idx = nextCursor;
      nextCursor += 1;
      if (
        items[idx].status === "queued" &&
        !activeBatchItemIds.has(items[idx].id)
      ) {
        return idx;
      }
    }
    return null;
  };

  const workerLoop = async () => {
    while (true) {
      if (options.signal?.aborted || options.isPaused?.()) {
        return;
      }
      const idx = claimNextIndex();
      if (idx === null) {
        return;
      }

      const current = items[idx];
      activeBatchItemIds.add(current.id);
      items[idx] = {
        ...current,
        status: "processing",
        progress: 0,
        error: null,
      };
      notify();

      const controller = new AbortController();
      const onOuterAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onOuterAbort, { once: true });

      try {
        if (options.signal?.aborted) {
          throw new ProcessingError("Batch item cancelled.");
        }
        const result = await processor(current.file, {
          itemId: current.id,
          signal: controller.signal,
          reportProgress: (pct) => {
            if (items[idx].status === "processing") {
              const safe = Number.isFinite(pct)
                ? Math.max(0, Math.min(100, Math.round(pct)))
                : 0;
              items[idx] = {
                ...items[idx],
                progress: safe,
              };
              notify();
            }
          },
        });

        if (options.signal?.aborted) {
          items[idx] = {
            ...items[idx],
            status: "cancelled",
            progress: 0,
            output: null,
            outputFilename: null,
            error: "Cancelled by user.",
          };
        } else if (
          accumulatedOutputBytes + result.blob.size >
          maxTotalOutputBytes
        ) {
          items[idx] = {
            ...items[idx],
            status: "failed",
            progress: 0,
            output: null,
            outputFilename: null,
            error: `Batch output size limit (${formatFileSize(maxTotalOutputBytes)}) exceeded by "${current.sourceFilename}".`,
            note: null,
          };
        } else {
          const uniqueOutName = ensureUniqueFilename(
            result.filename,
            usedOutputNames
          );
          accumulatedOutputBytes += result.blob.size;
          const resultNote =
            "note" in result && typeof result.note === "string"
              ? result.note
              : null;
          items[idx] = {
            ...items[idx],
            status: "completed",
            progress: 100,
            output: { ...result, filename: uniqueOutName },
            outputFilename: uniqueOutName,
            error: null,
            note: resultNote,
          };
        }
      } catch (err) {
        if (options.signal?.aborted) {
          items[idx] = {
            ...items[idx],
            status: "cancelled",
            progress: 0,
            output: null,
            outputFilename: null,
            error: "Cancelled by user.",
          };
        } else {
          items[idx] = {
            ...items[idx],
            status: "failed",
            progress: 0,
            output: null,
            outputFilename: null,
            error: getErrorMessage(err, `Failed to process "${current.sourceFilename}".`),
          };
        }
      } finally {
        activeBatchItemIds.delete(current.id);
        options.signal?.removeEventListener("abort", onOuterAbort);
        notify();
      }
    }
  };

  const workers = Array.from({ length: concurrency }, () => workerLoop());
  await Promise.all(workers);

  if (options.signal?.aborted) {
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].status === "queued") {
        items[i] = {
          ...items[i],
          status: "cancelled",
          progress: 0,
          error: "Cancelled by user.",
        };
      }
    }
    notify();
  }

  return items;
}

/**
 * Package all completed batch outputs + a summary manifest into a single downloadable ZIP archive.
 */
export async function buildBatchZipArchive(
  items: readonly BatchQueueItem[],
  zipBaseName = "kagojkit-batch",
  onProgress?: (percent: number) => void,
  limits?: BatchResourceLimits
): Promise<BatchZipArchiveResult> {
  const completedItems = items.filter(
    (it) => it.status === "completed" && it.output !== null
  );
  if (completedItems.length === 0) {
    throw new ProcessingError(
      "No completed outputs are available to package into a ZIP archive."
    );
  }

  const maxZipInputBytes =
    limits?.maxZipInputBytes ?? MAX_BATCH_ZIP_INPUT_BYTES;
  const totalZipInputBytes = completedItems.reduce(
    (sum, item) => sum + (item.output?.blob.size ?? 0),
    0
  );
  if (totalZipInputBytes > maxZipInputBytes) {
    throw new ProcessingError(
      `ZIP archive input size (${formatFileSize(totalZipInputBytes)}) exceeds the ${formatFileSize(maxZipInputBytes)} limit.`
    );
  }

  onProgress?.(10);
  const zip = new JSZip();
  const usedNames = new Set<string>(["batch-manifest.json", "batch-manifest.txt"]);

  const manifestEntries: BatchManifestEntry[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.status === "completed" && item.output) {
      const safeName = ensureUniqueFilename(
        item.outputFilename ?? item.output.filename,
        usedNames
      );
      const bytes = new Uint8Array(await item.output.blob.arrayBuffer());
      zip.file(safeName, bytes);
      manifestEntries.push({
        sourceFilename: sanitizeFilename(item.sourceFilename),
        outputFilename: safeName,
        status: item.status,
        sizeBytes: item.sizeBytes,
        error: null,
      });
    } else {
      manifestEntries.push({
        sourceFilename: sanitizeFilename(item.sourceFilename),
        outputFilename: null,
        status: item.status,
        sizeBytes: item.sizeBytes,
        error: item.error ? item.error.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").slice(0, 500) : null,
      });
    }
    onProgress?.(10 + Math.round(((i + 1) / items.length) * 50));
  }

  zip.file(
    "batch-manifest.json",
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        totalFiles: items.length,
        completedCount: completedItems.length,
        failedOrSkippedCount: items.length - completedItems.length,
        entries: manifestEntries,
      },
      null,
      2
    )
  );

  const txtLines = [
    "KagojKit Batch Processing Summary",
    `Generated: ${new Date().toISOString()}`,
    `Total: ${items.length} | Completed: ${completedItems.length} | Failed/Cancelled: ${items.length - completedItems.length}`,
    "",
    ...manifestEntries.map(
      (e, idx) =>
        `${idx + 1}. ${e.sourceFilename} -> ${e.outputFilename ?? "NONE"} [${e.status}]${e.error ? ` — ${e.error}` : ""}`
    ),
  ];
  zip.file("batch-manifest.txt", txtLines.join("\n"));

  const zipBytes = await zip.generateAsync(
    { type: "uint8array", compression: "DEFLATE" },
    (meta) => {
      onProgress?.(60 + Math.round(meta.percent * 0.4));
    }
  );

  const blob = createBlob(zipBytes, "application/zip");
  onProgress?.(100);

  return {
    zipResult: {
      filename: `${zipBaseName}-results.zip`,
      blob,
    },
    includedCount: completedItems.length,
    failedCount: items.length - completedItems.length,
    manifestEntries,
  };
}

