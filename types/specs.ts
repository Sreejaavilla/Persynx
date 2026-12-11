import { z } from 'zod';

export const SpecValueSchema = z.object({
  name: z.string().min(1).max(80),
  value: z.string().min(1).max(200),
  unit: z.string().max(20).nullable(),
});

const Quote = z.string().max(240).nullable(); // short verbatim quote from the page that supports the field

export const ProductSpecsSchema = z
  .object({
    productTitle: z.string().max(300).nullable(),
    description: z.string().max(1500).nullable(),
    partNumberOnPage: z.string().max(100).nullable(), // part number exactly as the page prints it
    partNumberFound: z.boolean(),
    dimensions: z.string().max(200).nullable(),
    weight: z.string().max(80).nullable(),
    material: z.string().max(200).nullable(),
    operatingTemperature: z.string().max(120).nullable(),
    ratings: z.array(SpecValueSchema).max(20), // voltage, current, load, IP rating, speed limit ...
    otherSpecs: z.array(SpecValueSchema).max(30),
    evidence: z.object({
      description: Quote,
      dimensions: Quote,
      weight: Quote,
      material: Quote,
      operatingTemperature: Quote,
    }),
    modelConfidence: z.number().min(0).max(1), // the model's own estimate; informational only
  })
  .strict();

export type ProductSpecs = z.infer<typeof ProductSpecsSchema>;
