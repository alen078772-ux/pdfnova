# Phase G.66.4 — PDF Compression & Rotation Batch Processing Report

Date: 2026-12-28
Branch: `rebrand/kagojkit`
Base commit: `bb8bc0f443a02714bff22cd6007846580880ec27`
Status: **PASS** (all mandatory gates passed; Firefox Windows verification remains NOT_RUN)

## G66_4 Field Checklist

| Field | Evidence |
| --- | --- |
| `G66_4_STATUS` | **PASS** — complete honest batch processing for `compress-pdf-kb` and `rotate-pdf` implemented, tested, browser-verified, and quality-gated. |
| `BASE_COMMIT` | `bb8bc0f443a02714bff22cd6007846580880ec27` |
| `BRANCH` | `rebrand/kagojkit` |
| `TOOLS_CHANGED` | `compress-pdf-kb`, `rotate-pdf` (49-tool inventory preserved). |
| `COMPRESSION_BATCH` | PASS — multi-file upload, shared settings, sequential processing, independent validation/status, real progress, individual downloads, ZIP + manifests, retry failed, cancellation propagation, partial success, deterministic order. |
| `ROTATION_BATCH` | PASS — multi-file upload, shared 90/180/270 angle and all/selected scope, per-file page-range validation, sequential processing, status/downloads/ZIP/retry/cancel/partial success, metadata-only rotation with normalization. |
| `COMPRESSION_HONESTY` | PASS — reports original bytes, actual output bytes, actual reduction %, requested target, target reached flag, valid PDF structure, page count; batch target misses fail with closest achievable size and are excluded from ZIP; single target misses show an error status with actual size. |
| `ROTATION_CORRECTNESS` | PASS — rotates `/Rotate` metadata without rasterizing, normalizes existing rotations into 0/90/180/270, preserves page count/order/content/boxes/dimensions, rejects malformed/encrypted PDFs and invalid page selections. |
| `SINGLE_MODE_PRESERVED` | PASS — single-file upload configs override batch config to `multiple: false`; existing single workflows and downloads remain functional. |
| `BATCH_SAFEGUARDS` | PASS — G.66.3.1/G.66.3.2 sanitization, duplicate-name handling, file-count (25), per-file (50 MB), total input (250 MB), output (500 MB), ZIP input (250 MB), duplicate-run prevention, cancellation, retry output accounting, blob URL cleanup preserved. |
| `PRIVACY` | PASS — 100% browser-local; Chrome and WebKit runs recorded 0 external requests, 0 non-GET requests, 0 page errors; no uploads, server conversion, analytics, persistent storage, or sensitive-content logging added. |
| `TESTS` | PASS — 25 new behavioral tests; total **523 passed / 63 files** (baseline 498 preserved). |
| `BROWSER_MATRIX` | PASS — Chrome 156.0.8078.80 and Playwright WebKit 27.2 flows pass; Edge quick flows pass; responsive matrix 63 checks / 0 overflow failures; PDF batch mobile checks pass. |
| `FIREFOX` | **NOT_RUN** — Windows Firefox recovery remains exhausted from prior G.66.3.2 work; no new recovery attempts; Linux CI Firefox coverage preserved. |
| `WEBKIT_NOTE` | Playwright WebKit 27.2 on Windows is a compatibility simulation, **not** native macOS/iOS Safari. |
| `QUALITY_GATES` | PASS — see gate table below (all exit code 0, zero failures/errors/warnings/vulnerabilities). |
| `REDACTION_SECURITY` | `NOT_FULLY_VERIFIED` — unchanged; this phase did not expand, alter, or re-audit irreversible PDF redaction. |
| `LIMITATIONS` | Documented below (unachievable compression targets, explicit rasterizing presets, malformed/encrypted rejection, WebKit simulation, Firefox NOT_RUN). |

## Scope

Completed the remaining batch integration gaps for the two PDF tools that
already shared the batch shell:

- `compress-pdf-kb` — Compress PDF to KB
- `rotate-pdf` — Rotate PDF

Both tools continue to use the existing shared `BatchModeSwitch`,
`BatchQueueWorkspace`, `runBatchQueue`, and `buildBatchZipArchive` engine. No
second queue engine, ZIP builder, or duplicated processor was introduced.

