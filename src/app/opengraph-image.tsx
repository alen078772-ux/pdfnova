import { ImageResponse } from "next/og";
import { getToolsByCategory } from "@/config/tools";

export const alt = "KagojKit — Your Files. Your Tools. Your Privacy.";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

/**
 * Generates the 1200x630 Open Graph / Twitter social preview card for KagojKit.
 */
export default function OpenGraphImage() {
  const pdfCount = getToolsByCategory("pdf").length;
  const imageCount = getToolsByCategory("image").length;
  const smartCount = getToolsByCategory("smart").length;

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
            "linear-gradient(135deg, #f8fafc 0%, #ecfdf5 55%, #d1fae5 100%)",
          color: "#0f172a",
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
                width: "62px",
                height: "62px",
                borderRadius: "16px",
                backgroundColor: "#059669",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "30px",
                fontWeight: 800,
                color: "#ffffff",
              }}
            >
              K
            </div>
            <span
              style={{
                fontSize: "36px",
                fontWeight: 800,
                letterSpacing: "-0.02em",
                color: "#0f172a",
              }}
            >
              KagojKit
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 20px",
              borderRadius: "999px",
              backgroundColor: "rgba(5, 150, 105, 0.12)",
              border: "1px solid rgba(5, 150, 105, 0.35)",
              color: "#047857",
              fontSize: "20px",
              fontWeight: 700,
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
              color: "#0f172a",
            }}
          >
            Your Files. Your Tools. Your Privacy.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#475569",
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
            fontWeight: 600,
            color: "#065f46",
          }}
        >
          <span
            style={{
              padding: "8px 18px",
              borderRadius: "12px",
              backgroundColor: "#ffffff",
              border: "1px solid #a7f3d0",
            }}
          >
            {pdfCount} PDF Tools
          </span>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: "12px",
              backgroundColor: "#ffffff",
              border: "1px solid #a7f3d0",
            }}
          >
            {imageCount} Image Tools
          </span>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: "12px",
              backgroundColor: "#ffffff",
              border: "1px solid #a7f3d0",
            }}
          >
            {smartCount} Smart Tools
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
