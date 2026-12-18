import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createBlob } from "@/lib/processors/shared/files";

describe("Phase G.29 Cross-Browser Compatibility & Performance", () => {
  it("creates Blobs accurately for full buffers and subarray views without corrupting byte offsets", async () => {
    const full = new Uint8Array([10, 20, 30, 40, 50]);
    const fullBlob = createBlob(full, "application/pdf");
    expect(fullBlob.size).toBe(5);
    expect(fullBlob.type).toBe("application/pdf");
    expect(new Uint8Array(await fullBlob.arrayBuffer())).toEqual(full);

    const view = full.subarray(1, 4);
    const viewBlob = createBlob(view, "application/octet-stream");
    expect(viewBlob.size).toBe(3);
    expect(new Uint8Array(await viewBlob.arrayBuffer())).toEqual(
      new Uint8Array([20, 30, 40])
    );
  });

  it("deduplicates concurrent getPdfJs() loads and points to existing static worker", () => {
    const pdfjsSrc = fs.readFileSync(
      path.resolve("src/lib/processors/pdf/pdfjs.ts"),
      "utf8"
    );
    expect(pdfjsSrc).toContain("pendingPdfJs");
    expect(pdfjsSrc).toContain('"/pdf.worker.min.mjs"');
    expect(fs.existsSync(path.resolve("public/pdf.worker.min.mjs"))).toBe(true);
  });

  it("lazy-loads heavy tool workspaces via next/dynamic and keeps layout free of pdfjs-dist", () => {
    const workspaceSrc = fs.readFileSync(
      path.resolve("src/components/tools/ToolWorkspace.tsx"),
      "utf8"
    );
    expect(workspaceSrc).toContain('import dynamic from "next/dynamic"');
    expect(workspaceSrc).toContain("WorkspaceLoadingSkeleton");

    const layoutSrc = fs.readFileSync(
      path.resolve("src/app/layout.tsx"),
      "utf8"
    );
    expect(layoutSrc).not.toContain("pdfjs-dist");
    expect(layoutSrc).not.toContain("tesseract.js");
  });

  it("ensures every URL.createObjectURL call in src/ has a matching URL.revokeObjectURL in the same file", () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (full.endsWith(".ts") || full.endsWith(".tsx")) out.push(full);
      }
      return out;
    };

    const files = walk(path.resolve("src"));
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (content.includes("URL.createObjectURL")) {
        expect(
          content,
          `${file} calls URL.createObjectURL without URL.revokeObjectURL`
        ).toContain("URL.revokeObjectURL");
      }
    }
  });
});

