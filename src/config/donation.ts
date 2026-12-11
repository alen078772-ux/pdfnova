export interface DonationConfig {
  readonly enabled: boolean;
  readonly upiId: string | null;
  readonly payeeName: string;
}

export const DONATION_PRESETS: readonly number[] = [20, 50, 100, 200];

const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/;

/**
 * Validate a UPI Virtual Payment Address (VPA).
 */
export function isValidUpiId(value: string | undefined): value is string {
  return Boolean(value && UPI_ID_PATTERN.test(value.trim()));
}

/**
 * Validate a voluntary INR donation amount.
 */
export function isValidDonationAmount(amount: number): boolean {
  return Number.isFinite(amount) && amount >= 1 && amount <= 100000;
}

/**
 * Resolve UPI donation configuration from environment variables.
 * Payment UI stays hidden unless explicitly enabled AND a valid UPI ID is configured.
 */
export function resolveDonationConfig(
  env: Readonly<Record<string, string | undefined>>
): DonationConfig {
  const flagEnabled =
    env.NEXT_PUBLIC_DONATION_ENABLED?.trim().toLowerCase() === "true";
  const rawUpi = env.NEXT_PUBLIC_UPI_ID?.trim();
  const upiId = isValidUpiId(rawUpi) ? rawUpi : null;
  const payeeName = env.NEXT_PUBLIC_UPI_PAYEE_NAME?.trim() || "KagojKit";

  const enabled = flagEnabled && upiId !== null;
  return {
    enabled,
    upiId: enabled ? upiId : null,
    payeeName,
  };
}

/**
 * Build a standard UPI payment intent URI for voluntary donations.
 */
export function buildUpiIntentUri(params: {
  upiId: string | null;
  payeeName: string;
  amount: number;
  note?: string;
}): string | null {
  const rawUpi = params.upiId?.trim();
  if (!isValidUpiId(rawUpi)) {
    return null;
  }
  if (!isValidDonationAmount(params.amount)) {
    return null;
  }
  const cleanAmount = Number(params.amount.toFixed(2)).toString();
  const query = new URLSearchParams({
    pa: rawUpi,
    pn: params.payeeName.trim() || "KagojKit",
    am: cleanAmount,
    cu: "INR",
    tn: params.note?.trim() || "Support KagojKit",
  });
  return `upi://pay?${query.toString()}`;
}

export const donationConfig: DonationConfig = resolveDonationConfig({
  NEXT_PUBLIC_DONATION_ENABLED: process.env.NEXT_PUBLIC_DONATION_ENABLED,
  NEXT_PUBLIC_UPI_ID: process.env.NEXT_PUBLIC_UPI_ID,
  NEXT_PUBLIC_UPI_PAYEE_NAME: process.env.NEXT_PUBLIC_UPI_PAYEE_NAME,
});
