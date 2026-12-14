import { PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { decodeSignatureDataUrl } from "@/lib/processors/pdf/sign-pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type RepairOutcome =
  | "repaired"
  | "partially_recovered"
  | "unrecoverable";

export type RepairStageName =
  | "stage_a_inspect"
  | "stage_b_pdflib"
  | "stage_c_pdfjs"
  | "stage_d_reconstruct"
  | "stage_e_verify"
  | "stage_f_report";

export interface RepairStageRecord {
  readonly stage: RepairStageName;
  readonly label: string;
  readonly status: "passed" | "warning" | "failed" | "skipped";
  readonly detail: string;
}

export interface PdfStructureInspection {
  readonly filename: string;
  readonly byteLength: number;
  readonly hasHeader: boolean;
  readonly headerOffset: number;
  readonly hasEof: boolean;
  readonly hasTrailer: boolean;
  readonly hasXref: boolean;
  readonly isEncrypted: boolean;
  readonly issues: readonly string[];
}

export interface RepairedOutputVerification {
  readonly hasPdfSignature: boolean;
  readonly pageCount: number;
  readonly pagesRendered: number;
  readonly extractableTextPages: number;
  readonly pageDimensions: ReadonlyArray<{ width: number; height: number }>;
}

export interface RepairPdfReportData {
  readonly filename: string;
  readonly outcome: RepairOutcome;
  readonly method: "pdflib_rebuild" | "pdfjs_raster_recovery" | "none";
  readonly inspection: PdfStructureInspection;
  readonly stages: readonly RepairStageRecord[];
  readonly originalPageCount: number | null;
  readonly recoveredPageCount: number;
  readonly verification: RepairedOutputVerification | null;
  readonly warnings: readonly string[];
  readonly failureReason?: string;
}

export interface RepairPdfExecutionResult {
  readonly report: RepairPdfReportData;
  readonly repairedResult: ProcessingResult | null;
  readonly reportResult: ProcessingResult;
}

export interface RecoveredPageRaster {
  readonly pageIndex: number;
  readonly pngBytes: Uint8Array;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly hasText: boolean;
}

export interface PdfJsRecoveryBackend {
  recoverPages: (bytes: Uint8Array) => Promise<{
    totalPages: number;
    pages: RecoveredPageRaster[];
    warnings: string[];
  }>;
  verifyOutput: (
    outBytes: Uint8Array
  ) => Promise<{ pagesRendered: number; extractableTextPages: number }>;
}

/**
 * Stage A: Inspect raw PDF bytes for header, xref, trailer, EOF, and encryption markers.
 */
export function inspectPdfStructure(
  bytes: Uint8Array,
  filename: string
): PdfStructureInspection {
  if (!bytes || bytes.byteLength === 0) {
    return {
      filename,
      byteLength: 0,
      hasHeader: false,
      headerOffset: -1,
      hasEof: false,
      hasTrailer: false,
      hasXref: false,
      isEncrypted: false,
      issues: ["File is empty (0 bytes)."],
    };
  }

  const headLen = Math.min(bytes.length, 2048);
  const headText = new TextDecoder("latin1").decode(bytes.subarray(0, headLen));
  const headerOffset = headText.indexOf("%PDF-");
  const hasHeader = headerOffset !== -1;

  const fullText = new TextDecoder("latin1").decode(bytes);
  const hasEof = fullText.includes("%%EOF");
  const hasTrailer =
    fullText.includes("trailer") || fullText.includes("/Type /XRef");
  const hasXref = fullText.includes("xref") || fullText.includes("/XRef");
  const isEncrypted = /\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(
    fullText
  );

  const issues: string[] = [];
  if (!hasHeader) {
    issues.push("Missing %PDF- header signature.");
  } else if (headerOffset > 0) {
    issues.push(
      `Leading non-PDF bytes detected before %PDF- header (offset ${headerOffset}).`
    );
  }
  if (!hasXref) {
    issues.push("Cross-reference (xref) table or stream is missing or damaged.");
  }
  if (!hasTrailer) {
    issues.push("PDF trailer dictionary is missing or malformed.");
  }
  if (!hasEof) {
    issues.push("Missing %%EOF marker (file may be truncated).");
  }
  if (isEncrypted) {
    issues.push("Document appears to be encrypted or password-protected.");
  }

  return {
    filename,
    byteLength: bytes.byteLength,
    hasHeader,
    headerOffset,
    hasEof,
    hasTrailer,
    hasXref,
    isEncrypted,
    issues,
  };
}

/**
 * Default browser PDF.js backend for tolerant parsing, page rendering, and output verification.
 */
export const browserPdfJsBackend: PdfJsRecoveryBackend = {
  async recoverPages(bytes) {
    if (typeof window === "undefined" || typeof document === "undefined") {
      throw new ProcessingError(
        "PDF.js recovery requires a browser canvas environment."
      );
    }
    const pdfjs = await getPdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
    const warnings: string[] = [];
    const pages: RecoveredPageRaster[] = [];

    try {
      const doc = await task.promise;
      const totalPages = doc.numPages;
      try {
        for (let i = 1; i <= totalPages; i += 1) {
          let canvas: HTMLCanvasElement | null = null;
          try {
            const page = await doc.getPage(i);
            try {
              const base = page.getViewport({ scale: 1.0 });
              const scale = Math.min(1.8, Math.max(1.0, 1100 / base.width));
              const viewport = page.getViewport({ scale });

              let hasText = false;
              try {
                const txt = await page.getTextContent();
                hasText = txt.items.some(
                  (it) => "str" in it && it.str.trim().length > 0
                );
              } catch {
                hasText = false;
              }

              canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.floor(viewport.width));
              canvas.height = Math.max(1, Math.floor(viewport.height));
              const ctx = canvas.getContext("2d");
              if (!ctx) {
                warnings.push(`Page ${i}: 2D canvas unavailable.`);
                continue;
              }
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvas, canvasContext: ctx, viewport }).promise;

              const dataUrl = canvas.toDataURL("image/png");
              const { bytes: pngBytes } = decodeSignatureDataUrl(dataUrl);
              pages.push({
                pageIndex: i - 1,
                pngBytes,
                widthPt: base.width,
                heightPt: base.height,
                hasText,
              });
            } finally {
              page.cleanup();
            }
          } catch (err) {
            warnings.push(
              `Page ${i} could not be recovered: ${err instanceof Error ? err.message : "unknown error"}`
            );
          } finally {
            if (canvas) {
              canvas.width = 0;
              canvas.height = 0;
            }
          }
        }
      } finally {
        await doc.cleanup();
      }
      return { totalPages, pages, warnings };
    } finally {
      await task.destroy().catch(() => {});
    }
  },

  async verifyOutput(outBytes) {
    if (typeof window === "undefined" || typeof document === "undefined") {
      throw new ProcessingError(
        "Browser PDF.js verification requires a browser environment."
      );
    }
    const pdfjs = await getPdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(outBytes) });
    let pagesRendered = 0;
    let extractableTextPages = 0;

    try {
      const doc = await task.promise;
      try {
        for (let i = 1; i <= doc.numPages; i += 1) {
          const page = await doc.getPage(i);
          let canvas: HTMLCanvasElement | null = null;
          try {
            try {
              const txt = await page.getTextContent();
              if (
                txt.items.some((it) => "str" in it && it.str.trim().length > 0)
              ) {
                extractableTextPages += 1;
              }
            } catch {
              // ignore text check failure
            }

            const viewport = page.getViewport({ scale: 0.5 });
            canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.floor(viewport.width));
            canvas.height = Math.max(1, Math.floor(viewport.height));
            const ctx = canvas.getContext("2d");
            if (ctx) {
              await page.render({ canvas, canvasContext: ctx, viewport }).promise;
              pagesRendered += 1;
            }
          } finally {
            if (canvas) {
              canvas.width = 0;
              canvas.height = 0;
            }
            page.cleanup();
          }
        }
      } finally {
        await doc.cleanup();
      }
    } finally {
      await task.destroy().catch(() => {});
    }

    return { pagesRendered, extractableTextPages };
  },
};

