"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { Clock } from "lucide-react";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import type { SelectedFileItem, ToolUploadConfig } from "@/types/file-tool";
import type { ToolStatus } from "@/types/tool";
import { cn } from "@/lib/utils";

function WorkspaceLoadingSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading tool workspace"
      className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
    >
      <div className="h-44 animate-pulse rounded-2xl bg-muted" />
      <div className="h-10 w-40 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}

const MergePdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CorePdfWorkspaces").then(
      (m) => m.MergePdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const SplitPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CorePdfWorkspaces").then(
      (m) => m.SplitPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const RotatePdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CorePdfWorkspaces").then(
      (m) => m.RotatePdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const DeletePdfPagesWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CorePdfWorkspaces").then(
      (m) => m.DeletePdfPagesWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToJpgWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CorePdfWorkspaces").then(
      (m) => m.PdfToJpgWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const JpgToPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CorePdfWorkspaces").then(
      (m) => m.JpgToPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ProtectPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SecurityPdfWorkspaces").then(
      (m) => m.ProtectPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const UnlockPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SecurityPdfWorkspaces").then(
      (m) => m.UnlockPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const WatermarkPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SecurityPdfWorkspaces").then(
      (m) => m.WatermarkPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PageNumbersWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SecurityPdfWorkspaces").then(
      (m) => m.PageNumbersWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ResizeImageKbWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ImageWorkspaces").then(
      (m) => m.ResizeImageKbWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ImageConverterWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ImageWorkspaces").then(
      (m) => m.ImageConverterWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const CompressPdfKbWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SmartWorkspaces").then(
      (m) => m.CompressPdfKbWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PhotoSignatureMakerWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SmartWorkspaces").then(
      (m) => m.PhotoSignatureMakerWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const IdCardCombinerWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SmartWorkspaces").then(
      (m) => m.IdCardCombinerWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PassportPhotoSheetWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SmartWorkspaces").then(
      (m) => m.PassportPhotoSheetWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ExamPhotoMakerWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ExamPhotoMakerWorkspace").then(
      (m) => m.ExamPhotoMakerWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const WebpHeicConverterWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/WebpHeicConverterWorkspace").then(
      (m) => m.WebpHeicConverterWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

export interface ToolWorkspaceProps {
  readonly toolId: string;
  readonly toolName: string;
  readonly toolStatus: ToolStatus;
  readonly uploadConfig: ToolUploadConfig;
  readonly children?: ReactNode;
  readonly className?: string;
}

/**
 * Reusable client-side workspace routing active tools to dynamically loaded browser engines.
 */
export function ToolWorkspace({
  toolId,
  toolName,
  toolStatus,
  uploadConfig,
  children,
  className,
}: ToolWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);

  useEffect(() => {
    return () => {
      setSelectedFiles([]);
    };
  }, []);

  if (toolStatus === "available") {
    switch (toolId) {
      case "merge-pdf":
        return (
          <MergePdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "split-pdf":
        return (
          <SplitPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "rotate-pdf":
        return (
          <RotatePdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "delete-pdf-pages":
        return (
          <DeletePdfPagesWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-to-jpg":
        return (
          <PdfToJpgWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "jpg-to-pdf":
        return (
          <JpgToPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "protect-pdf":
        return (
          <ProtectPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "unlock-pdf":
        return (
          <UnlockPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "watermark-pdf":
        return (
          <WatermarkPdfWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "page-numbers":
        return (
          <PageNumbersWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "resize-image-kb":
        return (
          <ResizeImageKbWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "image-converter":
        return (
          <ImageConverterWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "compress-pdf-kb":
        return (
          <CompressPdfKbWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "photo-signature-maker":
        return (
          <PhotoSignatureMakerWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "id-card-combiner":
        return (
          <IdCardCombinerWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "passport-photo-sheet":
        return (
          <PassportPhotoSheetWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "exam-photo-maker":
        return <ExamPhotoMakerWorkspace />;
      case "webp-heic-converter":
        return <WebpHeicConverterWorkspace uploadConfig={uploadConfig} />;
      default:
        break;
    }
  }

  return (
    <section
      aria-label={`${toolName} workspace`}
      className={cn(
        "space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8",
        className
      )}
    >
      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={setSelectedFiles}
      />

      {toolStatus === "coming-soon" ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/50 p-4">
            <Clock
              className="mt-0.5 h-5 w-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Processing engine not yet implemented
              </p>
              <p className="text-muted-desc">
                You can test local file selection and validation above, but the
                in-browser processing engine for {toolName} is coming soon. No
                files are uploaded or stored.
              </p>
            </div>
          </div>

          <ProcessingStatus
            state="idle"
            message={
              selectedFiles.length > 0
                ? `${selectedFiles.length} ${selectedFiles.length === 1 ? "file" : "files"} validated locally. Client-side processing will be enabled in the next phase.`
                : "Select a file above to verify local file type and size validation."
            }
          />
        </div>
      ) : (
        children
      )}
    </section>
  );
}
