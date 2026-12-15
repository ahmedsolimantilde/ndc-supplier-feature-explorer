import type { NdcKind, ReviewKind, SupportKind } from "./schema";

/** Case/space-insensitive normalisation used for matching labels (mirrors COUNTIF semantics). */
export function norm(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Application-level mapping of the workbook's status vocabulary to display kinds.
 * Values not listed here are kept verbatim and shown as "other" (neutral colour) – never guessed.
 */
const SUPPORT_MAP: Record<string, SupportKind> = {
  supported: "supported",
  inferred: "inferred",
  unsupported: "unsupported",
  "not supported": "unsupported",
  unknown: "unknown",
};

const NDC_MAP: Record<string, NdcKind> = {
  implemented: "implemented",
  partial: "partial",
  "partially implemented": "partial",
  "not implemented": "not_implemented",
  unsupported: "unsupported",
  "not supported": "unsupported",
  unknown: "unknown",
};

const REVIEW_MAP: Record<string, ReviewKind> = {
  gap: "gap",
  "needs verification": "needs_verification",
  "limited coverage": "limited_coverage",
  discrepancy: "discrepancy",
  "legacy entry": "legacy",
  "different limits": "different_limits",
};

export function classifySupport(raw: string): SupportKind {
  const n = norm(raw);
  if (!n) return "unspecified";
  return SUPPORT_MAP[n] ?? "other";
}

export function classifyNdc(raw: string): NdcKind {
  const n = norm(raw);
  if (!n) return "unspecified";
  return NDC_MAP[n] ?? "other";
}

export function classifyReview(raw: string): ReviewKind {
  const n = norm(raw);
  if (!n) return "none";
  return REVIEW_MAP[n] ?? "other";
}

export const SUPPORT_ORDER: SupportKind[] = ["supported", "inferred", "unsupported", "unknown", "unspecified", "other"];
export const NDC_ORDER: NdcKind[] = ["implemented", "partial", "not_implemented", "unsupported", "unknown", "unspecified", "other"];

export const SUPPORT_LABEL: Record<SupportKind, string> = {
  supported: "Supported",
  inferred: "Inferred",
  unsupported: "Unsupported",
  unknown: "Unknown",
  unspecified: "Not specified",
  other: "Other",
};

export const NDC_LABEL: Record<NdcKind, string> = {
  implemented: "Implemented",
  partial: "Partial",
  not_implemented: "Not implemented",
  unsupported: "Unsupported",
  unknown: "Unknown",
  unspecified: "Not specified",
  other: "Other",
};

export const REVIEW_LABEL: Record<ReviewKind, string> = {
  none: "No review flag",
  gap: "Gap",
  needs_verification: "Needs verification",
  limited_coverage: "Limited coverage",
  discrepancy: "Discrepancy",
  legacy: "Legacy entry",
  different_limits: "Different limits",
  other: "Other",
};

/** Supplier capability is confirmed or inferred (i.e. there is a positive signal). */
export function isSupportPositive(kind: SupportKind): boolean {
  return kind === "supported" || kind === "inferred";
}
