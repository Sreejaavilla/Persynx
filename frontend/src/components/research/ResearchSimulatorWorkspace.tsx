'use client';

import { useState } from 'react';
import { RotateCcw, StepForward } from 'lucide-react';
import {
  advanceResearchSimulationStep,
  computeSimulatorCounts,
  computeSimulatorProgress,
  createResearchSimulator,
  startResearchSimulation,
  type ResearchSimulatorState,
} from '@/mocks/research-simulator';
import { BatchItemDetail } from './BatchItemDetail';
import { ResearchProgressBar } from './ResearchProgressBar';
import { StartResearchButton } from './StartResearchButton';

/**
 * Isolated interactive simulator workspace using local mock data and React state.
 * Performs zero network calls and awaits finalized Person A API contracts.
 */
export function ResearchSimulatorWorkspace({
  initialState,
}: {
  initialState?: ResearchSimulatorState;
}) {
  const [simState, setSimState] = useState<ResearchSimulatorState>(
    () => initialState ?? createResearchSimulator()
  );
  const [activeTab, setActiveTab] = useState<'research' | 'assets' | 'activity'>(
    'research'
  );

  const counts = computeSimulatorCounts(simState.items);
  const progress = computeSimulatorProgress(simState.items);
  const eligibleRemaining = simState.items.filter(
    (item) => !item.isExactDuplicate && item.status === 'PENDING'
  ).length;
  const skippedDuplicateCount = simState.items.filter(
    (item) => item.isExactDuplicate || item.status === 'SKIPPED'
  ).length;

  const selectedItem =
    simState.items.find((i) => i.id === simState.selectedItemId) ??
    simState.items[0] ??
    null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <StartResearchButton
          eligibleCount={eligibleRemaining}
          skippedDuplicateCount={skippedDuplicateCount}
          batchStatus={simState.batchStatus}
          onStart={() => setSimState((prev) => startResearchSimulation(prev))}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={simState.batchStatus === 'COMPLETED'}
            onClick={() =>
              setSimState((prev) => advanceResearchSimulationStep(prev))
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <StepForward className="h-3.5 w-3.5" />
            <span>Advance Step</span>
          </button>

          <button
            type="button"
            onClick={() => setSimState(createResearchSimulator())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Simulator</span>
          </button>
        </div>
      </div>

      <ResearchProgressBar
        eligible={progress.eligible}
        finished={progress.finished}
        counts={counts}
        batchStatus={simState.batchStatus}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Simulated Items ({simState.items.length})
          </h3>
          <ul className="space-y-1.5">
            {simState.items.map((item) => {
              const isSelected = selectedItem?.id === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setSimState((prev) => ({ ...prev, selectedItemId: item.id }))
                    }
                    className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-code font-semibold text-slate-900">
                        {item.partNumber}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                        {item.status}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-slate-600">
                      {item.productName}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="lg:col-span-2">
          {selectedItem && (
            <BatchItemDetail
              item={selectedItem}
              activeTab={activeTab}
              onTabChange={setActiveTab}
            />
          )}
        </div>
      </div>
    </div>
  );
}
