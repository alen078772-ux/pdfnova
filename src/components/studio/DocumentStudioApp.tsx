"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Copy,
  CreditCard,
  Crop,
  Download,
  FileDown,
  FilePlus2,
  Files,
  FolderArchive,
  FolderOpen,
  Plus,
  Printer,
  RotateCw,
  Sliders,
  Trash2,
  UserCheck,
} from "lucide-react";
import {
  CropPanel,
  EnhancePanel,
} from "@/components/studio/CropEnhancePanels";
import {
  ExportPanel,
  PrintPanel,
} from "@/components/studio/ExportPrintPanels";
import {
  IdCardStudioPanel,
  PhotoStudioPanel,
} from "@/components/studio/PhotoIdPanels";
import { useStudioBlobUrl } from "@/components/studio/useStudioBlobUrl";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { buildOutputFilename, formatFileSize } from "@/lib/processors/shared/files";
import {
  getBlobImageDimensions,
  rotateBlob90,
} from "@/lib/studio/image-ops";
import {
  exportProjectBackupZip,
  exportStudioPdf,
  importPdfPagesToBlobs,
  restoreProjectBackupZip,
} from "@/lib/studio/pdf-export";
import type { ProcessingResult } from "@/types/file-tool";
import {
  DEFAULT_CROP_CORNERS,
  DEFAULT_DUPLEX_SETTINGS,
  DEFAULT_ENHANCE_SETTINGS,
  DEFAULT_EXPORT_SETTINGS,
  type DuplexSettings,
  type EnhanceSettings,
  type ExportSettings,
  type StudioPageItem,
  type StudioSectionId,
} from "@/types/studio";

const SECTIONS: ReadonlyArray<{
  id: StudioSectionId;
  label: string;
  icon: typeof Files;
}> = [
  { id: "documents", label: "Documents", icon: Files },
  { id: "crop", label: "Crop", icon: Crop },
  { id: "enhance", label: "Enhance", icon: Sliders },
  { id: "export", label: "Export", icon: FileDown },
  { id: "print", label: "Print", icon: Printer },
  { id: "photo", label: "Photo Studio", icon: UserCheck },
  { id: "id-card", label: "ID Card Studio", icon: CreditCard },
  { id: "help", label: "Help & Tutorials", icon: BookOpen },
];

