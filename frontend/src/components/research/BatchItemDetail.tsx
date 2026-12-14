'use client';

import type { ProductSpecs } from '@persynx/types';
import { ExternalLink, FileText, Image as ImageIcon, Layers } from 'lucide-react';
import type { SimulatorResearchItem } from '@/mocks/research-simulator';
import { ResearchSummary } from './ResearchSummary';

export interface BatchItemDetailProps {
  item: SimulatorResearchItem;
  activeTab?: 'research' | 'assets' | 'activity';
  onTabChange?: (tab: 'research' | 'assets' | 'activity') => void;
}

function renderSpecValue(value: string | null | undefined) {
  if (!value) {
    return <span className="italic text-slate-400">Not found on page</span>;
  }
  return <span className="text-slate-900">{value}</span>;
}

function SpecsReadOnlySection({ specs }: { specs: ProductSpecs }) {
  const coreFields: Array<{
    label: string;
    value: string | null;
    quote: string | null;
  }> = [
    { label: 'Product Title', value: specs.productTitle, quote: null },
    { label: 'Part Number on Page', value: specs.partNumberOnPage, quote: null },
    {
      label: 'Description',
      value: specs.description,
      quote: specs.evidence.description,
    },
    {
      label: 'Dimensions',
      value: specs.dimensions,
      quote: specs.evidence.dimensions,
    },
    { label: 'Weight', value: specs.weight, quote: specs.evidence.weight },
    { label: 'Material', value: specs.material, quote: specs.evidence.material },
    {
      label: 'Operating Temperature',
      value: specs.operatingTemperature,
      quote: specs.evidence.operatingTemperature,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
          Extracted Specifications (Read-Only)
        </h4>
        <span className="text-xs text-slate-500">
          Model confidence (model&apos;s own estimate):{' '}
          <strong className="text-slate-800">
            {Math.round(specs.modelConfidence * 100)}%
          </strong>
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <tbody className="divide-y divide-slate-100 bg-white">
            {coreFields.map((row) => (
              <tr key={row.label}>
                <th className="w-44 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">
                  {row.label}
                </th>
                <td className="px-3 py-2">
                  <div title={row.quote ?? undefined}>{renderSpecValue(row.value)}</div>
                  {row.quote && (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Evidence: &ldquo;{row.quote}&rdquo;
                    </div>
                  )}
                </td>
              </tr>
            ))}
            <tr>
              <th className="w-44 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">
                Part Number Found
              </th>
              <td className="px-3 py-2 font-medium text-slate-900">
                {specs.partNumberFound ? 'Yes' : 'No'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {(specs.ratings.length > 0 || specs.otherSpecs.length > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <h5 className="mb-2 text-xs font-semibold text-slate-700">
              Ratings ({specs.ratings.length})
            </h5>
            {specs.ratings.length === 0 ? (
              <p className="text-xs italic text-slate-400">None recorded</p>
            ) : (
              <ul className="space-y-1 text-xs text-slate-700">
                {specs.ratings.map((r, idx) => (
                  <li key={`${r.name}-${idx}`}>
                    <span className="font-medium">{r.name}:</span> {r.value}
                    {r.unit ? ` ${r.unit}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <h5 className="mb-2 text-xs font-semibold text-slate-700">
              Other Specs ({specs.otherSpecs.length})
            </h5>
            {specs.otherSpecs.length === 0 ? (
              <p className="text-xs italic text-slate-400">None recorded</p>
            ) : (
              <ul className="space-y-1 text-xs text-slate-700">
                {specs.otherSpecs.map((s, idx) => (
                  <li key={`${s.name}-${idx}`}>
                    <span className="font-medium">{s.name}:</span> {s.value}
                    {s.unit ? ` ${s.unit}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function BatchItemDetail({
  item,
  activeTab,
  onTabChange,
}: BatchItemDetailProps) {
  const imageCount = item.assets.filter((a) => a.kind === 'IMAGE').length;
  const datasheetCount = item.assets.filter((a) => a.kind === 'DATASHEET').length;
  const cadCount = item.assets.filter((a) => a.kind === 'CAD').length;

  const showAll = !activeTab;

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono-code text-base font-bold text-slate-900">
              {item.partNumber}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
              {item.status}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-700">{item.productName}</p>
          <p className="text-xs text-slate-500">
            Manufacturer: {item.manufacturer ?? 'Unspecified'}
          </p>
        </div>

        {onTabChange && (
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            {(['research', 'assets', 'activity'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => onTabChange(tab)}
                className={`rounded-md px-3 py-1 capitalize transition ${
                  activeTab === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        )}
      </div>

      <ResearchSummary
        stage={item.research?.stage ?? item.failureStage}
        sourceUrl={item.research?.sourceUrl ?? null}
        fetchedAt={item.research?.fetchedAt ?? null}
        matchConfidence={item.research?.matchConfidence ?? null}
        llmModel={item.research?.llmModel ?? null}
        searchQuery={item.research?.searchQuery ?? null}
        warnings={item.research?.warnings ?? []}
        assetCounts={{
          images: imageCount,
          datasheets: datasheetCount,
          cad: cadCount,
        }}
        errorCode={item.errorCode}
        errorMessage={item.errorMessage}
      />

      {(showAll || activeTab === 'research') && (
        <div className="space-y-4">
          {item.research?.specs ? (
            <SpecsReadOnlySection specs={item.research.specs} />
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
              No extracted specifications recorded for this item yet.
            </p>
          )}

          {item.research && item.research.candidateUrls.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Candidate URLs ({item.research.candidateUrls.length})
              </h4>
              <ul className="space-y-1.5 text-xs">
                {item.research.candidateUrls.map((candidate) => (
                  <li
                    key={candidate.url}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={candidate.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
                      >
                        <span>{candidate.title || candidate.url}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <span className="font-mono-code text-[11px] font-semibold text-slate-700">
                        score: {candidate.score.toFixed(2)}
                      </span>
                    </div>
                    {candidate.reasons.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Reasons: {candidate.reasons.join(', ')}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {(showAll || activeTab === 'assets') && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Collected Assets ({item.assets.length})
          </h4>
          {item.assets.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
              No assets collected yet.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {item.assets.map((asset) => {
                const Icon =
                  asset.kind === 'IMAGE'
                    ? ImageIcon
                    : asset.kind === 'DATASHEET'
                      ? FileText
                      : Layers;
                return (
                  <li
                    key={asset.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-slate-500" />
                      <span className="font-semibold text-slate-800">
                        {asset.kind}
                      </span>
                      {asset.format && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-code text-[10px] uppercase text-slate-600">
                          {asset.format}
                        </span>
                      )}
                      {asset.isPrimary && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Primary
                        </span>
                      )}
                      <a
                        href={asset.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-700 hover:underline"
                      >
                        <span>Open source</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {asset.status}
                      </span>
                      {asset.errorMessage && (
                        <span className="text-rose-700">{asset.errorMessage}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {(showAll || activeTab === 'activity') && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Activity Log ({item.events.length})
          </h4>
          {item.events.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
              No research events recorded yet.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {item.events.map((ev) => (
                <li
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5"
                >
                  <div>
                    <span className="font-mono-code font-semibold text-slate-700">
                      [{ev.stage}]
                    </span>{' '}
                    <span className="text-slate-800">{ev.message}</span>
                  </div>
                  <span className="font-mono-code text-[11px] text-slate-500">
                    {ev.fromStatus ?? '-'} → {ev.toStatus ?? '-'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
