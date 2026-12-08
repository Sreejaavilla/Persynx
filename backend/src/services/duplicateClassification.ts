import { BatchStatus } from '../generated/prisma/client.js';
import type { Batch, BatchItem, ErpProduct } from '../generated/prisma/client.js';
import { prisma } from '../config/prisma.js';
import type { ParsedItem } from '@persynx/types';
import { normalizeManufacturer, normalizePartNumber } from './partNumberNormalization.js';

type ErpCandidate = Pick<
  ErpProduct,
  'id' | 'normalizedPartNumber' | 'productName' | 'manufacturer'
>;
type HistoricalBatchItem = Pick<BatchItem, 'normalizedPartNumber'> & {
  batch: Pick<Batch, 'id' | 'createdById' | 'status'>;
};

export type MatchClassification = 'EXACT' | 'FUZZY' | 'NONE';

export interface DuplicateClassificationOptions {
  userId: string;
  currentBatchId: string;
}

export interface ClassifiedParsedItem extends ParsedItem {
  normalizedPartNumber: string | null;
  normalizedManufacturer: string | null;
  duplicateFlag: boolean;
  matchClassification: MatchClassification;
  matchScore: number | null;
  matchedErpId: string | null;
}

const FUZZY_MATCH_THRESHOLD = 0.78;
const FUZZY_MATCH_MARGIN = 0.05;
const PART_NUMBER_WEIGHT = 0.5;
const PRODUCT_NAME_WEIGHT = 0.3;
const MANUFACTURER_WEIGHT = 0.2;

const HISTORICAL_BATCH_STATUSES = [
  BatchStatus.PARSED,
  BatchStatus.PROCESSING,
  BatchStatus.COMPLETED,
] as const;

const historicalBatchStatusSet: ReadonlySet<Batch['status']> = new Set(
  HISTORICAL_BATCH_STATUSES,
);

function normalizeMatchText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().replace(/\s+/g, ' ').toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

