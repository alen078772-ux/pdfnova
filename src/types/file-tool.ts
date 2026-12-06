export type ProcessingState = "idle" | "processing" | "success" | "error";

export interface ToolUploadConfig {
  readonly acceptMimeTypes: readonly string[];
  readonly acceptExtensions: readonly string[];
  readonly multiple: boolean;
  readonly maxFileSizeBytes: number;
  readonly maxFiles?: number;
  readonly uploadInstruction: string;
  readonly inputGuidance: string;
}

export interface SelectedFileItem {
  readonly id: string;
  readonly file: File;
}

export interface ProcessingResult {
  readonly blob: Blob;
  readonly filename: string;
}