/**
 * Build a downloadable Markdown repair report.
 */
export function buildRepairReportResult(
  report: RepairPdfReportData
): ProcessingResult {
  const lines: string[] = [
    "# KagojKit PDF Repair Report",
    "",
    `- **Source File:** ${report.filename} (${report.inspection.byteLength} bytes)`,
    `- **Outcome:** ${report.outcome.toUpperCase()}`,
    `- **Method:** ${report.method}`,
    `- **Original Page Count:** ${report.originalPageCount ?? "Unknown"}`,
    `- **Recovered Page Count:** ${report.recoveredPageCount}`,
    "",
    "## Stage A — Structural Inspection",
    `- Header (%PDF-): ${report.inspection.hasHeader ? `Found (offset ${report.inspection.headerOffset})` : "Missing"}`,
    `- Cross-reference (xref): ${report.inspection.hasXref ? "Present" : "Missing/Damaged"}`,
    `- Trailer: ${report.inspection.hasTrailer ? "Present" : "Missing/Malformed"}`,
    `- EOF (%%EOF): ${report.inspection.hasEof ? "Present" : "Missing"}`,
    `- Encrypted: ${report.inspection.isEncrypted ? "Yes" : "No"}`,
    "",
    "## Recovery Pipeline Stages",
  ];

  for (const s of report.stages) {
    lines.push(`- **${s.label}** [${s.status.toUpperCase()}]: ${s.detail}`);
  }

  if (report.warnings.length > 0) {
    lines.push("", "## Warnings");
    for (const w of report.warnings) {
      lines.push(`- ${w}`);
    }
  }

  if (report.verification) {
    lines.push(
      "",
      "## Stage E — Output Verification",
      `- PDF signature valid: ${report.verification.hasPdfSignature ? "Yes" : "No"}`,
      `- Verified page count: ${report.verification.pageCount}`,
      `- Pages rendered cleanly: ${report.verification.pagesRendered}`,
      `- Pages with extractable text: ${report.verification.extractableTextPages}`
    );
  }

  if (report.failureReason) {
    lines.push("", `## Failure Reason`, report.failureReason);
  }

  const bytes = new TextEncoder().encode(lines.join("\n"));
  return {
    blob: createBlob(bytes, "text/markdown;charset=utf-8"),
    filename: buildOutputFilename(report.filename, "repair-report", "md"),
  };
}

