"use client";

import { useSyncExternalStore } from "react";

export type AdConsentStatus = "granted" | "denied" | "unset";

const CONSENT_STORAGE_KEY = "kagojkit-ad-consent";
const CONSENT_EVENT = "kagojkit-ad-consent-change";

function readConsent(): AdConsentStatus {
  if (typeof window === "undefined") {
    return "unset";
  }
  try {
    const stored = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (stored === "granted" || stored === "denied") {
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return "unset";
}

function subscribeConsent(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const onChange = () => callback();
  window.addEventListener("storage", onChange);
  window.addEventListener(CONSENT_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CONSENT_EVENT, onChange);
  };
}

/**
 * Subscribe to the user's persisted advertising consent state.
 */
export function useAdConsent(): AdConsentStatus {
  return useSyncExternalStore(
    subscribeConsent,
    readConsent,
    () => "unset" as AdConsentStatus
  );
}

/**
 * Persist the user's advertising consent choice and notify listeners.
 */
export function setAdConsent(status: "granted" | "denied"): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, status);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}
