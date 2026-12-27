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

const ExtractPdfPagesWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ExtractPdfPagesWorkspace").then(
      (m) => m.ExtractPdfPagesWorkspace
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

const OrganizePdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/OrganizePdfWorkspace").then(
      (m) => m.OrganizePdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfMetadataWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PdfMetadataWorkspace").then(
      (m) => m.PdfMetadataWorkspace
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
    import("@/components/tools/workspaces/WatermarkPdfWorkspace").then(
      (m) => m.WatermarkPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PageNumbersWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PageNumbersWorkspace").then(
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

const CropImageWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CropImageWorkspace").then(
      (m) => m.CropImageWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const CompressImageWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CompressImageWorkspace").then(
      (m) => m.CompressImageWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const RotateImageWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/RotateImageWorkspace").then(
      (m) => m.RotateImageWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const RemoveImageMetadataWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/RemoveImageMetadataWorkspace").then(
      (m) => m.RemoveImageMetadataWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const WatermarkImageWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/WatermarkImageWorkspace").then(
      (m) => m.WatermarkImageWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ChangeImageDPIWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ChangeImageDPIWorkspace").then(
      (m) => m.ChangeImageDPIWorkspace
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

const CropPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/CropPdfWorkspace").then(
      (m) => m.CropPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const SignPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/SignPdfWorkspace").then(
      (m) => m.SignPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const EditPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/EditPdfWorkspace").then(
      (m) => m.EditPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const RedactPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/RedactPdfWorkspace").then(
      (m) => m.RedactPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const FillPdfFormsWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/FillPdfFormsWorkspace").then(
      (m) => m.FillPdfFormsWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const FlattenPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/FlattenPdfWorkspace").then(
      (m) => m.FlattenPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfFormCreatorWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PdfFormCreatorWorkspace").then(
      (m) => m.PdfFormCreatorWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ComparePdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ComparePdfWorkspace").then(
      (m) => m.ComparePdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const RepairPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/RepairPdfWorkspace").then(
      (m) => m.RepairPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const HtmlToPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/HtmlToPdfWorkspace").then(
      (m) => m.HtmlToPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const OcrPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/OcrPdfWorkspace").then(
      (m) => m.OcrPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToWordWorkspace = dynamic(
  () =>
    import("@/components/tools/PdfToWordWorkspace").then(
      (m) => m.PdfToWordWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const WordToPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/WordToPdfWorkspace").then(
      (m) => m.WordToPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToExcelWorkspace = dynamic(
  () =>
    import("@/components/tools/PdfToExcelWorkspace").then(
      (m) => m.PdfToExcelWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const ExcelToPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/ExcelToPdfWorkspace").then(
      (m) => m.ExcelToPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToPowerPointWorkspace = dynamic(
  () =>
    import("@/components/tools/PdfToPowerPointWorkspace").then(
      (m) => m.PdfToPowerPointWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PowerPointToPdfWorkspace = dynamic(
  () =>
    import("@/components/tools/PowerPointToPdfWorkspace").then(
      (m) => m.PowerPointToPdfWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToPdfaWorkspace = dynamic(
  () =>
    import("@/components/tools/PdfToPdfaWorkspace").then(
      (m) => m.PdfToPdfaWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToPngWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PdfConversionWorkspaces").then(
      (m) => m.PdfToPngWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToWebpWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PdfConversionWorkspaces").then(
      (m) => m.PdfToWebpWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToTextWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PdfConversionWorkspaces").then(
      (m) => m.PdfToTextWorkspace
    ),
  { loading: () => <WorkspaceLoadingSkeleton /> }
);

const PdfToSvgWorkspace = dynamic(
  () =>
    import("@/components/tools/workspaces/PdfConversionWorkspaces").then(
      (m) => m.PdfToSvgWorkspace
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
      case "extract-pdf-pages":
        return (
          <ExtractPdfPagesWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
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
      case "organize-pdf":
        return (
          <OrganizePdfWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-metadata-editor":
        return (
          <PdfMetadataWorkspace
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
      case "crop-image":
        return (
          <CropImageWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "compress-image":
        return (
          <CompressImageWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "rotate-image":
        return (
          <RotateImageWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "remove-image-metadata":
        return (
          <RemoveImageMetadataWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "watermark-image":
        return (
          <WatermarkImageWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "change-image-dpi":
        return (
          <ChangeImageDPIWorkspace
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
        return <ExamPhotoMakerWorkspace uploadConfig={uploadConfig} />;
      case "webp-heic-converter":
        return <WebpHeicConverterWorkspace uploadConfig={uploadConfig} />;
      case "crop-pdf":
        return (
          <CropPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "sign-pdf":
        return (
          <SignPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "edit-pdf":
        return (
          <EditPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "redact-pdf":
        return (
          <RedactPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "fill-pdf-forms":
        return (
          <FillPdfFormsWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "flatten-pdf":
        return (
          <FlattenPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "pdf-form-creator":
        return (
          <PdfFormCreatorWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "compare-pdf":
        return (
          <ComparePdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "repair-pdf":
        return (
          <RepairPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "html-to-pdf":
        return (
          <HtmlToPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "ocr-pdf":
        return (
          <OcrPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "pdf-to-word":
        return (
          <PdfToWordWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "word-to-pdf":
        return (
          <WordToPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "pdf-to-excel":
        return (
          <PdfToExcelWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "excel-to-pdf":
        return (
          <ExcelToPdfWorkspace toolName={toolName} uploadConfig={uploadConfig} />
        );
      case "pdf-to-powerpoint":
        return (
          <PdfToPowerPointWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "powerpoint-to-pdf":
        return (
          <PowerPointToPdfWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-to-pdfa":
        return (
          <PdfToPdfaWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-to-png":
        return (
          <PdfToPngWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-to-webp":
        return (
          <PdfToWebpWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-to-text":
        return (
          <PdfToTextWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
      case "pdf-to-svg":
        return (
          <PdfToSvgWorkspace
            toolName={toolName}
            uploadConfig={uploadConfig}
          />
        );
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
