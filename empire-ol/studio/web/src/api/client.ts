import type {
  AssetListing, BackupEntry, PreviewR13, PreviewR90, StudioMeta,
  TestRunResult, ValidationResult, WorldState,
} from '@empire/studio-shared';

const BASE = '/studio/api';

export interface StateResponse {
  state: WorldState;
  dataFile: string;
  backups: BackupEntry[];
}

export interface SaveResponse extends ValidationResult {
  saved: boolean;
  backup?: string | null;
  state?: WorldState;
}

export interface RestoreResponse extends ValidationResult {
  restored: boolean;
  state?: WorldState;
  backup?: string | null;
}

export interface ImportResponse extends ValidationResult {
  state: WorldState;
}

export interface BackupResponse {
  backup: string | null;
  backups: BackupEntry[];
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly data?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const text = await res.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error || `HTTP ${res.status}`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: body === undefined ? '{}' : JSON.stringify(body) });

export const api = {
  state: () => request<StateResponse>('state'),
  meta: () => request<StudioMeta>('meta'),
  assets: () => request<AssetListing>('assets'),

  validate: (state: WorldState) => post<ValidationResult>('validate', { state }),
  save: (state: WorldState) => post<SaveResponse>('save', { state }),
  importState: (state: WorldState) => post<ImportResponse>('import', { state }),

  backup: () => post<BackupResponse>('backup'),
  backups: () => request<{ backups: BackupEntry[] }>('backups'),
  restore: (name: string) => post<RestoreResponse>('restore', { name }),

  previewR13: (map: number, pid = 9001) =>
    request<PreviewR13>(`preview/r13?map=${map}&pid=${pid}`),
  previewR90: (map: number, pid = 9001) =>
    request<PreviewR90>(`preview/r90?map=${map}&pid=${pid}`),

  runTests: () => post<TestRunResult>('ops/test'),
  restartGameServer: () => post<{ restarted: boolean; reason?: string }>('ops/restart'),

  exportUrl: `${BASE}/export`,
};
