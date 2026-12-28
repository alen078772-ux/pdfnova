# Phase G.66.3.2 — Image Resize & WebP/HEIC Batch Integration Report

Date: 2026-12-28
Branch: `rebrand/kagojkit`

## Scope

Completed batch integration for both remaining image tools:

- `resize-image-kb` — Resize Image to KB
- `webp-heic-converter` — WebP / HEIC Converter

Both tools now provide a Single File / Batch Queue (ZIP) switch using the shared
`BatchModeSwitch` and `BatchQueueWorkspace` components and the existing
`runBatchQueue` / `buildBatchZipArchive` engine. No second batch engine or ZIP
utility was introduced.

## Implementation Summary

### Resize Image to KB (`resize-image-kb`)

- Added batch mode with shared resize settings: target KB/MB, output format
  (JPG, PNG, WebP), max width/height, aspect-ratio lock, and maximum quality.
- Preserved the existing single-file workflow and previews. Single-file upload
  config still accepts one file; batch accepts up to 25 files (20 MB each).
- Sequential processing (`concurrency={1}`) with per-file progress, overall
  progress, individual Save buttons, retry failed, cancellation, and ZIP
  download containing successful outputs plus manifest files.
- Honest target-KB behavior:
  - `resizeImageToKb` returns `targetReached`, `actualBytes`, `targetBytes`,
    final dimensions, and a human-readable note.
  - Batch processing calls `assertResizeTargetReached`; an output that still
    exceeds the target is recorded as a failed batch item with the actual
    smallest achievable output size instead of being reported as completed.
  - ZIP archives include only items that genuinely met the target.
  - Single mode shows an error/partial state with the actual failure size when
    the target cannot be reached; the closest preview remains available for
    inspection.
- Aspect ratio is preserved by dimension calculation; PNG/WebP leave alpha
  transparent while JPG fills a white background.
- Output names are deterministic (`<base>-<target>kb.<ext>`) and de-duplicated
  by the shared engine (`(2)`, `(3)`, ...).

### WebP / HEIC Converter (`webp-heic-converter`)

- Completed the batch workspace using the shared queue engine with shared
  target format (WebP, JPG, PNG) and quality controls.
- Sequential processing with per-file status, overall progress, individual
  downloads, retry failed, cancellation, and ZIP download with manifests.
- Hardened the processor:
  - Rejects unsupported input types before decoding.
  - Rejects invalid target formats and non-finite quality values.
  - Propagates cancellation signals through single-file, HEIC fallback, and
    batch processing.
  - Cleans up canvases and decoded bitmaps in `finally` blocks.
- Format honesty: HEIC/HEIF is supported as an **input** (native browser
  decoding where available, otherwise local `heic2any` fallback). Encoding
  targets are strictly WebP, JPG, or PNG; the tool never claims HEIC output.
- Legacy batch ZIP builder now sanitizes traversal paths in `zipFilename`
  entries and keeps unique archive names.

## Shared Batch Engine Hardening

Targeted additions in `src/lib/batch-queue.ts` and `BatchQueueWorkspace.tsx`:

- Maximum file count enforcement (from upload config, default workflow limit 25
  for both image tools).
- Per-file size limits (20 MB resize, 25 MB WebP/HEIC).
- Total batch input byte ceiling: `MAX_BATCH_TOTAL_INPUT_BYTES = 250 MB`.
- Accumulated output byte ceiling: `MAX_BATCH_TOTAL_OUTPUT_BYTES = 500 MB`,
  including already completed items on retry.
- ZIP input byte ceiling: `MAX_BATCH_ZIP_INPUT_BYTES = 250 MB`.
- Duplicate execution prevention:
  - UI guard via `isRunningRef` blocks starting the queue twice concurrently.
  - Engine-level active item ID set prevents the same item IDs from being
    processed concurrently by two queue runs.
- Cancellation propagates through item-level `AbortSignal`; cancelled items
  release outputs and are excluded from ZIP packaging.
- Delayed blob URL revocation (10 s) and unmount cleanup for all individually
  downloaded files and ZIP downloads.
- Per-file actual output size and notes shown in the queue UI.

## Privacy, Memory, and Security

- 100% client-side processing remains intact: no uploads, external APIs,
  telemetry, or persistent image storage were added.
- Existing CSP, offline behavior, and service-worker cache restrictions were
  not weakened.
- Image decoding uses `decodeImageFile` dimension-bomb protection
  (`16384px` max side, `100,000,000` pixel ceiling) before canvas allocation,
  and canvases are disposed after encoding.
- Filename sanitization from G.66.3.1 (`ensureUniqueFilename`,
  `sanitizeFilename`, download sanitization) is preserved and reused for ZIP and
  individual downloads.