## Findings From Baseline Review

1. Compression batch UI already existed, but target-miss items were marked
   `completed` and included in the success ZIP because the batch processor
   returned the closest output without enforcing the requested target.
2. Single-mode compression set a success state even when the requested target
   was not reached.
3. Custom `structural` compression with a requested target silently switched to
   the rasterizing `reencode` path instead of preserving the explicit strategy.
4. Rotation batch lacked sequential concurrency (`concurrency={1}`), lacked
   pre-start validation, did not propagate the batch cancellation signal into
   `rotatePdfFile`, and did not validate/normalize invalid or accumulated page
   rotation metadata.
5. Both tool configs declared `multiple: false` despite the batch workspace,
   and the single-mode upload zones did not explicitly override the now
   batch-capable configs.

## Actual Changes

### `src/lib/processors/smart/compress-pdf-kb.ts`

- Added `assertCompressTargetReached(result)`, which throws a
  `ProcessingError` when a target was requested and actual output bytes still
  exceed it. The error reports the requested target, the closest achievable
  actual output size, actual reduction percentage, and page count.
- Fixed explicit `custom` + `structural` strategy selection so a requested
  target cannot silently force rasterizing re-encoding. If the structural
  result cannot meet the target, the batch item fails honestly with the actual
  output size.
- Existing result fields (`originalBytes`, `actualBytes`, `bytesSaved`,
  `targetBytes`, `reductionPercent`, `targetReached`, `pageCount`,
  `preservesVectors`, `note`) continue to be computed from actual generated
  bytes.

### `src/components/tools/workspaces/SmartWorkspaces.tsx`

- Added single-mode upload override (`multiple: false`) so batch config does
  not change single-file selection.
- Added pre-start batch target validation (10 KB–51,200 KB / 50 MB).
- Batch processor now invokes `assertCompressTargetReached(result)`; target
  misses become failed items with the real closest size, retain no ZIP output,
  and are excluded from the successful archive.
- Single mode now sets an error state and an explicit
  `Target not reached: closest output is …` message when a target is missed
  while still exposing the actual output/result honestly.
- Updated the local-only privacy/target explanation note.

### `src/lib/processors/pdf/rotate-pdf.ts`

- Added `RotatePdfOptions.signal` and abort checks before loading, during page
  iteration, and before/after saving.
- Added runtime validation for angle (`90 | 180 | 270`) and scope
  (`all | selected`), plus rejection of empty page selections.
- Added rotation normalization into `0 | 90 | 180 | 270`, preventing
  accumulated rotations outside the standard quarter-turn set.
- Returns `RotatePdfResult` metadata (`angle`, `totalPages`,
  `rotatedPageCount`, `note`) and updates only page rotation metadata via
  `pdf-lib`; page content streams, page order, dimensions, and boxes are not
  rasterized or rewritten.
- `rotatePdfFile` propagates the signal through file reading and processing.

### `src/components/tools/workspaces/CorePdfWorkspaces.tsx`

- Added single-mode upload override (`multiple: false`).
- Added batch pre-start validation for empty selected-page input.
- Rotation batch now runs sequentially (`concurrency={1}`), propagates the
  batch `AbortSignal`, reports real progress (15% after file processing begins,
  100% on completion), and preserves the existing single-mode
  `ActiveToolShell` workflow.

### `src/components/tools/BatchQueueWorkspace.tsx`

- Batch item notes use status-aware colors (`completed` green, failures amber)
  so target-miss and validation notes are not styled as success.

### Configuration, descriptions, and FAQs

- `src/config/tool-configs.ts`: both `compress-pdf-kb` and `rotate-pdf` are now
  `multiple: true`, `maxFiles: 25`, `maxFileSizeBytes: 50 MB`, with batch-aware
  upload instructions/guidance.
- `src/config/tools.ts`: descriptions updated for batch ZIP downloads and
  compression honesty/rotation angles.
- `src/config/tool-faqs.ts`: FAQs updated for batch limits, target-miss
  behavior, rotation angles/normalization, page-range validation, privacy, and
  batch memory safeguards.

### Browser verification script

