# KagojKit — Phase 8.7.3.19 Native Windows Verification Handover

**Document Version:** 1.0  
**Prepared:** Read-only documentation retrieval from conversation history  
**Governance Status:** IMMUTABLE RELEASE FREEZE ACTIVE

---

## A. PURPOSE AND GOVERNANCE

### Why Native Windows Verification Is Required

The KagojKit Advanced PDF Crop Tool requires verification on a genuine native Windows environment because:

1. **Agent execution environment unavailable:** The isolated Linux sandbox has been permanently unavailable with `HYPERVISOR_VIRT_DISABLED` since Phase 8.7.3.4. No Linux-based execution can substitute for native Windows behavior.

2. **Browser rendering differences:** PDF.js rendering, Canvas operations, and CSS object-contain letterboxing behavior must be verified in a real browser on Windows, not simulated.

3. **File system and path handling:** Windows path semantics, line endings, and PowerShell behavior differ from Linux. The verification transcript must come from a genuine Windows PowerShell session.

4. **Browser automation unavailable:** Playwright is not configured in this project (no `playwright.config.ts/js`, no `@playwright/test` dependency), so browser tests cannot be automated and must be performed manually.

### Why Agent-Side Execution Is Unavailable

- The isolated Linux execution environment failed with `HYPERVISOR_VIRT_DISABLED` starting Phase 8.7.3.4.
- The agent has no access to native Windows PowerShell, cmd.exe, or any Windows process execution capability.
- No browser runtime, Playwright, or Selenium environment is available to the agent.

### Why Release Freeze Remains Active

| Status | Value | Since |
|--------|-------|-------|
| RELEASE VERIFICATION | BLOCKED | Phase 8.7.3.4 |
| RELEASE CERTIFICATION | WITHHELD | Phase 8.7.3.4 |
| DEPLOYMENT | BLOCKED | Phase 8.7.3.4 |
| RELEASE FREEZE | ACTIVE | Phase 8.7.3.4 |

These statuses are **immutable** until:
1. All mandatory evidence is received (4 categories)
2. Evidence completeness and authenticity are assessed
3. Explicit owner audit authorization is given
4. Independent audit completes successfully
5. Explicit owner release authorization is given

### Why Written Procedure ≠ Execution Evidence

This document is **documentation only**. It describes what the owner should do. It is **not** evidence that:
- The commands were run
- The tests passed or failed
- The browser scenarios were tested
- The PDFs were compared
- The SHA-256 hashes match

Only the **actual artifacts produced by the owner on native Windows** constitute evidence.

### SHA-256: Identity/Integrity ≠ Historical Authenticity

`Get-FileHash -Algorithm SHA256` produces a hash that proves **file identity and integrity from the moment of hashing forward** — i.e., the file hasn't changed since it was hashed. It does **not** prove:
- Who created the file
- When the file was originally created
- That the file originated from a genuine Windows verification session
- That the transcript wasn't edited after the fact

Hashes establish **file identity/integrity from hashing time forward**. They do **not** establish historical provenance or authenticity.

---

## B. ENVIRONMENT REQUIREMENTS

### Mandatory Prerequisites

| Requirement | Version / Details | Verification Command |
|-------------|-------------------|---------------------|
| Windows PowerShell | 5.1+ or PowerShell 7+ | `$PSVersionTable.PSVersion` |
| Node.js | ≥ 20.x | `node --version` |
| npm | Bundled with Node.js | `npm --version` |
| Git | Any recent version | `git --version` |
| Repository | `C:\pdfnova` | `Test-Path "C:\pdfnova\package.json"` |

### Project State Requirements

| Requirement | Verification |
|-------------|--------------|
| `package.json` exists at `C:\pdfnova` | `Test-Path "C:\pdfnova\package.json"` |
| `node_modules` populated | Directory exists with expected packages |
| Local executables present: | `Test-Path ".\node_modules\.bin\vitest.cmd"` (etc.) |
| • `.\node_modules\.bin\vitest.cmd` | Required for tests |
| • `.\node_modules\.bin\eslint.cmd` | Required for linting |
| • `.\node_modules\.bin\tsc.cmd` | Required for TypeScript |
| • `.\node_modules\.bin\next.cmd` | Required for build |

### CRITICAL: No Dependency Modifications During Freeze

**DO NOT RUN** during the active release freeze:
- `npm ci`
- `npm install`
- `npm update`
- `npm exec` with download fallback
- Any command that downloads packages

