import type {
  AssetListing, BackupEntry, BrandingView, PreviewR13, PreviewR90, PropCatalogEntry, ResourceEntry, ResourcePack,
  ReusedProp, ReusedTileResource, StudioMeta, TestRunResult, ValidationResult, WorldV2,
  ArtRegistry, ArtTemplateDetail, ArtDraft, ArtDraftMeta, ArtLintResult, ArtActorPreviewMeta, GameMapV2,
  ContentCatalog,
} from '@empire/studio-shared';

const BASE = '/studio/api';

export interface WorldStamp {
  etag: string;
  bytes: number;
  mtime: string;
}

export interface StateResponse {
  state: WorldV2;
  dataFile: string;
  backups: BackupEntry[];
  migrated?: boolean;
  migrationWarnings?: string[];
  stamp?: WorldStamp | null;
}

export interface SaveResponse extends ValidationResult {
  saved: boolean;
  backup?: string | null;
  state?: WorldV2;
  stamp?: WorldStamp | null;
  conflict?: boolean;
  current?: WorldStamp | null;
}

export interface StudioStatus {
  project: { id: string; name: string; fullName: string; studio: string; env: string };
  data: {
    file: string; stamp: WorldStamp | null; loadError?: string;
    content?: { file: string; exists: boolean; mtime?: string; newerThanRuntime: boolean };
  };
  validation: { ok: boolean; errors: number; warnings: number; first?: string };
  counts: { maps: number; placements: number; entities: number; actors: number; tiles: number; props: number };
  revisions: { count: number; active: string | null };
  game: { url: string; reachable: boolean; latencyMs?: number; error?: string };
  auth: { writeRequired: boolean };
  ops: { enabled: boolean };
}

export interface ActivityEntry {
  id: string;
  version: number;
  author: string;
  note: string;
  createdAt: string;
  bytes: number;
  sha256: string;
}

export interface RestoreResponse extends ValidationResult {
  restored: boolean;
  state?: WorldV2;
  backup?: string | null;
  stamp?: WorldStamp | null;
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

export const TOKEN_KEY = 'studioToken';
export const AUTHOR_KEY = 'studioAuthor';

export function studioToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; }
}
export function setStudioToken(token: string): void {
  try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}
