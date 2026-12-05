import type { Prisma } from '../generated/prisma/client.js';
import { mockErpProducts } from './mockErpProducts.js';

export interface ErpProductSeedClient {
  erpProduct: {
    createMany(args: {
      data: Prisma.ErpProductCreateManyInput[];
      skipDuplicates: true;
    }): Promise<{ count: number }>;
  };
}

export async function seedMockErpProducts(client: ErpProductSeedClient): Promise<number> {
  const result = await client.erpProduct.createMany({
    data: mockErpProducts,
    skipDuplicates: true,
  });
  return result.count;
}
