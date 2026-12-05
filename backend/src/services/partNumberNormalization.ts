export function normalizePartNumber(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().replace(/\s+/g, ' ').toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

export function normalizeManufacturer(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().replace(/\s+/g, ' ').toUpperCase();
  return normalized.length > 0 ? normalized : null;
}
