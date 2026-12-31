from pathlib import Path
p = Path("src/components/tools/BatchQueueWorkspace.tsx")
s = p.read_text()

replacements = [
# Dropzone accessibility + disable
('''        role="button"
        tabIndex={0}
        aria-label={`Select multiple files for batch ${toolName}`}
        onClick={() => fileInputRef.current?.click()}''',
 '''        role="button"
        tabIndex={isRunning || isCancelling ? -1 : 0}
        aria-label={`Select multiple files for batch ${toolName}`}
        aria-disabled={isRunning || isCancelling}
        onClick={() => {
          if (isRunning || isCancelling) return;
          fileInputRef.current?.click();
        }}'''),
('''        onDrop={(e) => {
          e.preventDefault();
          dragDepthRef.current = 0;
          setIsDragging(false);
          addFilesToQueue(e.dataTransfer.files);
        }}''',
 '''        onDrop={(e) => {
          e.preventDefault();
          dragDepthRef.current = 0;
          setIsDragging(false);
          if (isRunning || isCancelling) return;
          addFilesToQueue(e.dataTransfer.files);
        }}'''),
('''          isDragging
            ? "border-primary bg-primary/10 ring-2 ring-primary/20"
            : "border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/30"
''',
 '''          isDragging
            ? "border-primary bg-primary/10 ring-2 ring-primary/20"
            : isRunning || isCancelling
              ? "cursor-not-allowed border-border bg-muted/10 opacity-60"
              : "border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/30"
'''),
# counts
('''            <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
              <span className="font-semibold text-foreground">
                Queue: {summary.total}
              </span>
              <span className="text-emerald-700 dark:text-emerald-300">
                Completed: {summary.completed}
              </span>
              {summary.failed > 0 && (
                <span className="text-destructive">
                  Failed: {summary.failed}
                </span>
              )}
              {summary.cancelled > 0 && (
                <span className="text-amber-700 dark:text-amber-300">
                  Cancelled: {summary.cancelled}
                </span>
              )}
            </div>''',
 '''            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm" aria-live="polite">
              <span className="font-semibold text-foreground">
                Total: {summary.total}
              </span>
              <span className="text-muted-foreground">
                Queued: {summary.queued}
              </span>
              <span className="text-blue-700 dark:text-blue-300">
                Processing: {summary.processing}
              </span>
              <span className="text-emerald-700 dark:text-emerald-300">
                Completed: {summary.completed}
              </span>
              {summary.failed > 0 && (
                <span className="text-destructive">
                  Failed: {summary.failed}
                </span>
              )}
              {summary.cancelled > 0 && (
                <span className="text-amber-700 dark:text-amber-300">
                  Cancelled: {summary.cancelled}
                </span>
              )}
              {isCancelling && (
                <span className="text-amber-700 dark:text-amber-300">
                  Cancelling...
                </span>
              )}
            </div>'''),
# start button condition
('''              {!isRunning && summary.queued > 0 && (
                <button
                  type="button"
                  onClick={handleStart}''',
 '''              {!isRunning && !isCancelling && summary.queued > 0 && (
                <button
                  type="button"
                  onClick={handleStart}'''),
# pause button
('''              {isRunning && !isPaused && (
                <button
                  type="button"
                  onClick={handlePause}''',
 '''              {isRunning && !isPaused && !isCancelling && (
                <button
                  type="button"
                  onClick={handlePause}'''),
# resume button
('''              {isPaused && !isRunning && (
                <button
                  type="button"
                  onClick={handleResume}''',
 '''              {isPaused && !isRunning && !isCancelling && (
                <button
                  type="button"
                  onClick={handleResume}'''),
# cancel button disabled + label
('''              {isRunning && (
                <button
                  type="button"
                  onClick={handleCancel}''',
 '''              {isRunning && (
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={isCancelling}'''),
('''                  Cancel
                </button>
              )}

              {!isRunning && (summary.failed > 0 || summary.cancelled > 0) && (''',
 '''                  {isCancelling ? "Cancelling..." : "Cancel"}
                </button>
              )}

              {!isRunning && !isCancelling && (summary.failed > 0 || summary.cancelled > 0) && ('''),
# zip button condition
('''              {summary.completed > 0 && !isRunning && (
                <button''',
 '''              {summary.completed > 0 && !isRunning && !isCancelling && (
                <button'''),
# clear button disabled
('''              <button
                type="button"
                onClick={handleClearAll}''',
 '''              <button
                type="button"
                onClick={handleClearAll}
                disabled={isRunning || isCancelling}'''),
# overall progress reduced motion
('''                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${summary.overallPercent}%` }}''',
 '''                className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                style={{ width: `${summary.overallPercent}%` }}'''),
# item progress reduced motion
('''                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${item.progress}%` }}''',
 '''                        className="h-full bg-blue-600 transition-all motion-reduce:transition-none"
                        style={{ width: `${item.progress}%` }}'''),
# save button touch target
('''                      aria-label={`Download ${item.outputFilename ?? item.sourceFilename}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted"''',
 '''                      aria-label={`Download ${item.outputFilename ?? item.sourceFilename}`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"'''),
# remove button disabled
('''                    onClick={() => handleRemoveItem(item.id)}
                    disabled={item.status === "processing"}''',
 '''                    onClick={() => handleRemoveItem(item.id)}
                    disabled={isRunning || isCancelling || item.status === "processing"}'''),
# remove button touch target
('''                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"''',
 '''                    className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"'''),
# spinner reduced motion zip
('''                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />''',
 '''                      <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />'''),
# spinner item status
('''                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />''',
 '''                        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />'''),
# empty text
('''            Add 2 or more files above to process them together and download a
            single ZIP archive with a manifest.''',
 '''            Add one or more files above to process them together and download a
            single ZIP archive with a manifest.'''),
# item progress indeterminate
('''                  {item.status === "processing" && (
                    <div
                      role="progressbar"
                      aria-label={`Progress for ${item.sourceFilename}`}
                      aria-valuenow={item.progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  )}''',
 '''                  {item.status === "processing" && (
                    <div
                      role="progressbar"
                      aria-label={`Progress for ${item.sourceFilename}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      {...(item.progress > 0 ? { "aria-valuenow": item.progress } : {})}
                      className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className={cn(
                          "h-full bg-blue-600 transition-all motion-reduce:transition-none",
                          item.progress <= 0 && "w-1/3 animate-pulse motion-reduce:animate-none"
                        )}
                        style={item.progress > 0 ? { width: `${item.progress}%` } : undefined}
                      />
                    </div>
                  )}'''),
]

missing = []
for old, new in replacements:
    if old not in s:
        missing.append(old[:80])
    s = s.replace(old, new)

Path("src/components/tools/BatchQueueWorkspace.tsx").write_text(s)
print("Applied. Missing blocks:", len(missing))
for m in missing:
    print("MISSING:", m)
PY