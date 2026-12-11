"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Heart } from "lucide-react";
import {
  buildUpiIntentUri,
  DONATION_PRESETS,
  donationConfig,
  isValidDonationAmount,
} from "@/config/donation";
import { generateQrMatrix } from "@/lib/qr";

export function DonationPanel() {
  const [selectedAmount, setSelectedAmount] = useState<number>(50);
  const [customInput, setCustomInput] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const activeAmount =
    customInput.trim().length > 0 ? Number(customInput) : selectedAmount;
  const amountValid = isValidDonationAmount(activeAmount);

  const upiUri = useMemo(() => {
    if (!donationConfig.enabled || !donationConfig.upiId || !amountValid) {
      return null;
    }
    return buildUpiIntentUri({
      upiId: donationConfig.upiId,
      payeeName: donationConfig.payeeName,
      amount: activeAmount,
    });
  }, [activeAmount, amountValid]);

  const qrMatrix = useMemo(() => {
    if (!upiUri) return null;
    try {
      return generateQrMatrix(upiUri);
    } catch {
      return null;
    }
  }, [upiUri]);

  if (!donationConfig.enabled || !donationConfig.upiId) {
    return (
      <section
        aria-label="Voluntary support notice"
        className="rounded-2xl border border-border bg-card p-6 text-center shadow-xs sm:p-8"
      >
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Heart className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 className="heading-section text-card-foreground">
          UPI Donations Currently Not Configured
        </h2>
        <p className="text-muted-desc mx-auto mt-2 max-w-lg">
          Voluntary UPI support is disabled until a verified UPI ID is configured.
          All 18 KagojKit tools and Document Studio remain completely free and
          100% client-side.
        </p>
      </section>
    );
  }

  const handleCopyUpi = async () => {
    if (!donationConfig.upiId) return;
    try {
      await navigator.clipboard.writeText(donationConfig.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted browsers
    }
  };

  return (
    <section
      aria-label="Voluntary UPI support"
      className="space-y-6 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
    >
      <div className="space-y-2">
        <span className="text-label inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-primary">
          <Heart className="h-3.5 w-3.5" aria-hidden="true" />
          <span>100% Voluntary Support</span>
        </span>
        <h2 className="heading-section text-card-foreground">
          Choose an Amount (INR)
        </h2>
        <p className="text-muted-desc">
          Donations are completely voluntary and help cover hosting and maintenance.
          Payments open directly in your chosen UPI app—KagojKit never collects or
          verifies payment credentials.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {DONATION_PRESETS.map((preset) => {
          const isSelected =
            customInput.trim().length === 0 && selectedAmount === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setSelectedAmount(preset);
                setCustomInput("");
              }}
              className={`inline-flex h-10 items-center justify-center rounded-xl border px-4 text-sm font-semibold transition-colors ${
                isSelected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-secondary"
              }`}
            >
              &#8377;{preset}
            </button>
          );
        })}

        <label className="flex items-center gap-2">
          <span className="sr-only">Custom amount in INR</span>
          <input
            type="number"
            min={1}
            max={100000}
            placeholder="Custom &#8377;"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            className="h-10 w-32 rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>

      {!amountValid ? (
        <p role="alert" className="text-xs text-destructive">
          Enter a valid donation amount between &#8377;1 and &#8377;1,00,000.
        </p>
      ) : null}

      <div className="grid gap-6 rounded-xl border border-border bg-background p-5 sm:grid-cols-2 sm:items-center">
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              UPI ID ({donationConfig.payeeName})
            </p>
            <div className="flex items-center gap-2">
              <code className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground">
                {donationConfig.upiId}
              </code>
              <button
                type="button"
                onClick={handleCopyUpi}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-secondary"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-accent-privacy" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "Copied" : "Copy UPI ID"}</span>
              </button>
            </div>
          </div>

          {upiUri ? (
            <a
              href={upiUri}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs hover:opacity-90"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>Pay &#8377;{activeAmount} via UPI App</span>
            </a>
          ) : null}

          <div className="space-y-1.5 pt-2 text-xs text-muted-foreground">
            <p>
              <strong>English:</strong> Scan the QR code with any UPI app (GPay,
              PhonePe, Paytm, BHIM) or tap &ldquo;Pay via UPI App&rdquo; on mobile.
            </p>
            <p>
              <strong>বাংলা:</strong> যেকোনো UPI অ্যাপ (GPay, PhonePe, Paytm,
              BHIM) দিয়ে QR কোড স্ক্যান করুন অথবা মোবাইলে &ldquo;Pay via UPI App&rdquo;
              চাপুন।
            </p>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center">
          {qrMatrix ? (
            <div className="rounded-2xl border border-border bg-white p-3 shadow-xs">
              <svg
                width="176"
                height="176"
                viewBox={`0 0 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                role="img"
                aria-label={`UPI QR code for ${donationConfig.upiId}`}
              >
                <rect
                  width={qrMatrix.length + 4}
                  height={qrMatrix.length + 4}
                  fill="#ffffff"
                />
                {qrMatrix.map((row, r) =>
                  row.map((dark, c) =>
                    dark ? (
                      <rect
                        key={`${r}-${c}`}
                        x={c + 2}
                        y={r + 2}
                        width={1}
                        height={1}
                        fill="#0f172a"
                      />
                    ) : null
                  )
                )}
              </svg>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