- Irreversible PDF redaction security remains `NOT_FULLY_VERIFIED`; this phase
  did not alter or re-verify redaction behavior.

## Tests Added

New file: `tests/image-batch-g6632.test.ts` — **16 new behavioral tests**:

1. Resize target-reached result with deterministic filename and cleanup.
2. PNG dimension reduction preserving aspect ratio to meet target.
3. Honest target-miss result reporting actual failure size and batch failure
   enforcement.
4. Aspect-preserving bounds computation and quality clamping.
5. Validation of target size bounds and unsupported output formats.
6. Mid-flight cancellation propagation plus decoded bitmap release.
7. Max-file and total-input byte limits in `createBatchQueueItems`.
8. Accumulated output byte limit preserving earlier successes.
9. Already completed outputs counted toward output limit.
10. Default output ceiling and ZIP input size limit rejection.
11. Concurrent duplicate queue execution prevention.
12. Mid-flight batch cancellation propagation and no output retention.
13. WebP/HEIC rejection of unsupported inputs, target formats, and non-finite
    quality before decoding.
14. WebP/HEIC batch isolation of per-file size errors, shared settings/signal
    propagation, and valid ZIP output.
15. Pre-aborted WebP/HEIC batch cancellation.
16. Traversal and duplicate ZIP entry sanitization in the legacy batch ZIP
    builder.

Preserved:
- All 35 G.66.3.1 tests (`tests/batch-security.test.ts`).
- All existing WebP/HEIC batch tests (`tests/webp-heic-batch.test.ts`).
- All 482 baseline Vitest tests.

## Browser Verification

Extended `scripts/verify-g39-browser-matrix.mjs` with batch flows for both tools
using synthetic valid PNG (including a Unicode-named file) and corrupted image
fixtures.

Executed against the production build (`next start`):

- Chromium (Chrome installed at `C:\Program Files\Google\Chrome\Application\chrome.exe`):
  - `resize-image-kb` batch: 3 files → 2 completed JPGs + 1 failed corrupt JPG,
    visible `Failed: 1`, individual `.jpg` download valid JPEG, ZIP contains
    two valid JPEG entries plus `batch-manifest.json` and `batch-manifest.txt`.
    Result: **PASS**.
  - `webp-heic-converter` batch: 3 files → 2 completed WebPs + 1 failed corrupt
    WebP, visible `Failed: 1`, individual `.webp` download valid WebP, ZIP
    contains two valid WebP entries plus manifests. Result: **PASS**.
  - Client-side privacy checks: 0 external requests, 0 non-GET requests,
    0 page errors.
- WebKit (Playwright WebKit 27.2 Windows simulation):
  - Existing flows all pass, plus `resizeImageKbBatch` and
    `webpHeicConverterBatch` both **PASS**.
  - 0 external requests, 0 non-GET requests, 0 console errors, 0 page errors.
- Firefox: NOT_RUN (Windows Firefox recovery remains exhausted; no recovery
  attempts repeated).
- Responsive matrix: 63 checks, 0 overflow failures.

## Quality Gates

| Gate | Result | Exit Code |
| --- | --- | --- |
| Focused Vitest (new + WebP batch + G.66.3.1) | 59 passed | 0 |
| `npm test` | 498 passed / 62 files, 0 failed | 0 |
| `npm run lint` | 0 errors, 0 warnings | 0 |
| `npx next typegen` | generated successfully | 0 |
| `npx tsc --noEmit` | 0 errors | 0 |
| `npm run build` | production build success, 68 static pages generated | 0 |
| `git diff --check` | clean (CRLF warnings only) | 0 |
| `npm audit` | 0 vulnerabilities | 0 |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 |
| Browser matrix (`scripts/verify-g39-browser-matrix.mjs`) | Chromium & WebKit image batch flows pass | 0 |

Tool inventory: 49 tools preserved.

## Remaining Technical Limitations

- HEIC/HEIF decoding depends on browser support or the local `heic2any`
  fallback; some proprietary or newer HEIC variants may still be rejected,
  and HEIC is not an encoding output.
- Batch items that cannot achieve the target KB size are intentionally marked
  failed with their actual output size and are not included in the ZIP; the
  single-file mode retains the closest preview for inspection and download.
- Browser browser-native Canvas encoders determine WebP/JPEG/PNG compression
  behavior; quality/size outcomes may vary slightly across engines.
- Playwright WebKit on Windows is a simulation, not native macOS/iOS Safari.
- Irreversible PDF redaction export security remains `NOT_FULLY_VERIFIED` and
  is outside this phase's scope.
