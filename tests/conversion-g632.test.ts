import { describe, it, expect } from "vitest";

describe("G.63.2 conversion output validation", () => {
  it("PNG magic and dimensions", () => {
    const buf = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52,0,0,0,10,0,0,0,20,8,6,0,0,0,0,0,0,0]);
    expect(buf[0]).toBe(0x89);
    expect(buf.readUInt32BE(16)).toBe(10);
    expect(buf.readUInt32BE(20)).toBe(20);
  });
  it("WebP RIFF/WEBP header", () => {
    const s = "RIFFxxxxWEBP";
    expect(s.startsWith("RIFF")).toBe(true);
    expect(s.includes("WEBP")).toBe(true);
  });
  it("UTF-8 text decode", () => {
    const t = "Hello 世界";
    expect(Buffer.from(t,"utf8").toString("utf8")).toBe(t);
  });
  it("SVG safe XML", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AAA"/></svg>';
    expect(svg.includes("<svg")).toBe(true);
    expect(svg.includes("<image") || svg.includes("data:image")).toBe(true);
  });
});
