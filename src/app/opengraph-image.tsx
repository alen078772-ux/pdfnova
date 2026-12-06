import { ImageResponse } from "next/og";

export const alt = "PDFNova — Your All-in-One PDF & Image Toolkit";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

/**
 * Generates the 1200x630 Open Graph / Twitter social preview card for PDFNova.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background:
            "linear-gradient(135deg, #090d16 0%, #111827 55%, #1e1b4b 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "60px",
                height: "60px",
                borderRadius: "16px",
                backgroundColor: "#4f46e5",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "28px",
                fontWeight: 800,
                color: "#ffffff",
              }}
            >
              P
            </div>
            <span
              style={{
                fontSize: "34px",
                fontWeight: 700,
                letterSpacing: "-0.02em",
              }}
            >
              PDFNova
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 20px",
              borderRadius: "999px",
              backgroundColor: "rgba(34, 197, 94, 0.14)",
              border: "1px solid rgba(74, 222, 128, 0.35)",
              color: "#4ade80",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            100% Private • Browser-Based Processing
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontSize: "58px",
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: "-0.03em",
              maxWidth: "960px",
            }}
          >
            Your All-in-One PDF &amp; Image Toolkit
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#94a3b8",
              lineHeight: 1.4,
              maxWidth: "880px",
            }}
          >
            Merge, split, rotate, compress, convert, and prepare exam-ready
            photos directly in your browser with zero server uploads.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "16px",
            fontSize: "20px",
            color: "#cbd5e1",
          }}
        >
          <span
            style={{
              padding: "8px 18px",
              borderRadius: "12px",
              backgroundColor: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            10 PDF Tools
          </span>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: "12px",
              backgroundColor: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            3 Image Tools
          </span>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: "12px",
              backgroundColor: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            5 Smart Tools
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}

