import {
  AUTH_API_BASE_URL,
  ApiRequestError,
  clearUploadedFile,
  createBatch,
  formatUploadErrorMessage,
  getBatchById,
  remapUploadedFile,
  uploadDocumentWithProgress,
} from './api';
import type {
  BatchRecord,
  ManualColumnMapping,
  MappingSuggestions,
  UploadResponse,
} from './types';

export const MAX_BATCH_ITEMS = 250;

export interface UploadWorkflowState {
  selectedFile: File | null;
  isUploading: boolean;
  isRemapping: boolean;
  isClearing: boolean;
  isSyncingBatch: boolean;
  progress: number;
  uploadResult: UploadResponse | null;
  batchId: string | null;
  batchData: BatchRecord | null;
  batchError: string | null;
  pendingRemapFileId: string | null;
  availableColumns: string[];
  mappingSuggestions: MappingSuggestions | Record<string, unknown>;
  detectedHeaderRow: number | null;
  missingFields: string[];
  manualMapping: ManualColumnMapping;
  showMappingPanel: boolean;
  uploadError: string | null;
  mappingError: string | null;
  deleteError: string | null;
}

export interface UploadWorkflowDeps {
  getAccessToken: () => string | null;
  uploadDocumentWithProgress: typeof uploadDocumentWithProgress;
  remapUploadedFile: typeof remapUploadedFile;
  clearUploadedFile: typeof clearUploadedFile;
  createBatch: typeof createBatch;
  getBatchById: typeof getBatchById;
  generateIdempotencyKey: () => string | undefined;
}

export function extractInitialMapping(
  suggestions?: MappingSuggestions | Record<string, unknown>
): ManualColumnMapping {
  if (!suggestions) return {};
  const s = suggestions as Partial<MappingSuggestions>;
  return {
    part_number: s.part_number?.suggested_column ?? undefined,
    product_name: s.product_name?.suggested_column ?? undefined,
    manufacturer: s.manufacturer?.suggested_column ?? undefined,
    size: s.size?.suggested_column ?? undefined,
  };
}

function defaultGenerateIdempotencyKey(): string | undefined {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return undefined;
}

export function createInitialUploadWorkflowState(): UploadWorkflowState {
  return {
    selectedFile: null,
    isUploading: false,
    isRemapping: false,
    isClearing: false,
    isSyncingBatch: false,
    progress: 0,
    uploadResult: null,
    batchId: null,
    batchData: null,
    batchError: null,
    pendingRemapFileId: null,
    availableColumns: [],
    mappingSuggestions: {},
    detectedHeaderRow: null,
    missingFields: [],
    manualMapping: {},
    showMappingPanel: false,
    uploadError: null,
    mappingError: null,
    deleteError: null,
  };
}