function levenshteinSimilarity(left: string, right: string): number {
  const leftCharacters = Array.from(left);
  const rightCharacters = Array.from(right);
  const maximumLength = Math.max(leftCharacters.length, rightCharacters.length);

  if (maximumLength === 0) {
    return 1;
  }

  let previousRow = Array.from({ length: rightCharacters.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= leftCharacters.length; leftIndex += 1) {
    const currentRow = [leftIndex];

    for (let rightIndex = 1; rightIndex <= rightCharacters.length; rightIndex += 1) {
      const substitutionCost =
        leftCharacters[leftIndex - 1] === rightCharacters[rightIndex - 1] ? 0 : 1;
      currentRow[rightIndex] = Math.min(
        currentRow[rightIndex - 1] + 1,
        previousRow[rightIndex] + 1,
        previousRow[rightIndex - 1] + substitutionCost,
      );
    }

    previousRow = currentRow;
  }

  return 1 - previousRow[rightCharacters.length] / maximumLength;
}

function calculateFuzzyScore(
  item: ParsedItem,
  normalizedPartNumber: string,
  normalizedManufacturer: string | null,
  candidate: ErpCandidate,
): number | null {
  const candidatePartNumber = normalizePartNumber(candidate.normalizedPartNumber);
  const candidateProductName = normalizeMatchText(candidate.productName);
  const productName = normalizeMatchText(item.product_name);

  if (!candidatePartNumber || !candidateProductName || !productName) {
    return null;
  }

  const weightedScores = [
    {
      score: levenshteinSimilarity(normalizedPartNumber, candidatePartNumber),
      weight: PART_NUMBER_WEIGHT,
    },
    {
      score: levenshteinSimilarity(productName, candidateProductName),
      weight: PRODUCT_NAME_WEIGHT,
    },
  ];

  const candidateManufacturer = normalizeManufacturer(candidate.manufacturer);
  if (normalizedManufacturer && candidateManufacturer) {
    weightedScores.push({
      score: levenshteinSimilarity(normalizedManufacturer, candidateManufacturer),
      weight: MANUFACTURER_WEIGHT,
    });
  }

  const totalWeight = weightedScores.reduce((sum, component) => sum + component.weight, 0);
  return (
    weightedScores.reduce(
      (sum, component) => sum + component.score * component.weight,
      0,
    ) / totalWeight
  );
}

function findConfidentErpMatch(
  candidates: readonly ErpCandidate[],
  normalizedManufacturer: string | null,
): string | null {
  if (candidates.length === 0) {
    return null;
  }

  if (normalizedManufacturer === null) {
    return candidates.length === 1 ? candidates[0].id : null;
  }

  const manufacturerMatches = candidates.filter(
    (candidate) => normalizeManufacturer(candidate.manufacturer) === normalizedManufacturer,
  );
  if (manufacturerMatches.length === 1) {
    return manufacturerMatches[0].id;
  }
  if (manufacturerMatches.length > 1) {
    return null;
  }

  if (
    candidates.length === 1 &&
    normalizeManufacturer(candidates[0].manufacturer) === null
  ) {
    return candidates[0].id;
  }

  return null;
}

function classifyErpMatch(
  item: ParsedItem,
  normalizedPartNumber: string,
  normalizedManufacturer: string | null,
  exactCandidates: readonly ErpCandidate[],
  erpCandidates: readonly ErpCandidate[],
): {
  classification: MatchClassification;
  score: number | null;
  matchedErpId: string | null;
} {
  if (exactCandidates.length > 0) {
    return {
      classification: 'EXACT',
      score: 1,
      matchedErpId: findConfidentErpMatch(exactCandidates, normalizedManufacturer),
    };
  }

  const fuzzyCandidates = erpCandidates
    .map((candidate) => ({
      candidate,
      score: calculateFuzzyScore(
        item,
        normalizedPartNumber,
        normalizedManufacturer,
        candidate,
      ),
    }))
    .filter(
      (match): match is { candidate: ErpCandidate; score: number } =>
        match.score !== null && match.score >= FUZZY_MATCH_THRESHOLD,
    )
    .sort((left, right) => right.score - left.score);

  const bestMatch = fuzzyCandidates[0];
  if (!bestMatch) {
    return {
      classification: 'NONE',
      score: null,
      matchedErpId: null,
    };
  }

  const secondBestMatch = fuzzyCandidates[1];
  const hasClearWinner =
    !secondBestMatch || bestMatch.score - secondBestMatch.score >= FUZZY_MATCH_MARGIN;

  return {
    classification: 'FUZZY',
    score: bestMatch.score,
    matchedErpId: hasClearWinner ? bestMatch.candidate.id : null,
  };
}

export function classifyDuplicates(
  items: readonly ParsedItem[],
  erpCandidates: readonly ErpCandidate[],
  historicalItems: readonly HistoricalBatchItem[],
  options: DuplicateClassificationOptions,
): ClassifiedParsedItem[] {
  const erpCandidatesByPartNumber = new Map<string, ErpCandidate[]>();
  for (const candidate of erpCandidates) {
    const normalizedPartNumber = normalizePartNumber(candidate.normalizedPartNumber);
    if (!normalizedPartNumber) {
      continue;
    }

    const candidates = erpCandidatesByPartNumber.get(normalizedPartNumber) ?? [];
    candidates.push(candidate);
    erpCandidatesByPartNumber.set(normalizedPartNumber, candidates);
  }

  const historicalPartNumbers = new Set(
    historicalItems
      .filter(
        ({ batch }) =>
          batch.id !== options.currentBatchId &&
          batch.createdById === options.userId &&
          historicalBatchStatusSet.has(batch.status),
      )
      .map(({ normalizedPartNumber }) => normalizePartNumber(normalizedPartNumber))
      .filter((partNumber): partNumber is string => partNumber !== null),
  );

  const seenPartNumbers = new Set<string>();

  return items.map((item) => {
    const normalizedPartNumber = normalizePartNumber(item.part_number);
    const normalizedManufacturer = normalizeManufacturer(item.manufacturer);

    if (!normalizedPartNumber) {
      return {
        ...item,
        normalizedPartNumber: null,
        normalizedManufacturer,
        duplicateFlag: false,
        matchClassification: 'NONE',
        matchScore: null,
        matchedErpId: null,
      };
    }

    const duplicateInUpload = seenPartNumbers.has(normalizedPartNumber);
    seenPartNumbers.add(normalizedPartNumber);

    const matchingErpCandidates =
      erpCandidatesByPartNumber.get(normalizedPartNumber) ?? [];
    const historicalMatch = historicalPartNumbers.has(normalizedPartNumber);
    const erpMatch = classifyErpMatch(
      item,
      normalizedPartNumber,
      normalizedManufacturer,
      matchingErpCandidates,
      erpCandidates,
    );

    return {
      ...item,
      normalizedPartNumber,
      normalizedManufacturer,
      duplicateFlag:
        duplicateInUpload ||
        erpMatch.classification !== 'NONE' ||
        historicalMatch,
      matchClassification: erpMatch.classification,
      matchScore: erpMatch.score,
      matchedErpId: erpMatch.matchedErpId,
    };
  });
}

export async function classifyParsedItems(
  items: readonly ParsedItem[],
  options: DuplicateClassificationOptions,
): Promise<ClassifiedParsedItem[]> {
  const normalizedPartNumbers = [
    ...new Set(
      items
        .map((item) => normalizePartNumber(item.part_number))
        .filter((partNumber): partNumber is string => partNumber !== null),
    ),
  ];

  if (normalizedPartNumbers.length === 0) {
    return classifyDuplicates(items, [], [], options);
  }

  const [erpCandidates, historicalItems] = await Promise.all([
    prisma.erpProduct.findMany({
      select: {
        id: true,
        normalizedPartNumber: true,
        productName: true,
        manufacturer: true,
      },
    }),
    prisma.batchItem.findMany({
      where: {
        normalizedPartNumber: {
          in: normalizedPartNumbers,
        },
        batch: {
          is: {
            id: {
              not: options.currentBatchId,
            },
            createdById: options.userId,
            status: {
              in: [...HISTORICAL_BATCH_STATUSES],
            },
          },
        },
      },
      select: {
        normalizedPartNumber: true,
        batch: {
          select: {
            id: true,
            createdById: true,
            status: true,
          },
        },
      },
    }),
  ]);

  return classifyDuplicates(items, erpCandidates, historicalItems, options);
}