If local executables are missing (preflight check fails), mark the affected gates **NOT_AVAILABLE** and **STOP** those gates. **Do not modify dependencies.**

### Browser Requirements

- Native browser (Chrome, Edge, Firefox) on Windows
- Access to `http://localhost:3000/crop-pdf` (requires `npm run dev` running)
- Test PDFs with known rotations: 0°, 90°, 180°, 270° (create locally; do not download from untrusted sources)

---

## C. HISTORICAL POWERSHELL PROCEDURE

> **⚠️ HISTORICAL PROCEDURE RECOVERED FROM CONVERSATION HISTORY — NOT EXECUTED BY THIS AGENT**

This procedure was agreed upon in Phase 8.7.3.19 conversation history and has not been modified. It was never committed to the repository.

> **⚠️ SAFETY NOTE:** The owner must not execute any command that would violate the active release freeze (no `npm install`, `npm update`, `npm ci`, dependency downloads, Git modifications, deployments, or configuration changes). If a gate's local binary is missing, mark it NOT_AVAILABLE and STOP — do not install anything.

```powershell
# ==============================================================================
# KagojKit Phase 8.7.3.19 — Native Windows Verification Procedure
# Recovered from conversation history (Phase 8.7.3.19)
# NOT executed by the agent — owner must run on native Windows
# ==============================================================================

# --- 0. Confirm repository ---
Set-Location "C:\pdfnova"
if (-not (Test-Path ".\package.json")) { Write-Host "STOP: wrong directory"; return }
Get-Location

# --- 1. Unique evidence file (never overwrite prior transcripts) ---
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$Evidence = "C:\pdfnova\phase-8.7.3.16-verification-$stamp.txt"
if (Test-Path $Evidence) { Write-Host "STOP: evidence file exists"; return }
Start-Transcript -Path $Evidence

# --- 2. Environment (read-only) ---
$PSVersionTable
node --version
npm --version
git --version

# --- 3. INITIAL Git state (read-only) ---
"INITIAL_BRANCH: $(git branch --show-current)"
"INITIAL_HEAD: $(git rev-parse HEAD)"
git status --short
git diff --stat

# --- 4. Preflight: confirm local binaries exist ---
$missing = @()
foreach ($bin in @(".\node_modules\.bin\vitest.cmd",
                   ".\node_modules\.bin\eslint.cmd",
                   ".\node_modules\.bin\tsc.cmd",
                   ".\node_modules\.bin\next.cmd")) {
    if (-not (Test-Path $bin)) { $missing += $bin }
}
if ($missing.Count -gt 0) {
    "MISSING_LOCAL_BINARIES: $($missing -join ', ')"
    "GATES_REQUIRING_MISSING_BINARIES = NOT_AVAILABLE"
    # Do NOT install. Continue only with gates whose binaries exist.
}

# --- 5. Automated gates: local executables only, exit code captured immediately ---
& .\node_modules\.bin\vitest.cmd run
$testExit = $LASTEXITCODE; "NPM_TEST_EXIT=$testExit"

& .\node_modules\.bin\eslint.cmd
$lintExit = $LASTEXITCODE; "LINT_EXIT=$lintExit"

& .\node_modules\.bin\tsc.cmd --noEmit
$tscExit = $LASTEXITCODE; "TSC_EXIT=$tscExit"

& .\node_modules\.bin\next.cmd build
$buildExit = $LASTEXITCODE; "BUILD_EXIT=$buildExit"

# --- 6. FINAL Git state (runs even if a gate failed) ---
"FINAL_BRANCH: $(git branch --show-current)"
"FINAL_HEAD: $(git rev-parse HEAD)"
git status --short
git diff --check
$diffCheckExit = $LASTEXITCODE; "GIT_DIFF_CHECK_EXIT=$diffCheckExit"

Stop-Transcript
```

### Exit Code Interpretation

| Variable | Meaning | Success |
|----------|---------|---------|
| `NPM_TEST_EXIT` | `vitest run` exit code | 0 = PASS |
| `LINT_EXIT` | `eslint` exit code | 0 = PASS |
| `TSC_EXIT` | `tsc --noEmit` exit code | 0 = PASS |
| `BUILD_EXIT` | `next build` exit code | 0 = PASS |
| `GIT_DIFF_CHECK_EXIT` | `git diff --check` exit code | 0 = PASS |

---

## D. 19-SCENARIO ADVANCED PDF CROP CHECKLIST

All scenarios initially **NOT_RUN**. Fill in during actual browser testing.

