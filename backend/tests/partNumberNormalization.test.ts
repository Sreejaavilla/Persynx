import { describe, expect, it } from 'vitest';
import { normalizeManufacturer, normalizePartNumber } from '../src/services/partNumberNormalization.js';

describe('part-number normalization', () => {
  it('trims, uppercases, and collapses internal whitespace', () => {
    expect(normalizePartNumber('  ab-12   / cd.3  ')).toBe('AB-12 / CD.3');
  });

  it('preserves punctuation', () => {
    expect(normalizePartNumber('ab-12/x.y')).toBe('AB-12/X.Y');
  });

  it('returns null for empty or non-string values', () => {
    expect(normalizePartNumber(' \t\n ')).toBeNull();
    expect(normalizePartNumber(null)).toBeNull();
    expect(normalizePartNumber(undefined)).toBeNull();
    expect(normalizePartNumber(123)).toBeNull();
    expect(normalizePartNumber({ partNumber: 'AB-12' })).toBeNull();
  });
});

describe('manufacturer normalization', () => {
  it('trims, uppercases, and collapses whitespace', () => {
    expect(normalizeManufacturer('  Acme   Industrial   Corp  ')).toBe(
      'ACME INDUSTRIAL CORP',
    );
  });

  it('returns null for empty or non-string values', () => {
    expect(normalizeManufacturer(' \t ')).toBeNull();
    expect(normalizeManufacturer(null)).toBeNull();
    expect(normalizeManufacturer(false)).toBeNull();
  });
});
