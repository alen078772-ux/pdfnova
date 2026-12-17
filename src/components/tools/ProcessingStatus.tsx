import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import type { ProcessingState } from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface ProcessingStatusProps {
  readonly state: ProcessingState;
  readonly message?: string;
  readonly className?: string;
}

const DEFAULT_MESSAGES: Record<ProcessingState, string> = {
  idle: "Ready for local browser processing.",
  processing: "Processing files locally in your browser...",
  success: "Processing complete. Your file is ready to download.",
  error: "An error occurred while processing your file.",
};

/**
 * Accessible status indicator for idle, processing, success, and error states.
 */
export function ProcessingStatus({
  state,
  message,
  className,
}: ProcessingStatusProps) {
  const displayMessage = message ?? DEFAULT_MESSAGES[state];

  return (
    <div
      role={state === "error" ? "alert" : "status"}
      aria-live={state === "error" ? "assertive" : "polite"}
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm",
        state === "idle" &&
          "border-border bg-muted/60 text-muted-foreground",
        state === "processing" &&
          "border-primary/30 bg-primary/10 text-primary",
        state === "success" &&
          "border-success/30 bg-success/10 text-success",
        state === "error" &&
          "border-destructive/30 bg-destructive/10 text-destructive",
        className
      )}
    >
      {state === "idle" ? (
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      {state === "processing" ? (
        <Loader2
          className="mt-0.5 h-4 w-4 shrink-0 animate-spin"
          aria-hidden="true"
        />
      ) : null}
      {state === "success" ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      {state === "error" ? (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{displayMessage}</span>
    </div>
  );
}