| # | Scenario | Preconditions | Owner Action | Expected Result | Actual Observation | Status | Screenshot | Notes |
|---|----------|---------------|--------------|-----------------|-------------------|--------|------------|-------|
| 1 | Portrait page, 0° rotation | PDF with portrait page at 0° | Load PDF, set margins, observe overlay | Overlay aligns with content, margins inset correctly | | NOT_RUN | | |
| 2 | Landscape page, 0° rotation | PDF with landscape page at 0° | Load PDF, set margins, observe overlay | Overlay aligns with content | | NOT_RUN | | |
| 3 | 90° rotated page | PDF with page rotated 90° | Load PDF, set margins, observe overlay | Overlay tracks rotated content, no offset | | NOT_RUN | | |
| 4 | 180° rotated page | PDF with page rotated 180° | Load PDF, set margins, observe overlay | Overlay correctly mirrored | | NOT_RUN | | |
| 5 | 270° rotated page | PDF with page rotated 270° | Load PDF, set margins, observe overlay | Overlay tracks rotated content | | NOT_RUN | | |
| 6 | Mixed page sizes | PDF with mixed page dimensions | Load PDF, navigate pages | Each page recalibrates overlay independently | | NOT_RUN | | |
| 7 | Multi-page navigation | Multi-page PDF | Select different pages in thumbnail grid | Preview follows selected page | | NOT_RUN | | |
| 8 | Responsive narrow | Browser window narrowed | Resize window to narrow width | Overlay stays registered to content | | NOT_RUN | | |
| 9 | Responsive wide | Browser window widened | Resize window to wide width | Overlay stays registered to content | | NOT_RUN | | |
| 10 | Browser zoom | Browser at 100% → 150% → 100% | Zoom in/out via browser controls | Overlay stays aligned to content | | NOT_RUN | | |
| 11 | Invalid margins | Margins exceeding page dimensions | Set margins > page size | Inline error appears; Process disabled | | NOT_RUN | | |
| 12 | Zero dimensions | Custom width/height = 0 | Set custom dims to 0 | Error shown; processing blocked | | NOT_RUN | | |
| 13 | Negative margins/dimensions | Negative margin values | Enter negative margins | Error shown; processing blocked | | NOT_RUN | | |
| 14 | Blank values | Empty margin/dimension fields | Leave fields blank | Handled without crash; error shown | | NOT_RUN | | |
| 15 | Infinity values | Very large numeric values | Enter extremely large values | Handled without crash; error shown | | NOT_RUN | | |
| 16 | Error recovery | Invalid input corrected | Fix invalid value | Error clears; Process re-enables | | NOT_RUN | | |
| 17 | PDF download | Valid crop settings | Click "Crop PDF" | PDF downloads successfully | | NOT_RUN | | |
| 18 | Exported PDF matches preview | Valid crop, download, reopen | Open exported PDF in browser | Visible crop matches preview; orientation preserved | | NOT_RUN | | |
| 19 | Unselected pages preserved | Multi-page, single page cropped | Crop only page 2 of 3 | Page 1 & 3 unchanged in export | | NOT_RUN | | |

### Status Definitions

| Status | Meaning |
|--------|---------|
| **PASS** | Observed result matches expected exactly |
| **FAIL** | Observed result differs from expected; describe deviation in Notes |
| **BLOCKED** | Cannot test due to missing prerequisite (e.g., no test PDF) — explain in Notes |
| **NOT_RUN** | Scenario not yet attempted |

---

## E. SCREENSHOT EVIDENCE RULES

| Rule | Requirement |
|------|-------------|
| **Source** | Must come from actual native browser session during live testing |
| **Scenario linkage** | Each screenshot filename must include scenario ID (e.g., `03-rotation-90deg.png`) |
| **Originality** | Preserve original files without editing, cropping, annotating, or re-exporting |
| **No fabrication** | No generated, recreated, simulated, or AI-created screenshots |
| **Metadata** | Preserve original EXIF/creation timestamps where available |
| **Traceability** | Each screenshot must link to one or more checklist scenario IDs |
| **Organization** | Store in `KagojKit-Evidence/screenshots/` with scenario-prefixed names |

### Example Filenames

| Scenario | Example Filename |
|----------|------------------|
| 1. Portrait 0° | `01-portrait-0deg.png` |
| 3. 90° rotation | `03-rotation-90deg.png` |
| 6. Mixed sizes | `06-mixed-sizes-page2.png` |
| 18. Export comparison | `18-exported-comparison.png` |

---

## F. PDF COMPARISON EVIDENCE

### Preservation Requirements