function PageThumbnail({
  page,
  index,
  total,
  isActive,
  onSelect,
  onMove,
  onRotate,
  onDuplicate,
  onDelete,
}: {
  readonly page: StudioPageItem;
  readonly index: number;
  readonly total: number;
  readonly isActive: boolean;
  readonly onSelect: () => void;
  readonly onMove: (dir: -1 | 1) => void;
  readonly onRotate: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}) {
  const thumbUrl = useStudioBlobUrl(page.currentBlob);

  return (
    <div
      className={`flex flex-col justify-between gap-2 rounded-xl border p-3 transition-colors ${
        isActive
          ? "border-primary bg-primary/5"
          : "border-border bg-background hover:bg-muted/40"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="space-y-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex h-36 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1">
          {thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbUrl}
              alt={`Page ${index + 1}: ${page.name}`}
              className="max-h-32 w-auto object-contain"
            />
          ) : null}
        </div>
        <div>
          <p className="truncate text-xs font-semibold text-foreground">
            {index + 1}. {page.name}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {page.width}×{page.height} • {formatFileSize(page.currentBlob.size)}
          </p>
        </div>
      </button>

      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border pt-2">
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Move page up"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-xs hover:bg-secondary disabled:opacity-40"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Move page down"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-xs hover:bg-secondary disabled:opacity-40"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Rotate page 90 degrees"
            onClick={onRotate}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-xs hover:bg-secondary"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Duplicate page"
            onClick={onDuplicate}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-xs hover:bg-secondary"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex gap-1">
          <DownloadButton
            result={{
              blob: page.currentBlob,
              filename: buildOutputFilename(page.name, `page-${index + 1}`, "png"),
            }}
            label=""
            className="h-7 w-7 px-0"
          />
          <button
            type="button"
            aria-label="Delete page"
            onClick={onDelete}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function makePageId(name: string): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}-${name}`;
}

export function DocumentStudioApp() {
  const [activeSection, setActiveSection] = useState<StudioSectionId>("documents");
  const [projectName, setProjectName] = useState("KagojKit-Document");
  const [pages, setPages] = useState<StudioPageItem[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [exportSettings, setExportSettings] = useState<ExportSettings>(
    DEFAULT_EXPORT_SETTINGS
  );
  const [duplexSettings, setDuplexSettings] = useState<DuplexSettings>(
    DEFAULT_DUPLEX_SETTINGS
  );
  const [quickDownload, setQuickDownload] = useState<ProcessingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [isDraggingImages, setIsDraggingImages] = useState(false);
  const [status, setStatus] = useState<string>(
    "Import images or a PDF locally. All processing stays in your browser."
  );

  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0] ?? null;

  const handleImportImages = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setBusy(true);
    setStatus("Importing images locally...");
    try {
      const added: StudioPageItem[] = [];
      for (const file of Array.from(fileList)) {
        const dims = await getBlobImageDimensions(file, file.name);
        added.push({
          id: makePageId(file.name),
          name: file.name.replace(/\.[^.]+$/, ""),
          originalBlob: file,
          currentBlob: file,
          width: dims.width,
          height: dims.height,
          rotation: 0,
          corners: DEFAULT_CROP_CORNERS,
          enhance: DEFAULT_ENHANCE_SETTINGS,
          history: [file],
          historyIndex: 0,
        });
      }
      setPages((prev) => [...prev, ...added]);
      if (!activePageId && added[0]) setActivePageId(added[0].id);
      setStatus(`Imported ${added.length} ${added.length === 1 ? "image" : "images"}.`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Failed to import images."));
    } finally {
      setBusy(false);
    }
  };

  const handleImportPdf = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setBusy(true);
    setStatus(`Rendering pages from ${file.name} locally...`);
    try {
      const rendered = await importPdfPagesToBlobs(file);
      const added: StudioPageItem[] = rendered.map((r) => ({
        id: makePageId(r.name),
        name: r.name.replace(/\.png$/i, ""),
        originalBlob: r.blob,
        currentBlob: r.blob,
        width: r.width,
        height: r.height,
        rotation: 0,
        corners: DEFAULT_CROP_CORNERS,
        enhance: DEFAULT_ENHANCE_SETTINGS,
        history: [r.blob],
        historyIndex: 0,
      }));
      setPages((prev) => [...prev, ...added]);
      if (!activePageId && added[0]) setActivePageId(added[0].id);
      setStatus(`Imported ${added.length} PDF pages locally.`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Failed to import PDF."));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePage = (
    pageId: string,
    updater: (prev: StudioPageItem) => StudioPageItem
  ) => {
    setPages((prev) => prev.map((p) => (p.id === pageId ? updater(p) : p)));
  };

  const handleCommitBlob = (
    pageId: string,
    blob: Blob,
    width: number,
    height: number,
    enhance?: EnhanceSettings
  ) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        const nextHistory = [...p.history.slice(0, p.historyIndex + 1), blob];
        return {
          ...p,
          currentBlob: blob,
          width,
          height,
          enhance: enhance ?? p.enhance,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
        };
      })
    );
  };

  const handleUndo = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId || p.historyIndex <= 0) return p;
        const nextIdx = p.historyIndex - 1;
        return { ...p, currentBlob: p.history[nextIdx], historyIndex: nextIdx };
      })
    );
  };

  const handleRedo = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId || p.historyIndex >= p.history.length - 1) return p;
        const nextIdx = p.historyIndex + 1;
        return { ...p, currentBlob: p.history[nextIdx], historyIndex: nextIdx };
      })
    );
  };

  const handleMovePage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleRotatePage = async (page: StudioPageItem) => {
    const rot = await rotateBlob90(page.currentBlob);
    handleCommitBlob(page.id, rot.blob, rot.width, rot.height);
  };

  const handleDuplicatePage = (page: StudioPageItem) => {
    const copy: StudioPageItem = {
      ...page,
      id: makePageId(`${page.name}-copy`),
      name: `${page.name}-copy`,
    };
    setPages((prev) => [...prev, copy]);
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => prev.filter((p) => p.id !== pageId));
    if (activePageId === pageId) setActivePageId(null);
  };

  const handleQuickPdfExport = async () => {
    setBusy(true);
    try {
      const res = await exportStudioPdf(pages, exportSettings, projectName);
      setQuickDownload(res);
      setStatus(`Complete PDF ready (${formatFileSize(res.blob.size)}).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "PDF export failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBackup = async () => {
    setBusy(true);
    try {
      const res = await exportProjectBackupZip({
        projectName,
        pages,
        exportSettings,
        duplexSettings,
      });
      setQuickDownload(res);
      setStatus(`Project backup ZIP ready (${formatFileSize(res.blob.size)}).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Backup export failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreBackup = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const restored = await restoreProjectBackupZip(file);
      setProjectName(restored.projectName);
      setPages(restored.pages);
      setExportSettings(restored.exportSettings);
      setDuplexSettings(restored.duplexSettings);
      setActivePageId(restored.pages[0]?.id ?? null);
      setStatus(`Restored "${restored.projectName}" (${restored.pages.length} pages).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Failed to restore backup ZIP."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container-app space-y-6 py-8 sm:py-10">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs sm:flex-row sm:items-center">
        <div className="space-y-1">
          <h1 className="heading-section text-foreground">KagojKit Document Studio</h1>
          <p className="text-xs text-muted-foreground">
            100% Client-Side Scanner, Crop, Enhance, PDF Export, Duplex Print, Photo &amp; ID Card Studio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Document name"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-medium"
          />
          <button
            type="button"
            disabled={busy || pages.length === 0}
            onClick={handleSaveBackup}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-40"
          >
            <FolderArchive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save Backup</span>
          </button>
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary">
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Restore</span>
            <input
              type="file"
              accept=".zip,application/zip"
              onChange={(e) => handleRestoreBackup(e.target.files)}
              className="sr-only"
            />
          </label>
          {quickDownload ? (
            <DownloadButton
              result={quickDownload}
              label={`Download (${formatFileSize(quickDownload.blob.size)})`}
              className="h-9 px-3 text-xs"
            />
          ) : null}
        </div>
      </div>

      <nav
        aria-label="Document Studio sections"
        className="flex flex-wrap gap-2 rounded-2xl border border-border bg-card p-2 shadow-xs"
      >
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </nav>

      {activeSection === "documents" ? (
        <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:opacity-90">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Images</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => handleImportImages(e.target.files)}
                  className="sr-only"
                />
              </label>

              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium hover:bg-secondary">
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Import PDF</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => handleImportPdf(e.target.files)}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                disabled={busy || pages.length === 0}
                onClick={handleQuickPdfExport}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium hover:bg-secondary disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download Complete PDF</span>
              </button>
            </div>

            {pages.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPages([]);
                  setActivePageId(null);
                  setQuickDownload(null);
                  setStatus("Project cleared.");
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear Project</span>
              </button>
            ) : null}
          </div>

          <div
            role="region"
            aria-label="Drag and drop images into Document Studio"
            onDragEnter={(e) => {
              e.preventDefault();
              setIsDraggingImages(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              if (!isDraggingImages) setIsDraggingImages(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDraggingImages(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingImages(false);
              handleImportImages(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-4 text-center text-xs transition ${
              isDraggingImages
                ? "border-primary bg-primary/10 text-foreground ring-2 ring-primary/20"
                : "border-border bg-muted/30 text-muted-foreground"
            }`}
          >
            {isDraggingImages
              ? "Drop images here to add to Document Studio"
              : "Drag and drop images here, or use Add Images / Import PDF above."}
          </div>

          {pages.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {pages.map((p, idx) => (
                <PageThumbnail
                  key={p.id}
                  page={p}
                  index={idx}
                  total={pages.length}
                  isActive={activePage?.id === p.id}
                  onSelect={() => setActivePageId(p.id)}
                  onMove={(dir) => handleMovePage(idx, dir)}
                  onRotate={() => handleRotatePage(p)}
                  onDuplicate={() => handleDuplicatePage(p)}
                  onDelete={() => handleDeletePage(p.id)}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {activeSection === "crop" ? (
        <CropPanel
          page={activePage}
          onUpdatePage={handleUpdatePage}
          onCommitBlob={handleCommitBlob}
        />
      ) : null}

      {activeSection === "enhance" ? (
        <EnhancePanel
          page={activePage}
          onCommitBlob={handleCommitBlob}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      ) : null}

      {activeSection === "export" ? (
        <ExportPanel
          projectName={projectName}
          pages={pages}
          settings={exportSettings}
          onChange={setExportSettings}
        />
      ) : null}

      {activeSection === "print" ? (
        <PrintPanel
          pages={pages}
          duplex={duplexSettings}
          exportSettings={exportSettings}
          onChange={setDuplexSettings}
        />
      ) : null}

      {activeSection === "photo" ? <PhotoStudioPanel /> : null}

      {activeSection === "id-card" ? <IdCardStudioPanel /> : null}

      {activeSection === "help" ? (
        <div className="grid gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:grid-cols-3">
          <Link
            href="/help"
            className="rounded-xl border border-border bg-background p-4 hover:bg-secondary"
          >
            <h3 className="card-title text-foreground">Help Center</h3>
            <p className="text-muted-desc mt-1">
              English &amp; Bengali step-by-step guides for scanning, photo editing,
              PDF export, and duplex printing.
            </p>
          </Link>
          <Link
            href="/tutorials"
            className="rounded-xl border border-border bg-background p-4 hover:bg-secondary"
          >
            <h3 className="card-title text-foreground">Tutorials</h3>
            <p className="text-muted-desc mt-1">
              Detailed workflows in English and বাংলা for Document Studio, Passport
              Sheets, and ID Card printing.
            </p>
          </Link>
          <Link
            href="/software"
            className="rounded-xl border border-border bg-background p-4 hover:bg-secondary"
          >
            <h3 className="card-title text-foreground">Software Center</h3>
            <p className="text-muted-desc mt-1">
              Easy Docs &amp; EG-Docs Editor information and installation notes.
            </p>
          </Link>
        </div>
      ) : null}

      <p role="status" className="text-xs text-muted-foreground">
        {status}
      </p>
    </div>
  );
}