export function studioAuthor(): string {
  try { return localStorage.getItem(AUTHOR_KEY) || 'studio'; } catch { return 'studio'; }
}
export function setStudioAuthor(name: string): void {
  try { localStorage.setItem(AUTHOR_KEY, name.trim() || 'studio'); } catch { /* ignore */ }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = studioToken();
  const res = await fetch(`${BASE}/${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-studio-token': token } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const text = await res.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studio:unauthorized'));
    }
    const msg = (data as { error?: string } | null)?.error || `HTTP ${res.status}`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: body === undefined ? '{}' : JSON.stringify(body) });

export const api = {
  state: () => request<StateResponse>('state'),
  status: () => request<StudioStatus>('status'),
  activity: () => request<{ activity: ActivityEntry[] }>('activity'),
  meta: () => request<StudioMeta>('meta'),
  levelCurve: () => request<{ table: Array<{ level: number; exp: number }>; maxLevel: number; source: string; error?: string }>('level-curve'),
  branding: () => request<BrandingView>('branding'),
  assets: () => request<AssetListing>('assets'),

  validate: (state: WorldV2) => post<ValidationResult>('validate', { state }),
  save: (state: WorldV2, baseEtag?: string | null) => post<SaveResponse>('save', { state, baseEtag: baseEtag ?? undefined }),
  importState: (state: WorldV2) => post<ImportResponse>('import', { state }),
  importPgMaps: () => post<{
    ok: boolean; source: 'pg' | 'memory' | 'unknown'; url?: string;
    maps: GameMapV2[]; catalogPatch?: Partial<ContentCatalog>; catalogAdded?: number;
    warnings: string[]; errors: string[];
  }>('maps/import-pg'),

  backup: () => post<BackupResponse>('backup'),
  backups: () => request<{ backups: BackupEntry[] }>('backups'),
  restore: (name: string) => post<RestoreResponse>('restore', { name }),

  previewR13: (map: number, pid = 9001) =>
    request<PreviewR13>(`preview/r13?map=${map}&pid=${pid}`),
  previewR90: (map: number, pid = 9001) =>
    request<PreviewR90>(`preview/r90?map=${map}&pid=${pid}`),

  resources: () => request<ResourceListResponse>('resources'),
  resourceEntries: (packId: string, p: { category?: string; q?: string; offset?: number; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (p.category) qs.set('category', p.category);
    if (p.q) qs.set('q', p.q);
    if (p.offset != null) qs.set('offset', String(p.offset));
    if (p.limit != null) qs.set('limit', String(p.limit));
    return request<{
      pack: ResourcePack;
      entries: ResourceEntry[];
      total: number;
      offset: number;
      limit: number;
    }>(`resources/${encodeURIComponent(packId)}/entries?${qs.toString()}`);
  },
  sliceProp: (body: { pngBase64: string; name: string; desc?: string }) =>
    post<{ reused: ReusedProp; props: PropCatalogEntry[] }>('resources/slice-prop', body),
  resourceFileUrl: (packId: string, file: string) =>
    `${BASE}/resources/${encodeURIComponent(packId)}/file/${encodeURIComponent(file)}`,
  importResourcesPath: (apkPath: string, name?: string, all = false) =>
    post<ResourceImportResponse>('resources/import', { path: apkPath, name, all }),
  deleteResourcePack: (id: string) =>
    request<{ deleted: boolean; packs: ResourcePack[] }>(`resources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  reuseResourceProp: (packId: string, file: string) =>
    post<ReusePropResponse>('resources/prop', { packId, file }),
  reuseResourceTile: (packId: string, file: string, tileId: number) =>
    post<{ resource: ReusedTileResource }>('resources/tile', { packId, file, tileId }),

  async uploadApk(file: File, all = false): Promise<ResourceImportResponse> {
    const token = studioToken();
    const res = await fetch(`${BASE}/resources/import-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-apk-name': encodeURIComponent(file.name),
        ...(all ? { 'x-apk-all': '1' } : {}),
        ...(token ? { 'x-studio-token': token } : {}),
      },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new ApiError((data as { error?: string }).error || `HTTP ${res.status}`, res.status, data);
    return data as ResourceImportResponse;
  },

  runTests: () => post<TestRunResult>('ops/test'),
  restartGameServer: () => post<{ restarted: boolean; reason?: string }>('ops/restart'),

  // ── 美术创作台 ──
  artRegistry: () => request<ArtRegistry>('art/registry'),
  artTemplate: (id: string) => request<ArtTemplateDetail>(`art/template?template=${encodeURIComponent(id)}`),
  artActorMeta: (p: { model: number; gender: 0 | 1; partCode: number; frame: number }) =>
    request<ArtActorPreviewMeta>(`art/actor/meta?model=${p.model}&gender=${p.gender}&partCode=${p.partCode}&frame=${p.frame}`),
  artSpriteUsage: (sprite: number) =>
    request<{
      sprite: number;
      segment: number;
      total: number;
      descriptions: Array<{
        id: number;
        frames: number;
        layers: Array<{ key: number; spriteId: number; segment: number }>;
        segments: number[];
      }>;
    }>(`art/usage?sprite=${sprite}`),
  artParts: (model: number, gender: 0 | 1) =>
    request<{
      model: number; gender: 0 | 1; descId: number;
      budget: { bits: number; variant: [number, number]; group: [number, number]; combos: number };
      segments: Array<{ spriteId: number; segment: number }>;
      variants: Array<{ partCode: number; variant: number; group: number; preview: string; meta: ArtActorPreviewMeta | null }>;
    }>(`art/parts?model=${model}&gender=${gender}`),
  artPlayerBases: () => request<{
    bases: Array<{
      descId: number;
      frames: number;
      layers: Array<{ key: number; spriteId: number }>;
      faceAvailability: Array<{ face: number; spriteId: number; image: boolean; records: number; usable: boolean }>;
    }>;
    note: string;
  }>('art/player/bases'),
  artDescMeta: (p: { desc: number; face?: number; partCode: number; frame: number }) =>
    request<{
      descId: number; face?: number; partCode: number; frameIndex: number; frameCount: number;
      width: number; height: number;
      layers: Array<{ key: number; spriteId: number; segment: number; replacedTo: number; hidden: boolean }>;
      segments: number[]; drawCalls: number;
    }>(`art/desc/meta?desc=${p.desc}${p.face === undefined ? '' : `&face=${p.face}`}&partCode=${p.partCode}&frame=${p.frame}`),
  artDrafts: () => request<{ drafts: ArtDraftMeta[] }>('art/drafts'),
  artDraft: (id: string) => request<ArtDraft>(`art/drafts/${encodeURIComponent(id)}`),
  artSaveDraft: (body: {
    id?: string; name: string; templateId: string; note?: string;
    width: number; height: number; bitDepth: number; indicesBase64: string;
  }) => post<{ saved: boolean; draft: ArtDraft; lint: ArtLintResult }>('art/drafts', body),
  artDeleteDraft: (id: string) =>
    request<{ deleted: boolean }>(`art/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  artLint: (templateId: string, indicesBase64: string) =>
    post<ArtLintResult>('art/lint', { templateId, indicesBase64 }),

  async artExport(ids: string[]): Promise<{ blob: Blob; filename: string; exported: number; rejected: number }> {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('studioToken') : null;
    const res = await fetch(`${BASE}/art/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'x-studio-token': token } : {}) },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) {
      let data: unknown = null;
      try { data = await res.json(); } catch { /* ignore */ }
      const msg = (data as { error?: string } | null)?.error || `HTTP ${res.status}`;
      throw new ApiError(msg, res.status, data);
    }
    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    return {
      blob: await res.blob(),
      filename: match?.[1] ?? 'empire-art.zip',
      exported: Number(res.headers.get('x-art-exported') ?? 0),
      rejected: Number(res.headers.get('x-art-rejected') ?? 0),
    };
  },

  artJarStatus: () => request<{
    baseJar: string | null; baseJarBytes: number;
    activeJar: string; activeExists: boolean; activeBytes: number;
    builds: Array<{
      name: string; bytes: number; createdAt: string; ok: boolean | null;
      verification: { ok: boolean; sprites: number; descriptions: number; affectedSpritesVerified: number; errors: string[] } | null;
      artifacts: Array<{ spriteId: number; bytes: number; sha256: string }>;
      containers: Array<{ container: number; beforeBytes: number; afterBytes: number; replaced: number[] }>;
    }>;
  }>('art/jar'),
  artJarBuild: (ids: string[]) =>
    post<{ built: boolean; report: unknown; downloadUrl: string }>('art/jar/build', { ids }),
  artJarActivate: (name: string) =>
    post<{ activated: boolean; activeJar: string; bytes: number; note: string }>('art/jar/activate', { name }),
  artJarDeactivate: () => post<{ activated: boolean; activeJar: string }>('art/jar/deactivate'),
  artJarDownloadUrl: (name: string) => `${BASE}/art/jar/download?name=${encodeURIComponent(name)}`,

  // ── P0：revision / 发布 / 回滚 ──
  revisions: () => request<{
    active: { id: string; activatedAt: string; reload?: unknown; golden?: unknown } | null;
    revisions: Array<{
      id: string; version: number; author: string; note: string; createdAt: string;
      bytes: number; sha256: string; jar?: string | null;
    }>;
    gameServer: string;
  }>('revisions'),
  revisionDiff: (from: string, to: string) =>
    request<{ from: string; to: string; diff: Array<{ path: string; kind: string; before?: unknown; after?: unknown }> }>(
      `revisions/diff?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  publish: (body: { state: WorldV2; author?: string; note?: string; strict?: boolean; baseEtag?: string | null }) =>
    post<{
      published: boolean; stage?: string; revision?: unknown; diff?: unknown[]; gate?: unknown;
      error?: string; conflict?: boolean; current?: WorldStamp | null; stamp?: WorldStamp | null;
    }>('publish', { ...body, baseEtag: body.baseEtag ?? undefined }),
  rollback: (id: string) =>
    post<{ restored: boolean; revision?: unknown; diff?: unknown[]; gate?: unknown; error?: string; stamp?: WorldStamp | null }>(
      `revisions/${encodeURIComponent(id)}/rollback`,
    ),

  exportUrl: `${BASE}/export`,
};

/** 无需 fetch 的图片 URL：预览/部件矩阵直接用 <img>，避免把 PNG 走 JSON。 */
export const artUrls = {
  preview: (templateId: string, scale = 1) =>
    `${BASE}/art/preview?template=${encodeURIComponent(templateId)}&scale=${scale}`,
  actor: (p: { model: number; gender: 0 | 1; partCode: number; frame: number; scale?: number }) =>
    `${BASE}/art/actor.png?model=${p.model}&gender=${p.gender}&partCode=${p.partCode}&frame=${p.frame}&scale=${p.scale ?? 1}`,
  desc: (p: { desc: number; face?: number; partCode: number; frame: number; scale?: number; tick?: number }) =>
    `${BASE}/art/desc.png?desc=${p.desc}${p.face === undefined ? '' : `&face=${p.face}`}&partCode=${p.partCode}&frame=${p.frame}&scale=${p.scale ?? 1}${p.tick ? `&t=${p.tick}` : ''}`,
  /** 带时间戳的 actor 预览，换帧时避免浏览器缓存。 */
  actorTick: (p: { model: number; gender: 0 | 1; partCode: number; frame: number; scale?: number }, tick: number) =>
    `${BASE}/art/actor.png?model=${p.model}&gender=${p.gender}&partCode=${p.partCode}&frame=${p.frame}&scale=${p.scale ?? 1}&t=${tick}`,
};
