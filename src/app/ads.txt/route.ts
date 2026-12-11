import { NextResponse } from "next/server";
import { adsConfig, formatAdsTxtLine } from "@/config/ads";

export function GET() {
  const line = formatAdsTxtLine(adsConfig.clientId);
  if (!line) {
    return new NextResponse("# AdSense Publisher ID is not configured.\n", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  }

  return new NextResponse(`${line}\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
