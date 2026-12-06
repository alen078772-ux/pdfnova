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
 * Extract a safe, readable error message from an unknown thrown value.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ProcessingError) {
    return error.message;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

