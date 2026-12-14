import type { ProductSpecs } from '@persynx/types';

/**
 * Isolated local simulator state/view-model types for Week 2 UI previewing.
 * These are simulator-only structures and are NOT Person A's finalized backend API contracts.
 */
export type SimulatorBatchStatus = 'READY' | 'PROCESSING' | 'COMPLETED';

export type SimulatorItemStatus =
  | 'PENDING'
  | 'RESEARCHING'
  | 'NEEDS_REVIEW'
  | 'FAILED'
  | 'SKIPPED';

export type SimulatorStage = 'SUPERVISOR' | 'SEARCH' | 'SCRAPE' | 'EXTRACT' | 'ASSETS';

export interface SimulatorCandidateUrl {
  url: string;
  title: string;
  score: number;
  reasons: string[];
}

export interface SimulatorAsset {
  id: string;
  kind: 'IMAGE' | 'DATASHEET' | 'CAD';
  format: string | null;
  url: string;
  sourcePageUrl: string;
  isPrimary: boolean;
  status: 'DOWNLOADED' | 'LINK_ONLY' | 'FAILED';
  sizeBytes: number | null;
  errorMessage: string | null;
}

export interface SimulatorEvent {
  id: number;
  batchItemId: string;
  partNumber: string;
  stage: SimulatorStage;
  level: 'INFO' | 'WARN' | 'ERROR';
  fromStatus: SimulatorItemStatus | null;
  toStatus: SimulatorItemStatus | null;
  message: string;
  createdAt: string;
}

export interface SimulatorResearchDetail {
  stage: SimulatorStage | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  matchConfidence: number | null;
  searchQuery: string | null;
  candidateUrls: SimulatorCandidateUrl[];
  specs: ProductSpecs | null;
  llmModel: string | null;
  warnings: string[];
  attempts: number;
}

export interface SimulatorResearchItem {
  id: string;
  partNumber: string;
  productName: string;
  manufacturer: string | null;
  isExactDuplicate: boolean;
  status: SimulatorItemStatus;
  failureStage: SimulatorStage | null;
  errorCode: string | null;
  errorMessage: string | null;
  research: SimulatorResearchDetail | null;
  assets: SimulatorAsset[];
  events: SimulatorEvent[];
}

export interface SimulatorStatusCounts {
  pending: number;
  researching: number;
  needsReview: number;
  failed: number;
  skipped: number;
}

export interface ResearchSimulatorState {
  batchId: string;
  filename: string;
  batchStatus: SimulatorBatchStatus;
  stepIndex: number;
  nextEventId: number;
  selectedItemId: string | null;
  items: SimulatorResearchItem[];
  events: SimulatorEvent[];
}

const SIMULATOR_TIMESTAMP = '2026-12-13T00:15:00.000Z';

function createOutcomeFixtures(): Record<
  string,
  Pick<
    SimulatorResearchItem,
    'status' | 'failureStage' | 'errorCode' | 'errorMessage' | 'research' | 'assets'
  >