| Artifact | Preservation Method |
|----------|---------------------|
| **Original input PDF** | Keep exact file uploaded to `/crop-pdf` — do not modify, rename, or re-save |
| **Actual cropped PDF** | Keep exact file downloaded from the tool after processing — do not re-open/re-save |
| **Scenario association** | Record which scenario/settings produced the cropped file (e.g., "Scenario 1: 20mm margins, portrait 0°") |
| **Comparison observation** | Record: "Visible crop matches preview: YES/NO", "Orientation preserved: YES/NO", "Unselected pages unchanged: YES/NO" |

### Do Not

- Generate substitute PDFs
- Re-save PDFs through another tool
- Crop/rotate/resave the original or exported files
- Claim comparison without actual side-by-side observation

---

## G. EVIDENCE PACKAGE STRUCTURE

### Recommended Owner-Side Folder Structure

```
KagojKit-Evidence/
├── verification/
│   └── phase-8.7.3.16-verification-<yyyyMMdd-HHmmss>.txt
├── checklist/
│   └── crop-19-scenario-checklist.txt   (or .md)
├── screenshots/
│   ├── 01-portrait-0deg.png
│   ├── 02-landscape-0deg.png
│   ├── 03-rotation-90deg.png
│   ├── 04-rotation-180deg.png
│   ├── 05-rotation-270deg.png
│   ├── 06-mixed-sizes.png
│   ├── 07-multipage-nav.png
│   ├── 08-responsive-narrow.png
│   ├── 09-responsive-wide.png
│   ├── 10-browser-zoom.png
│   ├── 11-invalid-margins.png
│   ├── 12-zero-dimensions.png
│   ├── 13-negative-values.png
│   ├── 14-blank-values.png
│   ├── 15-infinity-values.png
│   ├── 16-error-recovery.png
│   ├── 17-pdf-download.png
│   ├── 18-exported-comparison.png
│   └── 19-unselected-preserved.png
├── pdf-originals/
│   └── original-source.pdf
├── pdf-exports/
│   └── cropped-output.pdf
├── manifest/
│   ├── MANIFEST.txt
│   ├── SUBMISSION-DATE.txt
│   └── SHA256SUMS.txt
```

### MANIFEST.txt Template

```
KagojKit Verification Evidence Manifest
========================================

Submission Date: <yyyy-MM-dd HH:mm:ss K>
Owner: <name/identifier>
KagojKit Version: <from package.json>
Git Commit: <from git rev-parse HEAD>
Git Branch: <from git branch --show-current>

Evidence Inventory:
-------------------

File                                    | Category          | Scenario | Size (bytes) | SHA-256
----------------------------------------|-------------------|----------|--------------|---------
phase-8.7.3.16-verification-*.txt      | transcript        | -        |              |
crop-19-scenario-checklist.txt         | checklist         | 1-19     |              |
01-portrait-0deg.png                   | screenshot        | 1        |              |
02-landscape-0deg.png                  | screenshot        | 2        |              |
03-rotation-90deg.png                  | screenshot        | 3        |              |
04-rotation-180deg.png                 | screenshot        | 4        |              |
05-rotation-270deg.png                 | screenshot        | 5        |              |
06-mixed-sizes.png                     | screenshot        | 6        |              |
07-multipage-nav.png                   | screenshot        | 7        |              |
08-responsive-narrow.png               | screenshot        | 8        |              |
09-responsive-wide.png                 | screenshot        | 9        |              |
10-browser-zoom.png                    | screenshot        | 10       |              |
11-invalid-margins.png                 | screenshot        | 11       |              |
12-zero-dimensions.png                 | screenshot        | 12       |              |
13-negative-values.png                 | screenshot        | 13       |              |
14-blank-values.png                    | screenshot        | 14       |              |
15-infinity-values.png                 | screenshot        | 15       |              |
16-error-recovery.png                  | screenshot        | 16       |              |
17-pdf-download.png                    | screenshot        | 17       |              |
18-exported-comparison.png             | screenshot        | 18       |              |
19-unselected-preserved.png            | screenshot        | 19       |              |
original-source.pdf                    | pdf-original      | -        |              |
cropped-output.pdf                     | pdf-export        | -        |              |

Owner Notes:
<free-form notes about test conditions, anomalies, deviations, etc.>
```

### SUBMISSION-DATE.txt

```
<yyyy-MM-dd HH:mm:ss K>  (output of: Get-Date -Format "yyyy-MM-dd HH:mm:ss K")
```

### SHA256SUMS.txt Generation

