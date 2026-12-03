import { z } from 'zod';

export interface ParsedItem {
  part_number: string;
  product_name: string;
  manufacturer?: string;
  size?: string;
  source_row?: number;
}

const optionalTrimmedString = z.preprocess((val) => {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number' || typeof val === 'boolean') {
    const s = String(val).trim();
    return s.length > 0 ? s : undefined;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return val;
}, z.string().min(1).optional());

const requiredTrimmedString = (fieldName: string) =>
  z.preprocess(
    (val) => {
      if (val === null || val === undefined) return '';
      if (typeof val === 'number' || typeof val === 'boolean') {
        return String(val).trim();
      }
      return typeof val === 'string' ? val.trim() : val;
    },
    z.string().min(1, `${fieldName} is required`)
  );

export const ParsedItemSchema: z.ZodType<ParsedItem, z.ZodTypeDef, unknown> = z.object({
  part_number: requiredTrimmedString('part_number'),
  product_name: requiredTrimmedString('product_name'),
  manufacturer: optionalTrimmedString,
  size: optionalTrimmedString,
  source_row: z.number().int().positive().optional(),
});