> {
  return {
    'sim-1': {
      status: 'NEEDS_REVIEW',
      failureStage: null,
      errorCode: null,
      errorMessage: null,
      research: {
        stage: null,
        sourceUrl: 'https://www.skf.com/example-simulator/6205-2RSH',
        fetchedAt: SIMULATOR_TIMESTAMP,
        matchConfidence: 0.92,
        searchQuery: '"6205-2RSH" SKF site:skf.com',
        candidateUrls: [
          {
            url: 'https://www.skf.com/example-simulator/6205-2RSH',
            title: '6205-2RSH Deep Groove Ball Bearing | SKF (Simulator)',
            score: 0.92,
            reasons: ['part number in URL', 'part number on page', 'primary domain'],
          },
        ],
        specs: {
          productTitle: '6205-2RSH Deep Groove Ball Bearing (Simulator Fixture)',
          description: 'Single row deep groove ball bearing with contact seals on both sides.',
          partNumberOnPage: '6205-2RSH',
          partNumberFound: true,
          dimensions: '25 x 52 x 15 mm',
          weight: '0.13 kg',
          material: 'Bearing steel',
          operatingTemperature: null,
          ratings: [{ name: 'Basic dynamic load rating', value: '14.8', unit: 'kN' }],
          otherSpecs: [{ name: 'Sealing', value: 'Contact, NBR, both sides', unit: null }],
          evidence: {
            description: 'Single row deep groove ball bearing with contact seals on both sides.',
            dimensions: '25 x 52 x 15 mm',
            weight: '0.13 kg',
            material: 'Bearing steel',
            operatingTemperature: null,
          },
          modelConfidence: 0.91,
        },
        llmModel: 'simulator-local',
        warnings: [],
        attempts: 1,
      },
      assets: [
        {
          id: 'sim-asset-1',
          kind: 'IMAGE',
          format: 'png',
          url: 'https://www.skf.com/example-simulator/6205-2RSH.png',
          sourcePageUrl: 'https://www.skf.com/example-simulator/6205-2RSH',
          isPrimary: true,
          status: 'DOWNLOADED',
          sizeBytes: 42810,
          errorMessage: null,
        },
        {
          id: 'sim-asset-2',
          kind: 'DATASHEET',
          format: 'pdf',
          url: 'https://www.skf.com/example-simulator/6205-2RSH-datasheet.pdf',
          sourcePageUrl: 'https://www.skf.com/example-simulator/6205-2RSH',
          isPrimary: false,
          status: 'LINK_ONLY',
          sizeBytes: null,
          errorMessage: null,
        },
      ],
    },
    'sim-2': {
      status: 'NEEDS_REVIEW',
      failureStage: null,
      errorCode: null,
      errorMessage: null,
      research: {
        stage: null,
        sourceUrl: 'https://www.festo.com/example-simulator/DSBC-50-100-PPVA-N3',
        fetchedAt: SIMULATOR_TIMESTAMP,
        matchConfidence: 0.62,
        searchQuery: '"DSBC-50-100-PPVA-N3" Festo site:festo.com',
        candidateUrls: [
          {
            url: 'https://www.festo.com/example-simulator/DSBC-50-100-PPVA-N3',
            title: 'ISO cylinder DSBC-50-100-PPVA-N3 | Festo (Simulator)',
            score: 0.62,
            reasons: ['part number in title'],
          },
        ],
        specs: {
          productTitle: 'ISO cylinder DSBC-50-100-PPVA-N3 (Simulator Fixture)',
          description: 'Double-acting pneumatic ISO cylinder with adjustable cushioning.',
          partNumberOnPage: 'DSBC-50-100-PPVA-N3',
          partNumberFound: true,
          dimensions: '50 mm Bore x 100 mm Stroke',
          weight: null,
          material: null,
          operatingTemperature: '-20 to +80 °C',
          ratings: [{ name: 'Operating pressure', value: '0.6 to 12', unit: 'bar' }],
          otherSpecs: [],
          evidence: {
            description: 'Double-acting pneumatic ISO cylinder with adjustable cushioning.',
            dimensions: '50 mm Bore x 100 mm Stroke',
            weight: null,
            material: null,
            operatingTemperature: '-20 to +80 °C',
          },
          modelConfidence: 0.74,
        },
        llmModel: 'simulator-local',
        warnings: ['LOW_MATCH_CONFIDENCE', 'NO_DATASHEET_FOUND'],
        attempts: 1,
      },
      assets: [
        {
          id: 'sim-asset-3',
          kind: 'CAD',
          format: 'step',
          url: 'https://www.festo.com/example-simulator/DSBC-50-100-PPVA-N3.step',
          sourcePageUrl: 'https://www.festo.com/example-simulator/DSBC-50-100-PPVA-N3',
          isPrimary: false,
          status: 'LINK_ONLY',
          sizeBytes: null,
          errorMessage: null,
        },
      ],
    },
    'sim-4': {
      status: 'FAILED',
      failureStage: 'SEARCH',
      errorCode: 'NO_CONFIDENT_MATCH',
      errorMessage: 'Best candidate URL score (0.41) fell below confidence threshold (0.50).',
      research: {
        stage: 'SEARCH',
        sourceUrl: null,
        fetchedAt: null,
        matchConfidence: 0.41,
        searchQuery: '"VUVG-L14-T32U-AT-G18-1P3" Festo site:festo.com',
        candidateUrls: [
          {
            url: 'https://www.festo.com/example-simulator/valves-overview',
            title: 'VUVG Valve Series Overview | Festo (Simulator)',
            score: 0.41,
            reasons: ['category page penalty'],
          },
        ],
        specs: null,
        llmModel: null,
        warnings: [],
        attempts: 1,
      },
      assets: [
        {
          id: 'sim-asset-4',
          kind: 'DATASHEET',
          format: 'pdf',
          url: 'https://www.festo.com/example-simulator/missing.pdf',
          sourcePageUrl: 'https://www.festo.com/example-simulator/valves-overview',
          isPrimary: false,
          status: 'FAILED',
          sizeBytes: null,
          errorMessage: 'Simulated HTTP 404 while downloading datasheet.',
        },
      ],
    },
  };
}

