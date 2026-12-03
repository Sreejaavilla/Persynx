import {
  BatchIntegrationSummary,
  DuplicateResult,
  ItemStatus,
  ParsedItem,
  PreviewItemRow,
} from '@persynix/shared';
import { config } from '../config';

export interface PersonALoginResult {
  connected: boolean;
  status: number;
  data?: unknown;
  error?: string;
  message?: string;
}

export interface PersonABatchItemResult {
  part_number: string;
  status?: ItemStatus;
  duplicate_result?: DuplicateResult | null;
  source_url?: string | null;
  fetched_at?: string | null;
}

export interface PersonABatchSyncResult {
  summary: BatchIntegrationSummary;
  itemUpdates?: PersonABatchItemResult[];
}

export class PersonAAdapter {
  private get baseUrl(): string | null {
    const raw = process.env.PERSON_A_API_URL?.trim();
    if (raw) return raw.replace(/\/+$/, '');
    return config.personAApiUrl;
  }

  public isConfigured(): boolean {
    return Boolean(this.baseUrl);
  }

  public async getHealthStatus(): Promise<{
    configured: boolean;
    reachable: boolean;
    base_url: string | null;
    message: string;
  }> {
    const url = this.baseUrl;
    if (!url) {
      return {
        configured: false,
        reachable: false,
        base_url: null,
        message: 'PERSON_A_API_URL is not configured; running in standalone parser mode.',
      };
    }

    try {
      const res = await fetch(`${url}/health`, {
        signal: AbortSignal.timeout(config.personATimeoutMs),
      });
      return {
        configured: true,
        reachable: res.ok,
        base_url: url,
        message: res.ok
          ? 'Connected to Person A backend.'
          : `Person A backend responded with HTTP ${res.status}.`,
      };
    } catch (err) {
      return {
        configured: true,
        reachable: false,
        base_url: url,
        message: `Person A backend unreachable: ${err instanceof Error ? err.message : 'network error'}`,
      };
    }
  }

  public async login(credentials: Record<string, unknown>): Promise<PersonALoginResult> {
    const url = this.baseUrl;
    if (!url) {
      return {
        connected: false,
        status: 503,
        error: 'PERSON_A_NOT_CONFIGURED',
        message:
          'Person A authentication backend (PERSON_A_API_URL) is not configured. Connect Person A service or use Standalone Parser Mode.',
      };
    }

    try {
      const res = await fetch(`${url}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
        signal: AbortSignal.timeout(config.personATimeoutMs),
      });
      const data = await res.json().catch(() => ({}));
      return {
        connected: true,
        status: res.status,
        data,
      };
    } catch (err) {
      return {
        connected: false,
        status: 502,
        error: 'PERSON_A_UNREACHABLE',
        message: `Could not reach Person A /auth/login: ${err instanceof Error ? err.message : 'unknown error'}`,
      };
    }
  }

  public async createBatchAndCheckDuplicates(params: {
    filename: string;
    fileType: 'excel' | 'pdf';
    items: ParsedItem[];
    authorizationHeader?: string;
  }): Promise<PersonABatchSyncResult> {
    const url = this.baseUrl;
    if (!url) {
      return {
        summary: {
          status: 'NOT_CONFIGURED',
          batch_id: null,
          duplicate_check_status: 'PENDING_INTEGRATION',
          message:
            'Person A backend (PERSON_A_API_URL) is not configured. Items are validated locally with status PENDING and unchecked duplicate status (null).',
        },
      };
    }

    if (params.items.length === 0) {
      return {
        summary: {
          status: 'NOT_CONFIGURED',
          batch_id: null,
          duplicate_check_status: 'PENDING_INTEGRATION',
          message: 'No valid items to forward to Person A batch API.',
        },
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.authorizationHeader) {
      headers.Authorization = params.authorizationHeader;
    }

    try {
      const batchRes = await fetch(`${url}/batches`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          filename: params.filename,
          file_type: params.fileType,
          items: params.items.map((item) => ({
            ...item,
            status: 'PENDING',
            source_url: item.source_url ?? null,
            fetched_at: item.fetched_at ?? null,
          })),
        }),
        signal: AbortSignal.timeout(config.personATimeoutMs),
      });

      if (!batchRes.ok) {
        const errBody = await batchRes.text().catch(() => '');
        return {
          summary: {
            status: 'ERROR',
            batch_id: null,
            duplicate_check_status: 'FAILED',
            message: `Person A /batches returned HTTP ${batchRes.status}${errBody ? `: ${errBody}` : ''}`,
          },
        };
      }

      const batchData = (await batchRes.json()) as {
        batch_id?: string;
        id?: string;
        items?: PersonABatchItemResult[];
      };

      const batchId = batchData.batch_id ?? batchData.id ?? null;
      let itemUpdates = Array.isArray(batchData.items) ? batchData.items : undefined;

      // If batch creation didn't inline duplicate checks, attempt duplicate check endpoint
      if (batchId && !itemUpdates) {
        try {
          const dupRes = await fetch(`${url}/batches/${encodeURIComponent(batchId)}/duplicate-check`, {
            method: 'POST',
            headers,
            signal: AbortSignal.timeout(config.personATimeoutMs),
          });
          if (dupRes.ok) {
            const dupData = (await dupRes.json()) as { items?: PersonABatchItemResult[] };
            if (Array.isArray(dupData.items)) {
              itemUpdates = dupData.items;
            }
          }
        } catch {
          // Leave duplicate_check_status as pending if duplicate endpoint is unavailable
        }
      }

      return {
        summary: {
          status: 'SYNCED',
          batch_id: batchId,
          duplicate_check_status: itemUpdates ? 'COMPLETED' : 'PENDING_INTEGRATION',
          message: itemUpdates
            ? `Synced batch ${batchId ?? ''} and completed duplicate check via Person A backend.`
            : `Created batch ${batchId ?? ''} on Person A backend; duplicate check results pending.`,
        },
        itemUpdates,
      };
    } catch (err) {
      return {
        summary: {
          status: 'UNAVAILABLE',
          batch_id: null,
          duplicate_check_status: 'FAILED',
          message: `Person A backend unreachable: ${err instanceof Error ? err.message : 'network error'}`,
        },
      };
    }
  }
}

export function applyIntegrationUpdatesToPreview(
  previewRows: PreviewItemRow[],
  updates?: PersonABatchItemResult[]
): PreviewItemRow[] {
  if (!updates || updates.length === 0) {
    return previewRows;
  }

  const byPart = new Map<string, PersonABatchItemResult>();
  for (const upd of updates) {
    if (upd.part_number) {
      byPart.set(upd.part_number.trim().toUpperCase(), upd);
    }
  }

  return previewRows.map((row) => {
    const match = byPart.get(row.part_number.trim().toUpperCase());
    if (!match) return row;
    return {
      ...row,
      status: match.status ?? row.status,
      duplicate_result:
        match.duplicate_result !== undefined ? match.duplicate_result : row.duplicate_result,
      source_url: match.source_url !== undefined ? match.source_url : row.source_url,
      fetched_at: match.fetched_at !== undefined ? match.fetched_at : row.fetched_at,
    };
  });
}

export const personAAdapter = new PersonAAdapter();
