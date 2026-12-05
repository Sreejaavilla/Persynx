import { disconnectPrisma, prisma } from '../config/prisma.js';
import { mockErpProducts } from '../seeds/mockErpProducts.js';
import { seedMockErpProducts } from '../seeds/seedMockErpProducts.js';

async function runSeed(): Promise<void> {
  try {
    const insertedCount = await seedMockErpProducts(prisma);
    console.log(
      `ERP seed complete: inserted ${insertedCount} of ${mockErpProducts.length} mock products; existing seed IDs were skipped.`,
    );
  } catch (error) {
    console.error('ERP seed failed.', error);
    process.exitCode = 1;
  } finally {
    await disconnectPrisma();
  }
}

void runSeed();