export function createDefaultSimulatorItems(): SimulatorResearchItem[] {
  return [
    {
      id: 'sim-1',
      partNumber: '6205-2RSH',
      productName: 'Deep Groove Ball Bearing with Contact Seals',
      manufacturer: 'SKF',
      isExactDuplicate: false,
      status: 'PENDING',
      failureStage: null,
      errorCode: null,
      errorMessage: null,
      research: null,
      assets: [],
      events: [],
    },
    {
      id: 'sim-2',
      partNumber: 'DSBC-50-100-PPVA-N3',
      productName: 'ISO cylinder DSBC-50-100-PPVA-N3',
      manufacturer: 'Festo',
      isExactDuplicate: false,
      status: 'PENDING',
      failureStage: null,
      errorCode: null,
      errorMessage: null,
      research: null,
      assets: [],
      events: [],
    },
    {
      id: 'sim-3',
      partNumber: '6004-2Z',
      productName: 'Deep Groove Ball Bearing with Metal Shields',
      manufacturer: 'SKF',
      isExactDuplicate: true,
      status: 'PENDING',
      failureStage: null,
      errorCode: null,
      errorMessage: null,
      research: null,
      assets: [],
      events: [],
    },
    {
      id: 'sim-4',
      partNumber: 'VUVG-L14-T32U-AT-G18-1P3',
      productName: 'Air solenoid valve VUVG-L14-T32U-AT-G18-1P3',
      manufacturer: 'Festo',
      isExactDuplicate: false,
      status: 'PENDING',
      failureStage: null,
      errorCode: null,
      errorMessage: null,
      research: null,
      assets: [],
      events: [],
    },
  ];
}

export function createResearchSimulator(
  items: SimulatorResearchItem[] = createDefaultSimulatorItems(),
  batchId = 'sim-batch-local-1',
  filename = 'local-simulator-preview.xlsx'
): ResearchSimulatorState {
  const clonedItems = items.map((item) => ({
    ...item,
    assets: [...item.assets],
    events: [...item.events],
  }));

  return {
    batchId,
    filename,
    batchStatus: 'READY',
    stepIndex: 0,
    nextEventId: 1,
    selectedItemId: clonedItems[0]?.id ?? null,
    items: clonedItems,
    events: [],
  };
}

export function computeSimulatorCounts(
  items: readonly SimulatorResearchItem[]
): SimulatorStatusCounts {
  const counts: SimulatorStatusCounts = {
    pending: 0,
    researching: 0,
    needsReview: 0,
    failed: 0,
    skipped: 0,
  };

  for (const item of items) {
    if (item.status === 'PENDING') counts.pending += 1;
    else if (item.status === 'RESEARCHING') counts.researching += 1;
    else if (item.status === 'NEEDS_REVIEW') counts.needsReview += 1;
    else if (item.status === 'FAILED') counts.failed += 1;
    else if (item.status === 'SKIPPED') counts.skipped += 1;
  }
  return counts;
}

export function computeSimulatorProgress(items: readonly SimulatorResearchItem[]): {
  eligible: number;
  finished: number;
} {
  let eligible = 0;
  let finished = 0;

  for (const item of items) {
    if (item.status === 'SKIPPED' || item.isExactDuplicate) {
      continue;
    }
    eligible += 1;
    if (item.status === 'NEEDS_REVIEW' || item.status === 'FAILED') {
      finished += 1;
    }
  }

  return { eligible, finished };
}