export function createUploadWorkflowController(
  onStateChange: (nextState: UploadWorkflowState) => void,
  customDeps: Pick<UploadWorkflowDeps, 'getAccessToken'> &
    Partial<Omit<UploadWorkflowDeps, 'getAccessToken'>>
) {
  const deps: UploadWorkflowDeps = {
    uploadDocumentWithProgress,
    remapUploadedFile,
    clearUploadedFile,
    createBatch,
    getBatchById,
    generateIdempotencyKey: defaultGenerateIdempotencyKey,
    ...customDeps,
  };

  let state: UploadWorkflowState = createInitialUploadWorkflowState();
  // Synchronous single-flight lock to block rapid double-clicks before React re-renders
  let batchConfirmLock = false;
  let pendingIdempotencyKey: string | undefined;

  const setState = (patch: Partial<UploadWorkflowState>) => {
    state = { ...state, ...patch };
    onStateChange(state);
  };

  const resetLocalWorkspaceState = () => {
    batchConfirmLock = false;
    pendingIdempotencyKey = undefined;
    state = createInitialUploadWorkflowState();
    onStateChange(state);
  };

  const setManualMapping = (nextMapping: ManualColumnMapping) => {
    setState({ manualMapping: nextMapping });
  };

  const setShowMappingPanel = (show: boolean) => {
    if (state.batchData && show) return;
    setState({ showMappingPanel: show });
  };

  const requireAccessToken = (
    errorTarget: 'uploadError' | 'mappingError' | 'batchError' | 'deleteError'
  ): string | null => {
    const token = deps.getAccessToken();
    if (!token) {
      setState({
        [errorTarget]: 'Your session is not active. Please sign in to continue.',
      });
      return null;
    }
    return token;
  };

  const runUpload = async (file: File, mappingOverride?: ManualColumnMapping) => {
    const accessToken = requireAccessToken('uploadError');
    if (!accessToken) return;

    batchConfirmLock = false;
    pendingIdempotencyKey = undefined;
    setState({
      selectedFile: file,
      isUploading: true,
      progress: 0,
      uploadError: null,
      mappingError: null,
      deleteError: null,
      batchError: null,
      batchId: null,
      batchData: null,
      uploadResult: null,
      showMappingPanel: false,
      missingFields: [],
    });

    try {
      const response = await deps.uploadDocumentWithProgress({
        file,
        accessToken,
        columnMapping: mappingOverride,
        onProgress: (pct) => setState({ progress: pct }),
      });

      // Only parse & preview here; NEVER create a batch until the user explicitly confirms.
      setState({
        uploadResult: response,
        pendingRemapFileId: response.file_id ?? null,
        availableColumns: response.available_columns ?? [],
        mappingSuggestions: response.mapping_suggestions ?? {},
        detectedHeaderRow: response.detected_header_row ?? null,
        manualMapping: extractInitialMapping(response.mapping_suggestions),
        showMappingPanel: false,
      });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          return;
        }
        if (err.status === 422 && err.payload?.available_columns && err.payload.file_id) {
          setState({
            pendingRemapFileId: err.payload.file_id,
            availableColumns: err.payload.available_columns,
            mappingSuggestions: err.payload.mapping_suggestions ?? {},
            detectedHeaderRow: err.payload.detected_header_row ?? null,
            missingFields: err.payload.missing_fields ?? ['part_number', 'product_name'],
            manualMapping: extractInitialMapping(err.payload.mapping_suggestions),
            showMappingPanel: true,
            mappingError: formatUploadErrorMessage(err),
          });
        } else {
          setState({
            pendingRemapFileId: null,
            availableColumns: [],
            mappingSuggestions: {},
            detectedHeaderRow: null,
            showMappingPanel: false,
            uploadError: formatUploadErrorMessage(err),
          });
        }
      } else {
        setState({
          uploadError: 'An unexpected error occurred while uploading the file.',
        });
      }
    } finally {
      setState({ isUploading: false });
    }
  };

  const applyMapping = async () => {
    if (state.batchData) {
      return;
    }

    const accessToken = requireAccessToken('mappingError');
    if (!accessToken) return;

    const fileId = state.uploadResult?.file_id ?? state.pendingRemapFileId;
    if (!fileId) {
      setState({
        mappingError: 'No active uploaded file session was found. Re-upload the spreadsheet first.',
      });
      return;
    }

    pendingIdempotencyKey = undefined;
    setState({
      isRemapping: true,
      mappingError: null,
      uploadError: null,
      deleteError: null,
      batchError: null,
      batchId: null,
      batchData: null,
    });

    try {
      const response = await deps.remapUploadedFile({
        fileId,
        columnMapping: state.manualMapping,
        accessToken,
      });

      // Update parsed preview only; remapping must NEVER create a batch.
      setState({
        uploadResult: response,
        pendingRemapFileId: response.file_id ?? fileId,
        availableColumns: response.available_columns ?? state.availableColumns,
        mappingSuggestions: response.mapping_suggestions ?? state.mappingSuggestions,
        detectedHeaderRow: response.detected_header_row ?? state.detectedHeaderRow,
        missingFields: [],
        showMappingPanel: false,
      });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          return;
        }
        setState({
          availableColumns: err.payload?.available_columns ?? state.availableColumns,
          mappingSuggestions: err.payload?.mapping_suggestions ?? state.mappingSuggestions,
          missingFields: err.payload?.missing_fields ?? state.missingFields,
          mappingError: formatUploadErrorMessage(err),
        });
      } else {
        setState({ mappingError: 'Failed to apply manual column mapping.' });
      }
    } finally {
      setState({ isRemapping: false });
    }
  };

  const confirmBatch = async () => {
    const parsed = state.uploadResult;
    if (
      batchConfirmLock ||
      state.isSyncingBatch ||
      state.isUploading ||
      state.isRemapping ||
      state.isClearing ||
      state.batchData ||
      !parsed ||
      parsed.items.length === 0
    ) {
      return;
    }

    if (parsed.items.length > MAX_BATCH_ITEMS) {
      setState({
        batchError: `Batch limit exceeded: this file contains ${parsed.items.length} valid items, above the ${MAX_BATCH_ITEMS}-item limit for POST /api/v1/batches. No items were truncated.`,
      });
      return;
    }

    const accessToken = requireAccessToken('batchError');
    if (!accessToken) return;

    batchConfirmLock = true;
    if (!pendingIdempotencyKey) {
      pendingIdempotencyKey = deps.generateIdempotencyKey();
    }

    setState({
      isSyncingBatch: true,
      batchError: null,
    });

    try {
      let targetBatchId = state.batchId;
      if (!targetBatchId) {
        const created = await deps.createBatch(
          {
            filename: parsed.filename,
            items: parsed.items,
          },
          accessToken,
          pendingIdempotencyKey
        );
        targetBatchId = created.batch.id;
        setState({ batchId: targetBatchId });
      }

      const fetched = await deps.getBatchById(targetBatchId, accessToken);
      setState({
        batchData: fetched.batch,
        showMappingPanel: false,
      });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          return;
        }
        if (err.isNetworkError || err.status === 0) {
          setState({
            batchError: `Batch sync failed: could not reach Person A's batch API at ${AUTH_API_BASE_URL}/api/v1/batches. Your parsed preview is preserved below.`,
          });
        } else if (err.status === 404) {
          setState({
            batchError: `Batch endpoint /api/v1/batches is not available on ${AUTH_API_BASE_URL} (HTTP 404). Your parsed preview is preserved below.`,
          });
        } else {
          setState({ batchError: `Batch creation failed: ${err.message}` });
        }
      } else {
        setState({
          batchError: 'Unexpected error while creating batch with Person A backend.',
        });
      }
    } finally {
      batchConfirmLock = false;
      setState({ isSyncingBatch: false });
    }
  };

  const clearUpload = async () => {
    const fileId = state.uploadResult?.file_id ?? state.pendingRemapFileId;
    setState({ deleteError: null });

    if (!fileId) {
      resetLocalWorkspaceState();
      return;
    }

    const accessToken = requireAccessToken('deleteError');
    if (!accessToken) return;

    setState({ isClearing: true });
    try {
      await deps.clearUploadedFile(fileId, accessToken);
      resetLocalWorkspaceState();
    } catch (err) {
      setState({
        isClearing: false,
        deleteError: `Failed to delete uploaded file on the server: ${formatUploadErrorMessage(err)}`,
      });
    }
  };

  const retryUpload = async () => {
    if (!state.selectedFile) return;
    await runUpload(state.selectedFile);
  };

  return {
    getState: () => state,
    setManualMapping,
    setShowMappingPanel,
    runUpload,
    applyMapping,
    confirmBatch,
    clearUpload,
    retryUpload,
    resetLocalWorkspaceState,
  };
}