- `scripts/verify-g39-browser-matrix.mjs` now generates multi-page, pre-rotated,
  padded, malformed, and Unicode fixtures; inspects PDF page counts and
  rotation metadata directly and inside ZIP archives; parses batch manifests.
- Added shared PDF batch browser flows for Chromium and WebKit covering:
  multi-upload, shared compression settings and 10 KB target, target-miss
  failure with actual size (`129.5 KB`, 0% reduction), corrupt PDF failure,
  individual downloads, ZIP contents/manifests, retry-failed, queued →
  processing → completed/failed status transitions, rotation 90/180 with
  existing-rotation normalization, repeat execution after Clear, selected page
  range partial failure and invalid selection blocking, single-mode upload
  preservation and output validation, and 390px mobile batch usability.
- Added hydration waits to remove WebKit/Edge upload-before-hydration races
  observed while running the matrix; existing image batch, sign, form, merge,
  download regression, and responsive flows preserved.

## Compression Honesty Details

- Single and batch results calculate reduction from actual bytes:
  `bytesSaved = originalBytes - actualBytes`,
  `reductionPercent = round(bytesSaved / originalBytes * 100)`.
- Requested target is compared against actual generated blob size; success is
  never claimed when actual bytes exceed the target.
- Batch target misses fail with an error containing target, closest achievable
  actual size, reduction, and page count, and are excluded from the ZIP.
- Successful batch items include individually downloadable valid PDFs and
  appear in `batch-manifest.json` / `batch-manifest.txt`; failed/skipped items
  are listed with their error and no output filename.
- Original browser input files are never modified; structural compression
  preserves vectors and pages unless the user explicitly selects a rasterizing
  preset/strategy. Malformed and encrypted PDFs fail with truthful validation
  errors instead of fabricated success.
- Observed batch compression result: `padded-over-target.pdf` failed
  `Target 10.0 KB not reached. Closest achievable output was 129.5 KB
  (0% reduction, 2 pages).`; `corrupt.pdf` failed parsing; only the valid
  target-reaching `small-target-original.pdf` (2 pages) was included in the ZIP.

## Rotation Correctness Details

- Only `/Rotate` metadata is updated; content streams remain byte-length
  identical in tests for mixed page sizes and custom CropBox data.
- Existing rotations are normalized before adding the selected angle:
  `[90, 0, 270] + 90°` → `[180, 90, 0]`; `[90, 0, 270] + 180°` →
  `[270, 180, 90]`.
- Selected ranges are parsed per file after loading that PDF, so `2-3`
  succeeds on a 3-page file and fails independently on a 1-page file without
  blocking other queue items.
- Invalid inputs (angle `45`, invalid scope, malformed PDF, encrypted PDF,
  out-of-range/inverted/empty range) are rejected with descriptive
  `ProcessingError` messages.
- Batch rotation is sequential, uses the shared cancellation signal, produces
  unique duplicate-safe output names, and excludes failed files from ZIP.

## Preserved Safeguards

- Filename sanitization and traversal protection from G.66.3.1.
- Duplicate output name de-duplication (`(2)`, `(3)`, …) in individual outputs
  and ZIP entries.
- Batch limits: max 25 PDFs, 50 MB per file, 250 MB total batch input, 500 MB
  accumulated/max output (including completed items on retry), 250 MB ZIP input.
- Duplicate concurrent execution prevention (UI guard + engine active-item IDs).
- Cancellation propagation through item-level `AbortSignal`; cancelled items
  release outputs and are excluded from ZIP.
- Delayed blob URL revocation (10 s) and unmount cleanup for individual and ZIP
  downloads.
- Existing image dimension/pixel safeguards remain untouched.
- No new dependencies were added.

## Tests Added

New file: `tests/pdf-batch-g664.test.ts` — **25 behavioral tests**:

Compression (12):
1. Single-file actual bytes, reduction percentage, page count, valid PDF,
   metadata stripping, and original-file immutability.
2. Target-reached batch assertion succeeds only when actual bytes fit and
   filename reflects target KB.
3. Unachievable target reports actual failure size, does not claim success,
   and `assertCompressTargetReached` throws the truthful error.
4. Explicit structural strategy is preserved even with a target requested.
5. Malformed and encrypted PDFs rejected with truthful errors.
6. Multi-file sequential deterministic ordering, Unicode names, duplicate
   output de-duplication, valid page counts/content, and valid ZIP with
   manifests.
