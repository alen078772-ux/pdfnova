import { describe, expect, it } from "vitest";
import {
  buildUpiIntentUri,
  DONATION_PRESETS,
  isValidDonationAmount,
  isValidUpiId,
  resolveDonationConfig,
} from "@/config/donation";
import { generateQrMatrix } from "@/lib/qr";

describe("UPI Donation configuration & validation", () => {
  it("keeps donations disabled when flag is false or UPI ID is missing/invalid", () => {
    expect(resolveDonationConfig({}).enabled).toBe(false);
    expect(
      resolveDonationConfig({
        NEXT_PUBLIC_DONATION_ENABLED: "true",
        NEXT_PUBLIC_UPI_ID: "",
      }).enabled
    ).toBe(false);
    expect(
      resolveDonationConfig({
        NEXT_PUBLIC_DONATION_ENABLED: "true",
        NEXT_PUBLIC_UPI_ID: "not-a-upi-id",
      }).enabled
    ).toBe(false);
  });

  it("enables donations and builds UPI intent URI when configured validly", () => {
    const cfg = resolveDonationConfig({
      NEXT_PUBLIC_DONATION_ENABLED: "true",
      NEXT_PUBLIC_UPI_ID: "kagojkit@upi",
      NEXT_PUBLIC_UPI_PAYEE_NAME: "KagojKit",
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.upiId).toBe("kagojkit@upi");
    expect(DONATION_PRESETS).toEqual([20, 50, 100, 200]);

    const uri = buildUpiIntentUri({
      upiId: cfg.upiId,
      payeeName: cfg.payeeName,
      amount: 50,
    });
    expect(uri).toContain("upi://pay?");
    expect(uri).toContain("pa=kagojkit%40upi");
    expect(uri).toContain("am=50");
    expect(uri).toContain("cu=INR");
  });

  it("validates UPI IDs and INR amounts safely", () => {
    expect(isValidUpiId("user.name@okaxis")).toBe(true);
    expect(isValidUpiId("invalid")).toBe(false);
    expect(isValidDonationAmount(20)).toBe(true);
    expect(isValidDonationAmount(0)).toBe(false);
    expect(isValidDonationAmount(-10)).toBe(false);
    expect(isValidDonationAmount(100001)).toBe(false);
    expect(
      buildUpiIntentUri({
        upiId: "user@upi",
        payeeName: "KagojKit",
        amount: 0,
      })
    ).toBeNull();
  });

  it("generates a deterministic square QR matrix locally for a UPI URI", () => {
    const matrix = generateQrMatrix("upi://pay?pa=test@upi&pn=KagojKit&am=50&cu=INR");
    expect(matrix.length).toBeGreaterThanOrEqual(29);
    expect(matrix[0].length).toBe(matrix.length);
    // Top-left 7x7 finder outer ring corner must be dark
    expect(matrix[0][0]).toBe(true);
    expect(matrix[0][6]).toBe(true);
    expect(matrix[6][0]).toBe(true);
  });
});
