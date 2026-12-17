/**
 * Domain-specific error thrown by client-side file processors with user-friendly messages.
 */
export class ProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProcessingError";
  }
}

/**
 * Extract a safe, readable error message from an unknown thrown value without leaking
 * raw parser dumps, control characters, or sensitive document fragments.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ProcessingError) {
    return error.message.replace(/[\x00-\x1f\x7f]/g, " ").trim() || fallback;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    const clean = error.message
      .replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (clean.length > 240) {
      return fallback;
    }
    return clean;
  }
  return fallback;
}

