"use client";

import { useState } from "react";
import {
  CreditCard,
  Eraser,
  FileDown,
  RotateCw,
  Scan,
  Shield,
  Upload,
  UserCheck,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { useStudioBlobUrl } from "@/components/studio/useStudioBlobUrl";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import { createPassportPhotoSheet } from "@/lib/processors/smart/passport-photo-sheet";
import {
  applyAadhaarVisualMask,
  applyPerspectiveCrop,
  detectDocumentCorners,
  replacePhotoBackgroundLocal,
  rotateBlob90,
} from "@/lib/studio/image-ops";
import { exportIdCardStudioPdf } from "@/lib/studio/pdf-export";
import type { ProcessingResult } from "@/types/file-tool";
import type {
  AlignX,
  IdCardLayoutMode,
  IdCardTemplateId,
} from "@/types/studio";

export function PhotoStudioPanel() {
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [editedBlob, setEditedBlob] = useState<Blob | null>(null);
  const [bgColor, setBgColor] = useState("#ffffff");
  const [tolerance, setTolerance] = useState(52);
  const [preset, setPreset] = useState<"passport" | "exam" | "custom">("passport");
  const [photoW, setPhotoW] = useState(35);
  const [photoH, setPhotoH] = useState(45);
  const [rows, setRows] = useState(4);
  const [cols, setCols] = useState(4);
  const [spacingMm, setSpacingMm] = useState(5);
  const [showBorder, setShowBorder] = useState(true);
  const [sheetResult, setSheetResult] = useState<ProcessingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const previewUrl = useStudioBlobUrl(editedBlob ?? sourceBlob);

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setSourceBlob(f);
    setEditedBlob(null);
    setSheetResult(null);
    setStatus(`Loaded ${f.name}.`);
  };

  const handlePresetChange = (next: "passport" | "exam" | "custom") => {
    setPreset(next);
    if (next === "passport") {
      setPhotoW(35);
      setPhotoH(45);
    } else if (next === "exam") {
      setPhotoW(35);
      setPhotoH(40);
    }
  };

  const handleRemoveBg = async (color: string) => {
    const target = sourceBlob;
    if (!target) return;
    setBgColor(color);
    setBusy(true);
    setStatus("Replacing uniform background locally in your browser...");
    try {
      const out = await replacePhotoBackgroundLocal(target, color, tolerance);
      setEditedBlob(out);
      setStatus("Background updated locally (color-sampled edge replacement).");
    } catch (err) {
      setStatus(getErrorMessage(err, "Background replacement failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleExportSheet = async () => {
    const active = editedBlob ?? sourceBlob;
    if (!active) return;
    setBusy(true);
    setStatus("Generating A4 photo sheet locally...");
    try {
      const file = new File([active], "studio-photo.png", { type: "image/png" });
      const res = await createPassportPhotoSheet(file, {
        paperPreset: "a4",
        photoWidthMm: photoW,
        photoHeightMm: photoH,
        rows,
        columns: cols,
        marginMm: 10,
        horizontalSpacingMm: spacingMm,
        verticalSpacingMm: spacingMm,
        cropToFill: true,
        showCutGuides: showBorder,
        outputFormat: "pdf",
      });
      setSheetResult(res);
      setStatus(`A4 sheet ready (${rows * cols} photos, ${formatFileSize(res.blob.size)}).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Failed to generate A4 photo sheet."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="card-title flex items-center gap-2 text-foreground">
            <UserCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Photo Studio (Passport, Exam &amp; A4 Sheets)</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            On-device backdrop replacement (best on plain walls/backdrops; no external AI uploads).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import Photo</span>
            <input type="file" accept="image/*" onChange={handleSelectFile} className="sr-only" />
          </label>
          <button
            type="button"
            disabled={busy || (!sourceBlob && !editedBlob)}
            onClick={handleExportSheet}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Working..." : "Export A4 Sheet (PDF)"}</span>
          </button>
          {sheetResult ? (
            <DownloadButton
              result={sheetResult}
              label={`Download Sheet (${formatFileSize(sheetResult.blob.size)})`}
            />
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5 text-xs font-medium">
          <span>Local Background Replace</span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={!sourceBlob || busy}
              onClick={() => handleRemoveBg("#ffffff")}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs hover:bg-secondary disabled:opacity-50"
            >
              <Eraser className="h-3 w-3" aria-hidden="true" />
              <span>White</span>
            </button>
            <button
              type="button"
              disabled={!sourceBlob || busy}
              onClick={() => handleRemoveBg("#2563eb")}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs hover:bg-secondary disabled:opacity-50"
            >
              <span>Blue</span>
            </button>
            <input
              type="color"
              aria-label="Custom background color"
              value={bgColor}
              onChange={(e) => handleRemoveBg(e.target.value)}
              className="h-8 w-10 cursor-pointer rounded-md border border-border bg-card"
            />
          </div>
        </div>

        <label className="space-y-1 text-xs font-medium">
          <span>BG Sensitivity ({tolerance})</span>
          <input
            type="range"
            min={20}
            max={95}
            value={tolerance}
            onChange={(e) => setTolerance(Number(e.target.value))}
            className="h-9 w-full accent-primary"
          />
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Photo Template</span>
          <select
            value={preset}
            onChange={(e) =>
              handlePresetChange(e.target.value as "passport" | "exam" | "custom")
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="passport">Passport (35 × 45 mm)</option>
            <option value="exam">Exam Photo (35 × 40 mm)</option>
            <option value="custom">Custom Dimensions (mm)</option>
          </select>
        </label>

        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={showBorder}
            onChange={(e) => setShowBorder(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span>Cut Guides / Border</span>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Width (mm)</span>
          <input
            type="number"
            min={15}
            max={100}
            value={photoW}
            onChange={(e) => setPhotoW(Number(e.target.value))}
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          />
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Height (mm)</span>
          <input
            type="number"
            min={15}
            max={120}
            value={photoH}
            onChange={(e) => setPhotoH(Number(e.target.value))}
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          />
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Grid (Rows × Cols)</span>
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={8}
              value={rows}
              onChange={(e) => setRows(Number(e.target.value))}
              className="h-9 w-full rounded-lg border border-input bg-card px-2 text-sm"
            />
            <input
              type="number"
              min={1}
              max={6}
              value={cols}
              onChange={(e) => setCols(Number(e.target.value))}
              className="h-9 w-full rounded-lg border border-input bg-card px-2 text-sm"
            />
          </div>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Spacing ({spacingMm} mm)</span>
          <input
            type="range"
            min={1}
            max={15}
            value={spacingMm}
            onChange={(e) => setSpacingMm(Number(e.target.value))}
            className="h-9 w-full accent-primary"
          />
        </label>
      </div>

      {previewUrl ? (
        <div className="flex justify-center rounded-xl border border-border bg-muted/30 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Photo studio preview"
            className="max-h-64 rounded-lg border border-border object-contain"
          />
        </div>
      ) : null}

      {status ? (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}

export function IdCardStudioPanel() {
  const [template, setTemplate] = useState<IdCardTemplateId>("aadhaar");
  const [layoutMode, setLayoutMode] = useState<IdCardLayoutMode>("front-back-a4");
  const [frontBlob, setFrontBlob] = useState<Blob | null>(null);
  const [backBlob, setBackBlob] = useState<Blob | null>(null);
  const [cardWidthMm, setCardWidthMm] = useState(85.6);
  const [marginMm, setMarginMm] = useState(14);
  const [alignX, setAlignX] = useState<AlignX>("center");
  const [pdfResult, setPdfResult] = useState<ProcessingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const frontUrl = useStudioBlobUrl(frontBlob);
  const backUrl = useStudioBlobUrl(backBlob);

  const handleAutoCrop = async (side: "front" | "back") => {
    const target = side === "front" ? frontBlob : backBlob;
    if (!target) return;
    setBusy(true);
    setStatus(`Auto-cropping ${side} card locally...`);
    try {
      const { corners } = await detectDocumentCorners(target);
      const cropped = await applyPerspectiveCrop(target, corners, 0);
      if (side === "front") setFrontBlob(cropped.blob);
      else setBackBlob(cropped.blob);
      setStatus(`Auto-cropped ${side} card (${cropped.width}×${cropped.height} px).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Auto-crop failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleRotate = async (side: "front" | "back") => {
    const target = side === "front" ? frontBlob : backBlob;
    if (!target) return;
    const rotated = await rotateBlob90(target);
    if (side === "front") setFrontBlob(rotated.blob);
    else setBackBlob(rotated.blob);
  };

  const handleAadhaarMask = async () => {
    if (!frontBlob) return;
    setBusy(true);
    try {
      const masked = await applyAadhaarVisualMask(frontBlob);
      setFrontBlob(masked);
      setStatus("Visual mask applied to front card image locally (no numbers extracted or stored).");
    } catch (err) {
      setStatus(getErrorMessage(err, "Masking failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    if (!frontBlob) return;
    setBusy(true);
    setStatus("Generating ID Card PDF locally...");
    try {
      const res = await exportIdCardStudioPdf({
        frontBlob,
        backBlob,
        layoutMode,
        cardWidthMm,
        marginMm,
        alignX,
      });
      setPdfResult(res);
      setStatus(`ID Card PDF ready: ${res.filename} (${formatFileSize(res.blob.size)}).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "ID card PDF export failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="card-title flex items-center gap-2 text-foreground">
            <CreditCard className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>ID Card Studio</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Arrange Aadhaar, PAN, Voter ID, or generic cards for printing. Outputs are
            user-prepared print layouts only (not officially certified). No ID numbers are
            extracted or stored.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !frontBlob}
            onClick={handleExportPdf}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Generating..." : "Export ID PDF"}</span>
          </button>
          {pdfResult ? (
            <DownloadButton
              result={pdfResult}
              label={`Download PDF (${formatFileSize(pdfResult.blob.size)})`}
            />
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="space-y-1 text-xs font-medium">
          <span>Card Template</span>
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value as IdCardTemplateId)}
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="aadhaar">Aadhaar Card</option>
            <option value="pan">PAN Card</option>
            <option value="voter-id">Voter ID</option>
            <option value="generic">Generic ID Card</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Layout Mode</span>
          <select
            value={layoutMode}
            onChange={(e) => setLayoutMode(e.target.value as IdCardLayoutMode)}
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="front-back-a4">Front + Back on A4</option>
            <option value="pvc-size">PVC Card (85.6 × 53.98 mm)</option>
            <option value="a4-printable">A4 Printable Sheet</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Card Width ({cardWidthMm} mm)</span>
          <input
            type="range"
            min={60}
            max={160}
            step={0.5}
            value={cardWidthMm}
            onChange={(e) => setCardWidthMm(Number(e.target.value))}
            className="h-9 w-full accent-primary"
          />
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Margin ({marginMm} mm)</span>
          <input
            type="range"
            min={5}
            max={35}
            value={marginMm}
            onChange={(e) => setMarginMm(Number(e.target.value))}
            className="h-9 w-full accent-primary"
          />
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Alignment</span>
          <select
            value={alignX}
            onChange={(e) => setAlignX(e.target.value as AlignX)}
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {(["front", "back"] as const).map((side) => {
          const url = side === "front" ? frontUrl : backUrl;
          return (
            <div
              key={side}
              className="space-y-3 rounded-xl border border-border bg-background p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase text-muted-foreground">
                  {side} Side
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs hover:bg-secondary">
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    <span>Import</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        if (side === "front") setFrontBlob(f);
                        else setBackBlob(f);
                      }}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!url || busy}
                    onClick={() => handleAutoCrop(side)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-secondary disabled:opacity-40"
                  >
                    <Scan className="h-3 w-3" aria-hidden="true" />
                    <span>Auto Crop</span>
                  </button>
                  <button
                    type="button"
                    disabled={!url || busy}
                    onClick={() => handleRotate(side)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-secondary disabled:opacity-40"
                  >
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                  </button>
                  {side === "front" && template === "aadhaar" ? (
                    <button
                      type="button"
                      disabled={!url || busy}
                      onClick={handleAadhaarMask}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-secondary disabled:opacity-40"
                    >
                      <Shield className="h-3 w-3" aria-hidden="true" />
                      <span>Mask Aadhaar No.</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flex min-h-44 items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 p-2">
                {url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={url}
                    alt={`${side} ID card preview`}
                    className="max-h-52 rounded-md object-contain"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Import {side} image
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {status ? (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}