```powershell
Get-ChildItem -Recurse -File "KagojKit-Evidence" |
  Where-Object { $_.Name -ne "SHA256SUMS.txt" } |
  Get-FileHash -Algorithm SHA256 |
  Select-Object Path, Hash |
  Format-Table -AutoSize |
  Tee-Object "KagojKit-Evidence\SHA256SUMS.txt"
```

> **Reminder:** Hashes establish file identity/integrity from hashing time forward. They do not prove historical origin or authenticity.

---

## H. OWNER SUBMISSION CHECKLIST

| Category | Required Artifact | Status | Notes |
|----------|-------------------|--------|-------|
| 1. PowerShell transcript | `phase-8.7.3.16-verification-<timestamp>.txt` (unedited, original) | NOT_RECEIVED | Must contain all `*_EXIT=` codes, initial/final Git state |
| 2. 19-scenario checklist | Completed with genuine observations (PASS/FAIL/BLOCKED/NOT_RUN) | NOT_RECEIVED | All 19 scenarios filled; screenshots referenced |
| 3. Browser screenshots | Original files, scenario-linked filenames | NOT_RECEIVED | 19+ files, originals only |
| 4. PDF comparison evidence | Original PDF + actual cropped PDF + comparison notes | NOT_RECEIVED | Pair associated with scenario |

**All four categories must be RECEIVED with genuine artifacts before evidence completeness can be established.**

---

## I. FINAL GOVERNANCE STATEMENT

**This document is documentation only.** It does not constitute evidence, does not authorize execution, and does not change governance status.

**IMMUTABLE RELEASE STATE:**

| Status | Value |
|--------|-------|
| RELEASE VERIFICATION | BLOCKED |
| RELEASE CERTIFICATION | WITHHELD |
| DEPLOYMENT | BLOCKED |
| RELEASE FREEZE | ACTIVE |

**NEXT ACTION = Await genuine owner-supplied evidence submission per this handover procedure.**

**NO FABRICATION. NO RECONSTRUCTION. NO SUBSTITUTION. NO SIMULATED OBSERVATIONS. NO UNSUPPORTED PASS CLAIMS.**

---

## DOCUMENT PROVENANCE

| Field | Value |
|--------|-------|
| Document | KagojKit — Phase 8.7.3.19 Native Windows Verification Handover |
| Source | Phase 8.7.3.32 retrieval from conversation history |
| Procedure Origin | Phase 8.7.3.19 conversation history (not in repository) |
| Checklist Origin | Phase 8.7.3.19 conversation history (not in repository) |
| Repository Artifacts Found | `scripts/verify-kagojkit-release.ps1` (Phase 8.7.3.10, superseded) |
| Original Procedure Files | NOT_FOUND in repository |
| Checklist Files | NOT_FOUND in repository |
| Agent Execution | NOT_PERFORMED (HYPERVISOR_VIRT_DISABLED) |
| Evidence Received | NONE |

---

## FINAL REPORT

### 1. Handover Document Prepared
**Yes** — created at `C:\pdfnova\KagojKit-Phase-8.7.3.19-Native-Windows-Verification-Handover.md`

### 2. Exact File Path
`C:\pdfnova\KagojKit-Phase-8.7.3.19-Native-Windows-Verification-Handover.md`

### 3. Source/Dependency Changes
**None.** No source code, configuration, `package.json`, `package-lock.json`, or dependencies were modified.

### 4. Commands Executed
**None.** No verification commands, tests, builds, Git operations, or PowerShell commands were executed by the agent.

### 5. Evidence Received
**None.** All four evidence categories remain NOT_RECEIVED.

### 6. Evidence Category Status

| Category | Status |
|----------|--------|
| PowerShell transcript | NOT_RECEIVED |
| 19-scenario checklist | NOT_RECEIVED |
| Browser screenshots | NOT_RECEIVED |
| PDF comparison evidence | NOT_RECEIVED |

### 7. Final Governance Status

| Status | Value |
|--------|-------|
| RELEASE VERIFICATION | BLOCKED |
| RELEASE CERTIFICATION | WITHHELD |
| DEPLOYMENT | BLOCKED |
| RELEASE FREEZE | ACTIVE |

**NEXT ACTION = Await genuine owner-supplied evidence submission per this handover procedure.**

---

**NO FABRICATION. NO RECONSTRUCTION. NO SUBSTITUTION. NO SIMULATED OBSERVATIONS. NO UNSUPPORTED PASS CLAIMS.**

**END OF HANDOVER DOCUMENT.**