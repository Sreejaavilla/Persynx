import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BatchItemDetail,
  ResearchProgressBar,
  ResearchSimulatorWorkspace,
  ResearchSummary,
  StartResearchButton,
} from '../src/components/research';
import {
  advanceResearchSimulationStep,
  computeSimulatorCounts,
  computeSimulatorProgress,
  createResearchSimulator,
  startResearchSimulation,
} from '../src/mocks/research-simulator';

describe('Stage 5 Research UI Simulator & Components (Offline)', () => {
  it('progresses local simulator state deterministically without network calls', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    let state = createResearchSimulator();
    expect(state.batchStatus).toBe('READY');
    expect(computeSimulatorCounts(state.items)).toEqual({
      pending: 4,
      researching: 0,
      needsReview: 0,
      failed: 0,
      skipped: 0,
    });

    state = startResearchSimulation(state);
    expect(state.batchStatus).toBe('PROCESSING');
    expect(computeSimulatorCounts(state.items)).toEqual({
      pending: 3,
      researching: 0,
      needsReview: 0,
      failed: 0,
      skipped: 1,
    });
    expect(computeSimulatorProgress(state.items)).toEqual({
      eligible: 3,
      finished: 0,
    });

    while (state.batchStatus === 'PROCESSING') {
      state = advanceResearchSimulationStep(state);
    }

    expect(state.batchStatus).toBe('COMPLETED');
    expect(computeSimulatorCounts(state.items)).toEqual({
      pending: 0,
      researching: 0,
      needsReview: 2,
      failed: 1,
      skipped: 1,
    });
    expect(computeSimulatorProgress(state.items)).toEqual({
      eligible: 3,
      finished: 3,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renders StartResearchButton with counts, disabled states, and missing-config alert', () => {
    const readyHtml = renderToStaticMarkup(
      React.createElement(StartResearchButton, {
        eligibleCount: 21,
        skippedDuplicateCount: 3,
        batchStatus: 'READY',
        onStart: () => {},
      })
    );
    expect(readyHtml).toContain('Start Research');
    expect(readyHtml).toContain('21 items will be researched, 3 exact duplicates skipped.');
    expect(readyHtml).not.toContain('disabled=""');

    const missingConfigHtml = renderToStaticMarkup(
      React.createElement(StartResearchButton, {
        eligibleCount: 21,
        skippedDuplicateCount: 3,
        batchStatus: 'READY',
        configMissingVar: 'SEARCH_API_KEY',
        onStart: () => {},
      })
    );
    expect(missingConfigHtml).toContain('SEARCH_API_KEY');
    expect(missingConfigHtml).toContain('disabled=""');

    const processingHtml = renderToStaticMarkup(
      React.createElement(StartResearchButton, {
        eligibleCount: 5,
        batchStatus: 'PROCESSING',
        onStart: () => {},
      })
    );
    expect(processingHtml).toContain('disabled=""');
  });

  it('renders ResearchProgressBar percentages and status counts', () => {
    const html = renderToStaticMarkup(
      React.createElement(ResearchProgressBar, {
        eligible: 4,
        finished: 2,
        counts: {
          pending: 1,
          researching: 1,
          needsReview: 1,
          failed: 1,
          skipped: 2,
        },
        batchStatus: 'PROCESSING',
      })
    );

    expect(html).toContain('2 / 4');
    expect(html).toContain('50%');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('Ready for review: 1');
    expect(html).toContain('Researching: 1');
    expect(html).toContain('Pending: 1');
    expect(html).toContain('Failed: 1');
    expect(html).toContain('Skipped duplicates: 2');
  });

  it('renders ResearchSummary confidence badges, rel=noopener noreferrer links, warnings, and errors', () => {
    const highConfHtml = renderToStaticMarkup(
      React.createElement(ResearchSummary, {
        stage: null,
        sourceUrl: 'https://www.skf.com/example-simulator/6205-2RSH',
        fetchedAt: '2026-12-13T00:15:00.000Z',
        matchConfidence: 0.92,
        llmModel: 'simulator-local',
        warnings: ['LOW_MATCH_CONFIDENCE'],
        assetCounts: { images: 1, datasheets: 1, cad: 0 },
      })
    );
    expect(highConfHtml).toContain('92% match confidence');
    expect(highConfHtml).toContain('rel="noopener noreferrer"');
    expect(highConfHtml).toContain('LOW_MATCH_CONFIDENCE');
    expect(highConfHtml).toContain('Images: 1');

    const failedHtml = renderToStaticMarkup(
      React.createElement(ResearchSummary, {
        stage: 'SEARCH',
        sourceUrl: null,
        fetchedAt: null,
        matchConfidence: 0.41,
        errorCode: 'NO_CONFIDENT_MATCH',
        errorMessage: 'Best candidate below threshold.',
      })
    );
    expect(failedHtml).toContain('41% weak match');
    expect(failedHtml).toContain('NO_CONFIDENT_MATCH');
    expect(failedHtml).toContain('Best candidate below threshold.');
  });

  it('renders BatchItemDetail specs with Not found on page for nulls, evidence quotes, assets, and activity', () => {
    let state = startResearchSimulation(createResearchSimulator());
    while (state.batchStatus === 'PROCESSING') {
      state = advanceResearchSimulationStep(state);
    }

    const skfItem = state.items[0];
    const html = renderToStaticMarkup(
      React.createElement(BatchItemDetail, {
        item: skfItem,
      })
    );

    expect(html).toContain('6205-2RSH');
    expect(html).toContain('25 x 52 x 15 mm');
    expect(html).toContain('Not found on page');
    expect(html).toContain('model&#x27;s own estimate');
    expect(html).toContain('Evidence:');
    expect(html).toContain('DOWNLOADED');
    expect(html).toContain('Activity Log');

    const workspaceHtml = renderToStaticMarkup(
      React.createElement(ResearchSimulatorWorkspace, {
        initialState: state,
      })
    );
    expect(workspaceHtml).toContain('Simulated Items (4)');
    expect(workspaceHtml).toContain('Reset Simulator');
  });
});
