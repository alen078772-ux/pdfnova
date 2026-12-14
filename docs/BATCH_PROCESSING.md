# KagojKit Client-Side Batch Processing & ZIP Export

KagojKit provides a 100% browser-side batch queue engine (`src/lib/batch-queue.ts`) and reusable workspace UI (`src/components/tools/BatchQueueWorkspace.tsx`). All files remain in browser memory with zero server uploads.

## Supported Tools (Phase C, Step 1)

1. **Rotate PDF (`/rotate-pdf`)** — Default concurrency `2`
2. **Protect PDF (`/protect-pdf`)** — Default concurrency `2`
3. **PDF to PDF/A (`/pdf-to-pdfa`)** — Default concurrency `2`
4. **PDF to PowerPoint (`/pdf-to-powerpoint`)** — Concurrency `1` (canvas rasterization memory safety)

Each supported tool preserves its existing **Single File** workflow and adds a **Batch Queue (ZIP)** mode tab.

## Queue Features

- **Per-file states:** `queued`, `processing`, `completed`, `failed`, `cancelled`
- **Controls:** Start, Pause, Resume, Cancel (via `AbortController`), Retry Failed, Remove individual items, Clear queue
- **Collision-safe output naming:** Deterministic duplicate output filename resolution (`file.pdf`, `file (2).pdf`, etc.)
- **ZIP Export:** Bundles completed outputs using `JSZip` along with `batch-manifest.json` and `batch-manifest.txt` summarizing succeeded, failed, and cancelled items
- **Error isolation:** Individual malformed, empty, or encrypted PDF failures do not abort valid files in the queue

## Excluded Tools (By Design)

- **Multi-input combiners** (`merge-pdf`, `jpg-to-pdf`, `id-card-combiner`, `passport-photo-sheet`, `compare-pdf`): Require combining or comparing multiple inputs into a single output rather than 1-to-1 batch conversion.
- **Interactive per-page/coordinate editors** (`edit-pdf`, `sign-pdf`, `redact-pdf`, `organize-pdf`, `crop-pdf`, `extract-pdf-pages`, `delete-pdf-pages`, `split-pdf`): Require document-specific visual selection or page coordinates per file.
- **Heavy WASM/worker tools** (`ocr-pdf`, `pdf-to-word`, `pdf-to-excel`): Excluded from the initial batch release to avoid excessive browser memory consumption across concurrent multi-document OCR/layout pipelines.

