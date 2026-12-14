import type { ProductSpecs } from '@persynx/types';

export const EVIDENCE_VERIFIED_FIELDS = [
  'description',
  'dimensions',
  'weight',
  'material',
  'operatingTemperature',
] as const;

export type EvidenceVerifiedField = (typeof EVIDENCE_VERIFIED_FIELDS)[number];

export interface EvidenceVerificationResult {
  specs: ProductSpecs;
  warnings: string[];
}

/**
 * Collapses whitespace runs and lowercases text so evidence quotes
 * can be compared deterministically across formatting variations.
 */
export function normalizeForEvidenceMatch(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Verifies that extracted field values are backed by verbatim evidence quotes
 * present in `pageText` (whitespace- and case-insensitive).
 *
 * Unsupported fields are cleared to `null` (along with their evidence quote)
 * and recorded as `UNVERIFIED_FIELD_DROPPED:<field>`.
 */
export function verifyEvidence(
  specs: ProductSpecs,
  pageText: string
): EvidenceVerificationResult {
  const normalizedPageText = normalizeForEvidenceMatch(pageText);
  const nextEvidence: ProductSpecs['evidence'] = { ...specs.evidence };
  const nextSpecs: ProductSpecs = {
    ...specs,
    evidence: nextEvidence,
  };
  const warnings: string[] = [];

  for (const field of EVIDENCE_VERIFIED_FIELDS) {
    const fieldValue = nextSpecs[field];
    if (fieldValue === null) {
      continue;
    }

    const rawQuote = nextEvidence[field];
    const normalizedQuote = rawQuote ? normalizeForEvidenceMatch(rawQuote) : '';

    if (!normalizedQuote || !normalizedPageText.includes(normalizedQuote)) {
      nextSpecs[field] = null;
      nextEvidence[field] = null;
      warnings.push(`UNVERIFIED_FIELD_DROPPED:${field}`);
    }
  }

  return {
    specs: nextSpecs,
    warnings,
  };
}