7. Partial batch failures for malformed/encrypted PDFs excluded from ZIP and
   accurately reflected in manifest counts.
8. Target-miss batch items fail with actual size, are excluded from ZIP, while
   target-reaching items remain successful.
9. Retry failed items only and never reprocess completed PDFs.
10. Retry failed items cannot bypass accumulated output byte limits.
11. Mid-flight cancellation propagates into compression, marks items cancelled,
    and produces no ZIP outputs.
12. PDF batch file-count, per-file, and total-input limits enforced from config.

Rotation (13):
13. 90° all-pages rotation preserves valid structure, page count/order, and
    original input bytes.
14. 180° all-pages rotation.
15. 270° all-pages rotation.
16. Existing rotation normalization for `[90, 180, 270, 0] + 90°`.
17. Selected page ranges rotate independently and deduplicate repeated pages.
18. Mixed page sizes, media/crop boxes, ordering, and content streams preserved.
19. Invalid ranges, malformed PDFs, and encrypted PDFs rejected truthfully.
20. Unsupported runtime angles and scopes rejected.
21. Pre-aborted signal propagates through single and batch rotation without
    output.
22. Multi-file sequential rotation with shared settings, partial failures,
    duplicate-safe names, valid PDF outputs, and ZIP manifests.
23. Per-file selected range validation isolates an out-of-range file without
    blocking valid files.
24. Retry failed rotation items without reprocessing completed PDFs.
25. Single-file rotate workflow and input immutability preserved.

Preserved baseline: all 498 existing Vitest tests pass; total **523 tests / 63
files** (baseline 62 files plus the new test file).

## Browser Verification

Executed `node scripts/verify-g39-browser-matrix.mjs` against the production
build (`next start`) on 2026-12-28; **exit code 0**.

Actual engines/versions from `results.json`:

- Chrome: **Google Chrome (system binary) 156.0.8078.80**.
- WebKit: **Playwright WebKit 27.2 (Windows simulation — NOT native
  macOS/iOS Safari)**.
- Edge: **Edge 159.0.4402.78**.
- Firefox: **NOT_RUN** (Windows Firefox recovery exhausted; Linux CI coverage
  preserved).

### Chrome PDF batch results

- Compression batch (`compressBatch`): **PASS**
  - 3 uploaded: `small-target.pdf` (2 pages), `padded-over-target.pdf`
    (132,645 B), `corrupt.pdf`.
  - Shared settings: Custom → Lossless Structural Only, metadata stripping
    disabled, 10 KB target.
  - Status: `Failed: 2`, target-miss text visible, corrupt PDF error visible,
    transitions observed `["queued", "processing", "completed", "failed"]`.
  - Individual download: `small-target-original.pdf`, valid PDF, 2 pages,
    1,117 B.
  - ZIP: `kagojkit-compressed-pdfs-results.zip`, entries
    `small-target-original.pdf`, `batch-manifest.json`, `batch-manifest.txt`
    (1 valid PDF, target miss and corrupt excluded); manifest `totalFiles: 3`,
    `completedCount: 1`, `failedOrSkippedCount: 2`.
  - Retry Failed re-ran only failed items; `Failed: 2` remained visible.
- Compression single (`compressSingle`): **PASS**
  - Input `multiple: false`, output `small-target-compressed-recommended.pdf`
    valid 2-page PDF, 1,069 B; single target-miss state
    `Target not reached:` visible for the padded file.
- Rotation batch (`rotateBatch`): **PASS**
  - 3 uploaded: `rot-pages.pdf` with existing rotations `[90,0,270]`,
    `corrupt.pdf`, `sample-b.pdf`.
  - Shared 90° all-pages rotation. Failed: 1 (corrupt), statuses observed
    `["queued", "processing", "completed", "failed"]`.
  - Individual download `rot-pages-rotated-90.pdf`: 3 pages, rotations
    `[180,90,0]`.
  - ZIP `kagojkit-rotated-pdfs-results.zip`: 2 valid PDFs plus manifests;
    `sample-b-rotated-90.pdf` 1 page `[90]`; corrupt excluded; manifest
    `totalFiles: 3`, `completedCount: 2`, `failedOrSkippedCount: 1`.
  - Retry Failed preserved 2 completed / 1 failed.
  - Repeat execution after Clear with shared 180°: `sample-b-rotated-180.pdf`
    `[180]`, `rot-pages-rotated-180.pdf` `[270,180,90]` — PASS.
  - Selected range `2-3` with angle 180°: 3-page file completed with rotations
    `[90,180,90]`; 1-page file failed with
    `outside the document's 1 pages`; ZIP completed count 1.
  - Empty selected range blocked before start with
    `Enter at least one page number...` alert and no ZIP started.
