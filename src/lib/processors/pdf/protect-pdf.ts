import {
  AlreadyEncryptedError,
  encryptPDF,
  PasswordEncodingError,
} from "@pdfsmaller/pdf-encrypt-lite";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export interface ProtectPdfOptions {
  readonly password: string;
  readonly confirmPassword: string;
  readonly allowPrinting?: boolean;
  readonly allowCopying?: boolean;
}

/**
 * Encrypt a PDF byte array with RC4 128-bit password protection.
 */
export async function protectPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: ProtectPdfOptions
): Promise<ProcessingResult> {
  if (!options.password || options.password.length === 0) {
    throw new ProcessingError("Enter a password to protect the PDF.");
  }

  if (options.password !== options.confirmPassword) {
    throw new ProcessingError("Passwords do not match.");
  }

  // Validate that the input is a readable, unencrypted PDF before encrypting
  await loadPdfDocument(bytes, filename);

  try {
    const encryptedBytes = await encryptPDF(bytes, options.password, {
      ownerPassword: options.password,
      allowPrinting: options.allowPrinting ?? true,
      allowCopying: options.allowCopying ?? true,
    });

    if (encryptedBytes.byteLength === 0) {
      throw new ProcessingError("Encrypted PDF output was empty.");
    }

    return {
      blob: createBlob(encryptedBytes, "application/pdf"),
      filename: buildOutputFilename(filename, "protected", "pdf"),
    };
  } catch (error) {
    if (error instanceof AlreadyEncryptedError) {
      throw new ProcessingError(
        `"${filename}" is already encrypted and cannot be re-encrypted.`
      );
    }
    if (error instanceof PasswordEncodingError) {
      throw new ProcessingError(
        "Password contains unsupported characters. Use standard ASCII/Latin characters."
      );
    }
    if (error instanceof ProcessingError) {
      throw error;
    }
    throw new ProcessingError(
      `Failed to encrypt "${filename}". Ensure it is a standard unencrypted PDF.`
    );
  }
}

/**
 * Encrypt a browser PDF File with password protection.
 */
export async function protectPdfFile(
  file: File,
  options: ProtectPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return protectPdfBytes(bytes, file.name, options);
}