/**
 * Execute the staged PDF repair pipeline (Stages A-F) entirely in memory.
 */
export async function repairPdfBytes(
  bytes: Uint8Array,
  filename: string,
  backend: PdfJsRecoveryBackend = browserPdfJsBackend
): Promise<RepairPdfExecutionResult> {
  const stages: RepairStageRecord[] = [];
  const warnings: string[] = [];

  // Stage A: Structural inspection
  const inspection = inspectPdfStructure(bytes, filename);
  stages.push({
    stage: "stage_a_inspect",
    label: "Stage A — Structural Inspection",
    status: inspection.issues.length === 0 ? "passed" : "warning",
    detail:
      inspection.issues.length === 0
        ? "Valid header, xref, trailer, and EOF markers."
        : inspection.issues.join(" "),
  });

  if (inspection.byteLength === 0) {
    const report: RepairPdfReportData = {
      filename,
      outcome: "unrecoverable",
      method: "none",
      inspection,
      stages: [
        ...stages,
        {
          stage: "stage_f_report",
          label: "Stage F — Repair Report",
          status: "passed",
          detail: "Empty file reported as unrecoverable.",
        },
      ],
      originalPageCount: 0,
      recoveredPageCount: 0,
      verification: null,
      warnings: [],
      failureReason: "File is empty (0 bytes) and cannot be repaired.",
    };
    return {
      report,
      repairedResult: null,
      reportResult: buildRepairReportResult(report),
    };
  }

  if (inspection.isEncrypted) {
    const report: RepairPdfReportData = {
      filename,
      outcome: "unrecoverable",
      method: "none",
      inspection,
      stages: [
        ...stages,
        {
          stage: "stage_f_report",
          label: "Stage F — Repair Report",
          status: "passed",
          detail: "Encrypted PDF cannot be repaired without decryption.",
        },
      ],
      originalPageCount: null,
      recoveredPageCount: 0,
      verification: null,
      warnings: ["Use Unlock PDF first if you are authorized to decrypt this file."],
      failureReason:
        "Password-protected or encrypted PDFs cannot be repaired directly.",
    };
    return {
      report,
      repairedResult: null,
      reportResult: buildRepairReportResult(report),
    };
  }

  // Stage B: Attempt normal pdf-lib loading (trimming leading garbage before %PDF- if present)
  let candidateBytes = bytes;
  if (inspection.headerOffset > 0) {
    candidateBytes = bytes.subarray(inspection.headerOffset);
    warnings.push(
      `Trimmed ${inspection.headerOffset} leading non-PDF byte(s) before %PDF- header.`
    );
  }

  let outBytes: Uint8Array | null = null;
  let method: RepairPdfReportData["method"] = "none";
  let originalPageCount: number | null = null;
  let recoveredPageCount = 0;

  try {
    const srcDoc = await PDFDocument.load(candidateBytes);
    const count = srcDoc.getPageCount();
    if (count > 0) {
      originalPageCount = count;
      stages.push({
        stage: "stage_b_pdflib",
        label: "Stage B — Direct Structure Rebuild (pdf-lib)",
        status: "passed",
        detail: `Loaded ${count} page(s); rebuilding clean cross-reference table and trailer.`,
      });

      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(
        srcDoc,
        Array.from({ length: count }, (_, i) => i)
      );
      for (const page of copied) {
        outDoc.addPage(page);
      }
      outBytes = await outDoc.save();
      recoveredPageCount = count;
      method = "pdflib_rebuild";
      warnings.push(
        "Rebuilt PDF structure may drop interactive AcroForm fields, bookmarks, or unsupported annotations."
      );
      stages.push({
        stage: "stage_c_pdfjs",
        label: "Stage C — Tolerant PDF.js Recovery",
        status: "skipped",
        detail: "Skipped because Stage B preserved full vector/text structure.",
      });
    }
  } catch (err) {
    stages.push({
      stage: "stage_b_pdflib",
      label: "Stage B — Direct Structure Rebuild (pdf-lib)",
      status: "failed",
      detail: `Standard parser failed (${err instanceof Error ? err.message : "malformed structure"}); attempting tolerant PDF.js recovery.`,
    });
  }

  // Stage C & D: Tolerant pdfjs-dist recovery if Stage B failed
  if (!outBytes) {
    try {
      const recovered = await backend.recoverPages(candidateBytes);
      originalPageCount = recovered.totalPages;
      warnings.push(...recovered.warnings);

      if (recovered.pages.length === 0) {
        throw new ProcessingError(
          "No recoverable pages could be extracted from this PDF."
        );
      }

      stages.push({
        stage: "stage_c_pdfjs",
        label: "Stage C — Tolerant PDF.js Recovery",
        status:
          recovered.pages.length === recovered.totalPages ? "passed" : "warning",
        detail: `Recovered ${recovered.pages.length} of ${recovered.totalPages} page(s) via tolerant PDF.js parser.`,
      });

      const outDoc = await PDFDocument.create();
      for (const pageInfo of recovered.pages) {
        const embedded = await outDoc.embedPng(pageInfo.pngBytes);
        const outPage = outDoc.addPage([pageInfo.widthPt, pageInfo.heightPt]);
        outPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: pageInfo.widthPt,
          height: pageInfo.heightPt,
        });
      }
      outBytes = await outDoc.save();
      recoveredPageCount = recovered.pages.length;
      method = "pdfjs_raster_recovery";
      warnings.push(
        "Pages recovered via raster fallback are image-backed and may lose selectable text, forms, annotations, bookmarks, and metadata."
      );
    } catch (err) {
      stages.push({
        stage: "stage_c_pdfjs",
        label: "Stage C — Tolerant PDF.js Recovery",
        status: "failed",
        detail: err instanceof Error ? err.message : "PDF.js recovery failed.",
      });
      const report: RepairPdfReportData = {
        filename,
        outcome: "unrecoverable",
        method: "none",
        inspection,
        stages: [
          ...stages,
          {
            stage: "stage_f_report",
            label: "Stage F — Repair Report",
            status: "passed",
            detail: "Document marked unrecoverable; no misleading PDF exported.",
          },
        ],
        originalPageCount,
        recoveredPageCount: 0,
        verification: null,
        warnings,
        failureReason:
          err instanceof Error
            ? err.message
            : "This PDF is too severely damaged to recover safely.",
      };
      return {
        report,
        repairedResult: null,
        reportResult: buildRepairReportResult(report),
      };
    }
  }

  stages.push({
    stage: "stage_d_reconstruct",
    label: "Stage D — Fresh PDF Reconstruction",
    status: "passed",
    detail: `Constructed fresh PDF (${outBytes.byteLength} bytes, ${recoveredPageCount} pages).`,
  });

  // Stage E: Verify reopened PDF & rendering
  let verification: RepairedOutputVerification | null = null;
  try {
    const outHead = new TextDecoder("latin1").decode(outBytes.subarray(0, 16));
    const hasPdfSignature = outHead.startsWith("%PDF-");
    if (!hasPdfSignature || outBytes.byteLength === 0) {
      throw new ProcessingError("Reconstructed output lacks a valid %PDF- signature.");
    }

    const reopened = await PDFDocument.load(outBytes);
    const verifiedCount = reopened.getPageCount();
    if (verifiedCount === 0 || verifiedCount !== recoveredPageCount) {
      throw new ProcessingError(
        "Reconstructed PDF page count verification failed."
      );
    }

    const pageDimensions = Array.from({ length: verifiedCount }, (_, i) => {
      const { width, height } = reopened.getPage(i).getSize();
      return { width, height };
    });

    const renderStats = await backend.verifyOutput(outBytes);
    if (renderStats.pagesRendered !== verifiedCount) {
      throw new ProcessingError(
        `Only ${renderStats.pagesRendered} of ${verifiedCount} output pages rendered cleanly.`
      );
    }

    verification = {
      hasPdfSignature,
      pageCount: verifiedCount,
      pagesRendered: renderStats.pagesRendered,
      extractableTextPages: renderStats.extractableTextPages,
      pageDimensions,
    };

    stages.push({
      stage: "stage_e_verify",
      label: "Stage E — Output Verification & Rendering",
      status: "passed",
      detail: `Verified %PDF- signature, ${verifiedCount} page(s) reopened & rendered cleanly.`,
    });
  } catch (err) {
    stages.push({
      stage: "stage_e_verify",
      label: "Stage E — Output Verification & Rendering",
      status: "failed",
      detail: err instanceof Error ? err.message : "Output verification failed.",
    });
    const report: RepairPdfReportData = {
      filename,
      outcome: "unrecoverable",
      method: "none",
      inspection,
      stages,
      originalPageCount,
      recoveredPageCount: 0,
      verification: null,
      warnings,
      failureReason:
        err instanceof Error
          ? err.message
          : "Repaired PDF failed structural or rendering verification.",
    };
    return {
      report,
      repairedResult: null,
      reportResult: buildRepairReportResult(report),
    };
  }

  const outcome: RepairOutcome =
    originalPageCount !== null && recoveredPageCount < originalPageCount
      ? "partially_recovered"
      : "repaired";

  stages.push({
    stage: "stage_f_report",
    label: "Stage F — Repair Report",
    status: "passed",
    detail: `Outcome classified as ${outcome.toUpperCase()}.`,
  });

  const report: RepairPdfReportData = {
    filename,
    outcome,
    method,
    inspection,
    stages,
    originalPageCount,
    recoveredPageCount,
    verification,
    warnings,
  };

  return {
    report,
    repairedResult: {
      blob: createBlob(outBytes, "application/pdf"),
      filename: buildOutputFilename(filename, "repaired", "pdf"),
    },
    reportResult: buildRepairReportResult(report),
  };
}

/**
 * Repair a browser PDF File locally without uploading bytes to any server.
 */
export async function repairPdfFile(
  file: File,
  backend: PdfJsRecoveryBackend = browserPdfJsBackend
): Promise<RepairPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return repairPdfBytes(bytes, file.name, backend);
}