export function startResearchSimulation(
  state: ResearchSimulatorState
): ResearchSimulatorState {
  if (state.batchStatus !== 'READY') {
    return state;
  }

  let nextEventId = state.nextEventId;
  const newEvents: SimulatorEvent[] = [];

  const nextItems = state.items.map((item) => {
    if (!item.isExactDuplicate) {
      return item;
    }
    const skipEvent: SimulatorEvent = {
      id: nextEventId++,
      batchItemId: item.id,
      partNumber: item.partNumber,
      stage: 'SUPERVISOR',
      level: 'INFO',
      fromStatus: 'PENDING',
      toStatus: 'SKIPPED',
      message: `Skipped exact ERP duplicate for ${item.partNumber} (local simulator).`,
      createdAt: SIMULATOR_TIMESTAMP,
    };
    newEvents.push(skipEvent);
    return {
      ...item,
      status: 'SKIPPED' as const,
      events: [...item.events, skipEvent],
    };
  });

  const hasEligible = nextItems.some((item) => item.status === 'PENDING');

  return {
    ...state,
    batchStatus: hasEligible ? 'PROCESSING' : 'COMPLETED',
    nextEventId,
    items: nextItems,
    events: [...state.events, ...newEvents],
  };
}

export function advanceResearchSimulationStep(
  state: ResearchSimulatorState
): ResearchSimulatorState {
  if (state.batchStatus === 'READY') {
    return startResearchSimulation(state);
  }
  if (state.batchStatus !== 'PROCESSING') {
    return state;
  }

  const outcomes = createOutcomeFixtures();
  let nextEventId = state.nextEventId;
  const stepEvents: SimulatorEvent[] = [];
  let acted = false;

  const nextItems = state.items.map((item) => {
    if (acted) {
      return item;
    }

    if (item.status === 'RESEARCHING') {
      acted = true;
      const outcome = outcomes[item.id];
      const nextStatus: SimulatorItemStatus = outcome?.status ?? 'NEEDS_REVIEW';
      const doneEvent: SimulatorEvent = {
        id: nextEventId++,
        batchItemId: item.id,
        partNumber: item.partNumber,
        stage: nextStatus === 'FAILED' ? (outcome?.failureStage ?? 'SEARCH') : 'ASSETS',
        level: nextStatus === 'FAILED' ? 'ERROR' : outcome?.research?.warnings.length ? 'WARN' : 'INFO',
        fromStatus: 'RESEARCHING',
        toStatus: nextStatus,
        message:
          nextStatus === 'FAILED'
            ? outcome?.errorMessage ?? `Failed researching ${item.partNumber}.`
            : `Completed simulated research for ${item.partNumber}.`,
        createdAt: SIMULATOR_TIMESTAMP,
      };
      stepEvents.push(doneEvent);

      return {
        ...item,
        status: nextStatus,
        failureStage: outcome?.failureStage ?? null,
        errorCode: outcome?.errorCode ?? null,
        errorMessage: outcome?.errorMessage ?? null,
        research: outcome?.research ?? item.research,
        assets: outcome?.assets ?? item.assets,
        events: [...item.events, doneEvent],
      };
    }

    if (item.status === 'PENDING') {
      acted = true;
      const claimEvent: SimulatorEvent = {
        id: nextEventId++,
        batchItemId: item.id,
        partNumber: item.partNumber,
        stage: 'SEARCH',
        level: 'INFO',
        fromStatus: 'PENDING',
        toStatus: 'RESEARCHING',
        message: `Searching manufacturer catalog for ${item.partNumber} (local simulator).`,
        createdAt: SIMULATOR_TIMESTAMP,
      };
      stepEvents.push(claimEvent);

      return {
        ...item,
        status: 'RESEARCHING' as const,
        research: {
          stage: 'SEARCH' as const,
          sourceUrl: null,
          fetchedAt: null,
          matchConfidence: null,
          searchQuery: `"${item.partNumber}" ${item.manufacturer ?? ''}`.trim(),
          candidateUrls: [],
          specs: null,
          llmModel: null,
          warnings: [],
          attempts: 1,
        },
        events: [...item.events, claimEvent],
      };
    }

    return item;
  });

  const stillWorking = nextItems.some(
    (item) => item.status === 'PENDING' || item.status === 'RESEARCHING'
  );

  return {
    ...state,
    batchStatus: stillWorking ? 'PROCESSING' : 'COMPLETED',
    stepIndex: state.stepIndex + 1,
    nextEventId,
    items: nextItems,
    events: [...state.events, ...stepEvents],
  };
}
