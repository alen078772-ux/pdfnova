import type { SelectedFileItem, ToolUploadConfig } from "@/types/file-tool";

export interface UploadValidationResult {
  readonly nextFiles: SelectedFileItem[];
  readonly acceptedCount: number;
  readonly rejectedCount: number;
  readonly duplicateCount: number;
  readonly errorMessage: string | null;
}

export function formatUploadBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function isAcceptedUploadFile(
  file: File,
  config: ToolUploadConfig
): boolean {
  const lowerName = file.name.toLowerCase();
  const matchesExtension =
    config.acceptExtensions.length === 0 ||
    config.acceptExtensions.some((ext) =>
      lowerName.endsWith(ext.toLowerCase())
    );
  const matchesMime =
    file.type.length > 0 && config.acceptMimeTypes.includes(file.type);

  return matchesExtension || matchesMime;
}

export function isDuplicateUploadFile(
  candidate: File,
  existing: readonly SelectedFileItem[]
): boolean {
  return existing.some(
    (item) =>
      item.file.name === candidate.name &&
      item.file.size === candidate.size &&
      item.file.lastModified === candidate.lastModified
  );
}

export function createClientFileId(file: File, index: number): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${file.name}-${file.size}-${file.lastModified}-${index}`;
}

/**
 * Validate incoming files from drag-and-drop or file picker against a tool's upload config.
 * Preserves existing ordering for multi-file tools, enforces single-file restrictions,
 * rejects empty/oversized/unsupported files, and detects duplicates.
 */
function safeDisplayFilename(name: string): string {
  const cleaned = name.replace(/[\x00-\x1f\x7f]/g, "").trim();
  if (cleaned.length <= 80) {
    return cleaned || "file";
  }
  return `${cleaned.slice(0, 77)}...`;
}

export function validateIncomingFiles(
  incoming: readonly File[],
  existingFiles: readonly SelectedFileItem[],
  config: ToolUploadConfig
): UploadValidationResult {
  if (incoming.length === 0) {
    return {
      nextFiles: [...existingFiles],
      acceptedCount: 0,
      rejectedCount: 0,
      duplicateCount: 0,
      errorMessage: null,
    };
  }

  const validItems: SelectedFileItem[] = [];
  const errors: string[] = [];
  let rejectedCount = 0;
  let duplicateCount = 0;

  // For single-file tools, track duplicates only within the incoming drop;
  // for multi-file tools, also check against already-selected files.
  const seenPool: SelectedFileItem[] = config.multiple
    ? [...existingFiles]
    : [];

  for (let i = 0; i < incoming.length; i += 1) {
    const file = incoming[i];
    const displayName = safeDisplayFilename(file.name);

    if (!isAcceptedUploadFile(file, config)) {
      rejectedCount += 1;
      errors.push(
        `"${displayName}" is not a supported file type (${config.acceptExtensions.join(", ")}).`
      );
      continue;
    }

    if (!Number.isFinite(file.size) || file.size <= 0) {
      rejectedCount += 1;
      errors.push(`"${displayName}" is empty (0 bytes) and cannot be processed.`);
      continue;
    }

    if (file.size > config.maxFileSizeBytes) {
      rejectedCount += 1;
      errors.push(
        `"${displayName}" exceeds the ${formatUploadBytes(config.maxFileSizeBytes)} size limit.`
      );
      continue;
    }

    if (config.multiple && isDuplicateUploadFile(file, seenPool)) {
      duplicateCount += 1;
      errors.push(`Skipped duplicate file "${displayName}".`);
      continue;
    }

    const item: SelectedFileItem = {
      id: createClientFileId(file, i),
      file,
    };
    validItems.push(item);
    seenPool.push(item);
  }

  if (validItems.length === 0) {
    return {
      nextFiles: [...existingFiles],
      acceptedCount: 0,
      rejectedCount,
      duplicateCount,
      errorMessage: errors[0] ?? "No valid files were selected.",
    };
  }

  if (!config.multiple) {
    let singleError = errors[0] ?? null;
    if (incoming.length > 1) {
      singleError =
        errors[0] ??
        `Only one file is supported for this tool. Kept "${validItems[0].file.name}" and ignored ${incoming.length - 1} extra file(s).`;
    }
    return {
      nextFiles: [validItems[0]],
      acceptedCount: 1,
      rejectedCount: rejectedCount + Math.max(0, validItems.length - 1),
      duplicateCount,
      errorMessage: singleError,
    };
  }

  const combined = [...existingFiles, ...validItems];
  const maxFiles = config.maxFiles;
  if (typeof maxFiles === "number" && combined.length > maxFiles) {
    const kept = combined.slice(0, maxFiles);
    const acceptedHere = Math.max(0, kept.length - existingFiles.length);
    return {
      nextFiles: kept,
      acceptedCount: acceptedHere,
      rejectedCount: rejectedCount + (combined.length - maxFiles),
      duplicateCount,
      errorMessage: `You can select up to ${maxFiles} files at a time.`,
    };
  }

  return {
    nextFiles: combined,
    acceptedCount: validItems.length,
    rejectedCount,
    duplicateCount,
    errorMessage: errors[0] ?? null,
  };
}

