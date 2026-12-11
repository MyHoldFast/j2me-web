import type {
  AssetListing, BackupEntry, BrandingView, PreviewR13, PreviewR90, PropCatalogEntry, ResourcePack,
  ReusedProp, ReusedTileResource, StudioMeta, TestRunResult, ValidationResult, WorldV2,
} from '@empire/studio-shared';

const BASE = '/studio/api';

export interface StateResponse {
  state: WorldV2;
  dataFile: string;
  backups: BackupEntry[];
}

export interface SaveResponse extends ValidationResult {
  saved: boolean;
  backup?: string | null;
  state?: WorldV2;
}

export interface RestoreResponse extends ValidationResult {
  restored: boolean;
  state?: WorldV2;
  backup?: string | null;
}

export interface ImportResponse extends ValidationResult {
  state: WorldV2;
}

export interface ResourceListResponse {
  packs: ResourcePack[];
  resourcesDir: string;
}

export interface ResourceImportResponse {
  pack: ResourcePack;
  packs: ResourcePack[];
}

export interface ReusePropResponse {
  reused: ReusedProp;
  props: PropCatalogEntry[];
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
  branding: () => request<BrandingView>('branding'),
  assets: () => request<AssetListing>('assets'),

  validate: (state: WorldV2) => post<ValidationResult>('validate', { state }),
  save: (state: WorldV2) => post<SaveResponse>('save', { state }),
  importState: (state: WorldV2) => post<ImportResponse>('import', { state }),

  backup: () => post<BackupResponse>('backup'),
  backups: () => request<{ backups: BackupEntry[] }>('backups'),
  restore: (name: string) => post<RestoreResponse>('restore', { name }),

  previewR13: (map: number, pid = 9001) =>
    request<PreviewR13>(`preview/r13?map=${map}&pid=${pid}`),
  previewR90: (map: number, pid = 9001) =>
    request<PreviewR90>(`preview/r90?map=${map}&pid=${pid}`),

  resources: () => request<ResourceListResponse>('resources'),
  importResourcesPath: (apkPath: string, name?: string, all = false) =>
    post<ResourceImportResponse>('resources/import', { path: apkPath, name, all }),
  deleteResourcePack: (id: string) =>
    request<{ deleted: boolean; packs: ResourcePack[] }>(`resources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  reuseResourceProp: (packId: string, file: string) =>
    post<ReusePropResponse>('resources/prop', { packId, file }),
  reuseResourceTile: (packId: string, file: string, tileId: number) =>
    post<{ resource: ReusedTileResource }>('resources/tile', { packId, file, tileId }),

  async uploadApk(file: File, all = false): Promise<ResourceImportResponse> {
    const res = await fetch(`${BASE}/resources/import-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-apk-name': encodeURIComponent(file.name),
        ...(all ? { 'x-apk-all': '1' } : {}),
      },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new ApiError((data as { error?: string }).error || `HTTP ${res.status}`, res.status, data);
    return data as ResourceImportResponse;
  },

  runTests: () => post<TestRunResult>('ops/test'),
  restartGameServer: () => post<{ restarted: boolean; reason?: string }>('ops/restart'),

  exportUrl: `${BASE}/export`,
};