- Rotation single (`rotateSingle`): **PASS**
  - Input `multiple: false`; output `sample-a-rotated-90.pdf`, valid 1-page
    PDF with rotation `[90]`.
- Mobile batch usability at 390×844: both `compressPdfBatchMobile` and
  `rotatePdfBatchMobile` **PASS** (`overflow: false`, dropzone visible, ZIP
  button visible inside viewport).
- Chrome privacy: 0 external requests, 0 non-GET requests, 0 page errors.
- Download regression (rapid double-click guard, delayed revocation, unmount
  cleanup) and existing batch ZIP check: PASS.

### WebKit results

- All 13 flows **PASS**: `mergePdf`, `pdfToJpg`, `watermarkPdf`,
  `imageConverterZip`, `webpHeicConverter`, `resizeImageKbBatch`,
  `webpHeicConverterBatch`, `compressPdfBatch`, `compressPdfSingle`,
  `rotatePdfBatch`, `rotatePdfSingle`, `signPdf`, `pdfFormCreator`.
- Privacy/errors: 0 external requests, 0 non-GET requests, 0 console errors,
  0 page errors.

### Edge quick results

- Version Edge 159.0.4402.78; `watermarkPdf`, `signPdf`, `pdfFormCreator` all
  PASS; 0 page errors.

### Responsive matrix

- 7 breakpoints × 9 routes = 63 checks; 0 overflow failures.

## Quality Gates

| Gate | Result | Exit Code |
| --- | --- | --- |
| Focused Vitest (`pdf-batch-g664`, `compress-pdf-kb`, `processors`, `batch-security`, `image-batch-g6632`) | 5 files / 100 passed | 0 |
| `npm test` | 63 files / 523 passed, 0 failed | 0 |
| `npm run lint` | 0 errors, 0 warnings | 0 |
| `npx next typegen` | route types generated successfully | 0 |
| `npx tsc --noEmit` | 0 errors | 0 |
| `npm run build` | production build success, 68 static pages generated | 0 |
| `git diff --check` | clean (CRLF normalization warnings only) | 0 |
| `npm audit` | 0 vulnerabilities | 0 |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 |
| Browser matrix (`node scripts/verify-g39-browser-matrix.mjs`) | Chrome, WebKit, Edge, mobile PDF batch flows PASS | 0 |

Tool inventory: **49** tools preserved.

## Remaining Technical Limitations

- A requested target KB may be technically unachievable without unacceptable
  quality loss or page/object removal; KagojKit reports the actual achievable
  size and marks batch items failed rather than fabricating success.
- Batch target-miss items are intentionally excluded from the success ZIP;
  the original local input file remains unchanged. Single mode exposes the
  closest produced output with explicit target-miss status.
- JPEG re-encoding presets are explicitly rasterizing strategies chosen by the
  user; they can reduce text sharpness/vector editability and are disclosed in
  the preset tradeoff text. No preset silently removes pages, text,
  annotations, or forms; structural mode preserves page content/vectors.
- Malformed and password-protected/encrypted PDFs are rejected with truthful
  validation errors; encrypted PDFs must be unlocked by the user outside the
  tool first.
- Rotation changes page rotation metadata only; content is not rasterized.
  Page-range validation is per file, so one file with fewer pages fails only
  that item in batch mode.
- Playwright WebKit on Windows is a simulation, not native macOS/iOS Safari.
- Firefox verification on Windows is **NOT_RUN** (recovery exhausted);
  Firefox remains covered by the Linux CI matrix.
- Irreversible PDF redaction security remains `NOT_FULLY_VERIFIED` and was not
  expanded or re-audited in this phase.
