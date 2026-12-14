import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorldV2 } from '@empire/studio-shared';
import { api } from '@/api/client';

export function useStateQuery() {
  return useQuery({
    queryKey: ['studio', 'state'],
    queryFn: api.state,
    staleTime: Infinity,
    retry: 1,
  });
}

export function useStatusQuery() {
  return useQuery({
    queryKey: ['studio', 'status'],
    queryFn: api.status,
    staleTime: 5_000,
    refetchInterval: 15_000,
    retry: 0,
  });
}

export function useActivityQuery() {
  return useQuery({
    queryKey: ['studio', 'activity'],
    queryFn: api.activity,
    staleTime: 10_000,
  });
}

export function useMetaQuery() {
  return useQuery({
    queryKey: ['studio', 'meta'],
    queryFn: api.meta,
    staleTime: Infinity,
  });
}

export function useLevelCurveQuery() {
  return useQuery({
    queryKey: ['studio', 'level-curve'],
    queryFn: api.levelCurve,
    staleTime: Infinity,
  });
}

export function useBrandingQuery() {
  return useQuery({
    queryKey: ['studio', 'branding'],
    queryFn: api.branding,
    staleTime: Infinity,
    retry: 0,
  });
}

export function useAssetsQuery(enabled = true) {
  return useQuery({
    queryKey: ['studio', 'assets'],
    queryFn: api.assets,
    staleTime: Infinity,
    enabled,
  });
}

export function useValidateMutation() {
  return useMutation({ mutationFn: (state: WorldV2) => api.validate(state) });
}

export function useSaveMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WorldV2 | { state: WorldV2; baseEtag?: string | null }) =>
      'catalogs' in input && 'maps' in input
        ? api.save(input as WorldV2)
        : api.save((input as { state: WorldV2 }).state, (input as { baseEtag?: string | null }).baseEtag),
    onSuccess: r => {
      if (r.saved) {
        void qc.invalidateQueries({ queryKey: ['studio', 'state'] });
        void qc.invalidateQueries({ queryKey: ['studio', 'status'] });
        void qc.invalidateQueries({ queryKey: ['studio', 'activity'] });
      }
    },
  });
}

export function useRestoreMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.restore(name),
    onSuccess: r => {
      if (r.restored) void qc.invalidateQueries({ queryKey: ['studio', 'state'] });
    },
  });
}

export function useImportMutation() {
  return useMutation({ mutationFn: (state: WorldV2) => api.importState(state) });
}

export function useTestMutation() {
  return useMutation({ mutationFn: () => api.runTests() });
}

export function useRestartMutation() {
  return useMutation({ mutationFn: () => api.restartGameServer() });
}

export function usePreviewR13Mutation() {
  return useMutation({ mutationFn: (map: number) => api.previewR13(map) });
}

export function usePreviewR90Mutation() {
  return useMutation({ mutationFn: (map: number) => api.previewR90(map) });
}

export function useResourcesQuery() {
  return useQuery({
    queryKey: ['studio', 'resources'],
    queryFn: api.resources,
    staleTime: 30_000,
  });
}

export function useResourceEntriesQuery(
  packId: string | null,
  p: { category?: string; q?: string; offset?: number; limit?: number },
  enabled = true,
) {
  return useQuery({
    queryKey: ['studio', 'resources', packId, p.category ?? 'all', p.q ?? '', p.offset ?? 0, p.limit ?? 200],
    queryFn: () => api.resourceEntries(packId!, p),
    enabled: enabled && !!packId,
    staleTime: 30_000,
    placeholderData: prev => prev,
  });
}

export function useRevisionsQuery() {
  return useQuery({
    queryKey: ['studio', 'revisions'],
    queryFn: api.revisions,
    staleTime: 15_000,
  });
}

export function useImportResourcesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, name, all }: { path: string; name?: string; all?: boolean }) => api.importResourcesPath(path, name, all),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'resources'] }); },
  });
}

export function useUploadApkMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, all }: { file: File; all?: boolean }) => api.uploadApk(file, all),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'resources'] }); },
  });
}

export function useDeleteResourcePackMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteResourcePack(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'resources'] }); },
  });
}

export function useReusePropMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ packId, file }: { packId: string; file: string }) => api.reuseResourceProp(packId, file),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'meta'] }); },
  });
}

export function useSlicePropMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { pngBase64: string; name: string; desc?: string }) => api.sliceProp(body),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'meta'] }); },
  });
}

export function useReuseTileMutation() {
  return useMutation({
    mutationFn: ({ packId, file, tileId }: { packId: string; file: string; tileId: number }) =>
      api.reuseResourceTile(packId, file, tileId),
  });
}

// ── 美术创作台 ──

export function useArtRegistryQuery() {
  return useQuery({
    queryKey: ['studio', 'art', 'registry'],
    queryFn: api.artRegistry,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useArtTemplateQuery(id: string | undefined) {
  return useQuery({
    queryKey: ['studio', 'art', 'template', id],
    queryFn: () => api.artTemplate(id!),
    enabled: !!id,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useArtDraftsQuery() {
  return useQuery({
    queryKey: ['studio', 'art', 'drafts'],
    queryFn: api.artDrafts,
    staleTime: 10_000,
  });
}

export function useArtSpriteUsageQuery(sprite: number) {
  return useQuery({
    queryKey: ['studio', 'art', 'usage', sprite],
    queryFn: () => api.artSpriteUsage(sprite),
    enabled: sprite > 0,
    staleTime: 5 * 60_000,
  });
}

export function useArtActorMetaQuery(
  p: { model: number; gender: 0 | 1; partCode: number; frame: number },
  enabled = true,
) {
  return useQuery({
    queryKey: ['studio', 'art', 'actor', p.model, p.gender, p.partCode, p.frame],
    queryFn: () => api.artActorMeta(p),
    enabled,
    staleTime: 60_000,
  });
}

export function useArtPartsQuery(model: number, gender: 0 | 1) {
  return useQuery({
    queryKey: ['studio', 'art', 'parts', model, gender],
    queryFn: () => api.artParts(model, gender),
    staleTime: 60_000,
  });
}

export function useArtPlayerBasesQuery() {
  return useQuery({
    queryKey: ['studio', 'art', 'player', 'bases'],
    queryFn: api.artPlayerBases,
    staleTime: Infinity,
  });
}

export function useArtDescMetaQuery(
  p: { desc: number; face?: number; partCode: number; frame: number },
) {
  return useQuery({
    queryKey: ['studio', 'art', 'desc', p.desc, p.face, p.partCode, p.frame],
    queryFn: () => api.artDescMeta(p),
    staleTime: 60_000,
  });
}

export function useArtSaveDraftMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.artSaveDraft>[0]) => api.artSaveDraft(body),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'art', 'drafts'] }); },
  });
}

export function useArtDeleteDraftMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.artDeleteDraft(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'art', 'drafts'] }); },
  });
}

export function useArtLintMutation() {
  return useMutation({
    mutationFn: ({ templateId, indicesBase64 }: { templateId: string; indicesBase64: string }) =>
      api.artLint(templateId, indicesBase64),
  });
}

export function useArtJarStatusQuery() {
  return useQuery({
    queryKey: ['studio', 'art', 'jar'],
    queryFn: api.artJarStatus,
    staleTime: 10_000,
  });
}

export function useArtJarBuildMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.artJarBuild(ids),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'art', 'jar'] }); },
  });
}

export function useArtJarActivateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.artJarActivate(name),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'art', 'jar'] }); },
  });
}
